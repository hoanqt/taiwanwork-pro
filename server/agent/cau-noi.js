/**
 * Trợ lý của web hai tab hiểu câu nói thường (gõ tắt, không dấu, sai chính tả, số viết bằng chữ, từ ba miền) như ô tìm kiếm của khách:
 * cùng một bộ hiểu câu ở public-hai-ben/hieu-cau.js. Web chính không dùng, trợ lý ở đó giữ cách hiểu cũ.
 * Chỉ thêm điều mà cách hiểu cũ bỏ sót; điều cách cũ đã hiểu thì giữ, để các câu trả lời đang đúng không đổi.
 */
const HIEU = require("../../public-hai-ben/hieu-cau.js");
const { REGIONS, INDUSTRIES } = require("../constants");
const EU = require("../europe/constants");
const { extractCriteria } = require("./nlu");

const AI = { who: "gender", age: "age", height: "height", weight: "weight", noExp: "noExp", tattoo: "tattoo", returnee: "returnee" };
const table = (eu, now, rate) => ({ ...(eu ? { eu: true, nuoc: EU.COUNTRIES, nganh: EU.INDUSTRIES } : { mien: REGIONS, nganh: INDUSTRIES }), rate, nam: new Date(now + 7 * 3600e3).getUTCFullYear() });
const people = (u, set) => { for (const [from, to] of Object.entries(AI)) if (u.ai[from] && set[to] === undefined) set[to] = u.ai[from]; if (u.ai.who && set.couple) delete set.gender; };

/** Thay cho extractCriteria của trợ lý bên Đài Loan. */
function readTw(message, opt = {}) {
  const now = opt.now || Date.now(), out = extractCriteria(message, opt), u = HIEU.hieu(message, table(false, now, opt.rate || 800)); if (!u) return out;
  const s = out.set, l = u.loc; people(u, s);
  if (l.region && !s.region && !s.county) { s.region = l.region; if (l.county) s.county = l.county; }
  if (l.industry && !s.industry && !u.hoi) s.industry = l.industry; if (u.hoi) delete s.industry;
  if (l.pay && !s.minBaseSalary && !s.minTotalIncome) s[l.pay >= 36000 ? "minTotalIncome" : "minBaseSalary"] = l.pay;
  if (l.sort && !s.sort) s.sort = l.sort === "ot" ? "ot_desc" : "base_desc"; if (l.lowFee) s.lowFee = true; if (l.fastFlight) s.fastFlight = true;
  out.clear = out.clear.filter(k => !(k in s)); return out;
}
/** Điều kiện thêm cho trợ lý bên Châu Âu, xem readProfile ở server/europe/agent.js. */
function addEu(message, out, { now = Date.now() } = {}) {
  const u = HIEU.hieu(message, table(true, now, 0)); if (!u) return out;
  const s = { ...out }; people(u, s); delete s.tattoo; delete s.returnee; if (u.loc.country && !s.country) s.country = u.loc.country; if (u.loc.industry && !s.industry && !u.hoi) s.industry = u.loc.industry; if (u.hoi) { delete s.industry; delete s.country; } return s;
}
/** Chữ có hai nghĩa thì hỏi lại đúng một câu: { say, choices }. */
const twoWays = message => { const h = HIEU.haiNghia(message); return h ? { say: h.cau, choices: h.chon.map(([label]) => label) } : null; };
/** Câu nói tới một nước không thuộc trợ lý bên Đài Loan. */
const otherCountry = message => { const u = HIEU.hieu(message, table(false, Date.now(), 800)); return u && !u.hoi ? u.sang : ""; };

module.exports = { readTw, addEu, twoWays, otherCountry };
