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
const { viewOf, pageOf } = require("./file-view");
const { normalizeVi } = require("./parser");
const { personalPaper } = require("./europe/parser");
const { GuestFiles, SHOWS } = require("./europe/guest-files");
const { NO_LOCK } = require("./source-lock");

const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", bmp: "image/bmp", pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", doc: "application/msword", xls: "application/vnd.ms-excel", txt: "text/plain; charset=utf-8" };
/** Tên bảng chỉ lấy từ đây, không bao giờ từ bên ngoài. */
const TABLES = { dai_loan: { files: "tw_files", links: "tw_order_files", orders: "orders" }, chau_au: { files: "eu_files", links: "eu_order_files", orders: "eu_orders" } };
const DAY = 86400e3, MAX_WAITING = 40, KEEP_DAYS = 60, MAX_PER_ORDER = 20;
const NOT_JOB = "Không thấy đơn hàng nào trong nội dung này.", PAPER = "Đây là giấy tờ cá nhân, không phải thông báo tuyển dụng. Web đã xóa, không giữ lại.";
const nothing = note => ({ status: "none", note, items: [] });
const cleanName = name => String(name || "").replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").trim().slice(-160), shaOf = buf => crypto.createHash("sha256").update(buf).digest("hex");
const line = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

class FileIntake {
  constructor({ db, audit, settings, users, orders, reader, dir, side, pics, now = Date.now, log = () => {} }) {
    Object.assign(this, { db, audit, settings, users, orders, reader, dir, side, now, log, T: TABLES[side], lock: orders.lock || NO_LOCK }); this.queue = []; this.working = null; this.closed = false; this.again = new Map(); this.clashes = null;
    this.guest = orders.guest = new GuestFiles({ db, files: this, reader, settings, log, pics });
    // Web tắt giữa chừng thì đọc lại. Tệp từ nhóm Zalo thì lần quét sau tải lại, bản dở này để dọn.
    db.run(`UPDATE ${this.T.files} SET status=CASE source WHEN 'zalo' THEN 'none' ELSE 'waiting' END WHERE status='reading' OR (status='waiting' AND source='zalo')`);
  }
  /** Gọi khi web đã chạy: đọc nốt các tệp đang chờ. */
  resume() { for (const f of this.db.all(`SELECT id FROM ${this.T.files} WHERE status='waiting' AND source='upload' ORDER BY id`)) this.queue.push([f.id]); this._work(); }
  _iso(t = this.now()) { return new Date(t).toISOString(); }
  _path(f) { return path.join(this.dir, `${f.id}.${f.kind}`); }
  _file(id) { const f = this.db.get(`SELECT * FROM ${this.T.files} WHERE id=?`, Number(id) || 0); if (!f) throw new AppError(404, "Không tìm thấy tệp."); return f; }
  _set(id, row) { this.db.update(this.T.files, { ...row, ...(row.status === "waiting" ? { guest_json: "" } : {}), updated_at: this._iso() }, "id=?", id); } // đọc lại tệp thì soi lại từ đầu
  /** Lớp con viết. from: { source, source_name, source_officer, officer_id... }. Trả về { status: "done" | "none", note, items: [{ result, order_id, code, title, reason }] }. */
  read() { throw new Error("Chưa viết read()"); }

  /** Người nạp tự nhận đơn, trừ khi chọn người khác lúc nạp. */
  _officer(actor) { return actor && can(actor, "leads.own") && this.users.officersForOrders(this.side).has(actor.id) ? actor.id : null; }
  /** Nguồn và cán bộ chọn ngay lúc nạp, áp cho mọi đơn ra từ lần nạp đó. officer_id: "" là không giao cho ai. */
  meta(m = {}, actor = null) {
    const out = { source_name: line(m.source_name, 160), source_officer: line(m.source_officer, 120) };
    if (typeof m.officer_id === "string") { this.users.assertOfficer(m.officer_id, this.side, { visit: [actor && actor.id] }); out.officer_id = m.officer_id; } return out;
  }
  _from(actor, m, extra) { return { ...extra, source_name: m.source_name || "", source_officer: m.source_officer || "", officer_id: m.officer_id === undefined ? this._officer(actor) : m.officer_id || null }; }

  paste(actor, text, meta) {
    if (typeof text !== "string" || text.trim().length < 20) throw new AppError(400, "Hãy dán nội dung tin tuyển dụng."); if (text.length > 100000) throw new AppError(400, "Nội dung quá dài. Hãy chia ra vài lần.");
    const r = this.read(actor, text, this._from(actor, this.meta(meta, actor), { source: "paste" })); if (r.status === "none") throw new AppError(422, r.note === PAPER ? "Đây là giấy tờ cá nhân, không phải thông báo tuyển dụng." : r.note, r.code || "NO_ORDER");
    return { note: r.note || "", items: r.items.map(i => ({ ...i, order: this._brief(i.order_id) })) };
  }
  _brief(id) { const o = this.orders.byId(id); return o ? this.orders.staffView(o) : null; }

  // ---------- Tệp ----------
  _store(buf, row) {
    const kind = kindOf(buf, row.name, this.reader.more), at = this._iso(); fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const id = this.db.insert(this.T.files, { ...row, name: row.name || `Ảnh.${kind}`, kind, mime: MIME[kind], size: buf.length, sha: shaOf(buf), created_at: at, updated_at: at }), f = this._file(id);
    try { fs.writeFileSync(this._path(f), buf, { mode: 0o600 }); } catch (err) { this.db.run(`DELETE FROM ${this.T.files} WHERE id=?`, id); this.log("Lưu tệp lỗi:", err.message); throw new AppError(507, "Máy giữ web không lưu được tệp, có thể đã đầy bộ nhớ."); } return f;
  }
  _drop(f) { this._erase(f); this._set(f.id, { on_disk: 0 }); }
  /** Xóa tệp gốc và mọi bản làm từ nó. */
  _erase(f) { fs.rmSync(this._path(f), { force: true }); this.guest.wipe(f.id); }

  // ---------- Tệp đính kèm của đơn: cán bộ thêm bao nhiêu ảnh cũng được, khách xem bản ảnh làm riêng ----------
  /** made: lấy cả ảnh web tự chụp từ tin chữ (server/text-pic.js). Ảnh đó không phải tệp gốc nên không đọc lại, không so với đơn, không tính vào số tệp của đơn. */
  _names(orderId, made = false) { return this.db.all(`SELECT f.*, l.result AS link FROM ${this.T.files} f JOIN ${this.T.links} l ON l.file_id=f.id WHERE l.order_id=? ${made ? "" : "AND f.made=''"} ORDER BY f.made<>'', f.id`, orderId); }
  /** Tệp của đơn, kèm tình trạng với khách. Chưa có bản cho khách thì bắt đầu làm. */
  filesOf(orderId) { this.guest.ensure(orderId); const v = this.guest.views(orderId); return this._names(orderId, true).filter(f => this.lock.seesFile(this.side, f)).map(f => ({ id: f.id, name: f.name, kind: f.kind, size: f.size, on_disk: !!f.on_disk, source: f.source, ...(f.made ? { made: true } : {}), guest: v.get(f.id) })); }
  /** Số tệp của nhiều đơn: Map số đơn -> số tệp. */
  countOf(ids) { return ids.length ? new Map(this.db.all(`SELECT order_id, COUNT(*) AS n FROM ${this.T.links} l JOIN ${this.T.files} f ON f.id=l.file_id WHERE f.on_disk=1 AND f.made='' AND order_id IN (${ids.map(() => "?").join(",")}) GROUP BY order_id`, ...ids).map(r => [r.order_id, r.n])) : new Map(); }
  _editable(actor, orderId) { const o = this.orders.byId(orderId); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); this.orders.assertCanEdit(actor, o); this.lock.need(this.side, o); this.lock.guardEdit(actor, this.side, o); return o; }
  /** show: true cho khách xem, false không cho xem, null để web tự quyết. */
  showFile(actor, orderId, fileId, show) {
    const o = this._editable(actor, orderId), f = this._file(fileId), was = this.guest.views(o.id).get(f.id); if (!was) throw new AppError(404, "Tệp này không thuộc đơn."); if (![true, false, null].includes(show)) throw new AppError(400, "Lựa chọn không hợp lệ.");
    if (show && was.state === "khong") throw new AppError(409, was.note || "Tệp này khách không xem được."); this.guest.choose(o.id, f.id, show);
    this.orders.note(actor, show === false ? "Không cho khách xem tệp" : show ? "Cho khách xem tệp" : "Để web tự chọn tệp cho khách xem", o, f.name); return { files: this.filesOf(o.id) };
  }
  /** Đính kèm thêm ảnh, PDF vào một đơn đã có. Không đọc ra đơn mới, chỉ soi rồi cho khách xem. */
  attach(actor, orderId, buf, name) {
    const o = this._editable(actor, orderId); if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError(400, "Tệp trống."); if (buf.length > MAX_BYTES) throw new AppError(413, `Tệp quá lớn, tối đa ${MAX_BYTES / 1e6} MB.`);
    const clean = cleanName(name), T = this.T; if (!SHOWS.includes(kindOf(buf, clean))) throw new AppError(400, "Chỉ đính kèm được ảnh hoặc PDF. Tệp Word, Excel thì lưu thành PDF rồi đính kèm."); if (this._names(o.id).length >= MAX_PER_ORDER) throw new AppError(409, `Đơn này đã có ${MAX_PER_ORDER} tệp. Hãy bỏ bớt tệp cũ.`);
    // Cùng một tệp mà bản đang có là của người khác thì lưu bản riêng, để hai người không thấy tên tệp, người gửi của nhau.
    const old = this.db.all(`SELECT * FROM ${T.files} WHERE sha=? AND on_disk=1 AND made='' AND status IN ('done','none') ORDER BY id DESC`, shaOf(buf)).find(x => this.lock.seesFile(this.side, x)), f = old || this._store(buf, { name: clean, source: "upload", status: "done", user_id: actor.id, created_by: actor.name });
    this.db.tx(() => { if (old && old.status === "none") this._set(old.id, { status: "done", note: "" }); this.db.run(`INSERT OR IGNORE INTO ${T.links} (file_id,order_id,result) VALUES (?,?,'pending')`, f.id, o.id); this.orders.note(actor, "Đính kèm tệp vào đơn", o, f.name); }); return { files: this.filesOf(o.id) };
  }
  /** Bỏ tệp khỏi đơn. Tệp không còn đơn nào dùng thì xóa hẳn. */
  detach(actor, orderId, fileId) {
    const o = this._editable(actor, orderId), f = this._file(fileId), T = this.T; if (f.made) throw new AppError(409, "Ảnh này web tự chụp từ tin chữ. Không muốn khách thấy thì bấm Ẩn với khách."); if (this._names(o.id).some(x => x.id === f.id)) this.lock.guardDetach(actor, this.side, o, f); if (!this.db.run(`DELETE FROM ${T.links} WHERE order_id=? AND file_id=?`, o.id, f.id).changes) throw new AppError(404, "Tệp này không thuộc đơn.");
    // Web hai tab giữ tệp lại tới kỳ dọn (KEEP_DAYS), để gỡ nhầm thì đính lại được.
    if (!this.lock.on && !this.db.get(`SELECT 1 AS x FROM ${T.links} WHERE file_id=?`, f.id)) { this._erase(f); this.db.run(`DELETE FROM ${T.files} WHERE id=?`, f.id); } this.orders.note(actor, "Bỏ tệp khỏi đơn", o, f.name); return { files: this.filesOf(o.id) };
  }
  /** Tệp hóa ra là hộ chiếu, căn cước: xóa ngay, gỡ khỏi đơn. */
  dropPaper(f) { this.db.tx(() => { this.db.run(`DELETE FROM ${this.T.links} WHERE file_id=?`, f.id); this._drop(f); this._set(f.id, { status: "none", note: PAPER }); }); }

  // ---------- Ảnh, tệp gửi trong nhóm Zalo ----------
  /** Tải các tệp trong mấy tin này về kho. fail: câu báo lỗi; lost: tin nào tải hỏng vì mạng, lần sau nên thử lại. */
  async pull(zalo, g, links) {
    const files = [], fail = [], lost = [];
    for (const x of links) {
      try { if (x.file_size > MAX_BYTES) throw Object.assign(new Error("Tệp quá lớn"), { code: "TOO_BIG" }); files.push(this._store(await zalo.download(x.file_url, MAX_BYTES), { name: x.file_name, source: "zalo", group_id: g.id, sender_name: x.sender_name, posted_at: this._iso(x.ts), created_by: "Quét Zalo" })); }
      catch (err) { if (this.closed) return null; if (!err.status) this.log(`Tải tệp trong nhóm ${g.name} lỗi:`, err.message); fail.push(err.code === "TOO_BIG" ? `Tệp lớn hơn ${MAX_BYTES / 1e6} MB nên không tải.` : err.status ? err.message : "Không tải được tệp từ Zalo. Mở Zalo tải tệp về rồi kéo thả vào trang Lấy đơn, phần Ảnh, tệp."); if (err.code !== "TOO_BIG" && !err.status) lost.push(x); }
    }
    return this.closed ? null : { files, fail, lost };
  }
  /** Chữ trong ảnh có phải chính là đơn này không: ảnh chụp lại tin chữ, hay ảnh nhà máy có vài chữ. Ảnh nhiều đơn, hoặc rõ là đơn khác, thì không. */
  _about(text, order, ocr) {
    if (personalPaper(text)) return false; const list = this.parts(text, { ocr, refTs: this.now() }); if (list.length !== 1) return !list.length;
    const { score, apart } = this.orders.likeness(list[0].values, order); return score >= 50 || (!score && !apart);
  }

  /** Nhận tệp rồi trả lời ngay, việc đọc chạy nền: đọc một ảnh mất vài giây tới vài chục giây. hold: chờ các trang còn lại của cùng một thông báo. */
  upload(actor, buf, name, { hold = false, ...meta } = {}) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError(400, "Tệp trống."); if (buf.length > MAX_BYTES) throw new AppError(413, `Tệp quá lớn, tối đa ${MAX_BYTES / 1e6} MB.`);
    if (this.db.get(`SELECT COUNT(*) AS n FROM ${this.T.files} WHERE status='waiting' AND source='upload'`).n >= MAX_WAITING) throw new AppError(429, "Đang có nhiều tệp chờ đọc. Chờ đọc bớt rồi gửi tiếp.");
    const clean = cleanName(name), sha = shaOf(buf), chosen = this.meta(meta, actor);
    const old = this.db.get(`SELECT f.* FROM ${this.T.files} f WHERE sha=? AND made='' AND status IN ('waiting','reading','done') ORDER BY id DESC LIMIT 1`, sha);
    if (old && (old.status !== "done" || this.db.get(`SELECT 1 AS x FROM ${this.T.links} l JOIN ${this.T.orders} o ON o.id=l.order_id WHERE l.file_id=? AND o.status<>'archived'`, old.id))) return this.lock.seesFile(this.side, old) ? { file: this.fileView(old), again: true } : { file: null, again: true, message: "Có khả năng trùng: tệp này đã có trên web, thuộc cán bộ khác. Nhờ Super Admin xem giúp nếu cần." };
    const f = this._store(buf, { name: clean, source: "upload", user_id: actor.id, created_by: actor.name, meta_json: JSON.stringify(chosen) }); if (!hold) this.start([f.id]); return { file: this.fileView(this._file(f.id)), again: false };
  }
  /** Đọc các tệp này như các trang của một thông báo. */
  start(ids) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))].slice(0, 20).map(id => this._file(id)).filter(f => this.lock.seesFile(this.side, f)).filter(f => f.source === "upload" && ["waiting", "error", "none"].includes(f.status) && f.on_disk && !this.queue.flat().includes(f.id));
    if (!list.length) throw new AppError(409, "Tệp này đã đọc rồi hoặc không còn trên máy."); for (const f of list) this._set(f.id, { status: "waiting", note: "" });
    this.queue.push(list.map(f => f.id)); this._work(); return { files: list.map(f => this.fileView(this._file(f.id))) };
  }
  _work() {
    if (this.working || this.closed || !this.queue.length) return; const ids = this.queue.shift();
    this.working = this.lock.system(() => this._readUpload(ids)).catch(err => { this.log("Đọc tệp lỗi:", err.message); if (!this.closed) for (const id of ids) this._set(id, { status: "error", note: "Lỗi hệ thống khi đọc tệp này. Bấm Đọc lại." }); }).finally(() => { this.working = null; this._work(); });
  }
  async _readUpload(ids) {
    const files = ids.map(id => this._file(id)), first = files[0], who = this.users.byId(first.user_id), actor = who && { ...who, market: this.side };
    let m = {}; try { m = this.meta(JSON.parse(first.meta_json || "{}"), who); } catch { /* cán bộ được chọn vừa bị khóa thì để người nạp nhận */ }
    await this._files(actor, files, this._from(actor, m, { source: "file", by: first.created_by }), "");
  }
  /** Đọc một hay nhiều tệp là các trang của cùng một thông báo, rồi tạo đơn. caption: chữ đi kèm ảnh trong tin Zalo, dùng khi ảnh không có đơn. */
  async _files(actor, files, from, caption) {
    const texts = [], notes = [], heard = []; let ocr = false, failed = "";
    for (const f of files) {
      this._set(f.id, { status: "reading" });
      try { const r = await this.reader.read(fs.readFileSync(this._path(f)), f.name); if (this.closed) return null; if (r.text) { texts.push(r.text); heard.push({ id: f.id, text: r.text, ocr: !!r.ocr }); } if (r.ocr) ocr = true; if (r.note) notes.push(r.note); this._set(f.id, { ocr: r.ocr ? 1 : 0 }); this.guest.seen(f, r.text); }
      catch (err) { if (this.closed) return null; if (!(err instanceof AppError)) this.log(`Đọc tệp #${f.id} lỗi:`, err.message); failed = err.code === "ENOENT" ? "Tệp không còn trên máy giữ web." : err instanceof AppError ? err.message : "Không đọc được tệp này."; this._set(f.id, { status: "error", note: failed }); }
    }
    const good = files.filter(f => this._file(f.id).status === "reading"), text = texts.join("\f"), open = r => r.status === "none" && !r.final; let r = nothing("");
    this.db.tx(() => {
      const near = from.near ? this.orders.byId(from.near) : null, join = () => ({ status: "done", note: "", joined: true, items: [{ result: "pending", order_id: near.id, code: near.code, title: near.title, reason: "" }] });
      if (near && text && this._about(text, near, ocr)) r = join(); else if (text) r = this.read(actor, text, from, { ocr });
      if (open(r) && caption) { const c = this.read(actor, caption, from); if (c.status === "done") r = c; }
      // Ảnh không có đơn riêng mà gửi sát một tin tuyển dụng của cùng người đó: là ảnh kèm theo đơn.
      if (near && open(r)) r = join();
      if (open(r) && notes.length) r.note = notes[0];
      for (const f of good) { this._set(f.id, { status: r.status, note: [r.note, r.status === "done" ? notes[0] : ""].filter(Boolean).join(" ") }); this.db.run(`DELETE FROM ${this.T.links} WHERE file_id=?`, f.id); for (const i of r.items) this.db.run(`INSERT OR IGNORE INTO ${this.T.links} (file_id,order_id,result) VALUES (?,?,?)`, f.id, i.order_id, i.result); }
      if (this.clashes && !r.joined && r.status === "done") this.clashes.remember(this.side, r.items.filter(i => i.result === "pending").map(i => i.order_id), heard);
      if (r.joined) this.orders.note(null, "Đính ảnh trong nhóm Zalo vào đơn", near, `${good.length} tệp`);
      if (r.joined) for (const f of good) if (this.db.get(`SELECT 1 AS x FROM ${this.T.links} l JOIN ${this.T.files} x ON x.id=l.file_id WHERE l.order_id=? AND x.sha=? AND x.id<?`, near.id, f.sha, f.id)) { this.db.run(`DELETE FROM ${this.T.links} WHERE file_id=?`, f.id); this._drop(f); this._set(f.id, { status: "none" }); } // ảnh này đơn đã có rồi
    });
    // Tệp tải lên mà không ra đơn thì giữ lại để người nạp xem và đọc lại, trừ giấy tờ cá nhân. Tệp trong nhóm Zalo thì xóa ngay.
    if (r.status === "none") for (const f of good) if (r.note === PAPER || f.source === "zalo") this._drop(f);
    if (r.joined) for (const h of heard) this.heard(h.id, h.text, h.ocr);
    for (const id of new Set(r.items.map(i => i.order_id))) this.guest.ensure(id); if (failed && !good.length) return { status: "error", note: failed, items: [] }; return r;
  }

  /** Vừa đọc xong chữ trong một tệp đính kèm: so với đơn, xem clashes.js. So hỏng thì thôi, không được làm hỏng việc nạp tệp. */
  heard(id, text, ocr) { if (this.clashes) try { this.clashes.heard(this.side, id, text, ocr); } catch (err) { this.log(`So tệp #${id} với đơn lỗi:`, err.message); } }

  /** Lớp con viết: tách chữ thành từng đơn và đọc vào các ô, không tạo đơn. Trả về [{ raw, values }]. */
  parts() { throw new Error("Chưa viết parts()"); }
  /**
   * Đọc lại một đơn đã có bằng cách đọc hiện nay: từ tệp gốc nếu còn trên máy, không thì từ tin gốc. Kết quả chỉ để điền vào màn hình sửa đơn, người duyệt xem rồi mới lưu.
   * Đọc ảnh có khi mất cả phút nên chạy nền, trình duyệt hỏi lại bằng rereadView().
   */
  reread(id) {
    const o = this.orders.byId(id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); this.lock.need(this.side, o); const old = this.again.get(o.id); if (old && old.status === "reading") return this.rereadView(o.id);
    const files = this._names(o.id).filter(f => f.on_disk); if (!files.length && !o.raw_text) throw new AppError(409, "Đơn này nhập tay, không có tệp hay tin gốc để đọc lại.");
    const job = { status: "reading", at: this.now(), from: files.length ? "file" : "text" }; this.again.set(o.id, job); for (const [k, j] of this.again) if (j.status !== "reading" && this.now() - j.at > 10 * 60e3) this.again.delete(k);
    job.done = this._reread(o, files).then(r => Object.assign(job, { status: "done", ...r }), err => { if (!(err instanceof AppError)) this.log(`Đọc lại đơn #${o.id} lỗi:`, err.message); Object.assign(job, { status: "error", note: err instanceof AppError ? err.message : "Không đọc lại được. Hãy thử lại sau." }); }); return this.rereadView(o.id);
  }
  rereadView(id) { const j = this.again.get(Number(id)), o = j && this.orders.byId(id); if (!o) throw new AppError(404, "Chưa có lần đọc lại nào."); this.lock.need(this.side, o); const { status, from, note = "", values = null, text = "" } = j; return { status, from, note, values, text }; }
  async _reread(o, files) {
    const texts = []; let ocr = false, note = ""; for (const f of files) { const r = await this.reader.read(fs.readFileSync(this._path(f)), f.name); if (r.text) texts.push(r.text); if (r.ocr) ocr = true; if (r.note) note = r.note; }
    const words = s => new Set(normalizeVi(String(s)).match(/[a-z0-9]{2,}/g) || []), mine = words(`${o.title} ${o.raw_text}`), near = p => { const w = words(p.raw); let n = 0; for (const x of w) if (mine.has(x)) n++; return n / Math.max(1, w.size + mine.size - n); };
    const list = this.parts(texts.length ? texts.join("\f") : o.raw_text, { ocr, refTs: Date.parse(o.posted_at || o.created_at) || this.now() }); if (!list.length) throw new AppError(422, note || NOT_JOB);
    // Một tệp có nhiều đơn thì lấy phần giống đơn này nhất.
    const best = list.map(p => [near(p), p]).sort((a, b) => b[0] - a[0])[0][1]; return { values: best.values, text: best.raw, note };
  }

  _groupName() { return ""; }
  fileView(f) {
    return { id: f.id, name: f.name, kind: f.kind, size: f.size, source: f.source, group_name: this._groupName(f), sender_name: f.sender_name, status: f.status, note: f.note, ocr: !!f.ocr, on_disk: !!f.on_disk, created_by: f.created_by, created_at: f.created_at, posted_at: f.posted_at,
      items: this.db.all(`SELECT order_id, result FROM ${this.T.links} WHERE file_id=? ORDER BY order_id`, f.id).map(l => ({ ...l, order: this._brief(l.order_id) })).filter(l => l.order) };
  }
  files({ page = 1, size = 20, ids = "" } = {}) {
    const pick = String(ids).split(",").map(Number).filter(Boolean).slice(0, 60), T = this.T.files;
    if (pick.length) return { files: pick.map(id => this.db.get(`SELECT * FROM ${T} WHERE id=?`, id)).filter(f => f && this.lock.seesFile(this.side, f)).map(f => this.fileView(f)), waiting: this._waiting(), pending: this.orders.counts().pending };
    const where = "made='' AND (status<>'none' OR on_disk=1 OR source='upload')";
    if (!this.lock.all()) { const mine = this.db.all(`SELECT * FROM ${T} WHERE ${where} ORDER BY id DESC`).filter(f => this.lock.seesFile(this.side, f)); return { total: mine.length, page, size, waiting: mine.filter(f => ["waiting", "reading"].includes(f.status) && f.source === "upload").length, pending: this.orders.counts().pending, files: mine.slice((page - 1) * size, page * size).map(f => this.fileView(f)) }; }
    const total = this.db.get(`SELECT COUNT(*) AS n FROM ${T} WHERE ${where}`).n;
    return { total, page, size, waiting: this._waiting(), pending: this.orders.counts().pending, files: this.db.all(`SELECT * FROM ${T} WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, size, (page - 1) * size).map(f => this.fileView(f)) };
  }
  _waiting() { return this.db.get(`SELECT COUNT(*) AS n FROM ${this.T.files} WHERE status IN ('waiting','reading') AND source='upload'`).n; }
  content(id) { const f = this._file(id); this.lock.needFile(this.side, f); try { return { file: f, data: fs.readFileSync(this._path(f)) }; } catch { throw new AppError(404, "Tệp gốc không còn trên máy giữ web."); } }
  /** Xem tệp gốc ngay trong trang quản trị: tệp Word, Excel thành chữ và bảng, PDF thành ảnh từng trang. */
  async view(id) { const { file: f, data } = this.content(id); return { file: { id: f.id, name: f.name, kind: f.kind, size: f.size }, ...await viewOf(this.reader, data, f.kind) }; }
  async page(id, n) { const { file: f, data } = this.content(id); if (f.kind !== "pdf") throw new AppError(404, "Tệp này không chia trang."); return pageOf(this.reader, data, Number(n)); }
  remove(actor, id) {
    const f = this._file(id); if (f.made) throw new AppError(409, "Ảnh này web tự chụp từ tin chữ, không xóa riêng được."); if (["waiting", "reading"].includes(f.status) && this.queue.flat().concat(this.working ? [f.id] : []).includes(f.id)) throw new AppError(409, "Tệp đang được đọc. Chờ đọc xong rồi xóa.");
    this._erase(f); this.db.run(`DELETE FROM ${this.T.files} WHERE id=?`, f.id); this.audit.write(actor, "Xóa tệp đơn hàng", f.name, null, null, this.side); return { ok: true };
  }
  /** Tệp quá hạn giữ mà không còn đơn nào dùng, và tệp mồ côi trên đĩa. */
  purge() {
    const old = this._iso(this.now() - KEEP_DAYS * DAY), week = this._iso(this.now() - 7 * DAY), T = this.T; let n = 0;
    for (const f of this.db.all(`SELECT * FROM ${T.files} f WHERE status NOT IN ('waiting','reading') AND (created_at<? OR (created_at<? AND status IN ('none','error'))) AND NOT EXISTS (SELECT 1 FROM ${T.links} l JOIN ${T.orders} o ON o.id=l.order_id WHERE l.file_id=f.id AND o.status<>'archived')`, old, week)) { this._erase(f); this.db.run(`DELETE FROM ${T.files} WHERE id=?`, f.id); n++; }
    for (const name of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) if (!this.db.get(`SELECT 1 AS x FROM ${T.files} WHERE id=?`, parseInt(name, 10) || 0)) fs.rmSync(path.join(this.dir, name), { force: true });
    return n;
  }
  async stop() { this.closed = this.guest.closed = true; this.queue = []; await this.reader.stop(); await this.guest.stop(); await Promise.allSettled([this.working, ...[...this.again.values()].map(j => j.done)].filter(Boolean)); }
}

/** Những ô đọc ra được, để điền lại vào màn hình sửa đơn. Ô không thấy trong tin thì bỏ qua, số ngoài khoảng hợp lý cũng bỏ. */
const known = (p, fields, ints) => Object.fromEntries(fields.filter(k => { const v = p[k], r = ints[k]; return v !== null && v !== undefined && v !== "" && v !== false && (!r || (Number.isInteger(v) && v >= r[0] && v <= r[1])); }).map(k => [k, p[k]]));

module.exports = { FileIntake, cleanName, shaOf, NOT_JOB, PAPER, nothing, known, MAX_BYTES, KEEP_DAYS, DAY };
