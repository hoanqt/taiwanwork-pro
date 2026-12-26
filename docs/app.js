/** Trang công khai: tìm đơn, xem chi tiết, liên hệ cán bộ, trợ lý. Không chứa chức năng quản trị. */
const API_BASE = String((window.TW_CONFIG || {}).apiBase || "").replace(/\/+$/, "");
const NO_SERVER = !API_BASE && (location.hostname.endsWith("github.io") || location.protocol === "file:");
let NTD_TO_VND = 800;
let HOTLINES = [];
let COMPANY = {};
let REGIONS = {};
let INDUSTRIES = [];
let ALL_ORDERS_CACHE = [];
let SPOTLIGHT_ORDERS_CACHE = [];
let SPOTLIGHT_TAB = "all";
let OFFICERS_CACHE = [];
let CURRENCY_MODE = "ntd";

const FILTERS = {
  status: "all",
  region: "all",
  county: "all",
  industry: "all",
  tattoo: false,
  short: false,
  couple: false,
  returnee: false,
  noExp: false,
  lowFee: false,
  fastFlight: false
};

const $ = id => document.getElementById(id);

/** Admin, cán bộ đã đăng nhập trên máy này thì máy chủ trả kèm mã đơn. Khách không có mã nên mọi chỗ hiện mã tự ẩn. */
function staffToken() { try { return localStorage.getItem("tw_phien") || ""; } catch { return ""; } }
const codeChip = (o, cls = "order-code") => (o.code ? `<span class="${cls}">${esc(o.code)}</span>` : "");
const shortName = o => { const t = String(o.title || "").replace(/\s*[（(][^）)]*[）)]/g, "").trim(); return t.length > 60 ? `${t.slice(0, 60).replace(/\s+\S*$/, "")}...` : t; };

async function api(url, options = {}) {
  if (NO_SERVER) throw new Error("Web chưa được nối với máy chủ.");
  let res;
  try {
    res = await fetch(API_BASE + url, { ...options, headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(url.startsWith("/api/public/orders") && staffToken() ? { Authorization: `Bearer ${staffToken()}` } : {}) } });
  } catch { throw new Error("Không kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || "Máy chủ đang bận, vui lòng thử lại."); err.status = res.status; throw err; }
  return data;
}

/** Không có máy chủ hoặc mất kết nối thì báo rõ, không bao giờ hiện dữ liệu thay thế. */
function showNotice(title, text, retry) {
  const el = $("site-notice");
  el.innerHTML = `<div class="notice-box"><strong>${esc(title)}</strong><span>${esc(text)}</span>${retry ? '<button class="btn btn-outline btn-sm" onclick="boot()">Thử lại</button>' : ""}</div>`;
  el.classList.remove("hidden");
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const known = v => v !== null && v !== undefined && v !== "";
/** Tin tuyển dụng không ghi thì nói thẳng là đang cập nhật, không đoán. */
const UNKNOWN = "Đang cập nhật";
function fmtNtd(v) { return known(v) ? Number(v).toLocaleString("vi-VN") + " NT$" : UNKNOWN; }
function fmtVnd(v) { return known(v) ? "~" + ((Number(v) * NTD_TO_VND) / 1e6).toFixed(1).replace(".", ",") + " triệu VNĐ" : ""; }
function moneyPrimary(v) { return CURRENCY_MODE === "ntd" || !known(v) ? fmtNtd(v) : fmtVnd(v); }
function moneySecondary(v) { return known(v) ? (CURRENCY_MODE === "ntd" ? fmtVnd(v) : fmtNtd(v)) + "/tháng" : "Hỏi cán bộ"; }
function incomeText(o, mode = CURRENCY_MODE) {
  if (!known(o.total_income_min_ntd)) return "Tùy tăng ca";
  const a = o.total_income_min_ntd, b = o.total_income_max_ntd, f = v => (mode === "ntd" ? Number(v).toLocaleString("vi-VN") : ((v * NTD_TO_VND) / 1e6).toFixed(0));
  return (a === b ? f(a) : `${f(a)} – ${f(b)}`) + (mode === "ntd" ? " NT$" : " triệu VNĐ");
}
function incomeSub(o) { return known(o.total_income_min_ntd) ? incomeText(o, CURRENCY_MODE === "ntd" ? "vnd" : "ntd") + "/tháng" : "Con số đang cập nhật"; }
function rangeText(a, b, unit) { return known(a) && known(b) ? `${a}–${b} ${unit}` : known(b) ? `Đến ${b} ${unit}` : known(a) ? `Từ ${a} ${unit}` : UNKNOWN; }
function minText(m, f, unit) { return known(m) && known(f) ? (m === f ? `Từ ${m} ${unit}` : `Nam ≥${m} • Nữ ≥${f} ${unit}`) : known(m) ? `Nam ≥ ${m} ${unit}` : known(f) ? `Nữ ≥ ${f} ${unit}` : UNKNOWN; }
const placeText = o => [o.region, o.county].filter(Boolean).join(" • ") || "Đài Loan";
const peopleText = o => `${o.gender || "Nam/nữ: đang cập nhật"}${known(o.total_slots) ? ` (${o.total_slots})` : ""}`;
/** Khách phải biết đơn do công ty đang đứng tên web tuyển hay của đơn vị khác. Chưa ai xác nhận thì nói chưa xác nhận. */
const supplierText = o => (o.supplier === "company" ? `${COMPANY.short || COMPANY.name || "Công ty"} trực tiếp tuyển` : o.supplier === "other" ? "Đơn vị khác tuyển, anh/chị hỏi cán bộ tên và giấy phép của đơn vị đó" : "Đang cập nhật, anh/chị hỏi cán bộ trước khi nộp hồ sơ");
const factoryLine = o => (o.company_name ? `<div class="order-factory">Nhà máy: ${esc(o.company_name)}</div>` : "");
const paySub = (o, text) => (o.salary_assumed ? "Tạm ghi, hỏi cán bộ" : text);
const wageLine = o => (o.wage_note ? `<p class="wage-note">${esc(o.wage_note)}</p>` : "");
/** Các ô khách hay hỏi mà tin tuyển dụng chưa ghi. */
const updating = o => [[o.fee_text, "chi phí"], [o.housing_text, "ăn ở"], [o.overtime_text, "tăng ca"]].filter(([v]) => !v).map(([, k]) => k);
const vnDate = d => (d ? d.split("-").reverse().join("/") : "");

/** Đơn đã đóng: "Hết hạn" (tự chuyển) hoặc "Đã tuyển xong" (cán bộ bấm). */
function statusBadge({ status: st, closed_as }) {
  if (st === "urgent") return `<span class="badge b-urgent">⚡ Tuyển gấp</span>`;
  if (st === "closed") return `<span class="badge b-closed">${esc(closed_as || "Hết hạn")}</span>`;
  return `<span class="badge b-open">● Đang tuyển</span>`;
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3000);
}

function openModal(id) { document.getElementById(id).classList.remove("hidden"); }
function closeModal(id) { document.getElementById(id).classList.add("hidden"); }
function backdropClose(e, id) { if (e.target.id === id) closeModal(id); }

function findOrder(id) { return ALL_ORDERS_CACHE.concat(SPOTLIGHT_ORDERS_CACHE, CHAT_ORDERS).find(o => o.id === Number(id)); }

/** 0900000009 thành 0900 000 009 cho dễ đọc. */
const fmtPhone = p => (String(p).length === 10 ? String(p).replace(/^(\d{4})(\d{3})(\d{3})$/, "$1 $2 $3") : String(p));
const phoneBlock = c => `<p class="tabular" style="margin:0;font-size:18px;">${esc(fmtPhone(c.phone))}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a class="btn btn-call" style="flex:1;text-decoration:none;justify-content:center;" href="tel:${esc(c.phone)}">Gọi điện</a>
        <a class="btn btn-zalo" style="flex:1;text-decoration:none;justify-content:center;" href="${esc(c.zalo_url)}" target="_blank" rel="noopener">Nhắn Zalo</a>
      </div>`;

/** Hộp liên hệ: gọi hoặc nhắn Zalo cho người phụ trách đơn, không có thì hotline công ty. */
async function openContact(orderId, officerId) {
  $("call-title").textContent = "Liên hệ tư vấn"; $("call-modal-body").innerHTML = "<p>Đang lấy thông tin liên hệ...</p>";
  openModal("call-modal");
  try {
    const c = await api("/api/public/contact", { method: "POST", body: JSON.stringify(officerId ? { officer_id: officerId } : { order_id: orderId || undefined }) });
    const o = orderId ? findOrder(orderId) : null;
    $("call-modal-body").innerHTML = `
      <p style="margin:0;"><strong style="font-size:16px;">${esc(c.name)}</strong></p>
      ${o ? `<p style="margin:0;color:var(--text-muted);font-size:14px;">Khi liên hệ, ${o.code ? `đọc mã đơn <strong>${esc(o.code)}</strong>` : `nói tên đơn <strong>${esc(shortName(o))}</strong>`}.</p>` : ""}
      ${[c, ...(c.more || [])].map(phoneBlock).join("")}
      ${LEAD_FORM.enabled ? `<p class="call-later">Chưa tiện gọi? Để lại số, cán bộ gọi lại. ${leadBtn(o, "order", "btn btn-outline btn-sm")}</p>` : ""}`;
  } catch (err) { $("call-modal-body").innerHTML = `<p style="margin:0;">${esc(err.message)}</p>`; }
}

/** Nút Tư Vấn Miễn Phí chỉ hiện khi công ty đã bật và đã duyệt nội dung xin đồng ý; câu chữ lấy từ máy chủ. */
let LEAD_FORM = { enabled: false };
const leadBtn = (o, from = "order", cls = "btn btn-brand") => (LEAD_FORM.enabled && (!o || o.status !== "closed") ? `<button type="button" class="${cls}" onclick="openLead(${o ? o.id : "null"},'${from}')">Tư Vấn Miễn Phí</button>` : "");
function openLead(orderId, from = "page") {
  if (!LEAD_FORM.enabled) return openContact(orderId);
  const o = orderId ? findOrder(orderId) : null, c = LEAD_FORM.consent;
  for (const id of ["detail-modal", "call-modal"]) if (!$(id).classList.contains("hidden")) closeModal(id);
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
      const r = await api("/api/public/leads", { method: "POST", body: JSON.stringify({ name: e.name.value, phone: e.phone.value, call_slot: e.slot.value, consent: true, consent_version: c.version, want_news: e.news.checked, website: e.website.value, order_id: orderId || null, source: from, who: CHAT_PERSONA === "ctv" && from === "chat" ? "ctv" : "lao_dong" }) });
      $("lead-body").innerHTML = `<div class="lead-done" role="status"><strong>Đã nhận</strong><p>${esc(r.message)}</p><p>Cần gấp thì anh/chị gọi luôn, không phải chờ.</p><button type="button" class="btn btn-call" onclick="closeModal('lead-modal');openContact(${orderId || "null"})">${ICON_CALL} Gọi ngay</button></div>`;
    } catch (x) { stop(x.message); send.disabled = false; }
  };
  openModal("lead-modal"); $("lead-body").scrollTop = 0;
}
const policyHtml = () => `<dl>${LEAD_FORM.policy.map(p => `<dt>${esc(p.title)}</dt><dd>${esc(p.text)}</dd>`).join("")}</dl>`;
function openPolicy() { $("lead-title").textContent = "Bảo vệ thông tin cá nhân"; $("lead-body").innerHTML = `<div class="lead-policy">${policyHtml()}</div>`; openModal("lead-modal"); }

/** Đường dẫn riêng của đơn. Điện thoại mở bảng chia sẻ sẵn có (Zalo, Messenger...), máy tính thì chép đường dẫn. */
const orderUrl = o => `${API_BASE || location.origin}/don/${o.id}`;
async function shareOrder(id) {
  const o = findOrder(id); if (!o) return;
  if (navigator.share && PHONE.matches) { try { await navigator.share({ title: o.title, text: o.title, url: orderUrl(o) }); } catch { /* người dùng tắt bảng chia sẻ */ } return; }
  copyText(orderUrl(o), "Đã chép đường dẫn của đơn, anh/chị dán vào Zalo hoặc Facebook");
}

async function boot() {
  $("site-notice").classList.add("hidden");
  if (NO_SERVER) {
    showNotice("Web đang được nâng cấp", "Danh sách đơn hàng sẽ hiển thị khi máy chủ mới được nối vào. Vui lòng quay lại sau.", false);
    $("orders-count-label").textContent = "Chưa có dữ liệu";
    return;
  }
  let m0 = {};
  try {
    const m = m0 = await api("/api/public/meta");
    REGIONS = m.regions; INDUSTRIES = m.industries; NTD_TO_VND = m.ntd_to_vnd;
    document.querySelectorAll(".brand-name").forEach(e => { e.textContent = m.site_name; });
    $("footer-name").textContent = m.site_name;
    HOTLINES = m.hotlines || []; COMPANY = m.company || {}; LEAD_FORM = m.lead_form || { enabled: false }; renderCompany();
    if (HOTLINES.length) { $("footer-hotline").innerHTML = `Hotline: ${HOTLINES.map(telLink).join(", ")}`; $("footer-hotline").classList.remove("hidden"); }
    $("rate-note").textContent = PHONE.matches ? `1 NT$ ≈ ${m.ntd_to_vnd}đ` : `✓ 1 Đài tệ (NT$) ≈ ${m.ntd_to_vnd} VNĐ`;
  } catch (err) {
    showNotice("Chưa tải được đơn hàng", err.message, true);
    $("orders-count-label").textContent = "Chưa tải được dữ liệu";
    return;
  }
  renderRegionPills(); renderIndustryPills();
  await Promise.all([loadOfficers(), loadOrders()]);
  const link = /^\/don\/(\d+)$/.exec(location.pathname); if (link) (findOrder(Number(link[1])) ? openDetail(Number(link[1])) : showToast("Đơn này không còn trên web. Mời anh/chị xem các đơn đang tuyển."));
  AGENT_ON = m0.agent_enabled !== false; $("chat-note").hidden = !m0.save_questions; $("dock").classList.toggle("hidden", !AGENT_ON);
  if (AGENT_ON) { drawDock(); if (!CHAT_READY) setPersona("lao_dong"); }
}

/** Tên công ty, giấy phép lấy từ mục Cài đặt. Ô nào công ty chưa điền thì không hiện, web không tự điền thay. */
function renderCompany() {
  const c = COMPANY, rows = [["Giấy phép", c.license_no], ["Địa chỉ", c.address], ["Người đại diện", c.representative], ["Giờ làm việc", c.hours], ["Trang chính thức", c.website]].filter(r => r[1]);
  if (c.name || c.license_no) $("brand-sub").textContent = $("hero-company").textContent = [c.short || c.name, c.license_no && `Giấy phép ${c.license_no}`].filter(Boolean).join(" · ");
  $("hero-company").classList.toggle("hidden", !c.name && !c.license_no);
  document.querySelectorAll(".company-info").forEach(box => {
    box.classList.toggle("hidden", !c.name);
    box.innerHTML = c.name ? `<h2>${esc(c.name)}</h2>
      <dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v === c.website ? `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(v.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>` : esc(v)}</dd></div>`).join("")}</dl>
      <p>Web có cả đơn của đơn vị khác. Anh/chị xem dòng <strong>Đơn vị tuyển</strong> trong từng đơn để biết ai tuyển.</p>${LEAD_FORM.enabled ? `<p class="co-lead">${leadBtn(null, "page")}<button type="button" class="link-btn" onclick="openPolicy()">Chính sách bảo vệ thông tin cá nhân</button></p>` : ""}` : "";
  });
}

function switchView(view) {
  ["orders", "officers"].forEach(v => {
    $(`view-${v}`).classList.toggle("hidden", v !== view);
    for (const p of ["nav", "mnav"]) { const n = $(`${p}-${v}`); if (n) n.classList.toggle("active", v === view); }
  });
  $("top-spotlight-band").classList.toggle("hidden", view !== "orders"); $("footer-company").classList.toggle("hidden", view !== "orders");
  if (view === "officers") renderOfficersDirectory();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// =========================================================================
// ĐIỆN THOẠI: bảng lọc mở thành tấm, nút Quay lại của máy đóng tấm đang mở
// =========================================================================
const PHONE = window.matchMedia("(max-width: 860px)");
const PAGE_SIZE = 20;
let SHOWN = PAGE_SIZE;

function openFilterSheet(section) {
  if ($("view-orders").classList.contains("hidden")) switchView("orders");
  if (!PHONE.matches) return $("filter-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  $("filter-panel").classList.add("open");
  const body = document.querySelector("#filter-panel .sheet-body"), el = section && $(section);
  body.scrollTop = el ? el.offsetTop - body.offsetTop - 12 : 0;
}
function closeFilterSheet(toResults) {
  $("filter-panel").classList.remove("open");
  if (toResults) setTimeout(() => window.scrollTo({ top: document.querySelector(".result-bar").getBoundingClientRect().top + window.scrollY - 70, behavior: "smooth" }), 60);
}

const NEEDS = { urgentQuick: o => o.status === "urgent", lowFee: o => o.is_low_fee, fastFlight: o => o.is_fast_flight, tattoo: o => o.accepts_tattoo, short: o => o.accepts_short, noExp: o => o.experience_required === false, couple: o => o.couple_friendly, returnee: o => o.accepts_returnee };
const needOn = k => (k === "urgentQuick" ? FILTERS.status === "urgent" : FILTERS[k]);
/** Hàng nút lọc nhanh dưới ô tìm kiếm. Luôn vẽ lại từ trạng thái lọc thật nên không lệch với bảng lọc. */
function renderQuickChips() {
  const g = $("f-gender").value, county = $("f-county").value, on = (v, label, act) => `<button type="button" class="q-chip${v ? " on" : ""}" aria-pressed="${!!v}" onclick="${act}">${label}</button>`;
  const place = county && county !== "all" ? county : FILTERS.region !== "all" ? FILTERS.region : "";
  // Điều kiện mà hiện không đơn nào có thì ẩn nút, trừ khi khách đang chọn nó.
  const show = {}; for (const [k, f] of Object.entries(NEEDS)) { show[k] = needOn(k) || !SPOTLIGHT_ORDERS_CACHE.length || SPOTLIGHT_ORDERS_CACHE.some(f); $(`t-${k}`).classList.toggle("hidden", !show[k]); }
  $("quick-chips").innerHTML = [
    on(place, `📍 ${esc(place || "Khu vực")} ▾`, "openFilterSheet('step-region')"),
    on(FILTERS.industry !== "all", `${FILTERS.industry !== "all" ? `${INDUSTRY_ICONS[FILTERS.industry] || "🏭"} ${esc(FILTERS.industry)}` : "🏭 Ngành nghề"} ▾`, "openFilterSheet('step-industry')"),
    on(!FILTERS.couple && g === "Nam", "👨 Nam", `setQuickWho('${g === "Nam" ? "all" : "Nam"}')`), on(!FILTERS.couple && g === "Nữ", "👩 Nữ", `setQuickWho('${g === "Nữ" ? "all" : "Nữ"}')`),
    show.urgentQuick && on(FILTERS.status === "urgent", "⚡ Gấp", "toggleUrgentQuick()"), show.lowFee && on(FILTERS.lowFee, "💰 Phí thấp", "toggleBool('lowFee')"), show.fastFlight && on(FILTERS.fastFlight, "✈️ Bay nhanh", "toggleBool('fastFlight')"),
    show.couple && on(FILTERS.couple, "💑 Vợ chồng", `setQuickWho('${FILTERS.couple ? "all" : "couple"}')`), show.tattoo && on(FILTERS.tattoo, "🎨 Hình xăm", "toggleBool('tattoo')"), show.short && on(FILTERS.short, "📏 Thấp bé", "toggleBool('short')"), show.noExp && on(FILTERS.noExp, "🌱 Chưa kinh nghiệm", "toggleBool('noExp')")
  ].filter(Boolean).join("");
}

/** Bảng Top 10 nằm đầu trang trên máy tính, nằm ngay dưới ô tìm kiếm trên điện thoại. */
function placeSpotlight() {
  const band = $("top-spotlight-band");
  if (PHONE.matches) document.querySelector(".filter-shell").insertBefore(band, document.querySelector(".result-bar"));
  else document.querySelector(".hero").before(band);
}

const OVERLAYS = { "voice-sheet": () => closeVoice(), "lead-modal": () => closeModal("lead-modal"), "call-modal": () => closeModal("call-modal"), "detail-modal": () => closeModal("detail-modal"), "filter-panel": () => closeFilterSheet(), "chat-drawer": () => closeChat() };
const isOpen = id => (id === "filter-panel" ? $(id).classList.contains("open") : !$(id).classList.contains("hidden"));
const topOverlay = () => Object.keys(OVERLAYS).find(isOpen);
let IN_OVERLAY = false, SKIP_POP = false;
function syncOverlay() {
  const open = PHONE.matches && !!topOverlay();
  document.body.classList.toggle("no-scroll", open);
  document.body.classList.toggle("dock-away", !!topOverlay());
  $("agent-scrim").classList.toggle("hidden", !(PHONE.matches && (isOpen("chat-drawer") || isOpen("voice-sheet"))));
  if (open && !IN_OVERLAY) { IN_OVERLAY = true; history.pushState({ overlay: 1 }, ""); }
  else if (!open && IN_OVERLAY) { IN_OVERLAY = false; SKIP_POP = true; history.back(); }
}
function setupPhone() {
  history.scrollRestoration = "manual";
  const watch = new MutationObserver(syncOverlay);
  Object.keys(OVERLAYS).forEach(id => watch.observe($(id), { attributes: true, attributeFilter: ["class"] }));
  window.addEventListener("popstate", () => {
    if (SKIP_POP) { SKIP_POP = false; return; }
    if (!IN_OVERLAY) return;
    IN_OVERLAY = false; const id = topOverlay(); if (id) OVERLAYS[id]();
  });
  PHONE.addEventListener("change", () => { closeFilterSheet(); placeSpotlight(); renderOrders(ALL_ORDERS_CACHE); });
  placeSpotlight();
  $("f-q").placeholder = PHONE.matches ? "Tìm việc, nơi làm..." : $("f-q").placeholder;
  $("f-q").addEventListener("keydown", e => { if (e.key === "Enter") e.target.blur(); });
}

function toggleCurrency() {
  CURRENCY_MODE = CURRENCY_MODE === "ntd" ? "vnd" : "ntd";
  $("currency-label").textContent = CURRENCY_MODE === "ntd" ? "NT$" : "VNĐ";
  renderSpotlight();
  renderOrders(ALL_ORDERS_CACHE);
}

// =========================================================================
// TOP SPOTLIGHT: TUYỂN GẤP • PHÍ THẤP • BAY NHANH
// =========================================================================
let SPOTLIGHT_COLLAPSED = false;
let SPOTLIGHT_MOBILE_EXPANDED = false;

function toggleSpotlightCollapse() {
  SPOTLIGHT_COLLAPSED = !SPOTLIGHT_COLLAPSED;
  const grid = document.getElementById("spotlight-grid");
  const btn = document.getElementById("btn-spot-toggle");
  const mBtn = document.getElementById("btn-spot-mobile-more");
  if (grid) grid.classList.toggle("hidden", SPOTLIGHT_COLLAPSED);
  if (btn) btn.textContent = SPOTLIGHT_COLLAPSED ? "Mở rộng ▼" : "Thu gọn ▲";
  if (mBtn && SPOTLIGHT_COLLAPSED) mBtn.classList.add("hidden");
  else if (!SPOTLIGHT_COLLAPSED) renderSpotlight();
}

function toggleMobileSpotlightMore() {
  SPOTLIGHT_MOBILE_EXPANDED = !SPOTLIGHT_MOBILE_EXPANDED;
  renderSpotlight();
}

function setSpotlightTab(tab) {
  SPOTLIGHT_TAB = tab;
  if (SPOTLIGHT_COLLAPSED) toggleSpotlightCollapse();
  document.querySelectorAll(".spot-tab").forEach(b => b.classList.toggle("active", b.dataset.spot === tab));
  renderSpotlight();
}

function getSpotlightScore(o) {
  let score = 0;
  if (o.status === "urgent") score += 40;
  if (o.is_fast_flight) score += 30;
  if (o.is_low_fee) score += 25;
  if (o.fast_visa_tag) score += 15;
  score += Math.min(20, Math.round((Number(o.total_income_max_ntd) || 0) / 3000));
  return score;
}

function compactIncome(o) {
  if (!known(o.total_income_min_ntd)) return known(o.base_salary_ntd) ? `${o.salary_assumed ? "Tạm ghi" : "CB"} ${moneyPrimary(o.base_salary_ntd)}` : "Hỏi lương";
  return incomeText(o);
}

function renderSpotlight() {
  const grid = document.getElementById("spotlight-grid");
  const section = document.getElementById("top-spotlight-section");
  const mBtn = document.getElementById("btn-spot-mobile-more");
  if (!grid || !section) return;

  const active = SPOTLIGHT_ORDERS_CACHE.filter(o => o.status === "open" || o.status === "urgent");
  const urgentList = active.filter(o => o.status === "urgent");
  const lowFeeList = active.filter(o => o.is_low_fee);
  const fastList = active.filter(o => o.is_fast_flight);

  const flaggedTop = active
    .filter(o => o.status === "urgent" || o.is_low_fee || o.is_fast_flight)
    .sort((a, b) => getSpotlightScore(b) - getSpotlightScore(a));
  const flaggedIds = new Set(flaggedTop.map(o => o.id));
  const fallbackTop = active
    .filter(o => !flaggedIds.has(o.id))
    .sort((a, b) => getSpotlightScore(b) - getSpotlightScore(a));
  const allTop = flaggedTop.concat(fallbackTop).slice(0, 10);

  // Nhóm không có đơn nào thì ẩn nút, khách khỏi bấm vào chỗ trống.
  for (const [tab, items] of [["all", allTop], ["urgent", urgentList], ["low_fee", lowFeeList], ["fast_flight", fastList]]) {
    $(`spot-cnt-${tab}`).textContent = items.length;
    if (tab !== "all") document.querySelector(`.spot-tab[data-spot="${tab}"]`).classList.toggle("hidden", !items.length);
    if (tab === SPOTLIGHT_TAB && tab !== "all" && !items.length) { SPOTLIGHT_TAB = "all"; document.querySelectorAll(".spot-tab").forEach(b => b.classList.toggle("active", b.dataset.spot === "all")); }
  }

  let chosen = allTop;
  if (SPOTLIGHT_TAB === "urgent") chosen = urgentList.slice().sort((a, b) => b.total_income_max_ntd - a.total_income_max_ntd);
  else if (SPOTLIGHT_TAB === "low_fee") chosen = lowFeeList.slice().sort((a, b) => getSpotlightScore(b) - getSpotlightScore(a));
  else if (SPOTLIGHT_TAB === "fast_flight") chosen = fastList.slice().sort((a, b) => getSpotlightScore(b) - getSpotlightScore(a));

  const topItems = chosen.slice(0, 10);
  if (topItems.length === 0) {
    grid.innerHTML = `<div style="grid-column:1/-1;font-size:12.5px;color:var(--text-muted);padding:6px 0;">Chưa có đơn hàng nào trong nhóm này.</div>`;
    if (mBtn) mBtn.classList.add("hidden");
    return;
  }

  grid.classList.toggle("mobile-trimmed", !SPOTLIGHT_MOBILE_EXPANDED && topItems.length > 3);
  if (mBtn) {
    if (topItems.length > 3 && !SPOTLIGHT_COLLAPSED) {
      mBtn.classList.remove("hidden");
      mBtn.textContent = SPOTLIGHT_MOBILE_EXPANDED
        ? "Thu gọn lại còn Top 3 ▲"
        : `Xem tiếp Top 4 – ${topItems.length} (còn ${topItems.length - 3} đơn) ▼`;
    } else {
      mBtn.classList.add("hidden");
    }
  }
  grid.innerHTML = topItems.map((o, idx) => {
    const top3 = idx < 3, flags = [];
    if (o.status === "urgent") flags.push("⚡ Gấp");
    if (o.is_low_fee) flags.push("💰 Phí thấp");
    if (o.is_fast_flight) flags.push("✈️ Bay nhanh");
    return `
      <div class="spot-row${top3 ? " spot-row-top3" : ""}" onclick="openDetail(${o.id})" role="button" tabindex="0" onkeydown="if(event.key==='Enter')openDetail(${o.id})">
        <span class="rank-num${top3 ? "" : " rank-num-std"}">${idx + 1}</span>
        <div class="spot-info">
          <div class="spot-line1">${codeChip(o, "spot-code")}<span class="spot-name">${esc(o.title)}</span></div>
          <div class="spot-line2"><span>📍 ${esc(o.county || o.region || "Đài Loan")}</span><span>• ${esc(peopleText(o))}</span>${flags.length ? `<span class="spot-flags">• ${esc(flags.join(" · "))}</span>` : ""}</div>
        </div>
        <div class="spot-right">
          <div class="spot-sal"><div class="spot-sal-main tabular">${esc(compactIncome(o))}</div>${known(o.total_income_min_ntd) ? `<div class="spot-sal-sub tabular">CB ${esc(moneyPrimary(o.base_salary_ntd))}</div>` : ""}</div>
          <button type="button" class="btn btn-zalo spot-zalo-btn" onclick="event.stopPropagation();openContact(${o.id})">Liên hệ</button>
        </div>
      </div>`;
  }).join("");
}


// =========================================================================
// ORDERS & FILTERS (SIÊU DỄ DÙNG CHO NGƯỜI LAO ĐỘNG)
// =========================================================================
const INDUSTRY_ICONS = {
  "Công xưởng": "🏭",
  "Điện tử": "💻",
  "CNC": "⚙️",
  "Cơ khí, thợ hàn": "🔧",
  "Xây dựng, lắp đặt": "🏗️",
  "Dệt may": "🧵",
  "Nông nghiệp": "🌾",
  "Chăn nuôi": "🐄",
  "Nấu ăn": "🍳",
  "Hộ lý": "🩺",
  "Giúp việc gia đình": "🏠",
  "Đơn hàng khác": "📦"
};

let ADV_OPEN = false;
function toggleAdvancedFilters(forceOpen) {
  ADV_OPEN = typeof forceOpen === "boolean" ? forceOpen : !ADV_OPEN;
  const body = document.getElementById("adv-filter-body");
  const arrow = document.getElementById("adv-toggle-arrow");
  if (body) body.classList.toggle("hidden", !ADV_OPEN);
  if (arrow) arrow.textContent = ADV_OPEN ? "Thu gọn ▲" : "Mở ▼";
}

function updateAdvancedBadge() {
  let cnt = 0;
  if (FILTERS.status !== "all" && FILTERS.status !== "urgent") cnt++;
  if (document.getElementById("f-age").value) cnt++;
  if (document.getElementById("f-height").value) cnt++;
  if (document.getElementById("f-weight").value) cnt++;
  if (Number(document.getElementById("f-base").value) > 0) cnt++;
  if (Number(document.getElementById("f-total").value) > 0) cnt++;
  const badge = document.getElementById("adv-active-count");
  if (badge) {
    badge.textContent = `Đang chọn ${cnt}`;
    badge.classList.toggle("hidden", cnt === 0);
  }
}

function setQuickWho(who) {
  const genderEl = document.getElementById("f-gender");
  const coupleChip = document.getElementById("t-couple");
  if (who === "couple") {
    genderEl.value = "all";
    FILTERS.couple = true;
  } else {
    genderEl.value = who;
    FILTERS.couple = false;
  }
  if (coupleChip) {
    coupleChip.classList.toggle("active", FILTERS.couple);
    coupleChip.querySelector(".toggle-dot").textContent = FILTERS.couple ? "✓" : "";
  }
  syncWhoButtons();
  loadOrders();
}

function syncWhoFromGender() {
  const g = document.getElementById("f-gender").value;
  if (g === "Nam" || g === "Nữ") {
    FILTERS.couple = false;
    const coupleChip = document.getElementById("t-couple");
    if (coupleChip) {
      coupleChip.classList.remove("active");
      coupleChip.querySelector(".toggle-dot").textContent = "";
    }
  }
  syncWhoButtons();
}

function syncWhoButtons() {
  const g = document.getElementById("f-gender").value;
  const activeWho = FILTERS.couple ? "couple" : (g === "Nam" || g === "Nữ" ? g : "all");
  document.querySelectorAll(".who-btn").forEach(b => b.classList.toggle("active", b.dataset.who === activeWho));
}

function syncUrgentQuickChip() {
  const el = document.getElementById("t-urgentQuick");
  if (!el) return;
  const isUrg = FILTERS.status === "urgent";
  el.classList.toggle("active", isUrg);
  el.querySelector(".toggle-dot").textContent = isUrg ? "✓" : "";
}

function toggleUrgentQuick() {
  setStatus(FILTERS.status === "urgent" ? "all" : "urgent");
}

let debounceTimer = null;
function debouncedLoadOrders() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(loadOrders, 220);
}

function renderRegionPills() {
  const box = document.getElementById("region-pills");
  const keys = Object.keys(REGIONS);
  box.innerHTML = `<button type="button" class="pill ${FILTERS.region === 'all' ? 'active' : ''}" onclick="setRegion('all')">🌏 Toàn Đài Loan</button>` +
    keys.map(r => `<button type="button" class="pill ${FILTERS.region === r ? 'active' : ''}" onclick="setRegion('${esc(r)}')">${esc(r)}</button>`).join("");

  const countySel = document.getElementById("f-county");
  const list = FILTERS.region === "all" ? Object.values(REGIONS).flat() : (REGIONS[FILTERS.region] || []);
  countySel.innerHTML = `<option value="all">📍 Tất cả Huyện / Thành phố</option>` +
    list.map(c => `<option value="${esc(c)}" ${FILTERS.county === c ? 'selected' : ''}>${esc(c)}</option>`).join("");
}

function renderIndustryPills() {
  const box = document.getElementById("industry-pills");
  box.innerHTML = `<button type="button" class="pill ${FILTERS.industry === 'all' ? 'active' : ''}" onclick="setIndustry('all')">Tất cả ngành</button>` +
    INDUSTRIES.map(ind => `<button type="button" class="pill ${FILTERS.industry === ind ? 'active' : ''}" onclick="setIndustry('${esc(ind)}')">${INDUSTRY_ICONS[ind] || "•"} ${esc(ind)}</button>`).join("");
}

function setStatus(st) {
  FILTERS.status = st;
  document.querySelectorAll(".seg-btn").forEach(b => b.classList.toggle("active", b.dataset.st === st));
  syncUrgentQuickChip();
  loadOrders();
}
function setRegion(r) {
  FILTERS.region = r;
  FILTERS.county = "all";
  renderRegionPills();
  loadOrders();
}
function setIndustry(ind) {
  FILTERS.industry = ind;
  renderIndustryPills();
  loadOrders();
}
function toggleBool(key) {
  FILTERS[key] = !FILTERS[key];
  const el = document.getElementById(`t-${key}`);
  if (el) {
    el.classList.toggle("active", FILTERS[key]);
    el.querySelector(".toggle-dot").textContent = FILTERS[key] ? "✓" : "";
  }
  if (key === "couple") {
    if (FILTERS.couple) document.getElementById("f-gender").value = "all";
    syncWhoButtons();
  }
  loadOrders();
}

function resetFilters() {
  FILTERS.status = "all";
  FILTERS.region = "all";
  FILTERS.county = "all";
  FILTERS.industry = "all";
  ["lowFee", "fastFlight", "tattoo", "short", "couple", "returnee", "noExp"].forEach(k => {
    FILTERS[k] = false;
    const el = document.getElementById(`t-${k}`);
    if (el) {
      el.classList.remove("active");
      el.querySelector(".toggle-dot").textContent = "";
    }
  });
  ["f-q", "f-age", "f-height", "f-weight"].forEach(id => { document.getElementById(id).value = ""; });
  document.getElementById("f-gender").value = "all";
  document.getElementById("f-base").value = "0";
  document.getElementById("f-total").value = "0";
  document.getElementById("f-sort").value = "priority";
  document.querySelectorAll(".seg-btn").forEach(b => b.classList.toggle("active", b.dataset.st === "all"));
  syncWhoButtons();
  syncUrgentQuickChip();
  renderRegionPills();
  renderIndustryPills();
  loadOrders();
}

function applyFiltersFromAI(f) {
  resetFilters();
  if (f.status && f.status !== "recruiting") {
    FILTERS.status = f.status;
    document.querySelectorAll(".seg-btn").forEach(b => b.classList.toggle("active", b.dataset.st === f.status));
    syncUrgentQuickChip();
  }
  if (f.region) { FILTERS.region = f.region; renderRegionPills(); }
  if (f.county) { FILTERS.county = f.county; document.getElementById("f-county").value = f.county; }
  if (f.industry) { FILTERS.industry = f.industry; renderIndustryPills(); }
  if (f.gender) document.getElementById("f-gender").value = f.gender;
  if (f.age) document.getElementById("f-age").value = f.age;
  if (f.height) document.getElementById("f-height").value = f.height;
  if (f.weight) document.getElementById("f-weight").value = f.weight;
  if (f.minBaseSalary) {
    const sel = document.getElementById("f-base");
    sel.value = f.minBaseSalary >= 30000 ? "30000" : (f.minBaseSalary >= 28000 ? "28000" : "20000");
  }
  ["lowFee", "fastFlight", "tattoo", "short", "couple", "noExp"].forEach(k => {
    if (f[k]) {
      FILTERS[k] = true;
      const el = document.getElementById(`t-${k}`);
      if (el) {
        el.classList.add("active");
        el.querySelector(".toggle-dot").textContent = "✓";
      }
    }
  });
  syncWhoButtons();
  if (f.age || f.height || f.weight || f.minBaseSalary) toggleAdvancedFilters(true);
  switchView("orders");
  loadOrders();
  showToast("Đã lọc sẵn các đơn phù hợp theo yêu cầu của bạn!");
}

/** Ô số liệu đầu trang: bằng 0 thì ẩn cả ô. */
function setStat(id, n) { $(id).textContent = n; $(id).closest(".stat-box").classList.toggle("hidden", !n); }

async function loadOrders() {
  const params = new URLSearchParams();
  const q = document.getElementById("f-q").value.trim();
  const county = document.getElementById("f-county").value;
  const gender = document.getElementById("f-gender").value;
  const age = document.getElementById("f-age").value;
  const height = document.getElementById("f-height").value;
  const weight = document.getElementById("f-weight").value;
  const minBase = document.getElementById("f-base").value;
  const minTotal = document.getElementById("f-total").value;
  const sort = document.getElementById("f-sort").value;

  FILTERS.county = county;
  if (q) params.set("q", q);
  if (FILTERS.status !== "all") params.set("status", FILTERS.status);
  if (FILTERS.region !== "all") params.set("region", FILTERS.region);
  if (county && county !== "all") params.set("county", county);
  if (FILTERS.industry !== "all") params.set("industry", FILTERS.industry);
  if (gender !== "all") params.set("gender", gender);
  if (age) params.set("age", age);
  if (height) params.set("height", height);
  if (weight) params.set("weight", weight);
  if (Number(minBase) > 0) params.set("minBaseSalary", minBase);
  if (Number(minTotal) > 0) params.set("minTotalIncome", minTotal);
  if (FILTERS.lowFee) params.set("lowFee", "true");
  if (FILTERS.fastFlight) params.set("fastFlight", "true");
  if (FILTERS.tattoo) params.set("tattoo", "true");
  if (FILTERS.short) params.set("short", "true");
  if (FILTERS.couple) params.set("couple", "true");
  if (FILTERS.returnee) params.set("returnee", "true");
  if (FILTERS.noExp) params.set("noExp", "true");
  if (sort) params.set("sort", sort);

  updateAdvancedBadge();
  const hasFilter = Array.from(params.keys()).some(k => k !== "sort");
  document.getElementById("btn-reset-filters").classList.toggle("hidden", !hasFilter);
  $("view-orders").classList.toggle("has-filter", hasFilter);
  const picked = Array.from(params.keys()).filter(k => k !== "sort" && k !== "q").length;
  document.querySelectorAll(".filter-count").forEach(e => { e.textContent = picked; e.classList.toggle("hidden", !picked); });
  renderQuickChips(); SHOWN = PAGE_SIZE;

  try {
    const data = await api(`/api/public/orders?${params.toString()}`);
    ALL_ORDERS_CACHE = data.orders || [];
    if (data.staff) document.querySelectorAll(".login-link span").forEach(e => { e.textContent = "Quản trị"; });
    renderOrders(ALL_ORDERS_CACHE);
    if (!hasFilter) {
      SPOTLIGHT_ORDERS_CACHE = ALL_ORDERS_CACHE.slice();
      renderSpotlight(); renderQuickChips();
      const open = ALL_ORDERS_CACHE.filter(o => o.status !== "closed");
      setStat("stat-open", open.length); setStat("stat-tattoo", open.filter(o => o.accepts_tattoo).length); setStat("stat-short", open.filter(o => o.accepts_short).length);
    }
  } catch (err) {
    showNotice("Chưa tải được đơn hàng", err.message, true);
    $("orders-count-label").textContent = "Chưa tải được dữ liệu";
  }
}

const telLink = p => `<a class="tel" href="tel:${esc(p)}">${esc(fmtPhone(p))}</a>`;
/** Trên thông tin đơn chỉ hiện tên người phụ trách. Số điện thoại chỉ lấy từ máy chủ khi khách bấm Liên hệ (openContact). */
const contactName = o => (o.officer ? o.officer.name : "Hotline công ty");
const officerLine = o => `${o.officer ? "Cán bộ phụ trách" : "Tư vấn"}: <strong>${esc(contactName(o))}</strong>`;
function badges(o) {
  const b = (cls, t) => `<span class="badge ${cls}">${t}</span>`;
  return [o.industry && b("b-neutral", esc(o.industry)), o.is_fast_flight && b("b-urgent", "Bay nhanh"), o.is_low_fee && b("b-open", "💰 Phí thấp"), o.accepts_tattoo && b("b-tattoo", "Lấy hình xăm"), o.accepts_short && b("b-short", "Nhận thấp bé"),
    o.couple_friendly && b("b-couple", "Cặp vợ chồng"), o.experience_required === false && b("b-open", "Không cần kinh nghiệm"), o.approval_no && b("b-neutral", "Có số phiếu chấp thuận")].filter(Boolean).join("");
}
function salaryStrip(o) {
  return `<div class="salary-strip">
    <div class="salary-col"><div class="salary-k">Lương cơ bản</div><div class="salary-v tabular">${esc(moneyPrimary(o.base_salary_ntd))}</div><div class="salary-sub tabular">${esc(paySub(o, moneySecondary(o.base_salary_ntd)))}</div></div>
    <div class="salary-col"><div class="salary-k">Tổng thu nhập ghi trong tin</div><div class="salary-v tabular" style="color:var(--emerald);">${esc(incomeText(o))}</div><div class="salary-sub tabular">${esc(incomeSub(o))}</div></div>
  </div>`;
}
function specs(o) {
  const box = (k, v) => `<div class="spec-box"><div class="spec-k">${k}</div><div class="spec-v tabular">${esc(v)}</div></div>`;
  return `<div class="specs-grid">${box("Giới tính, số lượng", peopleText(o))}${box("Độ tuổi", rangeText(o.age_min, o.age_max, "tuổi"))}${box("Chiều cao", minText(o.height_male, o.height_female, "cm"))}${box("Cân nặng", minText(o.weight_male, o.weight_female, "kg"))}</div>`;
}

const ICON_CALL = '<svg class="ico-call" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/></svg>';
/** Nút liên hệ có tên người phụ trách, không có số. */
const contactBtn = (o, click = `openContact(${o.id})`) => `<button type="button" class="btn btn-call m-call" onclick="${click}">${ICON_CALL}<span><small>${o.officer ? "Liên hệ cán bộ phụ trách" : "Liên hệ"}</small><b>${esc(contactName(o))}</b></span></button>`;

/** Thẻ đơn gọn cho điện thoại: đủ nơi làm, lương, điều kiện và tên cán bộ phụ trách; bấm vào thẻ để xem hết. */
function phoneCard(o) {
  const closed = o.status === "closed", facts = [peopleText(o), known(o.age_min) || known(o.age_max) ? rangeText(o.age_min, o.age_max, "tuổi") : "", known(o.height_male) || known(o.height_female) ? minText(o.height_male, o.height_female, "cm") : ""].filter(Boolean);
  const income = known(o.total_income_min_ntd);
  return `
    <article class="card order-card m-card${closed ? " is-closed" : ""}" data-id="${o.id}" onclick="openDetail(${o.id})">
      <div class="m-top">${codeChip(o)}<span class="m-place">📍 ${esc([o.county, o.region].filter(Boolean).join(", ") || "Đài Loan")}</span>${o.status === "open" ? "" : statusBadge(o)}</div>
      <h3 class="order-title">${esc(o.title)}</h3>
      ${factoryLine(o)}
      <div class="m-pay">
        <div><span>Lương cơ bản</span><b class="tabular">${esc(moneyPrimary(o.base_salary_ntd))}</b><small class="tabular">${known(o.base_salary_ntd) ? esc(paySub(o, CURRENCY_MODE === "ntd" ? fmtVnd(o.base_salary_ntd) : fmtNtd(o.base_salary_ntd))) : "Hỏi cán bộ"}</small></div>
        <div><span>Tổng thu nhập</span><b class="tabular${income ? " m-green" : ""}">${esc(incomeText(o))}</b><small class="tabular">${income ? esc(incomeText(o, CURRENCY_MODE === "ntd" ? "vnd" : "ntd")) : "Con số đang cập nhật"}</small></div>
      </div>
      ${o.salary_assumed ? "" : wageLine(o)}
      <div class="m-facts">${esc(facts.join(" · "))}${updating(o).length ? `<small>Đang cập nhật: ${updating(o).join(", ")}</small>` : ""}</div>
      <div class="tag-row">${badges(o)}${LEAD_FORM.enabled && !closed ? '<span class="m-more-link">Xem chi tiết ›</span>' : ""}</div>
      <div class="m-act" onclick="event.stopPropagation()">
        ${closed ? "" : contactBtn(o)}
        ${leadBtn(o) || `<button type="button" class="btn btn-outline" onclick="openDetail(${o.id})">Chi tiết</button>`}
      </div>
    </article>`;
}

function showMore() { SHOWN += PAGE_SIZE; renderOrders(ALL_ORDERS_CACHE); }

function renderOrders(list) {
  if (FILTERS.status === "all") list = list.filter(o => o.status !== "closed"); // đơn hết hạn chỉ hiện khi chọn "Hết hạn"
  $("orders-count-label").textContent = list.length ? (PHONE.matches ? `${list.length} đơn hàng` : `Tìm thấy ${list.length} đơn hàng Đài Loan`) : "Chưa có đơn phù hợp";
  $("f-sort").classList.toggle("hidden", !list.length && PHONE.matches);
  $("sheet-apply").textContent = list.length ? `Xem ${list.length} đơn` : "Chưa có đơn khớp";
  if (PHONE.matches) {
    $("orders-empty").classList.toggle("hidden", list.length > 0);
    const left = list.length - SHOWN;
    $("orders-grid").innerHTML = list.slice(0, SHOWN).map(phoneCard).join("") + (left > 0 ? `<button type="button" class="btn btn-outline m-more" onclick="showMore()">Xem thêm ${Math.min(left, PAGE_SIZE)} đơn (còn ${left})</button>` : "");
    return;
  }
  $("orders-empty").classList.toggle("hidden", list.length > 0);
  $("orders-grid").innerHTML = list.map(o => `
    <article class="card order-card" data-id="${o.id}">
      <div>
        <div class="order-head">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:7px;"><span class="order-loc">📍 ${esc(placeText(o))}</span>${codeChip(o)}</div>
          ${statusBadge(o)}
        </div>
        <h3 class="order-title" onclick="openDetail(${o.id})">${esc(o.title)}</h3>
        ${factoryLine(o)}
        <div class="tag-row">${badges(o)}</div>
        <div style="margin-top:12px;">${salaryStrip(o)}</div>
        ${o.salary_assumed ? "" : wageLine(o)}
        <div style="margin-top:10px;">${specs(o)}</div>
        <div class="meta-lines" style="margin-top:10px;">
          <div>⏱ <strong>Tăng ca:</strong> ${esc(o.overtime_text || UNKNOWN)}</div>
          <div>🏠 <strong>Ăn ở:</strong> ${esc(o.housing_text || UNKNOWN)}</div>
          <div>💼 <strong>Chi phí:</strong> ${esc(o.fee_text || "Đang cập nhật, hỏi cán bộ")}</div>
          ${o.deadline ? `<div>📅 <strong>Hạn nộp hồ sơ:</strong> ${vnDate(o.deadline)}</div>` : ""}
        </div>
      </div>
      <div class="officer-strip">
        <div style="font-size:12.5px;">${officerLine(o)}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${o.status === "closed" ? "" : `<button class="btn btn-zalo btn-sm" style="flex:1;" onclick="openContact(${o.id})">Liên hệ</button>`}
          ${leadBtn(o, "order", "btn btn-brand btn-sm")}
          <button class="btn btn-outline btn-sm" onclick="copyCTV(${o.id})">Copy tin</button>
          <button class="btn ${LEAD_FORM.enabled ? "btn-outline" : "btn-brand"} btn-sm" onclick="openDetail(${o.id})">Chi tiết</button>
        </div>
      </div>
    </article>`).join("");
}

function openDetail(id) {
  const o = findOrder(id);
  if (!o) return;
  $("detail-head").innerHTML = `<div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px;"><span class="order-loc">📍 ${esc(placeText(o))}</span>${codeChip(o)}${statusBadge(o)}</div>
      <h3 style="margin:0;font-size:18px;line-height:1.35;">${esc(o.title)}</h3>
    </div><button class="close-x" onclick="closeModal('detail-modal')" aria-label="Đóng">×</button>`;
  // [tên ô, nội dung, có phải ô quan trọng không]: ô quan trọng còn trống thì vẫn hiện, ghi rõ đang cập nhật.
  const rows = [["Đơn vị tuyển", supplierText(o)], ["Nhà máy / chủ sử dụng", o.company_name, 1], ["Địa điểm", o.location_detail || placeText(o)], ["Công việc", o.summary, 1], ["Yêu cầu", o.requirements], ["Tăng ca", o.overtime_text, 1], ["Ăn ở", o.housing_text, 1], ["Chi phí", o.fee_text, 1], ["Hợp đồng", o.contract_text, 1], ["Hình thức tuyển", o.interview_type], ["Ngày phỏng vấn", vnDate(o.interview_date)], ["Hạn nộp hồ sơ", vnDate(o.deadline), 1], ["Số phiếu chấp thuận", o.approval_no, 1]].filter(r => r[1] || r[2]);
  $("detail-body").innerHTML = `<div class="tag-row">${badges(o)}</div>${salaryStrip(o)}${wageLine(o)}${specs(o)}
    <div class="contact-line detail-share"><span>${officerLine(o)}</span><span><button type="button" class="btn btn-outline btn-sm" onclick="shareOrder(${o.id})">Gửi đơn này</button>${PHONE.matches && LEAD_FORM.enabled ? `<button type="button" class="btn btn-outline btn-sm" onclick="copyCTV(${o.id})">Copy tin</button>` : ""}</span></div>
    <dl class="detail-rows">${rows.map(([k, v]) => `<div><dt>${k}</dt>${v ? `<dd>${esc(v)}</dd>` : `<dd class="dd-wait">${UNKNOWN}</dd>`}</div>`).join("")}</dl>
    ${rows.some(r => !r[1]) ? `<p class="detail-missing">Ô ghi "${UNKNOWN}" là tin tuyển dụng chưa nêu. Anh/chị hỏi cán bộ và xem hợp đồng trước khi quyết định.</p>` : ""}`;
  $("detail-foot").innerHTML = `<button class="btn btn-outline btn-sm" onclick="copyCTV(${o.id})">Copy tin</button>${o.status === "closed" ? "" : `<button class="btn btn-zalo btn-sm" onclick="closeModal('detail-modal');openContact(${o.id})">Liên hệ tư vấn</button>`}${leadBtn(o, "order", "btn btn-brand btn-sm")}<button class="btn ${LEAD_FORM.enabled ? "btn-outline" : "btn-brand"} btn-sm" onclick="closeModal('detail-modal')">Đóng</button>`;
  if (PHONE.matches && o.status !== "closed") $("detail-foot").innerHTML = `${leadBtn(o) || `<button class="btn btn-outline" onclick="copyCTV(${o.id})">Copy tin</button>`}${contactBtn(o, `closeModal('detail-modal');openContact(${o.id})`)}`;
  openModal("detail-modal");
  $("detail-body").scrollTop = 0;
}

function copyText(text, ok) {
  if (!navigator.clipboard) return showToast("Trình duyệt không cho sao chép tự động.");
  navigator.clipboard.writeText(text).then(() => showToast(ok)).catch(() => showToast("Không sao chép được."));
}
function copyCTV(id) {
  const o = findOrder(id);
  if (!o) return;
  const line = (k, v) => (v ? `${k}: ${v}` : null);
  copyText([o.code ? `${o.code} – ${o.title}` : o.title, line("Nơi làm việc", placeText(o)), line("Tuyển", peopleText(o)), known(o.age_min) || known(o.age_max) ? line("Tuổi", rangeText(o.age_min, o.age_max, "tuổi")) : null, known(o.base_salary_ntd) ? line("Lương cơ bản", `${fmtNtd(o.base_salary_ntd)}/tháng${o.salary_assumed ? " (tạm ghi, hỏi lại cán bộ)" : ", chưa gồm tăng ca"}`) : null,
    line("Tăng ca", o.overtime_text), line("Ăn ở", o.housing_text), line("Chi phí", o.fee_text), line("Hình thức tuyển", o.interview_type), line("Hạn nộp hồ sơ", vnDate(o.deadline)), o.supplier ? line("Đơn vị tuyển", o.supplier === "company" ? supplierText(o) : "đơn vị khác") : null].filter(Boolean).join("\n"), `Đã sao chép tin đơn${o.code ? ` ${o.code}` : ""}`);
}

async function loadOfficers() {
  try { OFFICERS_CACHE = (await api("/api/public/officers")).officers; } catch { OFFICERS_CACHE = []; }
  setStat("stat-officers", OFFICERS_CACHE.length);
}
function renderOfficersDirectory() {
  $("officers-grid").innerHTML = OFFICERS_CACHE.map(u => `
    <div class="card" style="padding:18px;display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
      <div>
        <div style="display:flex;gap:12px;align-items:flex-start;">
          <div class="avatar" style="background:${esc(u.avatar_color)};width:50px;height:50px;font-size:15px;">${esc(u.initials)}</div>
          <div><h3 style="margin:0;font-size:16px;">${esc(u.name)}</h3><div style="font-size:12.5px;color:var(--text-muted);">${esc(u.title)}</div>
          <div class="tag-row">${u.regions.map(r => `<span class="badge b-neutral">${esc(r)}</span>`).join("")}<span class="badge b-open">${u.open_orders} đơn đang tuyển</span></div></div>
        </div>
        ${u.bio ? `<p style="margin:10px 0 0;font-size:13px;color:var(--text-muted);">${esc(u.bio)}</p>` : ""}
        ${u.working_hours ? `<p style="margin:6px 0 0;font-size:13px;">Giờ hỗ trợ: ${esc(u.working_hours)}</p>` : ""}
      </div>
      <div style="display:flex;gap:8px;"><button class="btn btn-zalo btn-sm" style="flex:1;" onclick="openContact(null,'${esc(u.id)}')">Liên hệ</button>${u.facebook_url ? `<a class="btn btn-fb btn-sm" href="${esc(u.facebook_url)}" target="_blank" rel="noopener">Facebook</a>` : ""}</div>
    </div>`).join("") || `<div class="card officers-empty"><p>Danh sách cán bộ đang cập nhật. Anh/chị gọi hoặc nhắn Zalo hotline, công ty sẽ chuyển tới người phụ trách.</p><button type="button" class="btn btn-call" onclick="openContact()">Liên hệ hotline</button></div>`;
}

// ===== Trợ lý =====
let CHAT_ORDERS = [], CHAT_READY = false, CHAT_BUSY = false, CHAT_PERSONA = "lao_dong", CHAT_CONTEXT = {}, CHAT_HISTORY = [], CHAT_DRAFTS = [], CHAT_QUICK = [], CHAT_ROUND = 0, CHAT_ABOUT = null;
const CHAT_HELLO = {};

/** Mở khung trò chuyện. about = đơn đang xem, để trợ lý hỏi đúng đơn đó mà không bắt khách nhớ mã. */
function openChat(about = null) {
  $("chat-drawer").classList.remove("hidden");
  if (!CHAT_READY || (!CHAT_HISTORY.length && CHAT_ABOUT !== about)) setPersona(CHAT_PERSONA, about);
  else if (about && about !== CHAT_ABOUT) aboutCard(about);
  if (!PHONE.matches) $("chat-input").focus(); // điện thoại: không bật bàn phím che mất nội dung
}
function closeChat() { $("chat-drawer").classList.add("hidden"); }

const line = d => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const AGENT_ICONS = {
  find: line('<circle cx="11" cy="11" r="6.500"/><path d="m20 20-4.300-4.300"/>'), pay: line('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/><path d="M6.500 12h.01M17.500 12h.01"/>'),
  fee: line('<path d="M4 7.500A2.500 2.500 0 0 1 6.500 5H18v3M4 7.500V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H4.500"/><path d="M16 13.500h.01"/>'), file: line('<path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>'),
  safe: line('<path d="M12 3l7 3v5.500c0 4.300-2.900 7.600-7 9.500-4.100-1.900-7-5.200-7-9.500V6l7-3z"/><path d="m9 12 2.200 2.200L15 10.300"/>'), call: line('<path d="M6 3.500h3l1.500 4.500-2 1.500a12 12 0 0 0 6 6l1.500-2 4.500 1.500v3a2 2 0 0 1-2.200 2A17 17 0 0 1 4 5.700a2 2 0 0 1 2-2.200z"/>'),
  post: line('<path d="M4 20h4L19 9a2.100 2.100 0 0 0-3-3L5 17l-1 3zM14.500 7.500l3 3"/>'), team: line('<circle cx="9" cy="8.500" r="3"/><path d="M3.500 19a5.500 5.500 0 0 1 11 0M16 6a3 3 0 0 1 0 5.500M17.500 14.200A5.500 5.500 0 0 1 20.500 19"/>')
};
const CHAT_MENU = {
  lao_dong: [["find", "Tìm đơn hợp với tôi", "form"], ["pay", "Lương ở Đài Loan", "Lương tối thiểu Đài Loan bao nhiêu?"], ["fee", "Chi phí đi", "Chi phí đi Đài Loan bao nhiêu?"], ["file", "Hồ sơ cần gì", "Hồ sơ cần giấy tờ gì?"], ["safe", "Tránh bị lừa", "Làm sao biết đơn thật?"], ["call", "Gặp cán bộ", "contact"]],
  ctv: [["find", "Tìm đơn cho ứng viên", "form"], ["post", "Soạn tin đăng Zalo", "post"], ["safe", "Khách sợ bị lừa", "Khách sợ bị lừa thì trả lời sao?"], ["fee", "Khách chê phí cao", "Khách chê phí cao thì trả lời sao?"], ["team", "Chính sách CTV", "Chính sách cộng tác viên thế nào?"], ["call", "Gặp cán bộ", "contact"]]
};

async function setPersona(p, about = null) {
  const round = ++CHAT_ROUND;
  CHAT_PERSONA = p; CHAT_CONTEXT = {}; CHAT_HISTORY = []; CHAT_BUSY = false; CHAT_ABOUT = null;
  for (const x of ["lao_dong", "ctv"]) { $(`persona-${x}`).classList.toggle("active", x === p); $(`persona-${x}`).setAttribute("aria-pressed", x === p); }
  $("chat-messages").innerHTML = ""; suggestions([]);
  try {
    const h = CHAT_HELLO[p] || (CHAT_HELLO[p] = await api(`/api/agent/hello?persona=${p}`)); if (round !== CHAT_ROUND) return;
    CHAT_READY = true; CHAT_QUICK = h.quick_replies || []; $("chat-title").textContent = h.name;
    if (about && aboutCard(about)) return;
    bubble("assistant", p === "ctv" ? "Chào anh/chị cộng tác viên. Tôi tìm đơn cho ứng viên, soạn tin đăng và gợi ý cách trả lời khách. Anh/chị cần gì ạ?" : "Chào anh/chị. Tôi giúp tìm đơn hợp tuổi, chiều cao và trả lời câu hỏi về đi làm ở Đài Loan. Anh/chị cần gì ạ?");
    const m = document.createElement("div"); m.className = "chat-menu";
    m.innerHTML = CHAT_MENU[p].map(([i, t], n) => `<button type="button" onclick="chatMenu(${n})">${AGENT_ICONS[i]}${esc(t)}</button>`).join("");
    $("chat-messages").appendChild(m); $("chat-messages").scrollTop = 0;
  } catch (err) { if (round === CHAT_ROUND) bubble("assistant", esc(err.message)); }
}
/** Khách bấm trợ lý khi đang xem một đơn: nhắc lại đúng đơn đó và cho chạm vào câu hay hỏi. */
function aboutCard(id) {
  const o = findOrder(id); if (!o) return false;
  CHAT_ABOUT = id; CHAT_CONTEXT = { ...CHAT_CONTEXT, focus_id: id };
  const asks = [CHAT_PERSONA === "ctv" ? ["Soạn tin đăng đơn này", "post"] : ["Tôi có đủ điều kiện không?", "fit"], ["Ăn ở", "food"], ["Chi phí", "fee"], ["Tăng ca", "ot"]];
  bubble("assistant", `Anh/chị đang xem đơn này, muốn hỏi gì ạ?
    <div class="chat-order"><div class="co-top">${o.code ? `<b>${esc(o.code)}</b>` : ""}<span>${esc(o.county || o.region || "Đài Loan")}</span></div><div class="co-title">${esc(o.title)}</div>${known(o.base_salary_ntd) ? `<div class="co-pay tabular">${esc(moneyPrimary(o.base_salary_ntd))} <span>${o.salary_assumed ? "tạm ghi" : "lương cơ bản"}</span></div>` : ""}</div>
    <div class="about-asks">${asks.map(([t, k]) => `<button type="button" onclick="askOrder(${id},'${k}')">${esc(t)}</button>`).join("")}</div>`).classList.add("msg-wide");
  suggestions([[CHAT_PERSONA === "ctv" ? "Tìm cho ứng viên khác" : "Tìm đơn hợp với tôi", chatForm], ["Câu hỏi khác", () => setPersona(CHAT_PERSONA)]]);
  return true;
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
      <label>Muốn làm ở<select class="select" name="region"><option value="">Khu vực nào cũng được</option>${Object.keys(REGIONS).map(r => `<option>${esc(r)}</option>`).join("")}</select></label>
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
  const list = SPOTLIGHT_ORDERS_CACHE.filter(o => o.status !== "closed").slice(0, 6);
  if (!list.length) return bubble("assistant", "Hiện chưa có đơn nào đang tuyển để soạn tin.");
  bubble("assistant", `Anh/chị chọn đơn cần soạn tin:<div class="chat-pick">${list.map(o => `<button type="button" onclick="askOrder(${o.id},'post')">${o.code ? `<b>${esc(o.code)}</b> ` : ""}${esc(o.title)}</button>`).join("")}</div>`).classList.add("msg-wide");
}
/** Hỏi về một đơn: gửi số thứ tự nội bộ (#id) để trợ lý tìm đúng đơn, màn hình thì hiện tên đơn, hoặc mã nếu là cán bộ. */
function askOrder(id, kind) {
  const o = findOrder(id); if (!o) return;
  const q = { fit: ["Tôi có đủ điều kiện đơn", "không?"], post: ["Soạn tin Zalo đơn", ""], food: ["Ăn ở đơn", "thế nào?"], fee: ["Chi phí đơn", "thế nào?"], ot: ["Tăng ca đơn", "thế nào?"] }[kind];
  sendChat(`${q[0]} #${id} ${q[1]}`.trim(), `${q[0]} ${o.code || `"${shortName(o)}"`} ${q[1]}`.trim());
}

function suggestions(list) {
  $("chat-suggestions").innerHTML = list.map((t, i) => `<button type="button" class="chat-sug-btn" data-i="${i}">${esc(Array.isArray(t) ? t[0] : t)}</button>`).join("");
  $("chat-suggestions").onclick = e => { const b = e.target.closest("[data-i]"); if (!b) return; const t = list[b.dataset.i]; Array.isArray(t) ? t[1]() : sendChat(t); };
  $("chat-suggestions").scrollLeft = 0;
}
/** Gợi ý câu hỏi tiếp theo, bám theo thứ vừa trả lời. */
function followUps(r) {
  const form = [CHAT_PERSONA === "ctv" ? "Tìm cho ứng viên khác" : "Tìm đơn hợp với tôi", chatForm];
  if (r.orders.length === 1) { const id = r.orders[0].id; return [CHAT_PERSONA === "ctv" ? ["Soạn tin đăng", () => askOrder(id, "post")] : ["Tôi có đủ điều kiện không?", () => askOrder(id, "fit")], ["Ăn ở thế nào?", () => askOrder(id, "food")], ["Chi phí?", () => askOrder(id, "fee")], ["Tăng ca?", () => askOrder(id, "ot")], form].slice(r.draft ? 1 : 0); }
  if (r.orders.length > 1) return ["So sánh các đơn này", "Đơn nào lương cao nhất?", form];
  return [form, ...CHAT_QUICK];
}

function bubble(role, html) {
  const box = $("chat-messages"), row = document.createElement("div"), div = document.createElement("div");
  row.className = `msg-row ${role === "user" ? "is-user" : ""}`; div.className = `msg-bubble ${role === "user" ? "msg-user" : "msg-ai"}`; div.innerHTML = html;
  row.appendChild(div); box.appendChild(row); box.scrollTop = box.scrollHeight; return div;
}
const textHtml = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>");

/** Thẻ đơn trong khung chat. Lý do phù hợp lấy từ câu trả lời của trợ lý nên không lặp lại hai lần. */
function chatOrder(o, why) {
  return `<div class="chat-order"><div class="co-top">${o.code ? `<b>${esc(o.code)}</b>` : ""}<span>${esc(o.county || o.region || "Đài Loan")}</span></div><div class="co-title">${esc(o.title)}</div><div class="co-pay tabular">${known(o.base_salary_ntd) ? `${esc(moneyPrimary(o.base_salary_ntd))} <span>${esc(paySub(o, CURRENCY_MODE === "ntd" ? fmtVnd(o.base_salary_ntd) : fmtNtd(o.base_salary_ntd)))}</span>` : "Lương: hỏi cán bộ"}</div>${why ? `<div class="co-why">${esc(why)}</div>` : ""}
    <div class="co-act"><button type="button" class="btn btn-outline" onclick="openDetail(${o.id})">Chi tiết</button><button type="button" class="btn btn-call" onclick="openContact(${o.id})">${ICON_CALL} Liên hệ</button></div></div>`;
}
function handoffHtml(h) {
  const o = h.order_id ? findOrder(h.order_id) : null, later = LEAD_FORM.enabled ? `<div class="co-act">${leadBtn(o && o.status !== "closed" ? o : null, "chat")}</div>` : "";
  if (o && o.officer) return `<div class="chat-hand"><div><span>Cán bộ phụ trách<b>${esc(o.officer.name)}</b></span><button type="button" class="btn btn-call" onclick="openContact(${o.id})">${ICON_CALL} Liên hệ</button></div></div>${later}`;
  if (!HOTLINES.length) return `<div class="co-act"><button type="button" class="btn btn-call" onclick="openContact(null)">${ICON_CALL} Gặp cán bộ</button></div>`;
  return `<div class="chat-hand">${HOTLINES.map(p => `<div><span>Hotline công ty<b class="tabular">${esc(fmtPhone(p))}</b></span><a class="btn btn-call" href="tel:${esc(p)}">${ICON_CALL} Gọi</a><a class="btn btn-zalo" href="https://zalo.me/${esc(p)}" target="_blank" rel="noopener">Zalo</a></div>`).join("")}</div>${later}`;
}

function handleChatSubmit(e) { e.preventDefault(); const text = $("chat-input").value.trim(); if (text && !CHAT_BUSY) { $("chat-input").value = ""; sendChat(text); } }

async function sendChat(text, shown = text) {
  if (CHAT_BUSY) return;
  if ($("chat-drawer").classList.contains("hidden")) openChat();
  CHAT_BUSY = true; const round = CHAT_ROUND;
  bubble("user", esc(shown)); suggestions([]);
  const wait = bubble("assistant", '<span class="typing" role="img" aria-label="Đang trả lời"><i></i><i></i><i></i></span>');
  try {
    const r = await api("/api/agent", { method: "POST", body: JSON.stringify({ message: text, persona: CHAT_PERSONA, history: CHAT_HISTORY.slice(-8), context: CHAT_CONTEXT }) });
    if (round !== CHAT_ROUND) return;
    CHAT_CONTEXT = r.context; CHAT_HISTORY.push({ role: "user", text }, { role: "assistant", text: r.reply });
    for (const o of r.orders) if (!findOrder(o.id)) CHAT_ORDERS.push(o);
    const why = {}, lines = r.reply.split("\n").filter(l => { const m = /^(\d)\. (.+?) \(.*?\): (.*)$/.exec(l), o = m && r.orders[m[1] - 1]; if (!o || o.ref !== m[2]) return true; why[o.id] = m[3].replace(/;?\s*lương cơ bản [\d.]+ NT\$ \((.+?)\)/, ". Lưu ý: $1").replace(/;?\s*lương cơ bản [\d.]+ NT\$/, "").replace(/^đang tuyển(?=\.|$)/, "").replace(/^[.;\s]+/, ""); return false; });
    let html = textHtml(lines.join("\n"));
    if (r.draft) { CHAT_DRAFTS.push(r.draft.text); html += `<pre class="chat-draft">${esc(r.draft.text)}</pre><button type="button" class="btn btn-brand chat-copy" onclick="copyText(CHAT_DRAFTS[${CHAT_DRAFTS.length - 1}],'Đã sao chép, anh/chị dán vào Zalo')">Sao chép tin</button>`; }
    else html += r.orders.slice(0, 3).map(o => chatOrder(o, why[o.id])).join("");
    if (r.handoff) html += handoffHtml(r.handoff);
    if (r.sources.length) html += `<div class="chat-sources">Nguồn: ${r.sources.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(", ")}</div>`;
    wait.innerHTML = html; wait.classList.toggle("msg-wide", !!(r.orders.length || r.draft || r.handoff)); suggestions(followUps(r));
  } catch (err) {
    if (round !== CHAT_ROUND) return;
    wait.innerHTML = `${esc(err.message)}<div class="co-act"><button type="button" class="btn btn-outline">Gửi lại</button></div>`;
    wait.querySelector("button").onclick = () => { wait.parentElement.remove(); sendChat(text, shown); };
  } finally {
    if (round === CHAT_ROUND) { CHAT_BUSY = false; const box = $("chat-messages"); box.scrollTop = Math.max(0, wait.parentElement.offsetTop - box.offsetTop - 60); }
  }
}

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
  if (SpeechRec) { $("voice-sheet").classList.remove("hidden"); return listen(about && findOrder(about) ? about : null); }
  openChat(); if (!CHAT_READY) return;
  const tip = bubble("assistant", "Trình duyệt này chưa nghe được giọng nói. Mở web bằng Chrome hoặc Safari thì nói được, còn ở đây anh/chị chọn giúp tôi."); tip.classList.add("msg-wide"); chatForm();
  const box = $("chat-messages"); box.scrollTop = tip.parentElement.offsetTop - box.offsetTop - 12;
}
function voiceState(state, title, html) { $("voice-sheet").dataset.state = state; $("vs-state").textContent = title; if (html !== undefined) $("vs-text").innerHTML = html; $("vs-main").textContent = state === "error" ? "Nói lại" : "Nói xong"; $("vs-main").disabled = state === "done"; }
function voiceFail(v, code) { if (VOICE !== v) return; v.failed = true; clearTimeout(v.timer); const [t, d] = VOICE_ERRORS[code] || ["Tôi chưa nghe được", "Bấm Nói lại, hoặc gõ chữ."]; voiceState("error", t, `<p class="vs-help">${esc(d)}</p>`); }
function listen(about) {
  const rec = new SpeechRec(), v = VOICE = { rec, about, text: "", failed: false }, o = about && findOrder(about);
  rec.lang = "vi-VN"; rec.interimResults = true; rec.maxAlternatives = 1;
  voiceState("wait", o ? (o.code ? `Đang nghe về đơn ${o.code}` : "Đang nghe về đơn này") : "Tôi đang nghe", `<p class="vs-help">Anh/chị nói bình thường, ví dụ</p>${(o ? ["Đơn này ăn ở thế nào?", "Tôi 35 tuổi có đi được không?"] : ["Nam 28 tuổi, cao 1 mét 65, muốn đi Đài Trung", "Có đơn nào cho vợ chồng không?"]).map(t => `<p class="vs-eg">${esc(t)}</p>`).join("")}`);
  rec.onresult = e => { if (VOICE !== v) return; v.text = Array.from(e.results, r => r[0].transcript).join(" ").replace(/\s+/g, " ").trim(); if (v.text) voiceState("hear", $("vs-state").textContent, `<p class="vs-said">${esc(v.text)}</p>`); };
  rec.onstart = () => clearTimeout(v.timer);
  rec.onerror = e => { if (e.error !== "aborted") voiceFail(v, e.error); };
  rec.onend = () => {
    if (VOICE !== v || v.failed) return;
    if (!v.text) return voiceFail(v, "no-speech");
    voiceState("done", "Đang tìm cho anh/chị"); setTimeout(() => { if (VOICE === v) sendVoice(v); }, 450);
  };
  v.timer = setTimeout(() => voiceFail(v, "not-allowed"), 20000); // có trình duyệt im lặng, không báo gì khi thiếu quyền micro
  try { rec.start(); } catch { voiceFail(v, ""); }
}
function closeVoice() { const v = VOICE; VOICE = null; if (v) { clearTimeout(v.timer); try { v.rec.abort(); } catch { /* đã dừng */ } } $("voice-sheet").classList.add("hidden"); }
function voiceMain() { if (!VOICE) return; if (VOICE.failed) return listen(VOICE.about); VOICE.rec.stop(); }
function voiceToTyping() { const about = VOICE && VOICE.about; closeVoice(); openChat(about); $("chat-input").focus(); }
async function sendVoice({ text, about }) {
  closeVoice(); $("chat-drawer").classList.remove("hidden");
  if (!CHAT_READY) await setPersona(CHAT_PERSONA);
  if (about) { CHAT_ABOUT = about; CHAT_CONTEXT = { ...CHAT_CONTEXT, focus_id: about }; }
  sendChat(text);
}

// ===== Thanh trợ lý nổi =====
let AGENT_ON = false, DOCK_ORDER = null;
function drawDock() {
  const o = DOCK_ORDER && findOrder(DOCK_ORDER), dock = $("dock");
  $("dock-title").textContent = o ? (o.code ? `Hỏi đơn ${o.code}` : "Hỏi về đơn này") : "Trợ lý tìm đơn";
  $("dock-sub").textContent = o ? o.title : SpeechRec ? "Nói hoặc gõ để hỏi" : "Chọn tuổi, nơi muốn đi";
  if (!SpeechRec) $("dock-mic").innerHTML = `${AGENT_ICONS.find}<span>Tìm giúp</span>`;
  dock.classList.toggle("on-order", !!o);
  document.querySelectorAll("#orders-grid .order-card").forEach(c => c.classList.toggle("is-watched", !!o && Number(c.dataset.id) === o.id));
}
function setDockOrder(id) {
  if (id === DOCK_ORDER) return;
  DOCK_ORDER = id; drawDock();
  const d = $("dock"); d.classList.remove("changed"); void d.offsetWidth; d.classList.add("changed"); // mắt chớp, chữ đổi nhẹ
}
/** Đơn nằm ngang tầm mắt (khoảng 2/5 màn hình tính từ trên). Chưa lướt tới danh sách thì không có đơn nào. */
function orderInView() {
  const y = innerHeight * 0.4; let hit = null;
  for (const c of document.querySelectorAll("#orders-grid .order-card")) { const r = c.getBoundingClientRect(); if (!r.height || r.top > y) break; hit = r.bottom >= y - 24 ? Number(c.dataset.id) : null; }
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
  new MutationObserver(() => { seen = null; if (PHONE.matches) setDockOrder(orderInView()); else if (DOCK_ORDER && !document.querySelector(`#orders-grid [data-id="${DOCK_ORDER}"]`)) setDockOrder(null); }).observe($("orders-grid"), { childList: true });
  new MutationObserver(() => { if ($("view-orders").classList.contains("hidden")) setDockOrder(null); }).observe($("view-orders"), { attributes: true, attributeFilter: ["class"] });
  $("vs-wave").innerHTML = "<i></i>".repeat(31);
}

document.addEventListener("keydown", e => { if (e.key !== "Escape") return; const id = topOverlay(); if (id) OVERLAYS[id](); });
// ===== Cài app trên điện thoại =====
const showInstall = () => $("install-card").classList.toggle("hidden", !TWApp.phone() || TWApp.installed() || TWApp.done);
async function installApp() {
  const r = await TWApp.install(); if (r === "thoi") return;
  if (r === "xong") return showToast("Đang cài. Mở app từ màn hình điện thoại.");
  $("call-title").textContent = "Cài app trên điện thoại"; $("call-modal-body").innerHTML = r; openModal("call-modal");
}
TWApp.onChange(showInstall);
// Đang xem đơn, đang hỏi trợ lý hay đang lọc thì app không tự tải lại, chỉ hiện thanh mời cập nhật.
TWApp.busy = () => !!topOverlay() || CHAT_HISTORY.length > 0 || !$("btn-reset-filters").classList.contains("hidden");
TWApp.refresh = () => { if (NO_SERVER) return; const n = SHOWN; loadOrders(); SHOWN = n; };

setupPhone();
setupDock();
showInstall();
boot();
