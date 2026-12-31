/**
 * Trợ lý của web hai tab hiểu câu nói thường (gõ tắt, không dấu, sai chính tả, số viết bằng chữ, từ ba miền) như ô tìm kiếm của khách:
 * cùng một bộ hiểu câu ở public-hai-ben/hieu-cau.js. Web chính không dùng, trợ lý ở đó giữ cách hiểu cũ.
 * Chỉ thêm điều mà cách hiểu cũ bỏ sót; điều cách cũ đã hiểu thì giữ, để các câu trả lời đang đúng không đổi.
 */
const HIEU = require("../../public-hai-ben/hieu-cau.js");
const { REGIONS, INDUSTRIES } = require("../constants");
const EU = require("../europe/constants");
const { extractCriteria, fold } = require("./nlu");
const { classifyRisk } = require("./guard");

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

/**
 * Việc phải chuyển người thật ngay: thêm vào phần nhận ra sẵn có ở guard.js các cách nói hay gặp về nguy hiểm, kiện cáo, tranh chấp hợp đồng, tiền đã nộp.
 * Câu hỏi thường ("công ty có lừa đảo không", "có bảo hiểm tai nạn không") thì vẫn trả lời như câu hỏi. Chữ đã bỏ dấu nên "chạy" và "cháy" giống nhau, đừng thêm chữ đó một mình.
 */
const DANGER = /(\bbi (?:\w+ ){0,3}danh(?! gia)|\bbi bat (?!buoc|lam|tang|di\b|phai|nop|dong)|\bbi bat$|bi bat giu|lua ban|buon nguoi|tron (?:chu|trai)|ngat xiu|bat tinh|(?:dang|phai) nam vien|mac ket|hoa hoan|khong cho (?:\w+ ){0,2}ve nuoc|(?:khoa|nhot) (?:trai )?(?:cua|trong)|de doa|doa (?:giet|danh)|mat tich|dot tu|giu (?:\w+ )?passport)/;
const DISPUTE = /(khoi kien|luat su|bao cong an|trinh bao|to giac|\b(?:cong ty|can bo|cac (?:anh|chi|ban|nguoi)|ben (?:nay|do|kia)|may nguoi|bon|lu|do) (?:nay |do |la |toan )?lua dao(?! (?:hay )?khong)|vi pham hop dong|tranh chap|(?<!co )bi tru (?:het )?(?:luong|tien)(?!.*khong)|(?:muon|can|gui|xin) phan anh|phan anh (?:ve|can bo|cong ty|viec|thai do)|(?:thu|nop|dong) tien.{0,25}khong (?:co |dua |viet )?(?:phieu|bien lai|hoa don)|(?:nop|dong|coc) (?:tien |du )?roi (?:ma|nhung|sao)|bat (?:\w+ )?(?:nop|dong) (?:phat|them)|boc phot|(?:gui don|bao|kien|to|phan anh) (?:\w+ )?(?:len |ra |toi |voi )?(?:cuc quan ly|so|thanh tra) lao dong|khac (?:han |xa )?(?:voi |so voi )?(?:luc|khi|loi|nhung gi) .{0,12}(?:tu van|quang cao|hua)|khong dung (?:nhu |voi )?(?:hop dong|loi hua|luc tu van|quang cao))/;
function riskOf(message) {
  const s = fold(message).replace(/bao hiem (?:\w+ ){0,2}tai nan(?: lao dong)?/g, "bao hiem"), r = classifyRisk(s); return { ...r, urgent: r.urgent || DANGER.test(s), complaint: r.complaint || DISPUTE.test(s) };
}

module.exports = { riskOf, readTw, addEu, twoWays, otherCountry };
