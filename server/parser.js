/**
 * Đọc tin tuyển dụng tiếng Việt thành đơn hàng có cấu trúc.
 * Nguyên tắc: tin không ghi thì để null. KHÔNG tự đoán lương, số lượng, tuổi, chi phí.
 */
const { REGIONS, regionOfCounty } = require("./constants");

const COUNTY_KEYS = [
  ["Đào Viên", ["dao vien", "taoyuan", "quan am", "trung lich", "binh tran", "duong mai", "quy son", "lu truc", "桃園"]],
  ["Tân Trúc", ["tan truc", "hsinchu", "ho khau", "truc bac", "新竹"]],
  ["Tân Bắc", ["tan bac", "new taipei", "ban kieu", "tam trong", "ngu co", "lam khau", "tho thanh", "新北"]],
  ["Cơ Long", ["co long", "keelung", "基隆"]],
  ["Nghi Lan", ["nghi lan", "yilan", "宜蘭"]],
  ["Miêu Lật", ["mieu lat", "miaoli", "truc nam", "dau phan", "苗栗"]],
  ["Chương Hóa", ["chuong hoa", "changhua", "vien lam", "loc cang", "彰化"]],
  ["Nam Đầu", ["nam dau", "nantou", "pho ly", "thao don", "南投"]],
  ["Vân Lâm", ["van lam", "yunlin", "dau luc", "ho vi", "雲林"]],
  ["TP. Cao Hùng", ["cao hung", "kaohsiung", "cuong son", "phuong son", "tieu cang", "dai lieu", "高雄"]],
  ["Gia Nghĩa", ["gia nghia", "chiayi", "嘉義"]],
  ["Bình Đông", ["binh dong", "pingtung", "trieu chau", "屏東"]],
  ["Hoa Liên", ["hoa lien", "hualien", "花蓮"]],
  ["Đài Đông", ["dai dong", "taitung", "台東", "臺東"]],
  ["Bành Hồ", ["banh ho", "penghu", "澎湖"]],
  ["TP. Đài Trung", ["tp dai trung", "tp. dai trung", "thanh pho dai trung", "taichung", "dai giap", "phong nguyen", "khu dai ly", "thanh thuy", "ngo the", "台中", "臺中"]],
  ["TP. Đài Nam", ["tp dai nam", "tp. dai nam", "thanh pho dai nam", "tainan", "vinh khang", "tan doanh", "nhan duc", "台南", "臺南"]],
  ["TP. Đài Bắc", ["tp dai bac", "tp. dai bac", "thanh pho dai bac", "taipei", "台北", "臺北"]]
];

const INDUSTRY_KEYS = [
  ["Giúp việc gia đình", ["giup viec", "khan ho cong", "cham ong", "cham ba", "cham cu", "cham nguoi gia", "viec nha"]],
  ["Hộ lý", ["ho ly", "duong lao", "vien duong", "cham soc nguoi gia", "cham soc nguoi cao tuoi"]],
  ["CNC", ["cnc", "may phay", "may tien", "tien phay"]],
  ["Xây dựng", ["xay dung", "cop pha", "cot pha", "buoc sat", "be tong", "cong trinh", "gian giao", "tho xay"]],
  ["Dệt may", ["det may", "det vai", "det nhuom", "may mac", "may cong nghiep", "cuon vai", "nhuom vai", "xuong det", "xuong may", "keo soi", "soi vai"]],
  ["Chăn nuôi", ["chan nuoi", "bo sua", "vat sua", "trai lon", "trai ga", "gia cam", "chuong trai"]],
  ["Nông nghiệp", ["nong nghiep", "trong rau", "nha kinh", "hoa lan", "thu hoach", "nong trai", "trai cay", "cay trong"]],
  ["Nấu ăn", ["nau an", "dau bep", "phu bep", "nha hang", "suat an", "bep an"]],
  ["Điện tử", ["dien tu", "phong sach", "bo mach", "ban dan", "quang hoc", "ban mach", "pcb"]],
  ["Công xưởng", ["oc vit", "thao tac may", "dung may", "cong xuong", "nha may", "dong goi", "thuc pham", "nhua", "kim loai", "dot dap", "co khi", "tho han", "han xi", "linh kien", "go noi that", "lap rap"]]
];

function normalizeVi(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}
const hasWord = (norm, key) => (/[a-z]/.test(key) ? new RegExp(`(^|[^a-z0-9])${key.replace(/\./g, "\\.")}([^a-z0-9]|$)`).test(norm) : norm.includes(key));

const PHONE = /(?:\+?84|0)(?:[\s.\-]?\d){8,10}(?!\d)/g;
const CONTACT_LINE = /^\W*(lh|lien he|zalo|hotline|sdt|dt|dien thoai|phone|inbox|ib|call|goi ngay|goi dien|nhan ngay|nhan tin|line id|id line|wechat|fb|facebook)\b/;

/** Bỏ số điện thoại, link và dòng liên hệ của người đăng trong nhóm trước khi đưa lên web. */
function stripContacts(text) {
  return String(text || "").split(/\r?\n/)
    .filter(l => !CONTACT_LINE.test(normalizeVi(l)))
    .map(l => l.replace(/https?:\/\/\S+|\b(?:zalo|t|m|fb)\.me\/\S+/gi, " ").replace(PHONE, " ")
      .replace(/(?:[-–,.•|]\s*)?(?<!\p{L})(?:lh|liên hệ|lien he|hotline|sđt|sdt|zalo|inbox|ib)(?!\p{L})\s*:?\s*[^,.;\n]*$/iu, "")
      .replace(/[ \t]+/g, " ").trim())
    .filter(l => /[\p{L}\p{N}]/u.test(l))
    .join("\n").trim();
}

const stripDecor = s => String(s || "").replace(/^[^\p{L}\p{N}(]+/u, "").replace(/[^\p{L}\p{N})%\]]+$/u, "").replace(/\s+/g, " ").trim();
const cut = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, "").replace(/[,\s–-]+$/, "") + "…");

function labeled(lines, names) {
  const re = new RegExp(`^[^\\p{L}\\p{N}]*(?:\\d{1,2}\\s*[.)/]\\s*)?(?:\\p{Script=Han}+[^\\p{L}\\p{N}]*)?(?:${names})\\s*[:：\\-–]\\s*(.+)$`, "iu");
  for (const l of lines) {
    const m = l.normalize("NFC").match(re);
    if (m) { const v = stripDecor(m[1]); if (v) return v; }
  }
  return "";
}

/** "Công ty Hưng Phát, tuyển 6 nam": chỉ nhận khi sau chữ công ty là tên viết hoa. */
function companyInText(lines) {
  for (const l of lines) {
    const m = l.match(/^[^\p{L}\p{N}]*(?:Đơn\s*\d{1,2}\s*[:.)\-–]\s*)?(?:Công ty|CÔNG TY|Cty|CTY)\s+(\p{Lu}[^,;:|–\-\n]{1,60})/u);
    if (m) m[1] = m[1].replace(/\s+(?:cần|tuyển|nhận|lương|số lượng|gồm)(?!\p{L}).*$/iu, "");
    if (m && !/^(can|tuyen|chung|lam viec|dang|det may|san xuat|thuc pham|dien tu|co khi)\b/.test(normalizeVi(m[1]))) return stripDecor(m[1]);
  }
  return "";
}

function validDate(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
}
/** Ngày không ghi năm: chọn năm gần ngày đăng tin nhất. */
function resolveDate(d, m, y, refTs) {
  d = Number(d); m = Number(m);
  if (y) { y = Number(y); if (y < 100) y += 2000; return y >= 2020 && y <= 2040 ? validDate(y, m, d) : null; }
  const ref = new Date(refTs);
  return [-1, 0, 1].map(k => validDate(ref.getUTCFullYear() + k, m, d)).filter(Boolean)
    .sort((a, b) => Math.abs(new Date(a) - ref) - Math.abs(new Date(b) - ref))[0] || null;
}
function findDate(norm, label, refTs) {
  const m = norm.match(new RegExp(`${label}(?:[^\\n\\d]|\\d{1,2}\\s*(?:h|gio)(?![a-z])){0,30}?\\b(\\d{1,2})\\s*[/.]\\s*(\\d{1,2})(?:\\s*[/.]\\s*(\\d{4}|\\d{2}))?(?!\\d|[.,/]\\d)`));
  return m ? resolveDate(m[1], m[2], m[3], refTs) : null;
}

function money(m1, m2) { return Number(m1 + m2); }
const cm = s => { const m = s.match(/^1m(\d{2})$/); const n = m ? 100 + Number(m[1]) : Number(s); return n >= 135 && n <= 200 ? n : null; };

/**
 * Số lượng và giới tính. Trong nhóm Zalo người ta viết rất nhiều kiểu: "1 nam", "2 nữ", "1.nam", "2-nam", "3,- nữ", "1 nam 1 nữ", "02nam+3nữ", "nam: 2, nữ: 3", "2 lđ nam".
 * Chữ đã bỏ dấu và "năm" đã đổi thành "nien" trước khi vào đây, nên "nam" ở đây là giới tính hoặc địa danh.
 */
const WHO = "(?:lao dong|cong nhan|nguoi|ban|be|em|ld|cn|suat|form|chi tieu|chi|anh|co)";
const COUNT = new RegExp(`(\\d{1,3})\\s*[.,:;x*+)/(\\-–—\\s]{0,5}(?:${WHO}\\s*[.,:(\\-–—\\s]{0,3})?(nam|nu)(?![a-z])`, "g");
/** Con số đứng ngay sau những chữ này là tuổi, cao, nặng, lương, mã đơn, ngày tháng, thời hạn... chứ không phải số người. */
const NOT_PEOPLE = /(?:tuoi|cao|nang|kg|cm|luong|phi|thuong|ms|ma so|ma don|ma|don|stt|so nha|duong|khu|lo|ngay|thang|quy|gio|hop dong|hd|thoi han|gia han|kinh nghiem|dang co|hien co|da co|co san|xuong co|cty co|cong ty co|xuong dang co|phong|o chung|tren|duoi|tu|den|toi|chi tren|toi thieu|toi da)\s*[:.\-–(]?\s*(?:tu\s*)?$/;
/** Chữ đứng sau "nam" cho biết đó không phải giới tính, chủ yếu là tin viết không dấu ("3 nam kinh nghiem") hoặc tên riêng. */
const NOT_GENDER = /^\s*(?:kinh nghiem|tro len|lam viec|\/(?!\s*(?:\d{1,3}\s*)?nu)|\d{1,2} thang|dinh\b|phi\b|dau\b|bo\b|thanh\b|viet nam)/;

function countPeople(text, sum = false) {
  const found = {}, near = {};
  // "1. Nam cao 1m65 / 2. Sức khỏe tốt": đang đánh số thứ tự các gạch đầu dòng, không phải số người.
  const heads = text.split("\n").map(l => l.match(/^\W*(\d{1,2})\s*[.)/\-:]\s*(.*)$/)).filter(Boolean), numbered = new Set();
  for (const [k, h] of heads.entries()) if (heads.some((o, n) => n !== k && Math.abs(Number(o[1]) - Number(h[1])) === 1 && Math.abs(n - k) === 1 && !/^\W*(nam|nu)(?![a-z])/.test(o[2]))) numbered.add(h[0]);
  for (const l of text.split("\n")) for (const m of l.matchAll(COUNT)) {
    const before = l.slice(0, m.index), after = l.slice(m.index + m[0].length), n = Number(m[1]);
    if (numbered.has(l) && !/\d/.test(before)) continue;
    if (m[1].startsWith("0") && Number(m[1]) === 0) continue;
    const range = before.match(/(\d{1,3})\s*(?:-|–|~|den|toi)\s*$/); // "3-5 nam" là số người, "20-35, nam" là tuổi
    if (range ? Number(range[1]) >= 16 : /[\d.,/]$/.test(before) || (/[a-z]$/.test(before) && !/(?:^|[^a-z])(?:nam|nu)$/.test(before)) || NOT_PEOPLE.test(before)) continue;
    if (n < 1 || n > 500 || (m[2] === "nam" && NOT_GENDER.test(after)) || /^\s*(?:tuoi|\d{2}\s*(?:-|–|den|tuoi))/.test(after) && n >= 16) continue;
    if (!(m[2] in found)) found[m[2]] = n; else if (sum) found[m[2]] += n;
    // "5 nam nữ", "5 nam/nữ", "5 nam hoặc nữ": một con số cho cả hai.
    const pair = after.match(/^\s*(?:[,/&+\-]|va|hoac|hay)?\s*(nam|nu)(?![a-z])/); if (pair && pair[1] !== m[2]) near[pair[1]] = true;
  }
  return { found, near };
}
/** Dòng chỉ gồm số người viết ngược: "Nam: 2, nữ: 3", "nam 02 - nữ 01". */
function countReversed(text) {
  for (const l of text.split("\n")) {
    const t = l.replace(/^.*?(?:so luong|sl|can tuyen|tuyen)\s*[:\-]?\s*/, "").trim(), parts = [...t.matchAll(/(nam|nu)\s*[:x\-–(]?\s*(\d{1,2})(?![\d.,]*\s*(?:tuoi|cm|kg|t\b|-|–|m\d))/g)];
    if (parts.length && !t.replace(/(?:nam|nu)\s*[:x\-–(]?\s*\d{1,2}/g, "").replace(new RegExp(WHO, "g"), "").replace(/\b(?:va|tong|cong)\b/g, "").replace(/[\s,.;:/+&)(\-–]/g, "")) return Object.fromEntries(parts.map(m => [m[1], Number(m[2])]));
  }
  return null;
}

function parseGenderSlots(slotLine, norm) {
  const scope = normalizeVi(String(slotLine || "").replace(/năm/giu, "nien"));
  // Trong dòng Số lượng thì cộng các nhóm lại: "1 nam hàn, 1 nam tiện" là 2 nam. Phần trong ngoặc thường chỉ nhắc lại nên để riêng.
  const open = scope.replace(/\([^)]*\)/g, " "), outer = countPeople(open, true);
  let rev = countReversed(scope), r = Object.keys(outer.found).length ? outer : countPeople(scope, true);
  if (!rev && !Object.keys(r.found).length && !/\d/.test(scope)) { rev = countReversed(norm); r = countPeople(norm); } // không có dòng Số lượng thì tìm trong cả tin
  const counts = rev || r.found, near = rev ? {} : r.near, src = scope || norm;
  const couples = src.match(/(\d{1,2})\s*(?:cap|doi)\b(?:\s*(?:vo chong|vc|nam nu))?/), both = "nam" in counts && "nu" in counts;

  let slots = null;
  // "02 nam hàn xì, 02 lđ kho": nhóm sau không ghi giới tính nhưng vẫn là người cần tuyển.
  const extra = !rev && r === outer ? [...open.matchAll(new RegExp(`(?:,|;|\\+|\\bva\\b)\\s*(\\d{1,3})\\s*${WHO}(?![a-z])(?!\\s*[.,\\-]?\\s*(?:nam|nu)(?![a-z]))`, "g"))].filter(m => /\d\s*[^,;+]*(?:nam|nu)(?![a-z])/.test(open.slice(0, m.index))).reduce((t, m) => t + Number(m[1]), 0) : 0;
  if (both) slots = counts.nam + counts.nu + extra;
  else if (couples) slots = Number(couples[1]) * 2 + (counts.nam || counts.nu || 0) + extra;
  else if ("nam" in counts || "nu" in counts) slots = (counts.nam || counts.nu) + extra;
  else {
    const m = scope.match(/(\d{1,3})(?!\s*(?:tuoi|-|–|cm|kg|%))/)
      || norm.match(new RegExp(`(?:can(?: tuyen| gap)?|tuyen(?: gap| dung)?|so luong|sl)\\s*[:\\-]?\\s*(\\d{1,3})\\s*(?:${WHO}|nam|nu)(?![a-z])`));
    if (m) slots = Number(m[1]);
  }
  if (slots !== null && (slots < 1 || slots > 500)) slots = null;

  let male = "nam" in counts || !!near.nam, female = "nu" in counts || !!near.nu;
  if (couples) male = female = true;
  if (!male && !female) {
    const g = /(?:^|[^a-z])(nam|nu)(?![a-z])/.test(scope) ? scope : norm.replace(/\b\d+\s*nam\s*(?:kinh nghiem|\/)|(?:hop dong|hd|thoi han)[^\n]{0,12}\d\s*nam\b/g, " ").replace(/(viet|dai|mien|nhieu|ba|hai|ha|quang)\s+nam\b|\bnam\s+(?:dinh|dau|phi)\b/g, " ");
    male = /\bnam\b/.test(g); female = /\bnu\b/.test(g);
  }
  return { slots, gender: male && female ? "Nam / Nữ" : male ? "Nam" : female ? "Nữ" : null, mixed: extra > 0 };
}

function parseOrder(rawText, { refTs = Date.now() } = {}) {
  const raw = String(rawText || "").normalize("NFC").replace(/\u00a0/g, " ").trim();
  const pub = stripContacts(raw);
  const lines = pub.split("\n");
  // "3 năm" khi bỏ dấu thành "3 nam" (giới tính), nên đổi "năm" trước khi bỏ dấu.
  const norm = normalizeVi(pub.replace(/năm/giu, "nien"));
  const noParens = normalizeVi(pub.replace(/[（(][^）)]*[）)]/g, " "));

  const codeM = raw.match(/(?:^|[^\p{L}\p{N}])(MS|Mã(?:\s*số|\s*đơn)?)\s*[-:.]?\s*([A-Z]{0,4}[-.]?\d{1,6}[A-Z]?)(?![\p{L}\p{N}])/iu);
  const code = codeM ? `MS ${codeM[2].toUpperCase()}` : null;

  const company = cut(labeled(lines, "tên\\s*công\\s*ty|công\\s*ty|cty|nhà\\s*máy|công\\s*xưởng|xưởng|chủ(?:\\s*sử\\s*dụng|\\s*thuê)?") || companyInText(lines), 120);
  const location = cut(labeled(lines, "địa\\s*điểm(?:\\s*làm\\s*việc)?|nơi\\s*làm\\s*việc|khu\\s*vực|địa\\s*chỉ|làm\\s*việc\\s*tại"), 160);
  const trade = cut(labeled(lines, "ngành\\s*nghề|ngành"), 200), duty = cut(labeled(lines, "nội\\s*dung(?:\\s*công\\s*việc)?|(?:nd\\s*)?công\\s*việc|mô\\s*tả(?:\\s*công\\s*việc)?"), 400);
  const product = cut(labeled(lines, "sản\\s*phẩm"), 120), vague = /^(cac |lam |theo |cong viec |nhung )*(cong viec )?(khac )?(do|theo|nghe|lam theo)( su)? (chu|sap xep|cong ty|xuong)[^,.;]{0,40}$/.test(normalizeVi(duty));
  // "Các công việc do chủ sắp xếp" không nói gì cho người đọc, nên lấy sản phẩm làm ra khi có.
  const work = vague && product ? cut(`Sản xuất ${product.charAt(0).toLowerCase()}${product.slice(1)}. ${duty.charAt(0).toUpperCase()}${duty.slice(1)}`, 400) : duty || trade;
  const slotLine = labeled(lines, "số\\s*lượng(?:\\s*tuyển)?|sl|cần\\s*tuyển|tuyển(?:\\s*dụng)?|chỉ\\s*tiêu");
  const otLine = labeled(lines, "tăng\\s*ca|làm\\s*thêm");
  const housing = labeled(lines, "phí\\s*ăn\\s*ở|ăn\\s*ở|ký\\s*túc\\s*xá|ktx|chế\\s*độ\\s*ăn\\s*ở|ăn\\s*uống");
  const fee = labeled(lines, "phí\\s*xuất\\s*cảnh|tổng\\s*(?:chi\\s*)?phí|chi\\s*phí|phí\\s*đi|phí");
  const interview = labeled(lines, "hình\\s*thức\\s*tuyển(?:\\s*dụng|\\s*chọn)?|hình\\s*thức(?:\\s*phỏng\\s*vấn)?|phỏng\\s*vấn");
  const require = labeled(lines, "yêu\\s*cầu(?:\\s*khác)?");
  const contract = labeled(lines, "(?:thời\\s*hạn\\s*)?hợp\\s*đồng|thời\\s*hạn");

  // --- Khu vực ---
  let county = null;
  const locNorms = [location, pub].filter(Boolean).map(t => normalizeVi(t) + " " + t);
  for (const t of locNorms) {
    const hit = COUNTY_KEYS.find(([, keys]) => keys.some(k => hasWord(t, k)));
    if (hit) { county = hit[0]; break; }
  }
  let region = county ? regionOfCounty(county) : null;
  if (!region) region = Object.keys(REGIONS).find(r => hasWord(norm, normalizeVi(r))) || null;

  // --- Ngành nghề: ưu tiên dòng công việc, sau đó cả tin ---
  let industry = null;
  for (const t of [normalizeVi(trade), normalizeVi(work), noParens]) {
    const hit = t && INDUSTRY_KEYS.find(([, keys]) => keys.some(k => hasWord(t, k)));
    if (hit) { industry = hit[0]; break; }
  }

  const couple = /(cap vo chong|cap vc|vo chong|nhan vc)/.test(norm) ? !/(khong nhan|khong lay|ko nhan|ko lay) (cap )?(vo chong|vc)/.test(norm) : null;
  let { slots, gender, mixed } = parseGenderSlots(slotLine, norm);
  if (!gender && couple) gender = "Nam / Nữ";

  // --- Tuổi ---
  let age_min = null, age_max = null;
  const ageR = norm.match(/(?:do )?tuoi\s*[:\-]?\s*(?:tu\s*)?(\d{2})\s*(?:t|tuoi)?\s*(?:-|–|~|den|toi)\s*(\d{2})/)
    || norm.match(/(\d{2})\s*(?:t|tuoi)?\s*(?:-|–|~|den|toi)\s*(\d{2})\s*(?:tuoi|t)\b/);
  if (ageR) { age_min = Number(ageR[1]); age_max = Number(ageR[2]); }
  else {
    const mx = norm.match(/(?:duoi|toi da|khong qua)\s*(\d{2})\s*tuoi/) || norm.match(/tuoi\s*[:\-]?\s*(?:duoi|toi da|khong qua)\s*(\d{2})/);
    const mn = norm.match(/(?:tren|tu)\s*(\d{2})\s*tuoi/);
    if (mx) age_max = Number(mx[1]);
    if (mn) age_min = Number(mn[1]);
  }
  const okAge = a => a === null || (a >= 16 && a <= 65);
  if (!okAge(age_min) || !okAge(age_max) || (age_min && age_max && age_min > age_max)) { age_min = null; age_max = null; }

  // --- Chiều cao, cân nặng ---
  const H = "(1m\\d{2}|1[3-9]\\d)(?![.,]?\\d)", W = "(\\d{2})\\s*kg";
  const pick = (re, f) => { const m = norm.match(re); return m ? f(m[1]) : null; };
  let height_male = pick(new RegExp(`\\bnam\\b[^\\n\\d]{0,20}${H}\\b`), cm);
  let height_female = pick(new RegExp(`\\bnu\\b[^\\n\\d]{0,20}${H}\\b`), cm);
  // "Cao: 165/153, Nặng: 55/42" với đơn nhận cả hai giới: số trước là nam, số sau là nữ.
  const duo = (label, lo, hi) => { const m = norm.match(new RegExp(`(?:${label})\\s*[:\\-]?\\s*(1m\\d{2}|\\d{2,3})\\s*(?:cm|kg)?\\s*/\\s*(1m\\d{2}|\\d{2,3})(?!\\d)`)), v = m && [m[1], m[2]].map(x => (x.startsWith("1m") ? cm(x) : Number(x))); return v && v[0] > v[1] && v.every(x => x >= lo && x <= hi) ? v : null; };
  const tall = duo("chieu cao|cao", 135, 200), heavy = duo("can nang|nang", 35, 120);
  if (tall) [height_male, height_female] = [gender === "Nữ" ? null : tall[0], gender === "Nam" ? null : tall[1]];
  if (height_male === null && height_female === null) {
    const h = pick(new RegExp(`(?:chieu cao|cao)\\s*[:\\-]?\\s*(?:tu|tren|toi thieu|>=?|≥)?\\s*${H}\\b`), cm);
    if (gender !== "Nữ") height_male = h;
    if (gender !== "Nam") height_female = h;
  }
  let weight_male = pick(new RegExp(`\\bnam\\b[^\\n]{0,40}?\\b${W}`), Number);
  let weight_female = pick(new RegExp(`\\bnu\\b[^\\n]{0,40}?\\b${W}`), Number);
  if (heavy) [weight_male, weight_female] = [gender === "Nữ" ? null : heavy[0], gender === "Nam" ? null : heavy[1]];
  if (weight_male === null && weight_female === null) {
    const w = pick(new RegExp(`(?:can nang|nang)\\s*[:\\-]?\\s*(?:tu|tren|toi thieu|>=?|≥)?\\s*${W}`), Number);
    if (gender !== "Nữ") weight_male = w;
    if (gender !== "Nam") weight_female = w;
  }

  const okKg = w => (w !== null && w >= 35 && w <= 120 ? w : null); // "20kg hành lý" không phải cân nặng
  weight_male = okKg(weight_male); weight_female = okKg(weight_female);

  // --- Điều kiện nhận: true / false / null (tin không nói) ---
  const neg = "(?:khong|ko|k|kg)\\s*(?:nhan|lay|chap nhan)?\\s*";
  const tri = (no, yes) => (no.test(norm) ? false : yes.test(norm) ? true : null);
  const accepts_tattoo = tri(new RegExp(`${neg}(?:co )?(?:hinh )?[xs]am\\b`), /(?:nhan|lay|chap nhan|duoc)\s*(?:ca |nguoi )?(?:co )?(?:hinh )?[xs]am\b|xam (?:kin|lo|tu do|ok|nho)/);
  const accepts_short = tri(new RegExp(`${neg}(?:nguoi )?thap`), /thap be|(?:nhan|lay) (?:nguoi )?thap|khong (?:yeu cau|quan trong) (?:chieu cao|ngoai hinh)/);
  const accepts_returnee = tri(/chi (?:nhan|lay) (?:lao dong )?di moi|(?:khong|ko) (?:nhan|lay) (?:nguoi )?(?:di ve roi|dvr|tai xuat)/, /di (?:dai loan )?ve roi|\bdvr\b|tai xuat/);
  const experience_required = tri(/(?:khong|ko|chua) (?:can|yeu cau|bat buoc|co)? ?(?:co )?kinh nghiem|khong can kn/, /(?:bat buoc|yeu cau|can|phai) (?:co )?(?:it nhat )?(?:\d+ (?:nam|nien) )?(?:kinh nghiem|kn|tay nghe)|(?<!uu tien )(?<!uu tien nguoi )(?<!uu tien ld )(?<!uu tien lao dong )(?<!neu )co kinh nghiem/);

  // --- Lương: chỉ lấy số có ghi trong tin ---
  let base = null;
  const bm = norm.match(/(?:luong co ban|luong cb|lcb|luong cung)[^\d\n]{0,20}(\d{2})[.,\s]?(\d{3})(?!\d)/)
    || norm.match(/(?<!thu nhap |tong |thuc linh |tong thu nhap )\bluong\b(?!\s*(?:tong|thuc|tang ca))[^\d\n]{0,20}(\d{2})[.,\s]?(\d{3})(?!\d)/);
  const bk = !bm && norm.match(/(?:luong co ban|luong cb|lcb|luong)[^\d\n]{0,12}(\d{2})k(\d)?(?!\d)/);
  if (bm) base = money(bm[1], bm[2]);
  else if (bk) base = Number(bk[1]) * 1000 + (bk[2] ? Number(bk[2]) * 100 : 0);
  if (base !== null && (base < 15000 || base > 80000)) base = null;

  let tMin = null, tMax = null;
  const tm = norm.match(/(?:tong thu nhap|thu nhap|thuc linh|tong luong)[^\d\n]{0,20}(\d{2})[.,\s]?(\d{3})(?!\d)(?:[^\d\n]{0,12}(\d{2})[.,\s]?(\d{3})(?!\d))?/);
  if (tm) { tMin = money(tm[1], tm[2]); tMax = tm[3] ? money(tm[3], tm[4]) : tMin; if (tMin < 15000 || tMax > 150000 || tMax < tMin) { tMin = null; tMax = null; } }

  // --- Tăng ca: hiển thị đúng nguyên văn; số giờ/tháng chỉ dùng để sắp xếp ---
  let overtime_text = otLine;
  if (!overtime_text) { const l = lines.find(x => /tang ca|lam them/.test(normalizeVi(x))); if (l) { const m = l.match(/(?:tăng ca|làm thêm)[^,.;\n]*/iu); overtime_text = stripDecor(m ? m[0] : l); } }
  const otN = normalizeVi(overtime_text);
  let overtime_hours = null;
  const om = otN.match(/(\d{2,3})\s*(?:(?:-|–|~|den)\s*(\d{2,3}))?\s*(?:gio|tieng|h)\b/);
  const od = otN.match(/(?<!\d)(\d)\s*(?:(?:-|–|~|den)\s*(\d))?\s*(?:gio|tieng|h)\b/), perMonth = od && /^\s*(?:\/|moi|mot|1)?\s*thang/.test(otN.slice(od.index + od[0].length));
  if (om) overtime_hours = Math.round((Number(om[1]) + Number(om[2] || om[1])) / 2);
  else if (od) overtime_hours = Math.round((Number(od[1]) + Number(od[2] || od[1])) / 2 * (perMonth ? 1 : 24));

  const fast_visa = /(dong visa luon|day du giay to|bay ngay|bay nhanh)/.test(norm);
  const urgent = fast_visa || /(tuyen gap|can gap|chot gap|gap gap|don gap|thi ngay)/.test(norm);
  const approval = raw.match(/\d{4}\s*[-–]\s*\d{3,6}\s*\/\s*QLLĐNN[-–A-ZĐ]*/iu);
  const deadline = findDate(norm, "(?<!thoi )\\b(?:han (?:nop|nhan|chot|cuoi|form|ho so|dang ky)|han|chot (?:form|ho so|don|danh sach)|nhan form|nop (?:form|ho so)|deadline)\\b", refTs);
  const interview_date = findDate(norm, "\\b(?:thi tuyen|phong van|pv|thi don|ngay thi|lich thi|thi)\\b", refTs);
  const closed_notice = /(da tuyen xong|da tuyen du|da du (?:form|nguoi|so luong|chi tieu)|du form|du nguoi|het chi tieu|ngung (?:tuyen|nhan)|dung (?:tuyen|nhan form)|da chot (?:don|danh sach|du))/.test(norm);

  // --- Tiêu đề ---
  let title;
  const shortWork = cut((trade || (vague && product ? `Sản xuất ${product.charAt(0).toLowerCase()}${product.slice(1)}` : work)).replace(/[（(][^）)]*[）)]/g, "").replace(/\s+/g, " ").trim(), 60);
  if (company) title = `${/^(công ty|cty|nhà máy|xưởng|viện|trang trại|gia đình|nông trại)/iu.test(company) ? "" : "Công ty "}${company}${shortWork ? ` — ${shortWork}` : ""}`;
  else if (shortWork) title = `${shortWork}${county || region ? ` — ${county || region}` : ""}`;
  else {
    title = stripDecor(lines.find(l => normalizeVi(l).replace(/[^a-z]/g, "").length >= 8) || "Đơn hàng Đài Loan").replace(/^(MS|Mã)[\s\-:.]*[A-Z0-9-]*\s*[–\-:]*\s*/iu, "").replace(/^Đơn\s*\d{1,2}\s*[:.)\-–]\s*/iu, "") || "Đơn hàng Đài Loan";
    if (title.length > 80) title = cut(title.split(/[,.;•]/)[0], 80);
  }

  return {
    code, title: cut(title, 140), company_name: company, region, county, location_detail: location, industry, gender,
    total_slots: slots, age_min, age_max, height_male, height_female, weight_male, weight_female,
    accepts_tattoo, accepts_short, couple_friendly: couple, accepts_returnee, experience_required,
    base_salary_ntd: base, total_income_min_ntd: tMin, total_income_max_ntd: tMax,
    overtime_hours: overtime_hours !== null && overtime_hours <= 200 ? overtime_hours : null,
    overtime_text: cut(overtime_text, 200), housing_text: cut(housing, 200), fee_text: cut(fee, 200), contract_text: cut(contract, 100),
    interview_type: cut(interview, 120), interview_date, deadline, approval_no: approval ? approval[0].replace(/\s+/g, "") : "",
    fast_visa, urgent, requirements: cut(require, 300), summary: cut(`${mixed ? `Tuyển ${slotLine}. ` : ""}${work || pub.replace(/\n+/g, " • ")}`, 500),
    closed_notice, other_market: detectOtherMarket(norm, region)
  };
}

function detectOtherMarket(norm, region) {
  if (region || /(dai loan|dai te|taiwan|\bnt\$|\bntd\b)/.test(norm)) return "";
  const m = norm.match(/\b(nhat ban|han quoc|hy lap|ba lan|hungary|rumani|romania|canada|singapore|malaysia|yen|won|euro?|eur)\b/);
  return m ? m[1] : "";
}

const SIGNALS = [
  /\bluong\b|\blcb\b|thu nhap/, /so luong|\bsl\b|can (?:tuyen|gap|\d)|\btuyen\b/, /cong ty|\bcty\b|nha may|xuong|chu (?:su dung|nha)|trang trai|nong trai/,
  /dai te|\bnt\$?|\bntd\b|\d{2}[.,]\d{3}/, /dai (?:bac|trung|nam|loan|dong)|dao vien|tan (?:truc|bac)|cao hung|chuong hoa|gia nghia|binh dong|van lam|dia diem|khu vuc/,
  /tuoi|chieu cao|can nang/, /noi dung|cong viec|tang ca|an o|hinh thuc|visa|\bms\s*\d/
];
function orderSignals(text) { const n = normalizeVi(text); return SIGNALS.filter(r => r.test(n)).length; }

/** Tách tin thành từng đơn. Trả mảng rỗng nếu tin không phải đơn hàng. */
function splitOrders(rawText) {
  const text = String(rawText || "").normalize("NFC").trim();
  if (text.length < 40 || orderSignals(text) < 3) return [];
  const lines = text.split(/\r?\n/);
  const starters = [
    /^[^\p{L}\p{N}]*(?:MS|Mã(?:\s*số|\s*đơn)?)\s*[-:.]?\s*[A-Z]{0,4}[-.]?\d{1,6}[A-Z]?(?![\p{L}\p{N}])/iu,
    /^[^\p{L}\p{N}]*Đơn\s*(?:hàng\s*)?(?:số\s*)?\d{1,2}\s*[:.)\-–]/iu,
    /^[^\p{L}\p{N}]*(?:\d{1,2}\s*[.)]\s*)?(?:tên\s*)?(?:công\s*ty|cty)\s*[:：]/iu
  ];
  for (const re of starters) {
    const at = lines.map((l, i) => (re.test(l) ? i : -1)).filter(i => i >= 0);
    if (at.length < 2) continue;
    const parts = at.map((s, k) => lines.slice(s, at[k + 1] ?? lines.length).join("\n").trim());
    if (parts.filter(p => p.length >= 40 && orderSignals(p) >= 2).length === parts.length) return parts;
  }
  return [text];
}

/** Tăng số này khi sửa cách đọc tin: lúc khởi động, đơn quét từ Zalo mà chưa ai sửa tay sẽ được đọc lại. */
const PARSER_VERSION = 2;

module.exports = { PARSER_VERSION, parseOrder, splitOrders, stripContacts, normalizeVi, COUNTY_KEYS, INDUSTRY_KEYS, hasWord, orderSignals };
