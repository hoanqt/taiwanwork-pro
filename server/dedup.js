const crypto = require("crypto");
const { normalizeVi, stripContacts } = require("./parser");
const { OTHER_INDUSTRY } = require("./constants");

const squash = s => normalizeVi(s).replace(/[^\p{L}\p{N}]+/gu, "");
const companyKey = s => normalizeVi(s).replace(/[（(][^）)]*[）)]/g, " ").replace(/\b(cong ty|cty|tnhh|co phan|nha may|xuong|tap doan)\b/g, " ").replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Khóa trùng chính xác. Có nhà máy và lương thì so các trường chính;
 * thiếu một trong hai thì so nguyên văn nội dung để không loại nhầm đơn khác. Tin không đọc ra được công việc thì so cả tin gốc,
 * vì tên đơn lúc đó chỉ là tên chung như "Công nhân nhà máy – Đài Trung".
 * Khác lương, nơi làm, giới tính, số lượng, tuổi, hạn hoặc mã đơn => khóa khác nhau.
 */
function contentKey(o) {
  if (o.salary_assumed) o = { ...o, base_salary_ntd: null }; // lương tạm ghi không phải lương trong tin nên không dùng để so trùng
  const basis = o.company_name && o.base_salary_ntd
    ? ["f", o.code_auto ? "" : squash(o.code || ""), companyKey(o.company_name), squash(o.county || o.region || ""), squash(o.industry === OTHER_INDUSTRY ? "" : o.industry || ""),
      o.gender || "", o.total_slots || "", o.base_salary_ntd, o.age_min || "", o.age_max || "", o.deadline || "", o.interview_date || "",
      squash(o.approval_no || "")].join("|")
    : ["t", companyKey(o.company_name), o.summary ? "" : squash(stripContacts(o.raw_text)), squash(`${o.title} ${o.summary} ${o.location_detail || ""} ${o.base_salary_ntd || ""} ${o.total_slots || ""} ${o.gender || ""} ${o.fee_text || ""} ${o.deadline || ""}`)].join("|");
  return crypto.createHash("sha256").update(basis).digest("hex");
}

const STOP = new Set("cong ty nha may xuong don hang dai loan tuyen dung lam viec tai khu luong co ban thang tang ca gio ngay tuoi cho va khong duoc phi an o te nam nu nguoi".split(" "));
const words = t => new Set(normalizeVi(t).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2 && !STOP.has(w)));
function overlap(a, b) {
  if (!a.size || !b.size) return null;
  let n = 0; for (const w of a) if (b.has(w)) n++;
  return n / (a.size + b.size - n);
}

/** Điểm giống nhau 0–100. Trường mà một bên không ghi thì bỏ qua, không tính là giống. */
function similarity(a, b) {
  const parts = [];
  const add = (weight, score) => { if (score !== null) parts.push([weight, score]); };
  const ca = companyKey(a.company_name), cb = companyKey(b.company_name);
  add(35, ca && cb ? (ca === cb ? 1 : (Math.min(ca.length, cb.length) >= 5 && (ca.includes(cb) || cb.includes(ca)) ? 0.9 : 0)) : null);
  add(15, a.county && b.county ? Number(a.county === b.county) : a.region && b.region ? Number(a.region === b.region) * 0.8 : null);
  const trade = o => (o.industry === OTHER_INDUSTRY ? null : o.industry), pay = o => (o.salary_assumed ? null : o.base_salary_ntd);
  add(10, trade(a) && trade(b) ? Number(trade(a) === trade(b)) : null);
  add(10, a.gender && b.gender ? (a.gender === b.gender ? 1 : 0) : null);
  add(15, pay(a) && pay(b) ? Number(pay(a) === pay(b)) : null);
  add(20, overlap(words(`${a.title} ${a.summary}`), words(`${b.title} ${b.summary}`)));
  const total = parts.reduce((s, [w]) => s + w, 0);
  if (total < 45) return 0;
  // Số lượng, tuổi, hạn không tính điểm vì hai người đăng cùng một đơn hay ghi lệch nhau; nhưng đã lệch thì không gọi là giống hệt 100%.
  const off = ["total_slots", "age_min", "age_max", "deadline"].some(k => a[k] && b[k] && String(a[k]) !== String(b[k]));
  return Math.min(off ? 99 : 100, Math.round(parts.reduce((s, [w, v]) => s + w * v, 0) / total * 100));
}

module.exports = { contentKey, similarity, companyKey };
