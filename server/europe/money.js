/** Loại tiền và con số lương trong tin tuyển dụng. Bên châu Âu và nước khác dùng chung. */
const { flat } = require("./where");
const { MONEY_OF } = require("./constants");

/** Cách viết từng loại tiền, đã bỏ dấu. Tên riêng ("do la uc") đứng trước tên chung ("do la"). */
const MONEY = [
  ["EUR", "eur|euros?|€|e(?= ?/ ?(?:thang|gio|h))"], ["PLN", "pln|zloty|zl|zt"], ["HUF", "huf|forints?|ft"], ["RON", "ron|leu|lei"], ["CZK", "czk|koruna|kc"], ["KWD", "kwd|dinar kuwait"], ["RSD", "rsd|dinar"], ["GBP", "gbp|bang anh|£"], ["CHF", "chf|francs?"], ["SEK", "sek"], ["NOK", "nok"], ["DKK", "dkk"],
  ["JPY", "jpy|yens?|¥"], ["KRW", "krw|wons?|₩"], ["AUD", "aud|do(?: la)? uc"], ["NZD", "nzd|do(?: la)? new zealand"], ["CAD", "cad|do(?: la)? canada"], ["SGD", "sgd|do(?: la)? sing(?:apore)?"], ["HKD", "hkd|do(?: la)? hong ?kong"], ["MOP", "mop"], ["MYR", "myr|ringgit"], ["THB", "thb|baht"], ["CNY", "cny|rmb|nhan dan te"],
  ["AED", "aed|dirhams?"], ["QAR", "qar|riyals? qatar"], ["SAR", "sar|riyals?"], ["ILS", "ils|shekels?"], ["TRY", "lira"], ["USD", "usd|\\$|do la(?: my)?|dollars?|do(?=\\s*(?:/|mot |1 |moi |-|–|[,;.(]|$))"]
];
/** Mọi cách viết tiền, để biết một con số có phải tiền lương hay không. CUR cho chữ đã bỏ dấu, CUR_VI cho chữ còn dấu. */
const CUR = "euros?|eur|€|pln|zloty|huf|ron|lei|czk|usd|gbp|chf|sek|nok|dkk|yen|jpy|won|krw|aud|nzd|cad|sgd|hkd|myr|ringgit|thb|baht|aed|dirhams?|sar|riyals?|qar|kwd|dinar|ils|shekels?|do la|bang anh";
const CUR_VI = "euro?s?|€|usd|\\$|pln|czk|huf|ron|gbp|chf|sek|nok|dkk|yên|jpy|won|krw|aud|nzd|cad|sgd|hkd|myr|ringgit|thb|baht|aed|dirham|sar|riyal|qar|kwd|dinar|ils|shekel|đô la|đô|bảng Anh";
/** Tiền có mệnh giá nhỏ: dưới mức này mà không ghi gì thêm thì là lương một giờ. */
const HOUR_BELOW = { JPY: 5000, KRW: 50000 };
const DOLLAR = new Set(["AUD", "NZD", "CAD", "SGD", "HKD"]);

const NUM = "\\d{1,3}(?:[.,\\s]\\d{3})+(?!\\d)|\\d{2,7}(?:[.,]\\d{1,2})?(?![\\d])|\\d{1,2}[.,]\\d{1,2}(?!\\d)", toNum = s => (/^\d{1,3}(?:[.,\s]\d{3})+$/.test(s.trim()) ? Number(s.replace(/\D/g, "")) : Number(s.replace(",", ".")));
function payIn(text) {
  const f = flat(text); let best = null;
  for (const [currency, word] of MONEY) {
    const m = new RegExp(`(${NUM})\\s*(?:${word})?\\s*(?:-|–|~|den|toi)\\s*(?:€\\s*)?(${NUM})\\s*(?:${word})(?![a-z])`).exec(f) || new RegExp(`(${NUM})()\\s*(?:${word})(?![a-z])`).exec(f) || (currency === "EUR" && new RegExp(`€\\s*(${NUM})(?:\\s*(?:-|–|~|den|toi)\\s*€\\s*(${NUM}))?`).exec(f)); if (!m) continue;
    const min = Math.round(toNum(m[1])), max = m[2] ? Math.round(toNum(m[2])) : null, after = f.slice(m.index + m[0].length, m.index + m[0].length + 14);
    if (best && best.from <= m.index) continue;
    best = { currency, min, max: max && max > min ? max : null, hourly: /^\W*(?:\/|mot|1|moi)?\W*(?:gio|h)\b/.test(after) || min < (HOUR_BELOW[currency] || 60), from: m.index, end: m.index + m[0].length };
  }
  return best;
}
/** Viết đủ số cho các cách nói tắt: "18 man", "16-18 vạn yên" thành 180.000 yên; "2,5 triệu won" thành 2.500.000 won. "20 man, 10 women" là số người nên để nguyên. */
function spellMoney(text) {
  const nf = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "."), big = (t, re, by, unit) => t.replace(re, (_all, a, b) => { const v = [a, b].filter(Boolean).map(x => nf(Number(x.replace(",", ".")) * by)); return `${v.join(" - ")} ${unit}`; });
  let t = String(text); if (!/\bwom[ae]n\b/i.test(t) && /nhật|yên|japan|nhat ban|\byen\b/iu.test(t)) t = big(t, /(?<![\d.,])(\d{1,2}(?:[.,]\d)?)(?:\s*(?:man|vạn)?\s*(?:-|–|~|đến)\s*(\d{1,2}(?:[.,]\d)?))?\s*(?:man|vạn)(?:\s*yên)?(?!\p{L})/giu, 10000, "yên");
  return big(t, /(?<![\d.,])(\d{1,2}(?:[.,]\d{1,2})?)(?:\s*(?:triệu|tr)?\s*(?:-|–|~|đến)\s*(\d{1,2}(?:[.,]\d{1,2})?))?\s*(?:triệu|tr)\s*won(?!\p{L})/giu, 1e6, "won");
}
/** Tin chỉ ghi "đô", "$" mà đơn đi Úc, Canada...: gần như chắc là tiền nước đó, đổi theo nước và nhắc cán bộ xem lại. Trả về { currency, warn }. */
function localMoney(currency, country, text) {
  const own = MONEY_OF[country], f = flat(text); if (!own || currency === own) return { currency };
  if (currency === "USD" && DOLLAR.has(own) && !/\busd\b|do la my/.test(f)) return { currency: own, warn: `Tin chỉ ghi "đô", web để ${own} vì đơn đi ${country}. Hãy xem lại ô Loại tiền.` };
  if ((currency === "SAR" && own === "QAR" && !/\bsar\b/.test(f)) || (currency === "RSD" && own === "KWD" && !/\brsd\b/.test(f))) return { currency: own }; return { currency };
}
module.exports = { MONEY, CUR, CUR_VI, payIn, spellMoney, localMoney };
