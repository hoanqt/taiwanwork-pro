/**
 * Ảnh, PDF đơn hàng hiện cho khách: tab Châu Âu từ sáng 27/12/2026, đơn Đài Loan trên cả hai web từ trưa cùng ngày, đều theo yêu cầu của chủ dự án.
 * Khách không bao giờ nhận tệp gốc: web làm sẵn bản ảnh riêng (guest-pic.js), PDF thành ảnh từng trang. Tên tệp, người gửi, nhóm Zalo không đưa ra ngoài.
 * Tệp có nói tới phí, có số điện thoại lạ, tên công ty khác, mã đơn Đài Loan, hay chữ mờ không đọc được thì giữ lại, cán bộ xem rồi tự bấm cho khách xem.
 */
const fs = require("fs");
const path = require("path");
const { AppError } = require("../errors");
const { normalizeVi } = require("../parser");
const { hotlines, companyInfo } = require("../settings");
const { personalPaper } = require("./parser");
const { makePics } = require("./guest-pic");

/** Đổi cách làm ảnh hay cách soi tệp thì tăng số này, web tự làm lại và khách tự nhận ảnh mới. */
const VERSION = 1, MAX_PAGES = 12, MAX_TRIES = 3, PDF_WIDE = 1500, PICS = ["jpg", "png", "webp"], SHOWS = [...PICS, "pdf"];
const WHY = {
  fee: "có nói tới phí, tiền cọc hoặc hoa hồng", phone: "có số điện thoại hoặc link không phải của công ty", firm: "có tên một công ty khác", code: "có mã đơn, khách không được thấy mã", faint: "có ít chữ hoặc chữ mờ nên web không tự kiểm tra được",
  cut: "đọc ra khác với tin gốc, có thể web đã bỏ nhầm một ý", differ: "ghi khác với đơn, vì đơn đã được sửa sau khi lấy tin",
  many: "có nhiều đơn khác nhau", again: "là bản trùng với đơn này, lấy từ nơi khác"
};
const digits = s => String(s || "").replace(/\D/g, "").replace(/^84(?=\d{9}$)/, "0");
const PHONES = /(?<![\d.,/-])(?:\+\d{2,3}|0|84)(?:[ .\-()]{0,2}\d){8,11}(?!\d)/g, LINKS = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/|www\.)\S+|\b(?:zalo|fb|m|t)\.me\/\S+|\bfacebook\.com\S*/gi;
/** Dòng nói về tiền người lao động phải nộp. "Miễn phí chỗ ở", "chi phí ăn uống 100 euro", "đóng gói: 765 euro" không phải. */
const FEE = /(?<!mien|phu)(?:^|[^a-z])(?:chi )?phi(?: (?:xuat canh|dich vu|tron goi|di(?! lai| lam)|ho so|moi gioi|mo gioi|dau vao|nop|noi bo|ctv|nguon))+(?![a-z])|(?<!mien|phu|hoc)(?:^|[^a-z])(?:tong )?(?:chi )?phi\s*[:=]?\s*\d|\bhoa hong\b|\bchiet khau\b|\bctv\b|\bky quy\b|\bdat coc\b|tien do (?:thanh toan|dong phi|nop phi)|\d\s*\+\s*pp\b/, PAID = /(?<!\p{L})cọc(?!\p{L})|(?<!\p{L})(?:nộp|đóng(?= (?:trước|sau|tiền|phí|đủ|lần|đợt|\d))|thu(?! nhập| hoạch| mua| gom| dọn)|đợt \d)(?!\p{L})[^\n]{0,30}\d\s*(?:tr|triệu|usd|\$|e|eur|euro|€)(?!\p{L})/iu;
const FIRM = /cong ty\s+(?:co phan|cp|tnhh)\s+([^\n\t]{4,80})/g, CODE = /(?:^|[^a-z0-9])(?:ms|ma (?:so|don)(?: don| hang)*)\s*[-:.]?\s*[a-z]{0,4}[-. ]?\d{2,6}(?!\d)/;

/** Tên các công ty ghi trong tệp mà không phải công ty mình. */
function firmsOf(text, own) {
  const n = normalizeVi(String(text || "").normalize("NFC")), mine = own.names.map(normalizeVi).filter(Boolean);
  return [...n.matchAll(FIRM)].filter(m => !mine.some(x => x.includes(m[1].trim().slice(0, 18)) || m[0].includes(x)) && !/chu su dung|nha may/.test(n.slice(Math.max(0, m.index - 40), m.index))).map(m => m[1].trim());
}
/** Vì sao tệp này chưa nên tự hiện với khách. own: { phones, links, names } của công ty mình; codes: bên này khách không được thấy mã đơn. */
function flagsOf(text, own) {
  const t = String(text || "").normalize("NFC"), n = normalizeVi(t), out = [];
  if ((t.match(/[\p{L}\p{N}]/gu) || []).length < 80) out.push("faint");
  if (FEE.test(n) || PAID.test(t)) out.push("fee");
  const ok = new Set(own.phones.map(digits)), links = own.links.map(x => x.toLowerCase());
  if ((t.match(PHONES) || []).some(p => !ok.has(digits(p))) || (t.match(LINKS) || []).some(l => !links.some(x => l.toLowerCase().includes(x)))) out.push("phone");
  if (firmsOf(t, own).length) out.push("firm"); if (own.codes && CODE.test(n)) out.push("code");
  return out;
}

/** Ảnh chụp tin chữ (server/text-pic.js): các ô đem so với đơn đang có. Đơn sửa rồi mà ảnh còn ghi số cũ thì giữ ảnh lại, khỏi để khách đọc hai con số. */
const SAYS = ["base_salary_ntd", "total_slots", "gender", "age_min", "age_max", "county"];
const differs = (row, says) => SAYS.some(k => says && says[k] !== undefined && row[`say_${k}`] !== null && row[`say_${k}`] !== "" && row[`say_${k}`] !== says[k]);

class GuestFiles {
  /** files: kho tệp gốc của bên này (server/file-intake.js), biết cả tên bảng. pics: thay phần làm ảnh khi kiểm thử. */
  constructor({ db, files, reader, settings, log = () => {}, pics = makePics }) { Object.assign(this, { db, files, reader, settings, log, pics, T: files.T }); this.queue = []; this.working = null; this.current = null; this.closed = false; this.flags = new Map(); }

  _own() { const c = companyInfo(this.settings.all()), all = Object.values(c).filter(v => typeof v === "string"); return { phones: [...hotlines(this.settings.all()), ...this.db.all("SELECT phone FROM users").map(u => u.phone)], links: all.flatMap(v => (v.match(LINKS) || []).concat(/^[\w-]+(?:\.[\w-]+)+$/.test(v) ? [v] : [])), names: [c.name, c.short].filter(v => v && v.length > 3), codes: this.files.side === "dai_loan" }; }
  _look(text) { const own = this._own(); return { flags: flagsOf(text, own), firms: firmsOf(text, own).slice(0, 10) }; }
  _info(f) { try { const v = JSON.parse(f.guest_json || "null"); return v && v.v === VERSION ? v : null; } catch { return null; } }
  _name(id, n) { return path.join(this.files.dir, `${id}.khach-${n}`); }

  /** Vừa đọc xong một tệp thì ghi lại kết quả soi, khỏi phải đọc ảnh thêm lần nữa. */
  seen(f, text) { if (!SHOWS.includes(f.kind)) return; if (this.flags.size > 200) this.flags.clear(); this.flags.set(f.id, this._look(text)); }
  /** Làm bản cho khách của các tệp trong đơn, tệp nào có rồi thì thôi. Chạy nền, lần lượt từng tệp. */
  ensure(orderId) { for (const f of this._rows([orderId])) this.add(f); }
  add(f) { const i = this._info(f); if (this.closed || f.made || !SHOWS.includes(f.kind) || !f.on_disk || ["waiting", "reading"].includes(f.status) || (i && !(i.fail < MAX_TRIES)) || this.queue.includes(f.id) || this.current === f.id) return; this.queue.push(f.id); this._work(); }
  /** Gọi khi web đã chạy: các đơn khách đang thấy mà tệp chưa có bản cho khách. */
  resume() { for (const o of this.db.all(`SELECT id FROM ${this.T.orders} WHERE status='published' ORDER BY published_at DESC`)) this.ensure(o.id); }
  _work() {
    if (this.working || this.closed || !this.queue.length) return; const id = this.current = this.queue.shift();
    this.working = this._make(id).catch(err => { if (this.closed) return; this.log(`Làm bản cho khách của tệp #${id} lỗi:`, err.message); const old = this._info(this.db.get(`SELECT guest_json FROM ${this.T.files} WHERE id=?`, id) || {}); this._save(id, { pages: [], fail: ((old && old.fail) || 0) + 1, note: "Chưa làm được bản cho khách từ tệp này. Hãy chụp màn hình rồi đính kèm lại." }); }).finally(() => { this.flags.delete(id); this.working = null; this.current = null; this._work(); });
  }
  _save(id, info) { this.db.run(`UPDATE ${this.T.files} SET guest_json=? WHERE id=?`, JSON.stringify({ v: VERSION, ...info }), id); }

  async _make(id) {
    const f = this.db.get(`SELECT * FROM ${this.T.files} WHERE id=?`, id); if (!f || !f.on_disk) return; const buf = fs.readFileSync(this.files._path(f)); let look = this.flags.get(id);
    if (!look) { // tệp có từ trước, hoặc vừa đính kèm thêm vào đơn: phải đọc chữ để soi
      const r = await this.reader.read(buf, f.name); if (this.closed) return; if (personalPaper(r.text)) { this.files.dropPaper(f); return; } look = this._look(r.text); this.files.heard(id, r.text, r.ocr);
    }
    const pages = [], save = r => { const n = pages.length + 1; fs.writeFileSync(this._name(id, n), r.data, { mode: 0o600 }); if (r.small) fs.writeFileSync(this._name(id, "nho"), r.small, { mode: 0o600 }); pages.push([r.w, r.h]); }; let note = "", small = false;
    if (f.kind === "pdf") await this.reader.withPdf(buf, async doc => {
      const total = doc.getPageCount(); if (total > MAX_PAGES) note = `Tệp có ${total} trang, khách xem được ${MAX_PAGES} trang đầu.`;
      for (let i = 0; i < Math.min(total, MAX_PAGES) && !this.closed; i++) {
        const page = doc.getPage(i), { originalWidth: w, originalHeight: h } = page.getOriginalSize(), pic = await page.render({ scale: Math.min(3, PDF_WIDE / Math.max(1, w), 4000 / Math.max(1, h)), render: "bitmap" }), rgba = Buffer.from(pic.data);
        for (let p = 0; p < rgba.length; p += 4) { const blue = rgba[p]; rgba[p] = rgba[p + 2]; rgba[p + 2] = blue; rgba[p + 3] = 255; } // pdfium vẽ theo thứ tự lam, lục, đỏ
        const r = await this.pics({ kind: "bitmap", width: pic.width, height: pic.height, buf: rgba, small: !i }); if (this.closed) return; small = small || !!r.small; save(r);
      }
    }); else { const r = await this.pics({ kind: f.kind, buf, small: true }); if (this.closed) return; small = !!r.small; save(r); }
    if (this.closed) return; if (!this.db.get(`SELECT 1 AS x FROM ${this.T.files} WHERE id=? AND on_disk=1`, id)) return this.wipe(id); this._save(id, { pages, small, ...look, note });
  }
  wipe(id) { if (fs.existsSync(this.files.dir)) for (const name of fs.readdirSync(this.files.dir)) if (name.startsWith(`${id}.khach-`)) fs.rmSync(path.join(this.files.dir, name), { force: true }); }

  // ---------- Tệp nào khách được xem ----------
  _rows(ids) { return ids.length ? this.db.all(`SELECT f.*, l.order_id, l.result, l.guest, o.${this.files.side === "chau_au" ? "employer" : "company_name"} AS boss, ${this.files.side === "chau_au" ? "" : `${SAYS.map(k => `o.${k} AS say_${k}`).join(", ")}, `}(SELECT COUNT(*) FROM ${this.T.links} x WHERE x.file_id=f.id) AS orders_n FROM ${this.T.links} l JOIN ${this.T.files} f ON f.id=l.file_id JOIN ${this.T.orders} o ON o.id=l.order_id WHERE l.order_id IN (${ids.map(() => "?").join(",")}) ORDER BY f.made<>'', f.id`, ...ids) : []; }
  /** state: "khong" không hiện được (Word, Excel, tệp hỏng), "cho" đang làm, "hien" khách đang xem được, "giu" chờ cán bộ xem, "an" cán bộ đã ẩn. */
  view(row) {
    if (!SHOWS.includes(row.kind)) return { state: "khong", why: [], pages: 0, note: "Khách chỉ xem được ảnh và PDF. Muốn khách xem tệp này thì lưu thành PDF hoặc chụp màn hình rồi đính kèm." };
    const i = this._info(row); if (!i) return row.on_disk ? { state: "cho", why: [], pages: 0, note: "" } : { state: "khong", why: [], pages: 0, note: "Tệp gốc không còn trên máy giữ web." };
    if (!i.pages.length) return { state: "khong", why: [], pages: 0, note: i.note || "" };
    // Tên nhà máy của chính đơn này khách vẫn đọc được ở phần chữ, nên không phải lý do để giữ lại.
    const boss = normalizeVi(row.boss || "").replace(/^cong ty (?:co phan |cp |tnhh )?/, "").trim(), known = !!i.firms && boss.length > 3 && i.firms.every(x => x.includes(boss) || (x.length > 5 && boss.includes(x)));
    const flags = (i.flags || []).filter(k => !(k === "firm" && known));
    // Ảnh nhà xưởng, chỗ ở không có chữ dùng cho vài đơn của cùng nhà máy là chuyện thường, không phải một tờ ghi nhiều đơn.
    const why = [...flags, ...(row.orders_n > 1 && !flags.includes("faint") ? ["many"] : []), ...(row.result === "duplicate" ? ["again"] : []), ...(row.made && differs(row, i.says) ? ["differ"] : [])];
    return { state: row.guest === 0 ? "an" : row.guest === 1 || !why.length ? "hien" : "giu", why: why.map(k => WHY[k]).filter(Boolean), faint: why.length === 1 && why[0] === "faint", pages: i.pages.length, note: i.note || "" };
  }
  _pic(row) { const i = this._info(row); return { id: row.id, kind: row.made ? "tin" : row.kind === "pdf" ? "pdf" : "anh", v: VERSION, small: !!i.small, pages: i.pages }; }
  /** Tệp khách xem được của từng đơn: Map(số đơn, [{ id, kind, v, small, pages: [[rộng, cao]] }]). Không có tên tệp, người gửi, nhóm. */
  open(ids) { const out = new Map(); for (let k = 0; k < ids.length; k += 400) for (const r of this._rows(ids.slice(k, k + 400))) if (this.view(r).state === "hien") out.set(r.order_id, [...(out.get(r.order_id) || []), this._pic(r)]); return out; }
  /** Số tệp của từng đơn đang giữ lại, chờ cán bộ xem. */
  heldOf(ids) { const out = new Map(); for (const r of this._rows(ids)) if (this.view(r).state === "giu") out.set(r.order_id, (out.get(r.order_id) || 0) + 1); return out; }
  views(orderId) { return new Map(this._rows([Number(orderId) || 0]).map(r => [r.id, this.view(r)])); }

  /** Một trang ảnh. n: số trang, hoặc "nho" là ảnh nhỏ cho thẻ đơn. order: chỉ đưa khi tệp đang hiện với khách ở đơn đó. */
  image(fileId, n, order = null) {
    const id = Number(fileId) || 0, row = order === null ? this.db.get(`SELECT * FROM ${this.T.files} WHERE id=?`, id) : this._rows([Number(order) || 0]).find(r => r.id === id), gone = () => new AppError(404, "Không có ảnh này.", "NOT_FOUND");
    if (!row || !(order === null ? this._info(row) : this.view(row).state === "hien")) throw gone(); const info = this._info(row), page = n === "nho" ? (info.small ? "nho" : 1) : Number(n); if (page !== "nho" && !(Number.isInteger(page) && page >= 1 && page <= info.pages.length)) throw gone();
    try { const data = fs.readFileSync(this._name(id, page)); return { data, mime: data[0] === 0xff ? "image/jpeg" : data[0] === 0x89 ? "image/png" : "image/webp" }; } catch { throw gone(); }
  }
  /** show: true cho khách xem, false ẩn, null để web tự quyết. */
  choose(orderId, fileId, show) { return this.db.run(`UPDATE ${this.T.links} SET guest=? WHERE order_id=? AND file_id=?`, show === null ? null : show ? 1 : 0, orderId, fileId).changes; }
  async stop() { this.closed = true; this.queue = []; await Promise.allSettled([this.working].filter(Boolean)); }
}

module.exports = { GuestFiles, flagsOf, SHOWS, WHY, SAYS };
