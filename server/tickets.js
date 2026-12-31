/**
 * Phiếu hỗ trợ và phản ánh, khiếu nại, chỉ có ở web hai tab (lần 7 và lần 8, chủ dự án duyệt lúc 01:22 và 01:32 ngày 01/01/2027).
 * Khách gửi phản ánh từ trang web khi công tắc complaint_form đang bật; cán bộ mở phiếu cho việc của khách mình chăm sóc.
 * Phiếu chưa giao ai thì chỉ người quản lý mọi khách của bên đó thấy, vì phản ánh có thể nói về chính cán bộ phụ trách đơn. Giao cho ai thì người đó thấy thêm.
 * Tên, số điện thoại, nội dung, ghi chú được mã hóa. Nhật ký chỉ ghi mã phiếu. Xong việc quá hạn giữ thì xóa hẳn, cả trong bản sao lưu (wipeTicket ở backup.js).
 * Lời nói với khách trong complaintTexts, và mục Phản ánh trong privacyPolicy (leads.js), phải đúng với việc web làm thật. Đổi câu chữ thì tăng COMPLAINT_VERSION và cho chủ dự án duyệt lại.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { MARKETS, can, inMarket, marketsOf } = require("./permissions");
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
  constructor({ db, audit, settings, orders, users, secretKey, backup = null, lock = NO_LOCK, now = Date.now }) { Object.assign(this, { db, audit, settings, orders, users, key: secretKey, backup, lock, now }); }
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
    return this.db.tx(() => {
      const row = this._insert({ side, kind: "khieu_nai", topic: GUEST_KINDS[kind], level: "high", source: "web", name, phone, text, order: seen, consent_version: COMPLAINT_VERSION, consent_text: `${t.main} ${t.note}`, consent_at: this._iso() });
      this._event(row.id, null, "created"); return { code: row.code };
    });
  }
  _insert({ side, kind, topic = "", level, source, name = "", phone = "", text, order = null, lead_id = null, officer_id = null, actor = null, due_at = "", ...consent }) {
    const now = this._iso(), code = this._code();
    const id = this.db.insert("tickets", { code, side, kind, topic, level, status: "new", source, name_enc: this._seal(name), phone_enc: this._seal(phone), phone_tail: phone.slice(-3), text_enc: this._seal(text), order_id: order ? order.id : null, order_title: order ? order.title : "", lead_id, officer_id, created_id: actor?.id || "", created_by: actor?.name || "", due_at: due_at || this._due(level), created_at: now, updated_at: now, ...consent });
    return this.db.get("SELECT * FROM tickets WHERE id=?", id);
  }

  // ---------- Quá hạn giữ thì xóa hẳn ----------
  _deleteAt(t) { return t.status === "done" && t.done_at ? addMonths(Date.parse(t.done_at), this.settings.get("lead_keep_months")) : null; }
  _wipe(id) { wipeTicket((sql, ...p) => this.db.run(sql, ...p), id, this._iso()); }
  purge() {
    const old = this.db.all("SELECT * FROM tickets WHERE erased_at IS NULL AND status='done'").filter(t => this._deleteAt(t) <= this.now());
    if (old.length) this.db.tx(() => { old.forEach(t => this._wipe(t.id)); this.audit.write(null, "Tự xóa nội dung phiếu hỗ trợ hết hạn giữ", `${old.length} phiếu`); }); return old.length;
  }
  forgetCopies() { return this.backup ? this.backup.forget(this.db.all("SELECT id, created_at, 'ticket' AS kind FROM tickets WHERE erased_at IS NOT NULL")) : 0; }
}

module.exports = { TicketService, KINDS, GUEST_KINDS, LEVELS, STATUS, COMPLAINT_VERSION, complaintTexts, SOON };
