/**
 * Hồ sơ người lao động, chỉ có ở web hai tab (lần 9, chủ dự án chọn "Làm cả hai phần" lúc 07:59 ngày 01/01/2027).
 * Khách chỉ thành người lao động khi chính họ đồng ý lập hồ sơ: tự bấm trên trang riêng, hoặc ký giấy. Trước lúc đó web chỉ ghi "đang chờ khách số mấy đồng ý", không giữ thêm gì.
 * Không lưu ảnh giấy tờ, số giấy tờ, kết quả khám sức khỏe; chỉ ghi loại giấy nào đã có và ngày hết hạn. Tên, số, nguyện vọng, ghi chú được mã hóa, mỗi lần mở hồ sơ đều ghi nhật ký.
 * Giữ 5 năm kể từ lần cập nhật cuối rồi xóa hẳn, cả trong bản sao lưu (wipeWorker ở backup.js). worker_steps không có thông tin riêng nên giữ lại để đếm tỷ lệ chốt.
 * Lời nói với người lao động trong fileTexts, referTexts và mục Hồ sơ trong privacyPolicy (leads.js) phải đúng với việc web làm thật. Đổi câu chữ thì tăng số bản và cho chủ dự án duyệt lại.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { MARKETS, can, inMarket, serves, reachOf } = require("./permissions");
const { encrypt, decrypt, newToken, hashToken } = require("./security");
const { companyInfo, hotlines } = require("./settings");
const { wipeWorker } = require("./backup");
const { addMonths, requireLeadName, requireLeadPhone } = require("./leads");
const { normalizeVi } = require("./parser");
const { NO_LOCK } = require("./source-lock");

const DAY = 86400e3, HOUR = 3600e3, VN = 7 * HOUR;
/** 12 bước, đúng thứ tự. Từ bước Đăng ký trở đi phải chọn đơn, để đếm được tỷ lệ chốt của từng đơn. */
const STEPS = { tim: "Tìm đơn", chon: "Chọn đơn", dang_ky: "Đăng ký", ho_so: "Chuẩn bị hồ sơ", cho_pv: "Chờ phỏng vấn", pv: "Phỏng vấn", dat: "Đạt", thu_tuc: "Làm thủ tục", cho_bay: "Chờ xuất cảnh", da_bay: "Đã xuất cảnh", lam_viec: "Làm việc ở nước ngoài", ho_tro: "Yêu cầu hỗ trợ" };
const ENDS = { khong_dat: "Không đạt", dung: "Dừng" }, ALL = { ...STEPS, ...ENDS }, ORDER = Object.keys(STEPS), at = s => ORDER.indexOf(s), ABROAD = at("da_bay");
const PAPERS = { ho_chieu: "Hộ chiếu", cccd: "Căn cước công dân", ly_lich_tp: "Phiếu lý lịch tư pháp", suc_khoe: "Giấy khám sức khỏe", so_yeu: "Sơ yếu lý lịch", bang_cap: "Bằng cấp, chứng chỉ nghề", bang_lai: "Bằng lái xe", anh_the: "Ảnh thẻ", khai_sinh: "Giấy khai sinh, xác nhận cư trú", ket_hon: "Giấy đăng ký kết hôn", hop_dong: "Hợp đồng", visa: "Thị thực, giấy phép lao động", khac: "Giấy khác" };
/** Gợi ý khi đơn không ghi cần giấy gì. Cán bộ thêm, bớt được. */
const USUAL = { dai_loan: ["ho_chieu", "cccd", "ly_lich_tp", "suc_khoe", "so_yeu", "anh_the"], chau_au: ["ho_chieu", "cccd", "ly_lich_tp", "so_yeu", "bang_cap", "anh_the"] };
const PAPER_WORDS = [["ho_chieu", /ho chieu|passport/], ["cccd", /can cuoc|cccd|cmnd|chung minh/], ["ly_lich_tp", /tu phap/], ["suc_khoe", /suc khoe/], ["so_yeu", /so yeu|ly lich|\bcv\b/], ["bang_lai", /bang lai|giay phep lai|gplx/], ["bang_cap", /bang (?:cap|nghe|tot nghiep)|chung chi|tay nghe/], ["anh_the", /anh the|\banh\b.*(?:3x4|4x6|3,5|nen trang)/], ["khai_sinh", /khai sinh|cu tru|ho khau/], ["ket_hon", /ket hon|hon nhan|doc than/], ["hop_dong", /hop dong/], ["visa", /visa|thi thuc|giay phep lao dong/]];
/** Nhắc trước khi giấy hết hạn. Hộ chiếu nhắc sớm vì làm lại mất thời gian và nhiều nơi đòi còn hạn ít nhất 6 tháng. */
const warnDays = kind => (kind === "ho_chieu" ? 180 : 30);
const DATES = { phong_van: "Phỏng vấn, thi tuyển", xuat_canh: "Xuất cảnh", nop_ho_so: "Nộp hồ sơ", hoc: "Học tiếng, học nghề", khac: "Việc khác" };
/** Chỉ hỏi những gì cần để tìm đơn và làm thủ tục. Thêm ô ở đây thì phải sửa câu xin đồng ý. */
const INFO = { wish: ["Nguyện vọng", 300], country: ["Nước muốn đi", 80], trade: ["Nghề muốn làm", 120], experience: ["Kinh nghiệm", 500], referrer: ["Người giới thiệu", 80] };
const KEEP_MONTHS = 60, FILE_VERSION = 1, REFER_VERSION = 1, STALE_DAYS = 14;
const LINK_HOURS = 72, LINK_TRIES = 5, SESSION_DAYS = 180, MAX_DEVICES = 3, MAX_PAPERS = 30, MAX_DATES = 50;

function fileTexts(c) {
  const co = companyInfo(c);
  return {
    version: FILE_VERSION,
    main: `Tôi đồng ý để ${co.name} lập hồ sơ đi làm ở nước ngoài cho tôi, gồm: họ tên, số điện thoại, nguyện vọng, nước và nghề muốn đi, kinh nghiệm, người giới thiệu, đơn đăng ký, các bước đã qua, lịch phỏng vấn và xuất cảnh, loại giấy tờ đã có kèm ngày hết hạn, ghi chú của cán bộ, yêu cầu tôi gửi; để làm thủ tục, nhắc lịch và hỗ trợ tôi. Công ty giữ hồ sơ này 5 năm kể từ lần cập nhật cuối, kể cả khi tôi chưa trúng tuyển, rồi tự xóa.`,
    note: "Web không lưu ảnh hay số hộ chiếu, căn cước, không lưu kết quả khám sức khỏe. Chỉ cán bộ phụ trách và quản lý của công ty xem được, mỗi lần mở đều được ghi lại. Công ty hỏi anh/chị trước khi chuyển hồ sơ cho nơi khác. Anh/chị xem, xin sửa, rút lại đồng ý hoặc xin xóa bất cứ lúc nào, ngay trên trang riêng của mình hoặc qua hotline."
  };
}
const referTexts = () => ({ version: REFER_VERSION, main: "Tôi đồng ý cho người giới thiệu mở đường dẫn này để xem tên gọi của tôi và tôi đang ở bước nào. Họ không thấy số điện thoại, đơn, giấy tờ, lịch hẹn hay ghi chú. Tôi tắt được bất cứ lúc nào." });

const DAY_START = 8, DAY_END = 20, dayVN = t => new Date(t + VN).toISOString().slice(0, 10), pct = (a, b) => (b ? Math.round(a / b * 100) : null);
const clean = (v, max) => String(typeof v === "string" ? v : "").replace(/\r\n?/g, "\n").replace(/[<>\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, max);
/** Web đã nói không giữ số giấy tờ, nên ai gõ số căn cước 12 số, số hộ chiếu một chữ và 7 đến 8 số thì không cho lưu. */
function noPaperNumber(text) { if (/(?<!\d)\d{12}(?!\d)|(?<![\p{L}\d])[A-Za-z]\d{7,8}(?!\d)/u.test(String(text).replace(/(\d)[ .](?=\d)/g, "$1"))) throw new AppError(400, "Web không giữ số căn cước, số hộ chiếu. Hãy bỏ số đó ra rồi gửi lại.", "PAPER_NUMBER"); return text; }
/** Chữ cán bộ ghi vào hồ sơ: không số giấy tờ, không tên bệnh. Người lao động tự viết yêu cầu thì không chặn tên bệnh, vì có khi họ đang cần cấp cứu. */
const SICK = /\b(?:viem gan|hiv|giang mai|lao phoi|ung thu|tieu duong|huyet ap|tim mach|dong kinh|tram cam|mang thai|co thai|duong tinh)\b/;
function staffText(text) { if (SICK.test(normalizeVi(text))) throw new AppError(400, "Web đã nói với người lao động là không giữ kết quả khám sức khỏe. Hãy bỏ tên bệnh ra, ghi chung như: cần khám lại.", "HEALTH_TEXT"); return noPaperNumber(text); }
const paperKind = text => (PAPER_WORDS.find(([, re]) => re.test(normalizeVi(text))) || ["khac"])[0];

class WorkerService {
  constructor({ db, audit, settings, orders, users, leads, tickets, secretKey, backup = null, lock = NO_LOCK, now = Date.now }) { Object.assign(this, { db, audit, settings, orders, users, leads, tickets, key: secretKey, backup, lock, now, care: null, push: null, tell: () => {} }); }
  _iso(t = this.now()) { return new Date(t).toISOString(); }
  _seal(t) { return t ? encrypt(this.key, t) : ""; }
  _open(t) { if (!t) return ""; try { return decrypt(this.key, t); } catch { return "(không mở được, sai khóa)"; } }
  _row(id) { return this.db.get("SELECT * FROM workers WHERE id=?", Number(id) || 0); }
  _event(id, actor, kind, text = "", step = "") { this.db.insert("worker_events", { worker_id: id, at: this._iso(), user_id: actor?.id || "", user_name: actor?.name || "Người lao động", kind, step, text_enc: this._seal(text) }); }
  _log(actor, action, w, before = null, after = null) { this.audit.write(actor, action, `Hồ sơ #${w.id}`, before, after, w.side); }
  _put(w, next, touch = true) { const now = this._iso(); this.db.update("workers", { ...next, ...(touch ? { touched_at: now } : {}), updated_at: now, version: w.version + 1 }, "id=?", w.id); return this._row(w.id); }
  /** Công tắc chỉ bật sau khi chủ dự án duyệt đúng câu chữ, xem GUEST_PARTS ở care-routes.js. */
  get on() { const c = this.settings.all(); return c.worker_files === true && !!companyInfo(c).name; }
  get referOn() { return this.on && this.settings.get("worker_refer") === true; }
  _mustOn() { if (!this.on) throw new AppError(503, "Phần Hồ sơ người lao động chưa bật, đang chờ chủ web duyệt câu xin đồng ý.", "FILES_OFF"); }

  // ---------- Ai được thấy hồ sơ nào: giống bên khách hàng ----------
  _fits(u, side) { return !!u && u.status === "active" && serves(u, side) && can(u, "leads.own"); }
  _boss(actor, side) { return can(actor, "leads.all") && inMarket(actor, side); }
  _may(actor, w) { return !!w && serves(actor, w.side) && (this._boss(actor, w.side) || (can(actor, "leads.own") && w.officer_id === actor.id)); }
  _private(w, actor) { return !this.lock.seesPeople(actor) && !!w.officer_id && w.officer_id !== actor.id && this._fits(this.users.byId(w.officer_id), w.side); }
  _bosses(side) { return this.db.all("SELECT * FROM users WHERE status='active'").filter(u => can(u, "leads.all") && inMarket(u, side)).map(u => u.id); }
  _holders(w) { const u = w.officer_id ? this.users.byId(w.officer_id) : null; return this._fits(u, w.side) ? [u.id] : this._bosses(w.side); }
  _get(actor, id, { draft = false } = {}) {
    const w = this._row(id); if (!this._may(actor, w)) throw new AppError(404, "Không tìm thấy hồ sơ này trong danh sách của bạn.");
    if (!w.erased_at && this._private(w, actor)) throw this.lock._no("Hồ sơ này do cán bộ khác phụ trách. Cần xem thì nhờ Super Admin cấp quyền Xem dữ liệu cá nhân.", w.side, `Hồ sơ #${w.id}`);
    if (w.erased_at) throw new AppError(409, "Hồ sơ này đã được xóa."); if (!draft && !w.consent_at) throw new AppError(409, "Người này chưa đồng ý lập hồ sơ nên web chưa giữ gì thêm. Gửi link để họ đồng ý trước.", "NEED_CONSENT"); return w;
  }
  brief(actor, id) { const w = id ? this._row(id) : null; if (!w) return null; const open = !w.erased_at && this._may(actor, w) && !this._private(w, actor); return { id: w.id, side: w.side, name: open ? this._name(w) : `Hồ sơ #${w.id}`, open }; }
  _lead(w) { return w.lead_id ? this.db.get("SELECT * FROM leads WHERE id=? AND erased_at IS NULL", w.lead_id) : null; }
  /** Chưa đồng ý thì tên và số vẫn nằm ở phần Khách hàng, hồ sơ không chép lại. */
  _name(w) { if (w.consent_at) return this._open(w.name_enc); const l = this._lead(w); return l ? this._open(l.name_enc) : ""; }
  _phone(w) { if (w.consent_at) return this._open(w.phone_enc); const l = this._lead(w); return l ? this._open(l.phone_enc) : ""; }
  _info(w) { try { return w.info_enc ? JSON.parse(decrypt(this.key, w.info_enc)) : {}; } catch { return {}; } }
  _deleteAt(w) { return addMonths(Date.parse(w.touched_at), w.keep_months || KEEP_MONTHS); }
  _paper(p) { const today = dayVN(this.now()), left = p.expires_on ? Math.round((Date.parse(p.expires_on) - Date.parse(today)) / DAY) : null; return { id: p.id, kind: p.kind, name: this._open(p.label_enc) || PAPERS[p.kind], have: !!p.have, expires_on: p.expires_on || "", left, state: !p.have ? "missing" : left === null ? "ok" : left < 0 ? "expired" : left <= warnDays(p.kind) ? "soon" : "ok" }; }
  _papers(id) { return this.db.all("SELECT * FROM worker_papers WHERE worker_id=? ORDER BY id", id).map(p => this._paper(p)); }
  _date(d) { return { id: d.id, kind: d.kind, name: DATES[d.kind] || DATES.khac, at: d.at, place: this._open(d.place_enc), done_at: d.done_at }; }
  _dates(id) { return this.db.all("SELECT * FROM worker_dates WHERE worker_id=? ORDER BY at", id).map(d => this._date(d)); }
  _orderOf(w) { const o = w.order_id ? this.orders[w.side].byId(w.order_id) : null; return w.order_id ? { id: w.order_id, title: w.order_title, public: !!o && o.status === "published" } : null; }

  // ---------- Danh sách ----------
  _view(w, actor) {
    const u = w.officer_id ? this.users.byId(w.officer_id) : null, locked = this._private(w, actor), draft = !w.consent_at, papers = draft || locked ? [] : this._papers(w.id), next = draft || locked ? null : this._dates(w.id).find(d => !d.done_at && d.at >= this._iso(this.now() - 2 * HOUR)) || null, phone = locked ? "" : this._phone(w);
    return { id: w.id, version: w.version, side: w.side, draft, locked, name: locked ? "Hồ sơ của cán bộ khác" : this._name(w) || "(khách đã bị xóa thông tin)", phone: phone ? `...${phone.slice(-3)}` : "", step: w.step, step_name: ALL[w.step], step_no: at(w.step) + 1, step_at: w.step_at, ended: w.step in ENDS, order: this._orderOf(w), officer_id: w.officer_id, officer_name: u ? u.name : "", officer_off: !!w.officer_id && !this._fits(u, w.side), next, missing: papers.filter(p => p.state === "missing").length, bad_papers: papers.filter(p => ["soon", "expired"].includes(p.state)).length, stale: this._stale(w), touched_at: w.touched_at, created_at: w.created_at };
  }
  _stale(w) { return !!w.consent_at && !(w.step in ENDS) && at(w.step) < ABROAD && Date.parse(w.touched_at) < this.now() - STALE_DAYS * DAY; }
  list(actor, { status = "active", step = "", officer = "", q = "", side = "", page = 1, size = 20 } = {}) {
    const sides = reachOf(actor, side), all = this.db.all("SELECT * FROM workers WHERE erased_at IS NULL AND side IN (SELECT value FROM json_each(?)) ORDER BY touched_at DESC, id DESC", JSON.stringify(sides)).filter(w => this._may(actor, w)), live = w => !!w.consent_at && !(w.step in ENDS);
    const soonIds = new Set(this.db.all("SELECT DISTINCT worker_id AS id FROM worker_dates WHERE done_at IS NULL AND at>=? AND at<=?", this._iso(this.now() - STALE_DAYS * DAY), this._iso(this.now() + 7 * DAY)).map(r => r.id)), paperIds = new Set(this.db.all("SELECT * FROM worker_papers WHERE have=1 AND expires_on<>''").filter(p => this._paper(p).state !== "ok").map(p => p.worker_id));
    const off = w => !this._fits(w.officer_id ? this.users.byId(w.officer_id) : null, w.side), pick = { active: live, soon: w => live(w) && soonIds.has(w.id), papers: w => live(w) && paperIds.has(w.id), stale: w => this._stale(w), unassigned: w => !(w.step in ENDS) && off(w), draft: w => !w.consent_at, ended: w => !!w.consent_at && w.step in ENDS, all: () => true }, counts = Object.fromEntries(Object.entries(pick).map(([k, f]) => [k, all.filter(f).length])), steps = Object.fromEntries(ORDER.map(k => [k, all.filter(w => live(w) && w.step === k).length]));
    let rows = all.filter(pick[status] || pick.active); if (ALL[step]) rows = rows.filter(w => w.step === step); if (officer) rows = rows.filter(w => w.officer_id === officer);
    const text = String(q).trim().toLowerCase(), digits = text.replace(/\D/g, ""), key = normalizeVi(text); if (text) rows = rows.filter(w => String(w.id) === text.replace(/^#/, "") || normalizeVi(w.order_title).includes(key) || (!this._private(w, actor) && (normalizeVi(this._name(w)).includes(key) || (digits.length >= 3 && this._phone(w).endsWith(digits)))));
    return { on: this.on, refer_on: this.referOn, total: rows.length, page, size, counts, by_step: steps, steps: STEPS, ends: ENDS, papers: PAPERS, dates: DATES, info: Object.fromEntries(Object.entries(INFO).map(([k, [name, max]]) => [k, { name, max }])), can_all: can(actor, "leads.all"), stale_days: STALE_DAYS, workers: rows.slice((page - 1) * size, page * size).map(w => this._view(w, actor)) };
  }
  /** Mỗi lần mở một hồ sơ đều ghi nhật ký, kể cả hồ sơ của chính mình: đúng lời đã nói với người lao động. */
  get(actor, id) { const w = this._get(actor, id, { draft: true }); this._log(actor, "Mở hồ sơ người lao động", w); return this._full(w, actor); }
  _full(w, actor) {
    const v = this._view(w, actor), devices = this.db.get("SELECT COUNT(*) AS n, MAX(last_seen_at) AS at FROM worker_sessions WHERE worker_id=? AND expires_at>?", w.id, this._iso()), link = { alive: !!w.link_hash && w.link_until > this._iso(), until: w.link_until || null, devices: devices.n, seen_at: devices.at || null }, lead = (l => (l && l.open ? l : null))(this.leads.brief(actor, w.lead_id));
    if (v.draft) return { ...v, phone: this._phone(w), lead, link, consent: fileTexts(this.settings.all()) };
    return { ...v, phone: this._phone(w), lead, link, info: this._info(w), papers: this._papers(w.id), dates: this._dates(w.id), refer: !!w.refer_on, consent_text: w.consent_text, consent_at: w.consent_at, consent_how: w.consent_how, delete_at: this._iso(this._deleteAt(w)), tickets: this.tickets.ofWorker(actor, w.id), wanted: this._wanted(w), events: this.db.all("SELECT * FROM worker_events WHERE worker_id=? ORDER BY id DESC LIMIT 200", w.id).map(e => ({ at: e.at, user_name: e.user_name, kind: e.kind, step: ALL[e.step] || "", text: this._open(e.text_enc) })) };
  }
  /** Giấy tờ đơn yêu cầu mà hồ sơ chưa ghi, để cán bộ bấm thêm một lượt. */
  _wanted(w) { const o = w.order_id ? this.orders[w.side].byId(w.order_id) : null, have = this._papers(w.id), lines = String((o && o.docs_text) || "").split(/\s*[;\n]\s*/).map(x => x.replace(/^\s*(?:[-–•+*]|\d{1,2}\s*[.)])\s*/, "").trim()).filter(Boolean).slice(0, 20), list = lines.length ? lines.map(x => { const kind = paperKind(x); return { kind, label: kind === "khac" ? x.slice(0, 80) : "" }; }) : USUAL[w.side].map(kind => ({ kind, label: "" })); return { from_order: lines.length > 0, items: list.filter((x, i) => list.findIndex(y => y.kind === x.kind && y.label === x.label) === i && !have.some(p => p.kind === x.kind && (x.kind !== "khac" || p.name === x.label))) }; }

  // ---------- Lập hồ sơ ----------
  /** Số hồ sơ đã có lời đồng ý của khách này, để chỗ xóa khách biết mà nhắc xóa cả hai nơi. */
  holds(leadId) { const w = this.db.get("SELECT id FROM workers WHERE lead_id=? AND erased_at IS NULL AND consent_at IS NOT NULL", leadId); return w ? w.id : 0; }
  ofLead(actor, leadId) { const w = this.db.get("SELECT * FROM workers WHERE lead_id=? AND erased_at IS NULL ORDER BY id DESC LIMIT 1", Number(leadId) || 0); return w && this._may(actor, w) ? { id: w.id, draft: !w.consent_at, step_name: ALL[w.step] } : w ? { id: 0 } : null; }
  /** Từ một khách đang chăm sóc. Chưa có lời đồng ý thì chỉ tạo chỗ chờ; có giấy đã ký thì lập luôn. */
  create(actor, { lead_id, signed = false, signed_at = "" } = {}) {
    this._mustOn(); const lead = this.db.get("SELECT * FROM leads WHERE id=? AND erased_at IS NULL", Number(lead_id) || 0); if (!lead || !this.leads.sees(actor, lead)) throw new AppError(404, "Không tìm thấy khách này trong danh sách của bạn.");
    const old = this.db.get("SELECT * FROM workers WHERE erased_at IS NULL AND side=? AND (lead_id=? OR (phone_key<>'' AND phone_key=?))", lead.market, lead.id, lead.phone_key); if (old) { if (signed && !old.consent_at && this._may(actor, old)) return this._full(this._sign(actor, old, signed_at), actor); throw new AppError(409, this._may(actor, old) ? `Người này đã có hồ sơ #${old.id}.` : "Người này đã có hồ sơ, do cán bộ khác phụ trách.", "HAVE_FILE"); }
    const now = this._iso(), officer = lead.officer_id || (this._fits(actor, lead.market) && !this._boss(actor, lead.market) ? actor.id : null);
    const w = this.db.tx(() => { const id = this.db.insert("workers", { side: lead.market, lead_id: lead.id, officer_id: officer, order_id: lead.order_id, order_title: lead.order_title, step: lead.order_id ? "chon" : "tim", step_at: now, touched_at: now, created_by: actor.id, created_at: now, updated_at: now }), x = this._row(id); this._log(actor, "Lập hồ sơ người lao động", x, null, { khach: lead.id }); return signed ? this._sign(actor, x, signed_at) : x; });
    return this._full(w, actor);
  }
  _sign(actor, w, signed_at) {
    const t = this.now(), when = Date.parse(signed_at || ""); if (!Number.isFinite(when) || when > t + 5 * 60e3 || when < t - 365 * DAY) throw new AppError(400, "Hãy chọn ngày người lao động ký giấy đồng ý.", "NEED_TIME"); const c = fileTexts(this.settings.all());
    return this._agree(w, { how: "paper", when, text: `Ký trên giấy, ${actor.name} giữ giấy và ghi lại. Nội dung: ${c.main} ${c.note}`, actor });
  }
  /** Từ đây khách được tính là người lao động: chép tên và số sang hồ sơ, hạn giữ thành 5 năm. */
  /** Mỗi số điện thoại một hồ sơ ở mỗi bên. */
  _single(w, key) { const x = this.db.get("SELECT id FROM workers WHERE erased_at IS NULL AND consent_at IS NOT NULL AND side=? AND phone_key=? AND id<>?", w.side, key, w.id); if (x) throw new AppError(409, "Số điện thoại này đã có hồ sơ ở công ty. Anh/chị nhờ cán bộ phụ trách hoặc quản lý xem lại giúp.", "HAVE_FILE"); }
  _agree(w, { how, when, text, actor = null }) {
    const lead = this._lead(w); if (lead) this._single(w, lead.phone_key); if (!lead) throw new AppError(410, "Thông tin khách này đã bị xóa nên không lập hồ sơ được. Anh/chị gọi hotline giúp công ty.", "LEAD_GONE"); const now = this._iso();
    return this.db.tx(() => {
      this._put(w, { name_enc: lead.name_enc, phone_enc: lead.phone_enc, phone_key: lead.phone_key, phone_tail: lead.phone_tail, consent_version: FILE_VERSION, consent_text: text, consent_at: this._iso(when), consent_how: how, keep_months: KEEP_MONTHS, step_at: now });
      const x = this._row(w.id); this._event(w.id, actor, "created", how === "paper" ? "Đồng ý lập hồ sơ, ký trên giấy" : "Tự đồng ý lập hồ sơ trên trang riêng", x.step); this._step(x); this._log(actor, "Người lao động đồng ý lập hồ sơ", x, null, { dong_y: how === "paper" ? "ký trên giấy" : "tự bấm trên trang riêng" });
      this.leads.follow(lead.id, "applied", actor, `Đã lập hồ sơ #${w.id}`); return x;
    });
  }
  _step(w) { this.db.insert("worker_steps", { worker_id: w.id, side: w.side, step: w.step, order_id: w.order_id, order_title: w.order_title, officer_id: w.officer_id, at: this._iso() }); }

  // ---------- Cập nhật ----------
  _changed(w, patch) { if (patch.version !== undefined && Number(patch.version) !== w.version) throw new AppError(409, "Hồ sơ này vừa được người khác cập nhật. Hãy mở lại để xem bản mới nhất.", "STALE"); }
  update(actor, id, patch = {}) {
    let ring = null; const out = this.db.tx(() => {
      const w = this._get(actor, id); this._changed(w, patch); const next = {}, log = [], note = staffText(clean(patch.note, 1000));
      if (patch.order_id !== undefined && (Number(patch.order_id) || null) !== w.order_id) { const o = patch.order_id ? this.orders[w.side].byId(Number(patch.order_id) || 0) : null; if (patch.order_id && (!o || o.status === "archived")) throw new AppError(400, "Không tìm thấy đơn này."); next.order_id = o ? o.id : null; next.order_title = o ? o.title : ""; log.push(o ? `Đơn: ${o.title}` : "Bỏ đơn đã chọn"); }
      if (patch.step !== undefined && patch.step !== w.step) { if (!Object.hasOwn(ALL, patch.step)) throw new AppError(400, "Bước này không có trong danh sách."); next.step = patch.step; next.step_at = this._iso(); log.push(`${ALL[w.step]} → ${ALL[patch.step]}`); }
      const step = next.step || w.step, order = "order_id" in next ? next.order_id : w.order_id; if (at(step) >= at("dang_ky") && !order) throw new AppError(400, "Từ bước Đăng ký trở đi phải chọn đơn.", "NEED_ORDER");
      if (patch.officer_id !== undefined && (patch.officer_id || null) !== w.officer_id) { if (!this._boss(actor, w.side)) throw new AppError(403, "Chỉ quản lý được chuyển hồ sơ cho người khác.", "FORBIDDEN"); const u = patch.officer_id ? this.users.byId(patch.officer_id) : null; if (patch.officer_id && (!this._fits(u, w.side) || !inMarket(u, w.side))) throw new AppError(400, "Người này đang bị khóa, làm ở bên khác hoặc không có quyền chăm sóc khách."); next.officer_id = u ? u.id : null; log.push(u ? `Chuyển cho ${u.name}` : "Bỏ người phụ trách"); if (u && u.id !== actor.id) ring = u.id; this.tickets.moveOfWorker(w.id, next.officer_id, actor); }
      if (patch.name !== undefined) { const name = requireLeadName(patch.name); if (name !== this._open(w.name_enc)) { next.name_enc = this._seal(name); log.push("Sửa họ tên"); } }
      if (patch.phone !== undefined) { const phone = requireLeadPhone(patch.phone); if (phone !== this._open(w.phone_enc)) { const key = this.leads._phoneKey(phone); this._single(w, key); Object.assign(next, { phone_enc: this._seal(phone), phone_key: key, phone_tail: phone.slice(-3) }); log.push("Đổi số điện thoại"); } }
      if (patch.info && typeof patch.info === "object") { const old = this._info(w), info = { ...old }, seen = []; for (const [k, [name, max]] of Object.entries(INFO)) if (patch.info[k] !== undefined) { const v = staffText(clean(patch.info[k], max)); if (v !== (old[k] || "")) { info[k] = v; seen.push(name.toLowerCase()); } } if (seen.length) { next.info_enc = this._seal(JSON.stringify(info)); log.push(`Sửa ${seen.join(", ")}`); } }
      if (!log.length && !note) return this._full(w, actor); const x = this._put(w, next); if (next.step || "order_id" in next) this._step(x);
      this._event(w.id, actor, next.step ? "step" : log.length ? "edit" : "note", [log.join(". "), note].filter(Boolean).join(". "), next.step || ""); if (log.length) this._log(actor, "Cập nhật hồ sơ người lao động", w, { buoc: ALL[w.step] }, { buoc: ALL[x.step], ...("officer_id" in next ? { officer_id: next.officer_id } : {}) });
      if (next.step) { const s = at(x.step) >= at("dat") ? "passed" : x.step === "dung" ? "stopped" : ""; if (s && w.lead_id) this.leads.follow(w.lead_id, s, actor, `Hồ sơ #${w.id}: ${ALL[x.step]}`); }
      return this._may(actor, x) && !this._private(x, actor) ? this._full(x, actor) : { id: w.id, moved: true, side: w.side };
    });
    if (ring) this.tell([ring], "worker_moved", out.side); return out;
  }
  /** items: [{ id, kind, label, have, expires_on, drop }]. Chỉ ghi loại giấy, có hay chưa và ngày hết hạn. */
  setPapers(actor, id, { version, items } = {}) {
    if (!Array.isArray(items) || !items.length || items.length > MAX_PAPERS) throw new AppError(400, `Mỗi lần lưu từ 1 đến ${MAX_PAPERS} giấy tờ.`);
    return this.db.tx(() => {
      const w = this._get(actor, id); this._changed(w, { version }); const say = [], now = this._iso();
      for (const i of items) {
        const old = i.id ? this.db.get("SELECT * FROM worker_papers WHERE id=? AND worker_id=?", Number(i.id) || 0, w.id) : null; if (i.id && !old) throw new AppError(404, "Không tìm thấy giấy tờ này trong hồ sơ.");
        if (i.drop) { if (old) { this.db.run("DELETE FROM worker_papers WHERE id=?", old.id); say.push(`Bỏ ${this._paper(old).name}`); } continue; } const kind = old ? old.kind : i.kind; if (!Object.hasOwn(PAPERS, kind)) throw new AppError(400, "Loại giấy tờ không hợp lệ.");
        const label = kind === "khac" ? staffText(clean(i.label !== undefined ? i.label : old ? this._open(old.label_enc) : "", 80)) : ""; if (kind === "khac" && label.length < 3) throw new AppError(400, "Hãy ghi tên giấy tờ."); const have = i.have === true ? 1 : 0, expires_on = have && i.expires_on ? String(i.expires_on) : "", d = Date.parse(expires_on);
        if (expires_on && (!/^\d{4}-\d{2}-\d{2}$/.test(expires_on) || !Number.isFinite(d) || new Date(d).toISOString().slice(0, 10) !== expires_on || d < this.now() - 3650 * DAY || d > this.now() + 30 * 366 * DAY)) throw new AppError(400, `Ngày hết hạn của ${label || PAPERS[kind]} chưa đúng.`);
        if (old) { if (old.have === have && old.expires_on === expires_on && this._open(old.label_enc) === label) continue; this.db.update("worker_papers", { have, expires_on, label_enc: this._seal(label), updated_at: now }, "id=?", old.id); } else this.db.insert("worker_papers", { worker_id: w.id, kind, label_enc: this._seal(label), have, expires_on, updated_at: now });
        say.push(`${label || PAPERS[kind]}: ${have ? `đã có${expires_on ? `, hạn ${expires_on.split("-").reverse().join("/")}` : ""}` : "chưa có"}`);
      }
      if (this.db.get("SELECT COUNT(*) AS n FROM worker_papers WHERE worker_id=?", w.id).n > MAX_PAPERS) throw new AppError(400, `Tối đa ${MAX_PAPERS} giấy tờ cho mỗi hồ sơ.`);
      if (!say.length) return this._full(w, actor); const x = this._put(w, {}); this._event(w.id, actor, "papers", say.join(". ")); this._log(actor, "Cập nhật giấy tờ hồ sơ", w, null, { giay_to: say.length }); return this._full(x, actor);
    });
  }
  /** Thêm, đổi, đánh dấu xong hay bỏ một lịch. Đổi giờ thì lời nhắc của giờ cũ không còn tác dụng, vì told_for ghi kèm giờ. */
  setDate(actor, id, { version, id: dateId, kind, at: when, place, done, drop } = {}) {
    let moved = null; const out = this.db.tx(() => {
      const w = this._get(actor, id); this._changed(w, { version }); const now = this._iso(), old = dateId ? this.db.get("SELECT * FROM worker_dates WHERE id=? AND worker_id=?", Number(dateId) || 0, w.id) : null; if (dateId && !old) throw new AppError(404, "Không tìm thấy lịch này trong hồ sơ."); const show = (k, t) => `${DATES[k]} lúc ${this._say(t)}`; let say;
      if (drop) { if (!old) throw new AppError(400, "Chưa chọn lịch cần bỏ."); this.db.run("DELETE FROM worker_dates WHERE id=?", old.id); say = `Bỏ lịch ${show(old.kind, old.at)}`; }
      else if (old && done !== undefined && when === undefined) { this.db.update("worker_dates", { done_at: done ? now : null, updated_at: now }, "id=?", old.id); say = `${done ? "Đã xong" : "Mở lại"}: ${show(old.kind, old.at)}`; }
      else {
        const t = Date.parse(when || ""); if (!Number.isFinite(t) || t < this.now() - DAY || t > this.now() + 730 * DAY) throw new AppError(400, "Hãy chọn ngày giờ, từ hôm nay tới 2 năm.", "NEED_TIME"); const k = Object.hasOwn(DATES, kind) ? kind : old ? old.kind : ""; if (!k) throw new AppError(400, "Hãy chọn loại lịch.");
        const row = { kind: k, at: this._iso(t), place_enc: this._seal(staffText(clean(place !== undefined ? place : old ? this._open(old.place_enc) : "", 300))), done_at: null, updated_at: now }; if (!old && this.db.get("SELECT COUNT(*) AS n FROM worker_dates WHERE worker_id=?", w.id).n >= MAX_DATES) throw new AppError(400, `Tối đa ${MAX_DATES} lịch cho mỗi hồ sơ.`);
        if (old) { this.db.update("worker_dates", row, "id=?", old.id); say = old.at === row.at ? `Sửa lịch ${show(k, row.at)}` : `Đổi lịch ${show(old.kind, old.at)} thành ${this._say(row.at)}`; } else { this.db.insert("worker_dates", { worker_id: w.id, ...row }); say = `Hẹn ${show(k, row.at)}`; }
      }
      const x = this._put(w, {}); this._event(w.id, actor, "dates", say); this._log(actor, "Cập nhật lịch hồ sơ", w); if (/^(?:Hẹn|Đổi lịch|Bỏ lịch)/.test(say)) moved = w; return this._full(x, actor);
    }); if (moved) this.tell([`hs:${moved.id}`], "my_date_new", moved.side); return out;
  }
  _say(t) { const d = new Date(Date.parse(t) + VN).toISOString(); return `${d.slice(11, 16)} ngày ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`; }

  // ---------- Trang riêng của người lao động ----------
  /** Link dùng một lần, sống 72 giờ, tạo link mới thì link cũ hết tác dụng. Web chỉ trả về một lần, cán bộ tự gửi. */
  makeLink(actor, id) {
    const w = this._get(actor, id, { draft: true }); if (!w.consent_at) { this._mustOn(); if (!this._lead(w)) throw new AppError(410, "Thông tin khách này đã bị xóa nên không lập hồ sơ được nữa.", "LEAD_GONE"); } const token = newToken(), until = this._iso(this.now() + LINK_HOURS * HOUR);
    this._put(w, { link_hash: hashToken("hs|" + token), link_until: until, link_tries: 0 }, false); this._log(actor, "Tạo link trang riêng cho người lao động", w); return { token, until, worker: this._full(this._row(w.id), actor) };
  }
  signOut(actor, id) { const w = this._get(actor, id, { draft: true }); this.db.run("DELETE FROM worker_sessions WHERE worker_id=?", w.id); this.db.run("DELETE FROM push_devices WHERE user_id=?", `hs:${w.id}`); this._put(w, { link_hash: "", link_until: null }, false); this._log(actor, "Ngắt mọi máy đang mở trang riêng", w); return this._full(this._row(w.id), actor); }
  /** Mở link: phải gõ đúng 4 số cuối điện thoại, sai 5 lần thì link hỏng. Chưa đồng ý thì trả về câu xin đồng ý, chưa mở gì cả. */
  open({ code, tail, agree, consent_version } = {}) {
    const gone = () => new AppError(410, "Link này đã dùng rồi hoặc đã hết hạn. Anh/chị nhắn cán bộ phụ trách gửi link khác.", "LINK_GONE"), w = code ? this.db.get("SELECT * FROM workers WHERE link_hash=? AND erased_at IS NULL", hashToken("hs|" + String(code))) : null; if (!w || w.link_until <= this._iso()) throw gone(); const phone = this._phone(w); if (!phone) throw gone();
    if (String(tail || "").replace(/\D/g, "") !== phone.slice(-4)) { const n = w.link_tries + 1, dead = n >= LINK_TRIES; this.db.update("workers", { link_tries: n, ...(dead ? { link_hash: "", link_until: null } : {}) }, "id=?", w.id); if (dead) { this._log(null, "Link trang riêng bị khóa vì gõ sai nhiều lần", w); throw gone(); } throw new AppError(403, `4 số cuối chưa đúng. Còn ${LINK_TRIES - n} lần thử.`, "BAD_TAIL"); }
    const c = this.settings.all(), t = fileTexts(c);
    if (!w.consent_at) {
      this._mustOn(); if (agree !== true) return { need: "consent", name: this._name(w), consent: t }; if (Number(consent_version) !== FILE_VERSION) throw new AppError(409, "Nội dung đồng ý vừa được cập nhật. Anh/chị tải lại trang và đọc lại giúp.", "CONSENT_CHANGED");
      this._agree(w, { how: "self", when: this.now(), text: `${t.main} ${t.note}` }); this.tell(this._holders(w), "worker_agreed", w.side);
    }
    const token = newToken(), now = this._iso(); this.db.tx(() => { this.db.update("workers", { link_hash: "", link_until: null, link_tries: 0 }, "id=?", w.id); this.db.insert("worker_sessions", { token_hash: hashToken("hs|" + token), worker_id: w.id, created_at: now, last_seen_at: now, expires_at: this._iso(this.now() + SESSION_DAYS * DAY) }); this.db.run("DELETE FROM worker_sessions WHERE worker_id=? AND token_hash NOT IN (SELECT token_hash FROM worker_sessions WHERE worker_id=? ORDER BY last_seen_at DESC, rowid DESC LIMIT ?)", w.id, w.id, MAX_DEVICES); }); return { token };
  }
  /** Hồ sơ của đúng người giữ mã phiên. Không có đường nào nhận số hồ sơ từ ngoài, nên sửa địa chỉ không xem được của người khác. */
  _self(token) {
    const s = token ? this.db.get("SELECT * FROM worker_sessions WHERE token_hash=?", hashToken("hs|" + String(token))) : null, w = s && s.expires_at > this._iso() ? this._row(s.worker_id) : null; if (!w || w.erased_at || !w.consent_at) throw new AppError(401, "Trang này cần mở lại bằng link cán bộ gửi.", "NO_FILE");
    if (Date.parse(s.last_seen_at) < this.now() - HOUR) this.db.update("worker_sessions", { last_seen_at: this._iso(), expires_at: this._iso(this.now() + SESSION_DAYS * DAY) }, "token_hash=?", s.token_hash); return w;
  }
  me(token) {
    const w = this._self(token), u = w.officer_id ? this.users.byId(w.officer_id) : null, past = new Map(); for (const s of this.db.all("SELECT step, at FROM worker_steps WHERE worker_id=? ORDER BY id", w.id)) past.set(s.step, s.at);
    const order = this._orderOf(w), ended = w.step in ENDS, i = ended ? Math.max(-1, ...[...past.keys()].map(at)) : at(w.step), from = this._iso(this.now() - DAY);
    return {
      side: w.side, name: this._open(w.name_enc), phone: `...${w.phone_tail}`, step: w.step, step_name: ALL[w.step], step_at: w.step_at, ended, steps: ORDER.map((k, n) => ({ id: k, name: STEPS[k], state: n < i || (ended && n === i) ? "done" : n === i ? "now" : "next", at: n <= i ? past.get(k) || null : null })), order, officer: this._fits(u, w.side) ? u.name : "", dates: this._dates(w.id).filter(d => !d.done_at && d.at >= from), papers: this._papers(w.id).map(({ name, have, expires_on, state, left }) => ({ name, have, expires_on, state, left })),
      info: Object.entries(INFO).map(([k, [name]]) => ({ name, value: this._info(w)[k] || "" })), tickets: this.tickets.forWorker(w.id), kinds: this.tickets.workerKinds(), consent_text: w.consent_text, consent_at: w.consent_at, delete_at: this._iso(this._deleteAt(w)), ...(this.referOn ? { refer: { on: !!w.refer_on, code: w.refer_on ? this._open(w.refer_enc) : "", consent: referTexts() } } : {})
    };
  }
  out(token) { if (token) this.db.run("DELETE FROM worker_sessions WHERE token_hash=?", hashToken("hs|" + String(token))); return { ok: true }; }
  /** Người lao động tự bật nhắc lịch trên máy đang mở trang riêng. Câu báo không có tên, nơi hẹn hay loại giấy. */
  phoneInfo(token) { return this.push.info({ id: `hs:${this._self(token).id}` }); }
  phoneOn(token, data, origin) { return this.push.add({ id: `hs:${this._self(token).id}` }, data, origin); }
  phoneOff(token, data) { return this.push.remove({ id: `hs:${this._self(token).id}` }, data); }
  phoneTest(token) { this.tell([`hs:${this._self(token).id}`], "my_test"); return { ok: true }; }
  /** Xin sửa, xin xóa, cần giúp: vào thẳng Phiếu hỗ trợ của người phụ trách, có hạn trả lời như mọi phiếu. */
  ask(token, { kind, text } = {}) { const w = this._self(token); const code = this.tickets.fromWorker(w, { kind, text: noPaperNumber(clean(text, 2000)), holders: this._holders(w), officer: this._fits(w.officer_id ? this.users.byId(w.officer_id) : null, w.side) ? w.officer_id : null }); this._put(w, {}); this._event(w.id, null, "ask", `Gửi yêu cầu, phiếu ${code}`); return { code }; }
  contact(token) { const w = this._self(token), u = w.officer_id ? this.users.byId(w.officer_id) : null; if (this._fits(u, w.side)) return { name: u.name, phone: u.phone, zalo_url: `https://zalo.me/${u.phone}` }; const c = this.settings.all(), h = hotlines(c)[0]; if (!h) throw new AppError(503, "Công ty chưa cài số liên hệ trên web.", "NO_CONTACT"); return { name: c.hotline_name || "Hotline công ty", phone: h, zalo_url: `https://zalo.me/${h}` }; }

  // ---------- Người giới thiệu xem đang ở bước nào ----------
  /** Chính người lao động bật, tự gửi đường dẫn cho người giới thiệu, và tắt lúc nào cũng được. */
  refer(token, { on, consent_version } = {}) {
    const w = this._self(token); if (on !== true) { this._put(w, { refer_on: 0, refer_hash: "", refer_enc: "" }); this._event(w.id, null, "refer", "Tắt đường dẫn cho người giới thiệu"); return this.me(token); }
    if (!this.referOn) throw new AppError(503, "Phần này chưa mở.", "REFER_OFF"); if (Number(consent_version) !== REFER_VERSION) throw new AppError(409, "Nội dung đồng ý vừa được cập nhật. Anh/chị tải lại trang và đọc lại giúp.", "CONSENT_CHANGED"); const code = crypto.randomBytes(18).toString("base64url");
    this._put(w, { refer_on: 1, refer_hash: hashToken("gt|" + code), refer_enc: this._seal(code), refer_text: referTexts().main, refer_at: this._iso() }); this._event(w.id, null, "refer", "Cho người giới thiệu xem đang ở bước nào"); return this.me(token);
  }
  referView(code) {
    const w = this.referOn && code ? this.db.get("SELECT * FROM workers WHERE refer_on=1 AND refer_hash=? AND erased_at IS NULL", hashToken("gt|" + String(code))) : null; if (!w) throw new AppError(410, "Đường dẫn này không còn mở. Anh/chị hỏi lại người đã gửi.", "REFER_GONE");
    const ended = w.step in ENDS; return { name: this._open(w.name_enc).split(" ").pop(), step: ended ? "Hồ sơ đang dừng" : STEPS[w.step], step_at: w.step_at, ended, no: ended ? 0 : at(w.step) + 1, of: ORDER.length };
  }

  // ---------- Nhắc lịch, nhắc giấy tờ ----------
  /** Lịch: báo trước 24 giờ và trước 3 giờ. Giấy tờ: một lần khi sắp hết hạn, một lần khi đã hết hạn, báo ban ngày. */
  remind() {
    const t = this.now(); let n = 0; const ring = (w, what, mine) => { if (!w || w.erased_at || w.step in ENDS) return; this.tell(this._holders(w), what, w.side); this.tell([`hs:${w.id}`], mine, w.side); n++; };
    for (const d of this.db.all("SELECT * FROM worker_dates WHERE done_at IS NULL AND at>? AND at<=?", this._iso(t), this._iso(t + DAY))) { const left = Date.parse(d.at) - t, near = left <= 3 * HOUR, mark = `${near ? 3 : 24}:${d.at}`; if (d.told_for === mark) continue; this.db.run("UPDATE worker_dates SET told_for=? WHERE id=?", mark, d.id); if (Date.parse(d.at) - Date.parse(d.updated_at) > (near ? 3 * HOUR : DAY)) ring(this._row(d.worker_id), near ? "worker_date" : "worker_date_soon", near ? "my_date" : "my_date_soon"); }
    const hour = new Date(t + VN).getUTCHours(); if (hour >= DAY_START && hour < DAY_END) for (const p of this.db.all("SELECT * FROM worker_papers WHERE have=1 AND expires_on<>'' AND expires_on<=?", dayVN(t + 180 * DAY))) { const s = this._paper(p).state, mark = `${s}:${p.expires_on}`; if (s === "ok" || p.told_for === mark) continue; this.db.run("UPDATE worker_papers SET told_for=? WHERE id=?", mark, p.id); ring(this._row(p.worker_id), "worker_paper", "my_paper"); } return n;
  }
  /** Phần của hồ sơ trong Việc hôm nay: lịch trong 7 ngày tới và lịch vừa qua chưa ghi kết quả, giấy tờ sắp hoặc đã hết hạn, hồ sơ lâu chưa cập nhật. Chỉ của chính người đang xem. */
  today(actor, sides) {
    const mine = this.db.all("SELECT * FROM workers WHERE officer_id=? AND erased_at IS NULL AND consent_at IS NOT NULL AND side IN (SELECT value FROM json_each(?))", actor.id, JSON.stringify(sides)).filter(w => !(w.step in ENDS)), from = this._iso(this.now() - STALE_DAYS * DAY), to = this._iso(this.now() + 7 * DAY), now = this._iso(), who = w => ({ id: w.id, name: this._open(w.name_enc), step_name: ALL[w.step] });
    return { dates: mine.flatMap(w => this._dates(w.id).filter(d => !d.done_at && d.at >= from && d.at <= to).map(d => ({ ...d, past: d.at < now, worker: who(w) }))).sort((a, b) => a.at.localeCompare(b.at)).slice(0, 50), papers: mine.flatMap(w => this._papers(w.id).filter(p => ["soon", "expired"].includes(p.state)).map(p => ({ ...p, worker: who(w) }))).sort((a, b) => a.left - b.left).slice(0, 50), stale: mine.filter(w => this._stale(w)).slice(0, 20).map(w => ({ ...who(w), touched_at: w.touched_at })) };
  }

  // ---------- Tỷ lệ chốt ----------
  /**
   * Đếm theo hồ sơ lập trong kỳ. Một người được tính là đã qua một bước khi từng tới bước đó hoặc bước sau nó. Tỷ lệ chốt = số đạt phỏng vấn chia số đăng ký.
   * Theo đơn: mỗi cặp người và đơn tính một lần. Theo cán bộ: tính cho người đang phụ trách. Cán bộ không quản lý mọi khách thì chỉ thấy số của mình.
   */
  rates(actor, { days = 90, side = "" } = {}) {
    const sides = reachOf(actor, side), since = days ? this._iso(this.now() - days * DAY) : "", files = this.db.all("SELECT id, side, officer_id, step, created_at FROM workers WHERE consent_version>0 AND created_at>=? AND side IN (SELECT value FROM json_each(?))", since, JSON.stringify(sides)).filter(w => this._boss(actor, w.side) || w.officer_id === actor.id), ids = new Set(files.map(w => w.id)), steps = this.db.all("SELECT * FROM worker_steps ORDER BY id").filter(s => ids.has(s.worker_id)), far = new Map(), pair = new Map(), title = new Map();
    for (const s of steps) { const i = at(s.step); far.set(s.worker_id, Math.max(far.get(s.worker_id) ?? 0, i)); if (!s.order_id || i < at("dang_ky")) continue; const k = `${s.side}:${s.order_id}`; title.set(k, s.order_title || title.get(k)); const m = pair.get(k) || new Map(); m.set(s.worker_id, Math.max(m.get(s.worker_id) ?? 0, i)); pair.set(k, m); }
    const sum = list => { const n = k => list.filter(i => i >= at(k)).length, joined = n("dang_ky"), passed = n("dat"), flown = n("da_bay"); return { joined, met: n("pv"), passed, flown, rate: pct(passed, joined), fly_rate: pct(flown, joined) }; }, reach = list => list.map(w => far.get(w.id) ?? 0), names = new Map(this.db.all("SELECT id, name FROM users").map(u => [u.id, u.name])), by = new Map(); for (const w of files) by.set(w.officer_id || "", [...(by.get(w.officer_id || "") || []), w]);
    return { days, total: files.length, ...sum(reach(files)), steps: ORDER.slice(0, -1).map(k => ({ id: k, name: STEPS[k], n: reach(files).filter(i => i >= at(k)).length })), ends: Object.entries(ENDS).map(([id, name]) => ({ id, name, n: files.filter(w => w.step === id).length })), orders: [...pair].map(([k, m]) => ({ side: k.split(":")[0], id: Number(k.split(":")[1]), title: title.get(k), ...sum([...m.values()]) })).sort((a, b) => b.joined - a.joined || b.passed - a.passed).slice(0, 50), officers: [...by].map(([id, list]) => ({ name: id ? names.get(id) || "Tài khoản đã xóa" : "Chưa giao", files: list.length, ...sum(reach(list)) })).sort((a, b) => b.files - a.files) };
  }

  // ---------- Xóa ----------
  _wipe(id) { wipeWorker((sql, ...p) => this.db.run(sql, ...p), id, this._iso()); if (this.care) this.care.wipeOfWorker(id); this.tickets.wipeOfWorker(id); }
  /** Khách bị xóa thông tin: chỗ đang chờ đồng ý mất theo. Hồ sơ đã có lời đồng ý riêng thì giữ tiếp theo hạn của nó. */
  wipeOfLead(id) { this.db.all("SELECT id FROM workers WHERE lead_id=? AND erased_at IS NULL AND consent_at IS NULL", id).forEach(w => this._wipe(w.id)); }
  /** Người lao động yêu cầu xóa: xóa hồ sơ, phiếu, và cả thông tin bên phần Khách hàng. Không lấy lại được. */
  erase(actor, id) { const w = this._get(actor, id, { draft: true }); this.db.tx(() => { this._wipe(w.id); if (w.consent_at && this._lead(w)) this.leads._wipe(w.lead_id); this._log(actor, "Xóa hồ sơ người lao động theo yêu cầu", w); }); this.forgetCopies(); this.leads.forgetCopies(); this.tickets.forgetCopies(); if (this.care) this.care.forgetCopies(); return { ok: true }; }
  purge() {
    const now = this.now(), old = this.db.all("SELECT * FROM workers WHERE erased_at IS NULL").filter(w => (w.consent_at ? this._deleteAt(w) <= now : !this._lead(w))); if (old.length) this.db.tx(() => { old.forEach(w => this._wipe(w.id)); const n = old.filter(w => w.consent_at).length; if (n) this.audit.write(null, "Tự xóa hồ sơ người lao động hết hạn giữ", `${n} hồ sơ`); });
    this.db.run("DELETE FROM worker_sessions WHERE expires_at<=?", this._iso()); return old.length;
  }
  forgetCopies() { return this.backup ? this.backup.forget(this.db.all("SELECT id, created_at, 'worker' AS kind FROM workers WHERE erased_at IS NOT NULL")) : 0; }
}

module.exports = { WorkerService, staffText, STEPS, ENDS, PAPERS, DATES, INFO, KEEP_MONTHS, FILE_VERSION, REFER_VERSION, STALE_DAYS, fileTexts, referTexts, paperKind, noPaperNumber, MARKETS };
