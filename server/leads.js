/**
 * Khách để lại số trên web. Tên, số điện thoại, ghi chú được mã hóa bằng khóa của máy; nhật ký chỉ ghi "Khách #số", không ghi tên hay số.
 * Cán bộ chỉ thấy khách của mình. Quản lý thấy hết, chia khách, xuất Excel và xóa theo yêu cầu của khách.
 * Quá hạn giữ (lead_keep_months) mà không liên hệ thì xóa hẳn, cả trong các bản sao lưu.
 * Lời nói với khách trong consentTexts, privacyPolicy phải luôn đúng với việc web làm thật: đổi một bên thì đổi cả hai.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { MARKETS, can, inMarket, marketsOf } = require("./permissions");
const { encrypt, decrypt } = require("./security");
const { companyInfo, hotlines } = require("./settings");
const { wipeLead } = require("./backup");
const { KEEP_DAYS } = require("./insight");
const { NO_LOCK } = require("./source-lock");

const STATUS = { new: "Mới", called: "Đã gọi", appointment: "Hẹn", applied: "Nộp hồ sơ", passed: "Trúng tuyển", stopped: "Dừng" };
/** Giờ khách muốn được gọi: [tên, bắt đầu, kết thúc] theo phút trong ngày, giờ Việt Nam. */
const SLOTS = { asap: ["Càng sớm càng tốt"], morning: ["Buổi sáng, 8h đến 11h30", 480, 690], afternoon: ["Buổi chiều, 13h30 đến 17h30", 810, 1050], evening: ["Buổi tối, 18h30 đến 21h", 1110, 1260] };
const SOURCES = { order: "Từ đơn hàng", chat: "Từ khung trợ lý", page: "Từ trang công ty" };
/** Báo cán bộ trước mấy ngày khi thông tin khách sắp bị xóa. */
const WARN_DAYS = 7;
const OPEN = 480, SHUT = 1260, DAY = 86400e3, VN = 7 * 3600e3;
/** Đổi câu chữ xin đồng ý thì tăng số này: mỗi khách được lưu kèm đúng câu họ đã đồng ý. */
const CONSENT_VERSION = 1;

/** Luật Bảo vệ dữ liệu cá nhân yêu cầu người đồng ý phải biết: dữ liệu gì, để làm gì, ai giữ, quyền của mình. Mỗi mục đích xin riêng, không tích sẵn. */
function consentTexts(c) {
  const co = companyInfo(c), months = c.lead_keep_months;
  return {
    version: CONSENT_VERSION,
    main: `Tôi đồng ý để ${co.name} lưu tên, số điện thoại, giờ gọi và đơn tôi quan tâm, để gọi hoặc nhắn Zalo tư vấn việc đi làm ở nước ngoài.`,
    news: "Báo tôi khi có đơn mới phù hợp (không bắt buộc).",
    note: `Chỉ cán bộ tư vấn và quản lý của công ty xem được, không chuyển cho nơi khác khi anh/chị chưa đồng ý. Tự xóa sau ${months} tháng không liên hệ. Muốn xem, sửa hay xóa, anh/chị gọi hotline.`
  };
}
function privacyPolicy(c) {
  const co = companyInfo(c), months = c.lead_keep_months, who = [co.name, co.license_no && `giấy phép số ${co.license_no}`, co.address && `địa chỉ ${co.address}`].filter(Boolean).join(", ");
  return [
    ["Ai giữ thông tin", `${who}. Mọi yêu cầu về thông tin cá nhân, anh/chị gọi hoặc nhắn Zalo hotline trên web.`],
    ["Web lưu những gì", "Khi anh/chị bấm Tư Vấn Miễn Phí và tích ô đồng ý: họ tên, số điện thoại, giờ muốn được gọi, đơn đang xem, thời điểm và nội dung đã đồng ý. Sau đó cán bộ ghi thêm kết quả các lần gọi. Web không hỏi số căn cước, hộ chiếu hay tài khoản ngân hàng. Đừng gửi các giấy tờ này qua khung trợ lý."],
    ...(c.save_questions ? [["Câu hỏi với trợ lý", `Web giữ nội dung câu hỏi ${KEEP_DAYS} ngày để sửa cho trợ lý trả lời đúng hơn, rồi xóa, chỉ còn con số thống kê. Trước khi lưu, máy tự che số điện thoại, số giấy tờ và tên. Câu hỏi không gắn với tên hay số anh/chị để lại.${c.claude_report ? " Bản đã che được công cụ AI Claude đọc để tìm chỗ web cần sửa." : ""}`]] : []),
    // Hai mục dưới chỉ hiện khi công tắc của phần đó bật ở web hai tab. Chủ dự án duyệt từng chữ rồi mới bật.
    ...(c.complaint_form ? [["Phản ánh, khiếu nại", `Khi anh/chị gửi phản ánh và tích ô đồng ý, web lưu tên, số điện thoại, nội dung và đơn liên quan để công ty kiểm tra và trả lời. Chỉ quản lý và người được giao xử lý xem được. Xử lý xong thì tự xóa sau ${months} tháng.`]] : []),
    ...(c.flyer_camera ? [["Ảnh, tin anh/chị đưa vào để tìm đơn", "Web đọc chữ trong ảnh ngay trên máy của công ty để tìm đơn giống, đọc xong là bỏ ngay. Web không lưu ảnh, không gửi ảnh đi nơi khác. Đừng chụp hộ chiếu, căn cước."]] : []),
    ["Dùng để làm gì", "Để gọi điện hoặc nhắn Zalo tư vấn việc đi làm ở nước ngoài. Nếu anh/chị tích thêm ô nhận đơn mới, công ty báo khi có đơn phù hợp. Không dùng vào việc khác."],
    ["Ai xem được", "Cán bộ được giao tư vấn cho anh/chị và quản lý của công ty. Tên và số điện thoại được mã hóa khi lưu. Công ty không bán và không chuyển cho nơi khác khi anh/chị chưa đồng ý riêng. Nếu đơn do đơn vị khác tuyển, cán bộ phải hỏi anh/chị trước khi chuyển thông tin sang đơn vị đó."],
    ["Giữ bao lâu", `Công ty giữ ${months} tháng kể từ lần liên hệ cuối, rồi tự xóa hẳn. Có hẹn gọi lại thì tính từ ngày hẹn. Bản sao lưu để phòng hỏng máy cũng được xóa theo, ở lần sao lưu kế tiếp.`],
    ["Quyền của anh/chị", "Xem, sửa thông tin, rút lại đồng ý, yêu cầu ngừng gọi hoặc xóa bất cứ lúc nào; khiếu nại nếu thấy thông tin bị dùng sai. Công ty xác nhận yêu cầu trong 2 ngày làm việc và xóa trong 20 ngày."],
    ["Anh/chị lưu ý", "Chỉ để lại tên và số của chính mình. Muốn giới thiệu người khác, hãy gửi họ đường dẫn của đơn để họ tự điền."]
  ].map(([title, text]) => ({ title, text }));
}
const formOpen = c => c.lead_form_enabled && !!companyInfo(c).name && hotlines(c).length > 0;

/** Số di động Việt Nam, hoặc số Đài Loan cho người đang ở bên đó. */
function requireLeadPhone(raw) {
  let d = String(raw || "").replace(/[^\d+]/g, "").replace(/^\+/, "00");
  if (d.startsWith("0084")) d = "0" + d.slice(4); else if (/^84\d{9}$/.test(d)) d = "0" + d.slice(2);
  if (d.startsWith("00886")) d = "+886" + d.slice(5).replace(/^0/, "");
  if (/^0[35789]\d{8}$/.test(d) || /^\+8869\d{8}$/.test(d)) return d;
  throw new AppError(400, "Số điện thoại chưa đúng. Anh/chị nhập số di động 10 số, ví dụ 09xxxxxxxx.", "BAD_PHONE");
}
function requireLeadName(raw) {
  const n = String(raw || "").replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  if (n.length < 2 || n.length > 60 || !/\p{L}{2}/u.test(n) || /\d{4}|https?:|www\./i.test(n)) throw new AppError(400, "Anh/chị cho biết tên để cán bộ tiện xưng hô.", "BAD_NAME");
  return n;
}

/** Cộng số tháng, ngày 31 mà tháng sau không có thì lấy ngày cuối tháng. */
function addMonths(t, n) { const d = new Date(t), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.getTime(); }
const minuteOf = t => Math.floor(((t + VN) % DAY) / 60e3), midnight = t => Math.floor((t + VN) / DAY) * DAY - VN;
/** Hạn phải gọi. "Càng sớm càng tốt" chỉ tính giờ có thể gọi, 8h đến 21h, để khách để lại số lúc nửa đêm không bị tính là trễ từ 2 giờ sáng. */
function dueAt(slot, now, minutes) {
  const s = SLOTS[slot];
  if (s[1]) { const end = midnight(now) + s[2] * 60e3; return end - now > 15 * 60e3 ? end : end + DAY; }
  let t = now, left = minutes;
  if (minuteOf(t) < OPEN) t = midnight(t) + OPEN * 60e3; else if (minuteOf(t) >= SHUT) t = midnight(t) + DAY + OPEN * 60e3;
  const today = (midnight(t) + SHUT * 60e3 - t) / 60e3;
  if (left > today) { left -= today; t = midnight(t) + DAY + OPEN * 60e3; }
  return t + left * 60e3;
}

class LeadService {
  constructor({ db, audit, settings, orders, euOrders = null, users, secretKey, backup = null, lock = NO_LOCK, now = Date.now }) { Object.assign(this, { db, audit, settings, orders, euOrders, users, lock, key: secretKey, backup, now }); }
  /** Đơn của hai bên nằm ở hai bảng, số thứ tự có thể trùng nhau, nên luôn tra theo bên. */
  _order(market, id) { return id ? (market === "chau_au" ? this.euOrders : this.orders).byId(id) : null; }

  _iso(t = this.now()) { return new Date(t).toISOString(); }
  _open(text) { if (!text) return ""; try { return decrypt(this.key, text); } catch { return "(không mở được, sai khóa)"; } }
  _phoneKey(phone) { return crypto.createHmac("sha256", this.key).update(`khach:${phone}`).digest("hex"); }
  _event(id, actor, kind, text = "") { this.db.insert("lead_events", { lead_id: id, at: this._iso(), user_id: actor?.id || null, user_name: actor?.name || "Khách trên web", kind, text_enc: text ? encrypt(this.key, text) : "" }); }

  formInfo() {
    const c = this.settings.all(); if (!formOpen(c)) return { enabled: false };
    return { enabled: true, slots: Object.entries(SLOTS).map(([id, [name]]) => ({ id, name })), consent: consentTexts(c), policy: privacyPolicy(c) };
  }

  /** Cán bộ phụ trách đơn nhận trước. Không có thì chia lần lượt cho người đang bật "Nhận khách". Không có ai thì để quản lý chia. */
  _choose(order, market) {
    const fit = u => u && u.status === "active" && can(u, "leads.own") && inMarket(u, market);
    const own = order && order.officer_id ? this.users.byId(order.officer_id) : null;
    const u = fit(own) ? own : this.db.all("SELECT * FROM users WHERE status='active' AND takes_leads=1 ORDER BY last_lead_at IS NOT NULL, last_lead_at, created_at, id").find(fit);
    if (!u) return null;
    this.db.run("UPDATE users SET last_lead_at=? WHERE id=?", this._iso(), u.id); return u.id;
  }

  /** Kiểm tra thông tin khách điền. Gọi trước khi đếm số lần gửi, để khách gõ nhầm rồi sửa lại không bị tính là gửi quá nhiều. */
  check(data) {
    const c = this.settings.all(); if (!formOpen(c)) throw new AppError(503, "Phần Tư Vấn Miễn Phí đang tắt. Anh/chị gọi hotline giúp công ty.", "LEADS_OFF");
    if (data.consent !== true) throw new AppError(400, "Anh/chị cần tích ô đồng ý thì công ty mới được lưu số để gọi lại.", "NO_CONSENT");
    if (Number(data.consent_version) !== CONSENT_VERSION) throw new AppError(409, "Nội dung đồng ý vừa được cập nhật. Anh/chị tải lại trang và đọc lại giúp.", "CONSENT_CHANGED");
    return { c, name: requireLeadName(data.name), phone: requireLeadPhone(data.phone) };
  }
  create(data) {
    const { c, name, phone } = this.check(data), slot = SLOTS[data.call_slot] ? data.call_slot : "asap", source = SOURCES[data.source] ? data.source : "page";
    const market = MARKETS[data.market] ? data.market : "dai_loan", order = this._order(market, data.order_id), seen = order && ["published", "closed"].includes(order.status) ? order : null;
    const t = this.now(), now = this._iso(t), due = this._iso(dueAt(slot, t, c.lead_call_minutes)), key = this._phoneKey(phone), text = consentTexts(c);
    const consent = { want_news: data.want_news === true ? 1 : 0, consent_version: CONSENT_VERSION, consent_text: [text.main, data.want_news === true && text.news, text.note].filter(Boolean).join(" "), consent_at: now, keep_months: c.lead_keep_months };
    return this.db.tx(() => {
      // Cùng một số còn đang chăm sóc thì ghi thêm vào khách cũ, để hai cán bộ không cùng gọi một người. Trả lời ra ngoài thì như nhau, không để lộ số này đã có.
      const old = this.db.get("SELECT * FROM leads WHERE phone_key=? AND market=? AND status NOT IN ('stopped','passed') ORDER BY id DESC LIMIT 1", key, market);
      const about = seen ? `Quan tâm đơn ${seen.code}: ${seen.title}. ` : "", ask = `${about}Muốn được gọi: ${SLOTS[slot][0].toLowerCase()}.`;
      if (old) {
        this.db.update("leads", { ...consent, want_news: old.want_news || consent.want_news, name_enc: encrypt(this.key, name), call_slot: slot, due_at: due, ...(seen ? { order_id: seen.id, order_title: seen.title } : {}), last_contact_at: now, updated_at: now, version: old.version + 1 }, "id=?", old.id);
        this._event(old.id, null, "again", ask); return { id: old.id, due_at: due };
      }
      const officer = this._choose(seen, market);
      const id = this.db.insert("leads", { market, status: "new", name_enc: encrypt(this.key, name), phone_enc: encrypt(this.key, phone), phone_key: key, phone_tail: phone.slice(-3), call_slot: slot, order_id: seen ? seen.id : null, order_title: seen ? seen.title : "", source, who: data.who === "ctv" ? "ctv" : "lao_dong", ...consent, officer_id: officer, due_at: due, first_due_at: due, last_contact_at: now, created_at: now, updated_at: now });
      this._event(id, null, "created", ask); return { id, due_at: due };
    });
  }

  // ---------- Trang quản trị ----------
  /** Chỉ khách của bên mình. Người thấy cả hai bên thì xem từng bên một (only). */
  _scope(actor, only = "") {
    const sides = marketsOf(actor).filter(m => !only || m === only), where = ["l.market IN (SELECT value FROM json_each(?))", [JSON.stringify(sides)]];
    return can(actor, "leads.all") ? where : [`${where[0]} AND l.officer_id=?`, [...where[1], actor.id]];
  }
  /** Khách của cán bộ khác: khóa nguồn đơn đang bật thì quản lý phải được cấp quyền Xem dữ liệu cá nhân mới thấy tên, số. Khách chưa có người chăm sóc thì vẫn thấy để chia. */
  _private(l, actor, names) { return !this.lock.seesPeople(actor) && !!l.officer_id && l.officer_id !== actor.id && this._works(names.get(l.officer_id), l); }
  _late(l) { return ["new", "appointment"].includes(l.status) && !!l.due_at && l.due_at < this._iso(); }
  /** Số đầy đủ chỉ trả cho cán bộ của khách. Quản lý bấm mở từng khách mới thấy số, và lần mở được ghi nhật ký. */
  _view(l, actor, names, { full = false } = {}) {
    const mine = l.officer_id === actor.id, show = full || mine, u = names.get(l.officer_id);
    if (!l.erased_at && this._private(l, actor, names)) return { ...this._view({ ...l, erased_at: "x" }, actor, names), name: "Khách của cán bộ khác", erased: false, locked: true };
    return {
      id: l.id, market: l.market, version: l.version, status: l.status, status_name: STATUS[l.status], name: l.erased_at ? "(đã xóa thông tin)" : this._open(l.name_enc), phone: l.erased_at ? "" : show ? this._open(l.phone_enc) : `...${l.phone_tail}`, phone_full: show && !l.erased_at,
      call_slot: (SLOTS[l.call_slot] || SLOTS.asap)[0], order_id: l.order_id, order_title: l.order_title, source_name: SOURCES[l.source] || "", who: l.who, want_news: !!l.want_news, officer_id: l.officer_id, officer_name: u ? u.name : "", officer_off: !!l.officer_id && !this._works(u, l),
      due_at: l.due_at, late: this._late(l), first_call_at: l.first_call_at, created_at: l.created_at, updated_at: l.updated_at, erased: !!l.erased_at, delete_at: l.erased_at ? null : this._iso(this._deleteAt(l)), expiring: this._expiring(l)
    };
  }
  /** Lúc thông tin bị xóa: hết hạn giữ kể từ lần liên hệ cuối, hoặc từ ngày đã hẹn gọi nếu hẹn muộn hơn. Cài đặt tăng số tháng thì khách cũ vẫn theo số tháng họ đã đồng ý. */
  _deleteAt(l) { const from = [l.last_contact_at || l.created_at, l.status === "appointment" ? l.due_at || "" : ""].sort().pop(); return addMonths(Date.parse(from), Math.min(l.keep_months, this.settings.get("lead_keep_months"))); }
  _expiring(l) { return !l.erased_at && l.status !== "stopped" && this._deleteAt(l) - this.now() < WARN_DAYS * DAY; }
  _names() { return new Map(this.db.all("SELECT id, name, status, role, market FROM users").map(u => [u.id, u])); }
  /** Cán bộ còn chăm sóc được khách này: đang hoạt động và vẫn làm ở bên của khách. */
  _works(u, l) { return !!u && u.status === "active" && inMarket(u, l.market); }
  _get(actor, id) {
    const [w, a] = this._scope(actor), l = this.db.get(`SELECT l.* FROM leads l WHERE l.id=? AND ${w}`, Number(id) || 0, ...a);
    if (!l) throw new AppError(404, "Không tìm thấy khách này trong danh sách của bạn.");
    if (!l.erased_at && this._private(l, actor, this._names())) throw this.lock._no("Khách này do cán bộ khác chăm sóc. Cần xem thì nhờ Super Admin cấp quyền Xem dữ liệu cá nhân.", l.market, `Khách #${l.id}`); return l;
  }

  list(actor, { status = "todo", officer = "", q = "", page = 1, size = 20, market = "" } = {}) {
    const [w, a] = this._scope(actor, market), names = this._names(), now = this._iso();
    let rows = this.db.all(`SELECT l.* FROM leads l WHERE ${w} ORDER BY l.id DESC`, ...a);
    const off = l => !this._works(names.get(l.officer_id), l);
    const counts = { todo: 0, late: 0, unassigned: 0, expiring: 0, all: rows.length }; for (const k of Object.keys(STATUS)) counts[k] = 0;
    const todo = l => ["new", "appointment"].includes(l.status), alive = l => !["stopped", "passed"].includes(l.status);
    for (const l of rows) { counts[l.status]++; if (todo(l)) counts.todo++; if (this._late(l)) counts.late++; if (this._expiring(l)) counts.expiring++; if (alive(l) && off(l)) counts.unassigned++; }
    const pick = { todo, late: l => this._late(l), expiring: l => this._expiring(l), unassigned: l => alive(l) && off(l), all: () => true }[status] || (l => l.status === status);
    rows = rows.filter(pick); if (officer) rows = rows.filter(l => l.officer_id === officer);
    const text = String(q).trim().toLowerCase(), digits = text.replace(/\D/g, "");
    const open = l => !l.erased_at && !this._private(l, actor, names);
    if (text) rows = rows.filter(l => (digits.length >= 3 && open(l) && this._open(l.phone_enc).endsWith(digits)) || (open(l) && this._open(l.name_enc).toLowerCase().includes(text)) || l.order_title.toLowerCase().includes(text) || String(l.id) === text.replace(/^#/, ""));
    // Việc cần gọi: ai tới hạn trước đứng trước.
    if (["todo", "late", "new", "appointment"].includes(status)) rows.sort((x, y) => String(x.due_at || "9").localeCompare(String(y.due_at || "9")));
    return { total: rows.length, page, size, counts, now, statuses: STATUS, can_all: can(actor, "leads.all"), form_open: formOpen(this.settings.all()), leads: rows.slice((page - 1) * size, page * size).map(l => this._view(l, actor, names)), ...(can(actor, "leads.all") ? { report: this.report(30, market ? [market].filter(m => inMarket(actor, m)) : marketsOf(actor)) } : {}) };
  }

  get(actor, id) {
    const l = this._get(actor, id); if (l.officer_id !== actor.id && !l.erased_at) this.audit.write(actor, "Mở thông tin khách", `Khách #${l.id}`, null, null, l.market);
    return { ...this._view(l, actor, this._names(), { full: true }), consent_text: l.consent_text, consent_at: l.consent_at, events: this.db.all("SELECT * FROM lead_events WHERE lead_id=? ORDER BY id DESC", l.id).map(e => ({ at: e.at, user_name: e.user_name, kind: e.kind, text: this._open(e.text_enc) })) };
  }

  update(actor, id, patch) {
    return this.db.tx(() => {
      const l = this._get(actor, id); if (l.erased_at) throw new AppError(409, "Thông tin khách này đã được xóa.");
      if (patch.version !== undefined && Number(patch.version) !== l.version) throw new AppError(409, "Khách này vừa được người khác cập nhật. Hãy mở lại để xem bản mới nhất.", "STALE");
      const t = this.now(), now = this._iso(t), next = {}, log = [], note = String(patch.note || "").trim().slice(0, 1000);
      if (patch.status !== undefined && !STATUS[patch.status]) throw new AppError(400, "Bước chăm sóc không hợp lệ.");
      if (patch.no_answer === true) { if (!["new", "appointment", "called"].includes(l.status)) throw new AppError(409, "Khách đã qua bước gọi điện."); next.due_at = this._iso(dueAt("asap", t, this.settings.get("lead_call_minutes"))); if (l.status === "called") next.status = "new"; log.push("Gọi chưa được, sẽ gọi lại"); }
      else if (patch.status !== undefined) {
        if (patch.status === "appointment") {
          const at = Date.parse(patch.next_call_at || ""); if (!Number.isFinite(at) || at < t - 60e3 || at > t + 180 * DAY) throw new AppError(400, "Hãy chọn ngày giờ hẹn, từ bây giờ tới 6 tháng.", "NEED_TIME");
          next.due_at = this._iso(at);
        } else next.due_at = patch.status === "new" ? l.due_at || now : null;
        if (patch.status !== l.status) { next.status = patch.status; log.push(`${STATUS[l.status]} → ${STATUS[patch.status]}`); }
      }
      if (!l.first_call_at && (patch.no_answer === true || (next.status && !["new", "stopped"].includes(next.status)))) next.first_call_at = now;
      if (patch.officer_id !== undefined && (patch.officer_id || null) !== l.officer_id) {
        if (!can(actor, "leads.all")) throw new AppError(403, "Chỉ quản lý được chuyển khách cho người khác.", "FORBIDDEN");
        const u = patch.officer_id ? this.users.byId(patch.officer_id) : null;
        if (patch.officer_id && (!this._works(u, l) || !can(u, "leads.own"))) throw new AppError(400, "Người này đang bị khóa, làm ở bên khác hoặc không có quyền chăm sóc khách.");
        next.officer_id = u ? u.id : null; log.push(u ? `Chuyển cho ${u.name}` : "Bỏ người phụ trách");
      }
      if (patch.want_news !== undefined && !!patch.want_news !== !!l.want_news) { if (patch.want_news) throw new AppError(400, "Chỉ khách mới tự đăng ký nhận đơn mới được."); next.want_news = 0; log.push("Khách không nhận tin đơn mới nữa"); }
      if (!log.length && !note && next.due_at === undefined) return this.get(actor, id);
      this.db.update("leads", { ...next, last_contact_at: patch.no_answer || next.status || note ? now : l.last_contact_at, updated_at: now, version: l.version + 1 }, "id=?", l.id);
      this._event(l.id, actor, patch.no_answer ? "no_answer" : next.status ? "status" : next.officer_id !== undefined ? "assign" : "note", [log.join(". "), note].filter(Boolean).join(". "));
      this.audit.write(actor, "Cập nhật khách", `Khách #${l.id}`, { status: l.status }, { status: next.status || l.status, ...(next.officer_id !== undefined ? { officer_id: next.officer_id } : {}) }, l.market);
      // Chuyển khách cho người khác xong thì cán bộ cũ không còn xem được nữa.
      return this._view(this.db.get("SELECT * FROM leads WHERE id=?", l.id), actor, this._names());
    });
  }

  _wipe(id) { wipeLead((sql, ...p) => this.db.run(sql, ...p), id, this._iso()); }
  /** Xóa theo trong các bản sao lưu trên máy này. Bản sao ở máy tính Windows tự làm việc này mỗi lần chép, xem scripts/tu-dong-bo.js. */
  forgetCopies() { return this.backup ? this.backup.forget(this.db.all("SELECT id, created_at FROM leads WHERE erased_at IS NOT NULL")) : 0; }
  /** Khách yêu cầu xóa: xóa hẳn tên, số và ghi chú, chỉ giữ dòng trống để đếm. Không khôi phục được. */
  erase(actor, id) {
    this.db.tx(() => { const l = this._get(actor, id); if (!l.erased_at) { this._wipe(l.id); this.audit.write(actor, "Xóa thông tin khách theo yêu cầu", `Khách #${l.id}`, null, null, l.market); } });
    this.forgetCopies(); return { ok: true };
  }
  /** Hết thời hạn đã nói với khách thì tự xóa. */
  purge() {
    const old = this.db.all("SELECT * FROM leads WHERE erased_at IS NULL").filter(l => this._deleteAt(l) <= this.now());
    if (old.length) this.db.tx(() => { old.forEach(l => this._wipe(l.id)); this.audit.write(null, "Tự xóa thông tin khách hết hạn giữ", `${old.length} khách`); });
    return old.length;
  }

  /** Số liệu 30 ngày: bao nhiêu khách, gọi đúng hẹn mấy phần, tới bước nào. */
  report(days = 30, markets = Object.keys(MARKETS)) {
    const since = this._iso(this.now() - days * DAY), rows = this.db.all("SELECT * FROM leads WHERE created_at>=? AND market IN (SELECT value FROM json_each(?))", since, JSON.stringify(markets)), names = this._names(), now = this._iso();
    const sum = list => { const due = list.filter(l => l.first_call_at || l.first_due_at < now), ok = due.filter(l => l.first_call_at && l.first_call_at <= l.first_due_at); return { total: list.length, on_time: due.length ? Math.round(ok.length / due.length * 100) : null, applied: list.filter(l => ["applied", "passed"].includes(l.status)).length, passed: list.filter(l => l.status === "passed").length }; };
    const by = new Map(); for (const l of rows) { const k = l.officer_id || ""; by.set(k, [...(by.get(k) || []), l]); }
    return { days, ...sum(rows), officers: [...by].map(([id, list]) => ({ name: id ? names.get(id)?.name || "Tài khoản đã xóa" : "Chưa chia", ...sum(list) })).sort((a, b) => b.total - a.total) };
  }
  summary(actor, market = "") {
    if (!can(actor, "leads.own")) return null;
    const { counts } = this.list(actor, { size: 1, market }); return { todo: counts.todo, late: counts.late, expiring: counts.expiring, unassigned: can(actor, "leads.all") ? counts.unassigned : 0 };
  }

  exportRows(actor, market = "") {
    const [w, a] = this._scope(actor, market), names = this._names(), rows = this.db.all(`SELECT l.* FROM leads l WHERE l.erased_at IS NULL AND ${w} ORDER BY l.id DESC`, ...a).filter(l => !this._private(l, actor, names));
    this.audit.write(actor, "Xuất danh sách khách ra Excel", `${rows.length} khách`, null, null, market || "dai_loan");
    return rows.map(l => { const v = this._view(l, actor, names, { full: true }); return [l.id, l.created_at, v.name, v.phone, v.status_name, v.officer_name || "Chưa chia", v.order_title, v.call_slot, l.due_at, l.first_call_at, v.source_name, v.want_news ? "Có" : "Không", l.consent_at]; });
  }
}

module.exports = { LeadService, STATUS, SLOTS, CONSENT_VERSION, consentTexts, privacyPolicy, dueAt, addMonths, requireLeadPhone, requireLeadName };
