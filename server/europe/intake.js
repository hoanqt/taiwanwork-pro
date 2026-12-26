/**
 * Nạp đơn châu Âu từ tệp (ảnh, PDF, Word, Excel), từ tin dán vào và từ nhóm Zalo của bên Châu Âu.
 * Mọi đường đều đi qua read(): lấy chữ, tách từng đơn, xếp vào ô, tạo đơn Chờ duyệt. Người duyệt xem lại rồi mới đăng.
 * Tệp không phải thông báo tuyển dụng thì xóa ngay, không giữ chữ: trong nhóm hay có ảnh hộ chiếu, căn cước của người lao động.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { AppError } = require("../errors");
const { can } = require("../permissions");
const { SIDE } = require("./orders");
const { kindOf, MAX_BYTES } = require("./reader");
const { splitEu, parseEu, otherMarket, personalPaper } = require("./parser");

const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", bmp: "image/bmp", pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", doc: "application/msword", txt: "text/plain; charset=utf-8" };
const WINDOWS = { new: "Từ lần quét trước", "24h": "24 giờ qua", "7d": "7 ngày qua", "30d": "30 ngày qua" }, DAYS = { "24h": 1, "7d": 7, "30d": 30 };
const DAY = 86400e3, MAX_ORDERS = 40, MAX_WAITING = 40, MAX_SCAN_FILES = 80, MAX_TRIES = 3, KEEP_DAYS = 60, ALBUM_MS = 90e3;
const NOT_JOB = "Không thấy đơn hàng nào trong nội dung này.", NOT_EU = "Đây là đơn Đài Loan nên không nạp vào bên Châu Âu.", PAPER = "Đây là giấy tờ cá nhân, không phải thông báo tuyển dụng. Web đã xóa, không giữ lại.";
const empty = () => ({ messages: 0, texts: 0, files: 0, orders: 0, duplicate: 0, ignored: 0, error: 0 });

class EuIntake {
  constructor({ db, audit, settings, users, orders, groups, zalo, reader, dir, now = Date.now, log = () => {} }) {
    Object.assign(this, { db, audit, settings, users, orders, groups, zalo, reader, dir, now, log }); this.queue = []; this.working = null; this.live = null; this.promise = null; this.closed = false;
    // Web tắt giữa chừng: tệp đang đọc dở được đọc lại, lần quét dở thì đánh dấu.
    const at = this._iso(); db.run("UPDATE eu_scans SET status='interrupted', finished_at=?, message='Web khởi động lại khi đang quét. Tin chưa đọc sẽ được đọc ở lần quét sau.' WHERE status='running'", at); db.run("UPDATE eu_files SET status='waiting' WHERE status='reading'");
  }
  /** Gọi khi web đã chạy: đọc nốt các tệp đang chờ. */
  resume() { for (const f of this.db.all("SELECT id FROM eu_files WHERE status='waiting' AND source='upload' ORDER BY id")) this.queue.push([f.id]); this._work(); }
  _iso(t = this.now()) { return new Date(t).toISOString(); }
  _path(f) { return path.join(this.dir, `${f.id}.${f.kind}`); }
  _file(id) { const f = this.db.get("SELECT * FROM eu_files WHERE id=?", Number(id) || 0); if (!f) throw new AppError(404, "Không tìm thấy tệp."); return f; }
  _set(id, row) { this.db.update("eu_files", { ...row, updated_at: this._iso() }, "id=?", id); }

  // ---------- Từ chữ tới đơn ----------
  /** from: xem EuOrderService.createRead. Trả về { status: "done" | "none", note, items }. */
  read(actor, text, from, { ocr = false } = {}) {
    const none = note => ({ status: "none", note, items: [] }), raw = String(text || "").slice(0, 200000); if (personalPaper(raw)) return none(PAPER);
    const { orders, common } = splitEu(raw); if (!orders.length) return none(NOT_JOB); if (otherMarket(raw)) return none(NOT_EU);
    const items = [], together = [], refTs = from.posted_at ? Date.parse(from.posted_at) : this.now();
    for (const part of orders.slice(0, MAX_ORDERS)) {
      const parsed = parseEu(part, { refTs, common, ocr });
      const r = this.orders.createRead(actor, parsed, { ...from, raw_text: common ? `${common}\n\n${part}` : part, together }); if (r.result === "pending") together.push(r.order.id);
      items.push({ result: r.result, order_id: r.order.id, code: r.order.code, title: r.order.title, reason: r.reason });
    }
    return { status: "done", note: orders.length > MAX_ORDERS ? `Có ${orders.length} đơn, mới tạo ${MAX_ORDERS} đơn đầu. Hãy tách tệp ra để nạp phần còn lại.` : "", items };
  }
  _officer(actor) { return actor && can(actor.role, "leads.own") && this.users.officersForOrders(SIDE).has(actor.id) ? actor.id : null; }

  paste(actor, text) {
    if (typeof text !== "string" || text.trim().length < 20) throw new AppError(400, "Hãy dán nội dung tin tuyển dụng."); if (text.length > 100000) throw new AppError(400, "Nội dung quá dài. Hãy chia ra vài lần.");
    const r = this.read(actor, text, { source: "paste", officer_id: this._officer(actor) }); if (r.status === "none") throw new AppError(422, r.note === PAPER ? "Đây là giấy tờ cá nhân, không phải thông báo tuyển dụng." : r.note, "NO_ORDER"); return this._view(r);
  }
  _view(r) { return { note: r.note || "", items: r.items.map(i => ({ ...i, order: this._brief(i.order_id) })) }; }
  _brief(id) { const o = this.orders.byId(id); return o ? this.orders.staffView(o) : null; }

  // ---------- Tệp ----------
  _store(buf, row) {
    const kind = kindOf(buf, row.name), at = this._iso(); fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const id = this.db.insert("eu_files", { ...row, name: row.name || `Ảnh.${kind}`, kind, mime: MIME[kind], size: buf.length, sha: crypto.createHash("sha256").update(buf).digest("hex"), created_at: at, updated_at: at }), f = this._file(id);
    try { fs.writeFileSync(this._path(f), buf, { mode: 0o600 }); } catch (err) { this.db.run("DELETE FROM eu_files WHERE id=?", id); this.log("Lưu tệp lỗi:", err.message); throw new AppError(507, "Máy giữ web không lưu được tệp, có thể đã đầy bộ nhớ."); } return f;
  }
  _drop(f) { fs.rmSync(this._path(f), { force: true }); this._set(f.id, { on_disk: 0 }); }

  /** Nhận tệp rồi trả lời ngay, việc đọc chạy nền: đọc một ảnh mất vài giây tới vài chục giây. hold: chờ các trang còn lại của cùng một thông báo. */
  upload(actor, buf, name, { hold = false } = {}) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError(400, "Tệp trống."); if (buf.length > MAX_BYTES) throw new AppError(413, `Tệp quá lớn, tối đa ${MAX_BYTES / 1e6} MB.`);
    if (this.db.get("SELECT COUNT(*) AS n FROM eu_files WHERE status='waiting' AND source='upload'").n >= MAX_WAITING) throw new AppError(429, "Đang có nhiều tệp chờ đọc. Chờ đọc bớt rồi gửi tiếp.");
    const clean = String(name || "").replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").trim().slice(-160), sha = crypto.createHash("sha256").update(buf).digest("hex");
    const old = this.db.get("SELECT f.* FROM eu_files f WHERE sha=? AND status IN ('waiting','reading','done') ORDER BY id DESC LIMIT 1", sha);
    if (old && (old.status !== "done" || this.db.get("SELECT 1 AS x FROM eu_order_files l JOIN eu_orders o ON o.id=l.order_id WHERE l.file_id=? AND o.status<>'archived'", old.id))) return { file: this.fileView(old), again: true };
    const f = this._store(buf, { name: clean, source: "upload", user_id: actor.id, created_by: actor.name }); if (!hold) this.start([f.id]); return { file: this.fileView(this._file(f.id)), again: false };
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
    const files = ids.map(id => this._file(id)), first = files[0], who = this.users.byId(first.user_id), actor = who && { id: who.id, name: who.name, role: who.role, market: SIDE };
    await this._files(actor, files, { source: "file", officer_id: this._officer(actor), by: first.created_by }, "");
  }
  /** Đọc một hay nhiều tệp là các trang của cùng một thông báo, rồi tạo đơn. caption: chữ đi kèm ảnh trong tin Zalo, dùng khi ảnh không có đơn. */
  async _files(actor, files, from, caption) {
    const texts = []; let ocr = false, notes = [], failed = "";
    for (const f of files) {
      this._set(f.id, { status: "reading" });
      try { const r = await this.reader.read(fs.readFileSync(this._path(f)), f.name); if (this.closed) return null; if (r.text) texts.push(r.text); if (r.ocr) ocr = true; if (r.note) notes.push(r.note); this._set(f.id, { ocr: r.ocr ? 1 : 0 }); }
      catch (err) { if (this.closed) return null; if (!(err instanceof AppError)) this.log(`Đọc tệp #${f.id} lỗi:`, err.message); failed = err.code === "ENOENT" ? "Tệp không còn trên máy giữ web." : err instanceof AppError ? err.message : "Không đọc được tệp này."; this._set(f.id, { status: "error", note: failed }); }
    }
    const good = files.filter(f => this._file(f.id).status === "reading"), text = texts.join("\f"); let r = { status: "none", note: "", items: [] };
    this.db.tx(() => {
      if (text) r = this.read(actor, text, from, { ocr });
      if (r.status === "none" && r.note !== PAPER && r.note !== NOT_EU && caption) { const c = this.read(actor, caption, from); if (c.status === "done") r = c; }
      if (r.status === "none" && r.note !== PAPER && r.note !== NOT_EU && notes.length) r.note = notes[0];
      for (const f of good) { this._set(f.id, { status: r.status, note: [r.note, r.status === "done" ? notes[0] : ""].filter(Boolean).join(" ") }); this.db.run("DELETE FROM eu_order_files WHERE file_id=?", f.id); for (const i of r.items) this.db.run("INSERT OR IGNORE INTO eu_order_files (file_id,order_id,result) VALUES (?,?,?)", f.id, i.order_id, i.result); }
    });
    // Tệp tải lên mà không ra đơn thì giữ lại để người nạp xem và đọc lại, trừ giấy tờ cá nhân. Tệp trong nhóm Zalo thì xóa ngay.
    if (r.status === "none") for (const f of good) if (r.note === PAPER || f.source === "zalo") this._drop(f);
    if (failed && !good.length) return { status: "error", note: failed, items: [] }; return r;
  }

  fileView(f) {
    const group = f.group_id ? this.groups.byId(f.group_id) : null;
    return { id: f.id, name: f.name, kind: f.kind, size: f.size, source: f.source, group_name: group ? group.name : "", sender_name: f.sender_name, status: f.status, note: f.note, ocr: !!f.ocr, on_disk: !!f.on_disk, created_by: f.created_by, created_at: f.created_at, posted_at: f.posted_at,
      items: this.db.all("SELECT order_id, result FROM eu_order_files WHERE file_id=? ORDER BY order_id", f.id).map(l => ({ ...l, order: this._brief(l.order_id) })).filter(l => l.order) };
  }
  files({ page = 1, size = 20, ids = "" } = {}) {
    const pick = String(ids).split(",").map(Number).filter(Boolean).slice(0, 60);
    if (pick.length) return { files: pick.map(id => this.db.get("SELECT * FROM eu_files WHERE id=?", id)).filter(Boolean).map(f => this.fileView(f)), waiting: this._waiting(), pending: this.orders.counts().pending };
    const where = "status<>'none' OR on_disk=1 OR source='upload'", total = this.db.get(`SELECT COUNT(*) AS n FROM eu_files WHERE ${where}`).n;
    return { total, page, size, waiting: this._waiting(), pending: this.orders.counts().pending, files: this.db.all(`SELECT * FROM eu_files WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, size, (page - 1) * size).map(f => this.fileView(f)) };
  }
  _waiting() { return this.db.get("SELECT COUNT(*) AS n FROM eu_files WHERE status IN ('waiting','reading') AND source='upload'").n; }
  filesOf(orderId) { return this.db.all("SELECT f.* FROM eu_files f JOIN eu_order_files l ON l.file_id=f.id WHERE l.order_id=? ORDER BY f.id", orderId).map(f => ({ id: f.id, name: f.name, kind: f.kind, size: f.size, on_disk: !!f.on_disk })); }
  content(id) { const f = this._file(id); try { return { file: f, data: fs.readFileSync(this._path(f)) }; } catch { throw new AppError(404, "Tệp gốc không còn trên máy giữ web."); } }
  remove(actor, id) {
    const f = this._file(id); if (["waiting", "reading"].includes(f.status) && this.queue.flat().concat(this.working ? [f.id] : []).includes(f.id)) throw new AppError(409, "Tệp đang được đọc. Chờ đọc xong rồi xóa.");
    fs.rmSync(this._path(f), { force: true }); this.db.run("DELETE FROM eu_files WHERE id=?", f.id); this.audit.write(actor, "Xóa tệp đơn hàng", f.name, null, null, SIDE); return { ok: true };
  }
  /** Tệp quá hạn giữ mà không còn đơn nào dùng, và tệp mồ côi trên đĩa. */
  purge() {
    const old = this._iso(this.now() - KEEP_DAYS * DAY), week = this._iso(this.now() - 7 * DAY); let n = 0;
    for (const f of this.db.all("SELECT * FROM eu_files f WHERE status NOT IN ('waiting','reading') AND (created_at<? OR (created_at<? AND status IN ('none','error'))) AND NOT EXISTS (SELECT 1 FROM eu_order_files l JOIN eu_orders o ON o.id=l.order_id WHERE l.file_id=f.id AND o.status<>'archived')", old, week)) { fs.rmSync(this._path(f), { force: true }); this.db.run("DELETE FROM eu_files WHERE id=?", f.id); n++; }
    for (const name of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) if (!this.db.get("SELECT 1 AS x FROM eu_files WHERE id=?", parseInt(name, 10) || 0)) fs.rmSync(path.join(this.dir, name), { force: true });
    this.db.run("DELETE FROM eu_messages WHERE processed_at IS NOT NULL AND ts < ?", this.now() - KEEP_DAYS * DAY); this.db.run("DELETE FROM eu_scans WHERE status<>'running' AND started_at < ?", this._iso(this.now() - 180 * DAY)); return n;
  }

  // ---------- Quét nhóm Zalo ----------
  scan(actor, { window = "new", group_ids } = {}) {
    if (!WINDOWS[window]) throw new AppError(400, "Khoảng thời gian quét không hợp lệ."); if (this.live) throw new AppError(409, "Đang quét rồi. Chờ lần quét này xong.", "SCAN_RUNNING");
    let groups = this.groups.active(); if (Array.isArray(group_ids) && group_ids.length) { const want = new Set(group_ids.map(String)); groups = groups.filter(g => want.has(g.id)); }
    if (!groups.length) throw new AppError(409, "Chưa có nhóm Zalo nào đang dùng. Hãy thêm nhóm trước khi quét.", "NO_GROUPS");
    if (!this.zalo.connected) throw new AppError(409, "Chưa kết nối Zalo nên không quét được. Nhờ Super Admin nối Zalo.", "ZALO_NOT_CONNECTED");
    const id = this.db.insert("eu_scans", { status: "running", window, user_name: actor ? actor.name : "Tự động", started_at: this._iso() });
    if (actor) this.audit.write(actor, "Bắt đầu quét đơn", `Lần quét châu Âu #${id}`, null, { nhom: groups.map(g => g.name), khoang: WINDOWS[window] }, SIDE);
    const L = this.live = { id, phase: "fetch", index: 0, total: groups.length, group: groups[0].name, done: 0, todo: 0, cancel: false, groups: groups.map(g => ({ id: g.id, name: g.name, note: "", ...empty() })), items: [] };
    this.promise = this._scan(actor, L, groups, window).then(() => this._finish(L, L.cancel ? "cancelled" : "done"), err => { this.log("Quét nhóm châu Âu lỗi:", err.message); if (!this.closed) this._finish(L, "error", "Lỗi hệ thống khi quét. Đơn đã tạo vẫn giữ."); }).finally(() => { this.live = null; });
    return this.scanView(id);
  }
  _finish(L, status, message = "") { this.db.update("eu_scans", { status, message: message || L.message || "", finished_at: this._iso(), report_json: JSON.stringify({ groups: L.groups, items: L.items.slice(0, 200) }) }, "id=?", L.id); }
  cancel(actor, id) { if (!this.live || this.live.id !== Number(id)) throw new AppError(409, "Lần quét này không còn chạy."); this.live.cancel = true; this.audit.write(actor, "Hủy quét đơn", `Lần quét châu Âu #${id}`, null, null, SIDE); return this.scanView(id); }

  async _scan(actor, L, groups, window) {
    const now = this.now(), ready = [];
    for (const [i, g] of groups.entries()) {
      if (L.cancel) return; Object.assign(L, { index: i, group: g.name }); const c = L.groups[i];
      const since = window === "new" ? (g.last_scan_at ? Date.parse(g.last_scan_at) - 3600e3 : now - this.settings.get("first_scan_days") * DAY) : now - DAYS[window] * DAY;
      let failed = false; try { const r = await this.zalo.fetchHistory(g.id, since, { cancelled: () => L.cancel || this.closed }); if (r.stop === "limit") c.note = "Nhóm có nhiều tin, chỉ đọc được phần mới nhất. Hãy quét thường xuyên hơn."; }
      catch (err) { if (this.closed) return; this.log(`Tải tin nhóm ${g.name} lỗi:`, err.message); failed = true; c.error++; c.note = err.status ? err.message : "Zalo không trả tin cũ của nhóm này. Chỉ đọc được tin nhận trực tiếp từ lúc kết nối."; }
      if (this.closed) return; await this.zalo.fillNames(g.id, SIDE); if (this.closed) return;
      ready.push({ g, c, failed, units: albums(this.db.all("SELECT * FROM eu_messages WHERE group_id=? AND processed_at IS NULL ORDER BY ts, msg_id", g.id)) });
    }
    Object.assign(L, { phase: "read", todo: ready.reduce((n, r) => n + r.units.length, 0) }); let files = 0;
    for (const [i, { g, c, failed, units }] of ready.entries()) {
      Object.assign(L, { index: i, group: g.name }); let left = false;
      for (const unit of units) {
        if (L.cancel || this.closed) return; if (!this.groups.isActive(g.id)) { c.note = "Nhóm vừa bị tạm dừng hoặc gỡ."; left = true; break; }
        const n = unit.filter(m => m.file_url).length; if (n && files + n > MAX_SCAN_FILES) { L.message = `Mỗi lần quét đọc tối đa ${MAX_SCAN_FILES} tệp, còn tệp chưa đọc. Bấm Quét lần nữa để đọc tiếp.`; left = true; L.done++; continue; } files += n;
        await this._unit(actor, L, g, c, unit); if (this.closed) return; L.done++; await new Promise(r => setImmediate(r));
      }
      if (!c.messages && !c.note && !failed) c.note = "Không có tin mới. Zalo chỉ cho đọc tin từ lúc web kết nối trở đi; tin cũ hơn thì bấm Lấy tin cũ từ điện thoại.";
      if (!failed && !left) this.db.update("eu_groups", { last_scan_at: this._iso(now) }, "id=?", g.id);
    }
  }

  /** Một tin, hoặc mấy ảnh cùng người gửi liền nhau (các trang của một thông báo). */
  async _unit(actor, L, g, c, unit) {
    const m = unit[0], text = unit.map(x => x.text).filter(Boolean).join("\n"), done = () => { for (const x of unit) this.db.run("UPDATE eu_messages SET processed_at=? WHERE group_id=? AND msg_id=?", this._iso(), x.group_id, x.msg_id); };
    const from = { source: "zalo", group_id: g.id, sender_name: m.sender_name, posted_at: this._iso(m.ts), officer_id: g.officer_id && this.users.officersForOrders(SIDE).has(g.officer_id) ? g.officer_id : null, supplier: g.supplier };
    const item = (r, extra = {}) => { if (L.items.length < 200) L.items.push({ group: g.name, sender: m.sender_name, at: from.posted_at, kind: extra.kind || "text", ...r }); };
    c.messages += unit.length; const links = unit.filter(x => x.file_url), kind = links.length ? (m.kind === "image" ? "image" : "file") : "text", name = links.map(x => x.file_name).filter(Boolean)[0] || ""; let r;
    if (links.length) {
      c.files += links.length; const files = [], fail = [];
      for (const x of links) {
        try { if (x.file_size > MAX_BYTES) throw Object.assign(new Error("Tệp quá lớn"), { code: "TOO_BIG" }); files.push(this._store(await this.zalo.download(x.file_url, MAX_BYTES), { name: x.file_name, source: "zalo", group_id: g.id, sender_name: x.sender_name, posted_at: this._iso(x.ts), created_by: "Quét Zalo" })); }
        catch (err) { if (this.closed) return; if (!err.status) this.log(`Tải tệp trong nhóm ${g.name} lỗi:`, err.message); fail.push(err.code === "TOO_BIG" ? `Tệp lớn hơn ${MAX_BYTES / 1e6} MB nên không tải.` : err.status ? err.message : "Không tải được tệp từ Zalo. Mở Zalo tải tệp về rồi kéo thả vào trang Nạp đơn."); x.lost = err.code !== "TOO_BIG" && !err.status; }
      }
      if (this.closed) return;
      if (files.length) r = await this._files(actor, files, from, text); else { r = text ? this.read(actor, text, from) : { status: "none", note: "", items: [] }; if (r.status === "none") r = { status: "error", note: fail[0], items: [] }; }
      if (!r) return; // web đang tắt, lần sau đọc lại
      // Mạng chập chờn thì để lần quét sau thử lại, quá số lần thì thôi.
      if (r.status === "error" && links.some(x => x.lost)) { const tries = m.tries + 1; for (const x of unit) this.db.run("UPDATE eu_messages SET tries=? WHERE group_id=? AND msg_id=?", tries, x.group_id, x.msg_id); if (tries < MAX_TRIES) { c.error++; item({ result: "error", title: name, reason: `${r.note} Lần quét sau web thử lại.` }, { kind }); return; } }
    } else { c.texts++; try { r = this.read(actor, text, from); } catch (err) { this.log("Đọc tin nhóm châu Âu lỗi:", err.message); r = { status: "error", note: "Không đọc được tin này.", items: [] }; } }
    done(); for (const i of r.items) { if (i.result === "pending") c.orders++; else c.duplicate++; item({ result: i.result, title: i.title, code: i.code, order_id: i.order_id, reason: i.reason }, { kind }); }
    if (r.status === "error") { c.error++; item({ result: "error", title: name, reason: r.note }, { kind }); } else if (r.status === "none") { c.ignored++; if (kind === "file") item({ result: "none", title: name, reason: r.note }, { kind }); }
  }

  scanView(id) {
    const s = this.db.get("SELECT * FROM eu_scans WHERE id=?", Number(id) || 0); if (!s) throw new AppError(404, "Không tìm thấy lần quét."); const L = this.live && this.live.id === s.id ? this.live : null;
    const { groups = [], items = [] } = L || JSON.parse(s.report_json || "{}"), total = empty(); for (const g of groups) for (const k of Object.keys(total)) total[k] += g[k];
    return { id: s.id, status: s.status, window_name: WINDOWS[s.window] || "", user_name: s.user_name, message: s.message, started_at: s.started_at, finished_at: s.finished_at, total, groups, items,
      progress: L ? { phase: L.phase, group: L.group, done: L.done, todo: L.todo, percent: L.phase === "fetch" ? Math.round(30 * L.index / L.total) : 30 + Math.round(70 * L.done / Math.max(1, L.todo)) } : null };
  }
  scans({ size = 10 } = {}) { return this.db.all("SELECT id FROM eu_scans ORDER BY id DESC LIMIT ?", size).map(s => { const { items, ...v } = this.scanView(s.id); return v; }); }

  async stop() { this.closed = true; this.queue = []; if (this.live) this.live.cancel = true; await this.reader.stop(); await Promise.allSettled([this.working, this.promise].filter(Boolean)); }
}

/** Mấy ảnh liền nhau của cùng một người trong 90 giây là một thông báo nhiều trang. Tin chữ xen giữa thì ngắt ra. */
function albums(rows) {
  const out = []; for (const m of rows) { const last = out[out.length - 1], p = last && last[last.length - 1]; if (p && p.kind === "image" && m.kind === "image" && p.file_url && m.file_url && p.sender_uid === m.sender_uid && !m.text && m.ts - p.ts <= ALBUM_MS && last.length < 10) last.push(m); else out.push([m]); } return out;
}

module.exports = { EuIntake, WINDOWS, albums };
