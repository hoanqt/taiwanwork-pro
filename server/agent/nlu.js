/** Hiểu câu tiếng Việt đời thường (có dấu, không dấu, viết tắt, giọng nói) thành tiêu chí tìm đơn. */
const { normalizeVi, COUNTY_KEYS, INDUSTRY_KEYS, hasWord } = require("../parser");
const { REGIONS, regionOfCounty } = require("../constants");

function fold(message) {
  // Đổi "năm" (thời gian) trước khi bỏ dấu để không lẫn với "nam" (giới tính).
  let s = normalizeVi(String(message || "").normalize("NFC").replace(/năm/giu, "nien"));
  const abbr = [[/\b(?:ko|kh|hok|hong|hem|k)\b(?!\s*\d)/g, "khong"], [/\bdc\b/g, "duoc"], [/\b(?:vk ck|ck vk|vc|v\/c)\b/g, "vo chong"], [/\bbn\b/g, "bao nhieu"], [/\bbao nhiu\b/g, "bao nhieu"], [/\bsn\b/g, "sinh nien"], [/\bnhiu\b/g, "nhieu"], [/\bcty\b/g, "cong ty"]];
  for (const [re, to] of abbr) s = s.replace(re, to);
  s = s.replace(/(\d+)\s+nam\s+(kinh nghiem|nua|roi|truoc|hop dong)/g, "$1 nien $2").replace(/\bsinh nam\b/g, "sinh nien");
  return s.replace(/\s+/g, " ").trim();
}
/** Bản để xét giới tính: loại chữ "nam" nằm trong địa danh. */
const forGender = s => s.replace(/\b(dai|viet|mien|phia|ho|quang|ha|cao dai) nam\b/g, " ").replace(/\bnam (dau|cuc)\b/g, " ");

function extractCriteria(message, { now = Date.now(), rate = 800 } = {}) {
  const s = fold(message);
  const set = {}, clear = [];

  const g = forGender(s);
  if (/\bvo chong\b/.test(s)) { set.couple = true; clear.push("gender"); }
  else {
    const male = /\b(nam|con trai|chong (?:em|toi|minh|chau))\b/.test(g), female = /\b(nu|con gai|vo (?:em|toi|minh|chau)|phu nu)\b/.test(g);
    if (male && !female) set.gender = "Nam";
    else if (female && !male) set.gender = "Nữ";
  }

  const year = new Date(now + 7 * 3600e3).getUTCFullYear();
  const born = s.match(/sinh (?:nien )?(19[5-9]\d|20[01]\d)\b/) || s.match(/sinh nien\s*'?(\d{2})\b/);
  // Bỏ qua tuổi của người được chăm sóc ("cụ 80 tuổi").
  const ages = [...s.matchAll(/(\b(?:cu|ba|ong)\s+(?:\w+\s+)?)?\b(\d{2})\s*(?:tuoi|t)\b/g)].filter(m => !m[1]).map(m => Number(m[2]));
  const ageAfter = s.match(/\btuoi\s*(?:la\s*)?(\d{2})\b/);
  const bare = s.match(/\b(?:nien nay|em|toi|minh|chau|nam|nu)\s+(\d{2})\b(?!\s*(?:kg|ky|ki|can|cm|trieu|tr|k|nguoi|don|lao dong|h|gio|thang|ngay|nien|[.,]?\d))/);
  if (ages.length || ageAfter || bare) set.age = ages.length ? ages[0] : Number((ageAfter || bare)[1]);
  else if (born) { const y = Number(born[1]); set.age = year - (y < 100 ? (y > 30 ? 1900 + y : 2000 + y) : y); }
  if (set.age && (set.age < 15 || set.age > 75)) delete set.age;

  const h = s.match(/\b1?m\s?(\d{2})\b/) || s.match(/\b1[.,](\d{2})\s*m\b/);
  const hHalf = /\bmet ruoi\b/.test(s);
  const hShort = s.match(/\b1m(\d)\b/);
  const hCm = s.match(/\b(1[3-9]\d)\s*(?:cm|phan)\b/) || s.match(/\bcao\s*(?:khoang\s*)?(1[3-9]\d)\b/);
  if (hHalf) set.height = 150; else if (h) set.height = 100 + Number(h[1]); else if (hShort) set.height = 100 + Number(hShort[1]) * 10; else if (hCm) set.height = Number(hCm[1]);
  if (set.height && (set.height < 130 || set.height > 200)) delete set.height;
  const w = s.match(/\b(\d{2,3})\s*(?:kg|ky|ki|can)\b/) || s.match(/\bnang\s*(?:khoang\s*)?(\d{2,3})\b/);
  if (w && Number(w[1]) >= 35 && Number(w[1]) <= 130) set.weight = Number(w[1]);

  const county = COUNTY_KEYS.find(([, keys]) => keys.some(k => hasWord(s, k)));
  if (county) { set.county = county[0]; set.region = regionOfCounty(county[0]); }
  else { const r = Object.keys(REGIONS).find(x => hasWord(s, normalizeVi(x))); if (r) { set.region = r; clear.push("county"); } }
  if (/(dau cung duoc|khu nao cung duoc|vung nao cung duoc|khong quan trong (?:khu vuc|noi)|toan dai loan)/.test(s)) { clear.push("region", "county"); set.anyRegion = true; }

  const ind = INDUSTRY_KEYS.find(([, keys]) => keys.some(k => hasWord(s, k)));
  if (ind) set.industry = ind[0];
  if (/(viec gi cung (?:duoc|lam)|nganh nao cung duoc|khong ken viec)/.test(s)) clear.push("industry");

  if (/(khong (?:co )?(?:hinh )?xam|khong xam)/.test(s)) clear.push("tattoo");
  else if (/\b(?:hinh )?(?:xam|xam tro|sam hinh)\b/.test(s)) set.tattoo = true;
  if (/\b(di (?:dai loan )?ve roi|ve nuoc roi|tung di dai loan|di dai roi|dvr|tai xuat)\b/.test(s)) set.returnee = true;
  if (/(thap be|nguoi thap|hoi thap|nho con|thap nguoi)/.test(s)) set.short = true;
  if (/(khong (?:co )?kinh nghiem|chua (?:co )?kinh nghiem|(?:chua|khong) biet nghe|chua lam bao gio|lao dong pho thong)/.test(s)) set.noExp = true;
  if (/(phi thap|phi re|it phi|re nhat|phi thap nhat|phi thap hon|re hon|no phi|tra gop)/.test(s)) set.lowFee = true;
  if (/(bay nhanh|di nhanh|bay gap|bay som|di som|dong visa luon|co visa san)/.test(s)) set.fastFlight = true;

  if (/(bao an o|bao an|bao o|mien phi an o|mien phi cho o|khong tru (?:tien )?an o)/.test(s)) set.freeHousing = true;

  const moneyCtx = s.match(/(luong|thu nhap|kiem|thuc linh|muc)[^\d]{0,25}(\d{2,3})(?:[.,\s]?(\d{3}))?\s*(k|nghin|ngan|trieu|tr|cu|dai te|te|nt)?\b/);
  if (moneyCtx) {
    let v = Number(moneyCtx[2]); const unit = moneyCtx[4] || "";
    if (moneyCtx[3]) v = Number(moneyCtx[2] + moneyCtx[3]);
    else if (/^(trieu|tr|cu)$/.test(unit)) v = Math.round(v * 1e6 / rate / 100) * 100;
    else if (/^(k|nghin|ngan|dai te|te|nt)$/.test(unit)) v *= 1000;
    else v = 0;
    if (v >= 15000 && v <= 200000) { if (/thu nhap|kiem|thuc linh|tong/.test(s) || v >= 36000) set.minTotalIncome = v; else set.minBaseSalary = v; }
  }
  if (/(luong (?:nao )?cao (?:hon|nhat)|cao luong|nhieu tien (?:hon|nhat)|luong tot hon)/.test(s)) set.sort = "base_desc";
  if (/(tang ca nhieu|nhieu tang ca)/.test(s)) set.sort = "ot_desc";

  const reset = /(tim lai tu dau|lam lai tu dau|xoa het|bo het dieu kien|tim cho nguoi khac|nguoi khac)/.test(s);
  return { set, clear: [...new Set(clear)].filter(k => !(k in set)), reset, folded: s };
}

const LABELS = {
  gender: v => (v === "Nam" ? "Nam" : "Nữ"), age: v => `${v} tuổi`, height: v => `cao ${v} cm`, weight: v => `nặng ${v} kg`, region: v => v, county: v => v, industry: v => `ngành ${v}`,
  tattoo: () => "có hình xăm", returnee: () => "đã đi Đài Loan về", short: () => "nhận thấp bé", couple: () => "cặp vợ chồng", noExp: () => "chưa có kinh nghiệm", lowFee: () => "phí thấp", fastFlight: () => "bay nhanh", freeHousing: () => "bao ăn ở",
  minBaseSalary: v => `lương cơ bản từ ${v.toLocaleString("vi-VN")} NT$`, minTotalIncome: v => `thu nhập từ ${v.toLocaleString("vi-VN")} NT$`
};
const describe = p => Object.keys(LABELS).filter(k => p[k] && !(k === "region" && p.county)).map(k => LABELS[k](p[k]));

function mergeProfile(profile, { set, clear, reset }) {
  const out = reset ? {} : { ...profile };
  for (const k of clear) delete out[k];
  Object.assign(out, set);
  if (set.gender) delete out.couple;
  if (set.region) delete out.anyRegion;
  return out;
}

const PROFILE_KEYS = [...Object.keys(LABELS), "sort", "anyRegion"];
/** Ngữ cảnh do trình duyệt gửi lại nên phải lọc theo danh sách trường và kiểu. */
function cleanProfile(p) {
  const out = {};
  if (!p || typeof p !== "object") return out;
  for (const k of PROFILE_KEYS) {
    const v = p[k];
    if (["age", "height", "weight", "minBaseSalary", "minTotalIncome"].includes(k)) { if (Number.isInteger(v) && v > 0 && v < 1e6) out[k] = v; }
    else if (["tattoo", "returnee", "short", "couple", "noExp", "lowFee", "fastFlight", "freeHousing", "anyRegion"].includes(k)) { if (v === true) out[k] = true; }
    else if (k === "gender") { if (["Nam", "Nữ"].includes(v)) out[k] = v; }
    else if (k === "region") { if (REGIONS[v]) out[k] = v; }
    else if (k === "county") { if (regionOfCounty(v)) out[k] = v; }
    else if (k === "industry") { if (INDUSTRY_KEYS.some(([n]) => n === v)) out[k] = v; }
    else if (k === "sort") { if (["base_desc", "ot_desc", "total_desc"].includes(v)) out[k] = v; }
  }
  return out;
}

module.exports = { fold, forGender, extractCriteria, mergeProfile, cleanProfile, describe, LABELS };
