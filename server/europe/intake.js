/**
 * Nạp đơn châu Âu từ tệp (ảnh, PDF, Word, Excel), từ tin dán vào và từ nhóm Zalo của bên Châu Âu. Phần nhận tệp dùng chung ở server/file-intake.js.
 * Mọi đường đều đi qua read(): tách từng đơn, xếp vào ô, tạo đơn Chờ duyệt. Người duyệt xem lại rồi mới đăng.
 * Ảnh trong nhóm hay có hộ chiếu, căn cước của người lao động: không phải thông báo tuyển dụng thì xóa ngay, không giữ chữ.
 */
const { AppError } = require("../errors");
const { SIDE, FIELDS, INTS } = require("./orders");
const { FileIntake, cleanName, shaOf, NOT_JOB, PAPER, nothing, known, MAX_BYTES, KEEP_DAYS, DAY } = require("../file-intake");
const { kindOf } = require("./reader");
const { splitEu, parseEu, otherMarket, personalPaper } = require("./parser");
const { GuestFiles, SHOWS } = require("./guest-files");

const WINDOWS = { new: "Từ lần quét trước", "24h": "24 giờ qua", "7d": "7 ngày qua", "30d": "30 ngày qua" }, DAYS = { "24h": 1, "7d": 7, "30d": 30 };
const MAX_ORDERS = 40, MAX_SCAN_FILES = 80, MAX_TRIES = 3, ALBUM_MS = 90e3;
const NOT_EU = "Đây là đơn Đài Loan nên không nạp vào bên Châu Âu.";
const empty = () => ({ messages: 0, texts: 0, files: 0, orders: 0, duplicate: 0, ignored: 0, error: 0 });

class EuIntake extends FileIntake {
  constructor({ groups, zalo, pics, ...deps }) {
    super({ ...deps, side: SIDE }); Object.assign(this, { groups, zalo }); this.live = null; this.promise = null;
    this.guest = this.orders.guest = new GuestFiles({ db: this.db, files: this, reader: this.reader, settings: this.settings, log: this.log, pics });
    this.db.run("UPDATE eu_scans SET status='interrupted', finished_at=?, message='Web khởi động lại khi đang quét. Tin chưa đọc sẽ được đọc ở lần quét sau.' WHERE status='running'", this._iso());
  }
  _seen(f, text) { this.guest.seen(f, text); }
  _linked(ids) { for (const id of new Set(ids)) this.guest.ensure(id); }
  _erase(f) { super._erase(f); this.guest.wipe(f.id); }
  _set(id, row) { super._set(id, row.status === "waiting" ? { ...row, guest_json: "" } : row); } // đọc lại tệp thì soi lại từ đầu

  // ---------- Ảnh, PDF hiện cho khách ----------
  /** Tệp của đơn, kèm tình trạng với khách. Chưa có bản cho khách thì bắt đầu làm. */
  filesOf(orderId) { this.guest.ensure(orderId); const v = this.guest.views(orderId); return super.filesOf(orderId).map(f => ({ ...f, guest: v.get(f.id) })); }
  _editable(actor, orderId) { const o = this.orders.byId(orderId); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); this.orders.assertCanEdit(actor, o); return o; }
  /** show: true cho khách xem, false không cho xem, null để web tự quyết. */
  showFile(actor, orderId, fileId, show) {
    const o = this._editable(actor, orderId), f = this._file(fileId), was = this.guest.views(o.id).get(f.id); if (!was) throw new AppError(404, "Tệp này không thuộc đơn."); if (![true, false, null].includes(show)) throw new AppError(400, "Lựa chọn không hợp lệ.");
    if (show && was.state === "khong") throw new AppError(409, was.note || "Tệp này khách không xem được."); this.guest.choose(o.id, f.id, show);
    this.orders.note(actor, show === false ? "Không cho khách xem tệp" : show ? "Cho khách xem tệp" : "Để web tự chọn tệp cho khách xem", o, f.name); return { files: this.filesOf(o.id) };
  }
  /** Đính kèm thêm ảnh, PDF vào một đơn đã có: đơn nhập tay, dán tin. Không đọc ra đơn mới, chỉ soi rồi cho khách xem. */
  attach(actor, orderId, buf, name) {
    const o = this._editable(actor, orderId); if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError(400, "Tệp trống."); if (buf.length > MAX_BYTES) throw new AppError(413, `Tệp quá lớn, tối đa ${MAX_BYTES / 1e6} MB.`);
    const clean = cleanName(name); if (!SHOWS.includes(kindOf(buf, clean))) throw new AppError(400, "Chỉ đính kèm được ảnh hoặc PDF. Tệp Word, Excel thì lưu thành PDF rồi đính kèm."); if (super.filesOf(o.id).length >= 12) throw new AppError(409, "Đơn này đã có 12 tệp. Hãy bỏ bớt tệp cũ.");
    const old = this.db.get("SELECT f.* FROM eu_files f WHERE sha=? AND on_disk=1 AND status IN ('done','none') ORDER BY id DESC LIMIT 1", shaOf(buf)), f = old || this._store(buf, { name: clean, source: "upload", status: "done", user_id: actor.id, created_by: actor.name });
    this.db.tx(() => { if (old && old.status === "none") this._set(old.id, { status: "done", note: "" }); this.db.run("INSERT OR IGNORE INTO eu_order_files (file_id,order_id,result) VALUES (?,?,'pending')", f.id, o.id); this.orders.note(actor, "Đính kèm tệp vào đơn", o, f.name); }); return { files: this.filesOf(o.id) };
  }
  /** Bỏ tệp khỏi đơn. Tệp không còn đơn nào dùng thì xóa hẳn. */
  detach(actor, orderId, fileId) {
    const o = this._editable(actor, orderId), f = this._file(fileId); if (!this.db.run("DELETE FROM eu_order_files WHERE order_id=? AND file_id=?", o.id, f.id).changes) throw new AppError(404, "Tệp này không thuộc đơn.");
    if (!this.db.get("SELECT 1 AS x FROM eu_order_files WHERE file_id=?", f.id)) { this._erase(f); this.db.run("DELETE FROM eu_files WHERE id=?", f.id); } this.orders.note(actor, "Bỏ tệp khỏi đơn", o, f.name); return { files: this.filesOf(o.id) };
  }
  /** Tệp hóa ra là hộ chiếu, căn cước: xóa ngay, gỡ khỏi đơn. */
  dropPaper(f) { this.db.tx(() => { this.db.run("DELETE FROM eu_order_files WHERE file_id=?", f.id); this._drop(f); this._set(f.id, { status: "none", note: PAPER }); }); }

  _groupName(f) { const g = f.group_id ? this.groups.byId(f.group_id) : null; return g ? g.name : ""; }

  parts(text, { ocr = false, refTs }) { const { orders, common } = splitEu(String(text || "").slice(0, 200000)); return orders.map(part => ({ raw: common ? `${common}\n\n${part}` : part, values: known(parseEu(part, { refTs, common, ocr }).order, FIELDS, INTS) })); }
  /** from: xem EuOrderService.createRead. */
  read(actor, text, from, { ocr = false } = {}) {
    const stop = note => ({ ...nothing(note), final: true }), raw = String(text || "").slice(0, 200000); if (personalPaper(raw)) return stop(PAPER);
    const { orders, common } = splitEu(raw); if (!orders.length) return nothing(NOT_JOB); if (otherMarket(raw)) return stop(NOT_EU);
    const items = [], together = [], refTs = from.posted_at ? Date.parse(from.posted_at) : this.now();
    for (const part of orders.slice(0, MAX_ORDERS)) {
      const parsed = parseEu(part, { refTs, common, ocr });
      const r = this.orders.createRead(actor, parsed, { ...from, raw_text: common ? `${common}\n\n${part}` : part, together }); if (r.result === "pending") together.push(r.order.id);
      items.push({ result: r.result, order_id: r.order.id, code: r.order.code, title: r.order.title, reason: r.reason });
    }
    return { status: "done", note: orders.length > MAX_ORDERS ? `Có ${orders.length} đơn, mới tạo ${MAX_ORDERS} đơn đầu. Hãy tách tệp ra để nạp phần còn lại.` : "", items };
  }
  purge() {
    const n = super.purge(); this.db.run("DELETE FROM eu_messages WHERE processed_at IS NOT NULL AND ts < ?", this.now() - KEEP_DAYS * DAY); this.db.run("DELETE FROM eu_scans WHERE status<>'running' AND started_at < ?", this._iso(this.now() - 180 * DAY)); return n;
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
        catch (err) { if (this.closed) return; if (!err.status) this.log(`Tải tệp trong nhóm ${g.name} lỗi:`, err.message); fail.push(err.code === "TOO_BIG" ? `Tệp lớn hơn ${MAX_BYTES / 1e6} MB nên không tải.` : err.status ? err.message : "Không tải được tệp từ Zalo. Mở Zalo tải tệp về rồi kéo thả vào trang Lấy đơn, phần Ảnh, tệp."); x.lost = err.code !== "TOO_BIG" && !err.status; }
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

  async stop() { if (this.live) this.live.cancel = true; this.guest.closed = true; await super.stop(); await this.guest.stop(); await Promise.allSettled([this.promise].filter(Boolean)); }
}

/** Mấy ảnh liền nhau của cùng một người trong 90 giây là một thông báo nhiều trang. Tin chữ xen giữa thì ngắt ra. */
function albums(rows) {
  const out = []; for (const m of rows) { const last = out[out.length - 1], p = last && last[last.length - 1]; if (p && p.kind === "image" && m.kind === "image" && p.file_url && m.file_url && p.sender_uid === m.sender_uid && !m.text && m.ts - p.ts <= ALBUM_MS && last.length < 10) last.push(m); else out.push([m]); } return out;
}

module.exports = { EuIntake, WINDOWS, albums };
