/**
 * Dọn tin tuyển dụng trước khi chụp thành ảnh cho khách xem (server/text-pic.js). Chủ dự án yêu cầu 11:55 ngày 01/01/2027: giữ toàn bộ thông tin đơn, bỏ
 * "p, p+số, ms, ms+số, tw, tw+số, pp, mã số đơn, số thứ tự đơn, phí đơn hàng, số+pp, số điện thoại".
 * Chỉ bỏ khi các chữ này đứng riêng làm mã: chữ p trong "đóng gói, lắp ráp", "30p đi xe" (30 phút), TWD, tuổi, lương, số lượng, giờ làm, tiền ăn ở đều giữ.
 * Dọn xong còn được soi lại ở text-pic.js; còn dấu vết phí, mã, số điện thoại hay lỡ bỏ nhầm ý nào thì ảnh bị giữ, chờ cán bộ xem.
 */
const { stripStickers, normalizeVi } = require("./parser");

/** Đổi cách dọn hay cách vẽ thì tăng số này, web tự chụp lại mọi đơn. */
const CLEAN_VERSION = 1;
const B = "(?<![\\p{L}\\p{N}])", E = "(?![\\p{L}\\p{N}])", MONEY = "(?:\\$|usd|đô(?:\\s*la)?(?!\\s*thị)|k|tr|triệu|củ)", re = (s, f = "giu") => new RegExp(s, f);
const LABELS = "lương|lcb|thu nhập|công ty|cty|nhà máy|công việc|nội dung|địa điểm|địa chỉ|khu vực|nơi làm việc|số lượng|sl|độ tuổi|tuổi|giới tính|yêu cầu|ăn ở|ktx|ký túc xá|tăng ca|làm thêm|giờ làm|thời gian|hợp đồng|phỏng vấn|hình thức|hạn|lịch thi|sơ tuyển|ghi chú|phúc lợi|quyền lợi|bảo hiểm|ngành nghề|sản phẩm|chiều cao|cân nặng|tuyển";
const LABEL = re(`^\\W*(?:\\d{1,2}[.)]\\s*)?(?:${LABELS})${E}`, "iu"), BEFORE_LABEL = re(`(?<!${B}(?:chi|phí|tiền|tổng|miễn|phụ|học|trọn gói))\\s+(?=(?:${LABELS}|(?:tổng\\s+)?(?:chi\\s+)?phí|mã\\s*(?:số|đơn)?|lh|liên hệ|sđt|hotline)\\s*[:：])`);
const WAGE = /lương|lcb|thu nhập|thưởng|lĩnh|tăng ca|phụ cấp|trợ cấp|hỗ trợ|luong|thu nhap|薪|獎金/iu;

// ---------- Phí ----------
/** Tiền ăn ở, điện nước, bảo hiểm trừ vào lương không phải phí đơn hàng. */
const LIVING = "(?!\\s*(?:tiền\\s*)?(?:ăn|ở(?!\\p{L})|ktx|ký túc|kí túc|sinh hoạt|điện|nước|nhà|phòng|bảo hiểm|công đoàn|gửi xe|đi lại|đi làm|giặt))";
const FEE = re(`${B}(?:(?:không|ko|khong)\\s+)?(?:(?:mất|thu|tốn|đóng|nộp|trả)\\s+)?(?:(?:tổng|trọn gói|học)\\s+)?(?:chi\\s+)?phí${E}${LIVING}`, "iu");
/** Gõ không dấu: "phi 5200". Chữ phi trong "phi lê", "ống phi 60" thì không tính. */
const FEE_BARE = re(`${B}(?:tong\\s+)?(?:chi\\s+)?phi${E}(?=\\s*[:=]|\\s*\\d{3,}|\\s*\\d{1,3}[.,]\\d{3}|\\s*\\d+\\s*(?:\\$|usd|tr))`, "iu");
const FEE_MORE = re(`${B}(?:(?:đặt|tiền|trừ|hoàn|thu|nộp)\\s+cọc|cọc\\s*[:=]?\\s*\\d|hoa hồng|chiết khấu|ký quỹ|ctv|cộng tác viên|(?:hh|ck)\\s*(?:cao|tốt|ngon|hấp dẫn|[:=]?\\s*\\d)|\\+\\s*\\d{2,4}\\s*(?:\\$|usd)?\\s*(?:form|cọc|đầu)|bao\\s+(?:form|phí|trọn|bay|đậu|visa|hồ sơ|vé)|(?:tổng\\s+)?giá(?:\\s+(?:đi|đơn|trọn gói))?\\s*[:=]?\\s*\\d)|仲介費|服務費|押金|費用`, "iu");
/** Mã phí của cò: "49 + pp", "42+500 cọc", "5200$ + pp", "45pp". */
const PLUS = `(?:\\s*\\+\\s*(?:pp|p|\\d{0,5}\\s*(?:\\$|usd)?\\s*cọc|\\d{1,5}\\s*(?:\\$|usd)?)${E})`;
const TRADE = re(`(?<![\\p{L}\\p{N}.,+])(?:p\\s*[:.]?\\s*)?\\d{1,5}(?:[.,]\\d+)?\\s*${MONEY}?(?:\\s*\\+\\s*(?:pp|p|\\d{0,5}\\s*(?:\\$|usd)?\\s*cọc)${E}${PLUS}*|\\s*pp${E}${PLUS}*)`);
const USD = re(`(?:${B}(?:tổng|thu|giá|chỉ|còn|khoảng|tầm)\\s+)*(?:\\$\\s*\\d[\\d.,]*|(?<![\\p{L}\\p{N}.,])\\d[\\d.,]*(?:k\\d*)?\\s*(?:\\$|usd|đô(?:\\s*la)?(?:\\s*mỹ)?(?!\\s*(?:thị|đài))))${E}${PLUS}*`);
const MILLION = re(`${B}(?:(?:tổng|thu|giá|chỉ|còn|khoảng|tầm|đóng|nộp)\\s+)+\\d[\\d.,]*\\s*(?:tr|triệu|củ)${E}`);
/** Câu nói tiếp về phí, nằm sau dấu phẩy: "phí 5.200 USD, đã gồm vé máy bay". */
const GOES_ON = /^\W*(?:đã|chưa)?\s*(?:bao gồm|gồm|trong đó|đóng|nộp|trả|còn lại|trước|sau|đợt|lần|hoàn|trừ)(?!\p{L})/iu;

// ---------- Liên hệ ----------
const PHONES = /(?<![\d.,/-])(?:\(\+?\d{1,3}\)[ .\-]?|\+\d{1,3}|0|84)(?:[ .\-()]{0,2}\d){8,11}(?!\d)|(?<![\d.,/-])[35789]\d{8}(?!\d)/g, LINKS = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/|www\.)\S+|\b(?:zalo|fb|m|t|line)\.me\/\S+|\bfacebook\.com\S*/gi;
const CONTACT = re(`${B}(?:lh|liên hệ|lien he|hotline|sđt|sdt|số điện thoại|điện thoại(?=\\s*[:.\\d+])|inbox|ib|(?:zalo|đt|dt|tel|call|gọi|line id|id line|wechat)(?=\\s*(?:số\\s*)?[:.]?\\s*[\\d+@]))${E}`, "iu");
const CONTACT_LINE = /^\W*(?:nguon(?: don| hang)?(?=\s*[:-])|lh|lien he|hotline|sdt|inbox|ib|call|goi ngay|goi dien|nhan ngay|nhan tin|line id|id line|wechat|fb|facebook|(?:ai|(?:anh chi|anh em|a\/c|ace|bac|ctv|mn|moi nguoi)(?: nao)?) co (?:lao dong|ld|nguoi|nguon|form|ung vien)|(?:zalo|dt|dien thoai|phone|tel)\s*[:.]?\s*[\d+@])(?![a-z])/;
const GONE = "\u0001"; // chỗ vừa bỏ số điện thoại, đường dẫn
/** "gọi em Lan 09...", "09... gặp chị Lan": bỏ luôn lời gọi và tên đi kèm. */
const CALLS = [re(`${B}(?:gọi|gặp|nhắn|alo|hỏi|báo)(?:\\s+\\p{L}+){0,4}\\s*[:.-]?\\s*${GONE}`), re(`${GONE}[\\s,:(-]*(?:(?:gặp|ms|mr|chị|anh|em|cô)\\.?\\s+)+\\p{Lu}\\p{Ll}*(?:\\s\\p{Lu}\\p{Ll}+)?`, "gu")];

// ---------- Mã đơn, số thứ tự ----------
const CODES = [
  re(`${B}(?:ms(?:[đd]h?)?|m[đd]h|mã\\s*(?:số|đơn|đh)?(?:\\s*(?:đơn|hàng|số))*|ma\\s*(?:so|don)(?:\\s*hang)?|code|số đơn)\\s*[:：#]\\s*(?:\\p{L}{1,5}\\s*[-.]?\\s*\\d[\\d./-]{0,12}|[\\p{L}\\p{N}][\\p{L}\\p{N}./-]{0,14})${E}`),
  re(`${B}(?:ms(?:[đd]h?)?|m[đd]h|mã\\s*(?:số|đơn|đh)?(?:\\s*(?:đơn|hàng|số))*|ma\\s*(?:so|don)(?:\\s*hang)?|code|số đơn)\\s*[-.]?\\s*\\p{L}{0,5}[-./]?\\d{1,8}\\p{L}{0,2}(?:[-/]\\d+)*${E}`),
  re(`${B}ms(?:\\.\\s*|\\s+)(?=\\p{Lu}\\p{Ll})\\p{Lu}\\p{Ll}+${E}(?:\\s+\\p{Lu}\\p{Ll}+${E})?`, "gu"),
  re(`${B}tw\\s*[-:.+#]?\\s*\\d{1,8}\\p{L}{0,2}(?:[-/]\\d+)*${E}`),
  // "nhựa PP" là tên loại nhựa, không phải mã phí.
  re(`(?<!(?:nhựa|hạt|màng|sợi|bao|túi|vải|tấm|ống)\\s+)${B}pp\\s*[:.+=-]?\\s*(?:\\d[\\d.,]*${E}(?:\\s*(?:\\$|usd))?)?${PLUS}*${E}`),
  re(`(?<![\\p{L}\\p{N}.,/&]|\\d\\s)p\\s*[:.+=-]?\\s*\\d[\\d.,]*\\d?(?:\\s*${MONEY}${E})?(?![\\p{L}\\p{N}])${PLUS}*`),
  re(`(?<![\\p{L}\\p{N}.,/&'’]|\\d\\s)p(?![\\p{L}\\p{N}&/'’])\\.?`)
];
const TO_TAIWAN = re(`(?<=${B}(?:đi|tại|ở|sang|qua|bên|về|từ|tiếng|visa|tệ)\\s+)tw${E}`), ALONE = re(`${B}(?:ms|tw)${E}\\.?`);
const PEOPLE = "nam|nữ|nu|người|nguoi|ng|lđ|lao động|bạn|năm|tháng|tuổi|ngày|giờ|h|ca|suất|slot";
/** "Đơn 12:", "ĐH số 3 -", "STT 5", "#7" ở đầu câu. "Đơn 12 nam" là số người nên giữ. */
const ORDINAL = re(`^(\\s*[-•*+]?\\s*)(?:[\\[(]?\\s*(?:đơn(?:\\s*hàng)?|đh|tin|stt|số thứ tự|no\\.?)\\s*(?:số\\s*)?[:#.]?\\s*\\d{1,4}(?![\\d.,]*\\d)(?!\\s*(?:[-–/+]\\s*\\d+\\s*)?(?:${PEOPLE})${E})|#\\s*\\d{1,4}|[\\[(]\\s*\\d{1,4}\\s*[\\])])\\s*[:.)\\]/–-]*\\s*`, "iu");

const words = s => (s.match(/[\p{L}\p{N}]+/gu) || []).length, letters = s => (s.match(/[\p{L}\p{N}]/gu) || []).length;
/** Dọn dấu câu thừa sau khi bỏ bớt chữ. */
const tidy = s => s.replaceAll(GONE, " ").replace(/[（(\[]\s*[-–:,.;+\s]*[)）\]]/g, " ").replace(/\s+([,.;:!?）)])/g, "$1").replace(/([,;:+])(?:\s*[,;:+])+/g, "$1").replace(/[^\S\n]{2,}/g, " ").replace(/^(\s*[-•*+]?\s*)[,.;:)\]–/|=]+\s*/, "$1").replace(/\s*[,;:+\-–/|=(]+\s*$/, "").trim();

/** "Hỗ trợ 100% phí đào tạo": đó là quyền lợi, giữ cả câu. Có số tiền đi kèm thì bỏ cả câu, không để trơ chữ "Hỗ trợ 100%". */
const HELPED = re(`${B}(?:được\\s+)?(?:hỗ trợ|tài trợ)(?:\\s+(?:\\d{1,3}\\s*%|toàn bộ|một phần|thêm))?\\s*$`, "iu");

/** Bỏ phần phí trong một câu đã tách. Trả về { text, cut }: cut là câu này mở đầu bằng phí nên bỏ cả. */
function dropFee(s, plain) {
  let t = s; const at = [FEE, FEE_MORE, ...(plain ? [FEE_BARE] : [])].map(r => { for (let from = 0; ;) { const m = r.exec(t.slice(from)); if (!m) return -1; const i = from + m.index; if (/(?:miễn|phụ|lãng|kinh|mien|phu)\s*$/iu.test(t.slice(0, i)) && /^(?:chi\s+)?ph[íi]/iu.test(m[0]) || HELPED.test(t.slice(0, i)) && !/\d{3}|\$|usd|đô|triệu|\dk/iu.test(t.slice(i))) { from = i + m[0].length; continue; } return i; } }).filter(i => i >= 0);
  if (at.length) { const i = Math.min(...at); t = t.slice(0, i).replace(HELPED, "").replace(re(`(?:\\s|${B}(?:tổng|và|với|kèm|giá|thu|chỉ|có|tiền|mức|các|khoản)${E}|[,:;+(–-])+$`, "iu"), ""); }
  if (!WAGE.test(t)) t = t.replace(MILLION, " ").replace(USD, " "); else t = t.replace(re(`(?<=[;,(]\\s*)${USD.source}`), " ");
  return { text: t, cut: at.length > 0 && words(s.slice(0, Math.min(...at))) === 0 };
}

/** Một đoạn (giữa hai dấu chấm tròn) gồm nhiều câu ngắn. */
function cleanSegment(seg, plain, block = {}) {
  if (CONTACT_LINE.test(normalizeVi(seg))) return "";
  const had = seg.search(PHONES) >= 0; let s = seg.replace(LINKS, GONE).replace(PHONES, GONE).replace(TRADE, " "); for (const r of CALLS) s = s.replace(r, GONE);
  // Ghi chú trong ngoặc mà nói tới phí hay liên hệ thì bỏ cả ngoặc.
  s = s.replace(/[（(][^（()）]*[)）]/g, m => (m.includes(GONE) || CONTACT.test(m) || dropFee(m.slice(1, -1), plain).text.trim() !== m.slice(1, -1).trim() ? " " : m));
  const was = block.on; block.on = false; if (was && !LABEL.test(seg) && (GOES_ON.test(seg) || (!WAGE.test(seg) && /\d/.test(seg) && words(s.replace(USD, " ").replace(MILLION, " ")) <= 3 && s.replace(USD, " ").replace(MILLION, " ") !== s))) { block.on = true; return ""; } // các đợt đóng tiền viết từng dòng dưới chữ "Phí"
  const out = []; let inFee = false;
  for (const part of s.split(BEFORE_LABEL).flatMap(x => x.split(/(?<=[;.!])\s+(?=[\p{Lu}\p{N}])|(?<=;)|(?<=,)(?!\d{3}(?!\d))(?=\s)/u))) {
    if (inFee && !LABEL.test(part) && (inFee === "label" || GOES_ON.test(part))) continue;
    const c = CONTACT.exec(part), t = c ? part.slice(0, c.index) : part, { text, cut } = dropFee(t, plain); inFee = cut ? (/[:：]/.test(part) || !out.length ? "label" : "on") : false; if (text.trim()) out.push(text); if (cut && !out.length) block.on = true;
  }
  const kept = out.map(x => x.trim()).join(" "), bare = x => x.replace(/\s+/g, ""); if (bare(kept) === bare(seg)) return seg; s = tidy(kept); // không bỏ gì thì giữ nguyên từng dấu
  // Còn trơ tên người sau khi bỏ số điện thoại thì cũng bỏ.
  return had && words(s) <= 4 && !/\d/.test(s) && !LABEL.test(s) ? "" : s;
}

/** Bỏ mã, số thứ tự trong một đoạn. own: mã của chính đơn này. */
function dropCodes(s, own) {
  let t = s.replace(ORDINAL, "$1"); t = t.replace(TO_TAIWAN, "Đài Loan"); for (const r of CODES) t = t.replace(r, " "); if (own) t = t.replace(own, " "); t = t.replace(ALONE, " ");
  if (/^\W*\d{2,3}\s*p\W*$/iu.test(t)) return ""; // cả dòng chỉ có "49p" là mã phí, không phải số phút
  if (t !== s && !/\p{L}/u.test(t)) return ""; // "p2 300": bỏ mã rồi chỉ còn con số trơ
  return t === s ? s : tidy(t);
}
const ownCode = code => { const c = String(code || "").trim(); if (!/\d/.test(c) || c.length < 4) return null; return re(`${B}${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")}${E}`); };

/** Tin đã dọn, mỗi ý một dòng. code: mã đơn trong web. */
function cleanTin(raw, { code = "" } = {}) {
  const text = stripStickers(String(raw || "").normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u00a0\u2000-\u200a\u3000]/g, " ").replace(/[\u200b-\u200f\u2028-\u202e\ufeff]/g, "")).replace(/([0-9#*])\ufe0f?\u20e3/gu, "$1. ").replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "")
    .replace(/(^|\n)[^\S\n]*(?:(?![0-9#*])[\p{Extended_Pictographic}►➤▶●◆■▪◼✦❖☞✔✓√♦★☆][\ufe0f\u{1F3FB}-\u{1F3FF}\u200d]*[^\S\n]*)+/gu, "$1• ").replace(/(?![0-9#*])(?:\p{Extended_Pictographic}|[\ufe0f\u{1F3FB}-\u{1F3FF}\u200d♦★☆])/gu, " ").replace(/[*_]{2,}|[=~_-]{4,}/g, " ").replace(/(?<![\p{L}\p{N}*])\*(?=\S)([^*\n]{1,80}?)(?<=\S)\*(?![\p{L}\p{N}*])/gu, "$1");
  const own = ownCode(code), plain = !/[À-ỹĐđ]/u.test(text), rows = [], block = {};
  for (const line of text.split("\n")) {
    const bits = (line.match(/[•|]/g) || []).length > 1 || /\S\s+•/.test(line) ? line.split(/\s*[•|]\s*/).filter(x => x.trim()).map((x, i, a) => (a.length > 1 ? `• ${x}` : x)) : [line];
    if (!line.trim()) { rows.push(""); continue; }
    for (const b of bits) { const s = dropCodes(cleanSegment(b.trim(), plain, block), own); if (letters(s)) rows.push(s); }
  }
  // "1. Công ty ABC" mà tin không có mục 2 thì số 1 là số thứ tự của đơn.
  const i = rows.findIndex(r => r.trim()), m = i >= 0 && /^(\d{1,3})\s*[.)/:–-]\s*(?=\D)/u.exec(rows[i]); if (m && !rows.slice(i + 1).some(r => new RegExp(`^\\W*${Number(m[1]) + 1}\\s*[.)/:–-]`).test(r))) rows[i] = rows[i].slice(m[0].length);
  // Dòng chỉ còn tên mục ("Mã đơn:", "Liên hệ") vì nội dung đã bỏ.
  return rows.filter((r, k) => r || (k && rows[k - 1])).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Còn sót mã hay mã phí sau khi dọn. Dùng để giữ ảnh lại chứ không để dọn. */
const LEFT = [re(`(?<![\\p{L}\\p{N}.,/&]|\\d\\s)p\\s*[:.+=-]?\\s*\\d`, "iu"), re(`${B}(?:ms|tw)${E}`, "iu"), re(`\\d\\s*\\+?\\s*pp${E}`, "iu"), re(`${B}(?:mã\\s*(?:số|đơn)|stt|số thứ tự)${E}`, "iu")];
const leftCode = text => LEFT.some(r => r.test(text));
/** Còn sót tiền đi: số tiền đô, chữ phí, cọc, hoa hồng. */
const leftFee = text => text.split(/\n/).some(l => { const t = dropFee(l, true); return t.text.trim() !== l.trim() && !WAGE.test(l); });

module.exports = { cleanTin, leftCode, leftFee, CLEAN_VERSION, PHONES };
