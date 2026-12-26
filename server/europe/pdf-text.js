/**
 * Lấy chữ của trang PDF kèm chỗ đứng của từng chữ. Lấy chữ thẳng từ PDF thì bảng bị đổ thành từng cột rời nhau, không biết nội dung thuộc mục nào.
 * Có chỗ đứng rồi thì dùng chung cách xếp bảng với ảnh (ocr-layout.js), chỉ khác là chữ đúng tuyệt đối, không phải đoán từ điểm ảnh.
 */
const picture = require("./picture");
const { textFromBlocks } = require("./ocr-layout");

/** Từng chữ trên trang, vị trí tính theo điểm ảnh của bản vẽ rộng w cao h. */
function wordsAt(page, w, h) {
  const m = page.module, tp = m._FPDFText_LoadPage(page.pageIdx); if (!tp) return []; const mem = m.wasmExports.malloc(24), out = []; let cur = null;
  const spot = (x, y) => { m._FPDF_PageToDevice(page.pageIdx, 0, 0, w, h, 0, x, y, mem + 16, mem + 20); const v = new DataView(m.HEAPU8.buffer); return [v.getInt32(mem + 16, true), v.getInt32(mem + 20, true)]; };
  const close = () => { if (cur) out.push(cur); cur = null; };
  try {
    for (let i = 0, n = Math.min(m._FPDFText_CountChars(tp), 60000); i < n; i++) {
      const u = m._FPDFText_GetUnicode(tp, i); if (u <= 32 || u === 160 || u === 0xfffe || u === 0xffff) { close(); continue; }
      if (!m._FPDFText_GetLooseCharBox(tp, i, mem)) continue; const v = new DataView(m.HEAPU8.buffer), [l, t, r, b] = [0, 4, 8, 12].map(k => v.getFloat32(mem + k, true)), [ax, ay] = spot(l, t), [bx, by] = spot(r, b);
      const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y = (ay + by) / 2, half = Math.abs(by - ay) * 0.38; // khung của phông cao hơn nét chữ
      if (cur && (Math.abs((cur.y0 + cur.y1) / 2 - y) > half || x0 - cur.x1 > half * 0.7 || x0 < cur.x0)) close();
      const c = String.fromCodePoint(u); if (cur) { cur.text += c; cur.x1 = Math.max(cur.x1, x1); } else cur = { text: c, x0, x1, y0: y - half, y1: y + half };
    }
    close(); return out;
  } finally { m.wasmExports.free(mem); m._FPDFText_ClosePage(tp); }
}

/** Chữ của một trang. Trang có bảng, có hai cột tên mục và nội dung thì trả về dạng các ô cách nhau bằng tab; trang chữ thường thì giữ nguyên như PDF ghi. */
async function textOfPage(page, log = () => {}) {
  const flat = String(page.getText() || "").replace(/\r\n?/g, "\n");
  try {
    const { originalWidth: width } = page.getOriginalSize(), pic = await page.render({ scale: Math.min(3, Math.max(1, 1500 / (width || 600))), render: "bitmap" }), words = wordsAt(page, pic.width, pic.height); if (!words.length) return flat;
    const block = [{ paragraphs: [{ lines: [{ confidence: 99, words: words.map(({ text, ...bbox }) => ({ text, confidence: 99, bbox })) }] }] }], r = await textFromBlocks([block], picture.tablesOf(picture.fromBitmap(pic)));
    return r.text.includes("\t") ? r.text : flat;
  } catch (err) { log("Không xếp được bảng trong PDF:", err && err.message); return flat; }
}

module.exports = { textOfPage };
