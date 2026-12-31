/** Trang khách bên Đài Loan: tiền Đài, bốn miền, bản đồ huyện, thẻ và trang đơn. Phần giống bên Châu Âu nằm ở khach-chung.js. Không chứa chức năng quản trị. */
let NTD_TO_VND = 800, REGIONS = {};

// ===== Tiền, nơi làm, chữ trong đơn =====
let CURRENCY_MODE = store.get("hb_tien", "ntd");
const fmtNtd = v => (known(v) ? `${Number(v).toLocaleString("vi-VN")} NT$` : UNKNOWN);
const fmtVnd = v => (known(v) ? `~${((Number(v) * NTD_TO_VND) / 1e6).toFixed(1).replace(".", ",")} triệu` : "");
const moneyPrimary = v => (CURRENCY_MODE === "ntd" || !known(v) ? fmtNtd(v) : fmtVnd(v));
const moneyOther = v => (CURRENCY_MODE === "ntd" ? fmtVnd(v) : fmtNtd(v));
function incomeText(o, mode = CURRENCY_MODE) {
  const a = o.total_income_min_ntd, b = o.total_income_max_ntd ?? a, f = v => (mode === "ntd" ? Number(v).toLocaleString("vi-VN") : ((v * NTD_TO_VND) / 1e6).toFixed(1).replace(".", ","));
  return `${a === b ? f(a) : `${f(a)}–${f(b)}`}${mode === "ntd" ? " NT$" : " triệu"}`;
}
function setCurrency(m) { CURRENCY_MODE = m; store.set("hb_tien", m); drawCurrency(); draw(); if (VIEW === "toi") drawMine(); if (DETAIL.length) drawDetail(); }
const drawCurrency = () => document.querySelectorAll("[data-tien]").forEach(b => b.setAttribute("aria-pressed", b.dataset.tien === CURRENCY_MODE));

/** Bốn miền của Đài Loan, mỗi miền một màu dùng thống nhất ở bản đồ, thẻ đơn và trang đơn. */
const MIEN = { "Đài Bắc": ["bac", "Miền Bắc"], "Đài Trung": ["trung", "Miền Trung"], "Đài Nam": ["nam", "Miền Nam"], "Đông Đài Loan": ["dong", "Miền Đông"] };
const mienCls = r => (MIEN[r] ? `m-${MIEN[r][0]}` : "m-khac"), mienName = r => (MIEN[r] ? MIEN[r][1] : r || "Đài Loan"), inMien = r => mienName(r).replace(/^M/, "m");
const tone = o => mienCls(o.region), placeShort = o => (o.county || mienName(o.region)).replace("TP. ", "");
const placeText = o => (o.county ? `${o.county}, ${inMien(o.region)}` : o.region ? `${mienName(o.region)}, chưa rõ huyện` : "Đài Loan");

/** Tên đơn trên web là "Việc – Nơi". Nơi đã hiện riêng theo màu miền nên ở đây chỉ lấy phần việc. */
function jobName(o) {
  const t = tidy(o.title), m = /^(.*\S)\s*[–—-]\s*([^–—]+)$/.exec(t), p = m && plain(m[2]).replace(/^tp\.?\s*/, "").trim();
  const name = m && [o.county, o.region, "Đài Loan"].some(x => x && plain(x).replace(/^tp\.?\s*/, "") === p) ? m[1] : t;
  return cap((/…$/.test(name) ? name.replace(/^(.{12,}?[^.\s])\.\s[^.]*…$/, "$1") : name).replace(/[….\s]+$/, "")); // tin dài bị cắt giữa câu thì bỏ câu dở
}
/** Các ô khách hay hỏi mà tin tuyển dụng chưa ghi. */
const updating = o => [[o.fee_text, "chi phí"], [o.housing_text, "ăn ở"], [o.overtime_text, "tăng ca"]].filter(([v]) => !v).map(([, k]) => k);
/** Tin chỉ ghi trống "Tăng ca" thì hiểu là có tăng ca, chưa ghi bao nhiêu giờ. */
const overtimeShort = o => { const t = tidy(o.overtime_text).replace(/\btca\b/gi, "tăng ca"); return /^(?:có\s+)?(?:tăng ca|làm thêm)[\s.:,-]*$/i.test(t) ? "Có, chưa ghi số giờ" : cap(t.replace(/^(?:có\s+)?(?:tăng ca|làm thêm)\s*[:,-]?\s*(?=\S)/i, "")); };
const payShort = o => (known(o.total_income_min_ntd) ? incomeText(o) : known(o.base_salary_ntd) ? `${moneyPrimary(o.base_salary_ntd)}${o.salary_assumed ? " tạm ghi" : ""}` : "lương đang cập nhật");
const miniPlace = o => placeText(o), miniPay = o => `${esc(known(o.total_income_min_ntd) ? incomeText(o) : moneyPrimary(o.base_salary_ntd))}${o.salary_assumed && !known(o.total_income_min_ntd) ? "<small>tạm ghi</small>" : ""}`;

/** Điều khách khai thêm về mình: khóa, chữ trên nút, tên điều kiện, ô trong đơn, chữ khi đơn nhận, chữ khi đơn không nhận, giá trị làm khách không đạt. */
const ME_FLAGS = [["tattoo", "Có hình xăm", "Hình xăm", "accepts_tattoo", "Nhận người có hình xăm", "Không nhận hình xăm", false], ["returnee", "Từng đi Đài Loan", "Từng đi Đài Loan", "accepts_returnee", "Nhận người đi về rồi", "Không nhận người đi về rồi", false], ["noExp", "Chưa có kinh nghiệm", "Kinh nghiệm", "experience_required", "Cần có kinh nghiệm", "Không cần kinh nghiệm", true]];

// ===== Lọc và tìm =====
const S = { region: "", county: "", industry: "", lens: "all", q: "", needs: {}, base: 0, closed: false, sort: "", fee: 0, edu: 0, soon: 0, fly: 0 };
const NEEDS = [["fastFlight", "Bay nhanh", o => o.is_fast_flight], ["lowFee", "Phí thấp", o => o.is_low_fee], ["couple", "Nhận vợ chồng", o => o.couple_friendly === true], ["tattoo", "Nhận hình xăm", o => o.accepts_tattoo === true], ["short", "Nhận thấp bé", o => o.accepts_short === true], ["noExp", "Không cần kinh nghiệm", o => o.experience_required === false], ["returnee", "Nhận người đi về rồi", o => o.accepts_returnee === true]];
const LENS = { all: ["Tất cả", () => true], fit: ["Hợp với tôi", o => hasMe() && fits(o)], new: ["Mới đăng", isNew], urgent: ["Tuyển gấp", o => o.status === "urgent"], fly: ["Bay nhanh", o => o.is_fast_flight], soon: ["Sắp thi tuyển", o => THEM.soon[1](o, 14) === true], open: ["Còn hạn", conHan], noexp: ["Không cần kinh nghiệm", o => o.experience_required === false] };
const hayText = o => [o.code, o.title, o.county || o.region, mienName(o.region), o.industry, o.summary, o.company_name, o.location_detail, o.housing_text];
const searchUnits = () => [...Object.values(REGIONS).flat(), ...Object.keys(REGIONS).map(mienName)], hintWords = top => [...top("industry", 5), ...top("county", 5)].map(t => t.replace("TP. ", ""));
const whereText = () => (S.county ? ` ở ${S.county}` : S.region ? ` ở ${inMien(S.region)}` : "");
/** skip: bỏ qua một điều kiện, để đếm số đơn nếu khách đổi điều kiện đó. */
function pick(skip = "") {
  const q = skip === "q" || hieuQ() ? null : searcher(S.q);
  return ORDERS.filter(o => (S.closed && skip !== "closed" ? o.status === "closed" : o.status !== "closed")
    && (skip === "lens" || LENS[S.lens][1](o)) && (skip === "region" || !S.region || o.region === S.region) && (skip === "region" || skip === "county" || !S.county || o.county === S.county)
    && (skip === "industry" || !S.industry || o.industry === S.industry) && (skip === "base" || !S.base || (!o.salary_assumed && o.base_salary_ntd >= S.base))
    && NEEDS.every(([k, , f]) => skip === k || !S.needs[k] || f(o)) && (!q || q(o)) && quaLoc(o, skip));
}
function sorted(list) {
  const pay = o => o.total_income_max_ntd || (o.salary_assumed ? 0 : o.base_salary_ntd) || 0, by = { pay, ot: o => o.overtime_hours || 0 }[sapXep()], late = (a, b) => String(b.published_at).localeCompare(String(a.published_at));
  return list.slice().sort((a, b) => (by ? by(b) - by(a) : S.sort === "new" ? 0 : (b.status === "urgent") - (a.status === "urgent")) || late(a, b));
}
const setRegion = r => set({ region: S.region === r ? "" : r, county: "" });
const setCounty = c => set({ county: S.county === c ? "" : c });
function resetFilters() { $("f-q").value = ""; $("f-sort").value = ""; set({ region: "", county: "", industry: "", lens: "all", q: "", needs: {}, base: 0, closed: false, sort: "", fee: 0, edu: 0, soon: 0, fly: 0 }); if (isOpen("loc-sheet")) drawFilters(); }

// ===== Bản đồ chọn nơi làm =====
const MAIN = Object.keys(BAN_DO).filter(n => n !== "Bành Hồ");
const landPaths = (on = () => true, all = false) => Object.entries(BAN_DO).filter(([n]) => all || n !== "Bành Hồ").map(([n, v]) => `<path d="${v.d}" data-c="${esc(n)}" class="${mienCls(v.r)}${on(n, v) ? "" : " mo"}"/>`).join("");
function drawMap() {
  if (!Object.keys(REGIONS).length) REGIONS = Object.fromEntries(Object.keys(MIEN).map(r => [r, []])); // mạng chậm: chưa có dữ liệu vẫn vẽ được bản đồ
  const list = pick("region"), regions = countBy(list, "region"), here = S.region ? list.filter(o => o.region === S.region) : list, counties = countBy(list, "county"), el = $("map");
  if (!el.firstChild) { el.innerHTML = `<g class="nuoc">${[44, 27, 12].map(w => `<g stroke-width="${w}">${landPaths()}</g>`).join("")}</g><g class="dat">${landPaths()}</g><g class="ten"></g>`; el.onclick = e => { const n = e.target.dataset && e.target.dataset.c; if (!n) return; const r = BAN_DO[n].r; S.region === r ? setCounty(n) : set({ region: r, county: "" }); }; }
  el.querySelectorAll(".dat path").forEach(p => { const n = p.dataset.c, r = BAN_DO[n].r, dim = S.region ? r !== S.region || (S.county && S.county !== n) : false; p.classList.toggle("mo", dim); p.classList.toggle("vang", !!ORDERS.length && !dim && !counties[n]); });
  const fresh = ORDERS.filter(o => o.status !== "closed" && isNew(o)).length;
  el.parentNode.classList.toggle("phong", !!S.region);
  const names = S.region ? Object.keys(BAN_DO).filter(n => BAN_DO[n].r === S.region && n !== "Bành Hồ") : MAIN;
  zoomMap(pad(mapBox(names), S.region ? 12 : 9));
  const size = Math.max(MAP_VIEW[2] / (el.clientWidth || 156), MAP_VIEW[3] / (el.clientHeight || 260)) * 13.5;
  // Huyện nhiều đơn được ghi tên trước, tên nào đè lên tên đã ghi thì bỏ.
  const put = [], free = n => { const [x, y] = BAN_DO[n].c, w = n.replace("TP. ", "").length * size * 0.27; if (put.some(([a, b, c]) => Math.abs(a - x) < c + w && Math.abs(b - y) < size)) return false; put.push([x, y, w]); return true; };
  el.querySelector(".ten").innerHTML = S.region ? names.filter(n => counties[n] && (!S.county || S.county === n)).sort((a, b) => counties[b] - counties[a]).filter(free).map(n => `<text x="${BAN_DO[n].c[0]}" y="${BAN_DO[n].c[1]}" font-size="${size.toFixed(1)}" stroke-width="${(size / 4.5).toFixed(1)}">${esc(n.replace("TP. ", ""))}</text>`).join("") : "";
  $("bien-dau").innerHTML = S.region ? `<button type="button" class="ve-dao" onclick="setRegion('${esc(S.region)}')">${icon("i-trai", 17)}Toàn Đài Loan</button><h1 class="${mienCls(S.region)}">${esc(mienName(S.region))}</h1>` : `<h1>Làm việc ở đâu?</h1>${fresh && S.lens !== "new" ? `<button type="button" class="co-moi" onclick="set({lens:'new'});toResults()">${fresh} đơn mới từ lần trước${icon("i-phai", 14)}</button>` : ""}`;
  const row = (cls, name, sub, n, act, on) => `<button type="button" class="${cls}${on ? " chon" : ""}" aria-pressed="${!!on}" onclick="${act}"><span><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span><i>${ORDERS.length ? n : ""}</i></button>`;
  if (!S.region) { $("mien").innerHTML = Object.keys(REGIONS).map(r => row(mienCls(r), mienName(r), REGIONS[r].slice(0, 2).map(c => c.replace("TP. ", "")).join(", "), regions[r] || 0, `setRegion('${esc(r)}')`)).join(""); return; }
  const c = countBy(here, "county"), known_ = (REGIONS[S.region] || []).filter(n => c[n]).sort((a, b) => c[b] - c[a]);
  $("mien").innerHTML = known_.map(n => row(`gon ${mienCls(S.region)}`, n, "", c[n], `setCounty('${esc(n)}')`, S.county === n)).join("") + (c[""] ? `<p>${c[""]} đơn chưa ghi rõ huyện</p>` : "") + (known_.length ? "" : "<p>Chưa có đơn khớp ở miền này.</p>");
}

// ===== Loại việc, nhóm đơn, điều kiện đang lọc =====
const NGHE = { "Công xưởng": "factory", "Điện tử": "cpu", CNC: "cnc", "Cơ khí, thợ hàn": "han", "Xây dựng, lắp đặt": "xay", "Dệt may": "may", "Nông nghiệp": "trong", "Chăn nuôi": "nuoi", "Nấu ăn": "bep", "Hộ lý": "holy", "Giúp việc gia đình": "nha", "Đơn hàng khác": "khac" };
function active() {
  return [...qChips(), S.county ? [S.county, () => set({ county: "" }), "county"] : S.region && [mienName(S.region), () => set({ region: "" }), "region"], S.industry && [S.industry, () => set({ industry: "" }), "industry"],
    ...NEEDS.filter(([k]) => S.needs[k]).map(([k, t]) => [t, () => set({ needs: { ...S.needs, [k]: false } }), k]), S.base && [`Lương từ ${fmtNtd(S.base)}`, () => set({ base: 0 }), "base"], ...onExtra(), S.closed && ["Đơn đã hết hạn", () => set({ closed: false }), "closed"], S.lens !== "all" && [LENS[S.lens][0], () => set({ lens: "all" }), "lens"]].filter(Boolean);
}

function drawFilters() {
  const n = (k, f) => pick(k).filter(f).length, chip = (on, t, act, c) => `<button type="button" class="chip${on ? " chon" : ""}" aria-pressed="${!!on}" onclick="${act}">${t}${known(c) ? ` <i>${c}</i>` : ""}</button>`;
  const needs = NEEDS.map(([k, t, f]) => [k, t, n(k, f)]).filter(([k, , c]) => c || S.needs[k]);
  $("loc-body").innerHTML = `<h3>Điều kiện</h3><div class="chips">${needs.map(([k, t, c]) => chip(S.needs[k], t, `toggleNeed('${k}')`, c)).join("") || "<p>Các đơn đang khớp không ghi thêm điều kiện nào.</p>"}</div>
    <h3>Lương cơ bản</h3><div class="chips">${[0, 28000, 30000, 32000].map(v => chip(S.base === v, v ? `Từ ${fmtNtd(v)}` : "Tất cả", `filterSet({base:${v}})`)).join("")}</div>
    ${extraFilters(chip)}
    <h3>Tình trạng</h3><div class="chips">${chip(!S.closed, "Đang tuyển", "filterSet({closed:false})")}${chip(S.closed, "Đã hết hạn", "filterSet({closed:true,lens:'all'})")}</div>`;
  const c = pick().length; $("loc-xem").textContent = c ? `Xem ${c} đơn` : "Chưa có đơn khớp";
}

/** Lương cơ bản và thu nhập dự kiến là hai con số khác nhau: luôn ghi tên từng số, không để khách hiểu nhầm. */
function payHtml(o) {
  const total = known(o.total_income_min_ntd), base = known(o.base_salary_ntd), other = CURRENCY_MODE === "ntd" ? "vnd" : "ntd";
  return `<dl class="hai-luong"><div data-o="base_salary_ntd"><dt>Lương cơ bản</dt><dd><b>${esc(moneyPrimary(o.base_salary_ntd))}</b>${base ? `<span>${esc(moneyOther(o.base_salary_ntd))}</span>` : ""}${o.salary_assumed ? "<em>Tạm ghi, hỏi cán bộ</em>" : ""}</dd></div>${total ? `<div data-o="total_income_min_ntd"><dt>Thu nhập dự kiến</dt><dd><b>${esc(incomeText(o))}</b><span>${esc(incomeText(o, other))}</span><em>Theo tin tuyển dụng, không phải mức chắc chắn</em></dd></div>` : ""}</dl>`;
}
/** Mức khách mong: tin ghi tổng thu nhập thì so với tổng; chỉ có lương cơ bản thấp hơn mức đó thì chưa kết luận được. */
const duLuong = (o, v) => (known(o.total_income_max_ntd ?? o.total_income_min_ntd) ? (o.total_income_max_ntd ?? o.total_income_min_ntd) >= v : !o.salary_assumed && o.base_salary_ntd >= v ? true : null);
const bangHieu = () => ({ mien: REGIONS, nganh: INDUSTRIES, rate: NTD_TO_VND, nam: new Date().getFullYear(), tenMien: mienName });
const soRows = o => [["Lương cơ bản", known(o.base_salary_ntd) ? `${fmtNtd(o.base_salary_ntd)}${o.salary_assumed ? ", tạm ghi" : ""}` : "", o.salary_assumed ? 0 : o.base_salary_ntd || 0], ["Thu nhập dự kiến", known(o.total_income_min_ntd) ? incomeText(o, "ntd") : "", o.total_income_max_ntd || o.total_income_min_ntd || 0], ["Nơi làm", placeText(o)], ["Loại việc", o.industry], ["Tuyển", peopleText(o)], ["Tuổi", cap(rangeText(o.age_min, o.age_max, "tuổi"))], ["Chiều cao", cap(minText(o.height_male, o.height_female, "cm"))], ["Tăng ca", overtimeShort(o)], ["Ăn ở", o.housing_text && cap(tidy(o.housing_text))]];

function card(o) {
  const closed = o.status === "closed", who = [peopleText(o), rangeText(o.age_min, o.age_max, "tuổi"), minText(o.height_male, o.height_female, "cm")].filter(Boolean).join(", "), up = updating(o), fit = closed ? "" : fitLine(o);
  const fact = (i, t) => (t ? `<li>${icon(i, 17)}<span>${esc(t)}</span></li>` : "");
  return `<article class="don order-card ${mienCls(o.region)}${closed ? " dong" : ""}" data-id="${o.id}" onclick="openDetail(${o.id})">
    <div class="don-dau"><span class="o-nghe">${jobIcon(o)}</span><div><h3><button type="button" onclick="event.stopPropagation();openDetail(${o.id})">${esc(jobName(o))}</button></h3><p class="noi">${esc(placeText(o))}</p></div>${saveBtn(o)}</div>
    ${codeChip(o) || tag(o) || SEEN.includes(o.id) ? `<div class="nhans">${codeChip(o)}${tag(o)}${SEEN.includes(o.id) ? '<span class="nhan xem">Đã xem</span>' : ""}</div>` : ""}
    ${payHtml(o)}${staleLine(o)}
    <div class="don-giua"><ul class="y">${fact("i-nguoi", who)}${fact("i-gio", o.overtime_text && `Tăng ca: ${overtimeShort(o)}`)}${fact("i-giuong", o.housing_text && `Ăn ở: ${tidy(o.housing_text)}`)}${fact("i-tien", o.fee_text && `Phí: ${tidy(o.fee_text)}`)}${fact("i-lich", hanLine(o))}</ul>${cardPic(o)}</div>
    ${up.length ? `<p class="cho">Đang cập nhật: ${up.join(", ")}</p>` : ""}
    <div class="don-chan">${fit || `<span class="hop">${esc(o.industry || "")}</span>`}${cardTools(o)}</div>${cardButtons(o)}
  </article>`;
}

// ===== Chi tiết đơn: trả lời lần lượt các câu người lao động hay hỏi =====
/** Đơn gần giống: cùng huyện, cùng miền, cùng loại việc; đã nhập thông tin thì chỉ lấy đơn hợp. */
function similar(o) {
  const score = x => (x.industry === o.industry ? 3 : 0) + (x.county && x.county === o.county ? 3 : 0) + (x.region === o.region ? 1 : 0) + (x.status === "urgent" ? 0.5 : 0);
  return ORDERS.filter(x => x.id !== o.id && x.status !== "closed" && (!hasMe() || fits(x)) && !DETAIL.includes(x.id)).map(x => [score(x), x]).filter(([s]) => s >= 3).sort((a, b) => b[0] - a[0]).slice(0, 4).map(([, x]) => x);
}
function drawDetail() {
  const o = findOrder(last(DETAIL)); if (!o) return;
  const [x, y] = o.county && BAN_DO[o.county] ? BAN_DO[o.county].c : (([bx, by, w, h]) => [bx + w / 2, by + h / 2])(mapBox(MAIN.filter(n => !o.region || BAN_DO[n].r === o.region)));
  const all = picsOf(o), map = `<svg viewBox="${all.length ? `${(x - 92).toFixed(1)} ${(y - 34).toFixed(1)} 150 68" preserveAspectRatio="xMaxYMid slice` : `${(x - 96).toFixed(1)} ${(y - 84).toFixed(1)} 168 138`}" aria-hidden="true"><g class="dat">${landPaths((n, v) => (o.county ? n === o.county : v.r === o.region), o.county === "Bành Hồ")}</g></svg>`;
  const row = infoRow;
  const words = `
      ${codeChip(o) || tag(o) ? `<div class="nhans">${codeChip(o)}${tag(o)}</div>` : ""}
      <h2 id="ct-ten" data-o="title">${esc(jobName(o))}</h2>
      ${payHtml(o)}${staleLine(o)}${o.wage_note && !o.salary_assumed ? `<p class="luu-y">${esc(o.wage_note)}</p>` : ""}${picLink(o, all)}
      ${fitSection(o)}
      <section><h3>Công việc</h3><dl class="hang">${rowList("Việc làm", o.summary, 1, "summary")}${rowList("Yêu cầu", o.requirements, 0, "requirements")}${row("Số lượng", known(o.total_slots) ? `${o.total_slots} người` : "", 1, "total_slots")}${row("Tăng ca", overtimeShort(o), 1, "overtime_text")}${row("Hợp đồng", o.contract_text, 1, "contract_text")}</dl></section>
      <section><h3>Ăn ở và chi phí</h3><dl class="hang">${row("Ăn ở", o.housing_text && cap(tidy(o.housing_text)), 1, "housing_text")}${row("Chi phí đi", o.fee_text, 1, "fee_text")}</dl></section>
      <section><h3>Ai tuyển, tuyển thế nào</h3><dl class="hang">${row("Đơn vị tuyển", supplierText(o), 0, "supplier")}${row("Nhà máy", o.company_name && cap(tidy(o.company_name)), 1, "company_name")}${row("Địa điểm", o.location_detail || placeText(o), 0, "location_detail")}${row("Hình thức tuyển", o.interview_type, 0, "interview_type")}${row("Phỏng vấn", vnDate(o.interview_date), 0, "interview_date")}${row("Hạn nộp hồ sơ", vnDate(o.deadline), 1, "deadline")}${row("Số phiếu chấp thuận", o.approval_no, 1, "approval_no")}${row(o.officer ? "Cán bộ phụ trách" : "Tư vấn", contactName(o), 0, "officer_id")}</dl>
        <p class="nho-chu">Ô ghi "${UNKNOWN}" là tin tuyển dụng chưa nêu. Anh/chị hỏi cán bộ và xem hợp đồng trước khi quyết định.</p>
        <div class="bo-bot"><button type="button" class="btn btn-vien" onclick="copyCTV(${o.id})">${icon("i-chep", 18)}Copy tin</button></div></section>
      ${askSection(o)}${nearSection(o)}`;
  // Đơn có ảnh cho khách xem thì đầu trang mảnh lại, thêm phần Ảnh đơn bên cạnh phần chữ.
  if (all.length) drawPanes(o, all, headGon(o, mienCls(o.region), map, "place", o.county || mienName(o.region), o.county ? mienName(o.region) : "Chưa rõ huyện"), words); else { onePane(); $("ct-body").innerHTML = `${detailHead(o, map, o.county || mienName(o.region), o.county ? mienName(o.region) : "Chưa rõ huyện")}<div class="ct-than">${words}</div>`; }
  $("ct-foot").innerHTML = detailFoot(o);
}

function copyCTV(id) {
  const o = findOrder(id);
  if (!o) return;
  const line = (k, v) => (v ? `${k}: ${v}` : null);
  copyText([o.code ? `${o.code} – ${o.title}` : o.title, line("Nơi làm việc", placeText(o)), line("Tuyển", peopleText(o)), known(o.age_min) || known(o.age_max) ? line("Tuổi", rangeText(o.age_min, o.age_max, "tuổi")) : null, known(o.base_salary_ntd) ? line("Lương cơ bản", `${fmtNtd(o.base_salary_ntd)}/tháng${o.salary_assumed ? " (tạm ghi, hỏi lại cán bộ)" : ", chưa gồm tăng ca"}`) : null,
    linesOf(o.summary).length > 1 ? `Việc làm:\n${linesOf(o.summary).map(x => `- ${x}`).join("\n")}` : line("Việc làm", linesOf(o.summary)[0]), line("Tăng ca", o.overtime_text), line("Ăn ở", o.housing_text), line("Chi phí", o.fee_text), line("Hình thức tuyển", o.interview_type), line("Hạn nộp hồ sơ", vnDate(o.deadline)), o.supplier ? line("Đơn vị tuyển", o.supplier === "company" ? supplierText(o) : "đơn vị khác") : null].filter(Boolean).join("\n"), `Đã sao chép tin đơn${o.code ? ` ${o.code}` : ""}`);
}

const CHAT_MENU = {
  lao_dong: [["find", "Tìm đơn hợp với tôi", "form"], ["pay", "Lương ở Đài Loan", "Lương tối thiểu Đài Loan bao nhiêu?"], ["fee", "Chi phí đi", "Chi phí đi Đài Loan bao nhiêu?"], ["file", "Hồ sơ cần gì", "Hồ sơ cần giấy tờ gì?"], ["safe", "Tránh bị lừa", "Làm sao biết đơn thật?"], ["call", "Gặp cán bộ", "contact"]],
  ctv: [["find", "Tìm đơn cho ứng viên", "form"], ["post", "Soạn tin đăng Zalo", "post"], ["safe", "Khách sợ bị lừa", "Khách sợ bị lừa thì trả lời sao?"], ["fee", "Khách chê phí cao", "Khách chê phí cao thì trả lời sao?"], ["team", "Chính sách CTV", "Chính sách cộng tác viên thế nào?"], ["call", "Gặp cán bộ", "contact"]]
};

const CHAT_HI = { lao_dong: "Chào anh/chị. Tôi giúp tìm đơn hợp tuổi, chiều cao và trả lời câu hỏi về đi làm ở Đài Loan. Có sẵn tin hoặc ảnh đơn thì dán vào đây, tôi tìm đúng đơn đó.", ctv: "Chào anh/chị cộng tác viên. Tôi tìm đơn cho ứng viên, soạn tin đăng và gợi ý cách trả lời khách. Có sẵn tin hoặc ảnh đơn thì dán vào đây, tôi tìm đúng đơn đó." };
const ASK = { fit: ["Tôi có đủ điều kiện đơn", "không?"], post: ["Soạn tin Zalo đơn", ""], food: ["Ăn ở đơn", "thế nào?"], fee: ["Chi phí đơn", "thế nào?"], ot: ["Tăng ca đơn", "thế nào?"] };
const askList = () => [["Ăn ở thế nào?", "food"], ["Chi phí?", "fee"], ["Tăng ca?", "ot"]], chatPlaces = () => Object.keys(REGIONS);
const VOICE_EG = ["Nam 28 tuổi, cao 1 mét 65, muốn đi Đài Trung", "Có đơn nào cho vợ chồng không?"];
/** Gợi ý câu hỏi tiếp theo, bám theo thứ vừa trả lời. */
function followUps(r) {
  const form = [CHAT_PERSONA === "ctv" ? "Tìm cho ứng viên khác" : "Tìm đơn hợp với tôi", chatForm];
  if (r.orders.length === 1) { const id = r.orders[0].id; return [CHAT_PERSONA === "ctv" ? ["Soạn tin đăng", () => askOrder(id, "post")] : ["Tôi có đủ điều kiện không?", () => askOrder(id, "fit")], ["Ăn ở thế nào?", () => askOrder(id, "food")], ["Chi phí?", () => askOrder(id, "fee")], ["Tăng ca?", () => askOrder(id, "ot")], form].slice(r.draft ? 1 : 0); }
  if (r.orders.length > 1) return ["So sánh các đơn này", "Đơn nào lương cao nhất?", form];
  return [form, ...CHAT_QUICK];
}

/** Thẻ đơn trong khung chat. Lý do phù hợp lấy từ câu trả lời của trợ lý nên không lặp lại hai lần. */
function chatOrder(o, why) {
  return `<div class="chat-order"><div class="co-top">${o.code ? `<b>${esc(o.code)}</b>` : ""}<span>${esc(o.county || o.region || "Đài Loan")}</span></div><div class="co-title">${esc(o.title)}</div><div class="co-pay tabular">${known(o.base_salary_ntd) ? `${esc(moneyPrimary(o.base_salary_ntd))} <span>${esc(o.salary_assumed ? "tạm ghi, hỏi cán bộ" : moneyOther(o.base_salary_ntd))}</span>` : "Lương: hỏi cán bộ"}</div>${why ? `<div class="co-why">${esc(cap(why))}</div>` : ""}
    <div class="co-act"><button type="button" class="btn btn-vien" onclick="openDetail(${o.id})">Chi tiết</button><button type="button" class="btn btn-call" onclick="openContact(${o.id})">${ICON_CALL} Liên hệ</button></div></div>`;
}

function useMeta(m) { REGIONS = m.regions; NTD_TO_VND = m.ntd_to_vnd; $("rate-note").textContent = `Quy đổi: 1 Đài tệ (NT$) khoảng ${m.ntd_to_vnd} đồng.`; }
start();
