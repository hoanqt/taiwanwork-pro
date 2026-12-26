/**
 * Nạp đơn từ tệp (ảnh, PDF, Word, Excel, tệp chữ) và từ tin dán vào. Dùng chung cho hai bên, mỗi bên một bộ bảng và một thư mục tệp riêng.
 * Lớp con viết read(): từ chữ ra đơn. Đơn đọc được luôn nằm ở Chờ duyệt, người duyệt xem lại rồi mới đăng.
 * Tệp không phải thông báo tuyển dụng mà là giấy tờ cá nhân thì xóa ngay, không giữ chữ.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { AppError } = require("./errors");
const { can } = require("./permissions");
const { kindOf, MAX_BYTES } = require("./europe/reader");

const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", bmp: "image/bmp", pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", doc: "application/msword", txt: "text/plain; charset=utf-8" };
/** Tên bảng chỉ lấy từ đây, không bao giờ từ bên ngoài. */
const TABLES = { dai_loan: { files: "tw_files", links: "tw_order_files", orders: "orders" }, chau_au: { files: "eu_files", links: "eu_order_files", orders: "eu_orders" } };
const DAY = 86400e3, MAX_WAITING = 40, KEEP_DAYS = 60;
const NOT_JOB = "Không thấy đơn hàng nào trong nội dung này.", PAPER = "Đây là giấy tờ cá nhân, không phải thông báo tuyển dụng. Web đã xóa, không giữ lại.";
const nothing = note => ({ status: "none", note, items: [] });
const line = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

class FileIntake {
  constructor({ db, audit, settings, users, orders, reader, dir, side, now = Date.now, log = () => {} }) {
    Object.assign(this, { db, audit, settings, users, orders, reader, dir, side, now, log, T: TABLES[side] }); this.queue = []; this.working = null; this.closed = false;
    db.run(`UPDATE ${this.T.files} SET status='waiting' WHERE status='reading'`); // web tắt giữa chừng thì đọc lại
  }
  /** Gọi khi web đã chạy: đọc nốt các tệp đang chờ. */
  resume() { for (const f of this.db.all(`SELECT id FROM ${this.T.files} WHERE status='waiting' AND source='upload' ORDER BY id`)) this.queue.push([f.id]); this._work(); }
  _iso(t = this.now()) { return new Date(t).toISOString(); }
  _path(f) { return path.join(this.dir, `${f.id}.${f.kind}`); }
  _file(id) { const f = this.db.get(`SELECT * FROM ${this.T.files} WHERE id=?`, Number(id) || 0); if (!f) throw new AppError(404, "Không tìm thấy tệp."); return f; }
  _set(id, row) { this.db.update(this.T.files, { ...row, updated_at: this._iso() }, "id=?", id); }
  /** Lớp con viết. from: { source, source_name, source_officer, officer_id... }. Trả về { status: "done" | "none", note, items: [{ result, order_id, code, title, reason }] }. */
  read() { throw new Error("Chưa viết read()"); }

  /** Người nạp tự nhận đơn, trừ khi chọn người khác lúc nạp. */
  _officer(actor) { return actor && can(actor.role, "leads.own") && this.users.officersForOrders(this.side).has(actor.id) ? actor.id : null; }
  /** Nguồn và cán bộ chọn ngay lúc nạp, áp cho mọi đơn ra từ lần nạp đó. officer_id: "" là không giao cho ai. */
  meta(m = {}) {
    const out = { source_name: line(m.source_name, 160), source_officer: line(m.source_officer, 120) };
    if (typeof m.officer_id === "string") { this.users.assertOfficer(m.officer_id, this.side); out.officer_id = m.officer_id; } return out;
  }
  _from(actor, m, extra) { return { ...extra, source_name: m.source_name || "", source_officer: m.source_officer || "", officer_id: m.officer_id === undefined ? this._officer(actor) : m.officer_id || null }; }

  paste(actor, text, meta) {
    if (typeof text !== "string" || text.trim().length < 20) throw new AppError(400, "Hãy dán nội dung tin tuyển dụng."); if (text.length > 100000) throw new AppError(400, "Nội dung quá dài. Hãy chia ra vài lần.");
    const r = this.read(actor, text, this._from(actor, this.meta(meta), { source: "paste" })); if (r.status === "none") throw new AppError(422, r.note === PAPER ? "Đây là giấy tờ cá nhân, không phải thông báo tuyển dụng." : r.note, "NO_ORDER");
    return { note: r.note || "", items: r.items.map(i => ({ ...i, order: this._brief(i.order_id) })) };
  }
  _brief(id) { const o = this.orders.byId(id); return o ? this.orders.staffView(o) : null; }

  // ---------- Tệp ----------
  _store(buf, row) {
    const kind = kindOf(buf, row.name), at = this._iso(); fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const id = this.db.insert(this.T.files, { ...row, name: row.name || `Ảnh.${kind}`, kind, mime: MIME[kind], size: buf.length, sha: crypto.createHash("sha256").update(buf).digest("hex"), created_at: at, updated_at: at }), f = this._file(id);
    try { fs.writeFileSync(this._path(f), buf, { mode: 0o600 }); } catch (err) { this.db.run(`DELETE FROM ${this.T.files} WHERE id=?`, id); this.log("Lưu tệp lỗi:", err.message); throw new AppError(507, "Máy giữ web không lưu được tệp, có thể đã đầy bộ nhớ."); } return f;
  }
  _drop(f) { fs.rmSync(this._path(f), { force: true }); this._set(f.id, { on_disk: 0 }); }

  /** Nhận tệp rồi trả lời ngay, việc đọc chạy nền: đọc một ảnh mất vài giây tới vài chục giây. hold: chờ các trang còn lại của cùng một thông báo. */
  upload(actor, buf, name, { hold = false, ...meta } = {}) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError(400, "Tệp trống."); if (buf.length > MAX_BYTES) throw new AppError(413, `Tệp quá lớn, tối đa ${MAX_BYTES / 1e6} MB.`);
    if (this.db.get(`SELECT COUNT(*) AS n FROM ${this.T.files} WHERE status='waiting' AND source='upload'`).n >= MAX_WAITING) throw new AppError(429, "Đang có nhiều tệp chờ đọc. Chờ đọc bớt rồi gửi tiếp.");
    const clean = String(name || "").replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").trim().slice(-160), sha = crypto.createHash("sha256").update(buf).digest("hex"), chosen = this.meta(meta);
    const old = this.db.get(`SELECT f.* FROM ${this.T.files} f WHERE sha=? AND status IN ('waiting','reading','done') ORDER BY id DESC LIMIT 1`, sha);
    if (old && (old.status !== "done" || this.db.get(`SELECT 1 AS x FROM ${this.T.links} l JOIN ${this.T.orders} o ON o.id=l.order_id WHERE l.file_id=? AND o.status<>'archived'`, old.id))) return { file: this.fileView(old), again: true };
    const f = this._store(buf, { name: clean, source: "upload", user_id: actor.id, created_by: actor.name, meta_json: JSON.stringify(chosen) }); if (!hold) this.start([f.id]); return { file: this.fileView(this._file(f.id)), again: false };
  }
  /** Đọc các tệp này như các trang của một thông báo. */
  start(ids) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))].slice(0, 20).map(id => this._file(id)).filter(f => f.source === "upload" && ["waiting", "error", "none"].includes(f.status) && f.on_disk && !this.queue.flat().includes(f.id));
    if (!list.length) throw new AppError(409, "Tệp này đã đọc rồi hoặc không còn trên máy."); for (const f of list) this._set(f.id, { status: "waiting", note: "" });
    this.queue.push(list.map(f => f.id)); this._work(); return { files: list.map(f => this.fileView(this._file(f.id))) };
  }
  _work() {
    if (this.working || this.closed || !this.queue.length) return; const ids = this.queue.shift();
    this.working = this._readUpload(ids).catch(err => { this.log("Đọc tệp lỗi:", err.message); if (!this.closed) for (const id of ids) this._set(id, { status: "error", note: "Lỗi hệ thống khi đọc tệp này. Bấm Đọc lại." }); }).finally(() => { this.working = null; this._work(); });
  }
  async _readUpload(ids) {
    const files = ids.map(id => this._file(id)), first = files[0], who = this.users.byId(first.user_id), actor = who && { id: who.id, name: who.name, role: who.role, market: this.side };
    let m = {}; try { m = this.meta(JSON.parse(first.meta_json || "{}")); } catch { /* cán bộ được chọn vừa bị khóa thì để người nạp nhận */ }
    await this._files(actor, files, this._from(actor, m, { source: "file", by: first.created_by }), "");
  }
  /** Đọc một hay nhiều tệp là các trang của cùng một thông báo, rồi tạo đơn. caption: chữ đi kèm ảnh trong tin Zalo, dùng khi ảnh không có đơn. */
  async _files(actor, files, from, caption) {
    const texts = [], notes = []; let ocr = false, failed = "";
    for (const f of files) {
      this._set(f.id, { status: "reading" });
      try { const r = await this.reader.read(fs.readFileSync(this._path(f)), f.name); if (this.closed) return null; if (r.text) texts.push(r.text); if (r.ocr) ocr = true; if (r.note) notes.push(r.note); this._set(f.id, { ocr: r.ocr ? 1 : 0 }); }
      catch (err) { if (this.closed) return null; if (!(err instanceof AppError)) this.log(`Đọc tệp #${f.id} lỗi:`, err.message); failed = err.code === "ENOENT" ? "Tệp không còn trên máy giữ web." : err instanceof AppError ? err.message : "Không đọc được tệp này."; this._set(f.id, { status: "error", note: failed }); }
    }
    const good = files.filter(f => this._file(f.id).status === "reading"), text = texts.join("\f"), open = r => r.status === "none" && !r.final; let r = nothing("");
    this.db.tx(() => {
      if (text) r = this.read(actor, text, from, { ocr });
      if (open(r) && caption) { const c = this.read(actor, caption, from); if (c.status === "done") r = c; }
      if (open(r) && notes.length) r.note = notes[0];
      for (const f of good) { this._set(f.id, { status: r.status, note: [r.note, r.status === "done" ? notes[0] : ""].filter(Boolean).join(" ") }); this.db.run(`DELETE FROM ${this.T.links} WHERE file_id=?`, f.id); for (const i of r.items) this.db.run(`INSERT OR IGNORE INTO ${this.T.links} (file_id,order_id,result) VALUES (?,?,?)`, f.id, i.order_id, i.result); }
    });
    // Tệp tải lên mà không ra đơn thì giữ lại để người nạp xem và đọc lại, trừ giấy tờ cá nhân. Tệp trong nhóm Zalo thì xóa ngay.
    if (r.status === "none") for (const f of good) if (r.note === PAPER || f.source === "zalo") this._drop(f);
    if (failed && !good.length) return { status: "error", note: failed, items: [] }; return r;
  }

  _groupName() { return ""; }
  fileView(f) {
    return { id: f.id, name: f.name, kind: f.kind, size: f.size, source: f.source, group_name: this._groupName(f), sender_name: f.sender_name, status: f.status, note: f.note, ocr: !!f.ocr, on_disk: !!f.on_disk, created_by: f.created_by, created_at: f.created_at, posted_at: f.posted_at,
      items: this.db.all(`SELECT order_id, result FROM ${this.T.links} WHERE file_id=? ORDER BY order_id`, f.id).map(l => ({ ...l, order: this._brief(l.order_id) })).filter(l => l.order) };
  }
  files({ page = 1, size = 20, ids = "" } = {}) {
    const pick = String(ids).split(",").map(Number).filter(Boolean).slice(0, 60), T = this.T.files;
    if (pick.length) return { files: pick.map(id => this.db.get(`SELECT * FROM ${T} WHERE id=?`, id)).filter(Boolean).map(f => this.fileView(f)), waiting: this._waiting(), pending: this.orders.counts().pending };
    const where = "status<>'none' OR on_disk=1 OR source='upload'", total = this.db.get(`SELECT COUNT(*) AS n FROM ${T} WHERE ${where}`).n;
    return { total, page, size, waiting: this._waiting(), pending: this.orders.counts().pending, files: this.db.all(`SELECT * FROM ${T} WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, size, (page - 1) * size).map(f => this.fileView(f)) };
  }
  _waiting() { return this.db.get(`SELECT COUNT(*) AS n FROM ${this.T.files} WHERE status IN ('waiting','reading') AND source='upload'`).n; }
  filesOf(orderId) { return this.db.all(`SELECT f.* FROM ${this.T.files} f JOIN ${this.T.links} l ON l.file_id=f.id WHERE l.order_id=? ORDER BY f.id`, orderId).map(f => ({ id: f.id, name: f.name, kind: f.kind, size: f.size, on_disk: !!f.on_disk })); }
  content(id) { const f = this._file(id); try { return { file: f, data: fs.readFileSync(this._path(f)) }; } catch { throw new AppError(404, "Tệp gốc không còn trên máy giữ web."); } }
  remove(actor, id) {
    const f = this._file(id); if (["waiting", "reading"].includes(f.status) && this.queue.flat().concat(this.working ? [f.id] : []).includes(f.id)) throw new AppError(409, "Tệp đang được đọc. Chờ đọc xong rồi xóa.");
    fs.rmSync(this._path(f), { force: true }); this.db.run(`DELETE FROM ${this.T.files} WHERE id=?`, f.id); this.audit.write(actor, "Xóa tệp đơn hàng", f.name, null, null, this.side); return { ok: true };
  }
  /** Tệp quá hạn giữ mà không còn đơn nào dùng, và tệp mồ côi trên đĩa. */
  purge() {
    const old = this._iso(this.now() - KEEP_DAYS * DAY), week = this._iso(this.now() - 7 * DAY), T = this.T; let n = 0;
    for (const f of this.db.all(`SELECT * FROM ${T.files} f WHERE status NOT IN ('waiting','reading') AND (created_at<? OR (created_at<? AND status IN ('none','error'))) AND NOT EXISTS (SELECT 1 FROM ${T.links} l JOIN ${T.orders} o ON o.id=l.order_id WHERE l.file_id=f.id AND o.status<>'archived')`, old, week)) { fs.rmSync(this._path(f), { force: true }); this.db.run(`DELETE FROM ${T.files} WHERE id=?`, f.id); n++; }
    for (const name of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) if (!this.db.get(`SELECT 1 AS x FROM ${T.files} WHERE id=?`, parseInt(name, 10) || 0)) fs.rmSync(path.join(this.dir, name), { force: true });
    return n;
  }
  async stop() { this.closed = true; this.queue = []; await this.reader.stop(); await Promise.allSettled([this.working].filter(Boolean)); }
}

module.exports = { FileIntake, NOT_JOB, PAPER, nothing, MAX_BYTES, KEEP_DAYS, DAY };
