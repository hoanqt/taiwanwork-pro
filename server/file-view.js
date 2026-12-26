/**
 * Cho cán bộ xem tệp gốc ngay trong trang quản trị, không phải tải về. PDF được vẽ thành ảnh từng trang; Word, Excel, tệp chữ thì trả về các đoạn chữ và bảng.
 * Không bao giờ gửi HTML lấy từ tệp: trang quản trị tự dựng từ chữ, nên tệp lạ không chạy được gì trong web.
 */
const { AppError } = require("./errors");
const { toPng } = require("./europe/picture");
const { htmlBlocks, checkZip } = require("./europe/reader");

const MAX_PAGES = 40, WIDE = 1300, MAX_ROWS = 400, MAX_COLS = 40, MAX_TEXT = 200e3, MAX_PICS = 8, MAX_PIC = 6e6;
const gone = () => new AppError(422, "Chưa mở được tệp này để xem. Hãy tải tệp về máy.", "NO_VIEW");
const paras = t => String(t).slice(0, MAX_TEXT).replace(/\r\n?/g, "\n").split(/\n+/).map(x => x.trim()).filter(Boolean).map(text => ({ text }));
const cut = blocks => blocks.map(b => (b.rows ? { rows: b.rows.slice(0, MAX_ROWS).map(r => r.slice(0, MAX_COLS)) } : b));

/** { kind, pages: số trang PDF, blocks: [{ text } | { head } | { rows: [[{ text, across, down }]] } | { pic }], note } */
async function viewOf(reader, buf, kind) {
  try {
    if (["png", "jpg", "webp", "bmp"].includes(kind)) return { kind, note: "" };
    if (kind === "pdf") return await reader.withPdf(buf, doc => { const n = doc.getPageCount(); return { kind, pages: Math.min(n, MAX_PAGES), note: n > MAX_PAGES ? `Tệp có ${n} trang, chỉ xem được ${MAX_PAGES} trang đầu. Tải về để xem hết.` : "" }; });
    if (kind === "docx") {
      checkZip(buf); const mammoth = require("mammoth"), pics = []; let left = MAX_PIC;
      const { value } = await mammoth.convertToHtml({ buffer: buf }, { convertImage: mammoth.images.imgElement(async img => { const data = /png|jpe?g|webp|gif/.test(img.contentType) ? await img.read("base64") : ""; if (!data || pics.length >= MAX_PICS || (left -= data.length) < 0) return { src: "" }; pics.push(`data:${img.contentType};base64,${data}`); return { src: `anh:${pics.length - 1}` }; }) });
      return { kind, blocks: cut(htmlBlocks(value).map(b => (b.pic === undefined ? b : { pic: pics[b.pic] })).filter(b => b.pic !== undefined || b.text || b.rows)), note: "" };
    }
    if (kind === "xlsx") { checkZip(buf); const sheets = await require("read-excel-file/node").default(buf), text = v => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10).split("-").reverse().join("/") : String(v)); return { kind, blocks: cut(sheets.flatMap(s => { const rows = s.data.filter(r => r.some(v => text(v).trim())); return rows.length ? [{ head: s.sheet }, { rows: rows.map(r => r.map(v => ({ text: text(v) }))) }] : []; })), note: "" }; }
    const { text } = await reader.read(buf, kind === "txt" ? "tep.txt" : ""); return { kind, blocks: paras(text.replace(/\t/g, "   ")), note: "" };
  } catch (err) { if (err instanceof AppError && err.code !== "BAD_FILE") throw err; reader.log("Xem tệp lỗi:", err && err.message); throw gone(); }
}

/** Một trang PDF thành ảnh PNG. */
async function pageOf(reader, buf, n) {
  try {
    return await reader.withPdf(buf, async doc => {
      if (!(n >= 1 && n <= Math.min(doc.getPageCount(), MAX_PAGES))) throw new AppError(404, "Tệp không có trang này.");
      const page = doc.getPage(n - 1), { originalWidth: w, originalHeight: h } = page.getOriginalSize(), pic = await page.render({ scale: Math.min(3, WIDE / Math.max(1, w), 2600 / Math.max(1, h)), render: "bitmap" }); return toPng(pic);
    });
  } catch (err) { if (err instanceof AppError) throw err; reader.log("Vẽ trang PDF lỗi:", err && err.message); throw gone(); }
}

module.exports = { viewOf, pageOf };
