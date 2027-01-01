/**
 * Một dạng dữ liệu đơn chung cho cả hai bên. Đơn Đài Loan và đơn châu Âu có tên cột, loại tiền khác nhau; bộ lọc, trợ lý, bài đăng đều lấy từ đây
 * nên một ô chỉ có một cách hiểu. Chỉ gồm thông tin được nói với khách: phí nội bộ, nguồn đơn, ghi chú nội bộ không bao giờ nằm trong này.
 * Đơn "đủ thông tin" khi có 7 mục ở SEVEN. Thiếu thì vẫn đăng được, chỉ để cán bộ biết mà bổ sung.
 */
const { isTradeFee, dropTradeFee, normalizeVi } = require("./parser");

/** Khóa của bộ lọc -> tên mục, viết để ghép vào câu "còn thiếu: phí, hạn nộp/lịch thi". */
const SEVEN = { no_country: "nước", no_industry: "nghề", no_salary: "lương", no_fee: "phí", no_age: "tuổi", no_health: "sức khỏe", no_due: "hạn nộp/lịch thi" };
/** Các chip lọc trong danh sách đơn. full: đủ cả 7 mục. */
const INFO_GAPS = { ...Object.fromEntries(Object.entries(SEVEN).map(([k, v]) => [k, `Thiếu ${v}`])), no_fee: "Thiếu phí báo khách", full: "Đủ 7 thông tin" };

const text = v => String(v ?? "").trim(), num = v => (Number.isFinite(v) && v > 0 ? v : null);
/** o: một dòng trong kho đơn, hoặc bản publicView của nó. */
function standardOf(side, o) {
  const eu = side === "chau_au", fee = text(o.fee_text);
  return {
    ten: text(o.title), quoc_gia: eu ? text(o.country) : "Đài Loan", noi_lam: eu ? text(o.city) : text(o.county || o.region), nganh_nghe: text(o.industry), so_luong: num(o.total_slots), gioi_tinh: text(o.gender),
    luong: eu ? { tu: num(o.salary_min), den: num(o.salary_max), tien: o.currency || "EUR", tam_ghi: false, ghi_chu: text(o.salary_note) } : { tu: num(o.base_salary_ntd), den: null, tien: "NTD", tam_ghi: !!o.salary_assumed, ghi_chu: "" },
    phi: isTradeFee(fee) ? "" : fee, tuoi: { tu: num(o.age_min), den: num(o.age_max) }, suc_khoe: dropTradeFee(text(o.health_text)),
    the_trang: { cao_nam: num(o.height_male), cao_nu: num(o.height_female), nang_nam: num(o.weight_male), nang_nu: num(o.weight_female) }, han: { nop: o.deadline || null, thi: o.interview_date || null },
    hop_dong: text(o.contract_text), an_o: [o.housing_text, eu ? o.meal_text : ""].map(text).filter(Boolean).join(". "), tang_ca: text(o.overtime_text), yeu_cau: text(o.requirements), so_phieu: text(o.approval_no)
  };
}
/** Ô phí chỉ ghi tiền ăn, tiền ở bên nước ngoài thì chưa phải là phí đi. */
const onlyLiving = t => { const s = normalizeVi(t); return /^[^a-z0-9]*(?:phi |tien )?(?:an|o|ky tuc|ktx|bua|com|dien nuoc|khau tru)\b/.test(s) && !/xuat canh|di dai loan|dich vu|\bcoc\b|tong (?:phi|chi)|\busd\b|trieu/.test(s); };
/** Các mục còn thiếu. Lương tạm ghi là số của web chứ không phải của tin, nên tính là thiếu. Chiều cao, cân nặng cũng là điều kiện thể trạng nên có là đủ mục sức khỏe. */
function lacksOf(side, o) {
  const s = standardOf(side, o), have = { no_country: s.quoc_gia, no_industry: s.nganh_nghe, no_salary: s.luong.tam_ghi ? "" : s.luong.tu || (side === "chau_au" && /\d[^;,]{0,24}\/\s*giờ/iu.test(s.luong.ghi_chu)), no_fee: s.phi && !onlyLiving(s.phi), no_age: s.tuoi.tu || s.tuoi.den, no_health: s.suc_khoe || Object.values(s.the_trang).some(Boolean), no_due: s.han.nop || s.han.thi };
  return Object.keys(SEVEN).filter(k => !have[k]);
}
/** { n: có mấy mục, of: 7, lacks: khóa các mục thiếu, thieu: tên các mục thiếu }. */
const infoOf = (side, o) => { const lacks = lacksOf(side, o), of = Object.keys(SEVEN).length; return { n: of - lacks.length, of, lacks, thieu: lacks.map(k => SEVEN[k]) }; };

/** Khóa lọc của một đơn: các mục thiếu, hoặc "full" khi đủ cả. */
const infoKeys = (side, o) => { const l = lacksOf(side, o); return l.length ? l : ["full"]; };

/**
 * Số liệu cho trang Tổng quan, tính trên đúng các đơn mà danh sách lọc ra: đơn đang đăng và đơn chờ duyệt để riêng.
 * who: Map mã tài khoản -> tên, chỉ truyền vào khi người xem được phép so các cán bộ với nhau.
 */
function infoStats(side, rows, who = null) {
  const tally = list => { const have = Object.fromEntries(Object.keys(SEVEN).map(k => [k, 0])); let full = 0, sum = 0; for (const o of list) { const lacks = lacksOf(side, o); for (const k of Object.keys(SEVEN)) if (!lacks.includes(k)) have[k]++; if (!lacks.length) full++; sum += Object.keys(SEVEN).length - lacks.length; } return { total: list.length, full, sum, have }; };
  const live = rows.filter(o => o.status === "published"), wait = rows.filter(o => o.status === "pending"), out = { names: SEVEN, published: tally(live), pending: tally(wait) };
  if (who) { const by = new Map(); for (const o of live) { const k = o.officer_id && who.has(o.officer_id) ? o.officer_id : ""; if (!by.has(k)) by.set(k, []); by.get(k).push(o); } out.officers = [...by].map(([id, list]) => { const t = tally(list); return { id: id || "none", name: id ? who.get(id) : "Chưa giao cho ai", total: t.total, full: t.full, percent: Math.round((t.sum / (t.total * Object.keys(SEVEN).length)) * 100) }; }).sort((a, b) => Number(a.id === "none") - Number(b.id === "none") || b.total - a.total); }
  return out;
}

module.exports = { SEVEN, INFO_GAPS, standardOf, lacksOf, infoOf, infoKeys, infoStats };
