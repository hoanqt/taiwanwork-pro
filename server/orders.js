const { AppError } = require("./errors");
const { isUniqueError } = require("./db");
const { REGIONS, INDUSTRIES, OTHER_INDUSTRY, GENDERS, SUPPLIERS, regionOfCounty } = require("./constants");
const { can } = require("./permissions");
const { normalizeVi, stripContacts, parseOrder, isTradeFee, dropTradeFee } = require("./parser");
const { contentKey, similarity, companyKey } = require("./dedup");
const { REQUIRED_CHOICES } = require("./settings");
const { SourceService, words, searchText } = require("./sources");
const { listPage, GAPS } = require("./order-list");
const { SAME, levelOf, isApart, apartKey, keepApart, assertCompared } = require("./duplicates");
const { wageNote, wageWarning } = require("./agent/knowledge");
const { NO_LOCK } = require("./source-lock");
const { healthOf } = require("./health");
const { kindOf, exactly } = require("./twin-kinds");
const { INFO_GAPS, infoOf, infoKeys, infoStats } = require("./order-standard");
const { abroadOf, doubt, blocked, DOUBT } = require("./abroad");

const TEXT = { title: 140, company_name: 160, location_detail: 200, overtime_text: 200, housing_text: 200, fee_text: 200, contract_text: 100, interview_type: 120, approval_no: 60, requirements: 800, summary: 1500, health_text: 400 };
const INTS = {
  total_slots: [1, 500, "Số lượng"], age_min: [16, 65, "Tuổi từ"], age_max: [16, 65, "Tuổi đến"], height_male: [135, 200, "Chiều cao nam"], height_female: [135, 200, "Chiều cao nữ"],
  weight_male: [35, 120, "Cân nặng nam"], weight_female: [35, 120, "Cân nặng nữ"], base_salary_ntd: [10000, 150000, "Lương cơ bản"],
  total_income_min_ntd: [10000, 250000, "Tổng thu nhập từ"], total_income_max_ntd: [10000, 250000, "Tổng thu nhập đến"], overtime_hours: [0, 200, "Giờ tăng ca/tháng"]
};
const CODE_IN_TEXT = /(^|[^\p{L}\p{N}])(?:MS|Mã(?:\s*số|\s*đơn)?)\s*[-:.]?\s*[A-Z]{0,4}[-.]?\d{1,6}[A-Z]?(?![\p{L}\p{N}])/giu;
/** Chỉ nội bộ thấy nên giữ nguyên số điện thoại, khác với các ô hiện trên web (bị gỡ số lạ). Không thêm vào publicView, không đưa cho trợ lý trên web. */
const INTERNAL = { source_name: 160, source_officer: 120, fee_internal: 300 };
const TRI = ["accepts_tattoo", "accepts_short", "couple_friendly", "accepts_returnee", "experience_required"];
/** Đổi một trong các ô này thì phải so trùng lại. */
const TWIN_FIELDS = ["title", "summary", "company_name", "region", "county", "industry", "gender", "total_slots", "base_salary_ntd", "age_min", "age_max", "deadline", "code"];
const FIELDS = [...Object.keys(TEXT), ...Object.keys(INTERNAL), ...Object.keys(INTS), ...TRI, "code", "region", "county", "industry", "gender", "deadline", "interview_date", "officer_id", "supplier", "urgent", "fast_visa", "salary_assumed"];

const vnToday = (now = Date.now()) => new Date(now + 7 * 3600e3).toISOString().slice(0, 10);

function cleanInput(data, { partial = false } = {}) {
  const out = {};
  const has = k => data[k] !== undefined;
  for (const [k, max] of Object.entries(TEXT)) if (has(k)) out[k] = stripContacts(String(data[k] ?? "")).slice(0, max);
  for (const [k, max] of Object.entries(INTERNAL)) if (has(k)) out[k] = String(data[k] ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  for (const [k, [min, max, label]] of Object.entries(INTS)) if (has(k)) {
    if (data[k] === null || data[k] === "") { out[k] = null; continue; }
    const n = Number(data[k]);
    if (!Number.isInteger(n) || n < min || n > max) throw new AppError(400, `${label} phải là số từ ${min.toLocaleString("vi-VN")} đến ${max.toLocaleString("vi-VN")}.`);
    out[k] = n;
  }
  for (const k of TRI) if (has(k)) out[k] = data[k] === true || data[k] === 1 ? 1 : data[k] === false || data[k] === 0 ? 0 : null;
  for (const k of ["urgent", "fast_visa", "salary_assumed"]) if (has(k)) out[k] = data[k] === true || data[k] === 1 ? 1 : 0;
  const oneOf = (k, listOk, label) => { if (has(k)) { if (data[k] && !listOk.includes(data[k])) throw new AppError(400, `${label} không hợp lệ.`); out[k] = data[k] || null; } };
  oneOf("industry", INDUSTRIES, "Ngành nghề"); oneOf("gender", GENDERS, "Giới tính");
  oneOf("region", Object.keys(REGIONS), "Khu vực"); oneOf("county", Object.values(REGIONS).flat(), "Huyện / thành phố");
  if (out.county) out.region = regionOfCounty(out.county);
  for (const [k, label] of [["deadline", "Hạn nộp hồ sơ"], ["interview_date", "Ngày phỏng vấn"]]) if (has(k)) {
    const v = data[k] || null;
    if (v && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)))) throw new AppError(400, `${label} không hợp lệ.`);
    out[k] = v;
  }
  if (has("code")) out.code = String(data.code || "").trim().toUpperCase().slice(0, 30);
  if (has("officer_id")) out.officer_id = data.officer_id || null;
  if (has("supplier")) out.supplier = SUPPLIERS.includes(data.supplier) ? data.supplier : "";
  if (!partial && !out.title) throw new AppError(400, "Vui lòng nhập tên đơn hàng.");
  if (partial && has("title") && !out.title) throw new AppError(400, "Tên đơn hàng không được để trống.");
  return out;
}

class OrderService {
  /** more: ô Sức khỏe và độ đủ thông tin của đơn, chỉ web hai tab bật. */
  constructor({ db, audit, settings, users, lock = NO_LOCK, now = Date.now, more = false }) {
    this.sources = new SourceService({ db, lock });
    Object.assign(this, { db, audit, settings, users, lock, now, more }); this.away = new Map();
  }

  byId(id) { return this.db.get("SELECT * FROM orders WHERE id=?", Number(id) || 0); }

  /** Tin không ghi lương cơ bản thì lấy mức mặc định trong Cài đặt và đánh dấu là tạm ghi; không rõ ngành thì vào "Đơn hàng khác". */
  fill(o) {
    const wage = this.settings.get("default_salary_ntd"), out = { ...o, industry: o.industry || OTHER_INDUSTRY, salary_assumed: o.salary_assumed && o.base_salary_ntd === wage ? 1 : 0 };
    if (!out.base_salary_ntd && wage) { out.base_salary_ntd = wage; out.salary_assumed = 1; }
    return out;
  }
  /** Đổi mức mặc định thì các đơn đang tạm ghi đổi theo. */
  refreshAssumed(wage) {
    if (!wage) return 0; const where = "salary_assumed=1 AND base_salary_ntd<>? AND status<>'archived'", was = this.history ? new Map(this.db.all(`SELECT id, base_salary_ntd AS w FROM orders WHERE ${where}`, wage).map(r => [r.id, r.w])) : new Map();
    const n = this.db.run(`UPDATE orders SET base_salary_ntd=?, updated_at=? WHERE ${where}`, wage, new Date(this.now()).toISOString(), wage).changes;
    if (was.size) this.history.many([...was.keys()], "Đổi mức lương tạm ghi trong Cài đặt", id => ({ base_salary_ntd: was.get(id) }), { base_salary_ntd: wage }); return n;
  }

  /** Mốc hết hạn vì đăng quá lâu; chuỗi rỗng là đang tắt. */
  _oldBefore() { const d = this.settings.get("expire_days"); return d ? new Date(this.now() - d * 86400e3).toISOString() : ""; }
  postedAt(o) { return o.posted_at || o.published_at || o.created_at || ""; }
  isOld(at) { return !!at && at < this._oldBefore(); }

  /**
   * Nhóm đăng lại đúng tin của một đơn đã có: tính lại số ngày từ tin mới, để đơn còn tuyển không bị hết hạn oan.
   * Đơn đã tự hết hạn vì đăng lâu thì mở lại. Đơn do người đóng thì giữ nguyên. Trả về câu ghi vào báo cáo quét.
   */
  repost(o, ts, publish) {
    const at = new Date(ts).toISOString(); if (o.status === "archived" || at <= this.postedAt(o)) return "";
    const now = new Date(this.now()).toISOString();
    if (o.status !== "closed" || o.closed_reason !== "old" || this.isOld(at)) { this.db.update("orders", { posted_at: at }, "id=?", o.id); return ""; }
    const wage = wageWarning(o, this.now()), live = publish && !wage && !this.abroad(o) && !this.missingFields(o).length && !(o.deadline && o.deadline < vnToday(this.now()));
    this.db.update("orders", { posted_at: at, closed_reason: "", status: live ? "published" : "pending", version: o.version + 1, updated_at: now, pending_reasons_json: JSON.stringify(live ? [] : [wage || "Đơn đã hết hạn, nhóm vừa đăng lại. Chờ người duyệt"]), ...(live ? { published_by: "Tự động đăng", published_at: now } : {}) }, "id=?", o.id);
    this.audit.write(null, "Mở lại đơn hết hạn", `${o.code} (#${o.id})`, { status: "closed" }, { status: live ? "published" : "pending" });
    return live ? "Nhóm đăng lại nên đơn được mở lại" : "Nhóm đăng lại, đơn chuyển sang Chờ duyệt";
  }

  missingFields(o, required = this.settings.get("required_fields")) {
    return required.filter(k => o[k] === null || o[k] === undefined || o[k] === "").map(k => REQUIRED_CHOICES[k]);
  }

  /** Kể cả đơn trùng nội dung mà người duyệt đã chọn giữ riêng (khóa có đuôi). Đơn đang đăng được trả về trước. */
  findExact(key, exceptId = 0) { return this.db.get("SELECT * FROM orders WHERE (content_key=? OR content_key LIKE ?) AND status<>'archived' AND id<>? ORDER BY status='published' DESC, id", key, `${key}§%`, exceptId); }
  findByMessage(groupId, msgId, index) { return this.db.get("SELECT * FROM orders WHERE group_id=? AND msg_id=? AND item_index=? AND source='zalo'", groupId, msgId, index); }

  /** Đơn đã được người quản lý lưu trữ (không phải do gỡ nhóm) cũng được tính là đã có. */
  findArchivedByHand(key) { return this.db.get("SELECT * FROM orders WHERE (content_key=? OR content_key LIKE ?) AND status='archived' AND archived_reason NOT LIKE 'Gỡ nhóm%' ORDER BY id DESC LIMIT 1", key, `${key}§%`); }

  /** except: một đơn, hoặc các đơn vừa tách ra từ cùng một tin. */
  findSimilar(o, except = 0, { least = Math.min(this.settings.get("near_duplicate_percent"), SAME), live = false } = {}) {
    const skip = new Set([except].flat()), threshold = least;
    const rows = this.db.all(`SELECT * FROM orders WHERE status IN ('published'${live ? "" : ",'pending'"}) AND (region IS NULL OR ? IS NULL OR region=? OR code=?)`, o.region, o.region, o.code || "");
    let best = null;
    for (const r of rows) {
      if (skip.has(r.id)) continue;
      const sameCode = !!o.code && !o.code_auto && !r.code_auto && o.code === r.code;
      const score = similarity(o, r);
      if (!sameCode && score < threshold) continue;
      if (!best || (sameCode && !best.sameCode) || (sameCode === best.sameCode && score > best.score)) best = { order: r, score, sameCode };
    }
    return best;
  }

  /** Giống đơn đang đăng từ mức này thì phải so hai đơn rồi mới đăng được. */
  get level() { return levelOf(this.settings, this.more); }
  /** Đơn đang có mà đơn này giống, và giống bao nhiêu phần trăm. */
  twinOf(o) { return o.similar_order_id ? { id: o.similar_order_id, score: o.similar_score || 0 } : null; }
  /** least: 0 là kể cả đơn mới chỉ gần giống. */
  waitingTwins(least = this.level) { return this.db.all("SELECT * FROM orders WHERE status='pending' AND similar_order_id IS NOT NULL AND COALESCE(similar_score,0)>=? ORDER BY id DESC", least); }
  /** Người duyệt giữ đơn đang có: đơn trùng vào Lưu trữ, còn khôi phục được. */
  dropTwin(actor, o, reason) {
    return this.db.tx(() => { this.db.update("orders", { status: "archived", status_before_archive: o.status, archived_reason: reason, version: o.version + 1, updated_at: new Date(this.now()).toISOString() }, "id=?", o.id); this.audit.write(actor, "Bỏ đơn trùng", `${o.code} (#${o.id})`, { status: o.status }, { status: "archived", reason }); return this.staffView(this.byId(o.id)); });
  }
  /** Đăng một đơn giống đơn đang đăng: phải so hai đơn rồi, và người so phải là người phụ trách đơn mới hay thấy được nguồn của cả hai. */
  _compared(o, compared, actor) { const twin = this._liveTwin(o); assertCompared(twin, compared, this.level); if (twin && twin.score >= SAME) this.lock.needBoth("dai_loan", o, twin.order, actor); }
  /** Đơn sắp đăng có giống một đơn đang đăng tới mức phải so không. Đơn đã được duyệt giữ riêng thì thôi. */
  _liveTwin(o) { return isApart(o) && !o.similar_order_id ? null : this.findSimilar(o, o.id || 0, { least: this.level, live: true }); }

  // ---------- Kiểm tra trùng khi sửa đơn, tạo tay (chỉ web hai tab, chủ dự án duyệt lần 6 ngày 01/01/2027) ----------
  /** Các đơn ra từ cùng một tệp hay cùng một tin: vốn là các đơn khác nhau nên không báo trùng lẫn nhau. */
  _kin(o) { return [o.id, ...this.db.all("SELECT DISTINCT b.order_id AS id FROM tw_order_files a JOIN tw_order_files b ON b.file_id=a.file_id WHERE a.order_id=?", o.id).map(r => r.id), ...(o.msg_id ? this.db.all("SELECT id FROM orders WHERE group_id=? AND msg_id=?", o.group_id, o.msg_id).map(r => r.id) : [])]; }
  /** Đơn chờ duyệt vừa sửa: tính lại xem nay giống đơn nào, để đơn vừa thành trùng vào hàng chờ so, đơn hết trùng thì ra. */
  _twinPatch(cur, now) {
    if (isApart(cur) && !cur.similar_order_id) return {}; const sim = this.findSimilar(now, this._kin(cur)), rest = JSON.parse(cur.pending_reasons_json || "[]").filter(r => !/^(?:Giống \d|Cùng mã với|Đủ thông tin)/.test(r));
    if (sim) rest.push(sim.sameCode ? `Cùng mã với đơn ${sim.order.code} (#${sim.order.id}) nhưng nội dung khác` : `Giống ${sim.score}% đơn ${sim.order.code} (#${sim.order.id})`);
    return { similar_order_id: sim ? sim.order.id : null, similar_score: sim ? sim.score : null, pending_reasons_json: JSON.stringify(rest.length ? rest : ["Đủ thông tin, chờ người duyệt"]) };
  }
  /** Mức trong Cài đặt vừa đổi: so lại mọi đơn chờ duyệt theo mức mới. Trả về số đơn nay phải so trước khi đăng. */
  retwin() {
    for (const o of this.db.all("SELECT * FROM orders WHERE status='pending'")) { const p = this._twinPatch(o, o); if (Object.keys(p).some(k => p[k] !== o[k])) this.db.update("orders", p, "id=?", o.id); }
    return this.waitingTwins().length;
  }
  /** Đơn đang đăng vừa sửa thành giống một đơn khác đang đăng tới mức phải so: phải so rồi mới lưu. Vốn đã giống đơn đó từ trước thì không hỏi lại. */
  _newTwin(actor, cur, now, compared) {
    const t = this._liveTwin(now); if (!t || t.score < this.level) return; const was = this._liveTwin(cur); if (was && was.score >= this.level && was.order.id === t.order.id) return;
    this._compared(now, compared, actor); if (this.twinLog) this.twinLog.note(actor, "dai_loan", cur, t.order, { score: t.score, kind: (kindOf("dai_loan", now, t.order, t.score, { exact: exactly({ content_key: contentKey(now) }, t.order) }) || {}).kind, action: "save" });
  }

  _nextCode() {
    const n = this.db.get("SELECT COALESCE(MAX(CAST(SUBSTR(code,4) AS INTEGER)),0)+1 AS n FROM orders WHERE code_auto=1").n;
    return `TW-${String(n).padStart(5, "0")}`;
  }

  insert(row) {
    const now = new Date(this.now()).toISOString();
    const o = this.fill(row);
    if (this.more && o.health_text === undefined) o.health_text = healthOf(o.raw_text || o.requirements);
    if (!o.code) { o.code = this._nextCode(); o.code_auto = 1; }
    o.content_key = o.content_key || contentKey(o);
    if (!o.posted_at) o.posted_at = o.source === "zalo" && o.msg_ts ? new Date(o.msg_ts).toISOString() : now;
    const id = this.db.insert("orders", { ...o, created_at: now, updated_at: now, published_at: o.status === "published" ? now : null }), made = this.byId(id);
    if (this.history) this.history.first(made); if (this.onNew) this.onNew(made); return made;
  }

  // ---------- Đọc tin dán tay ----------
  preview(text) {
    const o = parseOrder(text, { refTs: this.now() });
    const row = this.fill({ ...cleanInput(o), code: o.code || "", ...(this.more ? { health_text: healthOf(text) } : {}) });
    const sim = this.findSimilar(row);
    const same = this.findExact(contentKey({ ...row, raw_text: text }));
    return {
      order: row, missing: this.missingFields(row),
      similar: same ? { id: same.id, code: same.code, title: same.title, score: 100 } : sim ? { id: sim.order.id, code: sim.order.code, title: sim.order.title, score: sim.score } : null
    };
  }

  /** Vì sao một đơn vừa đọc phải chờ người duyệt. Mảng rỗng là đủ thông tin. p: kết quả của parseOrder. */
  doubts(row, p, except = 0, text = "") {
    const reasons = [], missing = this.missingFields(row), sim = this.findSimilar(row, except), ref = o => `${o.code} (#${o.id})`;
    if (missing.length) reasons.push(`Thiếu: ${missing.join(", ")}`);
    if (sim) reasons.push(sim.sameCode ? `Cùng mã với đơn ${ref(sim.order)} nhưng nội dung khác` : `Giống ${sim.score}% đơn ${ref(sim.order)}`);
    const away = this.more ? abroadOf({ ...row, raw_text: text || row.raw_text }) : ""; if (away) reasons.push(doubt(away)); else if (p.other_market) reasons.push("Có thể không phải đơn Đài Loan");
    const wage = wageWarning(row, this.now()); if (wage) reasons.push(wage);
    if (row.interview_date && row.interview_date < vnToday(this.now())) reasons.push("Ngày phỏng vấn đã qua");
    return { reasons, sim };
  }

  /**
   * Đơn đọc từ tệp hay tin dán. Luôn nằm ở Chờ duyệt, không bao giờ tự đăng: chữ trong ảnh có thể đọc sai số.
   * from: { source: "file" | "paste" | "zalo", source_name, source_officer, officer_id, by }; ảnh trong nhóm Zalo thì thêm group_id, group_name, msg_id, msg_ts, sender_name. together: các đơn vừa tách ra từ cùng một tệp.
   */
  createRead(actor, text, from, { ocr = false, together = [] } = {}) {
    const p = parseOrder(text, { refTs: from.msg_ts || this.now() }), odd = [], zalo = from.source === "zalo";
    // Số đọc ra nằm ngoài khoảng hợp lý thì bỏ trống và báo, không để cả đơn bị từ chối.
    for (const [k, [min, max, label]] of Object.entries(INTS)) if (p[k] !== null && p[k] !== undefined && (!Number.isInteger(p[k]) || p[k] < min || p[k] > max)) { odd.push(`${label} đọc ra "${p[k]}" không hợp lý nên để trống`); p[k] = null; }
    const row = { ...this.fill(cleanInput(p)), urgent: this.urgentOf(p) }, raw = String(text).slice(0, 20000), key = contentKey({ ...row, raw_text: raw }), result = (kind, o, reason = "") => ({ result: kind, order_id: o.id, code: o.code, title: o.title, reason });
    const hit = this.findExact(key) || this.findArchivedByHand(key), far = this._far(hit, from, actor), gone = far === "apart" || this._gone(hit, from, actor), same = gone ? null : hit, mine = far === "twin" && this._mineOf(key, from, actor); if (mine) return result("duplicate", mine, `Đã có đơn ${mine.code}, đang chờ anh/chị so với đơn giống`);
    const twin = same && !together.includes(same.id) && (far || (same.status === "published" && !this._asked(key, from, actor))); if (same && !twin) return result("duplicate", same, `Đã có đơn ${same.code}${same.status === "archived" ? ", đang lưu trữ" : ""}`);
    // Trùng hẳn một đơn đang đăng: vẫn để ở Chờ duyệt cho cán bộ so hai đơn rồi tự quyết định.
    const { reasons, sim: near } = this.doubts(row, p, gone ? [...together, hit.id] : together, raw), sim = twin ? { order: same, score: 100 } : near; if (twin) { const k = reasons.findIndex(r => /^(?:Giống|Cùng mã)/.test(r)), say = `Giống 100% đơn ${same.code} (#${same.id})`; if (k < 0) reasons.push(say); else reasons[k] = say; }
    if (row.deadline && row.deadline < vnToday(this.now())) reasons.push(`Hạn nộp hồ sơ ${row.deadline.split("-").reverse().join("/")} đã qua`);
    if (p.closed_notice) reasons.push("Tin báo đã tuyển đủ hoặc ngừng nhận");
    reasons.push(...odd); if (ocr) reasons.push("Chữ đọc từ ảnh, hãy so lại số với ảnh gốc"); if (!reasons.length) reasons.push("Đủ thông tin, chờ người duyệt");
    return this.db.tx(() => {
      const o = this.insert({
        ...row, content_key: twin || gone ? apartKey(key) : key, status: "pending", source: zalo ? "zalo" : "manual", intake: zalo ? "file" : from.source, ...(zalo ? { group_id: from.group_id, group_name: from.group_name, msg_id: from.msg_id, item_index: 100 + together.length, msg_ts: from.msg_ts, sender_name: from.sender_name } : {}), raw_text: raw, officer_id: from.officer_id || null, source_name: from.source_name || "", source_officer: from.source_officer || "", pending_reasons_json: JSON.stringify(reasons),
        similar_order_id: sim ? sim.order.id : null, similar_score: sim ? sim.score : null, created_by: zalo ? "Quét Zalo" : actor ? actor.name : from.by || "", created_id: zalo || !actor ? "" : actor.id, imported_by: actor ? actor.name : from.by || ""
      });
      this.audit.write(actor, `Đọc đơn từ ${{ file: "tệp", paste: "tin dán", zalo: "ảnh trong nhóm Zalo" }[from.source]}`, `${o.code} (#${o.id})`, null, row); return result("pending", o, reasons.join(". "));
    });
  }

  /** Đơn cùng nội dung của người khác đã tự hết hạn: để yên đơn đó, tin này thành đơn mới của người đang có tin. Chỉ web hai tab. */
  _gone(o, from, actor) { const me = from.officer_id || (from.source !== "zalo" && actor ? actor.id : ""), who = o && this.lock.on ? this.lock.owner("dai_loan", o) : ""; return !!me && !!who && who !== me && o.status === "closed" && !!o.closed_reason; }
  /** Đơn trùng hẳn đã có một bản đang chờ so. Ở web hai tab mỗi người phụ trách tự quyết đơn của mình, nên chỉ tính bản của chính người đó. */
  _asked(key, from, actor) { return this.lock.on ? !!this._mineOf(key, from, actor) : !!this.db.get("SELECT 1 AS x FROM orders WHERE status='pending' AND content_key LIKE ?", `${key}§%`); }
  _who(from, actor) { return from.officer_id || (from.source !== "zalo" && actor ? actor.id : ""); }
  _mineOf(key, from, actor) { const me = this._who(from, actor); return this.db.all("SELECT * FROM orders WHERE status='pending' AND content_key LIKE ? ORDER BY id DESC", `${key}§%`).find(x => this.lock.owner("dai_loan", x) === me) || null; }
  /** Cán bộ bên Châu Âu sang đăng đơn mà tin trùng hẳn đơn của người khác, xem SourceLock.far. */
  _far(o, from, actor) { return this.lock.far("dai_loan", this._who(from, actor), o); }

  /** Tin chỉ ghi "bay nhanh" thì ở web hai tab đơn mang nhãn Bay nhanh, không tự thành Tuyển gấp. Web chính giữ cách cũ. */
  urgentOf(p) { return p.urgent && !(this.more && p.fast_only) ? 1 : 0; }

  createManual(actor, data) {
    const o = this.fill(cleanInput(data));
    this._checkOfficer(o, actor.id);
    const publish = data.publish === true;
    if (publish && !can(actor, "orders.publish")) { if (o.officer_id && o.officer_id !== actor.id) this.assertMayPost(actor, o); o.officer_id = actor.id; this.assertMayPost(actor, { ...o, status: "pending" }); }
    if (publish) { this._assertReady(o); this._compared({ ...o, source: "manual", created_id: actor.id }, data.compared === true, actor); }
    try {
      return this.db.tx(() => {
        const key = contentKey(o), sim = this.more && !publish ? this.findSimilar(o) : null, row = this.insert({
          ...o, ...(sim ? { similar_order_id: sim.order.id, similar_score: sim.score } : {}), content_key: data.compared === true && this.findExact(key) ? apartKey(key) : key, source: "manual", status: publish ? "published" : "pending", created_by: actor.name, created_id: actor.id, imported_by: actor.name, published_by: publish ? actor.name : null,
          pending_reasons_json: JSON.stringify(publish ? [] : ["Đơn nhập tay, chờ duyệt", ...(sim ? [`Giống ${sim.score}% đơn ${sim.order.code} (#${sim.order.id})`] : [])])
        });
        this.audit.write(actor, publish ? "Tạo và đăng đơn" : "Tạo đơn chờ duyệt", `${row.code} (#${row.id})`, null, o);
        return this.staffView(row);
      });
    } catch (err) { throw this._dupError(err, o); }
  }

  /** Đăng được đơn này không: người có quyền Duyệt và đăng đơn; ở web hai tab thêm người phụ trách đơn, xem postsOwn ở source-lock.js. */
  assertMayPost(actor, o) {
    if (can(actor, "orders.publish") || this.lock.postsOwn(actor, "dai_loan", o)) return;
    throw new AppError(403, !this.lock.on || !can(actor, "orders.publish_own") ? "Vai trò của bạn không được đăng đơn. Hãy lưu ở mục Chờ duyệt." : this.lock.owns(actor, "dai_loan", o) ? "Đơn này đã đánh dấu tuyển xong. Muốn đăng lại thì nhờ quản lý." : "Anh/chị chỉ đăng được đơn mình phụ trách.", "FORBIDDEN");
  }
  _checkOfficer(o, ...visit) {
    this.users.assertOfficer(o.officer_id, "dai_loan", { visit });
  }
  /** Đơn này đi nước nào khác Đài Loan, chỉ web hai tab (server/abroad.js). Trống là đơn Đài Loan. Nhớ theo từng lần sửa đơn để danh sách không phải dò lại. */
  abroad(o) {
    if (!this.more) return ""; const k = `${o.version}|${o.updated_at}`, old = this.away.get(o.id); if (old && old[0] === k) return old[1];
    const c = abroadOf(o); this.away.set(o.id, [k, c]); return c;
  }
  /** was: đơn lúc chưa sửa. Đơn nước khác lỡ đăng từ trước thì vẫn sửa được phí, người phụ trách. */
  _assertReady(o, was = null) {
    const away = this.more && !(was && this.abroad(was)) ? abroadOf(o) : ""; if (away) throw blocked(away);
    const miss = this.missingFields(o);
    if (miss.length) throw new AppError(422, `Chưa đăng được vì thiếu: ${miss.join(", ")}.`, "MISSING_FIELDS");
    if (o.age_min && o.age_max && o.age_min > o.age_max) throw new AppError(400, "Tuổi từ đang lớn hơn tuổi đến.");
    if (o.deadline && o.deadline < vnToday(this.now())) throw new AppError(422, "Đơn đã quá hạn nộp hồ sơ nên không đăng được.", "EXPIRED");
  }
  _dupError(err, o) {
    if (!isUniqueError(err)) return err;
    const same = this.findExact(contentKey(o));
    return new AppError(409, `Trùng nội dung với đơn ${same ? `${same.code} (#${same.id})` : "đã có"}.`, "DUPLICATE", same ? { order_id: same.id } : null);
  }

  /** Cán bộ tự sửa được đơn đang đăng mà mình phụ trách; khi đó trả về true. Mọi lần sửa đều có trong nhật ký. */
  assertCanEdit(actor, o) {
    if (o.status === "archived") throw new AppError(409, "Đơn đang lưu trữ. Hãy khôi phục trước khi sửa.");
    const perm = o.status === "pending" ? "orders.edit_unpublished" : "orders.edit_published", own = !can(actor, perm) && o.officer_id === actor.id && can(actor, "orders.edit_own");
    if (!own && !can(actor, perm)) throw new AppError(403, "Vai trò của bạn không được sửa đơn đã đăng."); return own;
  }
  /** Ghi nhật ký một việc làm với đơn mà không đổi ô nào. */
  note(actor, action, o, detail) { this.audit.write(actor, action, `${o.code} (#${o.id})`, null, detail ? { tep: detail } : null); }
  /** Hai đơn giống nhau bao nhiêu. apart: cả hai đều ghi nhà máy mà khác nhau. */
  likeness(a, b) { const x = companyKey(a.company_name), y = companyKey(b.company_name); return { score: similarity(a, b), apart: !!x && !!y && x !== y && !x.includes(y) && !y.includes(x) }; }

  update(actor, id, patch) {
    const cur = this.byId(id);
    if (!cur) throw new AppError(404, "Không tìm thấy đơn hàng.");
    // Người phụ trách sửa được đơn của mình nhưng không tự chuyển cho người khác.
    const own = this.assertCanEdit(actor, cur); this.lock.guardEdit(actor, "dai_loan", cur, patch); if (own && patch.officer_id === actor.id) delete patch.officer_id;
    if (own && (patch.supplier || "") === (cur.supplier || "")) delete patch.supplier;
    if (own && patch.supplier !== undefined) throw new AppError(403, "Chọn đơn vị tuyển là việc của quản lý.", "FORBIDDEN");
    if (own && patch.officer_id !== undefined) throw new AppError(403, "Đổi người phụ trách là việc của quản lý.", "FORBIDDEN");
    if (patch.version !== undefined && Number(patch.version) !== cur.version) throw new AppError(409, "Đơn này vừa được người khác sửa. Hãy mở lại để xem bản mới nhất.", "STALE");
    const next = cleanInput(Object.fromEntries(FIELDS.filter(k => patch[k] !== undefined).map(k => [k, patch[k]])), { partial: true });
    if (next.code !== undefined) {
      if (!next.code || next.code === cur.code) delete next.code; else next.code_auto = 0;
    }
    this._checkOfficer(next, actor.id, cur.officer_id);
    // Người sửa gõ mức lương khác thì đó là lương thật; để trống thì lại lấy mức tạm ghi.
    if (next.base_salary_ntd !== undefined && next.base_salary_ntd !== cur.base_salary_ntd) next.salary_assumed = 0;
    const filled = this.fill({ ...cur, ...next });
    for (const k of ["industry", "base_salary_ntd"]) if (filled[k] !== (next[k] === undefined ? cur[k] : next[k])) next[k] = filled[k];
    if (filled.salary_assumed !== cur.salary_assumed) next.salary_assumed = filled.salary_assumed; else delete next.salary_assumed;
    const merged = { ...cur, ...next };
    if (cur.status === "published") this._assertReady(merged, cur);
    if (this.more && TWIN_FIELDS.some(k => next[k] !== undefined && next[k] !== cur[k])) { if (cur.status === "published") this._newTwin(actor, cur, merged, patch.compared === true); else if (cur.status === "pending") Object.assign(next, this._twinPatch(cur, merged)); }
    next.content_key = keepApart(cur.content_key, contentKey(merged)); if (patch.compared === true && !isApart(next) && this.findExact(next.content_key, cur.id)) next.content_key = apartKey(next.content_key);
    try {
      return this.db.tx(() => {
        this.db.update("orders", { ...next, version: cur.version + 1, updated_at: new Date(this.now()).toISOString() }, "id=?", cur.id);
        const before = {}, after = {};
        for (const k of FIELDS) if (next[k] !== undefined && next[k] !== cur[k]) { before[k] = cur[k]; after[k] = next[k]; }
        if (Object.keys(after).length) this.audit.write(actor, "Sửa đơn", `${cur.code} (#${cur.id})`, before, after);
        return this.staffView(this.byId(cur.id));
      });
    } catch (err) { throw this._dupError(err, merged); }
  }

  /** Giao người phụ trách, không đụng tới ô nào khác: đơn đang đăng mà còn thiếu thông tin vẫn giao được. */
  assign(actor, id, officerId) {
    const o = this.byId(id); if (!o || o.status === "archived") throw new AppError(404, "Có đơn không còn trong danh sách. Hãy tải lại trang."); this.users.assertOfficer(officerId, "dai_loan", { visit: [actor.id, o.officer_id] }); this.lock.guardEdit(actor, "dai_loan", o, { officer_id: officerId }); if (o.officer_id === officerId) return;
    this.db.tx(() => { this.db.update("orders", { officer_id: officerId, version: o.version + 1, updated_at: new Date(this.now()).toISOString() }, "id=?", o.id); this.audit.write(actor, "Sửa đơn", `${o.code} (#${o.id})`, { officer_id: o.officer_id }, { officer_id: officerId }); });
  }

  /** compared: người duyệt đã xem bảng so với đơn giống rồi và vẫn đăng. */
  setStatus(actor, id, action, { compared = false } = {}) {
    return this.db.tx(() => {
      const o = this.byId(id);
      if (!o) throw new AppError(404, "Không tìm thấy đơn hàng.");
      this.lock.guardEdit(actor, "dai_loan", o); // người được cấp riêng quyền đăng, lưu trữ thì vẫn không đụng tới đơn của cán bộ khác
      const now = new Date(this.now()).toISOString();
      const bad = () => new AppError(409, "Trạng thái đơn đã thay đổi, hãy tải lại trang.");
      let next, label;
      if (action === "publish") {
        if (!["pending", "closed"].includes(o.status)) throw bad(); this.assertMayPost(actor, o);
        this._assertReady(o); if (o.status === "pending" || this.lock.on) this._compared(o, compared, actor);
        next = { status: "published", published_by: actor.name, published_at: now, posted_at: now, closed_reason: "", pending_reasons_json: "[]" }; label = "Đăng đơn";
        if (!o.officer_id && !can(actor, "orders.publish")) next.officer_id = actor.id; // đơn của nhóm mình hay tự nhập: đăng rồi vẫn là người phụ trách, khách liên hệ đúng người
      } else if (action === "close") {
        if (o.status !== "published") throw bad();
        next = { status: "closed", closed_reason: "" }; label = "Đánh dấu đã tuyển xong";
      } else if (action === "archive") {
        if (o.status === "archived") throw bad();
        next = { status: "archived", status_before_archive: o.status, archived_reason: "Người quản lý lưu trữ" }; label = "Lưu trữ đơn";
      } else if (action === "restore") {
        if (o.status !== "archived") throw bad();
        const same = this.findExact(o.content_key, o.id);
        if (same) throw new AppError(409, `Không khôi phục được vì đã có đơn giống hệt: ${same.code} (#${same.id}).`, "DUPLICATE", { order_id: same.id });
        // Luôn về Chờ duyệt để có người kiểm tra lại trước khi lên web.
        next = { status: "pending", archived_reason: "", status_before_archive: null, pending_reasons_json: JSON.stringify(["Khôi phục từ lưu trữ, cần kiểm tra lại"]) }; label = "Khôi phục đơn";
      } else throw new AppError(400, "Thao tác không hợp lệ.");
      this.db.update("orders", { ...next, version: o.version + 1, updated_at: now }, "id=?", o.id);
      this.audit.write(actor, label, `${o.code} (#${o.id})`, { status: o.status, ...(next.officer_id ? { officer_id: null } : {}) }, { status: next.status, ...(next.officer_id ? { officer_id: next.officer_id } : {}) }); if (action === "publish" && this.guest) this.guest.ensure(o.id);
      return this.staffView(this.byId(o.id));
    });
  }

  /** Lưu trữ đơn quét từ một nhóm vừa bị gỡ. Gọi bên trong giao dịch. */
  archiveGroup(groupId, groupName) {
    if (this.history) for (const o of this.db.all("SELECT id, status FROM orders WHERE group_id=? AND source='zalo' AND status<>'archived'", groupId)) this.history.many([o.id], "Lưu trữ vì gỡ nhóm Zalo", { status: o.status }, { status: "archived" });
    return this.db.run(
      "UPDATE orders SET status_before_archive=status, status='archived', archived_reason=?, version=version+1, updated_at=? WHERE group_id=? AND source='zalo' AND status<>'archived'",
      `Gỡ nhóm ${groupName}`, new Date(this.now()).toISOString(), groupId
    ).changes;
  }

  /** Chạy mỗi giờ: đơn quá hạn nộp hồ sơ, và đơn đăng quá số ngày trong Cài đặt, tự chuyển sang Hết hạn. Không xóa gì; bấm Đăng lại là lên web tiếp. */
  closeExpired() {
    const now = new Date(this.now()).toISOString(), old = this._oldBefore();
    const said = { deadline: "Tự hết hạn vì quá hạn nộp hồ sơ", old: "Tự hết hạn vì đăng quá lâu" };
    const close = (why, where, ...args) => { if (this.history) this.history.many(this.db.all(`SELECT id FROM orders WHERE status='published' AND ${where}`, ...args).map(r => r.id), said[why], { status: "published" }, { status: "closed" }); return end(why, where, ...args); };
    const end = (why, where, ...args) => Number(this.db.run(`UPDATE orders SET status='closed', closed_reason=?, version=version+1, updated_at=? WHERE status='published' AND ${where}`, why, now, ...args).changes);
    return this.db.tx(() => {
      const late = close("deadline", "deadline IS NOT NULL AND deadline < ?", vnToday(this.now())), aged = old ? close("old", "COALESCE(posted_at, published_at, created_at) < ?", old) : 0;
      if (late + aged) this.audit.write(null, "Tự chuyển đơn sang Hết hạn", [aged && `${aged} đơn đăng quá ${this.settings.get("expire_days")} ngày`, late && `${late} đơn quá hạn nộp hồ sơ`].filter(Boolean).join(", "));
      return late + aged;
    });
  }

  counts() {
    const out = { published: 0, pending: 0, closed: 0, archived: 0 }; if (this.lock.visiting) { for (const o of this.db.all("SELECT * FROM orders")) if (this._mine(o)) out[o.status]++; return out; }
    for (const r of this.db.all("SELECT status, COUNT(*) AS n FROM orders GROUP BY status")) out[r.status] = r.n;
    return out;
  }

  /** Đơn của chính người đang xem. Cán bộ bên Châu Âu sang đăng đơn ở đây thì chỉ biết tới đơn của mình. */
  _mine(o) { return this.lock.is(this.lock.owner("dai_loan", o)); }

  // ---------- Danh sách cho trang quản trị ----------
  /** Tìm theo từng từ, không cần đúng thứ tự: "lan đài trung" ra đơn chị Lan đăng ở Đài Trung. source, poster, importer là khóa lấy từ trang Nguồn đơn. */
  listStaff({ q = "", group = "", source = "", poster = "", importer = "", ...f } = {}) {
    const idx = this.sources.index(), find = words(q), names = this._names(), suppliers = this._suppliers();
    let rows = this.db.all("SELECT * FROM orders WHERE (?='' OR group_id=?) ORDER BY COALESCE(posted_at, created_at) DESC, id DESC", group, group).map(o => [o, this.sources.of(o, idx)]).filter(([o, s]) => this.sources.visible(o, { source, poster, importer, group }) && this.sources.match(s, { source, poster, importer }));
    if (this.lock.visiting) rows = rows.filter(([o]) => this._mine(o));
    if (find.length) rows = rows.filter(([o, s]) => { const text = normalizeVi(`${o.code} #${o.id} ${o.title} ${o.company_name} ${o.region} ${o.county} ${o.industry} ${this.lock.sees("dai_loan", o) ? `${o.group_name} ${o.sender_name} ${searchText(s)}` : ""} ${names.get(o.officer_id) || ""} ${o.summary}`); return find.every(w => text.includes(w)); });
    // Tin gốc chỉ gửi khi mở một đơn, danh sách không kèm để tải cho nhanh.
    const { rows: shown, ...r } = listPage(rows, f, o => this._gaps(o, suppliers), { names: this.more ? { ...GAPS, ...INFO_GAPS, abroad: "Đơn nước khác" } : GAPS, mine: o => this.lock.is(this.lock.owner("dai_loan", o)) }); return { ...r, orders: shown.map(([o, s]) => { const { raw_text, ...v } = this.staffView(o, s, names, suppliers); return v; }) };
  }
  _names() { return new Map(this.db.all("SELECT id, name FROM users").map(u => [u.id, u.name])); }
  /** Đơn còn cần bổ sung gì, theo GAPS ở server/order-list.js. */
  _gaps(o, suppliers) { return [this.missingFields(o).length && "missing", !o.officer_id && "officer", !o.fee_text && !o.fee_internal && "fee", !o.supplier && !suppliers.get(o.group_id) && "supplier", o.status === "pending" && o.similar_order_id && "similar", ...(this.more ? [o.status !== "archived" && this.abroad(o) && "abroad", ...infoKeys("dai_loan", o)] : [])].filter(Boolean); }
  /** Độ đủ của các đơn đang đăng, chờ duyệt, cho trang Tổng quan. Đếm bằng đúng cách của bộ lọc trong danh sách. */
  infoStats(who = null) { return infoStats("dai_loan", this.db.all("SELECT * FROM orders WHERE status IN ('published','pending')"), who); }

  /** Đơn vị tuyển: lựa chọn riêng của đơn trước, không có thì theo nhóm Zalo. Chuỗi rỗng là chưa ai xác nhận. */
  _suppliers() { return new Map(this.db.all("SELECT id, supplier FROM zalo_groups WHERE supplier<>''").map(g => [g.id, g.supplier])); }

  staffView(o, origin = this.sources.of(o, this.sources.index(o.id)), names = null, suppliers = this._suppliers()) {
    const { content_key, pending_reasons_json, region, created_id, text_pic, ...rest } = o;
    const sim = o.similar_order_id ? this.byId(o.similar_order_id) : null, away = o.status === "archived" ? "" : this.abroad(o);
    return this.lock.view("dai_loan", o, {
      ...rest, region, origin, officer_name: (o.officer_id && (names ? names.get(o.officer_id) : (this.users.byId(o.officer_id) || {}).name)) || "", supplier_group: suppliers.get(o.group_id) || "", fee_hidden: isTradeFee(o.fee_text), pending_reasons: JSON.parse(pending_reasons_json).filter(r => away || !DOUBT.test(r)), ...(away ? { abroad: away } : {}), missing: this.missingFields(o), ...(this.more ? { info: infoOf("dai_loan", o) } : {}),
      similar: sim ? { id: sim.id, code: sim.code, title: sim.title, status: sim.status, score: o.similar_score, must: (o.similar_score || 0) >= this.level, ...(this.more ? { kind: kindOf("dai_loan", o, sim, o.similar_score || 0, { exact: exactly(o, sim) }) } : {}), order: this.lock.fields("dai_loan", sim, comparable(sim)) } : null
    });
  }

  // ---------- Trang công khai ----------
  /** Bản cho người chưa đăng nhập: không có mã đơn, kể cả khi mã nằm lẫn trong tên hay mô tả. */
  guestView(o) {
    const { code, health_text, ...rest } = o, own = code && code.length >= 4 ? new RegExp(code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu") : null;
    const clean = t => { let s = String(t || ""); if (own) s = s.replace(own, " "); s = s.replace(CODE_IN_TEXT, "$1"); return s === t ? s : s.replace(/[^\S\n]{2,}/g, " ").replace(/^[\s–\-:.,•]+/, "").trim(); };
    return { ...rest, title: clean(o.title) || "Đơn hàng Đài Loan", summary: clean(o.summary), requirements: clean(o.requirements) };
  }

  /** Ảnh, PDF khách xem được của từng đơn, xem GuestFiles.open(). */
  picsOf(ids) { return this.guest ? this.guest.open(ids) : new Map(); }

  publicView(o, officers, suppliers = this._suppliers(), pics = this.picsOf([o.id]).get(o.id)) {
    const text = normalizeVi(`${o.fee_text} ${o.housing_text}`);
    const expired = (o.deadline && o.deadline < vnToday(this.now())) || this.isOld(this.postedAt(o)), closed = o.status === "closed" || expired;
    return {
      id: o.id, code: o.code, title: o.title, company_name: o.company_name, region: o.region, county: o.county, location_detail: o.location_detail,
      industry: o.industry, status: closed ? "closed" : o.urgent ? "urgent" : "open", closed_as: !closed ? "" : o.status === "closed" && !o.closed_reason ? "Đã tuyển xong" : "Hết hạn", gender: o.gender, total_slots: o.total_slots,
      age_min: o.age_min, age_max: o.age_max, height_male: o.height_male, height_female: o.height_female, weight_male: o.weight_male, weight_female: o.weight_female,
      accepts_tattoo: tri(o.accepts_tattoo), accepts_short: tri(o.accepts_short), couple_friendly: tri(o.couple_friendly), accepts_returnee: tri(o.accepts_returnee), experience_required: tri(o.experience_required),
      base_salary_ntd: o.base_salary_ntd, total_income_min_ntd: o.total_income_min_ntd, total_income_max_ntd: o.total_income_max_ntd, overtime_hours: o.overtime_hours,
      overtime_text: o.overtime_text, housing_text: o.housing_text, fee_text: isTradeFee(o.fee_text) ? "" : o.fee_text, contract_text: o.contract_text, interview_type: o.interview_type, interview_date: o.interview_date,
      deadline: o.deadline, approval_no: o.approval_no, is_low_fee: /phi (?:sieu |cuc )?thap|phi re|no phi|tra gop|ho tro (?:vay|phi)/.test(text), is_fast_flight: !!o.fast_visa,
      requirements: dropTradeFee(o.requirements), summary: dropTradeFee(o.summary), ...(this.more ? { health_text: dropTradeFee(o.health_text || "") } : {}), officer: officers.get(o.officer_id) || null, published_at: o.published_at,
      supplier: o.supplier || suppliers.get(o.group_id) || "", salary_assumed: !!o.salary_assumed, wage_note: wageNote(o, this.now()), pics: pics || []
    };
  }

  /** Đơn đang sửa sẽ hiện ra thế nào với khách nếu đăng ngay lúc này. Chỉ tính rồi trả về, không ghi gì. */
  asGuest(data) {
    const cur = this.byId(data.id), at = new Date(this.now()).toISOString(), next = cleanInput(Object.fromEntries(FIELDS.filter(k => data[k] !== undefined).map(k => [k, data[k]])), { partial: true });
    if (cur && next.base_salary_ntd !== undefined && next.base_salary_ntd !== cur.base_salary_ntd) next.salary_assumed = 0;
    const o = this.fill({ ...(cur || { id: 1 }), ...next, ...(cur && cur.status === "published" ? {} : { status: "published", closed_reason: "", posted_at: at, published_at: at }) });
    return this.guestView(this.publicView(o, this.users.officersForOrders(), this._suppliers(), cur ? undefined : []));
  }

  /** withCode: tìm được theo mã đơn, chỉ dành cho người đã đăng nhập và cho xử lý bên trong. */
  queryPublic(f = {}, { withCode = true } = {}) {
    const officers = this.users.officersForOrders(), suppliers = this._suppliers();
    const since = new Date(this.now() - 30 * 86400e3).toISOString();
    const live = this.db.all("SELECT * FROM orders WHERE status='published' OR (status='closed' AND updated_at>=?) ORDER BY published_at DESC, id DESC", since), pics = this.picsOf(live.map(o => o.id));
    let list = live.map(o => this.publicView(o, officers, suppliers, pics.get(o.id) || []));
    const on = v => v === true || v === "true" || v === "1";
    const val = k => (f[k] && f[k] !== "all" ? f[k] : null);
    const num = k => { const n = Number(f[k]); return Number.isFinite(n) && n > 0 ? n : null; };
    if (val("status")) list = list.filter(o => (f.status === "recruiting" ? o.status !== "closed" : o.status === f.status));
    for (const k of ["region", "county", "industry"]) if (val(k)) list = list.filter(o => o[k] === f[k]);
    for (const [k, col] of [["tattoo", "accepts_tattoo"], ["short", "accepts_short"], ["couple", "couple_friendly"], ["returnee", "accepts_returnee"], ["lowFee", "is_low_fee"], ["fastFlight", "is_fast_flight"]]) if (on(f[k])) list = list.filter(o => o[col] === true);
    if (on(f.noExp)) list = list.filter(o => o.experience_required === false);
    const g = val("gender");
    if (g === "Nam") list = list.filter(o => o.gender !== "Nữ");
    else if (g === "Nữ") list = list.filter(o => o.gender !== "Nam");
    else if (g === "both") list = list.filter(o => o.gender === "Nam / Nữ");
    // Điều kiện mà đơn không ghi thì vẫn giữ lại, người lao động hỏi thêm cán bộ.
    const age = num("age"); if (age) list = list.filter(o => (!o.age_min || age >= o.age_min) && (!o.age_max || age <= o.age_max));
    for (const [k, m, w] of [["height", "height_male", "height_female"], ["weight", "weight_male", "weight_female"]]) {
      const v = num(k); if (!v) continue;
      list = list.filter(o => { const mins = (g === "Nam" ? [o[m]] : g === "Nữ" ? [o[w]] : [o[m], o[w]]).filter(Boolean); return !mins.length || v >= Math.min(...mins); });
    }
    const base = num("minBaseSalary"); if (base) list = list.filter(o => o.base_salary_ntd && o.base_salary_ntd >= base);
    const tot = num("minTotalIncome"); if (tot) list = list.filter(o => o.total_income_max_ntd && o.total_income_max_ntd >= tot);
    const q = normalizeVi(f.q || "").trim();
    if (q) list = list.filter(x => { const o = withCode ? x : { ...this.guestView(x), code: "" }; return normalizeVi(`${o.code} ${o.company_name} ${o.title} ${o.region} ${o.county} ${o.location_detail} ${o.industry} ${o.summary} ${o.housing_text}`).includes(q); });
    const rank = { urgent: 0, open: 1, closed: 2 };
    const by = { total_desc: "total_income_max_ntd", base_desc: "base_salary_ntd", ot_desc: "overtime_hours" }[f.sort];
    const shut = o => Number(o.status === "closed"); // sắp theo lương hay tăng ca thì đơn hết hạn vẫn nằm cuối
    list.sort((a, b) => (by ? shut(a) - shut(b) || (b[by] || 0) - (a[by] || 0) : rank[a.status] - rank[b.status]) || String(b.published_at).localeCompare(String(a.published_at)));
    return list;
  }

  publicById(id) {
    const o = this.byId(id);
    if (!o || !["published", "closed"].includes(o.status)) return null;
    return this.publicView(o, this.users.officersForOrders());
  }
}

const tri = v => (v === null || v === undefined ? null : !!v);
const comparable = o => Object.fromEntries(FIELDS.map(k => [k, o[k]]));

module.exports = { OrderService, cleanInput, vnToday, FIELDS, INTS };
