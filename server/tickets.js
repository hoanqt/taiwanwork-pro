/**
 * Phiếu hỗ trợ và phản ánh, khiếu nại, chỉ có ở web hai tab (lần 7 và lần 8, chủ dự án duyệt lúc 01:22 và 01:32 ngày 01/01/2027).
 * Khách gửi phản ánh từ trang web khi công tắc complaint_form đang bật; cán bộ mở phiếu cho việc của khách mình chăm sóc.
 * Phiếu chưa giao ai thì chỉ người quản lý mọi khách của bên đó thấy, vì phản ánh có thể nói về chính cán bộ phụ trách đơn. Giao cho ai thì người đó thấy thêm.
 * Tên, số điện thoại, nội dung, ghi chú được mã hóa. Nhật ký chỉ ghi mã phiếu. Xong việc quá hạn giữ thì xóa hẳn, cả trong bản sao lưu (wipeTicket ở backup.js).
 * Lời nói với khách trong complaintTexts, và mục Phản ánh trong privacyPolicy (leads.js), phải đúng với việc web làm thật. Đổi câu chữ thì tăng COMPLAINT_VERSION và cho chủ dự án duyệt lại.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { MARKETS, can, inMarket, serves, reachOf } = require("./permissions");
const { encrypt, decrypt } = require("./security");
const { companyInfo, hotlines } = require("./settings");
const { wipeTicket } = require("./backup");
const { requireLeadName, requireLeadPhone, addMonths, dueAt } = require("./leads");
const { NO_LOCK } = require("./source-lock");

const KINDS = {
  don_hang: "Đơn hàng", dieu_kien: "Điều kiện đi", chi_phi: "Chi phí", tu_van: "Cách tư vấn", ho_so: "Hồ sơ", phong_van: "Phỏng vấn, thi tuyển",
  xuat_canh: "Xuất cảnh", sau_xuat_canh: "Sau xuất cảnh", khieu_nai: "Khiếu nại", phan_anh: "Phản ánh", khan_cap: "Khẩn cấp", khac: "Việc khác"
};
/** Các loại khách được chọn khi gửi từ trang web. */
const GUEST_KINDS = { don_hang: "Thông tin đơn không đúng", chi_phi: "Chi phí", tu_van: "Cách tư vấn", khac: "Việc khác" };
/** Người lao động gửi từ trang riêng của mình (workers.js): [loại phiếu, tên họ thấy, mức độ]. */
const WORKER_KINDS = { ho_tro: ["sau_xuat_canh", "Cần hỗ trợ, hỏi thêm", "normal"], khan: ["khan_cap", "Việc gấp", "urgent"], sua: ["ho_so", "Xin sửa thông tin trong hồ sơ", "normal"], xoa: ["ho_so", "Rút đồng ý, xin xóa hồ sơ", "high"] }, MAX_WORKER_OPEN = 5;
const LEVELS = { urgent: "Khẩn cấp", high: "Cần sớm", normal: "Thường" }, STATUS = { new: "Mới", doing: "Đang xử lý", waiting: "Chờ khách", done: "Đã xong" };
const COMPLAINT_VERSION = 1, MAX_TEXT = 2000, DAY = 86400e3, SOON = 4 * 3600e3;
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // bỏ các chữ dễ nhìn nhầm khi khách đọc mã qua điện thoại

function complaintTexts(c) {
  const co = companyInfo(c), months = c.lead_keep_months;
  return {
    version: COMPLAINT_VERSION,
    main: `Tôi đồng ý để ${co.name} lưu tên, số điện thoại và nội dung phản ánh này, để kiểm tra và trả lời tôi.`,
    note: `Chỉ quản lý và người được giao xử lý xem được. Xử lý xong thì tự xóa sau ${months} tháng. Muốn xem, sửa hay xóa, anh/chị gọi hotline.`
  };
}
class TicketService {
  constructor({ db, audit, settings, orders, users, secretKey, backup = null, lock = NO_LOCK, leads = null, now = Date.now }) { Object.assign(this, { db, audit, settings, orders, users, leads, key: secretKey, backup, lock, now, workers: null, tell: () => {} }); }
  _iso(t = this.now()) { return new Date(t).toISOString(); }
  _seal(t) { return t ? encrypt(this.key, t) : ""; }
  _open(t) { if (!t) return ""; try { return decrypt(this.key, t); } catch { return "(không mở được, sai khóa)"; } }
  _text(v, what, min = 0) {
    const s = String(typeof v === "string" ? v : "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim();
    if (s.length < min) throw new AppError(400, what, "NEED_TEXT"); if (s.length > MAX_TEXT) throw new AppError(400, `Nội dung dài quá ${MAX_TEXT.toLocaleString("vi-VN")} chữ. Anh/chị viết ngắn lại giúp.`, "TOO_LONG"); return s;
  }
  _code() { for (;;) { const code = `PH-${Array.from(crypto.randomBytes(6), b => LETTERS[b % LETTERS.length]).join("")}`; if (!this.db.get("SELECT 1 AS x FROM tickets WHERE code=?", code)) return code; } }
  /** Khẩn cấp: 2 giờ trong khung giờ có thể gọi. Cần sớm: 1 ngày. Thường: 2 ngày, đúng thời hạn xác nhận ghi trong chính sách. */
  _due(level, t = this.now()) { return this._iso(level === "urgent" ? dueAt("asap", t, 120) : t + (level === "high" ? 1 : 2) * DAY); }
  _event(id, actor, kind, text = "") { this.db.insert("ticket_events", { ticket_id: id, at: this._iso(), user_id: actor?.id || "", user_name: actor?.name || "Khách trên web", kind, text_enc: this._seal(text) }); }
  _log(actor, action, t, before = null, after = null) { this.audit.write(actor, action, `Phiếu ${t.code}`, before, after, t.side); }

  // ---------- Khách gửi từ trang web ----------
  get open() { const c = this.settings.all(); return c.complaint_form === true && !!companyInfo(c).name && hotlines(c).length > 0; }
  formInfo() { if (!this.open) return { enabled: false }; const c = this.settings.all(); return { enabled: true, kinds: Object.entries(GUEST_KINDS).map(([id, name]) => ({ id, name })), consent: complaintTexts(c) }; }
  check(data) {
    if (!this.open) throw new AppError(503, "Phần gửi phản ánh đang tắt. Anh/chị gọi hotline giúp công ty.", "COMPLAINT_OFF");
    if (data.consent !== true) throw new AppError(400, "Anh/chị cần tích ô đồng ý thì công ty mới được lưu số để trả lời.", "NO_CONSENT");
    if (Number(data.consent_version) !== COMPLAINT_VERSION) throw new AppError(409, "Nội dung đồng ý vừa được cập nhật. Anh/chị tải lại trang và đọc lại giúp.", "CONSENT_CHANGED");
    return { name: requireLeadName(data.name), phone: requireLeadPhone(data.phone), text: this._text(data.text, "Anh/chị ghi rõ việc cần phản ánh, từ 10 chữ cái trở lên.", 10) };
  }
  fromGuest(side, data) {
    const { name, phone, text } = this.check(data), c = this.settings.all(), t = complaintTexts(c), kind = GUEST_KINDS[data.kind] ? data.kind : "khac", order = data.order_id ? this.orders[side].byId(data.order_id) : null, seen = order && ["published", "closed"].includes(order.status) ? order : null;
    const made = this.db.tx(() => {
      const row = this._insert({ side, kind: "khieu_nai", topic: GUEST_KINDS[kind], level: "high", source: "web", name, phone, text, order: seen, consent_version: COMPLAINT_VERSION, consent_text: `${t.main} ${t.note}`, consent_at: this._iso() });
      this._event(row.id, null, "created"); return { code: row.code };
    });
    this.tell(this._bosses(side), "ticket_guest", side); return made;
  }
  _insert({ side, kind, topic = "", level, source, name = "", phone = "", text, order = null, lead_id = null, worker_id = null, officer_id = null, actor = null, due_at = "", ...consent }) {
    const now = this._iso(), code = this._code();
    const id = this.db.insert("tickets", { code, side, kind, topic, level, status: "new", source, name_enc: this._seal(name), phone_enc: this._seal(phone), phone_tail: phone.slice(-3), text_enc: this._seal(text), order_id: order ? order.id : null, order_title: order ? order.title : "", lead_id, worker_id, officer_id, created_id: actor?.id || "", created_by: actor?.name || "", due_at: due_at || this._due(level), created_at: now, updated_at: now, ...consent });
    return this.db.get("SELECT * FROM tickets WHERE id=?", id);
  }

  // ---------- Người lao động gửi từ trang riêng (lần 9) ----------
  workerKinds() { return Object.entries(WORKER_KINDS).map(([id, [, name]]) => ({ id, name })); }
  fromWorker(w, { kind, text, holders, officer }) {
    const k = WORKER_KINDS[kind]; if (!k) throw new AppError(400, "Anh/chị chọn việc cần gửi giúp."); text = this._text(text, "Anh/chị ghi rõ việc cần giúp, từ 5 chữ cái trở lên.", kind === "xoa" ? 0 : 5) || k[1];
    if (this.db.get("SELECT COUNT(*) AS n FROM tickets WHERE worker_id=? AND source='worker' AND status<>'done' AND erased_at IS NULL", w.id).n >= MAX_WORKER_OPEN) throw new AppError(409, `Anh/chị đang có ${MAX_WORKER_OPEN} yêu cầu chờ trả lời. Việc gấp thì gọi cán bộ hoặc hotline giúp.`, "TOO_MANY");
    const order = w.order_id ? this.orders[w.side].byId(w.order_id) : null, row = this.db.tx(() => { const t = this._insert({ side: w.side, kind: k[0], topic: k[1], level: k[2], source: "worker", text, order: order && order.status !== "archived" ? order : null, worker_id: w.id, officer_id: officer }); this._event(t.id, { name: "Người lao động" }, "created"); return t; });
    this.tell(k[2] === "normal" ? holders : [...new Set([...holders, ...this._bosses(w.side)])], "worker_ask", w.side); return row.code;
  }
  /** Việc người lao động đã gửi, để họ xem đang tới đâu. Không có tên người xử lý hay ghi chú nội bộ, chỉ có kết quả đã ghi khi đóng phiếu. */
  forWorker(id) { return this.db.all("SELECT * FROM tickets WHERE worker_id=? AND source='worker' AND erased_at IS NULL ORDER BY id DESC LIMIT 20", id).map(t => ({ code: t.code, topic: t.topic, status: STATUS[t.status], done: t.status === "done", text: this._open(t.text_enc), result: t.status === "done" ? this._open(t.result_enc) : "", created_at: t.created_at })); }
  ofWorker(actor, id) { return this.db.all("SELECT * FROM tickets WHERE worker_id=? AND erased_at IS NULL ORDER BY id DESC LIMIT 20", id).filter(t => this._may(actor, t) && !this._private(t, actor)).map(t => this._view(t, actor)); }
  /** Hồ sơ đổi người phụ trách thì yêu cầu chưa xong của người đó đi theo. */
  moveOfWorker(id, officer_id, actor) { for (const t of this.db.all("SELECT * FROM tickets WHERE worker_id=? AND status<>'done' AND erased_at IS NULL", id)) { this.db.update("tickets", { officer_id, version: t.version + 1, updated_at: this._iso() }, "id=?", t.id); this._event(t.id, actor, "assign", "Chuyển theo hồ sơ người lao động"); } }

  // ---------- Trang quản trị (lần 8) ----------
  /** Những người giao được phiếu của bên này. */
  _bosses(side) { return this.db.all("SELECT * FROM users WHERE status='active'").filter(u => can(u, "leads.all") && inMarket(u, side)).map(u => u.id); }
  _fits(u, side) { return !!u && u.status === "active" && serves(u, side) && can(u, "leads.own"); }
  /** Quản lý mọi phiếu thì chỉ trong bên của mình; sang bên kia đăng đơn thì chỉ thấy phiếu của chính mình. */
  _boss(actor, side) { return can(actor, "leads.all") && inMarket(actor, side); }
  /** Phiếu đang nằm ở ai: người được giao còn làm việc, không thì những người giao được phiếu. */
  _holders(t) { const u = t.officer_id ? this.users.byId(t.officer_id) : null; return this._fits(u, t.side) ? [u.id] : this._bosses(t.side); }
  _may(actor, t) { return serves(actor, t.side) && (this._boss(actor, t.side) || t.officer_id === actor.id || (!!t.created_id && t.created_id === actor.id)); }
  /** Khóa nguồn đơn đang bật thì quản lý phải được cấp quyền Xem dữ liệu cá nhân mới mở được phiếu của cán bộ khác, giống bên khách hàng. */
  _private(t, actor) { return !this.lock.seesPeople(actor) && !!t.officer_id && t.officer_id !== actor.id && t.created_id !== actor.id && this._fits(this.users.byId(t.officer_id), t.side); }
  _late(t) { return t.status !== "done" && t.due_at < this._iso(); }
  _get(actor, id) {
    const t = this.db.get("SELECT * FROM tickets WHERE id=?", Number(id) || 0); if (!t || !this._may(actor, t)) throw new AppError(404, "Không tìm thấy phiếu này trong danh sách của bạn.");
    if (!t.erased_at && this._private(t, actor)) throw this.lock._no("Phiếu này do cán bộ khác xử lý. Cần xem thì nhờ Super Admin cấp quyền Xem dữ liệu cá nhân.", t.side, `Phiếu ${t.code}`); return t;
  }
  /** full: mở từng phiếu mới thấy số điện thoại đầy đủ. */
  _view(t, actor, { full = false } = {}) {
    const u = t.officer_id ? this.users.byId(t.officer_id) : null, gone = !!t.erased_at, locked = !gone && this._private(t, actor), guest = t.source === "web", self = t.source === "worker", file = t.worker_id && this.workers ? this.workers.brief(actor, t.worker_id) : null, lead = this.leads ? this.leads.brief(actor, t.lead_id) : null, text = gone || locked ? "" : this._open(t.text_enc);
    return {
      id: t.id, code: t.code, version: t.version, side: t.side, kind: t.kind, kind_name: KINDS[t.kind] || KINDS.khac, topic: t.topic, level: t.level, level_name: LEVELS[t.level], status: t.status, status_name: STATUS[t.status], source: t.source,
      name: gone ? "(đã xóa nội dung)" : locked ? "Phiếu của cán bộ khác" : guest ? this._open(t.name_enc) : file ? file.name : lead ? lead.name : "", phone: gone || locked || !guest ? "" : full ? this._open(t.phone_enc) : `...${t.phone_tail}`, lead: gone || locked ? null : lead, ...(file && !gone && !locked ? { worker: file } : {}), text: full ? text : text.slice(0, 160),
      order_id: t.order_id, order_title: t.order_title, officer_id: t.officer_id, officer_name: u ? u.name : "", officer_off: !!t.officer_id && !this._fits(u, t.side), created_by: guest ? "Khách gửi trên web" : self ? "Người lao động gửi từ trang riêng" : t.created_by, due_at: t.due_at, late: this._late(t), done_at: t.done_at, created_at: t.created_at, erased: gone, locked,
      delete_at: gone ? null : (d => (d ? this._iso(d) : null))(this._deleteAt(t))
    };
  }
  list(actor, { status = "open", side = "", officer = "", kind = "", q = "", page = 1, size = 20 } = {}) {
    const sides = reachOf(actor, side), now = this._iso(), all = this.db.all("SELECT * FROM tickets WHERE side IN (SELECT value FROM json_each(?)) ORDER BY id DESC", JSON.stringify(sides)).filter(t => this._may(actor, t));
    const off = t => t.status !== "done" && !this._fits(t.officer_id ? this.users.byId(t.officer_id) : null, t.side), open = t => t.status !== "done", pick = { open, late: t => this._late(t), mine: t => open(t) && t.officer_id === actor.id, unassigned: off, all: () => true };
    const counts = Object.fromEntries(Object.entries({ ...pick, ...Object.fromEntries(Object.keys(STATUS).map(k => [k, t => t.status === k])) }).map(([k, f]) => [k, all.filter(f).length]));
    let rows = all.filter(pick[status] || (t => t.status === status)); if (officer) rows = rows.filter(t => t.officer_id === officer); if (KINDS[kind]) rows = rows.filter(t => t.kind === kind);
    const text = String(q).trim().toLowerCase(); if (text) rows = rows.filter(t => t.code.toLowerCase().includes(text) || t.order_title.toLowerCase().includes(text) || (v => `${v.name} ${v.text}`.toLowerCase().includes(text))(this._view(t, actor, { full: true })));
    const rank = { urgent: 0, high: 1, normal: 2 }; if (!["all", "done"].includes(status)) rows.sort((x, y) => this._late(y) - this._late(x) || rank[x.level] - rank[y.level] || x.due_at.localeCompare(y.due_at));
    return { total: rows.length, page, size, counts, now, kinds: KINDS, levels: LEVELS, statuses: STATUS, can_all: can(actor, "leads.all"), guest_open: this.open, tickets: rows.slice((page - 1) * size, page * size).map(t => this._view(t, actor)) };
  }
  get(actor, id) {
    const t = this._get(actor, id), order = t.order_id ? this.orders[t.side].byId(t.order_id) : null; if (t.officer_id !== actor.id && t.created_id !== actor.id && !t.erased_at) this._log(actor, "Mở phiếu hỗ trợ", t);
    const u = order && order.officer_id ? this.users.byId(order.officer_id) : null;
    return { ...this._view(t, actor, { full: true }), result: this._open(t.result_enc), consent_text: t.consent_text, consent_at: t.consent_at, order_officer: u && can(actor, "leads.all") ? { id: u.id, name: u.name } : null, events: this.db.all("SELECT * FROM ticket_events WHERE ticket_id=? ORDER BY id DESC", t.id).map(e => ({ at: e.at, user_name: e.user_name, kind: e.kind, text: this._open(e.text_enc) })) };
  }
  _dueOf(v) { const at = Date.parse(v || ""), t = this.now(); if (!Number.isFinite(at) || at < t - 60e3 || at > t + 180 * DAY) throw new AppError(400, "Hãy chọn hạn xử lý, từ bây giờ tới 6 tháng.", "NEED_TIME"); return this._iso(at); }
  _officer(actor, id, side) {
    if (!id) return null; if (id !== actor.id && !this._boss(actor, side)) throw new AppError(403, "Chỉ quản lý được giao phiếu cho người khác.", "FORBIDDEN");
    const u = this.users.byId(id); if (!this._fits(u, side) || (id !== actor.id && !inMarket(u, side))) throw new AppError(400, "Người này đang bị khóa, làm ở bên khác hoặc không có quyền chăm sóc khách."); return u;
  }
  /** Cán bộ mở phiếu. Không gõ tên, số khách ở đây: chọn từ khách đang chăm sóc, để mọi thông tin khách đều có câu đồng ý kèm theo. */
  create(actor, data) {
    const file = data.worker_id ? this.workers.brief(actor, data.worker_id) : null; if (data.worker_id && !(file && file.open)) throw new AppError(404, "Không tìm thấy hồ sơ này trong danh sách của bạn.");
    const side = MARKETS[data.side] ? data.side : "dai_loan"; if (file && file.side !== side) throw new AppError(400, "Hồ sơ này ở bên khác."); if (!serves(actor, side)) throw new AppError(403, "Tài khoản của bạn không làm ở bên này.", "OTHER_SIDE"); if (!KINDS[data.kind]) throw new AppError(400, "Hãy chọn loại phiếu.");
    const level = LEVELS[data.level] ? data.level : data.kind === "khan_cap" ? "urgent" : "normal", text = this._text(data.text, "Hãy ghi việc cần xử lý.", 5), lead = data.lead_id ? this.db.get("SELECT * FROM leads WHERE id=? AND erased_at IS NULL", Number(data.lead_id) || 0) : null;
    if (data.lead_id && (!lead || lead.market !== side || !this.leads.sees(actor, lead))) throw new AppError(404, "Không tìm thấy khách này trong danh sách của bạn."); const order = data.order_id ? this.orders[side].byId(data.order_id) : lead && lead.order_id ? this.orders[side].byId(lead.order_id) : null;
    const u = "officer_id" in data ? this._officer(actor, data.officer_id, side) : this._fits(actor, side) ? actor : null, due_at = data.due_at ? this._dueOf(data.due_at) : "";
    const row = this.db.tx(() => { const t = this._insert({ side, kind: data.kind, level, source: "staff", text, order: order && order.status !== "archived" ? order : null, lead_id: lead ? lead.id : null, worker_id: file ? file.id : null, officer_id: u ? u.id : null, actor, due_at }); this._event(t.id, actor, "created", u && u.id !== actor.id ? `Giao cho ${u.name}` : ""); this._log(actor, "Mở phiếu hỗ trợ mới", t, null, { loai: KINDS[t.kind], muc_do: LEVELS[level] }); return t; });
    if (!u) this.tell(this._bosses(side).filter(x => x !== actor.id), "ticket_back", side); else if (u.id !== actor.id) this.tell([u.id], "ticket_new", side); return this.get(actor, row.id);
  }
  /** Người được giao và quản lý sửa được. Người mở phiếu mà đã giao cho người khác thì chỉ ghi thêm. */
  update(actor, id, patch, { quiet = false } = {}) {
    let ring = null; const out = this.db.tx(() => {
      const t = this._get(actor, id), all = this._boss(actor, t.side), own = t.officer_id === actor.id || (!t.officer_id && t.created_id === actor.id); if (t.erased_at) throw new AppError(409, "Nội dung phiếu này đã được xóa.");
      if (patch.version !== undefined && Number(patch.version) !== t.version) throw new AppError(409, "Phiếu này vừa được người khác cập nhật. Hãy mở lại để xem bản mới nhất.", "STALE");
      const next = {}, log = [], note = this._text(patch.note, ""), now = this._iso(); if (!all && !own && Object.keys(patch).some(k => !["version", "note"].includes(k))) throw new AppError(403, "Phiếu này đã giao cho người khác. Anh/chị chỉ ghi thêm được.", "FORBIDDEN");
      if (patch.back === true) { if (!t.officer_id) throw new AppError(409, "Phiếu này đang chờ quản lý giao người."); if (note.length < 5) throw new AppError(400, "Hãy ghi vì sao cần chuyển quản lý.", "NEED_TEXT"); next.officer_id = null; log.push("Chuyển quản lý giao người khác"); ring = [this._bosses(t.side).filter(x => x !== actor.id), "ticket_back"]; }
      else if (patch.officer_id !== undefined && (patch.officer_id || null) !== t.officer_id) { if (!all) throw new AppError(403, "Chỉ quản lý được giao phiếu cho người khác.", "FORBIDDEN"); const u = this._officer(actor, patch.officer_id, t.side); next.officer_id = u ? u.id : null; log.push(u ? `Giao cho ${u.name}` : "Bỏ người xử lý"); if (u && u.id !== actor.id) ring = [[u.id], "ticket_new"]; }
      if (patch.kind !== undefined && patch.kind !== t.kind) { if (!KINDS[patch.kind]) throw new AppError(400, "Loại phiếu không hợp lệ."); next.kind = patch.kind; log.push(`Loại: ${KINDS[patch.kind]}`); }
      if (patch.level !== undefined && patch.level !== t.level) { if (!LEVELS[patch.level]) throw new AppError(400, "Mức độ không hợp lệ."); next.level = patch.level; next.due_at = this._due(patch.level); log.push(`Mức độ: ${LEVELS[patch.level]}`); }
      if (patch.due_at) { const due = this._dueOf(patch.due_at); if (due !== t.due_at) { next.due_at = due; log.push("Đổi hạn xử lý"); } }
      if (patch.status !== undefined && patch.status !== t.status) {
        if (!STATUS[patch.status]) throw new AppError(400, "Trạng thái không hợp lệ."); next.status = patch.status; log.push(`${STATUS[t.status]} → ${STATUS[patch.status]}`);
        if (patch.status === "done") { next.result_enc = this._seal(this._text(patch.result, "Hãy ghi kết quả xử lý trước khi đóng phiếu.", 5)); next.done_at = now; } else if (t.status === "done") { next.done_at = null; if (!next.due_at) next.due_at = this._due(next.level || t.level); }
      }
      if (!log.length && !note) return this.get(actor, id);
      this.db.update("tickets", { ...next, version: t.version + 1, updated_at: now }, "id=?", t.id); this._event(t.id, actor, next.status ? "status" : "officer_id" in next ? "assign" : log.length ? "edit" : "note", [log.join(". "), note, patch.status === "done" ? `Kết quả: ${this._text(patch.result, "", 0)}` : ""].filter(Boolean).join(". "));
      if (log.length) this._log(actor, "Cập nhật phiếu hỗ trợ", t, { trang_thai: STATUS[t.status] }, { trang_thai: STATUS[next.status || t.status], ...("officer_id" in next ? { officer_id: next.officer_id } : {}) });
      const row = this.db.get("SELECT * FROM tickets WHERE id=?", t.id); return this._may(actor, row) && !this._private(row, actor) ? this._view(row, actor, { full: true }) : { id: t.id, code: t.code, moved: true, side: t.side };
    });
    if (ring && !quiet) this.tell(ring[0], ring[1], out.side); return out;
  }
  bulk(actor, ids, patch) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 100) throw new AppError(400, "Chọn từ 1 đến 100 phiếu."); const what = {}; if ("officer_id" in patch) what.officer_id = patch.officer_id || null; for (const k of ["level", "note"]) if (patch[k]) what[k] = patch[k]; if (patch.status && patch.status !== "done") what.status = patch.status; if (!Object.keys(what).length) throw new AppError(400, "Hãy chọn việc cần làm.");
    let done = 0, side = ""; const failed = []; for (const id of new Set(ids.map(Number))) try { side = this.update(actor, id, what, { quiet: true }).side; done++; } catch (err) { if (!(err instanceof AppError)) throw err; failed.push({ id, message: err.message }); }
    if (done && what.officer_id && what.officer_id !== actor.id) this.tell([what.officer_id], "ticket_new", side); return { done, failed };
  }
  /** Phiếu của một khách, để hiện trong màn hình khách. */
  ofLead(actor, id) { const l = this.db.get("SELECT * FROM leads WHERE id=?", Number(id) || 0); if (!this.leads.sees(actor, l)) return []; return this.db.all("SELECT * FROM tickets WHERE lead_id=? AND erased_at IS NULL ORDER BY id DESC LIMIT 20", l.id).filter(t => this._may(actor, t) && !this._private(t, actor)).map(t => this._view(t, actor)); }
  summary(actor, side = "") { const { counts } = this.list(actor, { side, size: 1 }); return { open: counts.open, late: counts.late, mine: counts.mine, unassigned: can(actor, "leads.all") ? counts.unassigned : 0 }; }
  /** Báo một lần khi sắp hết hạn (còn 4 giờ) và một lần khi quá hạn. Phiếu mới có hạn dưới 4 giờ thì người được giao đã được báo lúc giao. */
  remind() {
    const t = this.now(), rows = this.db.all("SELECT * FROM tickets WHERE erased_at IS NULL AND status<>'done' AND due_at<=?", this._iso(t + SOON)); let n = 0;
    for (const x of rows) { const late = Date.parse(x.due_at) <= t, mark = `${late ? "l" : "s"}:${x.due_at}`; if (x.told_for === mark) continue; this.db.run("UPDATE tickets SET told_for=? WHERE id=?", mark, x.id); if (late ? Date.parse(x.due_at) < t - DAY : Date.parse(x.due_at) - Date.parse(x.updated_at) <= SOON) continue; this.tell(late ? [...new Set([...this._holders(x), ...this._bosses(x.side)])] : this._holders(x), late ? "ticket_late" : "ticket_soon", x.side); n++; } return n;
  }

  // ---------- Quá hạn giữ thì xóa hẳn ----------
  /** Thông tin khách bị xóa thì phiếu về khách đó cũng xóa theo, vì trong phiếu có thể có tên khách. */
  wipeOfLead(id) { this.db.all("SELECT id FROM tickets WHERE lead_id=? AND erased_at IS NULL", id).forEach(t => this._wipe(t.id)); }
  wipeOfWorker(id) { this.db.all("SELECT id FROM tickets WHERE worker_id=? AND erased_at IS NULL", id).forEach(t => this._wipe(t.id)); }
  _deleteAt(t) { return t.status === "done" && t.done_at ? addMonths(Date.parse(t.done_at), this.settings.get("lead_keep_months")) : null; }
  _wipe(id) { wipeTicket((sql, ...p) => this.db.run(sql, ...p), id, this._iso()); }
  purge() {
    const old = this.db.all("SELECT * FROM tickets WHERE erased_at IS NULL AND status='done'").filter(t => this._deleteAt(t) <= this.now());
    if (old.length) this.db.tx(() => { old.forEach(t => this._wipe(t.id)); this.audit.write(null, "Tự xóa nội dung phiếu hỗ trợ hết hạn giữ", `${old.length} phiếu`); }); return old.length;
  }
  forgetCopies() { return this.backup ? this.backup.forget(this.db.all("SELECT id, created_at, 'ticket' AS kind FROM tickets WHERE erased_at IS NOT NULL")) : 0; }
}

module.exports = { TicketService, WORKER_KINDS, KINDS, GUEST_KINDS, LEVELS, STATUS, COMPLAINT_VERSION, complaintTexts, SOON };
