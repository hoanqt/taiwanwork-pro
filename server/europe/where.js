/**
 * Tin tuyển dụng đi nước nào, làm ở đâu. Nước châu Âu luôn được xét trước; nước khác (Nhật Bản, Úc, Canada...) chỉ nhận khi tin không nói tới nước châu Âu nào,
 * vì tin châu Âu hay có câu "ưu tiên người từng đi Hàn Quốc", "nhà máy của Nhật Bản".
 */
const { normalizeVi, hasWord } = require("../parser");
const { COUNTRY_KEYS, CITY_KEYS, OTHERS, EUROPE, inEurope } = require("./constants");

/** Bỏ dấu mà giữ nguyên độ dài, để vị trí tìm được trong bản không dấu cũng là vị trí trong tin gốc. "3 năm" không được đọc thành "3 nam". */
const flat = s => String(s).replace(/(?<!\p{L})năm(?!\p{L})/giu, "nxm").replace(/[\s\S]/g, c => { const n = normalizeVi(c); return n.length === 1 ? n : " "; });
const plainText = t => !/[\u0300-\u036fđĐ]/.test(t.normalize("NFD"));

/** Chữ đứng ngay trước tên nước, cả kiểu viết thường, viết hoa đầu câu và viết hoa hết. */
const LEAD = list => `(?:${list.flatMap(w => [w, w.charAt(0).toUpperCase() + w.slice(1), w.toUpperCase()]).join("|")})`;
const GO = LEAD(["đi", "sang", "tại", "ở", "nước", "thị trường", "xklđ"]);

/** Tên nước châu Âu trùng với chữ thường thì phải xét cả dấu, chữ hoa và chữ đứng trước. */
const ACCENTED = {
  "Đức": /(?<!đạo |\p{L})(?:ĐỨC|Đức)(?!\p{L})/u, "Séc": /(?<!\p{L})(?:SÉC|Séc)(?!\p{L})/u, "Ý": /(?<!\p{L})(?:nước|đi|tại|sang|ở)\s+Ý(?!\p{L})/iu, "Pháp": /(?<!(?:tư|hợp|luật|biện|phương|giải) |\p{L})(?:PHÁP|Pháp)(?!\p{L}| lý| luật)/u, "Bỉ": /(?<!\p{L})(?:BỈ|Bỉ)(?!\p{L})/u, "Síp": /(?<!\p{L})(?:SÍP|Síp)(?!\p{L})/u,
  Nga: /(?<!\p{L})(?:nước|đi|tại|sang|ở|thị trường|liên bang|LB)\s+Nga(?!\p{L})|^[^\p{L}]*NGA(?!\p{L})/imu, "Áo": /(?<!\p{L})(?:nước|đi|tại|sang|ở)\s+Áo(?!\p{L})/iu,
  Anh: new RegExp(`(?<!\\p{L})(?:${GO}\\s+(?:Anh(?!\\p{L}|\\s+\\p{Lu})|ANH(?!\\p{L}|\\s+(?:EM|CHỊ)))|Anh Quốc|ANH QUỐC)(?!\\p{L})`, "u"), Ireland: /(?<!\p{L})(?:Ireland|IRELAND|Ai[ -]?[Ll]en|AI LEN)(?!\p{L})/u
};
/** Nước khác, trong tin có dấu. "thợ hàn", "Chủ Nhật", "lao động", "mỹ phẩm", "Mỹ Đình" không phải tên nước. */
const FAR = {
  "Nhật Bản": /(?<!\p{L})(?:Nhật\s+Bản|Japan|(?:đi|sang|tại|ở|nước|thị trường|xklđ|đơn|đơn hàng)\s+Nhật)(?!\p{L})/iu, "Hàn Quốc": new RegExp(`(?<!\\p{L})(?:[Hh]àn\\s+[Qq]uốc|HÀN\\s+QUỐC|Korea|KOREA|${LEAD(["đi", "sang", "nước", "thị trường", "xklđ"])}\\s+(?:Hàn(?!\\s+(?:xì|điện|hơi|khung|[A-Z]{2,3}\\b))|HÀN(?!\\s+(?:XÌ|ĐIỆN|HƠI|KHUNG|(?:TIG|MIG|MAG)\\b))))(?!\\p{L})`, "u"),
  "Úc": /(?<!\p{L})(?:(?:đi|sang|tại|ở|nước|thị trường|xklđ|đơn|đơn hàng)\s+Úc|Australia)(?!\p{L})/iu, "Mỹ": new RegExp(`(?<!\\p{L})(?:${GO}\\s+(?:Mỹ|MỸ)(?!\\s+(?:\\p{Lu}\\p{Ll}|ĐÌNH|PHẨM|THO|HÀO|phẩm|nghệ|thuật))|[Hh]oa [Kk]ỳ|HOA KỲ|USA)(?!\\p{L})`, "u"),
  "Lào": new RegExp(`(?<!\\p{L})(?:${GO}\\s+(?:Lào|LÀO)(?!\\s+(?:Cai|CAI))|Laos)(?!\\p{L})`, "u"), "Trung Quốc": /(?<!\p{L})(?:Trung\s+Quốc|China)(?!\p{L})/iu, Macau: /(?<!\p{L})(?:Macau|Macao|Ma Cao|MA CAO)(?!\p{L})/u, UAE: /(?<!\p{L})(?:UAE|Dubai|Abu Dhabi|Các tiểu vương quốc)(?!\p{L})/iu, "Ả Rập Xê Út": /(?<!\p{L})(?:[ảẢ][ -]rập|Saudi)(?!\p{L})/iu
};
for (const c of OTHERS) FAR[c] = FAR[c] || new RegExp(`(?<!\\p{L})(?:${[c, ...COUNTRY_KEYS[c]].map(k => k.replace(/ /g, "\\s+")).join("|")})(?!\\p{L})`, "iu");
/** "chủ Nhật Bản", "nhà hàng Hàn Quốc", "tiếng Trung Quốc": nói về người chủ, món ăn, ngôn ngữ, không phải nơi đi làm. */
const OWNER = /(?:chủ|người|tiếng|công ty|cty|tập đoàn|vốn|sếp|quản lý|đối tác|món|quán|nhà hàng|đồ ăn|bếp|kiểu|hãng|chu|nguoi|tieng|cong ty|tap doan|von|sep|quan ly|doi tac|mon|quan|nha hang|do an|kieu|hang xe)\s+$/iu;
/** Câu nói về nơi người lao động từng làm: "ưu tiên lao động từng đi Hàn Quốc, Nhật Bản về". Bỏ đi trước khi tìm nước của đơn. */
const PAST = /(?:từng|đã|ưu tiên|kinh nghiệm|về nước|về từ|tung|da|uu tien|kinh nghiem|ve nuoc|ve tu)(?!\p{L})[^.;\n]{0,60}?(?<!\p{L})(?:đi|làm|làm việc|sang|ở|tại|từ|bên|lao động|di|lam|lam viec|o|tai|tu|ben|lao dong)\s[^.;\n]{0,80}/giu;
const notPast = t => String(t || "").replace(PAST, " ");

const order = found => found.sort((a, b) => a[1] - b[1]).map(x => x[0]);
/** Các nước châu Âu có trong chữ này, theo thứ tự xuất hiện. */
function europeIn(text) {
  const t = String(text || "").normalize("NFC"), n = normalizeVi(t), found = [];
  for (const name of EUROPE) {
    const keys = COUNTRY_KEYS[name], at = ACCENTED[name] ? Math.min(...[t.search(ACCENTED[name]), ...keys.filter(k => k.length > 4 || k.includes(" ")).map(k => (hasWord(n, k) ? n.indexOf(k) : -1))].filter(i => i >= 0), 1e9) : Math.min(...keys.filter(k => hasWord(n, k)).map(k => n.indexOf(k)), 1e9);
    if (at < 1e9) found.push([name, at]);
  }
  if (!found.length) for (const name of EUROPE) if ((CITY_KEYS[name] || []).some(k => hasWord(n, k))) found.push([name, 0]);
  return order(found);
}
/** Các nước ngoài châu Âu. clear: chỉ nhận khi tên nước đứng đầu dòng hoặc ngay sau "đi", "tại", "đơn hàng"..., dùng cho tin có vẻ là đơn châu Âu. */
const CLEAR = /(?:^|\n)[^\p{L}\n]*$|(?<!\p{L})(?:đi|sang|tại|ở|nước|quốc gia|thị trường|xklđ|đơn|đơn hàng|di|tai|o|nuoc|quoc gia|thi truong|xkld|don|don hang|tuyển|tuyển gấp|tuyển dụng|gấp|cần|tuyen|tuyen gap|gap)\s+(?:làm việc (?:tại|ở)\s+|lam viec (?:tai|o)\s+)?$/iu, SELF = /^(?:đi|sang|tại|ở|nước|thị trường|xklđ|đơn)\s/iu;
function farIn(text, clear = false) {
  const t = String(text || "").normalize("NFC"), bare = plainText(t), n = bare ? flat(t) : "", found = [];
  for (const name of OTHERS) {
    const spots = bare ? COUNTRY_KEYS[name].map(k => new RegExp(`(?<![a-z0-9])${k}(?![a-z0-9])`).exec(n)).filter(Boolean) : [FAR[name].exec(t)].filter(Boolean);
    const hit = spots.sort((a, b) => a.index - b.index).find(m => { const before = t.slice(Math.max(0, m.index - 40), m.index); return !OWNER.test(before) && (!clear || CLEAR.test(before) || SELF.test(m[0]) || /^(?:di|sang|nuoc) /.test(m[0])); }); if (hit) found.push([name, hit.index]);
  }
  if (!found.length && !clear) { const f = normalizeVi(t); for (const name of OTHERS) if ((CITY_KEYS[name] || []).some(k => hasWord(f, k))) found.push([name, 0]); }
  return order(found);
}
const countryIn = text => { const near = europeIn(text); return near.length ? near : farIn(text); };

/**
 * Nước của đơn. Ô ghi rõ nước, nơi làm được tin trước; rồi tới dòng tiêu đề, tên việc, cả tin, phần chung. texts: các phần chữ theo thứ tự đáng tin.
 * guess: nước đoán theo chữ trong tin, cán bộ phải xem lại. euro: tin nói tới châu Âu hay trả lương bằng tiền châu Âu.
 */
function whereOf({ country, place, texts, euro }) {
  // Câu "ưu tiên người từng đi Hàn Quốc, Nhật Bản" hay bị cắt rời theo dấu phẩy, nên nước khác chỉ được nhận khi còn thấy trong cả tin đã bỏ những câu như vậy.
  const clean = texts.map(notPast), real = new Set(clean.slice(2).flatMap(t => farIn(t))), farAt = (t, clear) => farIn(t, clear).filter(c => real.has(c)), first = list => { for (const f of list) { const x = f(); if (x.length) return x; } return null; };
  const sure = first([() => countryIn(country), () => countryIn(place), ...texts.slice(0, 2).flatMap((t, k) => [() => europeIn(t), () => farAt(clean[k], true)]), ...texts.slice(2).map((_, k) => () => europeIn(clean[k + 2])), ...texts.slice(2).map(t => () => europeIn(t)), ...clean.slice(2).map(t => () => farIn(t, true))]);
  if (sure) return { countries: sure, guess: false }; const far = euro ? null : first([...clean, ...texts].map(t => () => farIn(t)));
  return { countries: far || [], guess: !!far };
}

/** Tên thành phố có trong tin, giữ cách viết của người đăng. Có thành phố châu Âu thì thôi không xét thành phố nước khác. */
function citiesIn(text) {
  const scan = (t, names) => { const f = flat(t), out = []; for (const name of names) for (const k of CITY_KEYS[name] || []) { const m = new RegExp(`(?<![a-z0-9])${k}(?![a-z0-9])`).exec(f); if (m) out.push([m.index, t.slice(m.index, m.index + k.length)]); } return out.sort((a, b) => a[0] - b[0]).map(x => x[1]); };
  const near = scan(String(text), EUROPE); return near.length || europeIn(text).length ? near : scan(notPast(text), OTHERS);
}
/** Bỏ "đi Nhật", "tại Úc" khỏi tên việc. Tên nước ngắn chỉ bỏ khi có chữ đứng trước, để "may mỹ phẩm", "thợ hàn" còn nguyên. */
const SHORT = { "Nhật Bản": "Nhật(?:\\s+Bản)?", "Hàn Quốc": "Hàn(?:\\s+Quốc)?(?!\\s+(?:xì|điện|hơi|khung))", "Úc": "Úc", "Mỹ": "Mỹ(?!\\s+(?:phẩm|nghệ|thuật))", "Lào": "Lào", Anh: "Anh(?:\\s+Quốc)?" };
function dropPlace(text, country, places = []) {
  const names = [SHORT[country] ? (country.includes(" ") ? country : "") : country, ...places].filter(Boolean).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"); let t = String(text);
  if (SHORT[country]) t = t.replace(new RegExp(`(?<!\\p{L})(?:đi|tại|ở|sang|nước)\\s+(?:nước\\s+)?${SHORT[country]}(?!\\p{L})`, "giu"), " ");
  return names ? t.replace(new RegExp(`(?:đi|tại|ở|sang)?\\s*(?:CHLB|cộng hòa(?: liên bang)?|liên bang|nước)?\\s*(?<!\\p{L})(?:${names})(?!\\p{L})`, "giu"), " ") : t;
}

/** Tin của thị trường Đài Loan lọt vào nhóm châu Âu: trả lương bằng Đài tệ, hoặc nói Đài Loan mà không nói nước nào khác trước đó. */
function isTaiwan(text) {
  const n = normalizeVi(text), clean = notPast(text), f = flat(clean), at = f.search(/(?<![a-z])(?:dai loan|taiwan)(?![a-z])/); if (europeIn(text).length || /chau au|\beuros?\b|\beur\b|€/.test(n)) return false;
  if (/dai te|\bntd?\b|nt\$|\btwd\b/.test(n)) return true; if (at < 0) return false; return !farIn(clean.slice(0, at)).length;
}

module.exports = { flat, countryIn, europeIn, farIn, whereOf, citiesIn, dropPlace, isTaiwan, notPast, ACCENTED, FAR, OWNER };
