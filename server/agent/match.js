const { nt } = require("./knowledge");
const { describe } = require("./nlu");
const { normalizeVi } = require("../parser");

/** So hồ sơ với điều kiện của đơn. Đơn không ghi thì xếp vào "chưa rõ", không coi là đạt. */
function explainMatch(p, o) {
  const ok = [], no = [], unknown = [], ask = [];
  if (p.gender) { if (!o.gender) unknown.push("giới tính"); else if (o.gender === "Nam / Nữ" || o.gender === p.gender) ok.push(`nhận ${p.gender.toLowerCase()}`); else no.push(`đơn chỉ nhận ${o.gender.toLowerCase()}`); }
  else if (o.gender && o.gender !== "Nam / Nữ") ask.push("giới tính");
  if (o.age_min || o.age_max) {
    const range = o.age_min && o.age_max ? `${o.age_min}–${o.age_max} tuổi` : o.age_max ? `đến ${o.age_max} tuổi` : `từ ${o.age_min} tuổi`;
    if (!p.age) ask.push("tuổi"); else if ((!o.age_min || p.age >= o.age_min) && (!o.age_max || p.age <= o.age_max)) ok.push(`đúng tuổi (${range})`); else no.push(`đơn nhận ${range}, hồ sơ ${p.age} tuổi`);
  } else if (p.age) unknown.push("độ tuổi");
  const pickMin = (m, f) => (p.gender === "Nam" ? o[m] : p.gender === "Nữ" ? o[f] : Math.min(...[o[m], o[f]].filter(Boolean).concat(Infinity)));
  for (const [key, m, f, unit, label] of [["height", "height_male", "height_female", "cm", "chiều cao"], ["weight", "weight_male", "weight_female", "kg", "cân nặng"]]) {
    const min = pickMin(m, f); const has = min && min !== Infinity;
    if (has) { if (!p[key]) ask.push(label); else if (p[key] >= min) ok.push(`đủ ${label} (từ ${min} ${unit})`); else no.push(`${label} yêu cầu từ ${min} ${unit}, hồ sơ ${p[key]} ${unit}`); }
    else if (p[key]) unknown.push(label);
  }
  const flag = (want, val, yes, bad, name) => { if (!want) return; if (val === true) ok.push(yes); else if (val === false) no.push(bad); else unknown.push(name); };
  flag(p.tattoo, o.accepts_tattoo, "nhận hình xăm", "đơn không nhận hình xăm", "có nhận hình xăm không");
  flag(p.returnee, o.accepts_returnee, "nhận người đi về", "đơn chỉ nhận người đi mới", "có nhận người đi Đài Loan về không");
  flag(p.couple, o.couple_friendly, "nhận cặp vợ chồng", "đơn không nhận cặp vợ chồng", "có nhận cặp vợ chồng không");
  if (p.noExp) { if (o.experience_required === false) ok.push("không cần kinh nghiệm"); else if (o.experience_required) no.push("đơn yêu cầu kinh nghiệm"); else unknown.push("yêu cầu kinh nghiệm"); }
  if (p.freeHousing) { if (!o.housing_text) unknown.push("chế độ ăn ở"); else if (/(bao|mien phi)/.test(normalizeVi(o.housing_text))) ok.push(o.housing_text.toLowerCase()); else no.push(`ăn ở: ${o.housing_text}`); }
  return { ok, no, unknown, ask };
}

const DROP_ORDER = ["sort", "freeHousing", "county", "lowFee", "fastFlight", "minTotalIncome", "minBaseSalary", "industry", "region"];
// Hình xăm, đi về, vợ chồng, kinh nghiệm do explainMatch xét: đơn chưa ghi vẫn hiện kèm lời nhắc hỏi lại.
const FILTER_KEYS = ["gender", "age", "height", "weight", "region", "county", "industry", "short", "lowFee", "fastFlight", "minBaseSalary", "minTotalIncome"];

/** Tìm đủ điều kiện trước; không có thì bỏ từng điều kiện mong muốn, không bao giờ bỏ điều kiện về thể trạng. */
function searchWithRelax(query, profile) {
  const run = p => query({ ...Object.fromEntries(FILTER_KEYS.filter(k => p[k]).map(k => [k, p[k]])), status: "recruiting", sort: p.sort || "priority" })
    .map(o => ({ order: o, match: explainMatch(p, o) })).filter(r => !r.match.no.length);
  const rank = list => list.map((r, i) => ({ ...r, i })).sort((a, b) => (profile.sort ? 0 : a.match.unknown.length - b.match.unknown.length) || a.i - b.i);
  let results = run(profile);
  if (results.length) return { results: rank(results), dropped: [] };
  // Thử bỏ đúng một điều kiện trước, sau đó mới bỏ dồn.
  const name = k => (k === "sort" ? [] : describe({ [k]: profile[k] }));
  for (const k of DROP_ORDER) {
    if (!profile[k]) continue;
    const p = { ...profile }; delete p[k]; if (k === "region") delete p.county;
    results = run(p);
    if (results.length) return { results: rank(results), dropped: name(k) };
  }
  const dropped = [], p = { ...profile };
  for (const k of DROP_ORDER) {
    if (!p[k]) continue;
    if (!(k === "region" && profile.county)) dropped.push(...name(k));
    delete p[k];
    results = run(p);
    if (results.length) return { results: rank(results), dropped };
  }
  return { results: [], dropped: [] };
}

const salaryLine = o => (o.base_salary_ntd ? `lương cơ bản ${nt(o.base_salary_ntd)}` : "lương: tin chưa ghi");

module.exports = { explainMatch, searchWithRelax, salaryLine };
