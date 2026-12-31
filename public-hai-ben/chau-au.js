/** Trang khách bên Châu Âu: tiền euro, bản đồ các nước, thẻ và trang đơn. Đơn nước ngoài châu Âu cũng nằm ở trang này nhưng không có trên bản đồ, khách chọn ở mục "Nước khác" dưới bản đồ. Phần giống bên Đài Loan nằm ở khach-chung.js. Không chứa chức năng quản trị. */
let COUNTRIES = [], EUR_TO_VND = 0, MONEY = {};

// ===== Tiền, nơi làm =====
/** Tỷ giá do công ty nhập ở Cài đặt. Chưa nhập thì chỉ hiện euro, web không tự lấy tỷ giá. */
let CURRENCY_MODE = store.get("hb_tien_eu", "eur");
const inVnd = o => EUR_TO_VND > 0 && o.currency === "EUR", num = v => Number(v).toLocaleString("vi-VN"), unit = o => MONEY[o.currency] || o.currency;
const range = (o, f) => { const a = o.salary_min, b = o.salary_max || a; return a === b ? f(a) : `${f(a)}–${f(b)}`; };
/** Tin chỉ ghi lương theo giờ ("6 euro/giờ"): mức đó nằm ở đầu ô nói thêm về lương. */
const hourPay = o => (!known(o.salary_min) && /\d[^;,]{0,24}\/\s*giờ/iu.test(o.salary_note || "") ? tidy((/^[^;(]+/.exec(o.salary_note) || [""])[0]) : "");
const payEur = o => (known(o.salary_min) ? `${range(o, num)} ${unit(o)}` : hourPay(o) || UNKNOWN), payVnd = o => `~${range(o, v => ((v * EUR_TO_VND) / 1e6).toFixed(1).replace(".", ","))} triệu`;
const showVnd = o => CURRENCY_MODE === "vnd" && inVnd(o) && known(o.salary_min), payMain = o => (showVnd(o) ? payVnd(o) : payEur(o));
const payShort = o => (known(o.salary_min) || hourPay(o) ? payMain(o) : "lương đang cập nhật"), miniPay = o => esc(payMain(o)), miniPlace = o => [tidy(o.employer), cityOf(o), o.country].filter(Boolean).join(", ");
/** Ghi chú lương. Dài quá thì chỉ để câu cần nhất cạnh số tiền ("mức trên là thu nhập dự kiến..."), các câu còn lại nằm ở phần quyền lợi trong trang đơn. */
function payNotes(o) {
  const hour = hourPay(o), note = hour ? tidy(o.salary_note).slice(hour.length).replace(/^[\s;,]+/, "").replace(/^\(([^()]*)\)/, "$1") : tidy(o.salary_note); if (!note || note.length <= 90) return { hour, first: note, rest: [] };
  const all = note.split(/\s*;\s*/).filter(Boolean), top = Math.max(0, all.findIndex(x => /mức trên/i.test(x))); return { hour, first: all[top], rest: all.filter((_, i) => i !== top) };
}
/** Tin nói rõ con số là thu nhập (gồm làm thêm) hay lương cơ bản thì ghi đúng tên đó; không nói rõ thì chỉ ghi Lương. */
const payName = o => { const t = plain(o.salary_note); return /thu nhap (?:tham khao|du kien)|muc tren la thu nhap/.test(t) ? "Thu nhập dự kiến" : /co ban|chua (?:tinh|gom) (?:lam them|tang ca)/.test(t) ? "Lương cơ bản" : "Lương"; };
function payHtml(o) {
  const { hour, first } = payNotes(o);
  return `<dl class="hai-luong"><div data-o="salary_min"><dt>${payName(o)}</dt><dd><b>${esc(payMain(o))}</b><span>${hour ? "" : known(o.salary_min) ? `một tháng${inVnd(o) ? `, ${esc(showVnd(o) ? payEur(o) : payVnd(o))}` : ""}` : "Hỏi cán bộ"}</span></dd></div></dl>${first && !/^(?:thu nhập (?:tham khảo|dự kiến)|cơ bản)$/i.test(first) ? `<p class="luong-phu" data-o="salary_note">${esc(cap(first))}</p>` : ""}`;
}
/** Chỉ so được lương trả bằng euro. Lương cơ bản thấp hơn mức khách mong thì chưa kết luận được, vì chưa tính làm thêm. */
const duLuong = (o, v) => (o.currency !== "EUR" || !known(o.salary_min) ? null : (o.salary_max || o.salary_min) >= v ? true : payName(o) === "Lương cơ bản" ? null : false);
const bangHieu = () => ({ eu: true, nuoc: [...COUNTRIES, ...farCountries()], nganh: INDUSTRIES, rate: EUR_TO_VND, nam: new Date().getFullYear() });
const soRows = o => [[ "Lương", known(o.salary_min) || hourPay(o) ? `${payEur(o)}${payName(o) === "Lương" ? "" : `, ${payName(o).toLowerCase()}`}` : "", o.currency === "EUR" ? o.salary_max || o.salary_min || 0 : 0], ["Nơi làm", placeText(o)], ["Loại việc", o.industry], ["Chủ sử dụng", o.employer && tidy(o.employer)], ["Tuyển", peopleText(o)], ["Tuổi", cap(rangeText(o.age_min, o.age_max, "tuổi"))], ["Chiều cao", cap(minText(o.height_male, o.height_female, "cm"))], ["Hợp đồng", o.contract_text && cap(tidy(o.contract_text))], ["Giờ làm", o.hours_text && cap(tidy(o.hours_text))], ["Chỗ ở", o.housing_text && cap(tidy(o.housing_text))], ["Ăn uống", o.meal_text && cap(tidy(o.meal_text))], ["Dự kiến bay", o.depart_text && cap(tidy(o.depart_text))]];
/** Các nghề của đơn: "Thợ hàn: 6 người; 968 euro/tháng" thành tên nghề và các ý sau. */
const jobsOf = o => linesOf(o.jobs_text).map(l => { const m = /^([^:]{2,90}):\s*(.+)$/.exec(l); return m ? [cap(m[1]), m[2].split(/;\s*/).filter(Boolean)] : [cap(l), []]; });
function setCurrency(m) { CURRENCY_MODE = m; store.set("hb_tien_eu", m); drawCurrency(); draw(); if (VIEW === "toi") drawMine(); if (DETAIL.length) drawDetail(); }
const drawCurrency = () => { document.querySelectorAll("[data-tien]").forEach(b => b.setAttribute("aria-pressed", b.dataset.tien === CURRENCY_MODE)); document.querySelector(".tien-doi").classList.toggle("hidden", !EUR_TO_VND); };

/** Bốn vùng của châu Âu, mỗi vùng một màu dùng thống nhất ở bản đồ, thẻ đơn và trang đơn. */
const VUNG = { "Bắc Âu": "bac", "Đông Âu": "trung", "Nam Âu": "nam", "Tây Âu": "dong" };
const toneOf = c => `m-${BAN_DO[c] ? VUNG[BAN_DO[c].r] : "khac"}`, tone = o => toneOf(o.country), cityOf = o => tidy(o.city).split(/[,;]/)[0].trim();
const placeText = o => [tidy(o.city), o.country].filter(Boolean).join(", ") || "Châu Âu", placeShort = o => [tidy(o.employer) || cityOf(o), o.country].filter(Boolean).join(", ") || "Châu Âu"; // nhiều chủ cùng tuyển một việc, phải thấy tên chủ mới biết là đơn nào
const jobName = o => cap(tidy(o.title).replace(/[….\s]+$/, ""));

/** Điều khách khai thêm về mình: khóa, chữ trên nút, tên điều kiện, ô trong đơn, chữ khi đơn cần, chữ khi đơn không cần, giá trị làm khách không đạt. */
const ME_FLAGS = [["noExp", "Chưa có kinh nghiệm", "Kinh nghiệm", "experience_required", "Cần có kinh nghiệm", "Không cần kinh nghiệm", true]];

// ===== Lọc và tìm =====
const S = { country: "", city: "", industry: "", lens: "all", q: "", needs: {}, base: 0, closed: false, sort: "", fee: 0, edu: 0, soon: 0, fly: 0 };
const NEEDS = [["noExp", "Không cần kinh nghiệm", o => o.experience_required === false], ["couple", "Nhận vợ chồng", o => o.couple_friendly === true], ["home", "Miễn phí chỗ ở", o => /mien phi/.test(plain(o.housing_text))], ["extend", "Được gia hạn hợp đồng", o => /gia han/.test(plain(o.contract_text))]];
const LENS = { all: ["Tất cả", () => true], fit: ["Hợp với tôi", o => hasMe() && fits(o)], new: ["Mới đăng", isNew], urgent: ["Tuyển gấp", o => o.status === "urgent"], soon: ["Sắp thi tuyển", o => THEM.soon[1](o, 14) === true], open: ["Còn hạn", conHan], noexp: ["Không cần kinh nghiệm", o => o.experience_required === false] };
const hayText = o => [o.code, o.title, o.country, o.city, BAN_DO[o.country] ? `${BAN_DO[o.country].r} châu Âu` : "nước khác", o.industry, o.employer, o.summary, o.jobs_text, o.requirements, o.housing_text];
/** Các nước ngoài bản đồ đang có đơn tuyển. */
const farCountries = () => [...new Set(ORDERS.filter(o => o.status !== "closed" && o.country && !BAN_DO[o.country]).map(o => o.country))];
const searchUnits = () => [...COUNTRIES, ...farCountries(), ...Object.keys(VUNG)], hintWords = top => [...top("country", 5), ...top("industry", 5)];
const whereText = () => (S.city ? ` ở ${S.city}` : S.country ? ` đi ${S.country}` : "");
/** skip: bỏ qua một điều kiện, để đếm số đơn nếu khách đổi điều kiện đó. */
function pick(skip = "") {
  const q = skip === "q" || hieuQ() ? null : searcher(S.q);
  return ORDERS.filter(o => (S.closed && skip !== "closed" ? o.status === "closed" : o.status !== "closed")
    && (skip === "lens" || LENS[S.lens][1](o)) && (skip === "country" || !S.country || o.country === S.country) && (skip === "country" || skip === "city" || !S.city || cityOf(o) === S.city)
    && (skip === "industry" || !S.industry || o.industry === S.industry) && (skip === "base" || !S.base || (o.currency === "EUR" && (o.salary_max || o.salary_min) >= S.base))
    && NEEDS.every(([k, , f]) => skip === k || !S.needs[k] || f(o)) && (!q || q(o)) && quaLoc(o, skip));
}
/** Xếp theo lương chỉ so được các đơn trả bằng euro, đơn trả tiền khác xếp sau. */
function sorted(list) {
  const pay = o => (o.currency === "EUR" ? o.salary_max || o.salary_min || 0 : 0), late = (a, b) => String(b.published_at).localeCompare(String(a.published_at));
  return list.slice().sort((a, b) => (sapXep() === "pay" ? pay(b) - pay(a) : S.sort === "new" ? 0 : (b.status === "urgent") - (a.status === "urgent")) || late(a, b));
}
const setCountry = c => set({ country: S.country === c ? "" : c, city: "" }), setCity = c => set({ city: S.city === c ? "" : c });
function resetFilters() { $("f-q").value = ""; $("f-sort").value = ""; set({ country: "", city: "", industry: "", lens: "all", q: "", needs: {}, base: 0, closed: false, sort: "", fee: 0, edu: 0, soon: 0, fly: 0 }); if (isOpen("loc-sheet")) drawFilters(); }

// ===== Bản đồ chọn nơi làm =====
/** Georgia nằm ngoài khung thường: chỉ khi có đơn ở đó mới nới khung, để bình thường bản đồ khỏi nhỏ đi. Nền chỉ vẽ tới x = 420. */
const ALL_EU = [4, 34, 352, 290], WIDE_EU = [4, 2, 416, 343], landPaths = cls => `<path class="nen" d="${NEN}"/>${Object.entries(BAN_DO).map(([n, v]) => `<path d="${v.d}" data-c="${esc(n)}" class="${toneOf(n)} ${cls(n)}"/>`).join("")}`;
let ALL_ROWS = false;
function drawMap() {
  const list = pick("country"), count = countBy(list, "country"), el = $("map"), most = (a, b) => count[b] - count[a], withJobs = COUNTRIES.filter(c => count[c]).sort(most), far = farCountries().filter(c => count[c]).sort(most), others = farCountries().length > 0;
  if (!el.firstChild) { el.innerHTML = `<g class="dat">${landPaths(() => "")}</g><g class="ten"></g>`; el.onclick = e => { const n = e.target.dataset && e.target.dataset.c; if (!n) return; if (ORDERS.some(o => o.country === n && o.status !== "closed")) setCountry(n); else showToast(`Chưa có đơn đi ${n}`); }; }
  el.querySelectorAll("[data-c]").forEach(p => { const n = p.dataset.c; p.classList.toggle("vang", !count[n]); p.classList.toggle("mo", !!S.country && S.country !== n); });
  const on = S.country && BAN_DO[S.country]; el.parentNode.classList.toggle("phong", !!on);
  // Nước nhỏ thì không phóng quá gần: vẫn phải thấy các nước bên cạnh để biết nước đó ở đâu.
  zoomMap(on ? (([x, y, w, h], c) => { const W = Math.max(w + 34, 120), H = W * ALL_EU[3] / ALL_EU[2]; return [Math.min(c[0] - W / 2, 420 - W), Math.min(c[1] - H / 2, 336 - H), W, H]; })(mapBox([S.country]), [(on.b[0] + on.b[2]) / 2, (on.b[1] + on.b[3]) / 2]) : count.Georgia ? WIDE_EU : ALL_EU);
  const size = Math.max(MAP_VIEW[2] / (el.clientWidth || 350), MAP_VIEW[3] / (el.clientHeight || 280)) * 14, put = [], free = n => { const [x, y] = BAN_DO[n].c, w = n.length * size * 0.27; if (put.some(([a, b, c]) => Math.abs(a - x) < c + w && Math.abs(b - y) < size)) return false; put.push([x, y, w]); return true; };
  el.querySelector(".ten").innerHTML = (on ? [S.country] : withJobs.filter(c => BAN_DO[c]).filter(free)).map(n => `<text x="${BAN_DO[n].c[0]}" y="${BAN_DO[n].c[1]}" font-size="${size.toFixed(1)}" stroke-width="${(size / 4.5).toFixed(1)}">${esc(n)}</text>`).join("");
  const fresh = ORDERS.filter(o => o.status !== "closed" && isNew(o)).length;
  $("bien-dau").innerHTML = S.country ? `<button type="button" class="ve-dao" onclick="setCountry(S.country)">${icon("i-trai", 17)}${others ? "Tất cả các nước" : "Cả châu Âu"}</button><h1 class="${toneOf(S.country)}">${esc(S.country)}</h1>` : `<h1>Đi nước nào?</h1>${fresh && S.lens !== "new" ? `<button type="button" class="co-moi" onclick="set({lens:'new'});toResults()">${fresh} đơn mới${icon("i-phai", 14)}</button>` : ""}`;
  const row = (cls, name, sub, n, i, on_) => `<button type="button" class="${cls}${on_ ? " chon" : ""}" aria-pressed="${!!on_}" data-i="${i}"><span><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span><i>${n}</i></button>`;
  if (!S.country) {
    const show = ALL_ROWS ? withJobs : withJobs.slice(0, 6), all = [...withJobs, ...far], line = c => row(toneOf(c), c, [...new Set(list.filter(o => o.country === c).map(o => cityOf(o) || o.industry).filter(Boolean))].slice(0, 2).join(", "), count[c], all.indexOf(c));
    $("mien").innerHTML = (show.map(line).join("") + (withJobs.length > show.length ? `<button type="button" class="m-khac" data-i="all"><span><b>Xem thêm ${withJobs.length - show.length} nước</b></span></button>` : "") + (far.length ? `<h2>Nước khác</h2>${far.map(line).join("")}` : "")) || (ORDERS.length ? "<p>Chưa có đơn khớp.</p>" : "");
    $("mien").onclick = e => { const b = e.target.closest("[data-i]"); if (!b) return; if (b.dataset.i === "all") { ALL_ROWS = true; drawMap(); } else setCountry(all[b.dataset.i]); }; return;
  }
  const here = list.filter(o => o.country === S.country), by = {}; for (const o of here) { const c = cityOf(o); if (c) by[c] = (by[c] || 0) + 1; }
  const cities = Object.keys(by).sort((a, b) => by[b] - by[a]), blank = here.filter(o => !cityOf(o)).length;
  $("mien").innerHTML = cities.map((c, i) => row(`gon ${toneOf(S.country)}`, c, "", by[c], i, S.city === c)).join("") + (blank ? `<p>${blank} đơn chưa ghi rõ thành phố</p>` : "") + (here.length ? "" : "<p>Chưa có đơn khớp ở nước này.</p>");
  $("mien").onclick = e => { const b = e.target.closest("[data-i]"); if (b) setCity(cities[b.dataset.i]); };
}

// ===== Loại việc, điều kiện đang lọc =====
const NGHE = { "Nông nghiệp": "trong", "Chăn nuôi": "nuoi", "Chế biến thực phẩm": "thucpham", "Công xưởng": "factory", "Cơ khí, thợ hàn": "han", "Xây dựng": "xay", "May mặc": "may", "Lái xe, kho vận": "xe", "Nhà hàng, khách sạn": "bep", "Chăm sóc người già": "holy", "Đơn hàng khác": "khac" };
/** Mỗi điều kiện đang bật: [tên, cách tắt, khóa để đếm nếu tắt]. */
function active() {
  return [...qChips(), S.city ? [S.city, () => set({ city: "" }), "city"] : S.country && [S.country, () => set({ country: "" }), "country"], S.industry && [S.industry, () => set({ industry: "" }), "industry"],
    ...NEEDS.filter(([k]) => S.needs[k]).map(([k, t]) => [t, () => set({ needs: { ...S.needs, [k]: false } }), k]), S.base && [`Lương từ ${num(S.base)} euro`, () => set({ base: 0 }), "base"], ...onExtra(), S.closed && ["Đơn đã ngừng tuyển", () => set({ closed: false }), "closed"], S.lens !== "all" && [LENS[S.lens][0], () => set({ lens: "all" }), "lens"]].filter(Boolean);
}
function drawFilters() {
  const n = (k, f) => pick(k).filter(f).length, chip = (on, t, act, c) => `<button type="button" class="chip${on ? " chon" : ""}" aria-pressed="${!!on}" onclick="${act}">${t}${known(c) ? ` <i>${c}</i>` : ""}</button>`, needs = NEEDS.map(([k, t, f]) => [k, t, n(k, f)]).filter(([k, , c]) => c || S.needs[k]);
  $("loc-body").innerHTML = `<h3>Điều kiện</h3><div class="chips">${needs.map(([k, t, c]) => chip(S.needs[k], t, `toggleNeed('${k}')`, c)).join("") || "<p>Các đơn đang khớp không ghi thêm điều kiện nào.</p>"}</div>
    <h3>Lương một tháng</h3><div class="chips">${[0, 700, 900, 1200].map(v => chip(S.base === v, v ? `Từ ${num(v)} euro` : "Tất cả", `filterSet({base:${v}})`)).join("")}</div>
    ${extraFilters(chip)}
    <h3>Tình trạng</h3><div class="chips">${chip(!S.closed, "Đang tuyển", "filterSet({closed:false})")}${chip(S.closed, "Đã ngừng tuyển", "filterSet({closed:true,lens:'all'})")}</div>`;
  const c = pick().length; $("loc-xem").textContent = c ? `Xem ${c} đơn` : "Chưa có đơn khớp";
}

// ===== Thẻ đơn và trang đơn =====
function card(o) {
  const closed = o.status === "closed", who = [peopleText(o), rangeText(o.age_min, o.age_max, "tuổi"), minText(o.height_male, o.height_female, "cm")].filter(Boolean).join(", "), up = [[o.fee_text, "chi phí"], [o.housing_text, "chỗ ở"], [o.contract_text, "hợp đồng"]].filter(([v]) => !v).map(([, k]) => k), fit = closed ? "" : fitLine(o);
  const fact = (i, t) => (t ? `<li>${icon(i, 17)}<span>${esc(t)}</span></li>` : "");
  return `<article class="don order-card ${tone(o)}${closed ? " dong" : ""}" data-id="${o.id}" onclick="openDetail(${o.id})">
    <div class="don-dau"><span class="o-nghe">${jobIcon(o)}</span><div><h3><button type="button" onclick="event.stopPropagation();openDetail(${o.id})">${esc(jobName(o))}</button></h3><p class="noi">${esc(placeText(o))}</p></div>${saveBtn(o)}</div>
    ${codeChip(o) || tag(o) || SEEN.includes(o.id) ? `<div class="nhans">${codeChip(o)}${tag(o)}${SEEN.includes(o.id) ? '<span class="nhan xem">Đã xem</span>' : ""}</div>` : ""}
    ${payHtml(o)}${staleLine(o)}
    <div class="don-giua"><ul class="y">${fact("i-nguoi", who)}${fact("i-cty", o.employer && `Chủ sử dụng: ${tidy(o.employer)}`)}${fact("i-lich", o.contract_text && `Hợp đồng: ${tidy(o.contract_text)}`)}${fact("i-giuong", o.housing_text && tidy(o.housing_text))}${fact("i-tien", o.fee_text && `Phí: ${tidy(o.fee_text)}`)}${fact("i-lich", hanLine(o))}</ul>${cardPic(o)}</div>
    ${up.length ? `<p class="cho">Đang cập nhật: ${up.join(", ")}</p>` : ""}
    <div class="don-chan">${fit || `<span class="hop">${esc(o.industry || "")}</span>`}${cardTools(o)}</div>${cardButtons(o)}
  </article>`;
}
/** Đơn gần giống: cùng thành phố, cùng nước, cùng loại việc; đã nhập thông tin thì chỉ lấy đơn hợp. */
function similar(o) {
  const score = x => (x.industry === o.industry ? 3 : 0) + (cityOf(x) && cityOf(x) === cityOf(o) ? 1 : 0) + (x.country === o.country ? 3 : 0) + (x.status === "urgent" ? 0.5 : 0);
  return ORDERS.filter(x => x.id !== o.id && x.status !== "closed" && (!hasMe() || fits(x)) && !DETAIL.includes(x.id)).map(x => [score(x), x]).filter(([s]) => s >= 3).sort((a, b) => b[0] - a[0]).slice(0, 4).map(([, x]) => x);
}
/** Giấy tờ của đơn, mỗi thứ một dòng. */
const docsOf = o => String(o.docs_text || "").split(/\s*[;\n]\s*/).map(tidy).filter(Boolean);
/** Bốn điều khách hỏi đầu tiên, viết ngắn thì thành ô nhỏ ngay dưới lương; viết dài thì để ở phần dưới. */
const shortFacts = o => [["i-nguoi", "Số lượng", known(o.total_slots) ? `${o.total_slots} người` : "", "total_slots"], ["i-lich", "Hợp đồng", tidy(o.contract_text), "contract_text"], ["i-gio", "Giờ làm", tidy(o.hours_text), "hours_text"], ["i-giuong", "Chỗ ở", tidy(o.housing_text), "housing_text"], ["i-giay", "Hạn nộp", vnDate(o.deadline), "deadline"]].filter(([, , v]) => v && v.length <= 30).slice(0, 4);
function drawDetail() {
  const o = findOrder(last(DETAIL)); if (!o) return; const all = picsOf(o);
  const jobs = jobsOf(o), say = v => v && cap(tidy(v)), facts = shortFacts(o), up = new Set(facts.map(f => f[3])), late = [], row = (k, v, always, name) => { if (!v && always) late.push([k, name]); return v && !up.has(name) ? infoRow(k, v, 0, name) : ""; }, part = (name, html) => (html ? `<section><h3>${name}</h3><dl class="hang">${html}</dl></section>` : "");
  const place = BAN_DO[o.country], [x, y] = place ? place.c : [180, 180], left = Math.min(Math.max(x - 60, 0), 270), top = Math.min(Math.max(y - 34, 6), 250), map = !place ? "" : `<svg viewBox="${left.toFixed(1)} ${top.toFixed(1)} 150 68" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><g class="dat">${landPaths(n => (n === o.country ? "" : "mo"))}</g></svg>`;
  const work = part("Công việc, yêu cầu", `${row("Số lượng", known(o.total_slots) ? `${o.total_slots} người` : "", 1, "total_slots")}${row("Việc làm", say(o.summary) || (jobs.length ? "" : jobName(o)), !jobs.length, "summary")}${rowList("Yêu cầu", o.requirements, 0, "requirements")}${row("Ngoại ngữ", say(o.language_text), 0, "language_text")}`);
  const good = part("Hợp đồng, quyền lợi", `${rowList("Cách tính lương", payNotes(o).rest.join("\n"), 0, "salary_note")}${row("Hợp đồng", say(o.contract_text), 1, "contract_text")}${row("Giờ làm", say(o.hours_text), 1, "hours_text")}${row("Làm thêm", say(o.overtime_text), 0, "overtime_text")}${row("Chỗ ở", say(o.housing_text), 1, "housing_text")}${row("Ăn uống", say(o.meal_text), 0, "meal_text")}${row("Vé máy bay", say(o.flight_text), 1, "flight_text")}${rowList("Quyền lợi khác", o.welfare_text, 0, "welfare_text")}${row("Chi phí đi", say(o.fee_text), 1, "fee_text")}`);
  const when = part("Cách tuyển và thời gian", `${row("Cách tuyển", say(o.interview_type), 1, "interview_type")}${row("Phỏng vấn", vnDate(o.interview_date), 0, "interview_date")}${row("Dự kiến bay", say(o.depart_text), 1, "depart_text")}${row("Hạn nộp hồ sơ", vnDate(o.deadline), 1, "deadline")}`);
  const papers = docsOf(o).length ? `<section data-o="docs_text"><h3>Giấy tờ hồ sơ yêu cầu</h3><ol class="giay">${docsOf(o).map(d => `<li>${esc(cap(d))}</li>`).join("")}</ol></section>` : (late.push(["Giấy tờ hồ sơ", "docs_text"]), "");
  const who = part("Ai tuyển", `${row("Đơn vị tuyển", supplierText(o), 0, "supplier")}${row("Chủ sử dụng", say(o.employer), 1, "employer")}${row("Nơi làm", placeText(o), 0, "city")}${row("Số phiếu chấp thuận", o.approval_no, 1, "approval_no")}${row(o.officer ? "Cán bộ phụ trách" : "Tư vấn", contactName(o), 0, "officer_id")}`);
  drawPanes(o, all, headGon(o, tone(o), map, "country", o.country || "Châu Âu", cityOf(o) || "Chưa rõ thành phố"), `
      <div class="ct-ten">${codeChip(o) || tag(o) ? `<div class="nhans">${codeChip(o)}${tag(o)}</div>` : ""}<h2 id="ct-ten" data-o="title">${esc(jobName(o))}</h2>${payHtml(o)}${staleLine(o)}</div>
      ${facts.length ? `<dl class="o-nhanh">${facts.map(([i, k, v, name]) => `<div data-o="${name}">${icon(i, 18)}<dt>${k}</dt><dd>${esc(cap(v))}</dd></div>`).join("")}</dl>` : ""}
      ${picLink(o, all)}
      ${jobs.length ? `<section data-o="jobs_text"><h3>${jobs.length > 1 ? `${jobs.length} nghề đang tuyển` : "Nghề đang tuyển"}</h3><ol class="nghe-ds">${jobs.map(([n, l]) => `<li><b>${esc(n)}</b>${l.map(x => `<span>${esc(cap(x))}</span>`).join("")}</li>`).join("")}</ol></section>` : ""}
      ${fitSection(o)}${work}${good}${when}${papers}${who}
      <div class="ct-cuoi">${late.length ? `<p class="cho"><b>${UNKNOWN}:</b> ${late.map(([k, name]) => `<span data-o="${name}">${esc(k.toLowerCase())}</span>`).join(", ")}. Tin tuyển dụng chưa nêu các mục này.</p>` : ""}<p class="nho-chu">Anh/chị hỏi cán bộ và xem hợp đồng trước khi quyết định.</p><button type="button" class="btn btn-vien" onclick="copyCTV(${o.id})">${icon("i-chep", 18)}Copy tin</button></div>
      ${askSection(o)}${nearSection(o)}`);
  $("ct-foot").innerHTML = detailFoot(o);
}
function copyCTV(id) {
  const o = findOrder(id); if (!o) return;
  const line = (k, v) => (v ? `${k}: ${tidy(v)}` : null);
  copyText([o.code ? `${o.code} – ${o.title}` : o.title, line("Nơi làm việc", placeText(o)), line("Chủ sử dụng", o.employer), linesOf(o.jobs_text).length ? `Các nghề tuyển:\n${linesOf(o.jobs_text).map(x => `- ${x}`).join("\n")}` : null, line("Tuyển", peopleText(o)), known(o.age_min) || known(o.age_max) ? line("Tuổi", rangeText(o.age_min, o.age_max, "tuổi")) : null, line("Chiều cao", minText(o.height_male, o.height_female, "cm")),
    known(o.salary_min) ? line("Lương", `${payEur(o)}/tháng${o.salary_note ? `, ${o.salary_note}` : ""}`) : line("Lương", o.salary_note), line("Yêu cầu", linesOf(o.requirements).join("; ")), line("Hợp đồng", o.contract_text), line("Giờ làm", o.hours_text), line("Chỗ ở", o.housing_text), line("Ăn uống", o.meal_text), line("Vé máy bay", o.flight_text), line("Quyền lợi khác", linesOf(o.welfare_text).join("; ")), line("Chi phí", o.fee_text), line("Cách tuyển", o.interview_type), line("Hạn nộp hồ sơ", vnDate(o.deadline)), line("Số phiếu chấp thuận", o.approval_no), docsOf(o).length ? `Giấy tờ cần có:\n${docsOf(o).map((d, i) => `${i + 1}. ${d}`).join("\n")}` : null, `Xem đơn: ${orderUrl(o)}`].filter(Boolean).join("\n"), `Đã sao chép tin đơn${o.code ? ` ${o.code}` : ""}`);
}

// ===== Trợ lý =====
const euAndMore = () => `châu Âu${farCountries().length ? " và nước khác" : ""}`;
const CHAT_HI = {
  get lao_dong() { return `Chào anh/chị. Tôi giúp tìm đơn đi ${euAndMore()} hợp tuổi, chiều cao và trả lời câu hỏi về từng đơn. Có sẵn tin hoặc ảnh đơn thì dán vào đây, tôi tìm đúng đơn đó.`; },
  get ctv() { return `Chào anh/chị cộng tác viên. Tôi tìm đơn cho ứng viên, soạn tin đăng và trả lời chi tiết từng đơn ${euAndMore()}. Có sẵn tin hoặc ảnh đơn thì dán vào đây, tôi tìm đúng đơn đó.`; }
};
const CHAT_MENU = {
  lao_dong: [["find", "Tìm đơn hợp với tôi", "form"], ["pay", "Lương các đơn", "Lương các đơn bao nhiêu?"], ["file", "Hồ sơ cần gì", "Hồ sơ cần giấy tờ gì?"], ["safe", "Đơn có thật không", "Số phiếu của đơn, đơn có thật không?"], ["fee", "Chi phí đi", "Chi phí đi bao nhiêu?"], ["call", "Gặp cán bộ", "contact"]],
  ctv: [["find", "Tìm đơn cho ứng viên", "form"], ["post", "Soạn tin đăng Zalo", "post"], ["file", "Hồ sơ cần gì", "Hồ sơ cần giấy tờ gì?"], ["pay", "Lương các đơn", "Lương các đơn bao nhiêu?"], ["safe", "Khách sợ bị lừa", "Số phiếu của đơn, đơn có thật không?"], ["call", "Gặp cán bộ", "contact"]]
};
const ASK = { fit: ["Tôi có đủ điều kiện đơn", "không?"], post: ["Soạn tin Zalo đơn", ""], food: ["Ăn ở đơn", "thế nào?"], doc: ["Hồ sơ đơn", "cần gì?"], fly: ["Đơn", "bao lâu thì bay?"], fee: ["Chi phí đơn", "thế nào?"] };
/** Câu hỏi sẵn cho một đơn: các mục có trong ghi chú của đơn trước, rồi tới câu ai cũng hỏi. */
const askList = o => { const t = (o.topics || []).map((x, i) => [x, `t${i}`]), has = r => t.some(([x]) => r.test(plain(x))); return [...t, ...(has(/an o|cho o|nha o/) ? [] : [["Ăn ở thế nào?", "food"]]), ...(has(/ho so|giay to/) ? [] : [["Hồ sơ cần gì?", "doc"]]), ...(has(/bay|xuat canh/) ? [] : [["Bao lâu thì bay?", "fly"]])].slice(0, 9); };
const chatPlaces = () => [...new Set(ORDERS.filter(o => o.status !== "closed" && o.country).map(o => o.country))];
const VOICE_EG = ["Nam 30 tuổi, cao 1 mét 65, muốn đi Hy Lạp", "Hồ sơ cần những gì?"];
/** Gợi ý câu hỏi tiếp theo, bám theo thứ vừa trả lời. */
function followUps(r) {
  const form = [CHAT_PERSONA === "ctv" ? "Tìm cho ứng viên khác" : "Tìm đơn hợp với tôi", chatForm];
  if (r.orders.length === 1) { const o = findOrder(r.orders[0].id); return [CHAT_PERSONA === "ctv" ? ["Soạn tin đăng", () => askOrder(o.id, "post")] : ["Tôi có đủ điều kiện không?", () => askOrder(o.id, "fit")], ...askList(o).slice(0, 5).map(([t, k]) => [t, () => askOrder(o.id, k)]), form].slice(r.draft ? 1 : 0); }
  return [form, ...CHAT_QUICK];
}
/** Thẻ đơn trong khung chat. */
function chatOrder(o) {
  return `<div class="chat-order"><div class="co-top">${o.code ? `<b>${esc(o.code)}</b>` : ""}<span>${esc([cityOf(o), o.country].filter(Boolean).join(", "))}</span></div><div class="co-title">${esc(jobName(o))}</div><div class="co-pay tabular">${esc(payMain(o))}${o.employer ? ` <span>${esc(tidy(o.employer))}</span>` : ""}</div>
    <div class="co-act"><button type="button" class="btn btn-vien" onclick="openDetail(${o.id})">Chi tiết</button><button type="button" class="btn btn-call" onclick="openContact(${o.id})">${ICON_CALL} Liên hệ</button></div></div>`;
}

function useMeta(m) { COUNTRIES = m.countries; MONEY = m.money || {}; EUR_TO_VND = m.eur_to_vnd || 0; $("rate-note").textContent = EUR_TO_VND ? `Quy đổi: 1 euro khoảng ${num(EUR_TO_VND)} đồng.` : ""; }
start();
// Mở link của một đơn đã tuyển xong: máy chủ đưa về đây, nói rõ vì sao không thấy đơn đó.
if (new URLSearchParams(location.search).has("tuyen-xong")) { history.replaceState(history.state, "", location.pathname); showToast("Đơn anh/chị vừa mở đã tuyển đủ người. Mời xem các đơn đang tuyển bên dưới.", 8000); }
