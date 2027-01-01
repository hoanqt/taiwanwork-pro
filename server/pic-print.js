/**
 * Vân tay ảnh: nhận ra một ảnh đơn hàng đã có trên web mà không cần đọc chữ trong ảnh. Chỉ có ở web hai tab.
 * Đọc chữ trong một ảnh mất chừng 10 giây trên điện thoại giữ web; khách và cán bộ phần lớn lại dán đúng ảnh đang có trên web, chỉ bị Zalo thu nhỏ, nén lại. So vân tay thì có kết quả ngay.
 *
 * Vân tay là ảnh xám thu về 32 x 64 ô kèm tỷ lệ rộng trên cao, từ đó không dựng lại được chữ hay mặt người. Trình duyệt tự tính (public-hai-ben/van-anh.js, hai nơi phải tính giống nhau) rồi chỉ gửi vân tay lên.
 * Đo ngày 01/01/2027 trên 188 ảnh đơn đang đăng, nén lại như gửi qua Zalo: cùng một ảnh lệch nhiều nhất 4, hai đơn khác nhau lệch ít nhất 18. Hai đơn chép cùng một mẫu, chỉ khác con số, thì lệch 1 tới 2:
 * vân tay không phân biệt được, nên khi có hai đơn cùng khớp thì coi như chưa biết và để phần đọc chữ quyết định.
 * Vân tay của từng tệp nằm cạnh tệp gốc, tên SỐ.khach-van, nên xóa tệp là xóa theo.
 */
const fs = require("fs");
const path = require("path");
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");

const W = 32, H = 64, CELLS = W * H, NEAR = 8, CLEAR = 13, SHAPE = 0.03, REST_MS = 150, SLOW_MS = 60e3, MAX_PAGES = 12, MAX_SENT = 2;

/** Ảnh màu bốn byte mỗi điểm thành vân tay. Chỗ trong suốt coi là nền trắng. */
function printOf({ width: w, height: h, data }) {
  if (w < W || h < H) return null; const d = Buffer.alloc(CELLS);
  for (let j = 0; j < H; j++) {
    const y0 = Math.floor(j * h / H), y1 = Math.max(y0 + 1, Math.floor((j + 1) * h / H));
    for (let i = 0; i < W; i++) {
      const x0 = Math.floor(i * w / W), x1 = Math.max(x0 + 1, Math.floor((i + 1) * w / W)); let sum = 0;
      for (let y = y0; y < y1; y++) for (let p = (y * w + x0) * 4, end = (y * w + x1) * 4; p < end; p += 4) { const a = data[p + 3] / 255; sum += (data[p] * 77 + data[p + 1] * 151 + data[p + 2] * 28) / 256 * a + 255 * (1 - a); }
      d[j * W + i] = Math.round(sum / ((y1 - y0) * (x1 - x0)));
    }
  }
  return { r: w / h, d };
}
/** Hai vân tay lệch nhau bao nhiêu (0 là y hệt). Khác khổ giấy hoặc lệch quá xa thì trả Infinity. */
function apart(a, b) {
  if (Math.abs(Math.log(a.r / b.r)) > SHAPE) return Infinity; let sum = 0; const most = CLEAR * CLEAR * CELLS;
  for (let i = 0; i < CELLS; i++) { const x = a.d[i] - b.d[i]; sum += x * x; if (sum > most) return Infinity; } return Math.sqrt(sum / CELLS);
}
/** Vân tay do trình duyệt gửi lên: [{ r, d }] với d là 2048 byte ghi kiểu base64. Sai dạng thì bỏ qua. Ảnh trơn một màu không nói lên điều gì nên cũng bỏ. */
function readPrints(list) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_SENT).flatMap(x => {
    const r = Number(x && x.r), d = x && typeof x.d === "string" && x.d.length < 3000 ? Buffer.from(x.d, "base64") : null; if (!d || d.length !== CELLS || !(r > 0.05 && r < 20)) return [];
    let lo = 255, hi = 0; for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo < 24 ? [] : [{ r, d }];
  });
}
const pack = list => Buffer.concat(list.map(p => { const head = Buffer.alloc(8); head.writeDoubleBE(p.r, 0); return Buffer.concat([head, p.d]); }));
const unpack = b => { const out = []; for (let i = 0; i + 8 + CELLS <= b.length; i += 8 + CELLS) out.push({ r: b.readDoubleBE(i), d: b.subarray(i + 8, i + 8 + CELLS) }); return out; };

/** Mở ảnh ở luồng phụ: giải nén ảnh mất vài trăm mili giây trên điện thoại, không được làm web đứng lại. */
function inThread(files) {
  return new Promise((ok, no) => {
    const w = new Worker(__filename, { workerData: { picPrint: files } }), slow = setTimeout(() => { w.terminate(); no(new Error("lấy vân tay quá lâu")); }, SLOW_MS), end = fn => v => { clearTimeout(slow); fn(v); };
    w.once("message", end(r => (r.error ? no(new Error(r.error)) : ok(r.prints.map(p => ({ r: p.r, d: Buffer.from(p.d) })))))); w.once("error", end(no)); w.once("exit", end(code => { if (code) no(new Error(`luồng vân tay dừng, mã ${code}`)); }));
  });
}
function decode(file) {
  const b = fs.readFileSync(file); if (b[0] === 0x89) return require("pngjs").PNG.sync.read(b, { checkCRC: false });
  if (b[0] === 0xff && b[1] === 0xd8) return require("jpeg-js").decode(b, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 60, maxMemoryUsageInMB: 700, tolerantDecoding: true }); return null; // WebP: máy này không giải nén được
}
if (!isMainThread && workerData && workerData.picPrint) {
  try { parentPort.postMessage({ prints: workerData.picPrint.flatMap(f => { const pic = decode(f), p = pic && printOf(pic); return p ? [p] : []; }) }); } catch (err) { parentPort.postMessage({ error: String(err && err.message).slice(0, 200) }); }
}

class PicPrints {
  /** sides: { dai_loan: kho tệp, chau_au: kho tệp }. */
  constructor({ db, sides, log = () => {}, make = inThread, rest = REST_MS }) { Object.assign(this, { db, sides, log, make, rest }); this.kept = {}; this.skip = new Set(); this.working = null; this.again = false; this.closed = false; }
  _file(side, id) { return path.join(this.sides[side].dir, `${id}.khach-van`); }
  /** Vân tay đã có của một bên, đọc từ đĩa một lần rồi giữ trong bộ nhớ: 300 ảnh chừng 1 MB. */
  _of(side) {
    if (this.kept[side]) return this.kept[side]; const m = this.kept[side] = new Map(), dir = this.sides[side].dir;
    if (fs.existsSync(dir)) for (const name of fs.readdirSync(dir)) { const x = /^(\d+)\.khach-van$/.exec(name); if (x) try { m.set(Number(x[1]), unpack(fs.readFileSync(path.join(dir, name)))); } catch { /* tệp hỏng thì lượt sau làm lại */ } } return m;
  }

  /** Lấy vân tay cho các tệp chưa có, lần lượt ở nền. */
  sweep() { if (this.closed) return Promise.resolve(0); if (this.working) { this.again = true; return this.working; } this.working = this._run().catch(err => { if (!this.closed) this.log("Lấy vân tay ảnh lỗi:", err.message); return 0; }).finally(() => { this.working = null; if (this.again && !this.closed) { this.again = false; this.sweep(); } }); return this.working; }
  async _run() {
    let n = 0;
    for (const [side, files] of Object.entries(this.sides)) {
      const have = this._of(side), rows = this.db.all(`SELECT * FROM ${files.T.files} WHERE on_disk=1 AND kind IN ('jpg','png','pdf') AND status NOT IN ('waiting','reading') ORDER BY id DESC`), live = new Set(rows.map(f => f.id)); for (const id of have.keys()) if (!live.has(id)) have.delete(id);
      for (const f of rows) {
        const key = `${side}${f.id}`; if (this.closed) return n; if (have.has(f.id) || this.skip.has(key)) continue;
        // PDF, ảnh to thì lấy từ bản đã làm cho khách: cùng một hình, mà nhẹ hơn. Chưa có bản đó thì ảnh lấy từ tệp gốc, PDF chờ lượt sau.
        const pages = []; for (let i = 1; i <= MAX_PAGES && fs.existsSync(files.guest._name(f.id, i)); i++) pages.push(files.guest._name(f.id, i)); if (!pages.length) { if (f.kind === "pdf") continue; pages.push(files._path(f)); }
        try { const list = await this.make(pages); if (this.closed) return n; if (!list.length) { this.skip.add(key); continue; } if (!this.db.get(`SELECT 1 AS x FROM ${files.T.files} WHERE id=? AND on_disk=1`, f.id)) continue; fs.writeFileSync(this._file(side, f.id), pack(list), { mode: 0o600 }); have.set(f.id, list); n++; }
        catch (err) { this.skip.add(key); if (!this.closed) this.log(`Không lấy được vân tay của tệp #${f.id}:`, err.message); }
        if (this.rest) await new Promise(ok => { const t = setTimeout(ok, this.rest); if (t.unref) t.unref(); });
      }
    }
    return n;
  }

  /**
   * sent: vân tay vừa nhận. links: [{ order_id, file_id }] là các ảnh được phép đem ra so. Trả về các đơn có đúng ảnh này: [{ order_id, percent }].
   * Nhiều đơn cùng dùng một tệp thì trả đủ. Hai tệp khác nhau của hai đơn khác nhau cùng khớp thì trả mảng trống, để phần đọc chữ phân biệt.
   */
  match(side, sent, links) {
    const have = this._of(side), best = new Map(); if (!sent.length) return [];
    for (const { file_id } of links) { if (best.has(file_id)) continue; let low = Infinity; for (const p of have.get(file_id) || []) for (const s of sent) low = Math.min(low, apart(p, s)); best.set(file_id, low); }
    const near = [...best].filter(x => x[1] < CLEAR).sort((a, b) => a[1] - b[1]); if (!near.length || near[0][1] > NEAR) return []; const [file, off] = near[0], mine = links.filter(l => l.file_id === file).map(l => l.order_id), own = new Set(mine);
    // Tệp khác mà cũng khớp: cùng nằm trong một đơn thì không sao (đơn đính hai lần một ảnh), ở đơn khác thì chưa chắc là đơn nào.
    if (near.slice(1).some(([f]) => links.some(l => l.file_id === f && !own.has(l.order_id)))) return []; return [...own].map(order_id => ({ order_id, percent: Math.round(100 - off / 2) }));
  }
  async stop() { this.closed = true; await Promise.allSettled([this.working].filter(Boolean)); }
}

module.exports = { PicPrints, printOf, readPrints, apart, W, H };
