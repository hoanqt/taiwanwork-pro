/**
 * Lấy chữ ra khỏi tệp: ảnh, PDF, Word, Excel, tệp chữ. Tất cả chạy ngay trên máy giữ web, không gửi tệp cho dịch vụ nào.
 * Bảng được giữ dạng các ô cách nhau bằng tab, sang trang là \f, để server/europe/parser.js biết ô nào là tên mục, ô nào là nội dung.
 */
const path = require("path");
const { AppError } = require("../errors");
const { textFromBlocks, rawWords, shapeOf } = require("./ocr-layout");
const picture = require("./picture");
const { textOfPage } = require("./pdf-text");
const { fixSpelling } = require("./ocr-fix");
const { fixOcr } = require("./parser");

const MAX_BYTES = 20e6, MAX_UNZIPPED = 250e6, MAX_PIXELS = 60e6, MAX_PAGES = 15, MAX_SCANS = 8, PASS_MS = 180e3, MAX_CELLS = 24, IDLE_MS = 3 * 60e3;
/** Đọc nhanh: phóng ảnh tới bề rộng này, cao từ TALL thì cắt đôi, đọc ra ít hơn FEW chữ cái thì coi như chưa đọc được. */
const QUICK_WIDE = 2000, TALL = 1300, FEW = 120;
const bad = (m, code = "BAD_FILE") => new AppError(400, m, code);
const letters = t => (String(t).match(/[\p{L}\p{N}]/gu) || []).length;

const oldText = buf => (buf[0] === 0xff && buf[1] === 0xfe ? Buffer.from(buf).toString("utf16le").slice(1) : Buffer.from(buf).toString("utf8").replace(/^\ufeff/, ""));
/**
 * Bảng trong tệp .xls: [{ sheet, data }], cùng dạng với phần đọc .xlsx. Nhiều phần mềm xuất ra tệp tên .xls nhưng bên trong là một trang web có bảng, cũng đọc được.
 */
function oldSheets(buf) {
  if (buf.readUInt32BE(0) === 0xd0cf11e0) return require("./xls").sheetsOf(buf).map(s => ({ sheet: s.name, data: s.rows }));
  const html = oldText(buf).replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, ""); if (!/<table/i.test(html)) throw bad("Tệp .xls này là kiểu cũ chưa đọc được. Mở tệp bằng Excel, bấm Lưu thành (Save As), chọn dạng .xlsx rồi gửi lại.");
  return html.split(PARTS).filter(x => /^<table/i.test(x)).map(x => ({ sheet: "", data: filled(tableRows(x)).map(r => r.flatMap(c => [cellText(c), ...Array(Math.min(c.across, 50) - 1).fill(null)])) }));
}
/** Nhìn nội dung chứ không tin đuôi tệp. */
function kindOf(buf, name = "", more = false) {
  const h = buf.subarray(0, 16), hex = Buffer.from(h).toString("hex"), text = Buffer.from(h).toString("latin1"), ext = (/\.([a-z0-9]{2,5})$/i.exec(name) || [])[1]?.toLowerCase() || "";
  if (text.includes("%PDF") || Buffer.from(buf.subarray(0, 1024)).toString("latin1").includes("%PDF-")) return "pdf";
  if (hex.startsWith("89504e47")) return "png"; if (hex.startsWith("ffd8ff")) return "jpg"; if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return "webp"; if (text.startsWith("BM") && ext === "bmp") return "bmp";
  if (text.slice(4, 8) === "ftyp" && /heic|heix|mif1|msf1|hevc/.test(text.slice(8, 12))) throw bad("Ảnh kiểu HEIC của iPhone chưa đọc được. Hãy chụp màn hình ảnh đó, hoặc gửi ảnh qua Zalo rồi tải về.");
  if (hex.startsWith("504b0304")) { const names = Buffer.from(buf).toString("latin1"); return names.includes("word/document") ? "docx" : names.includes("xl/workbook") ? "xlsx" : zipBad(); }
  if (more && (ext === "xls" ? hex.startsWith("d0cf11e0") || /<(?:html|table|\?xml|!doctype|meta)/i.test(oldText(buf.subarray(0, 4096))) : hex.startsWith("d0cf11e0") && buf.includes(Buffer.from("Workbook", "utf16le")) && !buf.includes(Buffer.from("WordDocument", "utf16le")))) return "xls";
  if (hex.startsWith("d0cf11e0")) { if (ext === "xls") throw bad("Tệp Excel đời cũ (.xls) chưa đọc được. Mở tệp, bấm Lưu thành (Save As), chọn dạng .xlsx rồi gửi lại."); return "doc"; }
  if (["txt", "csv", "tsv"].includes(ext)) return "txt";
  throw bad("Loại tệp này chưa đọc được. Hãy dùng ảnh (JPG, PNG), PDF, Word (.docx, .doc), Excel (.xlsx) hoặc tệp chữ (.txt).");
}
const zipBad = () => { throw bad("Tệp nén này không phải Word hay Excel. Hãy giải nén rồi gửi từng tệp."); };
/** Tệp Word, Excel là tệp nén. Cộng dung lượng thật ghi trong mục lục, quá lớn thì không mở, để không làm đầy bộ nhớ máy giữ web. */
function checkZip(buf) {
  let total = 0; for (let i = 0; (i = buf.indexOf("PK\u0001\u0002", i, "latin1")) >= 0 && i + 46 <= buf.length; i += 46) total += buf.readUInt32LE(i + 24);
  if (total > MAX_UNZIPPED) throw bad("Tệp này bung ra quá lớn nên không mở. Hãy chép phần đơn hàng sang một tệp mới.");
}
/** Kích thước ảnh đọc từ phần đầu tệp. */
function pixelsOf(buf, kind) {
  if (kind === "png") return buf.readUInt32BE(16) * buf.readUInt32BE(20);
  if (kind === "jpg") for (let i = 2; i + 9 < buf.length;) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return buf.readUInt16BE(i + 5) * buf.readUInt16BE(i + 7); i += m === 0xff || (m >= 0xd0 && m <= 0xd9) ? (m === 0xff ? 1 : 2) : 2 + buf.readUInt16BE(i + 2); }
  return 0;
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }, plain = s => s.replace(/<[^>]+>/g, "").replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, d, x, n) => (d || x ? String.fromCodePoint(parseInt(d || x, d ? 10 : 16)) : NAMED[n] ?? all)).replace(/[ \t\u00a0]+/g, " ").trim();
const linesOf = s => s.replace(/<li[^>]*>/gi, "\n- ").replace(/<br\s*\/?>|<\/(?:p|h\d|li|ul|ol|div)>/gi, "\n").split("\n").map(plain).filter(Boolean);
/** Bảng Word thành các hàng, mỗi ô kèm số cột và số hàng nó chiếm. */
const tableRows = html => (html.match(/<tr[\s\S]*?<\/tr>/gi) || []).map(row => [...row.matchAll(/<t[dh]([^>]*)>([\s\S]*?)<\/t[dh]>/gi)].map(([, attr, body]) => { const n = k => Math.min(200, Number((new RegExp(`${k}="(\\d+)"`, "i").exec(attr) || [])[1]) || 1); return { lines: linesOf(body), across: n("colspan"), down: n("rowspan") }; }));
const cellText = c => c.lines.map(x => x.replace(/^- /, "")).join("; ");
/**
 * Bảng liệt kê mỗi hàng một đơn hay một nghề: ô gộp nhiều hàng ("Hy Lạp" ghi một lần cho ba nghề) thì lặp lại ở từng hàng.
 * Bảng tên mục và nội dung thì không lặp, để các dòng dưới vẫn thuộc về mục đã ghi ở trên.
 */
function filled(rows) {
  const wide = Math.max(0, ...rows.map(r => r.reduce((n, c) => n + c.across, 0))), head = rows[0] || []; if (wide < 3 || head.length !== wide || rows.length < 3) return rows; const hold = [], out = [];
  for (const r of rows) { const line = [], rest = [...r]; for (let x = 0; x < wide;) { if (hold[x] && hold[x].left > 0) { hold[x].left--; line.push(hold[x].cell); x++; continue; } const c = rest.shift(); if (!c) { line.push({ lines: [], across: 1, down: 1 }); x++; continue; } for (let k = 0; k < c.across && x < wide; k++, x++) { hold[x] = { left: c.down - 1, cell: c }; line.push(k ? { lines: [], across: 1, down: 1 } : c); } } out.push(line); }
  return out;
}
const PARTS = /(<table[\s\S]*?<\/table>)/i;
/** HTML của mammoth thành chữ: mỗi đoạn một dòng, mỗi hàng của bảng một dòng với các ô cách nhau bằng tab. */
function htmlToText(html) {
  return html.split(PARTS).flatMap(part => (!/^<table/i.test(part) ? linesOf(part) : filled(tableRows(part)).flatMap(cells => (cells.length === 1 ? cells[0].lines : [cells.map(cellText).join("\t")])))).join("\n");
}
/** HTML của mammoth thành các đoạn chữ, bảng và ảnh, để xem lại tệp Word trong trang quản trị. */
const htmlBlocks = html => html.split(PARTS).flatMap(part => (/^<table/i.test(part) ? [{ rows: tableRows(part).map(r => r.map(c => ({ text: c.lines.join("\n"), across: c.across, down: c.down }))) }]
  : part.split(/(<img[^>]*>)/i).flatMap(x => { const pic = /^<img[^>]*src="anh:(\d+)"/i.exec(x); return pic ? [{ pic: Number(pic[1]) }] : linesOf(x).map(text => ({ text })); })));
const cell = v => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10).split("-").reverse().join("/") : String(v)).replace(/\s*\r?\n\s*/g, "; ").replace(/\t/g, " ").trim();

class FileReader {
  /** ocr: thay bằng bản giả khi kiểm thử. more: đọc thêm bảng nhiều cột không kẻ ô trong ảnh và tệp Excel đời cũ .xls, chỉ web hai tab bật. */
  constructor({ ocr = null, log = () => {}, more = false } = {}) { this.fake = ocr; this.log = log; this.more = more; this.engine = null; this.pair = null; this.pdf = null; this.idle = null; this.waiting = []; this.busy = false; }

  /**
   * Đọc lần lượt từng tệp: máy giữ web là điện thoại, đọc nhiều ảnh cùng lúc thì hết bộ nhớ.
   * first: có người đang chờ trước màn hình, đọc trước các tệp đọc ở nền. quick: chỉ cần tìm ra đơn nên ảnh đọc một lượt (xem _quick).
   */
  read(buf, name = "", { quick = false, first = quick } = {}) {
    return new Promise((ok, no) => {
      const job = { buf: Buffer.from(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength ?? buf.length), name, quick, first, ok, no }, at = first ? this.waiting.findIndex(j => !j.first) : -1;
      if (at < 0) this.waiting.push(job); else this.waiting.splice(at, 0, job); this._next();
    });
  }
  _next() { if (this.busy || !this.waiting.length) return; this.busy = true; const j = this.waiting.shift(); this._read(j.buf, j.name, j.quick).then(j.ok, j.no).finally(() => { this.busy = false; this._next(); }); }
  async _read(buf, name, quick = false) {
    if (!buf.length) throw bad("Tệp rỗng."); if (buf.length > MAX_BYTES) throw bad(`Tệp quá lớn, tối đa ${MAX_BYTES / 1e6} MB.`, "TOO_BIG");
    const kind = kindOf(buf, name, this.more);
    try {
      if (["png", "jpg", "webp", "bmp"].includes(kind)) { if (pixelsOf(buf, kind) > MAX_PIXELS) throw bad("Ảnh có kích thước quá lớn. Hãy chụp màn hình ảnh đó rồi gửi lại."); const r = await (quick && !this.fake ? this._quick(buf) : this._ocr(buf)); return { kind, ocr: true, ...r, note: r.text ? "" : "Không thấy chữ nào trong ảnh." }; }
      if (kind === "pdf") return { kind, ...await this._pdf(buf) };
      if (kind === "docx") return { kind, ...await this._docx(buf) };
      if (kind === "xlsx" || kind === "xls") { const sheets = await this.sheets(buf, kind); return { kind, ocr: false, note: "", text: sheets.map(s => s.data.map(r => r.map(cell)).filter(r => r.some(Boolean)).map(r => (r.filter(Boolean).length === 1 ? r.find(Boolean) : r.join("\t"))).join("\n")).filter(Boolean).join("\f") }; }
      if (kind === "doc") { const d = await new (require("word-extractor"))().extract(buf); return { kind, ocr: false, note: "", text: [d.getBody(), d.getTextboxes ? d.getTextboxes() : ""].join("\n").replace(/\u0007/g, "\t").replace(/\r/g, "\n") }; }
      return { kind, ocr: false, note: "", text: buf[0] === 0xff && buf[1] === 0xfe ? buf.toString("utf16le").slice(1) : buf.toString("utf8").replace(/^\ufeff/, "") };
    } catch (err) {
      if (err instanceof AppError) throw err; this.log(`Đọc tệp ${kind} lỗi:`, err && err.message);
      throw bad(/password|encrypt/i.test(err && err.message) ? "Tệp đang đặt mật khẩu nên không mở được." : err && err.code === "OLD_XLS" ? "Tệp này do Excel 95 trở về trước tạo ra nên chưa đọc được. Mở tệp bằng Excel, bấm Lưu thành (Save As), chọn dạng .xlsx rồi gửi lại." : err && err.code === "OCR_SLOW" ? "Ảnh này đọc quá lâu. Hãy cắt bớt phần thừa hoặc gửi ảnh nhỏ hơn." : "Không mở được tệp này. Tệp có thể bị hỏng, hãy lưu lại rồi thử lần nữa.");
    }
  }

  async _docx(buf) {
    checkZip(buf); const mammoth = require("mammoth"), pics = [];
    const r = await mammoth.convertToHtml({ buffer: buf }, { convertImage: mammoth.images.imgElement(async img => { if (pics.length < MAX_SCANS && /png|jpe?g|webp/.test(img.contentType)) pics.push(Buffer.from(await img.read("base64"), "base64")); return { src: "" }; }) });
    let text = htmlToText(r.value), ocr = false, confidence;
    // Nhiều người dán ảnh thông báo vào Word rồi gửi. Có sẵn chữ thì không đọc ảnh, vì ảnh trong đó thường là logo.
    if (letters(text) < 150) for (const p of pics.filter(p => p.length > 15e3)) { const x = await this._ocr(p); if (letters(x.text) > 30) { text += `\f${x.text}`; ocr = true; confidence = Math.min(confidence ?? 100, x.confidence); } }
    return { text: text.trim(), ocr, confidence, note: text.trim() ? "" : "Tệp Word không có chữ." };
  }

  /** Các trang tính của tệp Excel: [{ sheet, data }]. */
  async sheets(buf, kind) { if (kind === "xls") return oldSheets(buf); checkZip(buf); return require("read-excel-file/node").default(buf); }
  /** Mở một tệp PDF, làm việc với nó rồi đóng lại. */
  async withPdf(buf, work) {
    if (!this.pdf) { const { PDFiumLibrary } = require("@hyzyla/pdfium"); this.pdf = await PDFiumLibrary.init(); }
    const doc = await this.pdf.loadDocument(buf); try { return await work(doc); } finally { doc.destroy(); }
  }
  async _pdf(buf) {
    const out = []; let scans = 0, ocr = false, confidence, note = "";
    await this.withPdf(buf, async doc => {
      const total = doc.getPageCount(); if (total > MAX_PAGES) note = `Tệp có ${total} trang, chỉ đọc ${MAX_PAGES} trang đầu.`;
      for (let i = 0; i < Math.min(total, MAX_PAGES); i++) {
        const page = doc.getPage(i); if (letters(page.getText()) >= 40) { out.push(await textOfPage(page, this.log)); continue; }
        if (scans++ >= MAX_SCANS) { note = `Chỉ đọc được ${MAX_SCANS} trang ảnh đầu tiên.`; continue; }
        const { originalWidth: width } = page.getOriginalSize(), scale = Math.min(3, Math.max(1, 1700 / (width || 600))), pic = await page.render({ scale, render: "bitmap" }), r = await this._ocr(grayImage(pic));
        out.push(r.text); ocr = true; confidence = Math.min(confidence ?? 100, r.confidence);
      }
    });
    const text = out.join("\f").trim(); return { text, ocr, confidence, note: note || (letters(text) ? "" : "Tệp PDF không có chữ.") };
  }

  _worker() {
    const T = require("tesseract.js"), data = path.join(path.dirname(require.resolve("@tesseract.js-data/vie/package.json")), "4.0.0_best_int");
    return T.createWorker("vie", 1, { langPath: data, gzip: true, cacheMethod: "none", errorHandler: e => this.log("Bộ đọc chữ trong ảnh:", e && (e.message || e)) });
  }
  async _engine() { clearTimeout(this.idle); return this.engine || (this.engine = await this._worker()); }
  /** Chạy một lượt đọc có hạn giờ. Quá giờ hay lỗi thì tắt bộ đọc, lượt sau mở lại; đọc xong để yên 3 phút thì trả bộ nhớ. */
  async _timed(work) {
    let timer;
    try { work.catch(() => {}); return await Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error("đọc quá lâu"), { code: "OCR_SLOW" })), PASS_MS * 2); })]); }
    catch (err) { await this.stop(); throw err; }
    finally { clearTimeout(timer); if (this.engine) { this.idle = setTimeout(() => this.stop(), IDLE_MS); if (this.idle.unref) this.idle.unref(); } }
  }
  /**
   * Đọc nhanh cho việc tìm đơn: chỉ cần đủ chữ để nhận ra đơn, không cần đúng từng ô. Đọc một lượt thay vì hai, ảnh dài thì cắt đôi ở chỗ không có chữ rồi hai bộ đọc làm cùng lúc.
   * Đo trên 30 ảnh đơn thật: tìm ra đúng các đơn như cách đọc đủ. Ảnh nền đậm, chữ mờ đọc ra quá ít thì đọc lại theo cách đủ.
   */
  async _quick(buf) {
    const w = await this._engine(), img = await this._gray(w, buf); if (!img) return this._ocr(buf);
    const r = await this._timed((async () => {
      const tables = picture.tablesOf(img); for (const t of tables) { picture.erase(img, t.rules[0], true); picture.erase(img, t.rules[1], false); }
      const scale = Math.max(1, Math.min(3, QUICK_WIDE / img.w)), big = picture.enlarge(img, scale), cut = big.h >= TALL ? picture.gapRow(big) : 0;
      const see = async (one, part) => { await one.setParameters({ tessedit_pageseg_mode: "4", preserve_interword_spaces: "1", thresholding_method: "0", debug_file: "/dev/null" }); return (await one.recognize(picture.toPgm(part), {}, { blocks: true, text: false })).data.blocks || []; };
      let blocks;
      if (!cut) blocks = await see(w, big);
      else {
        const part = (y0, y1) => ({ w: big.w, h: y1 - y0, g: big.g.subarray(y0 * big.w, y1 * big.w) }), [top, low] = await Promise.all([see(w, part(0, cut)), (async () => see(this.pair || (this.pair = await this._worker()), part(cut, big.h)))()]);
        for (const b of low) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const x of l.words || []) { x.bbox.y0 += cut; x.bbox.y1 += cut; } blocks = [...top, ...low];
      }
      const grow = t => ({ ...t, x0: t.x0 * scale, x1: t.x1 * scale, y0: t.y0 * scale, y1: t.y1 * scale }); return textFromBlocks([blocks], tables.map(t => ({ ...grow(t), cells: t.cells.map(grow) })), null, { wide: this.more });
    })());
    return letters(r.text) < FEW || r.confidence < 55 ? this._ocr(buf) : { text: fixSpelling(fixOcr(r.text)), confidence: r.confidence };
  }
  /**
   * Đọc một ảnh. Tìm khung bảng, xóa đường kẻ, phóng chữ nhỏ rồi đọc hai lượt: lượt thường, và lượt bắt thêm chữ màu trên nền đậm hay gặp ở ảnh quảng cáo.
   * Ô bảng nào còn mờ thì cắt riêng ra đọc lại. page: ảnh xám đã có sẵn khi trang PDF được vẽ ra.
   */
  async _ocr(buf, page = null) {
    if (this.fake) return this.fake(buf);
    const w = await this._engine(), r = await this._timed((async () => {
      let img = page || await this._gray(w, buf), tables = [], input = buf, scale = 1; const whole = this.more && img ? { ...img, g: img.g.slice() } : null, passes = [];
      const ready = () => { tables = picture.tablesOf(img); for (const t of tables) { picture.erase(img, t.rules[0], true); picture.erase(img, t.rules[1], false); } scale = Math.max(1, Math.min(3, 2000 / img.w)); input = picture.toPgm(picture.enlarge(img, scale)); }; if (img) ready();
      const read = async (from, mode, way) => { await w.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: "1", thresholding_method: way, debug_file: "/dev/null" }); return (await w.recognize(from, {}, { blocks: true, text: false })).data.blocks; };
      passes.push(await read(input, "4", "0")); const shape = whole ? shapeOf(passes[0]) : {}; if (shape.tilt) { img = picture.straighten(whole, shape.tilt); ready(); passes[0] = await read(input, "4", "0"); }
      passes.push(await read(input, "4", "2")); const sparse = shape.wide ? await read(input, "11", "0") : null;
      let extra = this.more ? MAX_CELLS * 2 : MAX_CELLS; const again = async c => { if (extra-- <= 0) return null; const one = picture.crop(img, { x0: c.x0 / scale, x1: c.x1 / scale, y0: c.y0 / scale, y1: c.y1 / scale }); if (!one) return null; const k = (c.x1 - c.x0) / one.w; return rawWords(await read(picture.toPgm(one), "6", "0")).map(x => ({ ...x, x0: c.x0 + x.x0 * k, x1: c.x0 + x.x1 * k, y0: c.y0 + x.y0 * k, y1: c.y0 + x.y1 * k })); };
      const grow = t => ({ ...t, x0: t.x0 * scale, x1: t.x1 * scale, y0: t.y0 * scale, y1: t.y1 * scale }); return textFromBlocks(passes, tables.map(t => ({ ...grow(t), cells: t.cells.map(grow) })), again, { wide: this.more, sparse });
    })());
    return { text: fixSpelling(fixOcr(r.text)), confidence: r.confidence };
  }
  /** Ảnh xám của tệp ảnh, do bộ đọc chữ mở giúp nên JPG, PNG, WebP đều được. Không lấy được thì đọc thẳng tệp như trước. */
  async _gray(w, buf) { try { const url = (await w.recognize(buf, {}, { imageGrey: true, text: false, blocks: false })).data.imageGrey; return url ? picture.fromPng(Buffer.from(url.split(",")[1], "base64")) : null; } catch (err) { this.log("Không lấy được điểm ảnh, đọc theo cách thường:", err && err.message); return null; } }
  /** Trả lại bộ nhớ khi không dùng. */
  async stop() { clearTimeout(this.idle); const open = [this.engine, this.pair].filter(Boolean); this.engine = this.pair = null; for (const w of open) await w.terminate().catch(() => {}); if (this.pdf) { try { this.pdf.destroy(); } catch { /* đã đóng */ } this.pdf = null; } }
}

/** Trang PDF vẽ ra thành ảnh xám dạng PGM: chỉ có phần đầu và các điểm ảnh, không cần thư viện nén ảnh. */
function grayImage({ width, height, data }) {
  const head = Buffer.from(`P5\n${width} ${height}\n255\n`, "latin1"), out = Buffer.alloc(head.length + width * height); head.copy(out);
  for (let i = 0, k = head.length; k < out.length; i += 4, k++) out[k] = (data[i] * 28 + data[i + 1] * 151 + data[i + 2] * 77) >> 8;
  return out;
}

module.exports = { FileReader, kindOf, htmlToText, htmlBlocks, checkZip, MAX_BYTES };
