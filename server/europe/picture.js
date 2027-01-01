/**
 * Xem điểm ảnh của trang giấy: phóng chữ nhỏ cho dễ đọc, tìm đường kẻ bảng để biết chữ nào nằm trong ô nào.
 * Viết bằng JS thuần vì web chạy trong Termux trên Android. Ảnh ở đây luôn là ảnh xám: { w, h, g } với g là một byte mỗi điểm.
 */
const zlib = require("zlib");

/** Ảnh xám PNG 8 bit do tesseract trả về. Kiểu khác thì trả null để đọc theo cách cũ. */
function fromPng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47 || buf[24] !== 8 || buf[25] !== 0 || buf[28] !== 0) return null;
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), parts = []; for (let i = 8; i + 12 <= buf.length;) { const n = buf.readUInt32BE(i); if (buf.toString("latin1", i + 4, i + 8) === "IDAT") parts.push(buf.subarray(i + 8, i + 8 + n)); i += 12 + n; }
  const raw = zlib.inflateSync(Buffer.concat(parts)), g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const at = y * (w + 1), way = raw[at], row = y * w, above = row - w;
    for (let x = 0; x < w; x++) {
      const v = raw[at + 1 + x], a = x ? g[row + x - 1] : 0, b = y ? g[above + x] : 0; let add = 0;
      if (way === 1) add = a; else if (way === 2) add = b; else if (way === 3) add = (a + b) >> 1;
      else if (way === 4) { const c = x && y ? g[above + x - 1] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      g[row + x] = v + add;
    }
  }
  return { w, h, g };
}
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crcOf = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** Ảnh màu vẽ từ trang PDF thành tệp PNG để trình duyệt hiện được. */
function toPng({ width: w, height: h, data }) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0, i = 0, k = 0; y < h; y++) { k++; for (let x = 0; x < w; x++, i += 4) { raw[k++] = data[i + 2]; raw[k++] = data[i + 1]; raw[k++] = data[i]; } }
  const part = (name, body) => { const b = Buffer.concat([Buffer.from(name, "latin1"), body]), out = Buffer.alloc(b.length + 8); out.writeUInt32BE(body.length, 0); b.copy(out, 4); out.writeUInt32BE(crcOf(b), b.length + 4); return out; }, head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", head), part("IDAT", zlib.deflateSync(raw, { level: 2 })), part("IEND", Buffer.alloc(0))]);
}
/** Ảnh vẽ từ trang PDF: bốn byte mỗi điểm. */
function fromBitmap({ width: w, height: h, data }) { const g = new Uint8Array(w * h); for (let i = 0, k = 0; k < g.length; i += 4, k++) g[k] = (data[i] * 28 + data[i + 1] * 151 + data[i + 2] * 77) >> 8; return { w, h, g }; }
const toPgm = ({ w, h, g }) => Buffer.concat([Buffer.from(`P5\n${w} ${h}\n255\n`, "latin1"), g]);

/** Phóng to theo cách nội suy hai chiều. */
function enlarge({ w, h, g }, k) {
  if (k <= 1.05) return { w, h, g }; const W = Math.round(w * k), H = Math.round(h * k), out = new Uint8Array(W * H), xs = new Int32Array(W), xf = new Int32Array(W);
  for (let x = 0; x < W; x++) { const s = Math.min(w - 1.001, Math.max(0, (x + 0.5) / k - 0.5)); xs[x] = s; xf[x] = (s - xs[x]) * 256; }
  for (let y = 0; y < H; y++) {
    const s = Math.min(h - 1.001, Math.max(0, (y + 0.5) / k - 0.5)), y0 = s | 0, f = ((s - y0) * 256) | 0, a = y0 * w, b = a + w;
    for (let x = 0, o = y * W; x < W; x++, o++) { const i = xs[x], t = xf[x], up = g[a + i] * (256 - t) + g[a + i + 1] * t, down = g[b + i] * (256 - t) + g[b + i + 1] * t; out[o] = (up * (256 - f) + down * f) >> 16; }
  }
  return { w: W, h: H, g: out };
}

/** Xoay thẳng ảnh chụp nghiêng. slope: độ dốc của dòng chữ, đi sang phải một điểm thì xuống bấy nhiêu điểm. */
function straighten({ w, h, g }, slope) {
  const out = new Uint8Array(w * h).fill(255), n = Math.hypot(1, slope), cos = 1 / n, sin = slope / n, cx = w / 2, cy = h / 2;
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
    const dx = x - cx, dy = y - cy, sx = dx * cos - dy * sin + cx, sy = dx * sin + dy * cos + cy, x0 = Math.floor(sx), y0 = Math.floor(sy); if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) continue;
    const fx = sx - x0, fy = sy - y0, k = y0 * w + x0; out[o] = (g[k] * (1 - fx) + g[k + 1] * fx) * (1 - fy) + (g[k + w] * (1 - fx) + g[k + w + 1] * fx) * fy;
  }
  return { w, h, g: out };
}

/** Phần của đoạn từ a tới b thật sự nhìn thấy nét kẻ. */
const seen = (runs, a, b) => { const hit = new Uint8Array(Math.max(1, b - a)); for (const l of runs) for (let i = Math.max(l.a, a); i < Math.min(l.b, b); i++) hit[i - a] = 1; let n = 0; for (const x of hit) n += x; return n / hit.length; };

/**
 * Các đường kẻ dài, theo một chiều. Điểm thuộc đường kẻ khi đậm hơn hẳn cả hai bên của nó, nên chữ trên nền màu và mép hai mảng màu không bị nhận nhầm.
 * Ảnh chụp hơi nghiêng thì đường kẻ lệch dần từng điểm, vẫn nối lại được. Trả về [{ a, b, p, thick }]: chạy từ a tới b, ở vị trí p.
 */
function rulesOf({ w, h, g }, across, least) {
  const N = across ? w : h, M = across ? h : w, at = across ? (i, p) => p * w + i : (i, p) => i * w + p, step = across ? w : 1, gap = 5, runs = [];
  for (let p = 0; p < M; p++) {
    let from = -1, miss = 0, last = 0;
    for (let i = 0; i < N + 3; i++) { // chạy quá mép để đường kẻ sát mép ảnh cũng được chốt lại
      let ink = false; if (i < N) { const k = at(i, p), v = g[k] + 28; ink = (p < gap || v < g[k - gap * step]) && (p >= M - gap || v < g[k + gap * step]) && g[k] < 215; }
      if (ink) { if (from < 0) from = i; last = i; miss = 0; } else if (from >= 0 && ++miss > 2) { if (last - from >= 16) runs.push({ a: from, b: last, p }); from = -1; miss = 0; }
    }
  }
  // Nối các đoạn cùng một đường: chồng lên nhau hoặc nối đuôi, lệch nhau vài điểm.
  runs.sort((x, y) => x.a - y.a); const lines = [];
  for (const r of runs) {
    const l = lines.find(o => r.a <= o.b + 6 && Math.min(Math.abs(r.p - o.lo), Math.abs(r.p - o.hi), r.p >= o.lo && r.p <= o.hi ? 0 : 99) <= 2 && o.hi - o.lo <= 6 + (o.b - o.a) * 0.04);
    if (l) { l.b = Math.max(l.b, r.b); l.lo = Math.min(l.lo, r.p); l.hi = Math.max(l.hi, r.p); l.sum += (r.b - r.a) * r.p; l.n += r.b - r.a; l.runs.push(r); } else lines.push({ a: r.a, b: r.b, lo: r.p, hi: r.p, sum: (r.b - r.a) * r.p, n: r.b - r.a, runs: [r] });
  }
  // Chữ chạm vào đường kẻ làm đường đứt ra từng khúc: các khúc thẳng hàng, cách nhau không xa thì vẫn là một đường.
  const solid = lines.filter(l => l.n >= (l.b - l.a) * 0.7).map(l => ({ a: l.a, b: l.b, p: Math.round(l.sum / l.n), lo: l.lo, hi: l.hi, n: l.n, runs: l.runs })).sort((x, y) => y.b - y.a - (x.b - x.a)), out = [];
  while (solid.length) {
    const o = solid.shift(); out.push(o);
    for (let k; (k = solid.findIndex(l => Math.abs(o.p - l.p) <= 2 && Math.max(l.a - o.b, o.a - l.b) <= Math.max(24, (o.b - o.a) * 0.1))) >= 0;) { const [l] = solid.splice(k, 1); o.a = Math.min(o.a, l.a); o.b = Math.max(o.b, l.b); o.lo = Math.min(o.lo, l.lo); o.hi = Math.max(o.hi, l.hi); o.n += l.n; o.runs.push(...l.runs); }
  }
  return { long: out.filter(l => l.b - l.a >= least && seen(l.runs, l.a, l.b) >= (across ? 0.5 : 0.75)), runs };
}
/** Xóa đường kẻ để máy không đọc thành chữ "|", "l". Thay bằng màu nền ở hai bên đường. */
function erase({ w, h, g }, rules, across) {
  for (const l of rules) for (const r of l.runs) for (let i = r.a; i <= r.b; i++) for (let d = -2; d <= 2; d++) {
    const p = r.p + d; if (p < 0 || p >= (across ? h : w)) continue; const k = across ? p * w + i : i * w + p, s = across ? w : 1, n = across ? h : w, q = across ? p : p;
    const x = q >= 6 ? g[k - 6 * s] : 255, y = q < n - 6 ? g[k + 6 * s] : 255; g[k] = Math.max(x, y);
  }
}

const near = (list, d) => { const out = []; for (const v of [...list].sort((a, b) => a - b)) { const l = out[out.length - 1]; if (l && v - l[l.length - 1] <= d) l.push(v); else out.push([v]); } return out.map(l => Math.round(l.reduce((a, b) => a + b, 0) / l.length)); };
/** Các bảng có kẻ ô: { x0, y0, x1, y1, cells: [{ x0, y0, x1, y1, r, c, rows, cols }] }. Ô gộp có rows, cols lớn hơn 1. */
function tablesOf(img) {
  const { w, h } = img, pad = Math.max(6, w / 120); const hr = rulesOf(img, true, Math.max(40, w / 18)), vr = rulesOf(img, false, Math.max(22, w / 44)); let H = hr.long, V = vr.long;
  // Ảnh cắt lấy một hàng của bảng: mép trên và mép dưới của ảnh là đường kẻ.
  if (V.some(l => l.a <= 3 && l.b >= h - 4)) for (const p of [0, h - 1]) if (!H.some(l => Math.abs(l.p - p) <= pad)) { const l = { a: 0, b: w - 1, p, lo: p, hi: p, n: w, runs: [] }; H.push(l); hr.runs.push(l); }
  // Nét chữ của tựa đề nằm thẳng hàng với đường dọc thì bị nối vào đầu đường đó: giữa hai khúc có chỗ hở thì cắt về đường ngang gần nhất.
  V = V.map(l => { const mid = H.map(o => o.p).filter(p => p > l.a + pad && p < l.b - pad).sort((x, y) => x - y), free = e => e > 3 && e < h - 4 && !H.some(o => Math.abs(o.p - e) <= pad), first = mid[0], last = mid[mid.length - 1]; return mid.length ? { ...l, a: free(l.a) && seen(l.runs, l.a, first) < 0.9 ? first : l.a, b: free(l.b) && seen(l.runs, last, l.b) < 0.9 ? last : l.b } : l; });
  // Đường của bảng phải chạm ít nhất hai đường theo chiều kia, hoặc chạy ra tới mép ảnh khi ảnh chỉ cắt một góc bảng. Gạch chân, nét chữ, cạnh đồ vật trong ảnh thì không.
  for (let n = -1; n !== H.length + V.length;) {
    n = H.length + V.length; const at = (l, others, size) => [...others.filter(o => o.p >= l.a - pad && o.p <= l.b + pad && l.p >= o.a - pad && l.p <= o.b + pad).map(o => o.p), ...(l.a <= 3 ? [l.a] : []), ...(l.b >= size - 4 ? [l.b] : [])];
    const meets = (l, others, size) => at(l, others, size).length >= 2;
    // Đường dọc thật thì bắt đầu và dừng ở đường ngang. Nét chữ cao dừng lưng chừng ô.
    const ends = l => [l.a, l.b].every(e => { const d = Math.min(...H.map(o => Math.abs(o.p - e)), e, h - 1 - e); return d <= pad || d <= (l.b - l.a) * 0.08; });
    H = H.filter(l => meets(l, V, w)); V = V.filter(l => meets(l, H, h) && ends(l));
  }
  const all = [...H.map(l => ({ l, across: true, x0: l.a, x1: l.b, y0: l.lo, y1: l.hi })), ...V.map(l => ({ l, across: false, x0: l.lo, x1: l.hi, y0: l.a, y1: l.b }))];
  // Đường chạm nhau là cùng một bảng.
  const group = all.map((_, i) => i), root = i => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const a = all[i], b = all[j]; if (a.across !== b.across && a.x0 - pad <= b.x1 && b.x0 - pad <= a.x1 && a.y0 - pad <= b.y1 && b.y0 - pad <= a.y1) group[root(i)] = root(j); }
  const sets = {}; all.forEach((x, i) => (sets[root(i)] = sets[root(i)] || []).push(x)); const tables = [];
  for (const set of Object.values(sets)) {
    const hs = set.filter(x => x.across).map(x => x.l), vs = set.filter(x => !x.across).map(x => x.l); if (!vs.length) continue;
    // Mép bảng là chỗ có ít nhất hai đường cùng dừng: một nét chữ dính vào đầu đường kẻ không kéo bảng dài ra.
    const second = (list, way) => { const s = [...list].sort((a, b) => way * (a - b)); return s[Math.min(1, s.length - 1)]; }, lo = (l, k) => Math.min(...l.map(x => x.p), second(k.map(x => x.a), 1)), hi = (l, k) => Math.max(...l.map(x => x.p), second(k.map(x => x.b), -1));
    const box = { x0: hs.length ? lo(vs, hs) : vs[0].p, x1: hs.length ? hi(vs, hs) : vs[0].p, y0: lo(hs, vs), y1: hi(hs, vs) };
    const xs = near([box.x0, box.x1, ...vs.map(l => l.p)], pad), ys = near([box.y0, box.y1, ...hs.map(l => l.p)], pad), C = xs.length - 1, R = ys.length - 1; if (C < 2 || R < 1 || C * R < 2 || C > 40 || R > 200) continue;
    // Tính trên từng khúc nhìn thấy thật, vì đường nối ở trên có thể bắc qua một ô gộp.
    const covered = (list, p, a, b, part) => seen(list.filter(l => Math.abs(l.p - p) <= pad / 2 + 1), a, b) >= part;
    const own = Array.from({ length: R * C }, (_, i) => i), top = i => { while (own[i] !== i) i = own[i]; return i; }, join = (i, j) => { const a = top(i), b = top(j); if (a !== b) own[Math.max(a, b)] = Math.min(a, b); };
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { if (c + 1 < C && !covered(vr.runs, xs[c + 1], ys[r], ys[r + 1], 0.7)) join(r * C + c, r * C + c + 1); if (r + 1 < R && !covered(hr.runs, ys[r + 1], xs[c], xs[c + 1], 0.3)) join(r * C + c, (r + 1) * C + c); }
    const cells = {}; for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const k = top(r * C + c), o = cells[k] = cells[k] || { r, c, r1: r, c1: c }; o.r = Math.min(o.r, r); o.c = Math.min(o.c, c); o.r1 = Math.max(o.r1, r); o.c1 = Math.max(o.c1, c); }
    tables.push({ ...box, R, C, cells: Object.values(cells).map(o => ({ r: o.r, c: o.c, rows: o.r1 - o.r + 1, cols: o.c1 - o.c + 1, x0: xs[o.c], x1: xs[o.c1 + 1], y0: ys[o.r], y1: ys[o.r1 + 1] })), rules: [hs, vs] });
  }
  const area = t => (t.x1 - t.x0) * (t.y1 - t.y0), inside = (a, b) => a !== b && a.x0 >= b.x0 - pad && a.x1 <= b.x1 + pad && a.y0 >= b.y0 - pad && a.y1 <= b.y1 + pad && area(a) < area(b);
  return tables.filter(t => !tables.some(o => inside(t, o))).sort((a, b) => a.y0 - b.y0);
}

/** Cắt riêng một ô, kéo đậm nhạt cho rõ và luôn đưa về chữ đen trên nền trắng, để đọc lại ô mà lượt đọc cả trang chưa rõ. */
function crop({ w, h, g }, { x0, y0, x1, y1 }, tall = 44) {
  const l = Math.max(0, Math.round(x0) + 3), t = Math.max(0, Math.round(y0) + 3), W = Math.min(w, Math.round(x1) - 2) - l, H = Math.min(h, Math.round(y1) - 2) - t; if (W < 12 || H < 8) return null;
  const count = new Uint32Array(256); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) count[g[(t + y) * w + l + x]]++;
  const at = part => { let n = part * W * H; for (let v = 0; v < 256; v++) if ((n -= count[v]) <= 0) return v; return 255; }, dark = at(0.005), light = at(0.995), back = at(0.5), flip = back - dark < light - back; if (light - dark < 40) return null; // ô trống
  const from = flip ? light : dark, to = back, pad = 14, out = { w: W + pad * 2, h: H + pad * 2, g: new Uint8Array((W + pad * 2) * (H + pad * 2)).fill(255) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.g[(y + pad) * out.w + x + pad] = Math.max(0, Math.min(255, ((g[(t + y) * w + l + x] - from) * 255) / (to - from || 1)));
  return enlarge(out, Math.max(1, Math.min(4, (tall * 1.6) / Math.min(H, 40))));
}

/** Hàng ở gần giữa ảnh mà cả hàng cùng một màu, tức là khoảng trống giữa hai dòng chữ. Trả về 0 khi không có chỗ nào cắt được mà không chạm chữ. */
function gapRow({ w, h, g }, least = 6) {
  const flat = y => { let lo = 255, hi = 0; for (let x = 0, k = y * w; x < w; x += 2) { const v = g[k + x]; if (v < lo) lo = v; if (v > hi) hi = v; if (hi - lo > 40) return false; } return true; };
  const from = Math.round(h * 0.3), to = Math.round(h * 0.7); let best = 0, far = Infinity;
  for (let y = from, run = 0; y <= to; y++) { if (flat(y)) { run++; if (run >= least) { const at = y - (least >> 1), d = Math.abs(at - h / 2); if (d < far) { far = d; best = at; } } } else run = 0; } return best;
}

module.exports = { gapRow, fromPng, fromBitmap, toPng, toPgm, enlarge, straighten, tablesOf, erase, crop };
