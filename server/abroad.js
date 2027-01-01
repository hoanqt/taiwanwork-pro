/**
 * Đơn châu Âu, nước khác nằm nhầm ở tab Đài Loan của web hai tab (chủ dự án yêu cầu 19:36 ngày 01/01/2027): nhận ra đơn đi nước nào, chặn đăng ở tab Đài Loan, chuyển sang bên Châu Âu.
 * Chỉ nói "đơn nước khác" khi tin ghi rõ. Tin có dấu hiệu Đài Loan (tên huyện, Đài tệ, chữ "Đài Loan") thì luôn là đơn Đài Loan, kể cả khi có nhắc nước khác: "chủ Nhật Bản", "công ty Đức Xương", "ưu tiên người từng đi Hàn".
 */
const { AppError } = require("./errors");
const { normalizeVi, hasWord, COUNTY_KEYS } = require("./parser");
const { EUROPE, OTHERS, COUNTRY_KEYS } = require("./europe/constants");
const { flat, notPast, citiesIn, countryIn, isTaiwan, ACCENTED, FAR, OWNER } = require("./europe/where");

const NAMES = [...EUROPE, ...OTHERS];
/** Tên một chữ hay nằm trong tên công ty, tên người, tên xã: "Đức Xương", "Anh Tuấn", "Mỹ Đình". Chữ viết hoa đứng ngay sau thì không phải tên nước. */
const SHORT = new Set(["Đức", "Séc", "Ý", "Pháp", "Bỉ", "Áo", "Nga", "Anh", "Síp", "Úc", "Mỹ", "Lào"]);
/** Chữ đứng ngay trước tên nước cho biết đó là nơi đi làm. */
const GOING = /(?<!\p{L})(?:đi|sang|tại|nước|quốc gia|thị trường|xklđ|đơn|đơn hàng|địa điểm|địa điểm làm việc|nơi làm|nơi làm việc|làm việc ở|di|tai|nuoc|quoc gia|thi truong|xkld|don|don hang|dia diem|dia diem lam viec|noi lam|noi lam viec|lam viec o)\s*[:：\-–]?\s*(?:chlb\s+|cộng hòa\s+(?:liên bang\s+)?|cong hoa\s+(?:lien bang\s+)?)?$/iu;
const INSIDE = /^(?:đi|sang|tại|nước|thị trường|xklđ|đơn|di|sang|tai|nuoc)\s/iu;
const START = /(?:^|\n)[^\p{L}\n]*$/u, AFTER = /^\s*(?:$|[\n,.;:()\-–|/!]|tuyển|TUYỂN|Tuyển|cần|CẦN|Cần|tuyen|can )/u;
/** Tiền các nước khác. Không tính đô la Mỹ vì phí đơn Đài Loan cũng hay ghi bằng USD. */
const MONEY = /(\d[\d.,]*)\s*(€|euros?|eur|pln|zloty|huf|forints?|ron|lei|czk|koruna|gbp|bang anh|chf|sek|nok|dkk|rsd|yen|jpy|man yen|van yen|won|krw|aud|nzd|cad|sgd|hkd|aed|dirhams?|qar|kwd|riyals?|ringgit|myr|baht|thb|shekels?)(?![a-z])|€\s*\d/g;
const HOME = /(?<![a-z])(?:dai loan|taiwan|dai te|ntd|nt\$|twd)(?![a-z])|台灣|臺灣/g;

/** Mọi chỗ tên nước này xuất hiện trong chữ. */
function spots(name, t, f) {
  const out = [], own = ACCENTED[name] || FAR[name];
  if (own) for (const m of t.matchAll(new RegExp(own.source, [...new Set(`${own.flags}g`)].join("")))) out.push([m.index, m[0]]);
  for (const k of COUNTRY_KEYS[name] || []) for (const m of f.matchAll(new RegExp(`(?<![a-z0-9])${k}(?![a-z0-9])`, "g"))) {
    const said = t.slice(m.index, m.index + k.length); if (k.length < 5 && /[^\u0000-\u007f]/.test(said)) continue; out.push([m.index, said]); // "được", "đúc", "tiếp" viết có dấu thì không phải Đức, Tiệp
  }
  return out.sort((a, b) => a[0] - b[0]);
}
/** Nước mà tin nói rõ là nơi đi làm. sure: ngay sau "đi", "tại", "đơn hàng"...; không thì chỉ là tên nước đứng đầu dòng. */
function named(text) {
  const t = notPast(text).normalize("NFC"), f = flat(t); let first = null;
  for (const name of NAMES) for (const [at, said] of spots(name, t, f)) {
    const before = t.slice(Math.max(0, at - 40), at), after = t.slice(at + said.length, at + said.length + 24); if (OWNER.test(before)) continue;
    if (SHORT.has(name) && (/^[^\S\n]+\p{Lu}\p{Ll}/u.test(after) || (/[^\u0000-\u007f]/.test(said) && !/\p{Lu}\p{L}*$/u.test(said)))) continue; // "đi ý thức tốt"
    const sure = GOING.test(before) || INSIDE.test(said); if (!sure && !(START.test(before) && AFTER.test(after))) continue;
    if (!first || (sure && !first.sure) || (sure === first.sure && at < first.at)) first = { country: name, sure, at };
  }
  return first;
}
/** Tin có nói là đơn Đài Loan không: tên huyện, tiền Đài, chữ "Đài Loan". "Chủ Đài Loan", "từng đi Đài Loan" thì không tính. */
function saysTaiwan(text) {
  const t = notPast(text), f = flat(t); for (const m of f.matchAll(HOME)) if (!OWNER.test(t.slice(Math.max(0, m.index - 40), m.index))) return true;
  // "Đài Trung", "Đài Nam" không kèm chữ TP thì COUNTY_KEYS không tính; viết không dấu thì "dai nam" có thể là "đại nam" nên chỉ nhận khi cả chỗ đó không có dấu.
  for (const m of f.matchAll(/(?<![a-z0-9])dai (?:trung|nam|bac|dong)(?![a-z0-9])/g)) { const said = t.slice(m.index, m.index + m[0].length); if (/^đài /iu.test(said) || said === m[0]) return true; }
  const n = normalizeVi(t); return COUNTY_KEYS.some(([, keys]) => keys.some(k => (/[^\u0000-\u007f]/.test(k) ? t.includes(k) : hasWord(n, k))));
}
function paidIn(text) {
  const t = String(text), f = flat(t);
  for (const m of f.matchAll(MONEY)) {
    if (!m[2] || m[2] === "€") return true; const n = Number(m[1].replace(/\D/g, "")), word = t.slice(m.index + m[0].length - m[2].length, m.index + m[0].length), after = t.slice(m.index + m[0].length);
    if (/^yen$/.test(m[2]) && (n < 700 || (/^Y/.test(word) && /^\s+\p{Lu}/u.test(after)))) continue; // "số 12 Yên Hòa"
    if (n >= 3) return true;
  }
  return false;
}

/**
 * Đơn này đi nước nào. Trả về "" nếu là đơn Đài Loan hay không đủ căn cứ, tên nước nếu tin ghi rõ, "nước khác" nếu chỉ thấy trả lương bằng tiền nước khác.
 * Cán bộ thấy web nhận nhầm thì ghi chữ "Đài Loan" vào tên đơn hay nơi làm là đăng được.
 */
function abroadOf(o) {
  const head = [o.title, o.location_detail].filter(Boolean).join("\n"); if (saysTaiwan(head)) return "";
  const top = named(head); if (top && top.sure) return top.country;
  const all = [o.title, o.company_name, o.location_detail, o.summary, o.requirements, o.raw_text].filter(Boolean).join("\n"); if (saysTaiwan(all)) return "";
  const any = named(all), held = !!(o.county || o.region); if (any && (any.sure || !held)) return any.country;
  const city = held ? "" : citiesIn(all)[0], from = city ? countryIn(city)[0] : ""; if (city && from && new RegExp(`(?:tại|ở|địa điểm|nơi làm(?: việc)?|tai|dia diem|noi lam(?: viec)?)\\s*[:：]?\\s*(?:thành phố\\s+|tp\\.?\\s*)?${city}`, "iu").test(all)) return from;
  return paidIn([o.total_income_text, all].filter(Boolean).join("\n")) ? "nước khác" : "";
}
const going = c => (c === "nước khác" ? "Đơn này trả lương bằng tiền nước khác, không phải đơn Đài Loan" : `Đơn này đi ${c}`);
/** Câu ghi vào lý do chờ duyệt của đơn. */
const DOUBT = /^Đơn đi .+, không đăng ở tab Đài Loan$/, doubt = c => `Đơn đi ${c}, không đăng ở tab Đài Loan`;
const blocked = c => new AppError(422, `${going(c)}, nên không đăng được ở tab Đài Loan. Bấm Chuyển sang bên Châu Âu, nước khác để đăng ở tab đó. Nếu web nhận nhầm, hãy ghi chữ "Đài Loan" vào ô Nơi làm việc rồi đăng lại.`, "ABROAD", { country: c });

/**
 * Chiều ngược lại (chủ dự án yêu cầu 20:15 ngày 01/01/2027): đơn Đài Loan nằm ở bên Châu Âu, nước khác thì không đăng được ở đó. Chỉ nói là đơn Đài Loan khi tin ghi rõ.
 * Ô Nước làm việc không tính, vì bên đó bắt buộc chọn một nước. Tên đơn, nơi làm ghi rõ nước khác thì là đơn nước khác, kể cả khi tin có nhắc Đài Loan.
 */
function isHome(o) {
  const head = [o.title, o.city].filter(Boolean).join("\n"), top = named(head); if ((top && top.sure) || citiesIn(head).length) return false; if (saysTaiwan(head)) return true;
  const all = [o.title, o.employer, o.city, o.summary, o.jobs_text, o.requirements, o.raw_text].filter(Boolean).join("\n"); return isTaiwan(all) && !named(all);
}
const homeBlocked = () => new AppError(422, "Đây là đơn Đài Loan nên không đăng được ở bên Châu Âu, nước khác. Hãy sang bên Đài Loan rồi lấy đơn này ở đó. Nếu web nhận nhầm, hãy ghi tên nước làm việc vào ô Thành phố rồi đăng lại.", "HOME");

module.exports = { abroadOf, going, doubt, DOUBT, blocked, isHome, homeBlocked };
