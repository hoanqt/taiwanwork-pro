/**
 * Viết lại chữ trong từng ô của đơn cho gọn và thống nhất. Dùng chung cho hai bên Đài Loan và Châu Âu.
 * Chỉ sửa cách viết: chữ HOA cả câu, viết tắt trong nhóm Zalo, dấu câu, biểu tượng trang trí. Không thêm, không đoán ý mới.
 */
const { REGIONS } = require("./constants");

const strip = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
const up = s => String(s || "").replace(/^([^\p{L}\p{N}]*)(\p{L})/u, (_, a, b) => a + b.toUpperCase());

/** Chữ viết tắt được giữ nguyên chữ hoa khi hạ một câu viết HOA. */
const KEEP = new Set("CV CNC KTX PV PCB USB VIP THPT THCS GMP ISO TIG MIG MAG HIV CCCD CMND QC SMT LED EUR PLN HUF CZK RON RSD USD JPY KRW AUD NZD CAD SGD GBP CHF HKD MYR THB AED SAR QAR KWD UAE USA NT NTD KFC HACCP CHLB HVAC LCB XD TP KCN AI PVC PP PE ABS EU TNHH VN SOS ADR A B C D E F G H I K L M N O P Q R S T U V X Y Z II III IV".split(" "));
const PLACES = [...new Set([...Object.values(REGIONS).flat().map(c => c.replace(/^TP\.\s*/, "")), "Đài Loan", "Việt Nam", "Trung Quốc", "Hà Nội", "Châu Âu", "Croatia", "Ba Lan", "Hy Lạp", "Hungary", "Romania", "Slovakia", "Serbia", "Bulgaria", "Bồ Đào Nha", "Tây Ban Nha", "Hà Lan", "Slovenia", "Litva", "Latvia", "Estonia", "Phần Lan", "Thụy Điển", "Na Uy", "Đan Mạch", "Malta", "Georgia", "Thụy Sĩ", "Ireland", "Nhật Bản", "Hàn Quốc", "Singapore", "Malaysia", "Thái Lan", "Canada", "New Zealand", "Hồng Kông", "Dubai", "Qatar", "Kuwait", "Israel", "Thổ Nhĩ Kỳ"])];
const PLACE_RE = PLACES.map(p => [new RegExp(`(?<!\\p{L})${p.replace("Hóa", "H(?:óa|oá)").replace(/ /g, "\\s+")}(?!\\p{L})`, "giu"), p]);

const isCaps = w => { const l = w.replace(/[^\p{L}]/gu, ""); return l.length > 1 && l === l.toUpperCase() && l !== l.toLowerCase(); };
const kept = w => KEEP.has(w.replace(/[^\p{Lu}]/gu, "")) || /\d/.test(w) || /\p{Script=Han}/u.test(w);
/** Hạ các cụm viết HOA cả chữ về chữ thường; giữ chữ viết tắt quen thuộc và tên nơi. name: viết hoa chữ đầu mỗi từ, dùng cho tên công ty và địa chỉ. */
function calm(text, { name = false } = {}) {
  let before = false; // chữ liền trước cũng viết hoa cả: "BAO ĂN Ở", "XE Ô TÔ"
  const lower = String(text || "").replace(/[\p{L}\p{M}\d]+/gu, w => {
    const one = before && !name && /^[À-ỸĂĐƠƯ]$/u.test(w); before = isCaps(w) || (one && before); if (one) return w.toLowerCase();
    if (!isCaps(w) || kept(w)) return w;
    if (name) return /[AĂÂEÊIOÔƠUƯYÀ-Ỹ]/iu.test(w) ? w[0] + w.slice(1).toLowerCase() : w; // "XD", "TNHH" không có nguyên âm thì để nguyên
    return w.length <= 2 && !/[À-Ỹ]/u.test(w) && !/[AEIOUY]/.test(w) ? w : w.toLowerCase();
  });
  return places(lower);
}
const places = text => PLACE_RE.reduce((t, [re, p]) => t.replace(re, p), text).replace(/(?<!\p{L})tiếng\s+(trung|anh|việt|đức|nga|pháp|đài)(?!\p{L})/giu, (m, l) => `${m[0]}iếng ${l[0].toUpperCase()}${l.slice(1).toLowerCase()}`);

/** Viết tắt hay gặp trong nhóm Zalo. Chỉ những chữ chắc chắn một nghĩa. */
const SHORT = [
  [/(?<!\p{L})kyc(?!\p{L})/giu, "không yêu cầu"], [/(hôn nhân|trình độ|học vấn|học lực)(\s*:?\s*)kfc(?!\p{L})/giu, "$1$2không yêu cầu"], [/(?<!\p{L})(các|những|và|của|là)\s+\1(?!\p{L})/giu, "$1"],
  [/(?<!\p{L})(?:n?l[đd])(?!\p{L})/giu, "lao động"], [/(?<!\p{L})(?:đ|d)vr(?!\p{L})/giu, "đi về rồi"], [/(?<!\p{L})kn(?!\p{L})/giu, "kinh nghiệm"], [/(?<!\p{L})ko(?!\p{L})/giu, "không"], [/(?<=^|[\s,.;(])k(?=\s+(?:lấy|nhận|trừ|cần|hút|uống|xăm|biết|sợ|bị|yêu cầu|có|phải)(?!\p{L}))/giu, "không"],
  [/(?<!\p{L})(?:sxct|sxsx|sx)(?!\p{L})/giu, "sản xuất"], [/sản xuât/giu, "sản xuất"], [/(?<!\p{L})sps?(?!\p{L})/giu, "sản phẩm"], [/(?<!(?:gửi|nộp|bản|xem|mẫu)\s|\p{L})cv(?!\p{L}|\s*(?:ứng tuyển|và mặt|\+|online|xin việc))/giu, "công việc"], [/(?<!\p{L})cty(?!\p{L})/giu, "công ty"], [/(?<![\p{L}\d]|\d\s)mg(?!\p{L})/giu, "môi giới"], [/(?<!\p{L})t\.?ca(?!\p{L})/giu, "tăng ca"], [/(?<!\p{L})tc(?=\s*(?:\d|khoảng|nhiều|đều|cố định))/giu, "tăng ca "], [/(?<!\p{L})csd(?!\p{L})/giu, "chủ sử dụng"], [/(?<!\p{L})đc(?!\p{L})/giu, "được"],
  [/(?<!\p{L})k[íi] túc(?: xá)?(?!\p{L})/giu, "ký túc xá"], [/(?<!\p{L})ký túc(?!\s+xá)(?!\p{L})/giu, "ký túc xá"], [/(?<!\p{L})ktx(?!\p{L})/giu, "KTX"], [/(?<!\p{L})fom(?!\p{L})/giu, "form"], [/(?<!\p{L})t([2-7])(?=\s*(?:\+|,|&|và)\s*cn(?!\p{L}))/giu, "thứ $1"], [/(thứ [2-7]\s*(?:\+|,|&|và)\s*)cn(?!\p{L})/giu, "$1chủ nhật"], [/(?<!\p{L}|\d)t([2-7])(?![\p{L}\d])/giu, "thứ $1"],
  [/(\d)\s*(?:nt\$|ntd|nt|元(?:\s*\(?\s*kuai\s*\)?)?|kuai|đài(?!\s*tệ|\p{L}|\s+\p{Lu}))(?!\p{L})/giu, "$1 Đài tệ"], [/(?<!\p{L})đài\s*tệ(?!\p{L})/giu, "Đài tệ"], [/(\d)\s*(?:ng|người)\s*\/\s*1?\s*phòng/giu, "$1 người/phòng"], [/(\d)\s*(?:H|tiếng|giờ|h)\s*\/\s*(?:1\s*)?(ngày|tháng|tuần)/giu, (_, n, u) => `${n}h/${u.toLowerCase()}`], [/(\d)\s*H(?![\p{L}\d])/gu, "$1h"], [/(\d)\s*Tiếng(?!\p{L})/gu, "$1 tiếng"], [/(?<![\d.,])(\d{1,3})[.,]?(\d{3})(?=\s*(?:[-–~]\s*\d{1,3}[.,]?\d{3}\s*)?Đài tệ)/gu, "$1.$2"], [/Đài tệ\s+(?=\p{Lu}\p{Ll})/gu, "Đài tệ. "], [/\/\s+(?=theo(?!\p{L}))/giu, ", "], [/thực thế(?!\p{L})/giu, "thực tế"], [/gia thuê thực tế/giu, "giá thuê thực tế"], [/(?<!\p{L})cung câp/giu, "cung cấp"], [/thiệt bị/giu, "thiết bị"]
];
const expand = text => SHORT.reduce((t, [re, to]) => t.replace(re, to), String(text || ""));

/** Dấu câu và biểu tượng: "trồng , chăm sóc ,-phân loại" thành "trồng, chăm sóc, phân loại". */
function punct(text) {
  let s = String(text || "").normalize("NFC").replace(/（/g, " (").replace(/）/g, ") ").replace(/，/g, ", ").replace(/：/g, ": ").replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1f3fb}-\u{1f3ff}\u200d\ufe0f\u20e3●■◆►▶▪◦★☆➤➢→⇒]/gu, " ");
  s = s.replace(/(\p{Script=Latin})(\p{Script=Han})/gu, "$1 $2").replace(/(\p{Script=Han})(\p{Script=Latin})/gu, "$1 $2").replace(/\s*[-–—]\s*(?=\p{Script=Han})/gu, " ");
  s = s.replace(/(?:…|\.{2,})[\s.…]*(?=\))/gu, "").replace(/[\s.]*(?:…|\.{2,})[\s.,…]*(?=và(?!\p{L}))/giu, " ").replace(/\s*(?:…|\.{2,})[\s.…]*(?=\p{Ll})/gu, ", ").replace(/\s*(?:…|\.{2,})[\s.,…]*(?=\S)/gu, ". ").replace(/\s*(?:…|\.{2,}|\s\.)+\s*$/gu, "");
  s = s.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/\s+([,;.!?])(?!\d)/g, "$1").replace(/,(?=[^\s\d])/g, ", ").replace(/;(?=\S)/g, "; ").replace(/(\p{L}):(?=\p{L})/gu, "$1: ").replace(/\s+\/(?=\p{L})/gu, "/").replace(/(\d)\s*tr(?=\s*(?:\/|\)|,|;|$|đồng|VN))/gu, "$1 triệu").replace(/(\p{Ll})\.(?=\p{Lu})/gu, "$1. ").replace(/([,;.])\s*[-–+•*]+\s*(?=\p{L})/gu, "$1 ").replace(/(?:,\s*){2,}/g, ", ").replace(/,\s*([.;])/g, "$1").replace(/([.;]),/g, "$1").replace(/:\s*[-–+•*]\s+/g, ": ").replace(/(\p{L})\(/gu, "$1 (").replace(/\)(?=\p{L})/gu, ") ").replace(/\)\.(?=\p{L})/gu, "). ").replace(/(\p{L})\s*\/\s+(?=\p{L})/gu, "$1/").replace(/\s*\/\s*(?=(?:tháng|ngày|tuần|giờ|tiếng|phòng|bữa|người|năm)(?!\p{L}))/giu, "/").replace(/(\d)\s*[-–~]\s*(?=\d)/g, "$1-").replace(/\s*\+\s*/g, " + ").replace(/(\p{L})\s*[–-]\s+(?=\p{L})/gu, "$1 - ").replace(/\s+/g, " ").trim();
  // Dấu ngoặc lẻ do tin gốc viết thiếu hoặc bị cắt.
  const open = (s.match(/\(/g) || []).length, close = (s.match(/\)/g) || []).length;
  if (close > open && s.endsWith(")")) s = s.slice(0, -1).trim(); else if (close > open) { let deep = 0; s = [...s].map(c => { if (c === "(") deep++; else if (c === ")") { if (!deep) return "."; deep--; } return c; }).join(""); } else if (open > close) { const k = s.lastIndexOf("("); s = s.length - k > 3 ? `${s})` : s.slice(0, k).trim(); }
  return s.replace(/^[^\p{L}\p{N}(≥≤><€$"“]+/u, "").replace(/[\s,;:\-–+*/•]+$/u, "");
}

/** Một câu văn trong ô: yêu cầu, ăn ở, tăng ca, công việc... */
const phrase = text => {
  const s = punct(expand(calm(expand(punct(text))))).replace(/([,;(]\s*)(\p{Lu})(?=\p{Ll}+(?!\p{L}))/gu, (_, a, b) => a + b.toLowerCase()); // ", Vận chuyển" giữa câu
  return up(places(s)).replace(/([.!?]\s+)(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
};
/** Tên công ty: bỏ chữ "công ty" đứng đầu, bỏ phần kể lể sau tên. */
function company(text) {
  let s = punct(text).replace(/^(?:tên\s+)?(?:công ty|cty|nhà máy|chủ sử dụng|csd)(?:\s+(?=\p{Lu}|\p{Script=Han})|\s*[:\-–]\s*)/iu, "");
  s = s.split(/\s*[,;•]\s*(?!\p{Script=Han})|\.\s+(?=\p{L})/u)[0].replace(/\s+(?:cần tuyển|tuyển|cần|công việc|đơn hàng|lương|số lượng)(?!\p{L}).*$/iu, "");
  return calm(punct(s), { name: true });
}
/** Địa chỉ: viết hoa chữ đầu, bỏ phần viết lại lần hai và câu kể thêm. */
function address(text) {
  let s = calm(punct(text), { name: true }).replace(/\)\s*,\s*(?:ld|lđ|lao động)(?!\p{L}).*$/iu, ")").replace(/(?<!\p{L})(?:tp|thành phố)\.?\s+(?=\p{Lu})/giu, "TP. ").replace(/(?<=\p{L})\s+(?=(?:TP\.|huyện)\s+\p{Lu})/gu, ", ").replace(/(\p{Script=Han})\s*[-–]\s*(?=\p{Script=Latin})/gu, "$1 - ").replace(/(?<!\p{L})(khu|huyện|thị trấn|làng|xã|xưởng)(?=\s+\p{Lu})/giu, m => m.toLowerCase());
  // "Tân hoa", "đại nhã": tên riêng gõ thiếu chữ hoa.
  s = s.replace(/(^|[,–-]\s+)(\p{L}+(?:\s+\p{L}+){1,2})(?=\s*(?:[,–-]\s|\p{Script=Han}|$))/gu, (m, a, t) => (/\p{Script=Han}/u.test(t) || /(?<![a-z])(?:khu|huyen|xa|pho|duong|so|xuong|cong|nghiep|co|o|theo|gan|tai|trong|ngoai|lang|dao|trung tam|chu|noi|cac|tinh|toan)(?![a-z])/.test(strip(t)) ? m : a + t.replace(/(?<!\p{L})\p{Ll}/gu, c => c.toUpperCase())));
  // "Tân Trang, Tân Bắc 新北市… Tân Trang, Tân Bắc": phần chữ Việt sau địa chỉ chữ Hán chỉ nhắc lại.
  const m = /^(.*?\p{Script=Han}[\p{Script=Han}\d\s\-–]*)\s+(\p{Script=Latin}.*)$/u.exec(s); if (m) { const head = strip(m[1]), parts = m[2].split(/\s*[,–-]\s*/).filter(Boolean); if (parts.length && parts.every(p => head.includes(strip(p)))) s = m[1].trim(); }
  return up(s);
}
/** Hình thức tuyển viết theo một kiểu: "GỬI FORM + PV LINE", "FOM + LINE" thành "Gửi form, phỏng vấn qua Line". Trả thêm phần chữ không thuộc hình thức tuyển. */
function interview(text) {
  const rest = [], out = [], add = x => { if (!out.some(o => strip(o) === strip(x))) out.push(x); };
  const src = punct(text).replace(/(?<!\p{L})pv(?!\p{L})/giu, "phỏng vấn");
  for (const part of src.split(/\s*[,;+&•]\s*|\.\s+|\s+(?:và|rồi)\s+(?=phỏng vấn|gửi)/iu).map(x => x.trim()).filter(Boolean)) {
    const n = strip(part);
    if (/^(?:gui |nop |tien cu (?:qua )?|chon (?:qua )?|xet )?(?:fom|form)s?$/.test(n)) add("gửi form");
    else if (/^(?:phong van |thi |goi )?(?:(?:truc tiep |online )?(?:qua |bang )?line)(?: online)?$/.test(n)) add("phỏng vấn qua Line");
    else if (/^(?:fom|form) (?:phong van )?(?:qua )?line$/.test(n)) { add("gửi form"); add("phỏng vấn qua Line"); }
    else if (/^\d+ (?:anh|video|clip)/.test(n)) add(`gửi ${calm(part)}`);
    else if (/quota|bay (?:luon|ngay|nhanh)|xuat canh/.test(n)) rest.push(phrase(part));
    else add(expand(calm(part)));
  }
  return { text: up(out.join(", ")), rest };
}
/** Thời hạn hợp đồng: "03 năm" và "3 năm" là một. */
const term = text => phrase(text).replace(/(?<![\d.,])0(\d)(?=\s*(?:-\s*\d+\s*)?(?:năm|tháng|ngày))/g, "$1");

module.exports = { calm, expand, punct, phrase, company, address, interview, term, places, up };
