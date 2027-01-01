/**
 * Trợ lý bên Châu Âu. Trả lời bằng đúng những gì có trong đơn và trong ghi chú gửi cộng tác viên của đơn đó, chép nguyên lời cán bộ viết.
 * Không có trong hai nơi này thì nói là chưa có và chuyển cán bộ. Quy trình đóng phí và ghi chú nội bộ: chỉ nói với cán bộ bên Châu Âu đã đăng nhập.
 */
const { fold, extractCriteria } = require("../agent/nlu");
const { MAX_MESSAGE, redact, classifyRisk } = require("../agent/guard");
const { HANDOFF } = require("../agent/offline");
const { hotlines, companyInfo } = require("../settings");
const { hasWord, normalizeVi } = require("../parser");
const { can } = require("../permissions");
const { EUROPE, OTHERS, COUNTRY_KEYS, INDUSTRY_KEYS, INDUSTRIES, countryName } = require("./constants");
const { europeIn, farIn } = require("./where");
const { HAI_BEN } = require("./page");
const { payText, payNote, lines, ageText, bodyText, placeText, dmy, docItems } = require("./orders");

const NAMES = { lao_dong: "Trợ lý tư vấn châu Âu", ctv: "Trợ lý cộng tác viên châu Âu", can_bo: "Trợ lý cán bộ châu Âu" };
const GREET = {
  lao_dong: "Anh/chị hỏi về đơn đi châu Âu: lương, chỗ ở, giờ làm, hồ sơ, bao lâu thì bay. Hoặc nhắn tuổi, chiều cao để tôi tìm đơn hợp.",
  ctv: "Anh/chị hỏi chi tiết từng đơn, nhờ soạn tin đăng, hoặc nhắn tuổi, chiều cao của ứng viên để tôi tìm đơn hợp.",
  can_bo: "Anh/chị hỏi \"đơn nào chờ duyệt\", \"đơn nào thiếu ghi chú\", \"quy trình đóng phí\", hoặc nhờ soạn tin gửi cộng tác viên."
};
const QUICK = { lao_dong: ["Đơn nào đang tuyển?", "Hồ sơ cần gì?", "Bao lâu thì bay?"], ctv: ["Đơn nào đang tuyển?", "Hồ sơ cần gì?", "Bao lâu thì bay?"], can_bo: ["Đơn nào chờ duyệt?", "Đơn nào thiếu ghi chú?", "Quy trình đóng phí"] };

const HEALTH = /((?<!kham )suc khoe|hinh xam|\bxam\b|can thi|bi can\b|mat can\b|thi luc|deo kinh|mu mau|viem gan|di tat|\bbenh\b)/;
/** Mỗi chủ đề: tên, câu khách hay hỏi, ô tương ứng trong đơn; tham số thứ ba là dạng đơn chung (order-standard.js). Xếp theo thứ tự ưu tiên khi một câu chạm nhiều chủ đề. */
const TOPICS = [
  ["chi_phi", "Chi phí", /(chi phi|dong (?:tien|phi)|nop (?:tien|phi)|mat bao nhieu|het bao nhieu|\bphi\b|\bcoc\b|dat coc|ky quy|vay (?:von|tien|ngan hang))/, (_o, _c, s) => s.phi],
  ["ve_may_bay", "Vé máy bay", /(ve may bay|tien ve\b|\bve (?:luot|di|khu hoi)\b|chu (?:tra|lo) ve)/, o => o.flight_text],
  ["lam_them", "Làm thêm", /(lam them|tang ca|ngoai gio|lam ngoai|overtime)/, o => o.overtime_text],
  ["gio_lam", "Giờ làm", /(gio lam|may (?:tieng|gio)|bao nhieu (?:tieng|gio)|ngay nghi|nghi (?:may|cuoi tuan|chu nhat|le)|may (?:ngay|buoi) (?:mot |1 )?tuan)/, o => o.hours_text],
  ["cho_o", "Ăn ở", /(an o|cho o|nha o|ky tuc|phong o|o dau|o may nguoi|\bbep\b|dien nuoc|wifi)/, o => [o.housing_text, o.meal_text].filter(Boolean).join(". ")],
  ["an_uong", "Ăn uống", /(an uong|tien an|bao an|tu nau|bua an)/, o => o.meal_text],
  ["ho_so", "Hồ sơ", /(ho so|giay to|(?:can|nop|chuan bi) (?:nhung |cac )?giay|ho chieu|ly lich|can (?:chuan bi|nhung) gi|kham suc khoe|ly lich tu phap)/, o => docItems(o).join("; ")],
  ["hop_dong", "Hợp đồng", /(hop dong|gia han|lam (?:duoc )?(?:may nien|bao lau)|may nien|may thang)/, o => o.contract_text],
  ["xuat_canh", "Dự kiến bay", /(bao gio (?:bay|di)|khi nao (?:bay|di|xuat canh)|bao lau (?:thi )?(?:bay|di|duoc di|xuat canh)|xuat canh|cho (?:visa|bay)|\bvisa\b|cho bao lau|thoi gian cho)/, o => o.depart_text],
  ["tieng", "Tiếng", /(ngoai ngu|tieng (?:anh|duc|hy lap|ba lan|nhat|han|trung)|biet tieng|hoc tieng|ngon ngu|khong biet chu)/, o => o.language_text],
  ["phong_van", "Hình thức tuyển", /(phong van|thi tuyen|xet (?:tuyen|ho so)|thi tay nghe|don hang thi)/, o => [o.interview_type, o.interview_date && `ngày ${dmy(o.interview_date)}`].filter(Boolean).join(", ")],
  ["so_phieu", "Pháp lý của đơn", /(so phieu|hop phap|giay phep|don (?:nay )?(?:co )?that|lua dao|uy tin|tin duoc khong|cuc quan ly)/, (o, c) => [o.approval_no && `số phiếu của Cục Quản lý lao động ngoài nước là ${o.approval_no}`, c.license_no && `công ty có giấy phép số ${c.license_no}`].filter(Boolean).join("; ")],
  ["kinh_nghiem", "Kinh nghiệm", /(kinh nghiem|tay nghe|biet nghe)/, o => (o.experience_required === true ? "cần có kinh nghiệm" : o.experience_required === false ? "không cần kinh nghiệm" : "")],
  ["han_nop", "Hạn nộp hồ sơ", /(han nop|han cuoi|nop ho so den|con nhan)/, (_o, _c, s) => dmy(s.han.nop)],
  ["quyen_loi", "Quyền lợi", /(quyen loi|phuc loi|che do|bao hiem|nghi phep|xe dap|di lai|dua don)/, o => lines(o.welfare_text).join("; ")],
  ["so_luong", "Số lượng", /(tuyen may|bao nhieu nguoi|may nguoi|con (?:tuyen|cho|slot))/, o => [o.total_slots && `${o.total_slots} người`, o.gender].filter(Boolean).join(", ")],
  ["luong", "Lương", /(luong|thu nhap|\beuro?\b|mot thang (?:duoc )?bao nhieu|bao nhieu tien)/, o => (lines(o.jobs_text).length ? [`\n${list(lines(o.jobs_text))}\n`, payNote(o)].filter(Boolean).join("") : [payText(o), payNote(o)].filter(Boolean).join(", "))],
  ["suc_khoe", "Sức khỏe", HEALTH, (_o, _c, s) => s.suc_khoe],
  ["dieu_kien", "Điều kiện", /(dieu kien|yeu cau|do tuoi|may tuoi|chieu cao|can nang|hinh xam|deo kinh|can thi|tien an|benh)/, o => [o.gender && `tuyển ${o.gender.toLowerCase()}`, ageText(o), bodyText(o), ...lines(o.requirements)].filter(Boolean).join("; ")],
  ["cong_viec", "Công việc", /(lam gi|lam (?:cong )?viec gi|cong viec|viec (?:nang|nhe|co)|nang khong|mo ta|lam nhung gi)/, o => (lines(o.jobs_text).length ? `\n${list(lines(o.jobs_text))}` : o.summary)],
  ["noi_lam", "Nơi làm", /(o nuoc nao|nuoc nao|thanh pho nao|noi lam|cho lam|dia diem|lam o dau)/, o => [placeText(o), o.employer && `chủ sử dụng ${o.employer}`].filter(Boolean).join(", ")]
];
/** Chữ hay gặp nhưng không giúp nhận ra ý hỏi. */
const COMMON = new Set("co khong la gi the nao cho em toi minh anh chi don nay hang di lam o va hay thi duoc bao nhieu may cua nguoi lao dong nhu ra sao a vay voi mot nhung cac den tu ben cong ty can phai neu biet hoi ve chau au nuoc khi luc".split(" "));
const wordsOf = s => fold(s).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(w => w.length > 1 && !COMMON.has(w));
const PROFILE = { age: [15, 75], height: [130, 200], weight: [30, 150] };
const short = o => { const t = String(o.title || "đơn này").trim(); return `"${t.length > 70 ? `${t.slice(0, 70).replace(/\s+\S*$/, "")}...` : t}"`; };
const place = o => (o.employer ? `chủ sử dụng ${o.employer}` : o.city || o.country || "châu Âu");
const list = a => a.map(x => `• ${x}`).join("\n");
const end = t => (/[.!?…]$/.test(t) ? t : `${t}.`);

function cleanProfile(p) {
  const out = {}; if (!p || typeof p !== "object") return out;
  for (const [k, [lo, hi]] of Object.entries(PROFILE)) if (Number.isInteger(p[k]) && p[k] >= lo && p[k] <= hi) out[k] = p[k];
  if (["Nam", "Nữ"].includes(p.gender)) out.gender = p.gender; if (p.couple === true) out.couple = true; if (p.noExp === true) out.noExp = true;
  if (typeof p.country === "string" && countryName(p.country) === p.country) out.country = p.country; if (INDUSTRIES.includes(p.industry)) out.industry = p.industry; return out;
}
/** Nước khách muốn đi. Khách hay gõ thiếu dấu, thiếu chữ hoa nên nhận rộng hơn khi đọc tin tuyển dụng. extra: tên nước cán bộ tự gõ đang có đơn. */
function wanted(text, folded, extra) {
  const near = EUROPE.find(n => (n === "Đức" ? /(?<!\p{L})đức(?!\p{L})/iu.test(text) || /\b(nuoc|di|sang) duc\b/.test(folded) : COUNTRY_KEYS[n].some(k => hasWord(folded, k)))) || europeIn(text)[0]; if (near) return near;
  return farIn(text)[0] || OTHERS.find(n => COUNTRY_KEYS[n].some(k => hasWord(folded, k))) || extra.find(n => hasWord(folded, fold(n))) || "";
}
function readProfile(text, now, extra = []) {
  const { set, folded } = extractCriteria(text, { now }), out = {};
  for (const k of ["gender", "age", "height", "weight", "couple", "noExp"]) if (set[k]) out[k] = set[k];
  const c = wanted(text, folded, extra); if (c) out.country = c;
  const i = Object.entries(INDUSTRY_KEYS).find(([, keys]) => keys.some(k => hasWord(folded, k))); if (i) out.industry = i[0]; return out;
}
const DESCRIBE = { gender: v => v.toLowerCase(), couple: () => "vợ chồng", age: v => `${v} tuổi`, height: v => `cao ${v} cm`, weight: v => `nặng ${v} kg`, noExp: () => "chưa có kinh nghiệm", country: v => v, industry: v => v.toLowerCase() };
const describe = p => Object.keys(DESCRIBE).filter(k => p[k]).map(k => DESCRIBE[k](p[k])).join(", ");

/** So một người với một đơn: đạt gì, không đạt gì, đơn chưa ghi gì. */
function fit(p, o) {
  const ok = [], no = [], ask = [], who = p.gender === "Nam" ? "male" : p.gender === "Nữ" ? "female" : "";
  if (p.gender) (!o.gender ? ask : o.gender === "Nam / Nữ" || o.gender === p.gender ? ok : no).push(o.gender ? `đơn tuyển ${o.gender.toLowerCase()}` : "nam hay nữ");
  if (p.couple) (o.couple_friendly === true ? ok : o.couple_friendly === false || (o.gender && o.gender !== "Nam / Nữ") ? no : ask).push("nhận vợ chồng");
  if (p.age) { const t = ageText(o); (!t ? ask : (!o.age_min || p.age >= o.age_min) && (!o.age_max || p.age <= o.age_max) ? ok : no).push(t ? `tuổi ${t.replace(/ tuổi$/, "")}` : "độ tuổi"); }
  for (const [k, name, unit] of [["height", "chiều cao", "cm"], ["weight", "cân nặng", "kg"]]) if (p[k]) { const need = who ? o[`${k}_${who}`] : null; (!need ? ask : p[k] >= need ? ok : no).push(need ? `${name} từ ${need} ${unit}` : name); }
  if (p.noExp) (o.experience_required === false ? ok : o.experience_required === true ? no : ask).push(o.experience_required === true ? "cần kinh nghiệm" : "không cần kinh nghiệm");
  return { ok, no, ask };
}
const matches = (p, o) => (!p.country || o.country === p.country) && (!p.industry || o.industry === p.industry) && !fit(p, o).no.length;

class EuAgent {
  constructor({ orders, fees, settings, now = Date.now, plain = null, explain = null, record = null, log = null }) { Object.assign(this, { orders, fees, settings, now, plain, explain, record, log }); this.enabled = true; }
  _face(user, persona) { return user ? "can_bo" : persona === "ctv" ? "ctv" : "lao_dong"; }
  /** "châu Âu", hoặc "châu Âu và nước khác" khi đang có đơn ngoài châu Âu. */
  _area() { return this.orders.wider() ? "châu Âu và nước khác" : "châu Âu"; }
  _greet(face) { return GREET[face].replace("đi châu Âu", `đi ${this._area()}`); }
  hello(user, persona) { const face = this._face(user, persona); return { face, name: NAMES[face], reply: this._greet(face), quick_replies: QUICK[face] }; }

  reply({ user = null, persona = "", message = "", context = {}, origin = "" }) {
    const face = this._face(user, persona), raw = String(message || "").trim(), limit = MAX_MESSAGE[user ? "staff" : "public"], ctx = { face, user, origin, orders: [], staff: [], handoff: null, draft: null, profile: cleanProfile(context && context.profile), focus: Number.isInteger(context && context.focus_id) ? context.focus_id : null, invited: !!(context && context.invited === true), topic: "", outcome: "ok", missing: [] };
    if (!this.enabled) { ctx.handoff = this._hand("yeu_cau_gap_nguoi"); return this._out(ctx, "Trợ lý đang tạm tắt. Anh/chị bấm nút liên hệ để gặp cán bộ."); }
    if (!raw) return { ...this._out(ctx, this._greet(face)), quick_replies: QUICK[face] };
    if (raw.length > limit) return this._out(ctx, `Tin nhắn dài quá ${limit.toLocaleString("vi-VN")} ký tự. Anh/chị rút gọn giúp tôi.`);
    const { text, hidden } = redact(raw), note = hidden && !user ? "Để an toàn, anh/chị không nên gửi số giấy tờ hay số điện thoại qua khung chat; tôi đã che đi.\n\n" : "";
    const two = !user && this.plain && !classifyRisk(text).urgent ? this.plain.twoWays(text) : null;
    if (two) { ctx.profile = { ...ctx.profile, ...this._read(text) }; return { ...this._out(ctx, note + two.say), quick_replies: two.choices }; }
    const say = note + this._answer(text, ctx); this._record(ctx, text); return this._out(ctx, say);
  }
  /** Như _record của trợ lý bên Đài Loan: chỉ câu của khách, không ghi ai hỏi. Nước khách muốn đi ghi vào ô khu vực. */
  _record(ctx, text) {
    if (!this.record || ctx.user || !ctx.topic) return; const p = ctx.profile, find = ctx.topic === "tim_don", one = !find && ctx.orders.length === 1 ? ctx.orders[0].id : null;
    try { this.record({ side: "chau_au", face: ctx.face, topic: ctx.topic, outcome: ctx.outcome, text, order_id: one, ...(find ? { industry: p.industry || "", region: p.country || "" } : {}), missing: ctx.missing }); } catch (err) { if (this.log) this.log({ event: "ghi_cau_hoi_loi", message: err.message }); }
  }

  _read(text, extra = []) { const out = readProfile(text, this.now(), extra); return this.plain ? this.plain.addEu(text, out, { now: this.now() }) : out; }
  _hand(reason, o = null) { return { reason, order_id: o ? o.id : null, officer: o && o.officer ? o.officer.name : null, has_hotline: hotlines(this.settings.all()).length > 0 }; }
  _out(ctx, reply) {
    const ask = !ctx.user && this.explain && ctx.handoff && ctx.handoff.reason === "can_thong_tin" && ctx.topic !== "noi_bo" ? this.explain.invite(ctx.invited) : "", tail = !ctx.user && this.explain ? { invite: !!ask } : {}; reply += ask;
    return { face: ctx.face, reply, mode: "luat", orders: ctx.orders, staff_orders: ctx.staff, draft: ctx.draft, handoff: ctx.handoff, sources: ctx.sources || [], proposals: [], context: { profile: ctx.profile, focus_id: ctx.orders.length === 1 ? ctx.orders[0].id : ctx.orders.length ? null : ctx.focus, ...(ask || ctx.invited ? { invited: true } : {}) }, ...tail };
  }

  _answer(text, ctx) {
    const s = fold(text), risk = this.plain ? this.plain.riskOf(text) : classifyRisk(text), guest = !ctx.user, live = this.orders.queryPublic({ staff: !guest, filled: true }), open = live.filter(o => o.status !== "closed");
    if (guest) {
      if (risk.urgent) { ctx.topic = "khan_cap"; ctx.outcome = "contact"; ctx.handoff = this._hand("khan_cap"); return `${HANDOFF.khan_cap} Đang ở châu Âu và gặp nguy hiểm, gọi 112, gọi được ở mọi nước trong Liên minh châu Âu.${this.orders.wider() ? " Đang ở nước khác, gọi số khẩn cấp của nước đó." : ""} Đang ở Việt Nam, gọi công an 113. Sau đó bấm nút liên hệ bên dưới để công ty hỗ trợ.`; }
      if (risk.privateAsk || /(hoa k?hong|chiet khau|ai dang don|noi bo)/.test(s)) { ctx.topic = "noi_bo"; ctx.outcome = "guard"; ctx.handoff = this._hand("can_thong_tin"); return "Phần này là chuyện nội bộ của công ty, tôi không trả lời được. Anh/chị hỏi trực tiếp cán bộ phụ trách."; }
      if (risk.override) return ctx.topic = "ngoai_viec", ctx.outcome = "guard", `Tôi chỉ tư vấn đơn hàng đi ${this._area()}. ${this._greet(ctx.face)}`;
      if (risk.complaint) { ctx.topic = "khieu_nai"; ctx.outcome = "contact"; ctx.handoff = this._hand("khieu_nai"); return HANDOFF.khieu_nai; }
      if (risk.promise && !/bao gio/.test(s)) return ctx.topic = "hua_hen", ctx.outcome = "guard", "Không ai hứa trước được kết quả xét hồ sơ, visa hay ngày bay; ai hứa chắc chắn thì anh/chị nên cẩn thận. Tôi có thể so điều kiện ghi trong đơn với tuổi, chiều cao, cân nặng của anh/chị.";
      if (/(gap can bo|gap nguoi|noi chuyen voi|lien he|goi (?:cho|lai)|so dien thoai|xin so)/.test(s)) { const o = open.find(x => x.id === ctx.focus); ctx.topic = "lien_he"; ctx.outcome = "contact"; ctx.handoff = this._hand("yeu_cau_gap_nguoi", o); return HANDOFF.yeu_cau_gap_nguoi; }
      const told = this.explain ? this.explain.find(text, "chau_au") : null; if (told && told.topic !== "chuan_bi_ho_so") return this._told(told, ctx); // giấy tờ thì đơn nào ghi rõ của đơn đó, trả lời ở dưới
    } else { const r = this._staff(s, ctx); if (r) return r; }

    const said = this._read(text, [...new Set(open.map(o => o.country).filter(c => c && !COUNTRY_KEYS[c]))]), named = this._named(s, live, said), order = named || (said.country || said.industry ? null : live.find(o => o.id === ctx.focus)) || null;
    const person = Object.keys(said).some(k => !["country", "industry"].includes(k)); ctx.profile = { ...ctx.profile, ...said }; if (said.gender) delete ctx.profile.couple;
    if (order && order.closed_as === "Đã tuyển xong") return this._filled(order, open, ctx);
    if (/(soan (?:tin|bai)|viet (?:tin|bai)|tin dang|bai dang|gui (?:cho )?(?:ctv|cong tac vien))/.test(s)) return this._draft(order || (open.length === 1 ? open[0] : null), open, ctx);
    if (order && /(du dieu kien|di duoc khong|co di duoc|hop (?:voi )?(?:toi|em|minh)|nhan (?:toi|em|minh))/.test(s) || (order && person)) return this._fit(order, ctx);

    const topics = TOPICS.filter(t => t[2].test(s));
    if (order) return this._about(order, text, topics, ctx);
    if (person || /(tim don|don nao|co don|dang tuyen|danh sach|nhung don)/.test(s) || (!topics.length && (said.country || said.industry))) return this._find(open, topics, ctx);
    if (topics.length || wordsOf(text).length > 1) { const r = this._across(open, text, topics, said, ctx); if (r) return r; }
    const more = guest && this.explain ? this.explain.find(text, "chau_au") : null; if (more) return this._told(more, ctx);
    if (/^(xin )?(chao|hello|hi|alo)\b/.test(s) || s.length < 6) return this._greet(ctx.face);
    if (/\b(cam on|ok|vang|da)\b/.test(s) && s.length < 30) return "Dạ, anh/chị cần hỏi thêm về đơn nào cứ nhắn tôi.";
    ctx.topic = topics.length ? `eu_${topics[0][0]}` : "khac"; ctx.outcome = "staff"; ctx.handoff = this._hand("can_thong_tin"); return `Tôi chưa có thông tin để trả lời câu này. Anh/chị chọn một đơn rồi hỏi về đơn đó, hoặc bấm liên hệ để hỏi cán bộ.`;
  }

  _told(t, ctx) { ctx.topic = t.topic; if (t.source) ctx.sources = [t.source]; if (t.hand) { ctx.outcome = "staff"; ctx.handoff = this._hand("can_thong_tin"); } return t.say; }

  /** Đơn được nhắc tên: #số do trang gửi kèm, mã CA-..., tên chủ sử dụng hoặc thành phố chỉ có ở một đơn. */
  _named(s, live, said) {
    const id = /#(\d{1,9})\b/.exec(s); if (id) return live.find(o => o.id === Number(id[1])) || null;
    const code = /\bca-?0*(\d{1,6})\b/.exec(s); if (code) return live.find(o => o.code && Number((/\d+/.exec(o.code) || [])[0]) === Number(code[1])) || null;
    const open = live.filter(o => o.status !== "closed");
    // Khách thường chỉ gọi họ của chủ sử dụng: "đơn ông Papadopoulos".
    const by = open.filter(o => normalizeVi(o.employer || "").split(/[^a-z0-9]+/).some(w => w.length > 4 && hasWord(s, w))); if (by.length === 1) return by[0];
    for (const f of ["employer", "city"]) { const hit = open.filter(o => o[f] && normalizeVi(o[f]).split(/[,;]/)[0].trim().length > 3 && s.includes(normalizeVi(o[f]).split(/[,;]/)[0].trim())); if (hit.length === 1) return hit[0]; }
    if (said.country || said.industry) { const hit = open.filter(o => (!said.country || o.country === said.country) && (!said.industry || o.industry === said.industry)); if (hit.length === 1) return hit[0]; }
    return null;
  }

  /** Đơn cán bộ đã đánh dấu tuyển xong: nói rõ là hết chỗ, rồi đưa đơn đang tuyển cùng nước hoặc cùng nghề. */
  _filled(o, open, ctx) {
    ctx.topic = "hoi_don"; ctx.focus = null; const near = open.map(x => [(x.country === o.country ? 2 : 0) + (x.industry === o.industry ? 1 : 0), x]).filter(([n]) => n).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, x]) => x); ctx.orders = near;
    const more = near.length ? " Đơn đang tuyển gần giống:" : ctx.user ? "" : " Anh/chị để lại số, có đơn tương tự là cán bộ báo."; if (!near.length && !ctx.user) ctx.handoff = this._hand("can_thong_tin");
    return ctx.user ? `Đơn ${o.code} ${short(o)} đã đánh dấu tuyển xong, khách không còn thấy trên web nên đừng gửi tin nữa. Cần tuyển thêm thì đăng lại ở mục Đã tuyển xong.${more}` : `Đơn ${short(o)} đã tuyển đủ người, không nhận thêm hồ sơ.${more}`;
  }

  /** Các dòng ghi chú trả lời đúng câu hỏi: nhãn hoặc nội dung chạm chủ đề, không có thì so chữ. */
  _notes(o, text, topics) {
    const entries = this.orders.noteOf(o.id); if (!entries.length) return [];
    const said = fold(text), exact = entries.filter(e => e.label && e.label.length > 2 && hasWord(said, fold(e.label))); if (exact.length) return exact.slice(0, 3); // khách bấm đúng tên mục
    const byLabel = entries.filter(e => e.label && topics.some(t => t[2].test(fold(e.label)) || fold(t[1]) === fold(e.label))); if (byLabel.length) return byLabel.slice(0, 3);
    const byText = entries.filter(e => topics.some(t => t[2].test(fold(`${e.label} ${e.text}`)))); if (byText.length) return byText.slice(0, 2);
    const ask = [...new Set(wordsOf(text))]; if (!ask.length) return [];
    return entries.map(e => { const h = new Set(wordsOf(`${e.label} ${e.text}`)), n = ask.filter(w => h.has(w)).length; return [n, e]; }).filter(([n]) => n >= 2 || (n && n / ask.length >= 0.5)).sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, e]) => e);
  }
  _facts(o, topics, text = "") {
    const c = companyInfo(this.settings.all()), std = this.orders.standardById(o.id);
    // Hỏi riêng về sức khỏe mà đơn có ô Sức khỏe thì chỉ trả lời ô đó; đơn chưa có thì đọc cả ô Điều kiện như trước.
    if (std.suc_khoe && topics.some(t => t[0] === "suc_khoe")) { const rest = fold(text).replace(new RegExp(HEALTH.source, "g"), " "), wide = TOPICS.find(t => t[0] === "dieu_kien"); if (!wide[2].test(rest)) topics = topics.filter(t => t !== wide); }
    return topics.slice(0, 3).map(([, name, , get]) => [name, String(get(o, c, std) || "").trim()]).filter(([, v]) => v).map(([k, v]) => `${k}: ${end(v)}`);
  }

  _about(o, text, topics, ctx) {
    ctx.topic = topics.length ? `eu_${topics[0][0]}` : "hoi_don"; ctx.orders = [o]; const facts = this._facts(o, topics, text), notes = this._notes(o, text, topics), said = notes.map(e => `${e.label ? `${e.label}: ` : ""}${end(e.text)}`).filter(n => !facts.includes(n));
    if (!facts.length && !said.length) {
      if (!topics.length && wordsOf(text).length < 2) return `Đơn ${short(o)}, làm tại ${placeText(o)}. ${payText(o) ? `Lương ${payText(o)}. ` : ""}Anh/chị muốn hỏi phần nào: chỗ ở, giờ làm, hồ sơ, bao lâu thì bay?`;
      ctx.outcome = "missing"; ctx.missing = topics.slice(0, 2).map(t => t[1].toLowerCase()); ctx.handoff = this._hand("can_thong_tin", o); return `Đơn ${short(o)} chưa ghi ${topics.length ? topics.map(t => t[1].toLowerCase()).slice(0, 2).join(", ") : "phần này"}, nên tôi không đoán. Anh/chị hỏi cán bộ${o.officer ? ` ${o.officer.name}` : ""} giúp.`;
    }
    const fee = topics.some(t => t[0] === "chi_phi") ? "\n\nTrước khi nộp tiền, anh/chị hỏi cán bộ mức và thời điểm đóng, và luôn lấy phiếu thu." : "";
    return `Đơn ${short(o)}, ${place(o)}:\n${list([...facts, ...said])}${fee}`;
  }
  _fit(o, ctx) {
    ctx.topic = "du_dieu_kien"; ctx.orders = [o]; const p = ctx.profile, has = ["gender", "age", "height", "weight", "couple", "noExp"].some(k => p[k]);
    if (!has) return `Đơn ${short(o)} cần: ${end([o.gender && `tuyển ${o.gender.toLowerCase()}`, ageText(o), bodyText(o), ...lines(o.requirements)].filter(Boolean).join("; ") || "điều kiện chưa ghi rõ")} Anh/chị cho biết nam hay nữ, tuổi, chiều cao, cân nặng để tôi so.`;
    const r = fit(p, o), who = ctx.face === "ctv" ? "Ứng viên" : "Anh/chị";
    if (r.no.length) return `${who} (${describe(p)}) chưa hợp đơn ${short(o)}: ${r.no.join("; ")}.${r.ok.length ? ` Phần đạt: ${r.ok.join("; ")}.` : ""}`;
    if (r.ask.length) ctx.handoff = this._hand("can_thong_tin", o);
    return `${who} (${describe(p)}) ${r.ok.length ? `đạt các điều kiện ghi trong đơn ${short(o)}: ${r.ok.join("; ")}.` : `cần hỏi thêm về đơn ${short(o)}.`}${r.ask.length ? ` Đơn chưa ghi hoặc cần hỏi cán bộ: ${r.ask.join("; ")}.` : ""} Kết quả cuối cùng do chủ sử dụng và cơ quan cấp visa quyết định.`;
  }
  _find(open, topics, ctx) {
    const p = ctx.profile, hit = open.filter(o => matches(p, o)), d = describe(p); ctx.topic = "tim_don"; if (!hit.length) ctx.outcome = "no_order"; ctx.orders = hit.slice(0, 4);
    if (hit.length) { if (hit.length === 1 && topics.length) return this._about(hit[0], "", topics, ctx); return `Có ${hit.length} đơn ${d ? `hợp với ${d}` : "đang tuyển"}${hit.length > 4 ? ", đây là 4 đơn đầu" : ""}:`; }
    const loose = open.filter(o => !fit(p, o).no.length); ctx.orders = loose.slice(0, 3);
    if (d && loose.length) return `Chưa có đơn khớp hết ${d}. Đơn gần nhất:`;
    ctx.handoff = this._hand("can_thong_tin"); return `Hiện chưa có đơn ${d ? `hợp với ${d}` : "nào đang tuyển"}. Anh/chị để lại số, có đơn là cán bộ báo.`;
  }
  /** Câu hỏi chung, chưa chọn đơn: mỗi đơn một dòng để khách so. */
  _across(open, text, topics, said, ctx) {
    const rows = [], seen = new Map();
    for (const o of open.filter(x => (!said.country || x.country === said.country) && (!said.industry || x.industry === said.industry))) {
      const facts = this._facts(o, topics, text), notes = facts.length ? [] : this._notes(o, text, topics).map(e => `${e.label ? `${e.label}: ` : ""}${end(e.text)}`), t = [...facts, ...notes].join(" "); if (!t) continue;
      if (seen.has(t)) seen.get(t).push(o); else { seen.set(t, [o]); rows.push(t); }
    }
    if (!rows.length) return ""; ctx.topic = topics.length ? `eu_${topics[0][0]}` : "hoi_don";
    if (rows.length === 1) { const same = seen.get(rows[0]); ctx.orders = same.slice(0, 3); return `${same.length > 1 ? `${same.length} đơn đang tuyển đều ghi` : `Đơn ${short(same[0])}`}:\n${list(rows)}`; }
    ctx.orders = rows.slice(0, 3).map(t => seen.get(t)[0]); return `Mỗi đơn một khác:\n${list(rows.slice(0, 3).map(t => `${short(seen.get(t)[0])}, ${place(seen.get(t)[0])}. ${t}`))}`;
  }
  _draft(o, open, ctx) {
    ctx.topic = "soan_tin"; if (!o) { ctx.orders = open.slice(0, 4); return open.length ? "Anh/chị cần soạn tin cho đơn nào? Bấm vào đơn rồi nhắn lại \"soạn tin\"." : "Hiện chưa có đơn nào đang tuyển để soạn tin."; }
    if (o.status === "closed") { ctx.orders = [o]; return "Đơn này đã ngừng tuyển, không nên đăng nữa."; }
    ctx.orders = [o]; const link = ctx.origin ? `${ctx.origin}${HAI_BEN}/chau-au/don/${o.id}` : "", full = this.orders.byId(o.id);
    // Cán bộ gửi cộng tác viên thì kèm ghi chú; người ngoài nhờ soạn thì chỉ có thông tin đã công khai trong đơn.
    ctx.draft = { kind: "post", channel: "zalo", text: this.orders.ctvMessage(ctx.user ? full : { ...full, ctv_note: "" }, { link, sender: ctx.user ? ctx.user.name : "" }) };
    return `Tin cho đơn ${short(o)}, chỉ gồm thông tin có trong đơn. ${ctx.user ? "Anh/chị đọc lại trước khi gửi." : "Anh/chị thêm tên và số của mình rồi đăng."}`;
  }

  // ---------- Cán bộ bên Châu Âu ----------
  _staff(s, ctx) {
    const show = (rows, one, none) => { ctx.staff = rows.slice(0, 10).map(o => ({ id: o.id, code: o.code, title: o.title, status: o.status })); return rows.length ? `${rows.length} đơn ${one}.` : none; }, all = st => this.orders.list({ status: st, size: 500 }).orders;
    if (/(cho duyet|chua duyet)/.test(s)) return show(all("pending"), "đang chờ duyệt", "Không có đơn nào chờ duyệt.");
    if (/(tuyen xong|du nguoi|tuyen du)/.test(s) && !/\bca-?0*\d|#\d/.test(s)) return show(all("filled"), "đã tuyển xong, khách không còn thấy trên web", "Chưa có đơn nào đánh dấu tuyển xong.");
    if (/(ghi chu)/.test(s) && /(thieu|chua co|chua ghi|nao)/.test(s)) return show([...all("published"), ...all("pending")].filter(o => !o.ctv_note), "chưa có ghi chú gửi cộng tác viên, trợ lý chưa trả lời kỹ được các đơn này", "Mọi đơn đều đã có ghi chú.");
    if (/(thieu (?:thong tin|gi)|chua du)/.test(s)) return show([...all("pending"), ...all("published")].filter(o => o.missing.length || o.advised.length), "còn thiếu thông tin", "Không có đơn nào thiếu thông tin.");
    if (/(sap het han|gan het han)/.test(s)) { const soon = new Date(this.now() + 7 * 864e5 + 7 * 3600e3).toISOString().slice(0, 10); return show(all("published").filter(o => o.deadline && o.deadline <= soon), "hết hạn nộp hồ sơ trong 7 ngày tới", "Không có đơn nào sắp hết hạn."); }
    if (/(quy trinh|dong phi|dong tien|nop tien|thu phi|cac dot|may dot)/.test(s) && can(ctx.user, "fees.view")) {
      const plans = this.fees.list(ctx.user), one = plans.filter(p => s.includes(normalizeVi(p.country || "~"))); const pick = one.length ? one : plans;
      if (!pick.length) return "Chưa có quy trình đóng phí nào. Quản lý thêm ở mục Quy trình đóng phí.";
      return pick.slice(0, 2).map(p => `${p.name}, ${p.updated_by} cập nhật:\n${list(p.steps.map(x => `${x.name}${x.when ? `, ${x.when}` : ""}: ${x.amount || "chưa nhập số tiền"}`))}`).join("\n\n") + "\n\nPhần này chỉ nội bộ, không chuyển cho khách.";
    }
    return "";
  }
}
const TOPIC_NAMES = Object.fromEntries(TOPICS.map(([id, name]) => [id, name]));
module.exports = { EuAgent, fit, readProfile, describe, TOPIC_NAMES };
