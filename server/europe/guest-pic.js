/**
 * Làm bản ảnh đơn hàng dành cho khách từ ảnh gốc: bỏ thông tin ẩn (vị trí GPS, tên máy, ảnh kèm theo), xoay đúng chiều, thu gọn cho điện thoại mở nhanh, kèm một ảnh nhỏ.
 * Giải nén và nén ảnh tốn vài trăm mili giây trên điện thoại giữ web, nên chạy ở luồng riêng: gọi makePics(), tệp này tự mở chính nó làm luồng phụ.
 */
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");

const WIDE = 1600, TALL = 5200, SMALL = 360, KEEP = 900e3, SLOW_MS = 120e3;

/** Đi qua từng đoạn của tệp JPEG. Trả về { out: các đoạn giữ lại, turn: chiều chụp 1-8 }, hoặc null nếu tệp không theo khuôn. */
function jpegParts(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null; const out = [b.subarray(0, 2)]; let i = 2, turn = 1;
  while (i + 2 <= b.length) {
    if (b[i] !== 0xff) return null; const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m === 0xd9) { out.push(b.subarray(i, i + 2)); return { out, turn }; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
    if (i + 4 > b.length) return null; const size = b.readUInt16BE(i + 2), end = i + 2 + size; if (size < 2 || end > b.length) return null; const name = b.subarray(i + 4, Math.min(end, i + 16)).toString("latin1");
    if (m === 0xe1 && name.startsWith("Exif\0\0")) turn = exifTurn(b.subarray(i + 10, end)) || turn;
    // Giữ APP0 (khổ ảnh), bảng màu ICC và APP14 (cách ghi màu); các đoạn APP khác và ghi chú đều bỏ.
    if (!((m >= 0xe1 && m <= 0xef) || m === 0xfe) || name.startsWith("ICC_PROFILE") || (m === 0xee && name.startsWith("Adobe"))) out.push(b.subarray(i, end));
    i = end; if (m !== 0xda) continue;
    const from = i; while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7) && b[i + 1] !== 0xff)) i++; out.push(b.subarray(from, i)); // phần điểm ảnh, dừng ở đoạn kế
  }
  return null;
}
function exifTurn(t) {
  try { const le = t.toString("latin1", 0, 2) === "II", u16 = p => (le ? t.readUInt16LE(p) : t.readUInt16BE(p)), at = le ? t.readUInt32LE(4) : t.readUInt32BE(4); for (let k = 0, n = u16(at); k < n; k++) { const p = at + 2 + k * 12; if (u16(p) === 0x0112) { const v = u16(p + 8); return v >= 1 && v <= 8 ? v : 1; } } } catch { /* đoạn hỏng thì coi như không xoay */ } return 1;
}
/** WebP: bỏ đoạn EXIF, XMP rồi tắt hai cờ tương ứng. Máy này không giải nén được WebP nên giữ nguyên phần ảnh. */
function cleanWebp(b) {
  const out = []; let size = [0, 0]; const u24 = p => b[p] | (b[p + 1] << 8) | (b[p + 2] << 16);
  for (let i = 12; i + 8 <= b.length;) {
    const name = b.toString("latin1", i, i + 4), n = b.readUInt32LE(i + 4), end = Math.min(b.length, i + 8 + n + (n & 1)), part = Buffer.from(b.subarray(i, end)); i = end; if (name === "EXIF" || name === "XMP ") continue;
    if (name === "VP8X") { size = [u24(i - n + 4 - (n & 1)) + 1, u24(i - n + 7 - (n & 1)) + 1]; part[8] &= ~0x0c; }
    else if (!size[0] && name === "VP8 ") size = [part.readUInt16LE(14) & 0x3fff, part.readUInt16LE(16) & 0x3fff]; else if (!size[0] && name === "VP8L") { const v = part.readUInt32LE(9); size = [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1]; }
    out.push(part);
  }
  const body = Buffer.concat(out), head = Buffer.from("RIFF\0\0\0\0WEBP", "latin1"); head.writeUInt32LE(body.length + 4, 4); return { data: Buffer.concat([head, body]), w: size[0], h: size[1] };
}

/** Cắt phần thừa nằm sau đoạn cuối của tệp PNG, bộ giải nén gặp phần đó là báo hỏng. */
function pngOnly(b) { for (let i = 8; i + 12 <= b.length;) { const end = i + 12 + b.readUInt32BE(i); if (b.toString("latin1", i + 4, i + 8) === "IEND") return b.subarray(0, end); i = end; } return b; }

/** Xoay, lật theo chiều chụp ghi trong ảnh. */
function upright({ width: w, height: h, data }, turn) {
  if (turn <= 1) return { width: w, height: h, data }; const flip = turn >= 5, W = flip ? h : w, H = flip ? w : h, from = new Uint32Array(data.buffer, data.byteOffset, w * h), to = new Uint32Array(W * H);
  const at = { 2: (x, y) => [w - 1 - x, y], 3: (x, y) => [w - 1 - x, h - 1 - y], 4: (x, y) => [x, h - 1 - y], 5: (x, y) => [y, x], 6: (x, y) => [y, h - 1 - x], 7: (x, y) => [w - 1 - y, h - 1 - x], 8: (x, y) => [w - 1 - y, x] }[turn];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [a, b] = at(x, y); to[y * W + x] = from[b * w + a]; } return { width: W, height: H, data: new Uint8Array(to.buffer) };
}
/** Thu nhỏ bằng cách lấy trung bình cả vùng, để chữ trong bảng không bị răng cưa. Chỗ trong suốt thành nền trắng. */
function shrink({ width: w, height: h, data }, W, H) {
  const mid = new Float32Array(W * h * 3), out = Buffer.alloc(W * H * 4, 255), kx = w / W, ky = h / H;
  for (let x = 0; x < W; x++) {
    const a = x * kx, b = Math.min(w, a + kx), i0 = Math.floor(a), i1 = Math.min(w - 1, Math.ceil(b) - 1);
    for (let y = 0; y < h; y++) { let r = 0, g = 0, l = 0; for (let i = i0; i <= i1; i++) { const k = Math.min(i + 1, b) - Math.max(i, a), p = (y * w + i) * 4, o = data[p + 3] / 255, white = 255 * (1 - o); r += k * (data[p] * o + white); g += k * (data[p + 1] * o + white); l += k * (data[p + 2] * o + white); } const q = (y * W + x) * 3; mid[q] = r / (b - a); mid[q + 1] = g / (b - a); mid[q + 2] = l / (b - a); }
  }
  for (let y = 0; y < H; y++) {
    const a = y * ky, b = Math.min(h, a + ky), j0 = Math.floor(a), j1 = Math.min(h - 1, Math.ceil(b) - 1);
    for (let x = 0; x < W; x++) { let r = 0, g = 0, l = 0; for (let j = j0; j <= j1; j++) { const k = Math.min(j + 1, b) - Math.max(j, a), q = (j * W + x) * 3; r += k * mid[q]; g += k * mid[q + 1]; l += k * mid[q + 2]; } const p = (y * W + x) * 4, n = b - a; out[p] = r / n + 0.5; out[p + 1] = g / n + 0.5; out[p + 2] = l / n + 0.5; }
  }
  return { width: W, height: H, data: out };
}
const fit = (pic, wide, tall) => { const k = Math.min(1, wide / pic.width, tall / pic.height); return shrink(pic, Math.max(1, Math.round(pic.width * k)), Math.max(1, Math.round(pic.height * k))); };
const pack = (pic, quality) => Buffer.from(require("jpeg-js").encode(pic, quality).data);

/** { kind, buf } là ảnh gốc; { kind: "bitmap", width, height, buf } là trang PDF đã vẽ. Trả về { data, w, h, small }. small trống thì dùng luôn ảnh lớn. */
function make({ kind, buf, width, height, small }) {
  const b = Buffer.from(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength ?? buf.length), done = (pic, data = null) => { const big = data ? pic : fit(pic, WIDE, TALL); return { data: data || pack(big, 84), w: big.width, h: big.height, small: small ? pack(fit(big, SMALL, SMALL * 3), 78) : null }; };
  if (kind === "bitmap") return done({ width, height, data: b });
  if (kind === "webp") { const r = cleanWebp(b); if (!r.w || !r.h || r.data.length > 4e6) throw new Error("webp"); return { ...r, small: null }; }
  if (kind === "png") { const { PNG } = require("pngjs"); return done(PNG.sync.read(pngOnly(b), { checkCRC: false })); }
  if (kind !== "jpg") throw new Error(`không làm được từ ${kind}`);
  const parts = jpegParts(b), raw = require("jpeg-js").decode(b, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 60, maxMemoryUsageInMB: 700, tolerantDecoding: true }), pic = upright(raw, parts ? parts.turn : 1);
  // Ảnh vốn đã gọn thì không nén lại, chữ giữ nguyên độ nét.
  const same = parts && parts.turn === 1 && pic.width <= WIDE && pic.height <= TALL ? Buffer.concat(parts.out) : null; return done(pic, same && same.length <= KEEP ? same : null);
}

/** Làm một ảnh ở luồng phụ. */
function makePics(job) {
  return new Promise((ok, no) => {
    const w = new Worker(__filename, { workerData: job }), slow = setTimeout(() => { w.terminate(); no(new Error("làm ảnh quá lâu")); }, SLOW_MS);
    w.once("message", r => { clearTimeout(slow); if (r.error) no(new Error(r.error)); else ok({ ...r, data: Buffer.from(r.data), small: r.small ? Buffer.from(r.small) : null }); });
    w.once("error", err => { clearTimeout(slow); no(err); }); w.once("exit", code => { clearTimeout(slow); if (code) no(new Error(`luồng làm ảnh dừng, mã ${code}`)); });
  });
}
if (!isMainThread && workerData && workerData.guestPic) { try { parentPort.postMessage(make(workerData)); } catch (err) { parentPort.postMessage({ error: String(err && err.message).slice(0, 200) }); } }

module.exports = { makePics: job => makePics({ ...job, guestPic: true }), make, jpegParts };
