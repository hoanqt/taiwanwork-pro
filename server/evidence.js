/**
 * Mỗi ô của đơn lấy từ câu nào trong tin, tệp nào, và web đọc chắc tới đâu. Chỉ web hai tab dùng (chủ dự án duyệt lần 6 ngày 01/01/2027).
 * Không lưu thêm bản sao nào: tin gốc luôn còn nguyên trong đơn, nên mỗi lần mở đơn thì dò lại xem nội dung của ô nằm ở dòng nào.
 * Có ba chuyện khác nhau, không gộp làm một: nguồn đơn là của ai (trust), web đọc ô đó chắc hay chưa (sure), và đã có người xem hay sửa chưa (seen, by).
 *
 * sure: "chac" thấy đúng nội dung ở dòng nói về mục đó; "xem" có thấy nhưng nên so lại; "suy" web tự xếp chứ tin không ghi thẳng; "khong" không thấy trong tin; "nguoi" người trong công ty đã sửa.
 */
const { normalizeVi } = require("./parser");

const MONEY = /luong|\blcb\b|thu nhap|co ban|\bnet\b|\bgross\b|thuc linh/, SIZE = /so luong|\bsl\b|tuyen|\bcan\b|nguoi|\bnam\b|\bnu\b|lao dong|\bld\b|slot|chi tieu/;
/** Ô số: chữ phải có cùng dòng (hoặc dòng tên mục ngay trên) thì mới coi là đọc chắc. */
const NUMS = {
  total_slots: SIZE, age_min: /tuoi|\d\s*t\b|sinh|\bage\b/, age_max: /tuoi|\d\s*t\b|sinh|\bage\b/, base_salary_ntd: MONEY, salary_min: MONEY, salary_max: MONEY, total_income_min_ntd: MONEY, total_income_max_ntd: MONEY, overtime_hours: /tang ca|\btc\b|gio|\bot\b/,
  height_male: /cao|\bcm\b|\dm\d/, height_female: /cao|\bcm\b|\dm\d/, weight_male: /nang|\bkg\b|\bcan\b/, weight_female: /nang|\bkg\b|\bcan\b/
};
const DATES = { deadline: /han|nop|chot|truoc ngay|den ngay|het ngay/, interview_date: /phong van|\bpv\b|thi tuyen|lich thi|\bthi\b|chon|form/ };
const YES = { accepts_tattoo: /xam/, accepts_short: /cao|chieu cao|lun|thap/, couple_friendly: /vo chong|cap doi/, accepts_returnee: /di ve|tung di|ve nuoc|cu\b|moi\b|lan 2/, experience_required: /kinh nghiem|\bkn\b|tay nghe|biet/, urgent: /gap|nhanh|ngay/, fast_visa: /bay nhanh|bay ngay|xuat canh nhanh|visa/ };
const NAMES = ["company_name", "employer", "city", "country", "county", "region", "approval_no", "location_detail"], DERIVED = new Set(["industry", "currency", "region", "country", "county"]);
const TEXTS = ["title", "overtime_text", "housing_text", "fee_text", "fee_internal", "contract_text", "interview_type", "requirements", "summary", "health_text", "salary_note", "hours_text", "meal_text", "flight_text", "language_text", "depart_text", "docs_text", "jobs_text", "welfare_text"];
const ALL = [...Object.keys(NUMS), ...Object.keys(DATES), "gender", ...NAMES, "industry", "currency", ...Object.keys(YES), ...TEXTS];
const CASH = { EUR: /eur|€|\beuro/, USD: /usd|\$|do la/, GBP: /gbp|£|bang anh/, JPY: /jpy|¥|yen|man\b/, KRW: /krw|won/, AUD: /aud|do uc/, CAD: /cad|do canada/ };

const flat = s => normalizeVi(String(s || "").normalize("NFC")).replace(/\s+/g, " ").trim(), words = s => flat(s).split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1);
/** Mọi con số hiểu được trong một dòng: "30.900", "30 900", "1m65", "31k", "20-40". */
function numsIn(line) {
  const s = flat(line), out = new Set();
  for (const m of s.matchAll(/(\d)\s*m\s*(\d{2})(?!\d)/g)) out.add(Number(m[1]) * 100 + Number(m[2])); for (const m of s.matchAll(/(\d)[.,](\d{1,2})\s*m(?![a-z0-9])/g)) out.add(Number(m[1]) * 100 + Number(m[2].padEnd(2, "0")));
  for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:k|nghin|ngan)(?![a-z])/g)) out.add(Math.round(Number(m[1].replace(",", ".")) * 1000)); for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*van(?![a-z])/g)) out.add(Math.round(Number(m[1].replace(",", ".")) * 10000));
  for (const m of s.matchAll(/\d{1,3}(?:[., ]\d{3})+(?!\d)/g)) out.add(Number(m[0].replace(/\D/g, ""))); for (const m of s.matchAll(/\d+/g)) out.add(Number(m[0]));
  for (const m of s.matchAll(/(\d+)[.,]\d{1,2}(?!\d)/g)) out.add(Number(m[1])); return out;
}
/** "3 nam, 2 nữ" là 5 người; "Số lượng: 5" ở hai mục là 10 người. */
const people = line => [...flat(line).matchAll(/(\d{1,3})\s*\.?\s*(?:lao dong |ld |nguoi )?(?:nam|nu)\b|\b(?:nam|nu)\s*[:-]?\s*(\d{1,3})(?!\d)/g)].map(m => Number(m[1] || m[2]));
const ADDED = "Cộng số nam và số nữ.", STRONG = { total_slots: /(?:so luong|\bsl\b|can tuyen)[^\d\n]{0,14}(\d{1,3})(?![\d.,]*\d)/g, base_salary_ntd: /(?:luong co ban|\blcb\b|luong cb)[^\d\n]{0,14}(\d{2,3}[., ]?\d{3})(?!\d)/g };
const isDate = (line, iso) => { const [y, m, d] = String(iso).split("-").map(Number), s = flat(line); return new RegExp(`(?<!\\d)0?${d}\\s*(?:[/.\\-]|thang)\\s*0?${m}(?!\\d)`).test(s) || (new RegExp(`(?<!\\d)0?${d}(?!\\d)`).test(s) && s.includes(`thang ${m}`)) || s.includes(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`); };
const SEX = { Nam: /(?<!\p{L})(?<!(?:đài|việt|miền|phía)\s)nam(?!\p{L})/iu, "Nữ": /(?<!\p{L})nữ(?!\p{L})/iu };
const has = (line, value) => { const v = flat(value).replace(/[^\p{L}\p{N}]+/gu, " ").trim(); return v.length > 1 && ` ${flat(line).replace(/[^\p{L}\p{N}]+/gu, " ")} `.includes(` ${v} `); };

/** Dòng nào của tin nói về ô k với nội dung v. Trả về { i, sure, why } hoặc null. i: số thứ tự dòng. */
function find(k, v, rows, o) {
  const label = (r, i, re) => re.test(rows[i].flat) || (i > 0 && rows[i - 1].flat.length < 40 && !/\d/.test(rows[i - 1].flat) && re.test(rows[i - 1].flat)), pick = (list, re) => { if (!list.length) return null; const good = list.filter(i => label(null, i, re)); return { i: (good.length ? good : list)[0], sure: good.length ? "chac" : "xem", why: good.length ? "" : "Có thấy số này trong tin nhưng dòng đó không nói rõ là mục này." }; };
  const at = f => rows.map((r, i) => (f(r, i) ? i : -1)).filter(i => i >= 0);
  if (NUMS[k]) {
    const n = Number(v), year = new Date(Date.parse(o.posted_at || o.created_at) || Date.now()).getFullYear(); let hit = pick(at(r => r.nums.has(n)), NUMS[k]);
    if ((!hit || hit.sure !== "chac") && /^age/.test(k)) { const born = at(r => /sinh/.test(r.flat) && (r.nums.has(year - n) || r.nums.has(year - n - 1))); if (born.length) hit = { i: born[0], sure: "chac", why: "Tính từ năm sinh ghi trong tin." }; }
    if ((!hit || hit.sure !== "chac") && k === "total_slots") { const each = rows.map(r => r.people), one = each.findIndex(a => a.length > 1 && a.reduce((x, y) => x + y, 0) === n), sum = each.flat().reduce((x, y) => x + y, 0); if (one >= 0) hit = { i: one, sure: "chac", why: ADDED }; else if (sum === n && each.flat().length > 1) hit = { i: each.findIndex(a => a.length), sure: "chac", why: "Cộng số người của các dòng." }; }
    if (!hit && k === "overtime_hours") { const l = at(r => /tang ca|\btc\b/.test(r.flat)); if (l.length) return { i: l[0], sure: "suy", why: "Web tính ra từ giờ tăng ca ghi trong tin." }; }
    if (hit && STRONG[k] && hit.why !== ADDED) { const said = rows.flatMap((r, i) => [...r.flat.matchAll(STRONG[k])].map(m => [i, Number(m[1].replace(/\D/g, ""))])), other = said.filter(([, x]) => x !== n), total = said.reduce((t, [, x]) => t + x, 0); if (other.length && total !== n) return { ...hit, sure: "xem", why: `Trong tin có dòng khác ghi ${other[0][1].toLocaleString("vi-VN")}.`, also: other[0][0], clash: true }; }
    return hit;
  }
  if (DATES[k]) return pick(at(r => isDate(r.text, v)), DATES[k]);
  if (k === "gender") { const want = v === "Nam / Nữ" ? ["Nam", "Nữ"] : [v], one = at(r => want.every(x => SEX[x].test(r.text))), any = one.length ? one : at(r => want.some(x => SEX[x].test(r.text))); return any.length ? { i: any[0], sure: one.length || want.every(x => rows.some(r => SEX[x].test(r.text))) ? "chac" : "xem", why: "" } : null; }
  if (k === "currency") { const l = CASH[v] ? at(r => CASH[v].test(r.flat) || CASH[v].test(r.text)) : []; return l.length ? { i: l[0], sure: "chac", why: "" } : null; }
  if (k === "industry") { const l = at(r => o.title && words(o.title).filter(w => r.flat.includes(w)).length >= Math.min(2, words(o.title).length)); return { i: l.length ? l[0] : -1, sure: "suy", why: "Web xếp ngành theo tên việc." }; }
  if (YES[k]) { const l = at(r => YES[k].test(r.flat)); return l.length ? { i: l[0], sure: "chac", why: "" } : null; }
  if (NAMES.includes(k)) { const l = at(r => has(r.text, v)); if (l.length) return { i: l[0], sure: "chac", why: "" }; if (DERIVED.has(k)) return null; }
  // Ô chữ: nội dung thường được web gom, viết gọn lại, nên đếm xem bao nhiêu chữ của ô có mặt trong tin.
  const mine = [...new Set(words(v))]; if (!mine.length) return null; const everywhere = new Set(rows.flatMap(r => r.words)), share = mine.filter(w => everywhere.has(w)).length / mine.length;
  const lead = [...new Set(words(String(v).split(/[;\n]/)[0]))], best = rows.map((r, i) => [lead.filter(w => r.words.includes(w)).length, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0]; if (!best || !best[0] || share < 0.5) return null;
  if (k === "title" && share < 0.8) return { i: best[1], sure: "suy", why: "Web đặt tên đơn theo nội dung tin." };
  return { i: best[1], sure: share >= 0.8 ? "chac" : "xem", why: share >= 0.8 ? "" : "Web viết lại câu này, nên so với tin gốc." };
}

const WHO = { company: "Đơn của công ty", other: "Đơn của đơn vị khác" };
/**
 * o: dòng đơn trong kho. files: [{ id, name, ocr }] các tệp mà tin gốc được đọc ra; map: tệp nào ở dòng nào, xem Clashes.remember(). hands: người đã sửa ô nào (OrderHistory.handEdits).
 * Trả về { trust, seen, fields: [{ k, sure, why, line, file, by, at, was }], look: số ô nên xem lại }.
 */
function evidenceOf(o, { files = [], map = null, hands = {}, supplier = "", fields = null } = {}) {
  const raw = String(o.raw_text || "").split(/[\n\f]/).map(x => x.trim()), rows = raw.map(text => { const f = flat(text); return { text, flat: f, words: words(text), nums: numsIn(text), people: people(text) }; }), byId = new Map(files.map(f => [f.id, f]));
  const fileAt = i => { const f = map ? byId.get(map[i]) : files.length === 1 ? files[0] : null; return f || null; }, out = [];
  for (const k of fields || ALL) {
    const v = o[k]; if (v === null || v === undefined || v === "" || v === false || (v === 0 && !YES[k]) || (k === "urgent" && !v) || (k === "fast_visa" && !v)) continue; const hand = hands[k];
    if (k === "base_salary_ntd" && o.salary_assumed) { out.push({ k, sure: "khong", why: "Tin không ghi lương cơ bản, web đang tạm ghi.", line: "", file: "" }); continue; }
    const hit = o.raw_text ? find(k, v, rows, o) : null, f = hit && hit.i >= 0 ? fileAt(hit.i) : null, row = { k, sure: hit ? hit.sure : DERIVED.has(k) || YES[k] ? "suy" : "khong", why: hit ? hit.why : DERIVED.has(k) || YES[k] ? "Web tự suy ra, tin không ghi thẳng." : "Không thấy nội dung này trong tin gốc.", line: hit && hit.i >= 0 ? raw[hit.i].replace(/\t+/g, " | ").slice(0, 300) : "", file: f ? f.name : "", ...(hit && hit.also !== undefined ? { also: raw[hit.also].replace(/\t+/g, " | ").slice(0, 300), clash: true } : {}) };
    if (row.sure === "chac" && (NUMS[k] || DATES[k]) && ((f && f.ocr) || (!f && files.length && files.every(x => x.ocr)))) Object.assign(row, { sure: "xem", why: "Số đọc từ ảnh, hãy so với ảnh gốc." });
    if (hand) Object.assign(row, { sure: "nguoi", by: hand.by, at: hand.at, was: hand.was, why: "" }); out.push(row);
  }
  const who = o.supplier || supplier;
  return { trust: { level: who || "", text: WHO[who] || "Chưa rõ đơn của công ty hay đơn vị khác" }, seen: o.published_by && o.published_by !== "Tự động đăng" ? { by: o.published_by, at: o.published_at } : { by: "", at: null, auto: o.published_by === "Tự động đăng" }, fields: out, look: out.filter(x => x.sure === "xem" || x.sure === "khong").length };
}

module.exports = { evidenceOf, numsIn, isDate, flat, words, KEY_NUMS: Object.keys(NUMS), KEY_DATES: Object.keys(DATES), CASH };
