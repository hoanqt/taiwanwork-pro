/**
 * Đọc hồ sơ ứng viên (Word, PDF, ảnh) ra vài điều cần để so với đơn: tuổi, nam hay nữ, chiều cao, cân nặng, nghề đã làm, số năm kinh nghiệm.
 * Chỉ trả về đúng các điều đó cho người vừa thả tệp xem và sửa lại. Không đọc tên, số điện thoại, số giấy tờ, địa chỉ; không ghi gì vào cơ sở dữ liệu hay nhật ký.
 * Hồ sơ không ghi thì để trống, không đoán.
 */
const { normalizeVi, INDUSTRY_KEYS: TW, hasWord } = require("./parser");
const { INDUSTRY_KEYS: EU } = require("./europe/constants");
const { extractCriteria } = require("./agent/nlu");

/** Hồ sơ viết tiếng Anh: đổi tên nghề ra chữ mà danh mục ngành đã biết. */
const ENGLISH = [[/\bweld/, "tho han"], [/\b(?:sewing|garment|tailor)/, "may mac"], [/\b(?:farm|harvest|greenhouse)/, "nong nghiep"], [/\bconstruction|\bmason|\bformwork/, "xay dung"], [/\bdriver\b/, "lai xe"], [/\b(?:cook|chef|kitchen)\b/, "nau an nha hang"], [/\belectronic/, "dien tu"], [/\bcaregiver|\bnursing/, "cham soc nguoi gia"], [/\bfactory\b/, "nha may cong xuong"], [/\bfood processing/, "thuc pham"]];
const flat = s => normalizeVi(String(s || "").normalize("NFC")).replace(/[\t|]+/g, " ").replace(/\s+/g, " ").trim(), within = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const FAMILY = /^(?:bo|me|cha|vo|chong|con|anh|chi|em|ong|ba|father|mother|wife|husband|son|daughter|brother|sister)\b/, SECTION = /kinh nghiem|qua trinh (?:lam viec|cong tac)|cong viec (?:da|tung) lam|lich su lam viec|work(?:ing)? (?:experience|history)|employment|experience/, NEXT = /^(?:hoc van|trinh do|trinh do hoc van|qua trinh hoc tap|education|gia dinh|quan he gia dinh|thong tin gia dinh|family|ky nang|skills?|ngoai ngu|language|so thich|hobb|nguoi lien he|chu ky|cam ket|suc khoe|muc tieu)\b/;
/** Giá trị nằm sau tên mục, cùng dòng hay dòng kế tiếp: hồ sơ hay viết trong bảng, mỗi ô một dòng. */
function after(rows, label, value) {
  for (let i = 0; i < rows.length; i++) { const m = label.exec(rows[i]); if (!m || (FAMILY.test(rows[i]) && m.index > 0)) continue; const rest = rows[i].slice(m.index + m[0].length), hit = value.exec(rest) || (rest.replace(/[^\p{L}\p{N}]/gu, "").length < 3 && rows[i + 1] ? value.exec(rows[i + 1]) : null); if (hit) return hit; }
  return null;
}
const DATE = /(?:(\d{1,2})\s*[/.\- ]\s*(\d{1,2})\s*[/.\- ]\s*((?:19|20)\d{2}))|((?:19|20)\d{2})(?:\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{1,2}))?|ngay (\d{1,2}) thang (\d{1,2}) nien ((?:19|20)\d{2})/;
function ageOf(rows, now) {
  const today = new Date(now + 7 * 3600e3), y = today.getUTCFullYear(), md = (today.getUTCMonth() + 1) * 100 + today.getUTCDate();
  const b = after(rows, /(?:ngay(?: thang)?(?: nien)? sinh|ngay thang nam sinh|sinh ngay|nien sinh|sinh nien|date of birth|birth ?date|birthday|\bdob\b|born)/, DATE);
  if (b) { const year = Number(b[3] || b[4] || b[9]), month = Number(b[2] || b[5] || b[8] || 0), day = Number(b[1] || b[6] || b[7] || 0), age = within(y - year - (month && month * 100 + day > md ? 1 : 0), 15, 75); if (age) return { age, born: year }; }
  const a = after(rows, /(?:\btuoi\b|\bage\b)\s*[:\-]?/, /^\W*(\d{2})(?!\d)/) || rows.filter(r => !FAMILY.test(r)).map(r => /(?<!\d)(\d{2}) tuoi\b/.exec(r)).find(Boolean); return { age: a ? within(Number(a[1]), 15, 75) : null, born: null };
}
const tall = m => { if (!m) return null; const v = m[1] ? Number(m[1]) * 100 + Number(String(m[2]).padEnd(2, "0")) : Number(m[3]); return within(v, 130, 210); };
const TALL = /(1|2)\s*(?:m|[.,])\s*(\d{1,2})(?!\d)|(?<!\d)(1\d{2}|20\d)(?!\d)/, KG = /(?<!\d)(\d{2,3})(?:[.,]\d)?(?!\d)/;

/** Số năm kinh nghiệm: hồ sơ ghi thẳng thì lấy số đó, không thì cộng các khoảng thời gian trong phần kinh nghiệm. */
function yearsOf(rows, work, now) {
  const all = rows.join(" \n "); if (/(?:chua (?:co|tung)|khong co) kinh nghiem|\bno (?:work )?experience\b/.test(all)) return { years: 0, how: "Hồ sơ ghi chưa có kinh nghiệm" };
  const said = /(\d{1,2})\s*(?:nien|years?)(?: (?:lam|kinh nghiem|of experience|experience))/.exec(all) || /(?:kinh nghiem|experience)[^\d\n]{0,20}(\d{1,2})\s*(?:nien|years?)/.exec(all); if (said) return { years: within(Number(said[1]), 0, 50), how: "Hồ sơ ghi thẳng số năm" };
  const end = new Date(now), nowM = end.getUTCFullYear() * 12 + end.getUTCMonth(), spans = [];
  for (const r of work) for (const m of r.matchAll(/(?:(\d{1,2})\s*[/.\-]\s*)?((?:19|20)\d{2})\s*(?:[-–~]|den|toi|to|until)\s*(?:thang )?(?:(?:(\d{1,2})\s*[/.\-]\s*)?((?:19|20)\d{2})|(nay|hien tai|present|now))/g)) { const a = Number(m[2]) * 12 + (m[1] ? Number(m[1]) - 1 : 0), b = m[5] ? nowM : Number(m[4]) * 12 + (m[3] ? Number(m[3]) - 1 : 0); if (b > a && b - a < 600 && b <= nowM + 1) spans.push([a, b]); }
  spans.sort((x, y) => x[0] - y[0]); let total = 0, last = 0; for (const [a, b] of spans) { total += Math.max(0, b - Math.max(a, last)); last = Math.max(last, b); } return spans.length ? { years: Math.round(total / 12), how: "Cộng các khoảng thời gian làm việc" } : { years: null, how: "" };
}

/**
 * Trả về { age, born, gender, height, weight, trades: { dai_loan: [], chau_au: [] }, work: [dòng nói về việc đã làm], years, years_how, returnee, tattoo, couple, missing: [tên điều chưa thấy] }.
 */
function readCv(text, { now = Date.now() } = {}) {
  const raw = String(text || "").normalize("NFC").replace(/năm/giu, "nien").split(/[\n\f]/).flatMap(l => l.split("\t")).map(l => l.trim()).filter(Boolean), rows = raw.map(flat);
  const sex = after(rows, /(?:gioi tinh|\bsex\b|\bgender\b|\bphai\b)\s*[:\-]?/, /\b(nam|nu|male|female)\b/), gender = sex ? (/^(?:nam|male)$/.test(sex[1]) ? "Nam" : "Nữ") : null;
  const height = tall(after(rows, /(?:chieu cao|\bcao\b|\bheight\b)\s*(?:\((?:cm|m)\))?\s*[:\-]?/, TALL)), kg = after(rows, /(?:can nang|\bnang\b|\bweight\b)\s*(?:\(kg\))?\s*[:\-]?/, KG), weight = kg ? within(Number(kg[1]), 30, 150) : null;
  const at = rows.findIndex(r => SECTION.test(r) && r.length < 70), stop = at < 0 ? -1 : rows.findIndex((r, i) => i > at && NEXT.test(r) && r.length < 60), part = at < 0 ? [] : rows.slice(at, stop < 0 ? undefined : stop), extra = rows.filter(r => /(?:vi tri|cong viec|nghe nghiep|chuc vu|position|job title|occupation)\s*[:\-]/.test(r)), work = [...part, ...extra.filter(r => !part.includes(r))], said = work.length ? work : rows.filter(r => !NEXT.test(r));
  const english = r => ENGLISH.reduce((t, [re, to]) => (re.test(r) ? `${t} ${to}` : t), r), told = said.map(english);
  const trade = keys => [...new Set(keys.map(([name, list]) => [name, told.filter(r => list.some(k => hasWord(r, k))).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([name]) => name))].filter((n, i, a) => n !== "Công xưởng" || a.length === 1).slice(0, 3), all = rows.join(" \n "), { age, born } = ageOf(rows, now), { years, how } = yearsOf(rows, work, now);
  const out = { age, born, gender, height, weight, trades: { dai_loan: trade(TW), chau_au: trade(Object.entries(EU)) }, years, years_how: how, returnee: /(?:tung|da) (?:di|lam viec|lam) (?:o |tai )?dai loan|dai loan ve nuoc|ve nuoc tu dai loan/.test(all) || part.some(r => /\b(?:dai loan|taiwan)\b/.test(r)), tattoo: /(?:hinh xam|xam hinh|tattoo)\s*[:\-]?\s*(?:co|yes)\b/.test(all) || null };
  // Đoạn ngắn tự giới thiệu, không có tên mục: đọc theo cách trợ lý hiểu câu nói thường.
  if (rows.length <= 6 && rows.join(" ").length < 500) { const { set } = extractCriteria(String(text), { now }); for (const k of ["age", "gender", "height", "weight"]) if (!out[k] && set[k]) out[k] = set[k]; if (out.years === null && set.noExp) out.years = 0; }
  return { ...out, missing: [[out.age, "tuổi"], [out.gender, "nam hay nữ"], [out.height, "chiều cao"], [out.weight, "cân nặng"], [out.trades.dai_loan.length || out.trades.chau_au.length, "nghề đã làm"], [out.years !== null, "số năm kinh nghiệm"]].filter(([v]) => !v).map(([, n]) => n) };
}

module.exports = { readCv };
