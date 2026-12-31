/**
 * Phần dùng chung của hai trang khách: Đài Loan (khach.js) và Châu Âu (chau-au.js). Nạp trước tệp của từng trang.
 * Tệp của trang phải có: S, NEEDS, LENS, ORDERS dùng qua pick(), sorted(), active(); NGHE, ME_FLAGS, CHAT_MENU, CHAT_HI, ASK, VOICE_EG; tone, placeText, placeShort, jobName, payShort, miniPay, miniPlace, payHtml, card, checks,
 * hayText, searchUnits, hintWords, whereText, similar, drawMap, drawFilters, drawDetail, resetFilters, copyCTV, followUps, chatOrder, chatPlaces, useMeta. Cuối tệp gọi start().
 */
const API_BASE = String((window.TW_CONFIG || {}).apiBase || "").replace(/\/+$/, "");
const NO_SERVER = !API_BASE && (location.hostname.endsWith("github.io") || location.protocol === "file:");
/** Hai bên khác nhau ở đường hỏi máy chủ và chỗ nhớ trên máy khách. Máy chủ ghi data-ben vào thẻ html (server/app.js). */
const EU = document.documentElement.dataset.ben === "chau_au";
const BEN = EU ? { meta: "/api/public/eu/meta", orders: "/api/public/eu/orders", don: "/hai-ben/chau-au/don/", market: "chau_au", luu: "hb_luu_eu", xem: "hb_xem_eu", lan: "hb_lan_eu", noi: "châu Âu" }
  : { meta: "/api/public/meta", orders: "/api/public/orders", don: "/hai-ben/don/", market: "dai_loan", luu: "hb_luu", xem: "hb_xem", lan: "hb_lan", noi: "Đài Loan" };
let HOTLINES = [], COMPANY = {}, INDUSTRIES = [], OFFICERS = [], ORDERS = [], LEAD_FORM = { enabled: false }, COMPLAINT = { enabled: false }, CAMERA_ON = false;

const $ = id => document.getElementById(id);
const PHONE = window.matchMedia("(max-width: 900px)");
const icon = (n, s = 20) => `<svg class="ic" width="${s}" height="${s}" aria-hidden="true"><use href="#${n}"/></svg>`;
function esc(v) { return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
const last = a => a[a.length - 1]; // iPhone cũ chưa có a.at(-1)
const known = v => v !== null && v !== undefined && v !== "";
const cap = s => s.replace(/^[^\p{L}\p{N}]*\p{L}/u, c => c.toUpperCase());

// ===== Nhớ trên máy của khách: không gửi đi đâu, xóa được ở mục Của tôi =====
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* máy chặn lưu thì vẫn dùng bình thường, chỉ không nhớ */ } }
};
let ME = store.get("hb_toi", {}), SAVED = store.get(BEN.luu, []), SEEN = store.get(BEN.xem, []);
/** Mốc "lần trước": mở lại sau 30 phút mới tính là một lần mới, để đơn mới không mất dấu khi khách ra vào liên tục. */
const visit = () => { const t = Date.now(), v = store.get(BEN.lan, null), base = v ? (t - v.last > 30 * 60e3 ? v.last : v.base) : 0; store.set(BEN.lan, { base, last: t }); return base; };
let SINCE = visit();

/** Admin, cán bộ đã đăng nhập trên máy này thì máy chủ trả kèm mã đơn. Khách không có mã nên mọi chỗ hiện mã tự ẩn. */
function staffToken() { try { return localStorage.getItem("hb_phien") || ""; } catch { return ""; } }
const codeChip = o => (o.code ? `<span class="ma">${esc(o.code)}</span>` : "");

async function api(url, options = {}) {
  if (NO_SERVER) throw new Error("Web chưa được nối với máy chủ.");
  let res;
  try { res = await fetch(API_BASE + url, { ...options, headers: { ...(options.body ? { "Content-Type": options.raw ? "application/octet-stream" : "application/json" } : {}), ...(url.startsWith(BEN.orders) && staffToken() ? { Authorization: `Bearer ${staffToken()}` } : {}) } }); }
  catch { throw new Error("Không kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || "Máy chủ đang bận, vui lòng thử lại."); err.status = res.status; throw err; }
  return data;
}
/** Không có máy chủ hoặc mất kết nối thì báo rõ, không bao giờ hiện dữ liệu thay thế. */
function showNotice(title, text, retry) {
  $("site-notice").innerHTML = `<div class="bao"><strong>${esc(title)}</strong><span>${esc(text)}</span>${retry ? '<button type="button" class="btn btn-vien" onclick="boot()">Thử lại</button>' : ""}</div>`;
  $("site-notice").classList.remove("hidden");
}
let toastTimer = null;
function showToast(msg, ms = 3000) { const el = $("toast"); el.textContent = msg; el.classList.remove("hidden"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add("hidden"), ms); }

// ===== Chữ trong đơn =====
/** Tin tuyển dụng không ghi thì nói thẳng là đang cập nhật, không đoán. */
const UNKNOWN = "Đang cập nhật";
const plain = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
/** Chữ trong tin Zalo hay lẫn cờ, sao, dấu cách thừa: dọn cho dễ đọc, không đổi nội dung. */
const tidy = s => String(s || "").replace(/[\u{1F1E6}-\u{1F1FF}]{2}|[♦★☆◆●■►▶✅❤]/gu, " ").replace(/，/g, ", ").replace(/[ \t]+([,.;:])/g, "$1").replace(/([,;])(?=[^\s\d])/g, "$1 ").replace(/([,;:])\s*[-–•+]\s*(?=\p{L})/gu, "$1 ").replace(/(\d)\s*[-–]\s*(?=\d)/g, "$1–").replace(/([.!?])\1+/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
const shortName = o => { const t = String(o.title || "").replace(/\s*[（(][^）)]*[）)]/g, "").trim(); return t.length > 60 ? `${t.slice(0, 60).replace(/\s+\S*$/, "")}...` : t; };
const rangeText = (a, b, unit) => (known(a) && known(b) ? `${a}–${b} ${unit}` : known(b) ? `đến ${b} ${unit}` : known(a) ? `từ ${a} ${unit}` : "");
const minText = (m, f, unit) => (known(m) && known(f) ? (m === f ? `từ ${m} ${unit}` : `nam từ ${m}, nữ từ ${f} ${unit}`) : known(m) ? `nam từ ${m} ${unit}` : known(f) ? `nữ từ ${f} ${unit}` : "");
const peopleText = o => `${o.gender || "Nam, nữ: đang cập nhật"}${known(o.total_slots) ? `, ${o.total_slots} người` : ""}`;
const vnDate = d => (d ? d.split("-").reverse().join("/") : "");
/** Khách phải biết đơn do công ty đang đứng tên web tuyển hay của đơn vị khác. Chưa ai xác nhận thì nói chưa xác nhận. */
const supplierText = o => (o.supplier === "company" ? `${COMPANY.short || COMPANY.name || "Công ty"} trực tiếp tuyển` : o.supplier === "other" ? "Đơn vị khác tuyển, anh/chị hỏi cán bộ tên và giấy phép của đơn vị đó" : "Đang cập nhật, anh/chị hỏi cán bộ trước khi nộp hồ sơ");
const isNew = o => SINCE > 0 && Date.parse(o.published_at) > SINCE;
const findOrder = id => ORDERS.concat(CHAT_ORDERS).find(o => o.id === Number(id));
/** Nhận ra một đơn trong ba dòng: việc gì, ở đâu, lương bao nhiêu. Dùng ở thanh trợ lý, khung nói và khung trò chuyện, để khách luôn biết đang hỏi về đơn nào. */
const whichOrder = (o, lead) => `<small>${esc(lead)}${o.code ? ` ${esc(o.code)}` : ""}</small><b>${esc(jobName(o))}</b><em><span>${esc(placeShort(o))}</span><i>${esc(payShort(o))}</i></em>`;

// ===== So điều kiện của đơn với thông tin khách đã nhập =====
const hasMe = (m = toi()) => !!(m.who || m.age || m.height || m.weight || ME_FLAGS.some(([k]) => m[k])); // toi() ở tim-hop.js: thông tin đã lưu cộng điều vừa nói trong ô tìm
const WHO = { Nam: "Nam", "Nữ": "Nữ", couple: "Vợ chồng" };
/** Mỗi dòng: tên điều kiện, đơn cần gì, kết quả ok (đạt), no (không đạt), ask (cần hỏi cán bộ), "" (khách chưa nhập). */
function checks(o, me = toi()) {
  const rows = [], add = (name, need, state) => rows.push({ name, need, state }), w = me.who, mixed = o.gender === "Nam / Nữ";
  if (w === "couple") add("Vợ chồng", o.couple_friendly === true ? "Nhận vợ chồng" : o.couple_friendly === false ? "Không nhận vợ chồng" : o.gender ? `Tuyển ${o.gender.toLowerCase()}, chưa ghi vợ chồng` : UNKNOWN, o.couple_friendly === true ? "ok" : o.couple_friendly === false || (o.gender && !mixed) ? "no" : "ask");
  else add("Nam, nữ", o.gender || UNKNOWN, !w ? "" : !o.gender ? "ask" : mixed || o.gender === w ? "ok" : "no");
  const age = rangeText(o.age_min, o.age_max, "tuổi");
  add("Tuổi", cap(age) || UNKNOWN, !me.age ? "" : !age ? "ask" : (!o.age_min || me.age >= o.age_min) && (!o.age_max || me.age <= o.age_max) ? "ok" : "no");
  for (const [name, k, unit] of [["Chiều cao", "height", "cm"], ["Cân nặng", "weight", "kg"]]) {
    const m = o[`${k}_male`], f = o[`${k}_female`], need = w === "Nam" ? m : w === "Nữ" ? f : null, text = minText(m, f, unit);
    if (!text && k === "weight" && !me.weight) continue;
    add(name, cap(text) || UNKNOWN, !me[k] || w === "couple" ? "" : !known(need) ? "ask" : me[k] >= need ? "ok" : "no");
  }
  const tri = (name, v, yes, no, mine, bad) => { if (known(v) || mine) add(name, v === true ? yes : v === false ? no : UNKNOWN, !mine ? "" : !known(v) ? "ask" : v === bad ? "no" : "ok"); };
  for (const [k, , name, field, yes, no, bad] of ME_FLAGS) tri(name, o[field], yes, no, me[k], bad);
  const hoc = docThem(o).hoc, cua = S.edu || (hieuQ() || {}).edu; if (known(hoc) || cua) add("Học vấn", !known(hoc) ? UNKNOWN : hoc ? `Từ ${HIEU.HOC[hoc].toLowerCase()}` : HIEU.HOC[0], !cua ? "" : !known(hoc) ? "ask" : hoc <= cua ? "ok" : "no");
  return rows;
}
const fits = (o, me = toi()) => !checks(o, me).some(r => r.state === "no");

// ===== Tìm và lọc, làm ngay trên máy khách nên bấm là ra, không chờ mạng =====
/** Cùng một việc nhưng mỗi vùng gọi một kiểu. */
const SAME = [["heo", "lợn"], ["điều dưỡng", "hộ lý"], ["chăm người già", "chăm sóc người già"], ["osin", "giúp việc"], ["phụ bếp", "nấu ăn"], ["công nhân", "công xưởng"], ["may mặc", "dệt may"], ["thợ hồ", "xây dựng"]];
const words = s => s.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const hay = new Map();
function hayOf(o) { if (!hay.has(o)) { const t = words(hayText(o).filter(Boolean).join(" ").toLowerCase().normalize("NFC")); hay.set(o, [` ${t} `, ` ${plain(t)} `]); } return hay.get(o); }
/** Gõ có dấu thì so có dấu, gõ không dấu cũng ra. Ưu tiên đúng cả từ ("hàn" không ra "hàng"), không có mới lấy từ đang gõ dở. */
let SEARCH = {}; // một lần gõ chữ thì nhiều chỗ cùng cần kết quả tìm: tính một lần rồi dùng chung
function searcher(q) { if (SEARCH.q !== q || SEARCH.of !== ORDERS) SEARCH = { q, of: ORDERS, f: makeSearch(q) }; return SEARCH.f; }
function makeSearch(q) {
  let t = words(q.toLowerCase().normalize("NFC")); if (!t) return null;
  for (const [a, b] of SAME) t = ` ${t} `.replace(` ${a} `, ` ${b} `).trim();
  // Tên nơi làm, nhóm việc là một cụm: "đài nam" không được ra đơn ở Đài Trung có chữ "nam".
  const units = []; t = ` ${t} `;
  for (const p of [...searchUnits(), ...INDUSTRIES].map(x => words(x.toLowerCase().normalize("NFC").replace("tp.", ""))).sort((a, b) => b.length - a.length)) for (const f of [p, plain(p)]) if (t.includes(` ${f} `)) { units.push(f); t = t.replace(` ${f} `, "  "); }
  const ws = [...units, ...t.split(" ").filter(Boolean)], test = whole => o => ws.every((w, i) => { const flat = w === plain(w), h = hayOf(o)[flat ? 1 : 0]; return h.includes(whole || i < ws.length - 1 ? ` ${w} ` : ` ${w}`); });
  return ORDERS.some(test(true)) ? test(true) : test(false);
}
const countBy = (list, k) => { const c = {}; for (const o of list) c[o[k] || ""] = (c[o[k] || ""] || 0) + 1; return c; };

const PAGE_SIZE = 12;
let SHOWN = PAGE_SIZE;
/** Khách chọn nơi, chọn việc bằng tay thì ý cùng loại trong câu đang tìm nhường chỗ. */
function set(patch) { for (const k in O_CAU) if (patch[k] && hieuQ()) for (const x of O_CAU[k]) BO_Y.k[x] = 1; Object.assign(S, patch); SHOWN = PAGE_SIZE; draw(); }
const setIndustry = i => set({ industry: S.industry === i ? "" : i });
const setLens = l => (l === "fit" && !hasMe() ? openMe() : set({ lens: l }));
function toResults() { const el = document.querySelector(".tim-phai"), y = el.getBoundingClientRect().top + scrollY - (PHONE.matches ? 68 : 76); if (PHONE.matches || scrollY > y) scrollTo({ top: Math.max(0, y), behavior: "smooth" }); }

// ===== Bản đồ =====
const mapBox = names => { const b = names.map(n => BAN_DO[n].b), x = Math.min(...b.map(v => v[0])), y = Math.min(...b.map(v => v[1])), X = Math.max(...b.map(v => v[2])), Y = Math.max(...b.map(v => v[3])); return [x, y, X - x, Y - y]; };
const pad = ([x, y, w, h], p) => [x - p, y - p, w + 2 * p, h + 2 * p];
let MAP_VIEW = null, MAP_ANIM = 0;
/** Phóng bản đồ tới miền đang chọn. Máy đặt giảm chuyển động thì đổi ngay. */
function zoomMap(to) {
  const el = $("map"), from = MAP_VIEW || to; cancelAnimationFrame(MAP_ANIM); MAP_VIEW = to;
  if (from === to || String(from) === String(to) || matchMedia("(prefers-reduced-motion: reduce)").matches) return el.setAttribute("viewBox", to.join(" "));
  const t0 = performance.now(), step = t => { const k = Math.min(1, (t - t0) / 420), e = 1 - (1 - k) ** 3; el.setAttribute("viewBox", from.map((v, i) => (v + (to[i] - v) * e).toFixed(2)).join(" ")); if (k < 1) MAP_ANIM = requestAnimationFrame(step); };
  MAP_ANIM = requestAnimationFrame(step);
}

// ===== Loại việc, nhóm đơn, điều kiện đang lọc =====
const jobIcon = (o, s = 24) => icon(`n-${NGHE[o.industry] || "khac"}`, s);
function drawJobs() {
  const c = countBy(pick("industry"), "industry"), all = countBy(ORDERS.filter(o => o.status !== "closed"), "industry");
  $("nghe").innerHTML = INDUSTRIES.filter(i => all[i]).sort((a, b) => all[b] - all[a]).map(i => `<button type="button" class="${S.industry === i ? "chon" : ""}${c[i] ? "" : " het"}" aria-pressed="${S.industry === i}" onclick="setIndustry('${esc(i)}')">${icon(`n-${NGHE[i] || "khac"}`, 28)}<span>${esc(i)}</span><i>${c[i] || 0}</i></button>`).join("");
}
function drawMeLine() {
  const m = toi(), bits = [WHO[m.who], m.age && `${m.age} tuổi`, m.height && `cao ${m.height} cm`, m.weight && `${m.weight} kg`, ...ME_FLAGS.map(([k, t]) => m[k] && t.toLowerCase())].filter(Boolean);
  $("toi-dong").innerHTML = hasMe() ? `<button type="button" class="toi-co" onclick="openMe()">${icon("f-nguoi", 22)}<span><small>Đang tìm cho</small><b>${esc(cap(bits.join(", ")))}</b></span><em>Sửa</em></button>`
    : `<h2 class="nho">Anh/chị là</h2><div class="ai" role="group" aria-label="Anh/chị là">${Object.entries(WHO).map(([k, t]) => `<button type="button" onclick="openMe('${k}')">${t}</button>`).join("")}</div>`;
}
function drawLens() {
  const base = pick("lens"), n = Object.fromEntries(Object.entries(LENS).map(([k, [, f]]) => [k, base.filter(f).length]));
  $("lens").innerHTML = Object.entries(LENS).filter(([k]) => k === "all" || k === "fit" || k === S.lens || n[k]).map(([k, [t]]) => `<button type="button" class="${S.lens === k ? "chon" : ""}" aria-pressed="${S.lens === k}" onclick="setLens('${k}')">${t}${k === "fit" && !hasMe() ? "" : ` <i>${n[k]}</i>`}</button>`).join("");
}
/** Mỗi điều kiện đang bật: [tên, cách tắt, khóa để đếm nếu tắt]. */
const filterCount = () => NEEDS.filter(([k]) => S.needs[k]).length + onExtra().length + (S.base ? 1 : 0) + (S.closed ? 1 : 0);
function openFilters() { drawFilters(); show("loc-sheet"); }
function filterSet(p) { set(p); drawFilters(); }
const toggleNeed = k => filterSet({ needs: { ...S.needs, [k]: !S.needs[k] } });

// ===== Danh sách đơn =====
const saved = id => SAVED.some(x => x.id === id);
const saveBtn = (o, cls = "tim-nut") => `<button type="button" class="${cls}${saved(o.id) ? " chon" : ""}" data-luu="${o.id}" aria-pressed="${saved(o.id)}" aria-label="Lưu đơn này" onclick="event.stopPropagation();toggleSave(${o.id})">${icon(saved(o.id) ? "f-tim2" : "i-tim2", 23)}</button>`;
function toggleSave(id) {
  const o = findOrder(id), on = !saved(id);
  SAVED = on ? [{ id, t: o ? jobName(o) : "", p: o ? placeText(o) : "" }, ...SAVED].slice(0, 100) : SAVED.filter(x => x.id !== id); store.set(BEN.luu, SAVED);
  document.querySelectorAll(`[data-luu="${id}"]`).forEach(b => { b.classList.toggle("chon", on); b.setAttribute("aria-pressed", on); b.innerHTML = icon(on ? "f-tim2" : "i-tim2", 23); });
  drawSavedCount(); if (VIEW === "toi") drawMine(); showToast(on ? "Đã lưu. Xem lại ở mục Của tôi" : "Đã bỏ lưu");
}
const drawSavedCount = () => document.querySelectorAll(".dem-luu").forEach(e => { e.textContent = SAVED.length; e.classList.toggle("hidden", !SAVED.length); });
const tag = o => (o.status === "closed" ? `<span class="nhan het">${esc(o.closed_as || "Hết hạn")}</span>` : `${o.status === "urgent" ? '<span class="nhan gap">Tuyển gấp</span>' : ""}${o.is_fast_flight ? '<span class="nhan bay">Bay nhanh</span>' : ""}${isNew(o) ? '<span class="nhan moi">Mới</span>' : ""}`);
let LIST = [];
const moreBtn = () => (LIST.length > SHOWN ? `<button type="button" class="btn btn-vien them" onclick="showMore()">Xem thêm ${Math.min(LIST.length - SHOWN, PAGE_SIZE)} đơn, còn ${LIST.length - SHOWN}</button>` : "");
/** Thêm đơn vào cuối danh sách, không vẽ lại những đơn đang có. Lướt gần tới cuối thì tự thêm (watchMore), nút chỉ để phòng khi máy không tự thêm được. */
function showMore() {
  const btn = document.querySelector("#orders-grid .them"); if (!btn) return;
  btn.insertAdjacentHTML("beforebegin", LIST.slice(SHOWN, SHOWN + PAGE_SIZE).map(cardAt(SHOWN)).join("")); SHOWN += PAGE_SIZE; btn.outerHTML = moreBtn(); watchMore();
}
const NEAR = "IntersectionObserver" in window ? new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) showMore(); }, { rootMargin: "0px 0px 1400px" }) : null;
function watchMore() { if (!NEAR) return; NEAR.disconnect(); const b = document.querySelector("#orders-grid .them"); if (b) NEAR.observe(b); }
/** Bên này chưa đăng đơn nào, khác với lọc không ra: đừng bảo khách bỏ bớt điều kiện. */
const noJobs = () => !ORDERS.some(o => o.status !== "closed") && !S.closed;
function drawList() {
  const list = LIST = xepHop(sorted(pick())), on = active(), chips = on.filter(x => x[2] !== "lens");
  const where = whereText(), what = S.industry ? ` ${S.industry.toLowerCase()}` : "";
  $("orders-count-label").textContent = list.length ? (ASK_AT >= 0 && ASK_AT < list.length ? (ASK_AT ? `${ASK_AT} đơn khớp${where}` : `${list.length} đơn cần hỏi thêm${where}`) : `${list.length} đơn${what}${where}${S.closed ? " đã hết hạn" : ""}`) : noJobs() ? "Chưa có đơn đang tuyển" : "Chưa có đơn khớp";
  document.body.classList.toggle("chua-don", noJobs());
  $("dang-loc").innerHTML = chips.length ? chips.map(([t], i) => `<button type="button" data-i="${i}" aria-label="Bỏ ${esc(t)}">${esc(t)}${icon("i-x", 14)}</button>`).join("") + (chips.length > 1 ? '<button type="button" class="xoa" data-i="all">Xóa hết</button>' : "") : "";
  $("dang-loc").onclick = e => { const b = e.target.closest("[data-i]"); if (b) b.dataset.i === "all" ? resetFilters() : chips[b.dataset.i][1](); };
  $("orders-grid").innerHTML = list.slice(0, SHOWN).map(cardAt(0)).join("") + moreBtn(); watchMore(); drawIdeas(); demLoc(on, list.length);
  $("orders-empty").classList.toggle("hidden", list.length > 0); if (!list.length) drawEmpty(on);
}
/** Không có đơn khớp: chỉ ra bỏ điều kiện nào thì có bao nhiêu đơn, thay vì bắt khách mò. */
function drawEmpty(on) {
  if (noJobs()) { $("orders-empty").innerHTML = `<h3>Đơn đi ${BEN.noi} đang được cập nhật</h3><p>Hiện chưa có đơn nào đang tuyển trên web. Anh/chị cần tư vấn thì để lại số, cán bộ sẽ gọi lại.</p><div class="bo-bot">${leadBtn(null, "page") || ""}<a class="btn btn-vien" href="${EU ? "/hai-ben" : "/hai-ben/chau-au"}">Xem đơn đi ${EU ? "Đài Loan" : "châu Âu"}</a></div>`; return; }
  const ways = (on.length > 1 ? on : []).map(([t, off, k]) => [t, off, pick(k).length]).filter(w => w[2]).sort((a, b) => b[2] - a[2]), box = $("orders-empty");
  box.innerHTML = `<h3>${S.lens === "fit" ? "Chưa có đơn hợp hết điều kiện của anh/chị" : on.length > 1 ? "Chưa có đơn khớp hết các điều kiện này" : S.q && !hieuQ() ? `Chưa có đơn nào có chữ "${esc(S.q)}"` : "Chưa có đơn khớp"}</h3>${ways.length ? "<p>Bỏ bớt một điều kiện là có đơn:</p>" : `<p>Anh/chị thử ${S.q ? "chữ khác" : "bỏ bớt điều kiện"}, hoặc để cán bộ tìm giúp.</p>`}<div class="bo-bot">${ways.map(([t, , n], i) => `<button type="button" class="btn btn-vien" data-i="${i}">Bỏ ${esc(t)}: ${n} đơn</button>`).join("")}</div><div class="bo-bot">${leadBtn(null, "page") || ""}<button type="button" class="btn btn-vien" onclick="resetFilters()">Xem tất cả đơn</button></div>`;
  box.onclick = e => { const b = e.target.closest("[data-i]"); if (b) ways[b.dataset.i][1](); };
}
function draw() {
  if (!INDUSTRIES.length) return;
  S.q = $("f-q").value.trim(); $("q-xoa").classList.toggle("hidden", !S.q); document.body.classList.toggle("dang-tim", !!S.q);
  const c = filterCount(); $("loc-dem").textContent = c; $("loc-dem").classList.toggle("hidden", !c);
  drawMap(); drawMeLine(); drawJobs(); drawLens(); drawList();
}
function clearSearch() { $("f-q").value = ""; set({ q: "" }); $("f-q").focus(); }
/** Vừa chạm vào ô tìm: gợi ý những chữ chắc chắn có đơn. */
function drawHints() {
  const list = hintWords((k, n) => Object.entries(countBy(ORDERS.filter(o => o.status !== "closed"), k)).filter(([t]) => t && t !== "Đơn hàng khác").sort((a, b) => b[1] - a[1]).slice(0, n).map(([t]) => t));
  $("goi-y").innerHTML = `<span>Thử tìm</span>${list.map(t => `<button type="button" data-q="${esc(t)}">${esc(t)}</button>`).join("")}<button type="button" onclick="openPaste()">Dán tin, ảnh đơn</button>`;
}

// ===== Thông tin của khách =====
let DRAFT = {};
function openMe(who) { DRAFT = { ...toi(), ...(who ? { who } : {}) }; drawMeForm(); show("toi-sheet"); }
function drawMeForm() {
  const num = (k, t, unit, lo, hi, eg) => `<label>${t}<span><input class="input" name="${k}" type="number" inputmode="numeric" min="${lo}" max="${hi}" placeholder="${eg}" value="${DRAFT[k] || ""}"><i>${unit}</i></span></label>`;
  $("toi-form").innerHTML = `<div class="ai" role="group" aria-label="Anh/chị là">${Object.entries(WHO).map(([k, t]) => `<button type="button" data-who="${k}" aria-pressed="${DRAFT.who === k}" class="${DRAFT.who === k ? "chon" : ""}">${t}</button>`).join("")}</div>
    <div class="ba-o">${num("age", "Tuổi", "tuổi", 16, 65, 28)}${num("height", "Chiều cao", "cm", 130, 210, 165)}${num("weight", "Cân nặng", "kg", 30, 150, 55)}</div>
    <div class="chips">${ME_FLAGS.map(([k, t]) => `<button type="button" class="chip${DRAFT[k] ? " chon" : ""}" data-k="${k}" aria-pressed="${!!DRAFT[k]}">${t}</button>`).join("")}</div>
    <p class="nho-chu">Ô nào chưa rõ thì để trống. Thông tin này chỉ nằm trên máy của anh/chị, web không gửi đi.</p>`;
  $("toi-xoa").classList.toggle("hidden", !hasMe()); meCount();
}
const VALID = { age: [16, 65], height: [130, 210], weight: [30, 150] };
const cleanMe = () => { const d = { ...DRAFT }; for (const [k, [lo, hi]] of Object.entries(VALID)) { const n = Number(d[k]); if (!(n >= lo && n <= hi)) delete d[k]; else d[k] = n; } for (const k of Object.keys(d)) if (!d[k]) delete d[k]; return d; };
function meCount() { const d = cleanMe(), n = Object.keys(d).length ? ORDERS.filter(o => o.status !== "closed" && fits(o, d)).length : 0; $("toi-xem").textContent = n ? `Xem ${n} đơn hợp` : Object.keys(d).length ? "Lưu thông tin" : "Xem đơn hợp"; }
function saveMe(e) {
  e.preventDefault(); ME = cleanMe(); store.set("hb_toi", ME); hide("toi-sheet"); if (!hasMe()) return set({ lens: "all" });
  if (VIEW !== "tim") switchView("tim"); if (DETAIL.length) drawDetail(); set({ lens: "fit" }); if (!DETAIL.length) toResults();
}
function clearMe() { ME = {}; store.set("hb_toi", ME); hide("toi-sheet"); set({ lens: "all" }); if (VIEW === "toi") drawMine(); }


// ===== Các đơn đang mở =====
const DETAIL = []; // các đơn mở nối tiếp nhau, nút quay lại về đúng đơn trước
function openDetail(id) {
  const o = findOrder(id); if (!o) return;
  if (!isOpen("detail")) DETAIL.length = 0;
  if (last(DETAIL) !== o.id) DETAIL.push(o.id);
  SEEN = [o.id, ...SEEN.filter(x => x !== o.id)].slice(0, 60); store.set(BEN.xem, SEEN);
  const c = document.querySelector(`#orders-grid [data-id="${o.id}"]`); if (c && !c.querySelector(".xem")) { let n = c.querySelector(".nhans"); if (!n) { n = document.createElement("div"); n.className = "nhans"; c.querySelector(".don-dau").after(n); } n.insertAdjacentHTML("beforeend", '<span class="nhan xem">Đã xem</span>'); }
  demXem(o.id); drawDetail(); show("detail"); $("ct-body").scrollTop = 0;
}
function closeDetail() { if (DETAIL.length > 1) { DETAIL.pop(); drawDetail(); $("ct-body").scrollTop = 0; return sync(); } DETAIL.length = 0; hide("detail"); }
const miniRow = o => `<button type="button" class="dong-don ${tone(o)}" onclick="openDetail(${o.id})"><span class="o-nghe">${jobIcon(o, 22)}</span><span><b>${esc(jobName(o))}</b><small>${esc(miniPlace(o))}</small></span><em>${miniPay(o)}</em></button>`;
const STATE = { ok: ["i-ok", "Đạt"], no: ["i-x", "Chưa đạt"], ask: ["i-hoi", "Hỏi cán bộ"] };

// ===== Các phần giống nhau của trang đơn =====
/** name: tên ô trong màn hình sửa đơn, để cán bộ xem trước bấm vào là tới đúng ô cần sửa. */
const infoRow = (k, v, always, name) => (v || always ? `<div${name ? ` data-o="${name}"` : ""}><dt>${k}</dt>${v ? `<dd>${esc(tidy(v))}</dd>` : `<dd class="cho">${UNKNOWN}</dd>`}</div>` : "");
/** Ô nhiều dòng: mỗi dòng một ý, giữ đúng thứ tự cán bộ nhập. */
const linesOf = v => String(v || "").split(/\n/).map(x => tidy(x.replace(/^\s*[-–•+*]\s*/, ""))).filter(Boolean);
/** Một dòng thì viết liền, nhiều dòng thì thành danh sách. */
const rowList = (k, v, always, name) => { const l = linesOf(v); return l.length > 1 ? `<div class="dai"${name ? ` data-o="${name}"` : ""}><dt>${k}</dt><dd><ul>${l.map(x => `<li>${esc(cap(x))}</li>`).join("")}</ul></dd></div>` : infoRow(k, l[0] && cap(l[0]), always, name); };
/** Tên ô của từng điều kiện, để trang quản trị biết bấm vào dòng nào thì sửa ô nào. */
const O_DK = { "Vợ chồng": "couple_friendly", "Nam, nữ": "gender", "Tuổi": "age_min", "Chiều cao": "height_male", "Cân nặng": "weight_male", "Hình xăm": "accepts_tattoo", "Từng đi Đài Loan": "accepts_returnee", "Kinh nghiệm": "experience_required" };
const detailHead = (o, map, big, small) => `<header class="ct-dau ${tone(o)}">
      <div class="ct-nut"><button type="button" onclick="closeDetail()" aria-label="Quay lại">${icon("i-trai", 24)}</button><span></span><button type="button" onclick="shareOrder(${o.id})" aria-label="Gửi đơn này cho người khác">${icon("i-gui", 22)}</button>${saveBtn(o, "ct-luu")}</div>
      ${map}<div class="ct-noi" data-o="${EU ? "country" : "place"}"><b>${esc(big)}</b><span>${esc(small)}</span></div>
    </header>`;
const fitSection = o => `<section><h3>${hasMe() ? "Anh/chị có đi được không?" : "Điều kiện"}</h3>${o.status === "closed" ? "" : fitWhy(o)}
        <ul class="dk">${checks(o).map(r => `<li class="${r.state}" data-o="${O_DK[r.name] || ""}"><span>${r.name}</span><b class="${r.need === UNKNOWN ? "cho" : ""}">${esc(r.need)}</b>${r.state ? `<em>${icon(STATE[r.state][0], 16)}${STATE[r.state][1]}</em>` : ""}</li>`).join("")}</ul>
        ${o.status === "closed" ? "" : `<button type="button" class="btn btn-nhe so-toi" onclick="openMe()">${hasMe() ? "Sửa thông tin của tôi" : "Nhập tuổi, chiều cao để web so giúp"}</button>`}</section>`;
const askSection = o => (AGENT_ON ? `<section><h3>Hỏi trợ lý về đơn này</h3><div class="chips">${[["Tôi có đủ điều kiện không?", "fit"], ...askList(o)].map(([t, k]) => `<button type="button" class="chip" onclick="askFromDetail(${o.id},'${esc(k)}')">${esc(t)}</button>`).join("")}</div></section>` : "");
const nearSection = o => { const near = similar(o); return near.length ? `<section><h3>${hasMe() ? "Đơn tương tự, hợp với anh/chị" : "Đơn tương tự"}</h3>${near.map(miniRow).join("")}</section>` : ""; };
const detailFoot = o => (o.status === "closed" ? `<p>${esc(o.closed_as || "Hết hạn")}. Anh/chị xem đơn tương tự ở trên.</p>` : `<button type="button" class="btn btn-vien goi" onclick="openContact(${o.id})">${ICON_CALL}<span><small>${o.officer ? "Cán bộ phụ trách" : "Liên hệ"}</small><b>${esc(contactName(o))}</b></span></button>${leadBtn(o) || `<button type="button" class="btn btn-brand" onclick="openContact(${o.id})">Liên hệ</button>`}`);

// ===== Của tôi =====
function drawMine() {
  const list = SAVED.map(s => findOrder(s.id) || s), seen = SEEN.filter(id => !saved(id)).map(findOrder).filter(Boolean).slice(0, 10);
  $("view-toi").innerHTML = `<h1>Của tôi</h1><div class="toi-the">${hasMe() ? "" : "<p>Nhập một lần, web nhớ để lần sau mở ra là thấy đơn hợp với anh/chị.</p>"}<div id="toi-the-dong"></div></div>
    <h2>Đơn đã lưu</h2>${((l) => (l.length > 1 ? `<button type="button" class="btn btn-vien" onclick="openCompare([${l.slice(0, 3).map(o => o.id)}])">So sánh ${Math.min(3, l.length)} đơn lưu gần nhất</button>` : ""))(list.filter(o => o.title && o.status !== "closed"))}${list.length ? `<div class="ds-gon">${list.map(o => (o.title ? `<div class="luu-dong${o.status === "closed" ? " dong" : ""}">${miniRow(o)}${o.status === "closed" ? tag(o) : ""}${saveBtn(o)}</div>` : `<div class="luu-dong dong"><p><b>${esc(o.t)}</b><small>${esc(o.p)}. Đơn không còn trên web.</small></p><button type="button" class="tim-nut chon" aria-label="Bỏ lưu" onclick="toggleSave(${o.id})">${icon("f-tim2", 23)}</button></div>`)).join("")}</div>` : `<p class="trong-nho">Chưa lưu đơn nào. Bấm hình trái tim ở đơn ưng ý, đơn sẽ nằm ở đây để so và hỏi sau.</p><button type="button" class="btn btn-brand" onclick="switchView('tim')">Tìm việc</button>`}
    ${seen.length ? `<h2>Vừa xem</h2><div class="ds-gon">${seen.map(o => `<div class="luu-dong">${miniRow(o)}${saveBtn(o)}</div>`).join("")}</div>` : ""}
    <section class="cai cai-moi hidden"><img src="/hai-ben/app-192.png" width="52" height="52" alt=""><div><strong>Cài app ${TWApp.name}</strong><span>Mở nhanh từ màn hình điện thoại.</span></div><button type="button" class="btn btn-brand" onclick="installApp()">Cài app</button></section>
    <p class="nho-chu">Đơn đã lưu, đơn vừa xem và thông tin của anh/chị chỉ nằm trên máy này. ${SAVED.length || SEEN.length || hasMe() ? '<button type="button" class="link-btn" onclick="forget()">Xóa hết khỏi máy</button>' : ""}</p>`;
  drawMeLine(); $("toi-the-dong").innerHTML = $("toi-dong").innerHTML; showInstall();
}
function forget() { ME = {}; SAVED = []; SEEN = []; for (const k of ["hb_toi", BEN.luu, BEN.xem]) store.set(k, k === "hb_toi" ? {} : []); drawSavedCount(); set({ lens: "all" }); drawMine(); showToast("Đã xóa khỏi máy này"); }

// ===== Các tấm mở chồng lên trang. Nút Quay lại của máy đóng tấm trên cùng, không thoát app. =====
const OPEN = [];
const CLOSERS = { detail: () => closeDetail(), "voice-sheet": () => closeVoice(), "anh-xem": () => closePic() };
const isOpen = id => OPEN.includes(id);
let LAST_FOCUS = null;
function show(id) {
  if (!OPEN.length) LAST_FOCUS = document.activeElement;
  if (!isOpen(id)) OPEN.push(id); else OPEN.push(OPEN.splice(OPEN.indexOf(id), 1)[0]);
  $("toast").classList.add("hidden"); // lời báo ngắn không được che chữ của tấm vừa mở
  const el = $(id); el.style.zIndex = 80 + OPEN.length; el.classList.remove("hidden"); sync();
}
function hide(id) { const i = OPEN.indexOf(id); if (i >= 0) OPEN.splice(i, 1); $(id).classList.add("hidden"); OPEN.forEach((x, n) => { $(x).style.zIndex = 81 + n; }); if (!OPEN.length && LAST_FOCUS && LAST_FOCUS.isConnected) LAST_FOCUS.focus({ preventScroll: true }); sync(); }
function closeTop() { const id = last(OPEN); if (id) (CLOSERS[id] || hide)(id); }
let IN_DEEP = false, SKIP_POP = false, SYNCING = false, VIEW = "tim";
function sync() {
  document.body.classList.toggle("co-phu", OPEN.length > 0);
  if (SYNCING) return; SYNCING = true;
  queueMicrotask(() => {
    SYNCING = false; const deep = PHONE.matches && (OPEN.length > 0 || VIEW !== "tim");
    if (deep && !IN_DEEP) { IN_DEEP = true; history.pushState({ deep: 1 }, ""); } else if (!deep && IN_DEEP) { IN_DEEP = false; SKIP_POP = true; history.back(); }
  });
}
addEventListener("popstate", () => { if (SKIP_POP) { SKIP_POP = false; return; } if (!IN_DEEP) return; IN_DEEP = false; if (OPEN.length) closeTop(); else if (VIEW !== "tim") switchView("tim"); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeTop(); });
document.addEventListener("click", e => { if (e.target.classList && e.target.classList.contains("phu")) closeTop(); });

let TIM_Y = 0;
function switchView(v) {
  if (v === VIEW) return scrollTo({ top: 0, behavior: "smooth" });
  if (VIEW === "tim") TIM_Y = scrollY;
  VIEW = v; for (const x of ["tim", "toi", "cty"]) $(`view-${x}`).classList.toggle("hidden", x !== v);
  drawNav(); if (v === "toi") drawMine(); if (v === "cty") drawOfficers(); scrollTo(0, v === "tim" ? TIM_Y : 0); document.body.classList.remove("nav-away"); setDockOrder(null); sync();
}
const drawNav = () => document.querySelectorAll("[data-v]").forEach(b => { b.classList.toggle("chon", b.dataset.v === VIEW); b.dataset.v === VIEW ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); });

// ===== Liên hệ, Tư Vấn Miễn Phí =====
/** Tách số điện thoại thành ba nhóm cho dễ đọc. */
const fmtPhone = p => (String(p).length === 10 ? String(p).replace(/^(\d{4})(\d{3})(\d{3})$/, "$1 $2 $3") : String(p));
/** Trên thông tin đơn chỉ hiện tên người phụ trách. Số điện thoại chỉ lấy từ máy chủ khi khách bấm Liên hệ (openContact). */
const contactName = o => (o.officer ? o.officer.name : "Hotline công ty");
const ICON_CALL = icon("f-goi", 20);
const phoneBlock = c => `<div class="so"><b>${esc(fmtPhone(c.phone))}</b><a class="btn btn-call" href="tel:${esc(c.phone)}">${ICON_CALL}Gọi điện</a><a class="btn btn-zalo" href="${esc(c.zalo_url)}" target="_blank" rel="noopener">Nhắn Zalo</a></div>`;
/** Hộp liên hệ: gọi hoặc nhắn Zalo cho người phụ trách đơn, không có thì hotline công ty. */
async function openContact(orderId, officerId, market = BEN.market) {
  $("call-title").textContent = "Liên hệ tư vấn"; $("call-modal-body").innerHTML = "<p>Đang lấy thông tin liên hệ...</p>"; show("call-modal");
  try {
    const c = await api("/api/public/contact", { method: "POST", body: JSON.stringify(officerId ? { officer_id: officerId, market } : { order_id: orderId || undefined, market }) }), here = market === BEN.market, o = orderId ? (here ? findOrder(orderId) : FOUND[market + orderId]) : null;
    $("call-modal-body").innerHTML = `<p class="so-ten">${esc(c.name)}</p>${o ? `<p>Khi liên hệ, ${o.code ? `đọc mã đơn <strong>${esc(o.code)}</strong>` : `nói tên đơn <strong>${esc(shortName(o))}</strong>`}.</p>` : ""}${[c, ...(c.more || [])].map(phoneBlock).join("")}${LEAD_FORM.enabled ? `<p class="call-later">Chưa tiện gọi? Để lại số, cán bộ gọi lại.</p>${leadBtn(here ? o : null, "order", "btn btn-vien")}` : ""}`;
  } catch (err) { $("call-modal-body").innerHTML = `<p>${esc(err.message)}</p>`; }
}

/** Nút Tư Vấn Miễn Phí chỉ hiện khi công ty đã bật và đã duyệt nội dung xin đồng ý; câu chữ lấy từ máy chủ. */
const leadBtn = (o, from = "order", cls = "btn btn-brand") => (LEAD_FORM.enabled && (!o || o.status !== "closed") ? `<button type="button" class="${cls}" onclick="openLead(${o ? o.id : "null"},'${from}')">Tư Vấn Miễn Phí</button>` : "");
function openLead(orderId, from = "page") {
  if (!LEAD_FORM.enabled) return openContact(orderId);
  const o = orderId ? findOrder(orderId) : null, c = LEAD_FORM.consent;
  if (isOpen("call-modal")) hide("call-modal"); dem("form_mo");
  $("lead-title").textContent = "Tư Vấn Miễn Phí"; $("lead-body").innerHTML = `<form id="lead-form" class="lead" novalidate>
    <p class="lead-about">${o ? `Đơn: <strong>${esc(o.title)}</strong>` : "Cán bộ gọi lại, tư vấn đơn hợp với anh/chị."}</p>
    <label class="lead-f">Họ và tên<input class="input" name="name" autocomplete="name" maxlength="60" required></label>
    <label class="lead-f">Số điện thoại có Zalo<input class="input" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" required></label>
    <fieldset class="lead-slots"><legend>Gọi cho tôi lúc</legend>${LEAD_FORM.slots.map((s, i) => `<label><input type="radio" name="slot" value="${esc(s.id)}"${i ? "" : " checked"}><span>${esc(s.name)}</span></label>`).join("")}</fieldset>
    <label class="lead-trap" aria-hidden="true">Để trống ô này<input name="website" tabindex="-1" autocomplete="off"></label>
    <label class="lead-ok"><input type="checkbox" name="consent"><span>${esc(c.main)}</span></label>
    <label class="lead-ok"><input type="checkbox" name="news"><span>${esc(c.news)}</span></label>
    <p class="lead-note">${esc(c.note)}</p>
    <details class="lead-policy"><summary>Xem chính sách bảo vệ thông tin</summary>${policyHtml()}</details>
    <p class="lead-err" role="alert" hidden></p>
    <button class="btn btn-brand lead-send">Gửi, chờ cán bộ gọi</button></form>`;
  const f = $("lead-form"), e = f.elements, err = f.querySelector(".lead-err"), send = f.querySelector(".lead-send");
  f.onsubmit = async ev => {
    ev.preventDefault(); err.hidden = true;
    const stop = (text, el) => { err.textContent = text; err.hidden = false; if (el) el.focus(); };
    if (e.name.value.trim().length < 2) return stop("Anh/chị cho biết tên để cán bộ tiện xưng hô.", e.name);
    if (e.phone.value.replace(/\D/g, "").length < 9) return stop("Anh/chị nhập số điện thoại 10 số.", e.phone);
    if (!e.consent.checked) return stop("Anh/chị tích ô đồng ý thì công ty mới được lưu số để gọi lại.", e.consent);
    send.disabled = true;
    try {
      const r = await api("/api/public/leads", { method: "POST", body: JSON.stringify({ name: e.name.value, phone: e.phone.value, call_slot: e.slot.value, consent: true, consent_version: c.version, want_news: e.news.checked, website: e.website.value, order_id: orderId || null, market: BEN.market, source: from, who: CHAT_PERSONA === "ctv" && from === "chat" ? "ctv" : "lao_dong" }) });
      $("lead-body").innerHTML = `<div class="lead-done" role="status"><strong>Đã nhận</strong><p>${esc(r.message)}</p><p>Cần gấp thì anh/chị gọi luôn, không phải chờ.</p><button type="button" class="btn btn-call" onclick="hide('lead-modal');openContact(${orderId || "null"})">${ICON_CALL} Gọi ngay</button></div>`;
    } catch (x) { stop(x.message); send.disabled = false; }
  };
  show("lead-modal"); $("lead-body").scrollTop = 0;
}
const policyHtml = () => `<dl>${LEAD_FORM.policy.map(p => `<dt>${esc(p.title)}</dt><dd>${esc(p.text)}</dd>`).join("")}</dl>`;
function openPolicy() { $("lead-title").textContent = "Bảo vệ thông tin cá nhân"; $("lead-body").innerHTML = `<div class="lead-policy">${policyHtml()}</div>`; show("lead-modal"); }

/** Tên đơn trên thẻ là đường dẫn thật, để Google đi theo được và khách mở được sang trang mới. Bấm bình thường thì vẫn mở ngay tại chỗ. */
function tenDon(o) { return `<a href="${BEN.don}${o.id}" onclick="return moDon(event,${o.id})">${esc(jobName(o))}</a>`; }
function moDon(e, id) { e.stopPropagation(); if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return true; e.preventDefault(); openDetail(id); return false; }
/** Đường dẫn riêng của đơn. Điện thoại mở bảng chia sẻ sẵn có (Zalo, Messenger...), máy tính thì chép đường dẫn. */
const orderUrl = o => `${location.origin}${BEN.don}${o.id}`;
async function shareOrder(id) {
  const o = findOrder(id); if (!o) return;
  if (navigator.share && PHONE.matches) { try { await navigator.share({ title: o.title, text: o.title, url: orderUrl(o) }); } catch { /* người dùng tắt bảng chia sẻ */ } return; }
  copyText(orderUrl(o), "Đã chép đường dẫn của đơn, anh/chị dán vào Zalo hoặc Facebook");
}
function copyText(text, ok) {
  if (!navigator.clipboard) return showToast("Trình duyệt không cho sao chép tự động.");
  navigator.clipboard.writeText(text).then(() => showToast(ok)).catch(() => showToast("Không sao chép được."));
}

// ===== Trợ lý =====
let CHAT_ORDERS = [], CHAT_READY = false, CHAT_BUSY = false, CHAT_PERSONA = "lao_dong", CHAT_CONTEXT = {}, CHAT_HISTORY = [], CHAT_DRAFTS = [], CHAT_QUICK = [], CHAT_ROUND = 0, CHAT_ABOUT = null;
const CHAT_HELLO = {};

/** Mở khung trò chuyện. about = đơn đang xem, để trợ lý hỏi đúng đơn đó mà không bắt khách nhớ mã. */
function openChat(about = null) {
  show("chat-drawer");
  if (!CHAT_READY || (!CHAT_HISTORY.length && CHAT_ABOUT !== about)) setPersona(CHAT_PERSONA, about);
  else if (about && about !== CHAT_ABOUT) aboutCard(about);
  if (!PHONE.matches) $("chat-input").focus(); // điện thoại: không bật bàn phím che mất nội dung
}
function closeChat() { hide("chat-drawer"); }

const line = d => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const AGENT_ICONS = {
  find: line('<circle cx="11" cy="11" r="6.500"/><path d="m20 20-4.300-4.300"/>'), pay: line('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6.500 12h.01M17.500 12h.01"/>'),
  fee: line('<path d="M4 7.500A2.500 2.500 0 0 1 6.500 5H18v3M4 7.500V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H4.500"/><path d="M16 13.500h.01"/>'), file: line('<path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>'),
  safe: line('<path d="M12 3l7 3v5.500c0 4.300-2.900 7.600-7 9.500-4.100-1.900-7-5.200-7-9.500V6l7-3z"/><path d="m9 12 2.200 2.200L15 10.300"/>'), call: line('<path d="M6 3.500h3l1.500 4.500-2 1.500a12 12 0 0 0 6 6l1.500-2 4.500 1.500v3a2 2 0 0 1-2.200 2A17 17 0 0 1 4 5.700a2 2 0 0 1 2-2.200z"/>'),
  post: line('<path d="M4 20h4L19 9a2.100 2.100 0 0 0-3-3L5 17l-1 3zM14.500 7.500l3 3"/>'), team: line('<circle cx="9" cy="8.500" r="3"/><path d="M3.500 19a5.500 5.500 0 0 1 11 0M16 6a3 3 0 0 1 0 5.500M17.500 14.200A5.500 5.500 0 0 1 20.500 19"/>')
};

async function setPersona(p, about = null) {
  const round = ++CHAT_ROUND;
  CHAT_PERSONA = p; CHAT_CONTEXT = {}; CHAT_HISTORY = []; CHAT_BUSY = false; CHAT_ABOUT = null; drawChatOrder();
  for (const x of ["lao_dong", "ctv"]) { $(`persona-${x}`).classList.toggle("active", x === p); $(`persona-${x}`).setAttribute("aria-pressed", x === p); }
  $("chat-messages").innerHTML = ""; suggestions([]);
  try {
    const h = CHAT_HELLO[p] || (CHAT_HELLO[p] = await api(`/api/agent/hello?persona=${p}&market=${BEN.market}`)); if (round !== CHAT_ROUND) return;
    CHAT_READY = true; CHAT_QUICK = h.quick_replies || []; $("chat-title").textContent = h.name;
    if (about && aboutCard(about)) return;
    bubble("assistant", CHAT_HI[p]);
    const m = document.createElement("div"); m.className = "chat-menu";
    m.innerHTML = CHAT_MENU[p].map(([i, t], n) => `<button type="button" onclick="chatMenu(${n})">${AGENT_ICONS[i]}${esc(t)}</button>`).join("");
    $("chat-messages").appendChild(m); $("chat-messages").scrollTop = 0;
  } catch (err) { if (round === CHAT_ROUND) bubble("assistant", esc(err.message)); }
}
/** Dòng dưới đầu khung trò chuyện: trợ lý đang hiểu là hỏi về đơn nào. Bấm dấu X để hỏi chung. */
function drawChatOrder() {
  const o = CHAT_CONTEXT.focus_id && findOrder(CHAT_CONTEXT.focus_id), el = $("chat-don"); el.className = `hoi-don ${o ? tone(o) : "hidden"}`;
  el.innerHTML = o ? `<button type="button" class="hd-xem" onclick="openDetail(${o.id})">${whichOrder(o, "Đang hỏi về đơn")}</button><button type="button" class="hd-bo" onclick="dropChatOrder()" aria-label="Thôi hỏi về đơn này, chuyển sang hỏi chung">${icon("i-x", 18)}</button>` : "";
}
function dropChatOrder() { CHAT_CONTEXT = { ...CHAT_CONTEXT, focus_id: null }; CHAT_ABOUT = null; drawChatOrder(); }
/** Khách bấm trợ lý khi đang xem một đơn: nhắc lại đúng đơn đó và cho chạm vào câu hay hỏi. */
function aboutCard(id) {
  const o = findOrder(id); if (!o) return false;
  CHAT_ABOUT = id; CHAT_CONTEXT = { ...CHAT_CONTEXT, focus_id: id }; drawChatOrder();
  const asks = [CHAT_PERSONA === "ctv" ? ["Soạn tin đăng đơn này", "post"] : ["Tôi có đủ điều kiện không?", "fit"], ...askList(o).slice(0, 3)];
  bubble("assistant", `Anh/chị muốn hỏi gì về đơn <strong>${esc(jobName(o))}</strong> ạ?
    <div class="about-asks">${asks.map(([t, k]) => `<button type="button" onclick="askOrder(${id},'${k}')">${esc(t)}</button>`).join("")}</div>`).classList.add("msg-wide");
  suggestions([[CHAT_PERSONA === "ctv" ? "Tìm cho ứng viên khác" : "Tìm đơn hợp với tôi", chatForm], ["Câu hỏi khác", () => setPersona(CHAT_PERSONA)]]);
  return true;
}
/** Hỏi ngay từ trang đơn: vào thẳng câu hỏi, không qua lời chào. */
async function askFromDetail(id, kind) {
  show("chat-drawer"); if (!CHAT_READY) await setPersona(CHAT_PERSONA, id);
  CHAT_ABOUT = id; CHAT_CONTEXT = { ...CHAT_CONTEXT, focus_id: id }; drawChatOrder(); askOrder(id, kind);
}
function chatMenu(n) {
  const [, , act] = CHAT_MENU[CHAT_PERSONA][n];
  if (act === "contact") return openContact(null);
  if (act === "form") return chatForm();
  if (act === "post") return chatPickPost();
  sendChat(act);
}

/** Phiếu hỏi nhanh: chạm và điền số, không phải gõ câu. */
function chatForm() {
  const ctv = CHAT_PERSONA === "ctv", id = `cf${Date.now()}`;
  const div = bubble("assistant", `<strong>${ctv ? "Ứng viên" : "Anh/chị"} cho tôi biết vài thông tin</strong><span class="cf-note">Ô nào chưa rõ thì để trống.</span>
    <form class="chat-form" id="${id}"><div class="cf-who" role="group" aria-label="Giới tính">${["Nam", "Nữ", "Vợ chồng"].map(g => `<label><input class="cf-in" type="radio" name="who" value="${g}"><span>${g}</span></label>`).join("")}</div>
      <div class="cf-row"><label>Tuổi<input class="input" name="age" type="number" inputmode="numeric" min="16" max="65" placeholder="28"></label><label>Cao (cm)<input class="input" name="height" type="number" inputmode="numeric" min="130" max="210" placeholder="160"></label><label>Nặng (kg)<input class="input" name="weight" type="number" inputmode="numeric" min="30" max="150" placeholder="55"></label></div>
      <label>Muốn làm ở<select class="select" name="region"><option value="">Ở đâu cũng được</option>${chatPlaces().map(r => `<option>${esc(r)}</option>`).join("")}</select></label>
      <button class="btn btn-brand">Tìm đơn phù hợp</button></form>`);
  div.classList.add("msg-wide");
  $(id).onsubmit = e => {
    e.preventDefault(); const f = e.target.elements, who = f.who.value;
    const parts = [who === "Vợ chồng" ? "vợ chồng" : who.toLowerCase(), f.age.value && `${f.age.value} tuổi`, f.height.value && `cao ${f.height.value}cm`, f.weight.value && `nặng ${f.weight.value}kg`, f.region.value && `muốn đi ${f.region.value}`].filter(Boolean);
    if (!parts.length) return showToast("Anh/chị chọn hoặc điền ít nhất một ô nhé.");
    e.target.querySelectorAll("input,select,button").forEach(x => { x.disabled = true; });
    sendChat(`${ctv ? "Ứng viên " : "Tôi là "}${parts.join(", ")}`);
  };
}
/** Cộng tác viên chọn đơn để soạn tin, khỏi phải nhớ mã. */
function chatPickPost() {
  const list = sorted(ORDERS.filter(o => o.status !== "closed")).slice(0, 6);
  if (!list.length) return bubble("assistant", "Hiện chưa có đơn nào đang tuyển để soạn tin.");
  bubble("assistant", `Anh/chị chọn đơn cần soạn tin:<div class="chat-pick">${list.map(o => `<button type="button" onclick="askOrder(${o.id},'post')">${o.code ? `<b>${esc(o.code)}</b> ` : ""}${esc(o.title)}</button>`).join("")}</div>`).classList.add("msg-wide");
}
/** Hỏi về một đơn: gửi số thứ tự nội bộ (#id) để trợ lý tìm đúng đơn, màn hình thì hiện tên đơn, hoặc mã nếu là cán bộ. */
function askOrder(id, kind) {
  const o = findOrder(id); if (!o) return;
  const q = ASK[kind] || [`${(o.topics || [])[kind.slice(1)]}, đơn`, ""]; // "t0", "t1"...: mục trong ghi chú của đơn châu Âu
  sendChat(`${q[0]} #${id} ${q[1]}`.trim(), `${q[0]} ${o.code || `"${shortName(o)}"`} ${q[1]}`.trim());
}

function suggestions(list) {
  $("chat-suggestions").innerHTML = list.map((t, i) => `<button type="button" class="chat-sug-btn" data-i="${i}">${esc(Array.isArray(t) ? t[0] : t)}</button>`).join("");
  $("chat-suggestions").onclick = e => { const b = e.target.closest("[data-i]"); if (!b) return; const t = list[b.dataset.i]; Array.isArray(t) ? t[1]() : sendChat(t); };
  $("chat-suggestions").scrollLeft = 0;
}
function bubble(role, html) {
  const box = $("chat-messages"), row = document.createElement("div"), div = document.createElement("div");
  row.className = `msg-row ${role === "user" ? "is-user" : ""}`; div.className = `msg-bubble ${role === "user" ? "msg-user" : "msg-ai"}`; div.innerHTML = html;
  row.appendChild(div); box.appendChild(row); box.scrollTop = box.scrollHeight; return div;
}
const textHtml = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>");
function handoffHtml(h) {
  if (h.reason === "khieu_nai" && COMPLAINT.enabled) return `<div class="co-act"><button type="button" class="btn btn-brand" onclick="openComplaint()">Gửi phản ánh</button><button type="button" class="btn btn-call" onclick="openContact(null)">${ICON_CALL} Gọi công ty</button></div>`;
  const o = h.order_id ? findOrder(h.order_id) : null, later = LEAD_FORM.enabled ? `<div class="co-act">${leadBtn(o && o.status !== "closed" ? o : null, "chat")}</div>` : "";
  if (o && o.officer) return `<div class="chat-hand"><div><span>Cán bộ phụ trách<b>${esc(o.officer.name)}</b></span><button type="button" class="btn btn-call" onclick="openContact(${o.id})">${ICON_CALL} Liên hệ</button></div></div>${later}`;
  if (!HOTLINES.length) return `<div class="co-act"><button type="button" class="btn btn-call" onclick="openContact(null)">${ICON_CALL} Gặp cán bộ</button></div>`;
  return `<div class="chat-hand">${HOTLINES.map(p => `<div><span>Hotline công ty<b class="tabular">${esc(fmtPhone(p))}</b></span><a class="btn btn-call" href="tel:${esc(p)}">${ICON_CALL} Gọi</a><a class="btn btn-zalo" href="https://zalo.me/${esc(p)}" target="_blank" rel="noopener">Zalo</a></div>`).join("")}</div>${later}`;
}

function handleChatSubmit(e) { e.preventDefault(); const text = $("chat-input").value.trim(); if (text && !CHAT_BUSY) { $("chat-input").value = ""; sendChat(text); } }

async function sendChat(text, shown = text) {
  if (CHAT_BUSY) return;
  if (!isOpen("chat-drawer")) openChat();
  CHAT_BUSY = true; const round = CHAT_ROUND;
  bubble("user", esc(shown.length > 260 ? `${shown.slice(0, 240).trim()}...` : shown)); suggestions([]);
  const wait = bubble("assistant", '<span class="typing" role="img" aria-label="Đang trả lời"><i></i><i></i><i></i></span>');
  try {
    const r = await api("/api/agent", { method: "POST", body: JSON.stringify({ market: BEN.market, message: text, persona: CHAT_PERSONA, history: CHAT_HISTORY.slice(-8), context: CHAT_CONTEXT }) });
    if (round !== CHAT_ROUND) return;
    if (r.items) return chatFound(wait, r, text);
    CHAT_CONTEXT = r.context; CHAT_HISTORY.push({ role: "user", text }, { role: "assistant", text: r.reply });
    for (const o of r.orders) if (!findOrder(o.id)) CHAT_ORDERS.push(o);
    drawChatOrder();
    const why = {}, lines = r.reply.split("\n").filter(l => { const m = /^(\d)\. (.+?) \(.*?\): (.*)$/.exec(l), o = m && r.orders[m[1] - 1]; if (!o || o.ref !== m[2]) return true; why[o.id] = m[3].replace(/;?\s*lương cơ bản [\d.]+ NT\$ \((.+?)\)/, ". Lưu ý: $1").replace(/;?\s*lương cơ bản [\d.]+ NT\$/, "").replace(/^đang tuyển(?=\.|$)/, "").replace(/^[.;\s]+/, ""); return false; });
    let html = textHtml(lines.join("\n"));
    if (r.draft) { CHAT_DRAFTS.push(r.draft.text); html += `<pre class="chat-draft">${esc(r.draft.text)}</pre><button type="button" class="btn btn-brand chat-copy" onclick="copyText(CHAT_DRAFTS[${CHAT_DRAFTS.length - 1}],'Đã sao chép, anh/chị dán vào Zalo')">Sao chép tin</button>`; }
    else html += r.orders.slice(0, 3).map(o => chatOrder(o, why[o.id])).join("");
    if (r.handoff) html += handoffHtml(r.handoff);
    if (r.sources.length) html += `<div class="chat-sources">Nguồn: ${r.sources.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(", ")}</div>`;
    wait.innerHTML = html; wait.classList.toggle("msg-wide", !!(r.orders.length || r.draft || r.handoff)); suggestions(r.quick_replies || followUps(r));
  } catch (err) {
    if (round !== CHAT_ROUND) return;
    wait.innerHTML = `${esc(err.message)}<div class="co-act"><button type="button" class="btn btn-vien">Gửi lại</button></div>`;
    wait.querySelector("button").onclick = () => { wait.parentElement.remove(); sendChat(text, shown); };
  } finally {
    if (round === CHAT_ROUND) { CHAT_BUSY = false; toAnswer(wait); }
  }
}
/** Đưa đầu câu trả lời vừa tới vào tầm mắt. */
function toAnswer(wait) { const box = $("chat-messages"); box.scrollTop = Math.max(0, wait.parentElement.offsetTop - box.offsetTop - 60); }

// ===== Nói để tìm =====
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let VOICE = null; // lần nghe hiện tại: { rec, about, text, failed }
const VOICE_ERRORS = {
  "not-allowed": ["Web chưa được dùng micro", "Bật quyền Micro cho trang này rồi bấm Nói lại. Nếu đang mở web trong Zalo hoặc Facebook, hãy mở bằng Chrome hoặc Safari."],
  "no-speech": ["Tôi chưa nghe thấy gì", "Đưa điện thoại gần hơn, bấm Nói lại rồi nói ngay."],
  network: ["Mạng yếu nên chưa nghe được", "Kiểm tra mạng rồi bấm Nói lại, hoặc gõ chữ."],
  "audio-capture": ["Không tìm thấy micro", "Kiểm tra micro của máy rồi bấm Nói lại, hoặc gõ chữ."]
};
VOICE_ERRORS["service-not-allowed"] = VOICE_ERRORS["not-allowed"];

/** Mở tấm nghe. Trình duyệt không nghe được giọng nói thì mở phiếu chọn nhanh, khách vẫn tìm được đơn. */
function openVoiceFinder(about = null) {
  if (SpeechRec) { show("voice-sheet"); return listen(about && findOrder(about) ? about : null); }
  openChat(); if (!CHAT_READY) return;
  const tip = bubble("assistant", "Trình duyệt này chưa nghe được giọng nói. Mở web bằng Chrome hoặc Safari thì nói được, còn ở đây anh/chị chọn giúp tôi."); tip.classList.add("msg-wide"); chatForm();
  const box = $("chat-messages"); box.scrollTop = tip.parentElement.offsetTop - box.offsetTop - 12;
}
function voiceState(state, title, html) { $("vs-box").dataset.state = state; $("vs-state").textContent = title; if (html !== undefined) $("vs-text").innerHTML = html; $("vs-main").textContent = state === "error" ? "Nói lại" : state === "edit" ? "Tìm" : "Nói xong"; document.querySelector(".vs-type").textContent = state === "edit" ? "Nói lại" : "Gõ chữ"; }
function voiceFail(v, code) { if (VOICE !== v) return; v.failed = true; clearTimeout(v.timer); const [t, d] = VOICE_ERRORS[code] || ["Tôi chưa nghe được", "Bấm Nói lại, hoặc gõ chữ."]; voiceState("error", t, `<p class="vs-help">${esc(d)}</p>`); }
function listen(about) {
  const rec = new SpeechRec(), v = VOICE = { rec, about, text: "", failed: false }, o = about && findOrder(about);
  rec.lang = "vi-VN"; rec.interimResults = true; rec.maxAlternatives = 1;
  $("vs-don").className = `hoi-don ${o ? tone(o) : "hidden"}`; $("vs-don").innerHTML = o ? `<p>${whichOrder(o, "Hỏi về đơn")}</p>` : "";
  voiceState("wait", "Tôi đang nghe", `<p class="vs-help">Anh/chị nói bình thường, ví dụ</p>${(o ? ["Đơn này ăn ở thế nào?", "Tôi 35 tuổi có đi được không?"] : VOICE_EG).map(t => `<p class="vs-eg">${esc(t)}</p>`).join("")}<p class="vs-nho">Trình duyệt của anh/chị dùng dịch vụ nhận giọng nói của hãng (Google, Apple) để đổi lời nói thành chữ. Web này không ghi âm.</p>`);
  rec.onresult = e => { if (VOICE !== v) return; v.text = Array.from(e.results, r => r[0].transcript).join(" ").replace(/\s+/g, " ").trim(); if (v.text) voiceState("hear", $("vs-state").textContent, `<p class="vs-said">${esc(v.text)}</p>`); };
  rec.onstart = () => clearTimeout(v.timer);
  rec.onerror = e => { if (e.error !== "aborted") voiceFail(v, e.error); };
  rec.onend = () => {
    if (VOICE !== v || v.failed) return;
    if (!v.text) return voiceFail(v, "no-speech");
    v.edit = true; voiceState("edit", "Tôi nghe được thế này", `<textarea id="vs-sua" class="vs-sua" rows="3" maxlength="600" aria-label="Câu nghe được, sửa được">${esc(cap(v.text))}</textarea><p class="vs-help">Nghe nhầm thì chạm vào chữ để sửa, rồi bấm Tìm.</p>`); dem("noi");
  };
  v.timer = setTimeout(() => voiceFail(v, "not-allowed"), 20000); // có trình duyệt im lặng, không báo gì khi thiếu quyền micro
  try { rec.start(); } catch { voiceFail(v, ""); }
}
function closeVoice() { const v = VOICE; VOICE = null; if (v) { clearTimeout(v.timer); try { v.rec.abort(); } catch { /* đã dừng */ } } hide("voice-sheet"); }
function voiceMain() { if (!VOICE) return; if (VOICE.edit) { const text = $("vs-sua").value.trim(); return text ? sendVoice({ text, about: VOICE.about }) : listen(VOICE.about); } if (VOICE.failed) return listen(VOICE.about); VOICE.rec.stop(); }
function voiceToTyping() { const about = VOICE && VOICE.about; if (VOICE && VOICE.edit) return listen(about); closeVoice(); openChat(about); $("chat-input").focus(); }
async function sendVoice({ text, about }) {
  closeVoice(); show("chat-drawer");
  if (!CHAT_READY) await setPersona(CHAT_PERSONA);
  if (about) { CHAT_ABOUT = about; CHAT_CONTEXT = { ...CHAT_CONTEXT, focus_id: about }; drawChatOrder(); }
  sendChat(text);
}

// ===== Thanh trợ lý nổi =====
let AGENT_ON = false, DOCK_ORDER = null;
function drawDock() {
  const o = DOCK_ORDER && findOrder(DOCK_ORDER), dock = $("dock");
  $("dock-chu").innerHTML = o ? whichOrder(o, "Hỏi trợ lý về đơn") : "<b>Hỏi trợ lý</b>";
  if (!SpeechRec) $("dock-mic").classList.add("hidden");
  dock.className = `dock${AGENT_ON ? "" : " hidden"}${o ? ` on-order ${tone(o)}` : ""}`;
  const was = document.querySelector("#orders-grid .is-watched"), now = o && document.querySelector(`#orders-grid [data-id="${o.id}"]`);
  if (was && was !== now) was.classList.remove("is-watched"); if (now) now.classList.add("is-watched");
}
function setDockOrder(id) {
  if (id === DOCK_ORDER) return;
  DOCK_ORDER = id; drawDock();
  const d = $("dock"); d.classList.remove("changed"); void d.offsetWidth; d.classList.add("changed"); // mắt chớp, chữ đổi nhẹ
}
/** Đơn nằm ngang tầm mắt (khoảng 2/5 màn hình tính từ trên). Chưa lướt tới danh sách thì không có đơn nào. */
function orderInView() {
  const y = innerHeight * 0.4; let hit = null;
  for (const c of VIEW === "tim" ? document.querySelectorAll("#orders-grid .order-card") : []) { const r = c.getBoundingClientRect(); if (!r.height || r.top > y) break; hit = r.bottom >= y - 24 ? Number(c.dataset.id) : null; }
  return hit;
}
/** Lướt xuống: thanh dưới nhường chỗ cho trợ lý. Lướt lên: thanh dưới trở lại. Đơn chỉ đổi khi dừng ở đơn đó một nhịp, chữ không nhảy liên tục. */
function setupDock() {
  let last = scrollY, turn = scrollY, seen = null, wait, still, busy = false;
  const look = y => $("dock").style.setProperty("--look", `${y}px`);
  const track = () => {
    busy = false; const y = scrollY, down = y > last;
    if ((y > last) !== (last > turn)) turn = last;
    if (Math.abs(y - last) > 1) look(down ? 1.8 : -1.8);
    if (y < 160 || (!down && turn - y > 24) || innerHeight + y > document.documentElement.scrollHeight - 40) document.body.classList.remove("nav-away");
    else if (down && y - turn > 40) document.body.classList.add("nav-away");
    last = y; clearTimeout(still); still = setTimeout(() => look(0), 180);
    if (!PHONE.matches) return;
    const id = orderInView(); if (id !== seen) { seen = id; clearTimeout(wait); wait = setTimeout(() => setDockOrder(seen), 140); }
  };
  addEventListener("scroll", () => { if (!busy) { busy = true; requestAnimationFrame(track); } }, { passive: true });
  // Máy tính có chuột: đơn đang xem là đơn dưới con trỏ, rời danh sách thì giữ đơn cuối cùng vài giây để kịp đưa chuột tới trợ lý.
  $("orders-grid").addEventListener("mouseover", e => { if (PHONE.matches) return; const c = e.target.closest(".order-card"); if (c) { clearTimeout(wait); wait = setTimeout(() => setDockOrder(Number(c.dataset.id)), 220); } });
  $("orders-grid").addEventListener("mouseleave", () => { if (PHONE.matches) return; clearTimeout(wait); wait = setTimeout(() => { if (!$("dock").matches(":hover, :focus-within")) setDockOrder(null); }, 4000); });
  new MutationObserver(() => { if (PHONE.matches) setDockOrder(seen = orderInView()); else if (DOCK_ORDER && !document.querySelector(`#orders-grid [data-id="${DOCK_ORDER}"]`)) setDockOrder(null); }).observe($("orders-grid"), { childList: true });
  $("vs-wave").innerHTML = "<i></i>".repeat(31);
}

// ===== Khởi động, thông tin công ty =====
const telLink = p => `<a class="tel" href="tel:${esc(p)}">${esc(fmtPhone(p))}</a>`;
/** Danh sách đơn máy chủ gửi kèm trong trang (server/app.js, withData), nên mở web là có đơn ngay, không chờ thêm lượt hỏi. Chỉ dùng một lần. */
function carried() { const el = $("du-lieu"); if (!el) return null; el.remove(); try { return JSON.parse(el.textContent); } catch { return null; } }
async function boot() {
  $("site-notice").classList.add("hidden");
  if (NO_SERVER) { showNotice("Web đang được nâng cấp", "Danh sách đơn hàng sẽ hiển thị khi máy chủ mới được nối vào. Vui lòng quay lại sau.", false); $("orders-count-label").textContent = "Chưa có dữ liệu"; return; }
  // Bản đồ có sẵn trong web nên vẽ ngay, mạng chậm khách cũng không nhìn trang trống.
  const first = carried();
  if (!ORDERS.length && !first) { drawMap(); $("orders-grid").innerHTML = '<div class="xuong"></div>'.repeat(3); }
  let m, list;
  // Hai lệnh gọi cùng lúc: mạng chậm thì đỡ một lượt chờ.
  try { [m, list] = first ? [first.meta, first.list] : await Promise.all([api(BEN.meta), api(BEN.orders)]); }
  catch (err) { showNotice("Chưa tải được đơn hàng", err.message, true); $("orders-count-label").textContent = "Chưa tải được dữ liệu"; $("orders-grid").innerHTML = ""; return; }
  useMeta(m); INDUSTRIES = m.industries; HOTLINES = m.hotlines || []; COMPANY = m.company || {}; LEAD_FORM = m.lead_form || { enabled: false }; COMPLAINT = m.complaint || { enabled: false }; CAMERA_ON = m.camera === true; ORDERS = list.orders || []; if (list.count > ORDERS.length) setTimeout(loadRest, 600, list.count); AGENT_ON = m.agent_enabled !== false; hay.clear();
  document.querySelectorAll(".brand-name").forEach(e => { e.textContent = m.site_name; }); $("footer-name").textContent = COMPANY.short ? `${m.site_name}, ${COMPANY.short}` : m.site_name;
  $("staff-link").classList.toggle("hidden", !list.staff);
  renderCompany(); drawCurrency(); drawSavedCount(); drawHints();
  const has = k => ORDERS.some(o => o.status !== "closed" && LENS[k][1](o));
  if (S.lens === "all" && hasMe() && has("fit")) S.lens = "fit"; // khách quen: mở ra là thấy đơn hợp với mình
  draw(); if (VIEW === "toi") drawMine();
  const link = (location.pathname.startsWith(BEN.don) && /\/(\d+)$/.exec(location.pathname)) || /^#don-(\d+)$/.exec(location.hash);
  if (link && !DETAIL.length) (findOrder(link[1]) ? openDetail(Number(link[1])) : showToast("Đơn này không còn trên web. Mời anh/chị xem các đơn đang tuyển."));
  $("chat-note").hidden = !m.save_questions; $("dock").classList.toggle("hidden", !AGENT_ON);
  if (AGENT_ON) drawDock();
  // Cán bộ cần thêm mã đơn. Trang mở lại từ bộ nhớ máy (bấm Quay lại, mở lại thẻ cũ) thì danh sách kèm theo có thể đã cũ. Hai trường hợp này lấy lại ngay.
  if (first && (staffToken() || Math.abs(Date.now() - first.at) > 90e3)) TWApp.refresh();
  api(`/api/public/officers?side=${BEN.market}`).then(r => { OFFICERS = r.officers; if (VIEW === "cty") drawOfficers(); }).catch(() => {});
}

/** Tên công ty, giấy phép lấy từ mục Cài đặt. Ô nào công ty chưa điền thì không hiện, web không tự điền thay. */
function renderCompany() {
  const c = COMPANY, rows = [["Giấy phép", c.license_no], ["Địa chỉ", c.address], ["Người đại diện", c.representative], ["Giờ làm việc", c.hours], ["Trang chính thức", c.website]].filter(r => r[1]);
  if (c.name || c.license_no) $("brand-sub").textContent = [c.short || c.name, c.license_no && `Giấy phép ${c.license_no}`].filter(Boolean).join(", ");
  $("cty-info").innerHTML = `<h1 class="ten-cty">${esc(c.name || "Công ty và cán bộ tư vấn")}</h1>
    ${rows.length ? `<dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v === c.website ? `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(v.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>` : esc(v)}</dd></div>`).join("")}</dl>` : ""}
    ${c.name ? "<p>Web có cả đơn của đơn vị khác. Anh/chị xem dòng <strong>Đơn vị tuyển</strong> trong từng đơn để biết ai tuyển.</p>" : ""}
    ${HOTLINES.length ? `<p class="duong-day">Hotline ${HOTLINES.map(telLink).join(", ")}</p>` : ""}
    <div class="bo-bot"><button type="button" class="btn btn-vien" onclick="openContact()">${ICON_CALL}Liên hệ</button>${leadBtn(null, "page")}</div>
    ${LEAD_FORM.enabled ? '<button type="button" class="link-btn" onclick="openPolicy()">Chính sách bảo vệ thông tin cá nhân</button>' : ""}
    <button type="button" class="link-btn" onclick="openComplaint()">Phản ánh, khiếu nại</button>`;
}
function drawOfficers() {
  $("officers-grid").innerHTML = OFFICERS.map(u => `<div class="cb"><span class="cb-chu">${esc(u.initials)}</span><div><b>${esc(u.name)}</b><small>${esc([u.title, EU ? "" : u.regions.join(", "), `${u.open_orders} đơn đang tuyển`].filter(Boolean).join(", "))}</small>${u.working_hours ? `<small>Giờ hỗ trợ: ${esc(u.working_hours)}</small>` : ""}${u.bio ? `<p>${esc(u.bio)}</p>` : ""}</div>
    <div class="cb-nut"><button type="button" class="btn btn-vien" onclick="openContact(null,'${esc(u.id)}')">Liên hệ</button>${u.facebook_url ? `<a class="btn btn-nhe" href="${esc(u.facebook_url)}" target="_blank" rel="noopener">Facebook</a>` : ""}</div></div>`).join("") || '<p class="trong-nho">Danh sách cán bộ đang cập nhật. Anh/chị gọi hoặc nhắn Zalo hotline, công ty sẽ chuyển tới người phụ trách.</p>';
}

// ===== Cài app trên điện thoại =====
// Lời mời nằm cố định ở thanh dưới và cuối trang Của tôi, không tự bật lên. Máy tính, app đã cài hoặc khách đã bấm ẩn thì không hiện.
const showInstall = () => { const off = !TWApp.phone() || TWApp.installed() || TWApp.done; document.querySelectorAll(".cai-moi").forEach(e => e.classList.toggle("hidden", off)); };
async function installApp() {
  const r = await TWApp.install(); if (r === "thoi") return;
  if (r === "xong") return showToast("Đang cài. Mở app từ màn hình điện thoại.");
  $("call-title").textContent = `Cài app ${TWApp.name}`; $("call-modal-body").innerHTML = `<p>Miễn phí, không phải vào App Store hay CH Play.</p>${r}<button type="button" class="link-btn" onclick="hideInstall()">Đã cài rồi, ẩn mục Cài app</button>`; show("call-modal");
}
function hideInstall() { TWApp.hide(); hide("call-modal"); }
showInstall();
TWApp.onChange(showInstall);
// Đang xem đơn, đang hỏi trợ lý hay đang lọc thì app không tự tải lại, chỉ hiện thanh mời cập nhật (install.js).
TWApp.busy = () => OPEN.length > 0 || SO.length > 0 || CHAT_HISTORY.length > 0 || active().some(x => x[2] !== "lens");
/** Mở lại app sau lúc nghỉ: lấy lại danh sách đơn, giữ nguyên chỗ đang xem. */
TWApp.refresh = async () => {
  if (NO_SERVER) return; if (!ORDERS.length) return boot();
  try { const r = await api(BEN.orders); ORDERS = r.orders || ORDERS; if (r.count > ORDERS.length) loadRest(r.count); hay.clear(); SINCE = visit(); $("staff-link").classList.toggle("hidden", !r.staff); draw(); if (VIEW === "toi") drawMine(); if (DETAIL.length) drawDetail(); } catch { /* mất mạng thì giữ danh sách đang có */ }
};

let typing = null;
/** Gọi ở cuối tệp của từng trang, khi mọi hàm đã có. */
function start() {
  history.scrollRestoration = "manual";
  $("f-q").addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => { set({}); if (S.q && scrollY > 0 && PHONE.matches) scrollTo(0, 0); }, 70); $("goi-y").classList.toggle("hidden", !!$("f-q").value); });
  $("f-q").addEventListener("focus", () => $("goi-y").classList.toggle("hidden", !!$("f-q").value));
  $("f-q").addEventListener("blur", () => setTimeout(() => $("goi-y").classList.add("hidden"), 200));
  $("goi-y").addEventListener("click", e => { const b = e.target.closest("[data-q]"); if (b) { $("f-q").value = b.dataset.q; $("goi-y").classList.add("hidden"); set({}); } });
  $("toi-form").addEventListener("submit", saveMe);
  $("toi-form").addEventListener("input", e => { if (e.target.name) { DRAFT[e.target.name] = e.target.value; meCount(); } });
  $("toi-form").addEventListener("click", e => { const b = e.target.closest("[data-who],[data-k]"); if (!b) return; if (b.dataset.who) DRAFT.who = DRAFT.who === b.dataset.who ? "" : b.dataset.who; else DRAFT[b.dataset.k] = !DRAFT[b.dataset.k]; drawMeForm(); });
  PHONE.addEventListener("change", () => { sync(); draw(); });
  drawNav(); drawCurrency(); setupDock(); boot(); if (document.readyState === "complete") taiSau(); else addEventListener("load", () => setTimeout(taiSau, 30), { once: true });
}
