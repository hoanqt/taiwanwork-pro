/**
 * Vẽ chữ thành ảnh PNG ngay trên máy giữ web, không dùng trình duyệt, không gửi chữ đi đâu. Dùng cho ảnh chụp tin tuyển dụng (server/text-pic.js).
 * Nét chữ nằm sẵn trong server/fonts (chữ Việt và chữ Hán). Vẽ một ảnh mất vài trăm mili giây trên điện thoại giữ web nên chạy ở luồng riêng: tệp này tự mở chính nó làm luồng phụ.
 */
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");
const zlib = require("zlib");
const path = require("path");

const WIDE = 1080, PAD = 56, HEAD = 112, SIZE = 40, LINE = 60, GAP = 26, HANG = 34, FOOT = 27, MAX_TALL = 9000, IDLE_MS = 5000, SLOW_MS = 60e3;
const TITLE = "THÔNG TIN ĐƠN HÀNG", NOTE = "Ảnh web tự chụp từ tin tuyển dụng. Cần hỏi thêm, gặp cán bộ phụ trách.";
/** Ba thang màu, mỗi thang 16 bậc từ nền tới chữ. */
const WHITE = [255, 255, 255], INK = [30, 41, 59], BLUE = [23, 78, 166], GREY = [100, 116, 139], RAMPS = [[WHITE, INK], [WHITE, BLUE], [BLUE, WHITE], [WHITE, GREY]];

// ---------- Nét chữ ----------
const loaded = {};
/** Chữ nào nằm ở đâu trong kho; mở một lần rồi giữ. */
function face(name) {
  if (loaded[name]) return loaded[name]; const [file, part] = name === "hoa" ? ["chu-hoa.json"] : ["chu-viet.json", name], all = require(path.join(__dirname, "fonts", file)), j = part ? all[part] : all, data = zlib.brotliDecompressSync(Buffer.from(j.data, "base64")), at = new Map(); let p = 0;
  for (const c of j.chars) { const n = data.readUInt16BE(p); at.set(c, p + 2); p += 2 + n; } return (loaded[name] = { data, at, grid: all.grid, up: j.line[0], down: j.line[1], made: new Map() });
}
const HAN = /[\u2190-\u27bf\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/;
/** Chữ này lấy ở kho nào. null: không vẽ được. */
function faceOf(c, bold) { const v = face(bold ? "dam" : "thuong"); if (v.at.has(c)) return v; if (!HAN.test(c)) return null; const h = face("hoa"); return h.at.has(c) ? h : null; }
/** Đường viền của một chữ: { adv, lines: [[x, y, on]...] } theo phần nghìn của cỡ chữ. */
function outline(f, c) {
  const old = f.made.get(c); if (old) return old; const d = f.data, g = f.grid; let p = f.at.get(c); const adv = d.readUInt16BE(p) * g, n = d[p + 2], rings = []; p += 3; let px = 0, py = 0;
  for (let k = 0; k < n; k++) {
    const m = d.readUInt16BE(p), bits = p + 2; p = bits + ((m + 7) >> 3); const run = from => { const out = []; let v = from; for (let i = 0; i < m; i++) { const b = d.readInt8(p++); if (b === -128) { v += d.readInt16BE(p); p += 2; } else v += b; out.push(v); } return out; };
    const xs = run(px), ys = run(py); px = xs[m - 1]; py = ys[m - 1]; rings.push(xs.map((x, i) => [x * g, ys[i] * g, (d[bits + (i >> 3)] >> (i & 7)) & 1]));
  }
  const r = { adv, rings }; f.made.set(c, r); return r;
}
const wideOf = (c, size, bold) => { const f = faceOf(c, bold); return f ? outline(f, c).adv * size / 1000 : 0; };

/** Một nét thẳng cộng phần diện tích nó phủ vào từng điểm ảnh (cách làm của font-rs). */
function stroke(acc, w, h, x0, y0, x1, y1) {
  if (y0 === y1) return; const dir = y0 < y1 ? 1 : -1; if (dir < 0) { [x0, x1] = [x1, x0]; [y0, y1] = [y1, y0]; } const dx = (x1 - x0) / (y1 - y0); let x = x0; if (y0 < 0) { x -= y0 * dx; y0 = 0; }
  for (let y = Math.floor(y0), end = Math.min(h, Math.ceil(y1)); y < end; y++) {
    const row = y * w, dy = Math.min(y + 1, y1) - Math.max(y, y0), next = x + dx * dy, d = dy * dir, a = Math.max(0, Math.min(x, next)), b = Math.max(0, Math.max(x, next)), a0 = Math.floor(a), b1 = Math.ceil(b);
    if (b1 <= a0 + 1) { const mid = 0.5 * (a + b) - a0; acc[row + a0] += d - d * mid; acc[row + a0 + 1] += d * mid; }
    else {
      const s = 1 / (b - a), af = a - a0, k0 = 0.5 * s * (1 - af) * (1 - af), bf = b - b1 + 1, km = 0.5 * s * bf * bf; acc[row + a0] += d * k0;
      if (b1 === a0 + 2) acc[row + a0 + 1] += d * (1 - k0 - km);
      else { const k1 = s * (1.5 - af); acc[row + a0 + 1] += d * (k1 - k0); for (let i = a0 + 2; i < b1 - 1; i++) acc[row + i] += d * s; const k2 = k1 + (b1 - a0 - 3) * s; acc[row + b1 - 1] += d * (1 - k2 - km); }
      acc[row + b1] += d * km;
    }
    x = next;
  }
}
/** Vẽ một chữ vào ô riêng, trả về độ phủ 0-15 của từng điểm. Chữ hay gặp thì giữ lại dùng tiếp. */
const stamps = new Map();
function stamp(c, size, bold, sub) {
  const key = `${c}${size}${bold ? "b" : ""}${sub}`, old = stamps.get(key); if (old) return old; const f = faceOf(c, bold), g = outline(f, c), k = size / 1000, left = 3, w = Math.ceil(g.adv * k) + 12, top = Math.ceil(size * 1.15), h = top + Math.ceil(size * 0.45), acc = new Float32Array(w * h + w + 4);
  const X = x => Math.max(0, Math.min(w - 2, x * k + left + sub / 4)), Y = y => top - y * k;
  for (const ring of g.rings) {
    const n = ring.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1]; let s = ring.findIndex(p => p[2]), pts = s < 0 ? [mid(ring[0], ring[n - 1]), ...ring] : [...ring.slice(s), ...ring.slice(0, s)]; pts.push(pts[0]); let cur = pts[0];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i]; if (p[2]) { stroke(acc, w, h, X(cur[0]), Y(cur[1]), X(p[0]), Y(p[1])); cur = p; continue; }
      const q = pts[i + 1], end = q[2] ? q : mid(p, q), steps = Math.max(2, Math.min(10, Math.ceil(Math.hypot(end[0] - cur[0], end[1] - cur[1]) * k / 3))); let a = cur;
      for (let t = 1; t <= steps; t++) { const u = t / steps, v = 1 - u, b = [v * v * cur[0] + 2 * v * u * p[0] + u * u * end[0], v * v * cur[1] + 2 * v * u * p[1] + u * u * end[1]]; stroke(acc, w, h, X(a[0]), Y(a[1]), X(b[0]), Y(b[1])); a = b; }
      cur = end; if (q[2]) i++;
    }
  }
  const cov = new Uint8Array(w * h); for (let y = 0; y < h; y++) { let sum = 0; for (let x = 0; x < w; x++) { sum += acc[y * w + x]; cov[y * w + x] = Math.min(15, Math.round(Math.pow(Math.min(1, Math.abs(sum)), 0.85) * 15)); } }
  const r = { w, h, left, top, cov }; if (stamps.size > 3000) stamps.clear(); stamps.set(key, r); return r;
}

// ---------- Xếp dòng ----------
/** Tên mục đứng trước dấu hai chấm in đậm. */
const labelEnd = s => { const m = /^\s*(?:[-•*+]\s*)?(?:\d{1,2}[.)]\s*)?[\p{L}\p{N} ,/()（）&-]{2,42}?\s*[:：]/u.exec(s); return m && !/\d\s*[:：]$/.test(m[0]) ? m[0].length : 0; };
/** Chia một ý thành các dòng vừa khổ: [{ x, run: [[chữ, đậm]...] }]. */
function wrap(text, wide, size) {
  const end = labelEnd(text), hang = /^\s*(?:[-•*+]|\d{1,2}[.)])\s/.test(text) ? HANG : 0, out = []; let row = [], x = 0, i = 0; const push = () => { while (row.length && row[row.length - 1][0] === " ") row.pop(); out.push({ x: out.length ? hang : 0, run: row }); row = []; x = hang; };
  const chars = [...text]; let pos = 0; const items = chars.map(c => { const bold = pos < end; pos += c.length; return [c, bold, wideOf(c, size, bold)]; });
  while (i < items.length) {
    let j = i + 1; if (items[i][0] !== " " && !HAN.test(items[i][0])) while (j < items.length && items[j][0] !== " " && !HAN.test(items[j][0])) j++; else if (HAN.test(items[i][0])) while (j < items.length && /[，。、；：）」』！？,.;:)]/.test(items[j][0])) j++;
    const w = items.slice(i, j).reduce((n, it) => n + it[2], 0);
    if (x + w > wide && row.length && items[i][0] !== " ") push();
    if (items[i][0] === " " && (!row.length || x + w > wide)) { i = j; continue; }
    for (let k = i; k < j; k++) { if (x + items[k][2] > wide && row.length) push(); row.push(items[k]); x += items[k][2]; } i = j;
  }
  if (row.length) push(); return out;
}

/** PNG bảng màu: 64 màu, mỗi điểm một byte. */
function png(w, h, px) {
  const crcT = png.t || (png.t = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; })), crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const part = (name, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(name, 4, "latin1"); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 3, 0, 0, 0], 8); const pal = Buffer.from(RAMPS.flatMap(([a, b]) => Array.from({ length: 16 }, (_, i) => a.map((v, k) => Math.round(v + (b[k] - v) * i / 15))).flat()));
  const raw = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) px.copy(raw, y * (w + 1) + 1, y * w, (y + 1) * w);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part("IHDR", head), part("PLTE", pal), part("IDAT", zlib.deflateSync(raw, { level: 9 })), part("IEND", Buffer.alloc(0))]);
}

/** Vẽ cả tin. Trả về { data, w, h, missed }: missed là các chữ không vẽ được, đã bỏ qua. */
function draw(text) {
  const wide = WIDE - 2 * PAD, missed = new Set(), clean = String(text).split("\n").map(l => [...l].filter(c => faceOf(c, false) || (c.trim() && missed.add(c), false)).join("").trimEnd()), blocks = clean.map(l => (l.trim() ? wrap(l.trim(), wide, SIZE) : null)), foot = wrap(NOTE, wide, FOOT);
  let tall = HEAD + GAP; for (const b of blocks) tall += b ? b.length * LINE + 8 : GAP; tall += GAP + foot.length * 38 + 30; if (tall > MAX_TALL) throw new Error("tin quá dài để chụp thành một ảnh");
  const px = Buffer.alloc(WIDE * tall); px.fill(32, 0, WIDE * HEAD); let y = HEAD + GAP;
  const put = (run, x, base, size, ramp) => { let at = x; for (const [c, bold, w] of run) { if (c !== " ") { const sub = Math.floor((at - Math.floor(at)) * 4), s = stamp(c, size, bold, sub), X = Math.floor(at) - s.left, Y = base - s.top; for (let r = 0; r < s.h; r++) { const q = (Y + r) * WIDE + X; if (Y + r < 0 || Y + r >= tall) continue; for (let k = 0; k < s.w; k++) { const v = s.cov[r * s.w + k]; if (v && X + k >= 0 && X + k < WIDE && v > (px[q + k] & 15)) px[q + k] = ramp(bold) * 16 + v; } } } at += w; } };
  const runOf = (t, size, bold) => [...t].map(c => [c, bold, wideOf(c, size, bold)]); put(runOf(TITLE, 42, true), PAD, 71, 42, () => 2);
  for (const b of blocks) { if (!b) { y += GAP; continue; } for (const l of b) { put(l.run, PAD + l.x, y + 43, SIZE, bold => (bold ? 1 : 0)); y += LINE; } y += 8; }
  y += GAP; px.fill(0x33, (y - 8) * WIDE + PAD, (y - 8) * WIDE + WIDE - PAD); for (const l of foot) { put(l.run, PAD + l.x, y + 30, FOOT, () => 3); y += 38; }
  return { data: png(WIDE, tall, px), w: WIDE, h: tall, missed: [...missed].slice(0, 20) };
}

/** Luồng vẽ: mở khi có việc, rảnh 5 giây thì đóng để trả bộ nhớ. */
class Drawer {
  constructor() { this.worker = null; this.jobs = new Map(); this.n = 0; }
  draw(text) {
    clearTimeout(this.idle); const w = this.worker || this._open(), id = ++this.n;
    return new Promise((ok, no) => { const slow = setTimeout(() => this._fail(new Error("vẽ ảnh quá lâu")), SLOW_MS); this.jobs.set(id, { ok, no, slow }); w.ref(); w.postMessage({ id, text }); });
  }
  _open() {
    const w = this.worker = new Worker(__filename, { workerData: { textDraw: true } });
    w.on("message", r => { const j = this.jobs.get(r.id); if (!j) return; this.jobs.delete(r.id); clearTimeout(j.slow); if (!this.jobs.size) { w.unref(); this.idle = setTimeout(() => this.stop(), IDLE_MS); this.idle.unref(); } if (r.error) j.no(new Error(r.error)); else j.ok({ ...r, data: Buffer.from(r.data) }); });
    w.on("error", err => this._fail(err)); w.on("exit", () => { if (this.worker === w) this._fail(new Error("luồng vẽ ảnh dừng")); }); return w;
  }
  _fail(err) { const w = this.worker; this.worker = null; for (const j of this.jobs.values()) { clearTimeout(j.slow); j.no(err); } this.jobs.clear(); if (w) w.terminate(); }
  async stop() { clearTimeout(this.idle); const w = this.worker; this.worker = null; for (const j of this.jobs.values()) { clearTimeout(j.slow); j.no(new Error("web đang dừng")); } this.jobs.clear(); if (w) await w.terminate(); }
}
if (!isMainThread && workerData && workerData.textDraw) parentPort.on("message", ({ id, text }) => { try { parentPort.postMessage({ id, ...draw(text) }); } catch (err) { parentPort.postMessage({ id, error: String(err && err.message).slice(0, 200) }); } });

module.exports = { Drawer, draw, NOTE, TITLE };
