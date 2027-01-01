/**
 * Đơn hàng châu Âu. Bảng riêng (eu_orders), quyền theo bên kiểm tra ở route() trong server/app.js, nên cán bộ Đài Loan không có đường nào đọc tới.
 * Hai phần ghi chú khác hẳn nhau: ctv_note là nội dung gửi cộng tác viên, trợ lý được đọc để trả lời khách; internal_note chỉ cán bộ bên Châu Âu thấy.
 */
const { AppError } = require("../errors");
const { isUniqueError } = require("../db");
const { can } = require("../permissions");
const { GENDERS, SUPPLIERS } = require("../constants");
const { normalizeVi, stripContacts } = require("../parser");
const { SourceService, searchText } = require("../sources");
const { listPage, isFilled, GAPS } = require("../order-list");
const { SAME, levelOf, isApart, apartKey, keepApart, assertCompared } = require("../duplicates");
const { NO_LOCK } = require("../source-lock");
const { kindOf, exactly } = require("../twin-kinds");
const { healthOf } = require("../health");
const { isHome, homeBlocked } = require("../abroad");
const { INFO_GAPS, standardOf, infoOf, infoKeys, infoStats } = require("../order-standard");
const { INDUSTRIES, CURRENCIES, inEurope, countryName, moneyName } = require("./constants");

const SIDE = "chau_au";
/** Tên việc ghi trong nhật ký khi cán bộ gỡ đơn đã đủ người khỏi web. */
const FILLED = "Đánh dấu đã tuyển xong";
/** Ô khách đọc được: số điện thoại và link lạ bị gỡ. */
const TEXT = {
  title: 140, city: 120, employer: 160, salary_note: 400, hours_text: 200, overtime_text: 200, housing_text: 300, meal_text: 200, flight_text: 200, contract_text: 160, language_text: 160,
  interview_type: 160, depart_text: 160, docs_text: 1500, fee_text: 300, approval_no: 80, requirements: 1500, summary: 2000, jobs_text: 3000, welfare_text: 1200, ctv_note: 6000, health_text: 400
};
const INTS = {
  total_slots: [1, 1000, "Số lượng"], age_min: [16, 65, "Tuổi từ"], age_max: [16, 65, "Tuổi đến"], height_male: [135, 200, "Chiều cao nam"], height_female: [135, 200, "Chiều cao nữ"], weight_male: [35, 120, "Cân nặng nam"], weight_female: [35, 120, "Cân nặng nữ"],
  salary_min: [100, 9999999, "Lương từ"], salary_max: [100, 9999999, "Lương đến"]
};
const TRI = ["experience_required", "couple_friendly"];
/** Chỉ cán bộ bên Châu Âu thấy, giữ nguyên số điện thoại. Không thêm vào publicView, tin gửi cộng tác viên hay phần trợ lý đọc. */
const INTERNAL = { source_name: 160, source_officer: 120, fee_internal: 300 };
/** Đổi một trong các ô này thì phải so trùng lại. */
const TWIN_FIELDS = ["title", "jobs_text", "summary", "employer", "country", "city", "industry", "gender", "salary_min", "currency", "total_slots", "approval_no"];
const FIELDS = [...Object.keys(TEXT), ...Object.keys(INTERNAL), ...Object.keys(INTS), ...TRI, "internal_note", "code", "country", "industry", "gender", "currency", "supplier", "deadline", "interview_date", "officer_id", "fee_plan_id", "urgent"];
/** Thiếu các ô này thì chưa đăng được. */
const REQUIRED = { country: "Nước làm việc", industry: "Ngành nghề", total_slots: "Số lượng", salary_min: "Lương" };
/** Nên có trước khi gửi cộng tác viên: chỉ nhắc, không chặn. */
const ADVISED = { ctv_note: "Ghi chú gửi cộng tác viên", contract_text: "Hợp đồng", housing_text: "Chỗ ở", docs_text: "Giấy tờ hồ sơ yêu cầu", approval_no: "Số phiếu của Cục", fee_plan_id: "Quy trình đóng phí", officer_id: "Cán bộ phụ trách" };

const vnToday = (now = Date.now()) => new Date(now + 7 * 3600e3).toISOString().slice(0, 10);
const nf = n => Number(n).toLocaleString("vi-VN");
const dmy = d => (d ? d.split("-").reverse().join("/") : "");
const tri = v => (v === null || v === undefined ? null : !!v);
/** Lương ghi theo giờ ("6 euro/giờ") nằm ở ô nói thêm về lương, tin không có mức một tháng. */
const hourPay = o => (!o.salary_min && /\d[^;,]{0,24}\/\s*giờ/iu.test(o.salary_note || "") ? (/^[^;]+/.exec(o.salary_note) || [""])[0].trim() : "");
const payText = o => (o.salary_min ? `${o.salary_max && o.salary_max !== o.salary_min ? `${nf(o.salary_min)} – ${nf(o.salary_max)}` : nf(o.salary_min)} ${moneyName(o.currency)}/tháng` : hourPay(o));
/** Phần nói thêm về lương, bỏ mức theo giờ đã nói ở payText. */
const payNote = o => (hourPay(o) ? String(o.salary_note).slice(hourPay(o).length).replace(/^[\s;,]+/, "") : o.salary_note || "");
/** Ô nhiều dòng: mỗi dòng một ý. */
const lines = v => String(v || "").split(/\r?\n/).map(x => x.replace(/^\s*[-–•+*]\s*/, "").trim()).filter(Boolean);
const ageText = o => (o.age_min && o.age_max ? `${o.age_min} đến ${o.age_max} tuổi` : o.age_max ? `đến ${o.age_max} tuổi` : o.age_min ? `từ ${o.age_min} tuổi` : "");
const bodyText = o => [["cao", "height", "m"], ["nặng", "weight", "kg"]].map(([w, k, u]) => { const f = v => (u === "m" ? `1m${String(v - 100).padStart(2, "0")}` : `${v} kg`), m = o[`${k}_male`], n = o[`${k}_female`]; return m && n ? (m === n ? `${w} từ ${f(m)}` : `${w} nam từ ${f(m)}, nữ từ ${f(n)}`) : m ? `nam ${w} từ ${f(m)}` : n ? `nữ ${w} từ ${f(n)}` : ""; }).filter(Boolean).join("; ");
const placeText = o => [o.city, o.country].filter(Boolean).join(", ");

/** Ghi chú viết mỗi dòng một ý, dạng "Nhãn: nội dung". Dòng không có nhãn thì nối vào ý trước nếu bắt đầu bằng gạch đầu dòng, còn lại là một ý riêng. */
function noteEntries(note) {
  const out = [];
  for (const raw of String(note || "").split(/\r?\n/)) {
    const l = raw.trim(); if (!l) continue;
    const m = /^([^:：\d][^:：]{1,38})[:：]\s*(.*)$/u.exec(l), item = /^[-–•+*]\s*/.test(l);
    if (item && out.length) { const e = out[out.length - 1]; e.text = [e.text, l.replace(/^[-–•+*]\s*/, "")].filter(Boolean).join(e.text ? "; " : ""); }
    else if (m && !item) out.push({ label: m[1].trim(), text: m[2].trim() }); else out.push({ label: "", text: l.replace(/^[-–•+*]\s*/, "") });
  }
  return out.filter(e => e.text);
}

/** Hoa hồng, chiết khấu là chuyện giữa công ty và cộng tác viên. Cán bộ vẫn gửi được trong tin, nhưng ai cũng chọn được vai "Cộng tác viên" trên web nên trợ lý không nói ra các dòng này. */
const PRIVATE_NOTE = /(hoa hong|chiet khau|(?:tien|phi|thuong) (?:gioi thieu|ctv|cong tac vien|moi gioi)|noi bo|ky quy cua ctv)/;
const openEntries = note => noteEntries(note).filter(e => !PRIVATE_NOTE.test(normalizeVi(`${e.label} ${e.text}`)));

function cleanInput(data, { partial = false } = {}) {
  const out = {}, has = k => data[k] !== undefined;
  for (const [k, max] of Object.entries(TEXT)) if (has(k)) out[k] = stripContacts(String(data[k] ?? "")).slice(0, max);
  for (const [k, max] of Object.entries(INTERNAL)) if (has(k)) out[k] = String(data[k] ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  if (has("internal_note")) out.internal_note = String(data.internal_note ?? "").trim().slice(0, 4000);
  for (const [k, [min, max, label]] of Object.entries(INTS)) if (has(k)) {
    if (data[k] === null || data[k] === "") { out[k] = null; continue; }
    const n = Number(data[k]); if (!Number.isInteger(n) || n < min || n > max) throw new AppError(400, `${label} phải là số từ ${nf(min)} đến ${nf(max)}.`); out[k] = n;
  }
  for (const k of TRI) if (has(k)) out[k] = data[k] === true || data[k] === 1 ? 1 : data[k] === false || data[k] === 0 ? 0 : null;
  if (has("urgent")) out.urgent = data.urgent === true || data.urgent === 1 ? 1 : 0;
  for (const [k, list, label] of [["industry", INDUSTRIES, "Ngành nghề"], ["gender", GENDERS, "Giới tính"]]) if (has(k)) { if (data[k] && !list.includes(data[k])) throw new AppError(400, `${label} không hợp lệ.`); out[k] = data[k] || null; }
  if (has("country")) { const c = countryName(data.country); if (data.country && !c) throw new AppError(400, /^\s*(?:đài loan|taiwan)\s*$/iu.test(data.country) ? "Đơn Đài Loan đăng ở bên Đài Loan, không đăng ở bên này." : "Tên nước làm việc không hợp lệ."); out.country = c || null; }
  if (has("currency")) out.currency = CURRENCIES.includes(data.currency) ? data.currency : "EUR";
  if (has("supplier")) out.supplier = SUPPLIERS.includes(data.supplier) ? data.supplier : "";
  for (const [k, label] of [["deadline", "Hạn nộp hồ sơ"], ["interview_date", "Ngày phỏng vấn"]]) if (has(k)) { const v = data[k] || null; if (v && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)))) throw new AppError(400, `${label} không hợp lệ.`); out[k] = v; }
  if (has("code")) out.code = String(data.code || "").trim().toUpperCase().slice(0, 30);
  if (has("officer_id")) out.officer_id = data.officer_id || null;
  if (has("fee_plan_id")) out.fee_plan_id = Number(data.fee_plan_id) || null;
  if (!partial && !out.title) throw new AppError(400, "Vui lòng nhập tên đơn hàng.");
  if (partial && has("title") && !out.title) throw new AppError(400, "Tên đơn hàng không được để trống.");
  return out;
}

/** Giấy tờ hồ sơ yêu cầu: lưu thành một ô chữ, mỗi thứ cách nhau bằng dấu chấm phẩy hoặc xuống dòng. */
const docItems = o => String(o.docs_text || "").split(/\s*[;\n]\s*/).map(x => x.replace(/^\s*(?:[-–•+*]|\d{1,2}\s*[.)])\s*/, "").trim()).filter(Boolean);
const json = v => { try { return JSON.parse(v) || {}; } catch { return {}; } };
const flatKey = s => normalizeVi(String(s || "")).replace(/[^a-z0-9]+/g, " ").trim();
/** "Ierapetra, Crete" và "lerapetra, đảo Crete" là một nơi: người viết dài ngắn khác nhau, ảnh hay đọc lẫn chữ I, l và số 1. Bên nào không ghi thì coi như khớp. */
const samePlace = (a, b) => { const [x, y] = [a, b].map(s => flatKey(String(s || "").split(",")[0]).replace(/[l1]/g, "i")); return !x || !y || x === y; };
const AUTO_POST = "Tự động đăng";
const SOURCES = { manual: "Nhập tay", paste: "Dán tin", file: "Tệp tải lên", zalo: "Nhóm Zalo" };

/** Hai đơn trùng khi cùng việc, cùng chủ, cùng nơi và cùng số phiếu. Các chủ trang trại khác nhau là các đơn khác nhau. */
const contentKey = o => ["title", "employer", "country", "city", "approval_no", "salary_min", "total_slots"].map(k => normalizeVi(String(o[k] ?? "")).replace(/\s+/g, " ").trim()).join("|");

/**
 * Hai đơn giống nhau bao nhiêu phần trăm. Ô mà một bên không ghi thì bỏ qua, không tính là giống. Ít thông tin quá thì trả 0.
 * Nghề, việc được so theo từng chữ, vì cùng một thông báo mà nhóm này chụp ảnh, nhóm kia gõ lại thì chữ lệch nhau chút ít.
 */
const COMMON = new Set("cong viec lam tai va cac cua cho theo khac nguoi lao dong tuyen don hang nam nu co khong duoc trong ngay gio thang".split(" "));
const bag = t => new Set(flatKey(t).split(" ").filter(w => w.length > 1 && !COMMON.has(w)));
function euSimilarity(a, b) {
  const parts = [], put = (w, x, y, same = (p, q) => Number(flatKey(p) === flatKey(q))) => { if (x && y) parts.push([w, same(x, y)]); }, near = (p, q) => { const [x, y] = [flatKey(p), flatKey(q)]; return x === y ? 1 : Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)) ? 0.9 : 0; };
  put(30, a.employer, b.employer, near); put(12, a.country, b.country); put(8, a.city, b.city, (p, q) => Number(samePlace(p, q))); put(8, a.industry, b.industry); put(4, a.gender, b.gender);
  put(14, a.salary_min && `${a.salary_min}${a.currency}`, b.salary_min && `${b.salary_min}${b.currency}`); put(4, a.total_slots, b.total_slots); put(12, a.approval_no, b.approval_no);
  const x = bag(`${a.title} ${a.jobs_text} ${a.summary}`), y = bag(`${b.title} ${b.jobs_text} ${b.summary}`); if (x.size && y.size) { let n = 0; for (const w of x) if (y.has(w)) n++; parts.push([24, n / (x.size + y.size - n)]); }
  const total = parts.reduce((t, [w]) => t + w, 0); return total < 55 ? 0 : Math.round(parts.reduce((t, [w, v]) => t + w * v, 0) / total * 100);
}

class EuOrderService {
  constructor({ db, audit, settings, users, lock = NO_LOCK, now = Date.now }) { Object.assign(this, { db, audit, settings, users, lock, now }); this.sources = new SourceService({ db, side: SIDE, lock }); }

  byId(id) { return this.db.get("SELECT * FROM eu_orders WHERE id=?", Number(id) || 0); }
  _need(id) { const o = this.byId(id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); return o; }
  _iso() { return new Date(this.now()).toISOString(); }
  _log(actor, action, o, before = null, after = null) { this.audit.write(actor, action, `${o.code} (Châu Âu #${o.id})`, before, after, SIDE); }
  missing(o) { return Object.keys(REQUIRED).filter(k => !(k === "salary_min" && hourPay(o))).filter(k => o[k] === null || o[k] === "" || o[k] === undefined).map(k => REQUIRED[k]); }
  advised(o) { return Object.keys(ADVISED).filter(k => o[k] === null || o[k] === "" || o[k] === undefined).map(k => ADVISED[k]); }

  _check(o, ...visit) {
    this.users.assertOfficer(o.officer_id, SIDE, { visit });
    if (o.fee_plan_id && !this.db.get("SELECT 1 AS x FROM eu_fee_plans WHERE id=? AND archived=0", o.fee_plan_id)) throw new AppError(400, "Quy trình đóng phí này không còn.");
  }
  /** was: đơn lúc chưa sửa. Đơn Đài Loan lỡ đăng ở đây từ trước thì vẫn sửa được phí, người phụ trách. */
  _ready(o, was = null) {
    if (isHome(o) && !(was && isHome(was))) throw homeBlocked();
    const miss = this.missing(o); if (miss.length) throw new AppError(422, `Chưa đăng được vì thiếu: ${miss.join(", ")}.`, "MISSING_FIELDS");
    if (o.age_min && o.age_max && o.age_min > o.age_max) throw new AppError(400, "Tuổi từ đang lớn hơn tuổi đến.");
    if (o.salary_max && o.salary_max < o.salary_min) throw new AppError(400, "Lương từ đang lớn hơn lương đến.");
    if (o.deadline && o.deadline < vnToday(this.now())) throw new AppError(422, "Đơn đã quá hạn nộp hồ sơ nên không đăng được.", "EXPIRED");
  }
  _dup(err, o) {
    if (!isUniqueError(err)) return err;
    if (/\.code/.test(err.message)) return new AppError(409, `Mã đơn ${o.code} đã có. Hãy để trống để web tự đánh số.`, "DUPLICATE");
    const same = this.db.get("SELECT id, code FROM eu_orders WHERE content_key=? AND status<>'archived'", contentKey(o));
    return new AppError(409, `Trùng nội dung với đơn ${same ? same.code : "đã có"}. Đơn của chủ khác thì ghi rõ tên chủ sử dụng.`, "DUPLICATE", same ? { order_id: same.id } : null);
  }

  create(actor, data) {
    const o = cleanInput(data), publish = data.publish === true; this._check(o, actor.id); if (o.health_text === undefined) o.health_text = healthOf(o.requirements);
    if (publish && !can(actor, "orders.publish")) { if (o.officer_id && o.officer_id !== actor.id) this.assertMayPost(actor, o); o.officer_id = actor.id; this.assertMayPost(actor, { ...o, status: "pending" }); }
    if (publish) { this._ready(o); this._compared({ ...o, source: "manual", created_id: actor.id }, data.compared === true, actor); }
    try {
      return this.db.tx(() => {
        const key = data.compared === true && this._taken(contentKey(o)) ? apartKey(contentKey(o)) : contentKey(o), now = this._iso(), n = this.db.get("SELECT COALESCE(MAX(id),0)+1 AS n FROM eu_orders").n, found = publish ? null : this._near(o);
        const id = this.db.insert("eu_orders", { ...o, code: o.code || `CA-${String(n).padStart(5, "0")}`, content_key: key, ...(found ? { read_json: JSON.stringify({ warnings: [this._twinSay(found)], near: found.order.id, score: found.score }) } : {}), status: publish ? "published" : "pending", created_by: actor.name, created_id: actor.id, published_by: publish ? actor.name : "", published_at: publish ? now : null, created_at: now, updated_at: now }), row = this.byId(id); if (this.history) this.history.first(row);
        this._log(actor, publish ? "Tạo và đăng đơn" : "Tạo đơn chờ duyệt", row, null, o); return this.staffView(row);
      });
    } catch (err) { throw this._dup(err, o); }
  }

  /**
   * Đơn do trợ lý đọc từ tin hay tệp. Luôn nằm ở Chờ duyệt, không bao giờ tự đăng: chữ trong ảnh có thể đọc sai số.
   * from: { source, source_name, source_officer, group_id, sender_name, posted_at, raw_text, officer_id, supplier, by, moved }. moved: đơn chuyển từ bên Đài Loan, xem side-move.js. Trả về { result: "pending" | "duplicate", order, reason }.
   */
  createRead(actor, parsed, from) {
    const p = parsed.order, warnings = [...(parsed.warnings || [])];
    if (!p.title) { p.title = `Đơn hàng ${p.country || "châu Âu"}`; warnings.unshift("Tin không ghi công việc, tên đơn đang để tạm."); }
    // Số đọc ra nằm ngoài khoảng hợp lý thì bỏ trống và báo, không để cả đơn bị từ chối.
    for (const [k, [min, max, label]] of Object.entries(INTS)) if (p[k] !== null && p[k] !== undefined && (!Number.isInteger(p[k]) || p[k] < min || p[k] > max)) { warnings.push(`${label} đọc ra "${p[k]}" không hợp lý nên để trống.`); p[k] = null; }
    const o = cleanInput({ ...p, officer_id: from.officer_id || null, supplier: from.supplier || "", source_name: from.source_name || "", source_officer: from.source_officer || "" }), raw = String(from.raw_text || "").slice(0, 20000); if (!o.health_text) o.health_text = healthOf(raw);
    // Trùng hẳn một đơn đang đăng mà đến từ nơi khác: vẫn để ở Chờ duyệt cho cán bộ so hai đơn rồi tự quyết định. Nhắc lại trong cùng nhóm thì thôi.
    const me = from.officer_id || (from.source !== "zalo" && actor ? actor.id : ""), hit = this._same(o, raw, from.together), who = hit && this.lock.owner(SIDE, hit);
    // Đơn cùng nội dung của người khác đã tự hết hạn thì để yên, tin này thành đơn mới của người đang có tin.
    const far = this.lock.far(SIDE, me, hit), gone = far === "apart" || (!!me && !!who && who !== me && hit.status === "closed" && !!hit.closed_reason), same = gone ? null : hit, mine = far === "twin" && this._waitingOf(me, hit.id); if (mine) return { result: "duplicate", order: mine, reason: `Đã có đơn ${mine.code}, đang chờ anh/chị so với đơn giống` };
    const twin = same && (far || (from.moved && !!who && who !== me)) ? true : same && same.status === "published" && !(from.source === "zalo" && from.group_id && String(from.group_id) === same.group_id) && !this.db.all("SELECT * FROM eu_orders WHERE status='pending'").some(x => { const n = json(x.read_json).near, s = json(x.read_json).score; return n === same.id && s === 100 && (!this.lock.on || this.lock.owner(SIDE, x) === me); });
    if (same && !twin) return { result: "duplicate", order: same, reason: `Đã có đơn ${same.code}${same.status === "archived" ? ", đang lưu trữ" : isFilled(same) ? ", đã tuyển xong" : ""}` };
    const found = twin ? { order: same, score: 100 } : this._near(o, gone ? [...(from.together || []), hit.id] : from.together), near = found && found.order; if (near) warnings.push(this._twinSay(found));
    return this.db.tx(() => {
      const now = this._iso(), n = this.db.get("SELECT COALESCE(MAX(id),0)+1 AS n FROM eu_orders").n;
      const id = this.db.insert("eu_orders", { ...o, code: `CA-${String(n).padStart(5, "0")}`, content_key: twin || gone ? apartKey(contentKey(o)) : contentKey(o), status: "pending", source: from.source, group_id: from.group_id || "", sender_name: from.sender_name || "", posted_at: from.posted_at || null, raw_text: raw, read_json: JSON.stringify({ warnings, leftover: (parsed.leftover || []).slice(0, 40), near: near ? near.id : null, score: found ? found.score : null }), created_by: actor ? actor.name : from.by || "Quét Zalo", created_id: actor && from.source !== "zalo" ? actor.id : "", created_at: now, updated_at: now }), row = this.byId(id); if (this.history) this.history.first(row);
      this._log(actor, "Đọc đơn từ " + { file: "tệp", paste: "tin dán", zalo: "nhóm Zalo" }[from.source], row, null, o); return { result: "pending", order: row, reason: "" };
    });
  }
  /** Đơn chờ duyệt của người này đang chờ so với đúng đơn đó. */
  _waitingOf(me, id) { return this.db.all("SELECT * FROM eu_orders WHERE status='pending' ORDER BY id DESC").find(x => { const r = json(x.read_json); return r.near === id && r.score === 100 && this.lock.owner(SIDE, x) === me; }) || null; }
  /**
   * Trùng khi: trùng nguyên văn tin (kể cả tin của đơn đã lưu trữ, để tin đăng lại không hiện ra mãi), trùng nội dung, hoặc cùng số phiếu mà chủ, việc, lương, số lượng không chọi nhau.
   * Một số phiếu có thể gồm nhiều việc, nên chỉ trùng số phiếu thì chưa đủ. together: các đơn vừa tách ra từ cùng một tin.
   */
  _same(o, raw, together = []) {
    const key = contentKey(o), text = flatKey(raw), no = flatKey(o.approval_no), fit = (a, b) => !a || !b || flatKey(a) === flatKey(b); let old = null;
    const twin = x => no && no === flatKey(x.approval_no) && !together.includes(x.id) && ["employer", "industry", "salary_min", "total_slots"].every(k => fit(o[k], x[k])) && samePlace(o.city, x.city);
    for (const x of this.db.all("SELECT * FROM eu_orders ORDER BY id DESC")) {
      const hit = (text.length > 40 && flatKey(x.raw_text) === text) || (x.status !== "archived" && (x.content_key === key || x.content_key.startsWith(`${key}§`) || twin(x)));
      // Đơn đang đăng đứng trước, để cán bộ so với đúng đơn khách đang thấy.
      if (hit && x.status === "published") return x; if (hit && (!old || (old.status === "archived" && x.status !== "archived"))) old = x;
    }
    return old;
  }
  /** Đơn giống nhất: { order, score, boss }. boss: cùng chủ, cùng nơi thì luôn nhắc, dù việc khác nhau. */
  _near(o, together = [], { least = Math.min(this.settings.get("near_duplicate_percent"), SAME), live = false } = {}) {
    const boss = flatKey(o.employer), out = [];
    for (const x of this.db.all(`SELECT * FROM eu_orders WHERE status IN ('published'${live ? "" : ",'pending','closed'"}) AND country IS ? ORDER BY id DESC`, o.country || null)) {
      if (together.includes(x.id)) continue; const same = !live && boss.length >= 3 && flatKey(x.employer) === boss && samePlace(o.city, x.city), score = euSimilarity(o, x); if (same || score >= least) out.push({ order: x, score, boss: same });
    }
    return out.sort((a, b) => b.score - a.score || (b.order.status === "published") - (a.order.status === "published"))[0] || null; // giống ngang nhau thì so với đơn khách đang thấy
  }
  /** Hai đơn giống nhau bao nhiêu. apart: cả hai đều ghi chủ sử dụng mà khác nhau. */
  likeness(a, b) { const x = flatKey(a.employer), y = flatKey(b.employer); return { score: euSimilarity(a, b), apart: !!x && !!y && x !== y && !x.includes(y) && !y.includes(x) }; }
  _taken(key, except = 0) { return this.db.get("SELECT id FROM eu_orders WHERE (content_key=? OR content_key LIKE ?) AND status<>'archived' AND id<>?", key, `${key.replace(/[%_]/g, "_")}§%`, except); }
  /** Giống đơn đang đăng từ mức này thì phải so hai đơn rồi mới đăng được. Bên Châu Âu chỉ có ở web hai tab. */
  get level() { return levelOf(this.settings, true); }
  twinOf(o) { const r = json(o.read_json); return r.near ? { id: r.near, score: r.score || 0 } : null; }
  /** least: 0 là kể cả đơn mới chỉ gần giống, hay cùng chủ cùng nơi. */
  waitingTwins(least = this.level) { return this.db.all("SELECT * FROM eu_orders WHERE status='pending' AND read_json LIKE '%\"near\":%' ORDER BY id DESC").filter(o => { const t = this.twinOf(o); return t && t.score >= least; }); }
  dropTwin(actor, o, reason) { return this.db.tx(() => { this.db.update("eu_orders", { status: "archived", version: o.version + 1, updated_at: this._iso() }, "id=?", o.id); this._log(actor, "Bỏ đơn trùng", o, { status: o.status }, { status: "archived", reason }); return this.staffView(this.byId(o.id)); }); }
  /** Đăng một đơn giống đơn đang đăng: phải so hai đơn rồi, và người so phải là người phụ trách đơn mới hay thấy được nguồn của cả hai. */
  _compared(o, compared, actor) { const twin = this._liveTwin(o); assertCompared(twin, compared, this.level); if (twin && twin.score >= SAME) this.lock.needBoth(SIDE, o, twin.order, actor); }
  _liveTwin(o) { return isApart(o) && !json(o.read_json).near ? null : this._near(o, [o.id || 0], { least: this.level, live: true }); }
  // ---------- Kiểm tra trùng khi sửa đơn, tạo tay: cùng cách với bên Đài Loan ở server/orders.js ----------
  _kin(o) { return [o.id, ...this.db.all("SELECT DISTINCT b.order_id AS id FROM eu_order_files a JOIN eu_order_files b ON b.file_id=a.file_id WHERE a.order_id=?", o.id).map(r => r.id), ...(o.source === "zalo" && o.posted_at ? this.db.all("SELECT id FROM eu_orders WHERE source='zalo' AND group_id=? AND sender_name=? AND posted_at=?", o.group_id, o.sender_name, o.posted_at).map(r => r.id) : [])]; }
  _twinSay(found) { const near = found.order; return found.score >= this.level ? `Giống ${found.score}% đơn ${near.code}. So hai đơn trước khi đăng.` : `Gần giống đơn ${near.code}${found.boss ? ": cùng chủ, cùng nơi" : ` (${found.score}%)`}. Kiểm tra xem có phải một đơn không.`; }
  _twinPatch(cur, now) {
    const read = json(cur.read_json); if (isApart(cur) && !read.near) return {}; const found = this._near(now, this._kin(cur)), rest = (read.warnings || []).filter(w => !/^(?:Giống \d|Gần giống đơn)/.test(w));
    if (!found && !read.near) return {}; return { read_json: JSON.stringify({ ...read, warnings: found ? [...rest, this._twinSay(found)] : rest, near: found ? found.order.id : null, score: found ? found.score : null }) };
  }
  retwin() {
    for (const o of this.db.all("SELECT * FROM eu_orders WHERE status='pending'")) { const p = this._twinPatch(o, o); if (p.read_json && p.read_json !== o.read_json) this.db.update("eu_orders", p, "id=?", o.id); }
    return this.waitingTwins().length;
  }
  _newTwin(actor, cur, now, compared) {
    const t = this._liveTwin(now); if (!t || t.score < this.level) return; const was = this._liveTwin(cur); if (was && was.score >= this.level && was.order.id === t.order.id) return;
    this._compared(now, compared, actor); if (this.twinLog) this.twinLog.note(actor, SIDE, cur, t.order, { score: t.score, kind: (kindOf(SIDE, now, t.order, t.score, { exact: exactly({ content_key: contentKey(now) }, t.order) }) || {}).kind, action: "save" });
  }
  /** Gỡ nhóm Zalo thì đơn lấy từ nhóm vào Lưu trữ. */
  archiveGroup(groupId) { if (this.history) for (const o of this.db.all("SELECT id, status FROM eu_orders WHERE group_id=? AND source='zalo' AND status<>'archived'", String(groupId))) this.history.many([o.id], "Lưu trữ vì gỡ nhóm Zalo", { status: o.status }, { status: "archived" }); return this.db.run("UPDATE eu_orders SET status='archived', closed_reason='', version=version+1, updated_at=? WHERE group_id=? AND source='zalo' AND status<>'archived'", this._iso(), String(groupId)).changes; }

  /** Trả về true khi người này chỉ được sửa vì đơn do chính mình phụ trách. */
  assertCanEdit(actor, o) {
    if (o.status === "archived") throw new AppError(409, "Đơn đang lưu trữ. Hãy khôi phục trước khi sửa.");
    const perm = o.status === "pending" ? "orders.edit_unpublished" : "orders.edit_published", own = !can(actor, perm) && o.officer_id === actor.id && can(actor, "orders.edit_own");
    if (!own && !can(actor, perm)) throw new AppError(403, "Vai trò của bạn không được sửa đơn đã đăng."); return own;
  }
  /** Ghi nhật ký một việc làm với đơn mà không đổi ô nào. */
  note(actor, action, o, detail) { this._log(actor, action, o, null, detail ? { tep: detail } : null); }

  update(actor, id, patch) {
    const cur = this._need(id), own = this.assertCanEdit(actor, cur); this.lock.guardEdit(actor, SIDE, cur, patch);
    if (own && patch.officer_id !== undefined && patch.officer_id !== actor.id) throw new AppError(403, "Đổi người phụ trách là việc của quản lý.", "FORBIDDEN");
    if (own && (patch.supplier || "") === (cur.supplier || "")) delete patch.supplier;
    if (own && patch.supplier !== undefined) throw new AppError(403, "Chọn đơn vị tuyển là việc của quản lý.", "FORBIDDEN");
    if (patch.version !== undefined && Number(patch.version) !== cur.version) throw new AppError(409, "Đơn này vừa được người khác sửa. Hãy mở lại để xem bản mới nhất.", "STALE");
    const next = cleanInput(Object.fromEntries(FIELDS.filter(k => patch[k] !== undefined).map(k => [k, patch[k]])), { partial: true });
    if (next.code !== undefined && (!next.code || next.code === cur.code)) delete next.code;
    this._check(next, actor.id, cur.officer_id); const merged = { ...cur, ...next }; if (cur.status === "published") this._ready(merged, cur);
    const twin = TWIN_FIELDS.some(k => next[k] !== undefined && next[k] !== cur[k]); if (twin && cur.status === "published") this._newTwin(actor, cur, merged, patch.compared === true);
    try {
      return this.db.tx(() => {
        const was = keepApart(cur.content_key, contentKey(merged)), key = patch.compared === true && !isApart({ content_key: was }) && this._taken(was, cur.id) ? apartKey(was) : was;
        this.db.update("eu_orders", { ...next, ...(twin && cur.status === "pending" ? this._twinPatch(cur, merged) : {}), content_key: key, version: cur.version + 1, updated_at: this._iso() }, "id=?", cur.id);
        const before = {}, after = {}; for (const k of FIELDS) if (next[k] !== undefined && next[k] !== cur[k]) { before[k] = cur[k]; after[k] = next[k]; }
        if (Object.keys(after).length) this._log(actor, "Sửa đơn", cur, before, after); return this.staffView(this.byId(cur.id));
      });
    } catch (err) { throw this._dup(err, merged); }
  }

  /** Giao người phụ trách, không đụng tới ô nào khác: đơn đang đăng mà còn thiếu thông tin vẫn giao được. */
  assign(actor, id, officerId) {
    const o = this.byId(id); if (!o || o.status === "archived") throw new AppError(404, "Có đơn không còn trong danh sách. Hãy tải lại trang."); this.users.assertOfficer(officerId, SIDE, { visit: [actor.id, o.officer_id] }); this.lock.guardEdit(actor, SIDE, o, { officer_id: officerId }); if (o.officer_id === officerId) return;
    this.db.tx(() => { this.db.update("eu_orders", { officer_id: officerId, version: o.version + 1, updated_at: new Date(this.now()).toISOString() }, "id=?", o.id); this._log(actor, "Sửa đơn", o, { officer_id: o.officer_id }, { officer_id: officerId }); });
  }

  /** close: "Đã tuyển xong", đơn rời khỏi web khách ngay. Quản lý, biên tập làm với mọi đơn; nhân viên tuyển dụng chỉ làm với đơn mình phụ trách (chủ dự án chọn ngày 27/12/2026). */
  setStatus(actor, id, action, { compared = false } = {}) {
    return this.db.tx(() => {
      const o = this._need(id), step = { publish: [["pending", "closed"], "published", "Đăng đơn"], close: [isFilled(o) ? [] : ["published", "closed"], "closed", FILLED], archive: [["published", "pending", "closed"], "archived", "Lưu trữ đơn"], restore: [["archived"], "pending", "Khôi phục đơn"] }[action];
      if (!step) throw new AppError(400, "Thao tác không hợp lệ."); if (!step[0].includes(o.status)) throw new AppError(409, "Trạng thái đơn đã thay đổi, hãy tải lại trang.");
      if (action === "close" && !this.canFill(actor, o)) throw new AppError(403, "Anh/chị chỉ đánh dấu tuyển xong được đơn mình phụ trách.", "FORBIDDEN");
      this.lock.guardEdit(actor, SIDE, o); if (action === "publish") { this.assertMayPost(actor, o); this._ready(o); if (o.status === "pending" || this.lock.on) this._compared(o, compared, actor); } const now = this._iso(), take = action === "publish" && !o.officer_id && !can(actor, "orders.publish") ? { officer_id: actor.id } : {};
      try { this.db.update("eu_orders", { status: step[1], closed_reason: "", ...(action === "publish" ? { published_by: actor.name, published_at: now, ...take } : {}), version: o.version + 1, updated_at: now }, "id=?", o.id); } catch (err) { throw this._dup(err, o); }
      this._log(actor, step[2], o, { status: o.status, ...(take.officer_id ? { officer_id: null } : {}) }, { status: step[1], ...take }); if (action === "publish" && this.guest) this.guest.ensure(o.id); return this.staffView(this.byId(o.id));
    });
  }

  /** Cùng cách với bên Đài Loan, xem assertMayPost ở server/orders.js. */
  assertMayPost(actor, o) {
    if (can(actor, "orders.publish") || this.lock.postsOwn(actor, SIDE, o)) return;
    throw new AppError(403, !this.lock.on || !can(actor, "orders.publish_own") ? "Vai trò của bạn không được đăng đơn. Hãy lưu ở mục Chờ duyệt." : this.lock.owns(actor, SIDE, o) ? "Đơn này đã đánh dấu tuyển xong. Muốn đăng lại thì nhờ quản lý." : "Anh/chị chỉ đăng được đơn mình phụ trách.", "FORBIDDEN");
  }
  /**
   * Đơn vừa đọc từ tin chữ trong nhóm của người tự đăng được: đủ thông tin bắt buộc, không giống đơn nào, không có gì cần xem lại thì lên web luôn. Trả về đã đăng hay chưa.
   * Chỉ dùng cho tin chữ; đơn đọc từ ảnh, tệp luôn chờ người phụ trách xem vì số có thể đọc sai.
   */
  autoPost(id) {
    const o = this.byId(id), read = json(o && o.read_json), today = vnToday(this.now()); if (!o || o.status !== "pending" || read.near || (read.warnings || []).some(w => !/Có thể đăng luôn/.test(w)) || (o.interview_date && o.interview_date < today) || this._liveTwin(o)) return false;
    try { this._ready(o); } catch (err) { if (!err.status) throw err; return false; }
    this.db.tx(() => { const now = this._iso(); this.db.update("eu_orders", { status: "published", published_by: AUTO_POST, published_at: now, version: o.version + 1, updated_at: now }, "id=?", o.id); this._log(null, "Đăng đơn", o, { status: o.status }, { status: "published", published_by: AUTO_POST }); });
    if (this.guest) this.guest.ensure(o.id); return true;
  }
  canFill(actor, o) { return can(actor, "orders.publish") || (can(actor, "orders.fill") && !!o.officer_id && o.officer_id === actor.id); }
  /** Ai đánh dấu tuyển xong, lúc nào: lấy từ nhật ký. Trả về Map số đơn -> { by, at }. */
  _filledBy(list) {
    const want = new Set(list.filter(isFilled).map(o => o.id)), out = new Map(); if (!want.size) return out;
    for (const r of this.db.all("SELECT at, user_name, target FROM audit_logs WHERE action=? AND market=? ORDER BY id DESC", FILLED, SIDE)) { const m = /#(\d+)\)$/.exec(r.target), id = m && Number(m[1]); if (want.has(id) && !out.has(id)) out.set(id, { by: r.user_name, at: r.at }); if (out.size === want.size) break; }
    return out;
  }

  /** Đơn châu Âu tuyển lâu nên chỉ tự hết hạn khi qua hạn nộp hồ sơ, không theo số ngày đăng như đơn Đài Loan. */
  closeExpired() {
    if (this.history) this.history.many(this.db.all("SELECT id FROM eu_orders WHERE status='published' AND deadline IS NOT NULL AND deadline < ?", vnToday(this.now())).map(r => r.id), "Tự hết hạn vì quá hạn nộp hồ sơ", { status: "published" }, { status: "closed" });
    const n = Number(this.db.run("UPDATE eu_orders SET status='closed', closed_reason='deadline', version=version+1, updated_at=? WHERE status='published' AND deadline IS NOT NULL AND deadline < ?", this._iso(), vnToday(this.now())).changes);
    if (n) this.audit.write(null, "Tự chuyển đơn sang Hết hạn", `${n} đơn châu Âu quá hạn nộp hồ sơ`, null, null, SIDE); return n;
  }
  /** filled: đã tuyển xong; closed: hết hạn. */
  counts() { const out = { published: 0, pending: 0, filled: 0, closed: 0, archived: 0 }; if (this.lock.visiting) { for (const o of this._mine()) out[isFilled(o) ? "filled" : o.status]++; return out; } for (const r of this.db.all("SELECT CASE WHEN status='closed' AND closed_reason='' THEN 'filled' ELSE status END AS s, COUNT(*) AS n FROM eu_orders GROUP BY s")) out[r.s] = r.n; return out; }
  /** Đơn của chính người đang xem, dùng khi cán bộ bên Đài Loan sang đăng đơn ở đây: họ chỉ biết tới đơn của mình. */
  _mine() { return this.db.all("SELECT * FROM eu_orders").filter(o => this.lock.is(this.lock.owner(SIDE, o))); }
  /** Các nước đang có đơn trong trang quản trị, kèm số đơn, để bộ lọc chỉ hiện nước nào có. */
  countries() { if (this.lock.visiting) { const n = new Map(); for (const o of this._mine()) if (o.country && o.status !== "archived") n.set(o.country, (n.get(o.country) || 0) + 1); return [...n].map(([name, k]) => ({ name, n: k })).sort((a, b) => b.n - a.n); } return this.db.all("SELECT country AS name, COUNT(*) AS n FROM eu_orders WHERE country IS NOT NULL AND status<>'archived' GROUP BY country ORDER BY n DESC, country"); }

  /** Tìm và lọc như bên Đài Loan: source, poster, importer là khóa lấy từ trang Nguồn đơn; officer, gap xem server/order-list.js. */
  list({ q = "", country = "", source = "", poster = "", importer = "", ...f } = {}) {
    const names = new Map(this.db.all("SELECT id, name FROM users").map(u => [u.id, u.name])), idx = this.sources.index(), find = normalizeVi(q).split(/\s+/).filter(Boolean);
    let rows = this.db.all("SELECT * FROM eu_orders WHERE (?='' OR country=?) ORDER BY COALESCE(posted_at, created_at) DESC, id DESC", country, country).map(o => [o, this.sources.of(o, idx)]).filter(([o, s]) => this.sources.visible(o, { source, poster, importer }) && this.sources.match(s, { source, poster, importer }));
    if (this.lock.visiting) rows = rows.filter(([o]) => this.lock.is(this.lock.owner(SIDE, o)));
    if (find.length) rows = rows.filter(([o, s]) => { const t = normalizeVi(`${o.code} #${o.id} ${o.title} ${o.employer} ${o.country} ${o.city} ${o.industry} ${o.approval_no} ${this.lock.sees(SIDE, o) ? `${o.created_by} ${searchText(s)}` : ""} ${names.get(o.officer_id) || ""} ${o.ctv_note}`); return find.every(w => t.includes(w)); });
    const { rows: shown, ...r } = listPage(rows, f, o => this._gaps(o), { split: true, names: { ...GAPS, ...INFO_GAPS }, mine: o => this.lock.is(this.lock.owner(SIDE, o)) }), done = this._filledBy(shown.map(([o]) => o)); return { ...r, countries: this.countries(), orders: shown.map(([o, s]) => ({ ...this.staffView(o, names, s), group_name: this.lock.sees(SIDE, o) ? idx.groups.get(o.group_id)?.name || "" : "", ...(done.has(o.id) ? { filled: done.get(o.id) } : {}) })) };
  }
  _gaps(o) { return [this.missing(o).length && "missing", !o.officer_id && "officer", !o.fee_text && !o.fee_internal && !o.fee_plan_id && "fee", !o.supplier && "supplier", o.status === "pending" && json(o.read_json).near && "similar", ...infoKeys(SIDE, o)].filter(Boolean); }
  /** Độ đủ của các đơn đang đăng, chờ duyệt, cho trang Tổng quan. */
  infoStats(who = null) { return infoStats(SIDE, this.db.all("SELECT * FROM eu_orders WHERE status IN ('published','pending')"), who); }
  staffView(o, names = null, origin = this.sources.of(o, this.sources.index())) {
    const { content_key, raw_text, read_json, created_id, ...rest } = o, read = o.status === "pending" ? json(read_json) : {}, near = read.near ? this.byId(read.near) : null, u = o.officer_id ? (names ? names.get(o.officer_id) : (this.users.byId(o.officer_id) || {}).name) : "";
    return this.lock.view(SIDE, o, { ...rest, ...(o.status !== "archived" && isHome(o) ? { home: true } : {}), is_filled: isFilled(o), officer_name: u || "", missing: this.missing(o), info: infoOf(SIDE, o), advised: this.advised(o), pay: payText(o), docs: docItems(o), origin, source_label: SOURCES[o.source] || "", warnings: read.warnings || [], similar: near ? { id: near.id, code: near.code, title: near.title, status: near.status, is_filled: isFilled(near), score: read.score || null, must: (read.score || 0) >= this.level, kind: kindOf(SIDE, o, near, read.score || 0, { exact: exactly(o, near) }) } : null });
  }
  /** Mở một đơn: thêm tin gốc và những dòng trợ lý chưa xếp được, để cán bộ so lại. */
  detail(o) { const done = this._filledBy([o]).get(o.id); return { ...this.staffView(o), ...(done ? { filled: done } : {}), ...(this.lock.sees(SIDE, o) ? { raw_text: o.raw_text, leftover: json(o.read_json).leftover || [] } : { raw_text: "", leftover: [] }) }; }

  // ---------- Khách, cộng tác viên ----------
  /** pics: ảnh, PDF khách được xem, xem GuestFiles.open(). Không có tên người đăng, ghi chú, quy trình phí. staff: kèm mã đơn, chỉ cho cán bộ bên Châu Âu. topics: tên các mục có trong ghi chú, để khách biết hỏi trợ lý được gì. */
  publicView(o, officers, staff = false, pics = this.picsOf([o.id]).get(o.id)) {
    const closed = o.status === "closed" || (o.deadline && o.deadline < vnToday(this.now()));
    return {
      id: o.id, ...(staff ? { code: o.code } : {}), title: o.title, country: o.country, city: o.city, industry: o.industry, employer: o.employer, status: closed ? "closed" : o.urgent ? "urgent" : "open", closed_as: !closed ? "" : isFilled(o) ? "Đã tuyển xong" : "Hết hạn",
      gender: o.gender, total_slots: o.total_slots, age_min: o.age_min, age_max: o.age_max, height_male: o.height_male, height_female: o.height_female, weight_male: o.weight_male, weight_female: o.weight_female, experience_required: tri(o.experience_required), couple_friendly: tri(o.couple_friendly),
      salary_min: o.salary_min, salary_max: o.salary_max, currency: o.currency, salary_note: o.salary_note, hours_text: o.hours_text, overtime_text: o.overtime_text, housing_text: o.housing_text, meal_text: o.meal_text, flight_text: o.flight_text, contract_text: o.contract_text, language_text: o.language_text,
      interview_type: o.interview_type, depart_text: o.depart_text, docs_text: o.docs_text, jobs_text: o.jobs_text, welfare_text: o.welfare_text, fee_text: o.fee_text, approval_no: o.approval_no, interview_date: o.interview_date, deadline: o.deadline, requirements: o.requirements, summary: o.summary, supplier: o.supplier, is_fast_flight: /(?:^| )bay (?:ngay|nhanh)/.test(normalizeVi(o.depart_text)),
      officer: officers.get(o.officer_id) || null, published_at: o.published_at, topics: openEntries(o.ctv_note).map(e => e.label).filter(Boolean).slice(0, 8), pics: pics || []
    };
  }
  picsOf(ids) { return this.guest ? this.guest.open(ids) : new Map(); }
  /** Đơn hết hạn còn nằm ở mục Đã ngừng tuyển 30 ngày. Đơn đã tuyển xong thì rời khỏi web khách ngay (chủ dự án yêu cầu ngày 27/12/2026); filled = true chỉ để trợ lý biết mà nói đơn đó đã xong. */
  _live(filled = false) { return this.db.all(`SELECT * FROM eu_orders WHERE status='published' OR (status='closed' AND updated_at>=? ${filled ? "" : "AND closed_reason<>''"}) ORDER BY published_at DESC, id DESC`, new Date(this.now() - 30 * 86400e3).toISOString()); }
  /** Có đơn nước ngoài châu Âu đang hiện với khách không, để tên tab và lời chào nói cho đúng. */
  wider() { return this.db.all("SELECT DISTINCT country FROM eu_orders WHERE status='published' AND country IS NOT NULL").some(r => !inEurope(r.country)); }
  filledById(id) { const o = this.byId(id); return !!o && isFilled(o); }
  queryPublic({ staff = false, filled = false } = {}) {
    const officers = this.users.officersForOrders(SIDE), rank = { urgent: 0, open: 1, closed: 2 };
    const live = this._live(filled), pics = this.picsOf(live.map(o => o.id)); return live.map(o => this.publicView(o, officers, staff, pics.get(o.id) || [])).sort((a, b) => rank[a.status] - rank[b.status] || String(b.published_at).localeCompare(String(a.published_at)));
  }
  publicById(id, staff = false) { const o = this.byId(id); return o && ["published", "closed"].includes(o.status) && !isFilled(o) ? this.publicView(o, this.users.officersForOrders(SIDE), staff) : null; }
  /** Đơn đang sửa sẽ hiện ra thế nào với khách nếu đăng ngay lúc này. Chỉ tính rồi trả về, không ghi gì. */
  asGuest(data) {
    const cur = this.byId(data.id), at = this._iso(), next = cleanInput(Object.fromEntries(FIELDS.filter(k => data[k] !== undefined).map(k => [k, data[k]])), { partial: true });
    return this.publicView({ ...(cur || { id: 1, currency: "EUR" }), ...next, ...(cur && cur.status === "published" ? {} : { status: "published", closed_reason: "", published_at: at }) }, this.users.officersForOrders(SIDE), false, cur ? undefined : []);
  }
  /** Dạng đơn chung của một đơn, chỉ trợ lý gọi. */
  standardById(id) { return standardOf(SIDE, this.byId(id) || {}); }
  /** Ghi chú gửi cộng tác viên của đơn đang hiện với khách, chỉ trợ lý gọi. */
  noteOf(id) { const o = this.byId(id); return o && ["published", "closed"].includes(o.status) ? openEntries(o.ctv_note) : []; }

  /** Tin để cán bộ gửi cộng tác viên: thông tin đơn, rồi tới ghi chú. Chỉ ghi ô có dữ liệu; không có quy trình phí và ghi chú nội bộ. */
  ctvMessage(o, { link = "", sender = "" } = {}) {
    const add = (k, v) => (v ? `${k}: ${v}` : null), have = new Set(noteEntries(o.ctv_note).map(e => normalizeVi(e.label)));
    const fact = (k, v) => (have.has(normalizeVi(k)) ? null : add(k, v));
    // Điều kiện sức khỏe thường đã nằm trong Yêu cầu hay ghi chú, chỉ ghi thêm ý nào chưa có.
    const told = normalizeVi(`${o.requirements || ""} ${o.ctv_note || ""}`), health = standardOf(SIDE, o).suc_khoe.split("; ").filter(x => x && !told.includes(normalizeVi(x))).join("; ");
    return [`ĐƠN ${String(o.country || "CHÂU ÂU").toUpperCase()}: ${o.title}`, add("Nơi làm việc", placeText(o)), add("Chủ sử dụng", o.employer), lines(o.jobs_text).length ? `Các nghề tuyển:\n${lines(o.jobs_text).map(x => `- ${x}`).join("\n")}` : null, add("Tuyển", [o.total_slots && `${o.total_slots} người`, o.gender].filter(Boolean).join(", ")), add("Điều kiện", [ageText(o), bodyText(o)].filter(Boolean).join("; ")),
      add("Lương", [payText(o), payNote(o)].filter(Boolean).join(", ")), lines(o.requirements).length ? `Yêu cầu:${lines(o.requirements).length > 1 ? `\n${lines(o.requirements).map(x => `- ${x}`).join("\n")}` : ` ${o.requirements}`}` : null, fact("Sức khỏe", health), fact("Ngoại ngữ", o.language_text), fact("Hợp đồng", o.contract_text), fact("Giờ làm", o.hours_text), fact("Làm thêm", o.overtime_text), fact("Chỗ ở", o.housing_text), fact("Ăn uống", o.meal_text), fact("Vé máy bay", o.flight_text), fact("Quyền lợi khác", lines(o.welfare_text).join("; ")), fact("Hình thức tuyển", o.interview_type), fact("Dự kiến bay", o.depart_text), add("Hạn nộp hồ sơ", dmy(o.deadline)), add("Số phiếu của Cục", o.approval_no),
      docItems(o).length ? `\nGIẤY TỜ HỒ SƠ YÊU CẦU\n${docItems(o).map((d, i) => `${i + 1}. ${d}`).join("\n")}` : null, o.ctv_note ? `\nLƯU Ý KHI TƯ VẤN\n${o.ctv_note}` : null, link ? `\nXem đơn: ${link}` : null, sender ? `Cán bộ: ${sender}` : null].filter(Boolean).join("\n");
  }
}

module.exports = { EuOrderService, FIELDS, INTS, SIDE, SOURCES, docItems, REQUIRED, noteEntries, openEntries, payText, payNote, lines, ageText, bodyText, placeText, dmy, vnToday };
