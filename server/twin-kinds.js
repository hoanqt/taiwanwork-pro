/**
 * Hai đơn giống nhau thuộc loại nào trong sáu loại (chủ dự án duyệt lần 6 ngày 01/01/2027), dùng cho cả hai bên của web hai tab.
 * Loại chỉ để người duyệt hiểu nhanh và chọn. Luật chặn vẫn là con số phần trăm: từ 95% (SAME) không bao giờ tự đăng, dù thuộc loại nào. Không loại nào được tự xóa, tự gộp hay tự ghi đè.
 */
const { normalizeVi } = require("./parser");
const { companyKey } = require("./dedup");
const { OTHER_INDUSTRY } = require("./constants");

const KINDS = {
  chac: { name: "Trùng chắc chắn", say: "Các ô chính giống nhau, không ô nào lệch." },
  co_the: { name: "Có khả năng trùng", say: "Giống nhiều, nhưng chưa đủ căn cứ để chắc." },
  phien_ban: { name: "Cùng đơn, khác phiên bản", say: "Có thể là một đơn vừa đổi số liệu." },
  cung_cong_ty: { name: "Cùng công ty, khác đơn", say: "Cùng nơi tuyển nhưng việc khác nhau." },
  cung_nganh: { name: "Cùng ngành, khác điều kiện", say: "Cùng loại việc nhưng nơi tuyển hoặc điều kiện khác." },
  chua_du: { name: "Chưa đủ dữ liệu", say: "Một trong hai đơn ghi quá ít để kết luận." }
};
/** Những ô hay đổi khi cùng một đơn được đăng lại với số liệu mới. */
const MOVES = { dai_loan: { total_slots: "số lượng", gender: "giới tính", age_min: "tuổi từ", age_max: "tuổi đến", base_salary_ntd: "lương", deadline: "hạn nộp", interview_date: "ngày phỏng vấn" }, chau_au: { total_slots: "số lượng", gender: "giới tính", age_min: "tuổi từ", age_max: "tuổi đến", salary_min: "lương từ", salary_max: "lương đến", deadline: "hạn nộp", interview_date: "ngày phỏng vấn" } };
const COMMON = new Set("cong viec lam tai va cac cua cho theo khac nguoi lao dong tuyen don hang nha may xuong dai loan nam nu co khong duoc trong ngay gio thang san xuat".split(" "));
const flat = s => normalizeVi(String(s || "")).replace(/[^a-z0-9]+/g, " ").trim(), bag = s => new Set(flat(s).split(" ").filter(w => w.length > 1 && !COMMON.has(w)));
const same3 = (x, y) => (!x || !y ? null : x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x))));
/** Phần chữ chung của tên việc, tính trên bên ghi ngắn hơn: nơi viết dài nơi viết gọn vẫn là một việc. */
function jobLike(a, b) { const x = bag(a), y = bag(b); if (!x.size || !y.size) return null; let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.min(x.size, y.size); }

const FACE = {
  dai_loan: o => ({ firm: companyKey(o.company_name), place: flat(o.county || o.region), trade: o.industry === OTHER_INDUSTRY ? "" : flat(o.industry), pay: o.salary_assumed ? 0 : o.base_salary_ntd, title: String(o.title || "").split(" – ")[0], job: `${String(o.title || "").split(" – ")[0]} ${o.summary || ""}` }),
  chau_au: o => ({ firm: flat(o.employer).replace(/\b(cong ty|cty|tnhh|ltd|sro|doo)\b/g, "").trim(), place: flat(o.city || o.country), trade: flat(o.industry), pay: o.salary_min, title: o.title, job: `${o.title || ""} ${o.jobs_text || ""}` })
};

/**
 * score: điểm giống nhau đã tính sẵn (dedup.js, euSimilarity). exact: trùng khóa nội dung hay nguyên văn tin.
 * Trả về { kind, name, say, changed: ["số lượng", ...] }, hoặc null khi hai đơn không liên quan.
 */
function kindOf(side, a, b, score, { exact = false } = {}) {
  const x = FACE[side](a), y = FACE[side](b), out = (kind, changed = []) => ({ kind, name: KINDS[kind].name, say: KINDS[kind].say, changed });
  const assumed = k => k === "base_salary_ntd" && (a.salary_assumed || b.salary_assumed), changed = Object.entries(MOVES[side]).filter(([k]) => !assumed(k) && a[k] && b[k] && String(a[k]) !== String(b[k])).map(([, n]) => n);
  if (exact) return out("chac"); const firm = same3(x.firm, y.firm), trade = same3(x.trade, y.trade), place = same3(x.place, y.place), ticket = side === "chau_au" || a.approval_no ? same3(flat(a.approval_no), flat(b.approval_no)) : null, job = Math.max(jobLike(x.title, y.title) ?? -1, jobLike(x.job, y.job) ?? -1);
  const known = [firm, trade, place, x.pay && y.pay ? true : null, a.gender && b.gender ? true : null, a.total_slots && b.total_slots ? true : null, a.age_min && b.age_min ? true : null, job >= 0 ? true : null].filter(v => v !== null).length;
  if (known < 4 || (firm === null && !(x.pay && y.pay) && job < 0.5)) return score > 0 || trade || firm ? out("chua_du", changed) : null;
  if (firm === false) return trade || job >= 0.5 ? out("cung_nganh", changed) : null;
  if (score >= 95) return changed.length ? out("phien_ban", changed) : out(firm === null ? "co_the" : "chac");
  if (firm) { if (job >= 0.5 || ticket) return changed.length && place !== false ? out("phien_ban", changed) : out("co_the", changed); return out("cung_cong_ty", changed); }
  if (score >= 80) return out("co_the", changed); return trade || job >= 0.5 ? out("cung_nganh", changed) : null;
}

const line = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max), bare = o => String((o && o.content_key) || "").split("§")[0], CHOSEN = { keep: "Giữ đơn cũ, bỏ đơn trùng", publish: "Đăng thành đơn riêng", edit: "Giữ lại để sửa", save: "Vẫn lưu dù giống đơn đang đăng" };
const exactly = (a, b) => !!bare(a) && bare(a) === bare(b);

/** Sổ kết quả xử lý đơn trùng: ai chọn gì, vì sao, lúc nào. Chỉ thêm, không sửa. Không ghi nguồn đơn. */
class TwinLog {
  constructor({ db, lock, services, now = Date.now }) { Object.assign(this, { db, lock, services, now }); for (const s of Object.values(services)) s.twinLog = this; }
  note(actor, side, a, b, { score = 0, kind = "", action, reason = "" }) { this.db.insert("twin_decisions", { side, order_id: a.id || 0, other_id: b.id || 0, title: line(a.title, 140), score, kind, action, reason: line(reason, 200), user_id: actor?.id || "", user_name: actor?.name || "", at: new Date(this.now()).toISOString() }); }
  /** 50 lần xử lý gần nhất trong 30 ngày. Nguồn đơn đang khóa thì chỉ thấy cặp có đơn của mình. */
  list(side) {
    const s = this.services[side], brief = id => { const o = id ? s.byId(id) : null; return o ? { id: o.id, code: o.code, title: o.title, status: o.status } : null; }, out = [];
    for (const r of this.db.all("SELECT * FROM twin_decisions WHERE side=? AND at>=? ORDER BY id DESC LIMIT 300", side, new Date(this.now() - 30 * 86400e3).toISOString())) {
      if (!this.lock.all() && ![r.order_id, r.other_id].some(id => id && this.lock.sees(side, s.byId(id)))) continue;
      out.push({ id: r.id, at: r.at, by: r.user_name, action: CHOSEN[r.action] || r.action, reason: r.reason, score: r.score, kind: (KINDS[r.kind] || {}).name || "", title: r.title, order: brief(r.order_id), other: brief(r.other_id) }); if (out.length >= 50) break;
    }
    return { items: out };
  }
}

module.exports = { KINDS, kindOf, exactly, TwinLog };
