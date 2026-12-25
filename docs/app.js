// =========================================================================
// TAIWANWORK PRO — FRONTEND APPLICATION (MODULE 1 + MODULE 4 AI CHATBOT)
// =========================================================================
const NTD_TO_VND = 800;
let REGIONS = {};
let INDUSTRIES = [];
let ALL_ORDERS_CACHE = [];
let SPOTLIGHT_ORDERS_CACHE = [];
let SPOTLIGHT_TAB = "all";
let OFFICERS_CACHE = [];
let CURRENT_USER = null;
let ZALO_SETUP = null;
let AUTH_TOKEN = localStorage.getItem("twpro_token") || "";
let CURRENCY_MODE = "ntd";
let CHAT_HISTORY = [];
let VOICE_RECOGNITION = null;
let IS_LISTENING = false;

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

// =========================================================================
// HELPERS & API CLIENT
// =========================================================================
let USE_STATIC_BACKEND = window.location.hostname.endsWith("github.io") || window.location.protocol === "file:";

async function api(url, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (AUTH_TOKEN) headers.Authorization = `Bearer ${AUTH_TOKEN}`;
  if (USE_STATIC_BACKEND && typeof window.TWPRO_STATIC_API === "function") {
    return window.TWPRO_STATIC_API(url, { ...options, headers });
  }
  try {
    const res = await fetch(url, { ...options, headers });
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("application/json") && typeof window.TWPRO_STATIC_API === "function") {
      USE_STATIC_BACKEND = true;
      return window.TWPRO_STATIC_API(url, { ...options, headers });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      if (data.code) err.code = data.code;
      if (data.zalo_setup) err.zalo_setup = data.zalo_setup;
      throw err;
    }
    return data;
  } catch (err) {
    if (!USE_STATIC_BACKEND && typeof window.TWPRO_STATIC_API === "function" && (err instanceof TypeError || String(err.message).includes("HTTP 404"))) {
      USE_STATIC_BACKEND = true;
      return window.TWPRO_STATIC_API(url, { ...options, headers });
    }
    throw err;
  }
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtNtd(v) { return Number(v || 0).toLocaleString("vi-VN") + " NT$"; }
function fmtVndTr(ntd) { return "~" + ((Number(ntd || 0) * NTD_TO_VND) / 1000000).toFixed(1).replace(".", ",") + " tr"; }
function moneyPrimary(ntd) { return CURRENCY_MODE === "ntd" ? fmtNtd(ntd) : fmtVndTr(ntd) + " VNĐ"; }
function moneySecondary(ntd) { return CURRENCY_MODE === "ntd" ? fmtVndTr(ntd) + " VNĐ" : fmtNtd(ntd); }
function rangePrimary(a, b) {
  if (CURRENCY_MODE === "ntd") return `${Number(a).toLocaleString("vi-VN")} – ${Number(b).toLocaleString("vi-VN")} NT$`;
  return `~${Math.round((a * NTD_TO_VND) / 1e6)} – ${Math.round((b * NTD_TO_VND) / 1e6)} tr VNĐ`;
}
function rangeSecondary(a, b) {
  if (CURRENCY_MODE === "ntd") return `~${Math.round((a * NTD_TO_VND) / 1e6)} – ${Math.round((b * NTD_TO_VND) / 1e6)} triệu VNĐ/tháng`;
  return `${Number(a).toLocaleString("vi-VN")} – ${Number(b).toLocaleString("vi-VN")} NT$/tháng`;
}

function heightText(o) {
  if (o.height_male && o.height_female) return `Nam ≥${o.height_male} • Nữ ≥${o.height_female}cm`;
  if (o.height_male) return `Nam ≥ ${o.height_male} cm`;
  if (o.height_female) return `Nữ ≥ ${o.height_female} cm`;
  return "Không yêu cầu";
}
function weightText(o) {
  if (o.weight_male && o.weight_female) return `Nam ≥${o.weight_male} • Nữ ≥${o.weight_female}kg`;
  if (o.weight_male) return `Nam ≥ ${o.weight_male} kg`;
  if (o.weight_female) return `Nữ ≥ ${o.weight_female} kg`;
  return o.weight_note ? esc(o.weight_note) : "Tương đối";
}

function statusBadge(st) {
  if (st === "urgent") return `<span class="badge b-urgent">⚡ Tuyển gấp</span>`;
  if (st === "pending") return `<span class="badge b-pending">⏳ Chờ duyệt</span>`;
  if (st === "closed") return `<span class="badge b-closed">Đã tuyển xong</span>`;
  return `<span class="badge b-open">● Đang tuyển</span>`;
}

function isMobileDevice() {
  const ua = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua) || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches && window.innerWidth <= 1024);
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

// =========================================================================
// PHONE PRIVACY (09xxxxxxxx) & ZALO / FACEBOOK CONSULTATION
// =========================================================================
function findOfficer(id) {
  return OFFICERS_CACHE.find(o => o.id === id) || OFFICERS_CACHE[0] || {
    id: "off-hung", name: "Cán bộ tư vấn", initials: "CB", phone_masked: "09xxxxxxxx", phone_raw: "0985412668",
    zalo_url: "https://zalo.me/0985412668", facebook_url: "", avatar_color: "#0c414d", title: "Cán bộ tuyển dụng"
  };
}

function handleCallOfficer(officerId) {
  const off = findOfficer(officerId);
  if (isMobileDevice() && off.phone_raw) {
    window.location.href = "tel:" + off.phone_raw;
    return;
  }
  document.getElementById("call-modal-body").innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;padding:12px;border-radius:12px;background:var(--surface-subtle);border:1px solid var(--border);">
      <div class="avatar" style="background:${esc(off.avatar_color)};width:44px;height:44px;">${off.avatar_url ? `<img src="${esc(off.avatar_url)}" alt="">` : esc(off.initials)}</div>
      <div>
        <div style="font-weight:700;">${esc(off.name)}</div>
        <div style="font-size:12px;color:var(--text-muted);">${esc(off.title)}</div>
        <div style="font-size:12.5px;font-weight:700;margin-top:2px;" class="tabular">Hotline bảo mật: ${esc(off.phone_masked)}</div>
      </div>
    </div>
    <p style="margin:0;font-size:13.5px;color:var(--text-muted);">
      Số điện thoại được che bảo mật dạng <strong>${esc(off.phone_masked)}</strong> và chỉ hiện số khi bạn bấm <strong>Gọi</strong> trên điện thoại. Trên máy tính, mời bạn kết nối <strong>Zalo</strong> hoặc <strong>Facebook</strong> để được tư vấn ngay!
    </p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-zalo" style="flex:1;" onclick="closeModal('call-modal'); openZalo('${esc(off.id)}')">Kết nối Zalo tư vấn</button>
      ${off.facebook_url ? `<a class="btn btn-fb" href="${esc(off.facebook_url)}" target="_blank" rel="noopener">Facebook</a>` : ""}
      <button class="btn btn-outline" onclick="closeModal('call-modal')">Đóng</button>
    </div>
  `;
  openModal("call-modal");
}

function openZalo(officerId) {
  const off = findOfficer(officerId);
  window.open(off.zalo_url, "_blank", "noopener,noreferrer");
  showToast(`Đang mở Zalo tư vấn trực tiếp với ${off.name}...`);
}

// =========================================================================
// INITIALIZATION & NAVIGATION
// =========================================================================
async function boot() {
  try {
    const health = await api("/api/health");
    REGIONS = health.regions || {};
    INDUSTRIES = health.industries || [];
  } catch (e) {
    showToast("Không kết nối được API server: " + e.message);
  }

  if (AUTH_TOKEN) {
    try {
      const me = await api("/api/auth/me");
      CURRENT_USER = me.user;
      ZALO_SETUP = me.zalo_setup || null;
    } catch {
      AUTH_TOKEN = "";
      ZALO_SETUP = null;
      localStorage.removeItem("twpro_token");
    }
  }

  syncAuthUI();
  await loadOfficers();
  renderRegionPills();
  renderIndustryPills();
  await loadOrders();
  if (CURRENT_USER) {
    await refreshPendingBadge();
    await loadWatchSources();
    await loadZaloConnection();
    enforceOfficerZaloSetup(false);
  }
}

function syncAuthUI() {
  const loggedIn = Boolean(CURRENT_USER);
  document.getElementById("btn-login-open").classList.toggle("hidden", loggedIn);
  document.getElementById("user-pill").classList.toggle("hidden", !loggedIn);
  document.getElementById("btn-agent-paste").classList.toggle("hidden", !loggedIn);
  document.getElementById("nav-admin").classList.toggle("hidden", !loggedIn);
  const mAdmin = document.getElementById("mnav-admin");
  if (mAdmin) mAdmin.classList.toggle("hidden", !loggedIn);
  const mPost = document.getElementById("mnav-post");
  if (mPost) mPost.classList.toggle("hidden", !loggedIn);
  const staffBar = document.getElementById("staff-quick-bar");
  if (staffBar) staffBar.classList.toggle("hidden", !loggedIn);
  if (loggedIn) {
    const isAdmin = CURRENT_USER.role === "admin";
    document.getElementById("user-pill-name").textContent = `${isAdmin ? "Admin" : "Cán bộ"}: ${CURRENT_USER.name}`;
    document.getElementById("btn-add-officer").classList.toggle("hidden", !isAdmin);
    const appsCard = document.getElementById("admin-applications-card");
    if (appsCard) appsCard.classList.toggle("hidden", !isAdmin);
    document.getElementById("admin-role-desc").textContent = isAdmin
      ? "Bạn đang đăng nhập quyền Quản trị viên (Admin): duyệt yêu cầu đăng ký Cán bộ tuyển dụng, kết nối nhóm Zalo, duyệt đơn từ Agent và tra cứu toàn bộ lịch sử nguồn đơn."
      : `Bạn đang đăng nhập quyền Cán bộ tuyển dụng (${CURRENT_USER.name}): kết nối nick Zalo, chọn nhóm theo dõi (tự quét đơn 3 ngày gần nhất), đăng đơn và tra nhanh lịch sử nguồn đơn.`;
  } else {
    const appsCard = document.getElementById("admin-applications-card");
    if (appsCard) appsCard.classList.add("hidden");
  }
  syncZaloStatusUI();
}

function switchView(view) {
  if (view === "admin" && enforceOfficerZaloSetup(true)) return;
  ["orders", "officers", "admin"].forEach(v => {
    document.getElementById(`view-${v}`).classList.toggle("hidden", v !== view);
    const nav = document.getElementById(`nav-${v}`);
    if (nav) nav.classList.toggle("active", v === view);
    const mnav = document.getElementById(`mnav-${v}`);
    if (mnav) mnav.classList.toggle("active", v === view);
  });
  const mFilter = document.getElementById("mnav-filter");
  if (mFilter) mFilter.classList.remove("active");
  const spotBand = document.getElementById("top-spotlight-band");
  if (spotBand) spotBand.classList.toggle("hidden", view !== "orders");
  if (view === "officers") renderOfficersDirectory();
  if (view === "admin") loadAdminData();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function scrollToFilterBox() {
  const ordersView = document.getElementById("view-orders");
  if (ordersView && ordersView.classList.contains("hidden")) {
    switchView("orders");
  }
  const panel = document.getElementById("filter-panel");
  if (panel) {
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  document.querySelectorAll(".mnav-btn").forEach(b => b.classList.remove("active"));
  const mFilter = document.getElementById("mnav-filter");
  if (mFilter) mFilter.classList.add("active");
}

function openVoiceFinder() {
  const drawer = document.getElementById("chat-drawer");
  if (drawer && drawer.classList.contains("hidden")) {
    drawer.classList.remove("hidden");
  }
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRec && !IS_LISTENING) {
    toggleVoiceInput();
  } else {
    const inp = document.getElementById("chat-input");
    if (inp) inp.focus();
  }
}

function toggleCurrency() {
  CURRENCY_MODE = CURRENCY_MODE === "ntd" ? "vnd" : "ntd";
  document.getElementById("btn-currency").textContent = CURRENCY_MODE === "ntd" ? "Đổi tiền: NT$" : "Đổi tiền: VNĐ";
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

function fmtCompactIncome(minNtd, maxNtd) {
  if (CURRENCY_MODE === "vnd") {
    const a = ((Number(minNtd) * 800) / 1e6).toFixed(0);
    const b = ((Number(maxNtd) * 800) / 1e6).toFixed(0);
    return `${a}–${b} tr`;
  }
  const a = (Number(minNtd) / 1000).toFixed(Number(minNtd) % 1000 === 0 ? 0 : 1);
  const b = (Number(maxNtd) / 1000).toFixed(Number(maxNtd) % 1000 === 0 ? 0 : 1);
  return `${a}–${b}k NT$`;
}

function fmtCompactBase(ntd) {
  if (CURRENCY_MODE === "vnd") return `CB ${((Number(ntd) * 800) / 1e6).toFixed(1)} tr`;
  const k = (Number(ntd) / 1000).toFixed(1).replace(/\.0$/, "");
  return `CB ${k}k`;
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

  document.getElementById("spot-cnt-all").textContent = allTop.length;
  document.getElementById("spot-cnt-urgent").textContent = urgentList.length;
  document.getElementById("spot-cnt-low_fee").textContent = lowFeeList.length;
  document.getElementById("spot-cnt-fast_flight").textContent = fastList.length;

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
    const off = o.officer || findOfficer(o.officer_id);
    const isTop3 = idx < 3;
    const flags = [];
    if (o.status === "urgent") flags.push("⚡ Gấp");
    if (o.is_low_fee) flags.push("💰 Phí thấp");
    if (o.is_fast_flight) flags.push(`✈️ ${o.fast_visa_tag ? (o.fast_visa_tag.length > 18 ? "Bay nhanh" : o.fast_visa_tag) : "Bay nhanh"}`);
    return `
      <div class="spot-row${isTop3 ? " spot-row-top3" : ""}" onclick="openDetail('${esc(o.id)}')" role="button" tabindex="0" onkeydown="if(event.key==='Enter')openDetail('${esc(o.id)}')">
        <span class="rank-num${isTop3 ? "" : " rank-num-std"}">${idx + 1}</span>
        <div class="spot-info">
          <div class="spot-line1">
            <span class="spot-code">${esc(o.id)}</span>
            <span class="spot-name">${esc(o.title)}</span>
          </div>
          <div class="spot-line2">
            <span>📍 ${esc(o.county)}</span>
            <span>• ${esc(o.gender)} (${o.total_slots})</span>
            ${flags.length ? `<span class="spot-flags">• ${esc(flags.join(" · "))}</span>` : ""}
          </div>
        </div>
        <div class="spot-right">
          <div class="spot-sal">
            <div class="spot-sal-main tabular">${fmtCompactIncome(o.total_income_min_ntd, o.total_income_max_ntd)}</div>
            <div class="spot-sal-sub tabular">${fmtCompactBase(o.base_salary_ntd)}</div>
          </div>
          <button type="button" class="btn btn-zalo spot-zalo-btn" onclick="event.stopPropagation();openZalo('${esc(off.id)}')" title="Nhắn Zalo ${esc(off.name)} (${esc(off.phone_masked)})">Zalo</button>
        </div>
      </div>
    `;
  }).join("");
}

// =========================================================================
// ORDERS & FILTERS (SIÊU DỄ DÙNG CHO NGƯỜI LAO ĐỘNG)
// =========================================================================
const INDUSTRY_ICONS = {
  "Công xưởng": "🏭",
  "Điện tử": "💻",
  "CNC": "⚙️",
  "Xây dựng": "🏗️",
  "Dệt may": "🧵",
  "Nông nghiệp": "🌾",
  "Chăn nuôi": "🐄",
  "Nấu ăn": "🍳",
  "Hộ lý": "🩺",
  "Giúp việc gia đình": "🏠"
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

  try {
    const data = await api(`/api/orders?${params.toString()}`);
    ALL_ORDERS_CACHE = data.orders || [];
    renderOrders(ALL_ORDERS_CACHE);

    if (!hasFilter) {
      SPOTLIGHT_ORDERS_CACHE = ALL_ORDERS_CACHE.slice();
      renderSpotlight();
      const open = ALL_ORDERS_CACHE.filter(o => o.status === "open" || o.status === "urgent");
      document.getElementById("stat-open").textContent = open.length;
      document.getElementById("stat-tattoo").textContent = open.filter(o => o.accepts_tattoo).length;
      document.getElementById("stat-short").textContent = open.filter(o => o.accepts_short).length;
    }
  } catch (err) {
    showToast("Lỗi tải đơn hàng: " + err.message);
  }
}

function renderOrders(list) {
  document.getElementById("orders-count-label").textContent = `Tìm thấy ${list.length} đơn hàng Đài Loan`;
  const grid = document.getElementById("orders-grid");
  const empty = document.getElementById("orders-empty");

  if (list.length === 0) {
    grid.innerHTML = "";
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  grid.innerHTML = list.map(o => {
    const off = o.officer || findOfficer(o.officer_id);
    return `
      <article class="card order-card">
        <div>
          <div class="order-head">
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:7px;">
              <span class="order-loc">📍 ${esc(o.region)} • ${esc(o.county)}</span>
              <span class="order-code">${esc(o.id)}</span>
            </div>
            ${statusBadge(o.status)}
          </div>

          <h3 class="order-title" onclick="openDetail('${esc(o.id)}')">${esc(o.title)}</h3>
          ${o.company_name ? `<div style="font-size:12px;color:var(--text-muted);margin-top:3px;">Nhà máy: <strong>${esc(o.company_name)}</strong></div>` : ""}

          <div class="tag-row">
            <span class="badge b-neutral">${esc(o.industry)}</span>
            ${o.fast_visa_tag ? `<span class="badge b-urgent">${esc(o.fast_visa_tag)}</span>` : ""}
            ${o.is_low_fee ? `<span class="badge b-open">💰 Phí thấp</span>` : ""}
            ${o.accepts_tattoo ? `<span class="badge b-tattoo">Lấy hình xăm</span>` : ""}
            ${o.accepts_short ? `<span class="badge b-short">Nhận thấp bé</span>` : ""}
            ${o.couple_friendly ? `<span class="badge b-couple">Cặp vợ chồng</span>` : ""}
            ${!o.experience_required ? `<span class="badge b-open">Không cần KN</span>` : ""}
          </div>

          <div class="salary-strip" style="margin-top:12px;">
            <div class="salary-col">
              <div class="salary-k">Lương cơ bản</div>
              <div class="salary-v tabular">${moneyPrimary(o.base_salary_ntd)}</div>
              <div class="salary-sub tabular">${moneySecondary(o.base_salary_ntd)}/tháng</div>
            </div>
            <div class="salary-col">
              <div class="salary-k">Tổng thu nhập dự kiến</div>
              <div class="salary-v tabular" style="color:var(--emerald);">${rangePrimary(o.total_income_min_ntd, o.total_income_max_ntd)}</div>
              <div class="salary-sub tabular">${rangeSecondary(o.total_income_min_ntd, o.total_income_max_ntd)}</div>
            </div>
          </div>

          <div class="specs-grid" style="margin-top:10px;">
            <div class="spec-box"><div class="spec-k">Giới tính</div><div class="spec-v">${esc(o.gender)} (${o.total_slots})</div></div>
            <div class="spec-box"><div class="spec-k">Độ tuổi</div><div class="spec-v tabular">${o.age_min}–${o.age_max} tuổi</div></div>
            <div class="spec-box"><div class="spec-k">Chiều cao</div><div class="spec-v tabular">${heightText(o)}</div></div>
            <div class="spec-box"><div class="spec-k">Cân nặng</div><div class="spec-v tabular">${weightText(o)}</div></div>
          </div>

          <div class="meta-lines" style="margin-top:10px;">
            <div>⏱ <strong>Tăng ca:</strong> ${esc(o.overtime_text)}</div>
            <div>🏠 <strong>Ăn ở:</strong> ${esc(o.housing_benefit)}</div>
            <div>💼 <strong>Phí xuất cảnh:</strong> ${esc(o.exit_fee_text)}</div>
          </div>
          ${CURRENT_USER && (o.source_group_name || o.source_sender_name) ? `
            <div class="internal-prov-strip">
              <span>🔒 <strong>Nguồn:</strong> ${esc(o.source_group_name || o.source_ref || "Nội bộ")}${o.source_sender_name ? ` • 👤 <strong>${esc(o.source_sender_name)}</strong>` : ""}</span>
              <button type="button" class="btn btn-outline btn-sm" style="padding:3px 8px;font-size:11px;" onclick="openHistoryForOrder('${esc(o.id)}')">📜 Tra lịch sử</button>
            </div>
          ` : ""}
        </div>

        <div class="officer-strip">
          <div class="officer-row">
            <div style="display:flex;align-items:center;gap:9px;min-width:0;">
              <div class="avatar" style="background:${esc(off.avatar_color)};">${off.avatar_url ? `<img src="${esc(off.avatar_url)}" alt="">` : esc(off.initials)}</div>
              <div style="min-width:0;">
                <div style="font-size:12.5px;font-weight:700;">${esc(off.name)}</div>
                <div style="font-size:12px;color:var(--text-muted);" class="tabular">Phụ trách • ${esc(off.phone_masked)}</div>
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-call btn-sm" onclick="handleCallOfficer('${esc(off.id)}')">📞 Gọi ngay</button>
              <button class="btn btn-zalo btn-sm" onclick="openZalo('${esc(off.id)}')">💬 Nhắn Zalo</button>
              ${off.facebook_url ? `<a class="btn btn-fb btn-sm" href="${esc(off.facebook_url)}" target="_blank" rel="noopener">FB</a>` : ""}
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <span style="font-size:11.5px;color:var(--text-muted);">Tuyển: ${esc(o.interview_type)}</span>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-outline btn-sm" onclick="copyCTV('${esc(o.id)}')">Copy tin CTV</button>
              <button class="btn btn-brand btn-sm" onclick="openDetail('${esc(o.id)}')">Chi tiết →</button>
            </div>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function openDetail(orderId) {
  const o = ALL_ORDERS_CACHE.find(x => x.id === orderId) || SPOTLIGHT_ORDERS_CACHE.find(x => x.id === orderId);
  if (!o) return;
  const off = o.officer || findOfficer(o.officer_id);

  document.getElementById("detail-head").innerHTML = `
    <div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px;">
        <span class="order-loc">📍 ${esc(o.location_detail || `${o.county}, ${o.region}`)}</span>
        <span class="order-code">${esc(o.id)}</span>
        ${statusBadge(o.status)}
      </div>
      <h3 style="margin:0;font-size:18px;line-height:1.35;">${esc(o.title)}</h3>
    </div>
    <button class="close-x" onclick="closeModal('detail-modal')">×</button>
  `;

  document.getElementById("detail-body").innerHTML = `
    ${CURRENT_USER && (o.source_group_name || o.source_sender_name) ? `
      <div class="history-prov-box" style="margin-bottom:2px;">
        <div style="width:100%;font-size:11.5px;font-weight:800;color:#4c1d95;">🔒 THÔNG TIN NGUỒN ĐƠN NỘI BỘ (CHỈ CÁN BỘ / ADMIN THẤY)</div>
        <div>💬 <strong>Nhóm Zalo / Nguồn:</strong> ${esc(o.source_group_name || o.source_ref || "Nội bộ")}</div>
        <div>👤 <strong>Người đăng trong nhóm:</strong> ${esc(o.source_sender_name || off.name)}${o.source_sender_zalo ? ` (${esc(o.source_sender_zalo)})` : ""}</div>
      </div>
    ` : ""}

    <div class="salary-strip">
      <div class="salary-col">
        <div class="salary-k">Lương cơ bản</div>
        <div class="salary-v tabular">${fmtNtd(o.base_salary_ntd)}</div>
        <div class="salary-sub tabular">${fmtVndTr(o.base_salary_ntd)} VNĐ/tháng</div>
      </div>
      <div class="salary-col">
        <div class="salary-k">Tổng thu nhập dự kiến</div>
        <div class="salary-v tabular" style="color:var(--emerald);">${Number(o.total_income_min_ntd).toLocaleString("vi-VN")} – ${Number(o.total_income_max_ntd).toLocaleString("vi-VN")} NT$</div>
        <div class="salary-sub tabular">${fmtVndTr(o.total_income_min_ntd)} – ${fmtVndTr(o.total_income_max_ntd)} VNĐ/tháng</div>
      </div>
    </div>

    <div class="specs-grid">
      <div class="spec-box"><div class="spec-k">Giới tính / SL</div><div class="spec-v">${esc(o.gender)} (${o.total_slots})</div></div>
      <div class="spec-box"><div class="spec-k">Độ tuổi</div><div class="spec-v tabular">${o.age_min}–${o.age_max} tuổi</div></div>
      <div class="spec-box"><div class="spec-k">Chiều cao</div><div class="spec-v tabular">${heightText(o)}</div></div>
      <div class="spec-box"><div class="spec-k">Cân nặng</div><div class="spec-v tabular">${weightText(o)}</div></div>
    </div>

    <div class="meta-lines">
      <div><strong>Nhà máy:</strong> ${esc(o.company_name || o.title)}</div>
      <div><strong>Địa điểm:</strong> ${esc(o.location_detail || `${o.county}, ${o.region}`)}</div>
      <div><strong>Tăng ca:</strong> ${esc(o.overtime_text)}</div>
      <div><strong>Chế độ ăn ở:</strong> ${esc(o.housing_benefit)}</div>
      <div><strong>Kinh nghiệm:</strong> ${esc(o.experience_note)}</div>
      <div><strong>Phí xuất cảnh:</strong> ${esc(o.exit_fee_text)}</div>
      <div><strong>Hình thức tuyển:</strong> ${esc(o.interview_type)}</div>
      <div><strong>Nội dung công việc:</strong> ${esc(o.summary)}</div>
    </div>

    ${o.requirements && o.requirements.length ? `
      <div>
        <div class="filter-label">Yêu cầu tuyển chọn</div>
        <ul style="margin:4px 0 0;padding-left:18px;font-size:13.5px;">
          ${o.requirements.map(r => `<li style="margin-bottom:4px;">${esc(r)}</li>`).join("")}
        </ul>
      </div>
    ` : ""}

    <div style="padding:14px;border-radius:12px;background:var(--surface-subtle);border:1px solid var(--border);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
      <div style="display:flex;align-items:center;gap:10px;">
        <div class="avatar" style="background:${esc(off.avatar_color)};width:44px;height:44px;">${off.avatar_url ? `<img src="${esc(off.avatar_url)}" alt="">` : esc(off.initials)}</div>
        <div>
          <div style="font-size:11.5px;color:var(--text-muted);">Người phụ trách đơn hàng này</div>
          <div style="font-weight:700;font-size:14.5px;">${esc(off.name)}</div>
          <div style="font-size:12px;color:var(--text-muted);" class="tabular">Hotline bảo mật: <strong>${esc(off.phone_masked)}</strong> • ${esc(off.working_hours)}</div>
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn btn-call btn-sm" onclick="handleCallOfficer('${esc(off.id)}')">Gọi ngay</button>
        <button class="btn btn-zalo btn-sm" onclick="openZalo('${esc(off.id)}')">Chat Zalo</button>
        ${off.facebook_url ? `<a class="btn btn-fb btn-sm" href="${esc(off.facebook_url)}" target="_blank" rel="noopener">Facebook</a>` : ""}
      </div>
    </div>
  `;

  document.getElementById("detail-foot").innerHTML = `
    <button class="btn btn-outline btn-sm" onclick="copyCTV('${esc(o.id)}')">Sao chép tin chuẩn CTV</button>
    <button class="btn btn-brand btn-sm" onclick="closeModal('detail-modal')">Đóng</button>
  `;
  openModal("detail-modal");
}

function copyCTV(orderId) {
  const o = ALL_ORDERS_CACHE.find(x => x.id === orderId);
  if (!o) return;
  const off = o.officer || findOfficer(o.officer_id);
  const txt = [
    `🇹🇼 ${o.id} — ${o.fast_visa_tag || (o.status === "urgent" ? "TUYỂN GẤP" : "ĐANG TUYỂN")}`,
    `CÔNG TY: ${o.company_name || o.title}`,
    `Địa điểm: ${o.location_detail || `${o.county}, ${o.region}`}`,
    `Số lượng: ${o.total_slots} ${o.gender} (${o.industry})`,
    `Tuổi: ${o.age_min}–${o.age_max} | Cao: ${heightText(o)} | Nặng: ${weightText(o)}`,
    `Nội dung công việc: ${o.summary}`,
    `Lương cơ bản: ${fmtNtd(o.base_salary_ntd)} | Tổng TN: ${Number(o.total_income_min_ntd).toLocaleString("vi-VN")}–${Number(o.total_income_max_ntd).toLocaleString("vi-VN")} NT$`,
    `Tăng ca: ${o.overtime_text}`,
    `Phí ăn ở: ${o.housing_benefit}`,
    `Hình thức tuyển: ${o.interview_type}`,
    `📞 Phụ trách: ${off.name} (${off.phone_masked}) — Nhắn Zalo tư vấn trực tiếp`
  ].join("\n");
  navigator.clipboard?.writeText(txt).then(() => showToast(`Đã sao chép tin chuẩn đơn ${o.id}!`)).catch(() => showToast("Không thể sao chép tự động"));
}

// =========================================================================
// OFFICERS DIRECTORY
// =========================================================================
async function loadOfficers() {
  const data = await api("/api/officers");
  OFFICERS_CACHE = data.officers || [];
  document.getElementById("stat-officers").textContent = OFFICERS_CACHE.filter(o => o.role === "officer").length || OFFICERS_CACHE.length;
}

function renderOfficersDirectory() {
  const grid = document.getElementById("officers-grid");
  grid.innerHTML = OFFICERS_CACHE.map(off => `
    <div class="card" style="padding:18px;display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
      <div>
        <div style="display:flex;gap:12px;align-items:flex-start;">
          <div class="avatar" style="background:${esc(off.avatar_color)};width:50px;height:50px;font-size:15px;">${off.avatar_url ? `<img src="${esc(off.avatar_url)}" alt="">` : esc(off.initials)}</div>
          <div style="flex:1;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <h3 style="margin:0;font-size:16px;">${esc(off.name)}</h3>
              <span class="badge b-open tabular">${off.open_orders || 0} đơn đang tuyển</span>
            </div>
            <div style="font-size:12.5px;color:var(--text-muted);margin-top:2px;">${esc(off.title)}</div>
            <div class="tag-row">
              ${(off.regions || []).map(r => `<span class="badge b-neutral">${esc(r)}</span>`).join("")}
            </div>
          </div>
        </div>
        <div style="margin-top:12px;padding:10px 12px;border-radius:10px;background:var(--surface-subtle);border:1px solid var(--border);font-size:12.5px;">
          <div style="display:flex;justify-content:space-between;"><span>Hotline bảo mật:</span><strong class="tabular">${esc(off.phone_masked)}</strong></div>
          <div style="display:flex;justify-content:space-between;margin-top:4px;"><span>Giờ hỗ trợ:</span><span>${esc(off.working_hours)}</span></div>
        </div>
        <p style="margin:10px 0 0;font-size:13px;color:var(--text-muted);">${esc(off.bio)}</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border);">
        <button class="btn btn-call btn-sm" style="flex:1;" onclick="handleCallOfficer('${esc(off.id)}')">Gọi ${esc(off.phone_masked)}</button>
        <button class="btn btn-zalo btn-sm" style="flex:1;" onclick="openZalo('${esc(off.id)}')">Zalo tư vấn</button>
        ${off.facebook_url ? `<a class="btn btn-fb btn-sm" href="${esc(off.facebook_url)}" target="_blank" rel="noopener">Facebook</a>` : ""}
      </div>
    </div>
  `).join("");
}

// =========================================================================
// AUTH (SĐT ZALO + OTP), OFFICER REGISTRATION REQUESTS & ADMIN APPROVAL
// =========================================================================
function openLoginModal(initialTab = "login") {
  switchAuthTab(initialTab);
  switchLoginSubMode("pass");
  document.getElementById("login-err")?.classList.add("hidden");
  document.getElementById("login-otp-err")?.classList.add("hidden");
  document.getElementById("reg-msg")?.classList.add("hidden");
  openModal("login-modal");
}

function switchAuthTab(tab) {
  document.querySelectorAll(".auth-tab").forEach(b => b.classList.toggle("active", b.dataset.authtab === tab));
  document.getElementById("auth-pane-login")?.classList.toggle("hidden", tab !== "login");
  document.getElementById("auth-pane-register")?.classList.toggle("hidden", tab !== "register");
}

function switchLoginSubMode(mode) {
  document.querySelectorAll(".auth-subtab").forEach(b => b.classList.toggle("active", b.dataset.lmode === mode));
  document.getElementById("login-mode-pass")?.classList.toggle("hidden", mode !== "pass");
  document.getElementById("login-mode-otp")?.classList.toggle("hidden", mode !== "otp");
  document.getElementById("login-err")?.classList.add("hidden");
  document.getElementById("login-otp-err")?.classList.add("hidden");
}

function fillDemo(phone, pass) {
  switchAuthTab("login");
  switchLoginSubMode("pass");
  const phoneEl = document.getElementById("login-phone");
  const passEl = document.getElementById("login-pass");
  if (phoneEl) phoneEl.value = phone;
  if (passEl) passEl.value = pass;
}

async function completeLoginSession(res) {
  AUTH_TOKEN = res.token;
  CURRENT_USER = res.user;
  ZALO_SETUP = res.zalo_setup || null;
  localStorage.setItem("twpro_token", AUTH_TOKEN);
  closeModal("login-modal");
  syncAuthUI();
  await loadOfficers();
  await loadOrders();
  await refreshPendingBadge();
  await loadWatchSources();
  await loadZaloConnection();
  if (enforceOfficerZaloSetup(false)) {
    showToast(`Chào mừng ${CURRENT_USER.name}! Vui lòng đăng nhập nick Zalo và chọn nhóm theo dõi.`);
  } else {
    showToast(`Chào mừng ${CURRENT_USER.name}!`);
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const errEl = document.getElementById("login-err");
  errEl.classList.add("hidden");
  const phone = (document.getElementById("login-phone")?.value || "").trim();
  const password = document.getElementById("login-pass")?.value || "";
  try {
    const res = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone, password })
    });
    await completeLoginSession(res);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
}

async function requestPhoneZaloLoginOtp() {
  const errEl = document.getElementById("login-otp-err");
  const verifyBox = document.getElementById("login-otp-verify-box");
  const hintEl = document.getElementById("login-otp-hint");
  errEl.classList.add("hidden");
  const phone = (document.getElementById("login-otp-phone")?.value || "").trim();
  if (!phone) {
    errEl.textContent = "Vui lòng nhập số điện thoại có đăng ký Zalo.";
    errEl.classList.remove("hidden");
    return;
  }
  try {
    const res = await api("/api/auth/phone-zalo/request-otp", {
      method: "POST",
      body: JSON.stringify({ phone })
    });
    if (verifyBox) verifyBox.classList.remove("hidden");
    const accName = res.account_name || res.user_name || "Cán bộ";
    if (hintEl) {
      hintEl.innerHTML = res.demo_otp
        ? `📩 Đã gửi mã OTP Zalo tới <strong>${esc(res.phone_masked)}</strong> (${esc(accName)}).<br>Mã OTP kiểm thử: <strong class="tabular" style="font-size:15px;letter-spacing:2px;color:#0052cc;">${esc(res.demo_otp)}</strong> (hiệu lực 3 phút)`
        : `📩 Đã gửi mã OTP 6 số qua Zalo tới <strong>${esc(res.phone_masked)}</strong> (${esc(accName)}).`;
    }
    const codeInp = document.getElementById("login-otp-code");
    if (codeInp) {
      if (res.demo_otp) codeInp.value = res.demo_otp;
      codeInp.focus();
    }
    showToast("Đã gửi mã OTP xác thực qua Zalo!");
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
}

async function verifyPhoneZaloLoginOtp() {
  const errEl = document.getElementById("login-otp-err");
  errEl.classList.add("hidden");
  const phone = (document.getElementById("login-otp-phone")?.value || "").trim();
  const otp = (document.getElementById("login-otp-code")?.value || "").trim();
  if (!otp) {
    errEl.textContent = "Vui lòng nhập mã OTP 6 chữ số.";
    errEl.classList.remove("hidden");
    return;
  }
  try {
    const res = await api("/api/auth/phone-zalo/verify-otp", {
      method: "POST",
      body: JSON.stringify({ phone, otp })
    });
    await completeLoginSession(res);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
}

async function handleOfficerRegisterSubmit(e) {
  e.preventDefault();
  const msgEl = document.getElementById("reg-msg");
  const btn = document.getElementById("btn-reg-submit");
  msgEl.classList.add("hidden");
  const regions = Array.from(document.querySelectorAll(".reg-region-cb:checked")).map(cb => cb.value);
  const payload = {
    name: document.getElementById("reg-name")?.value.trim() || "",
    phone: document.getElementById("reg-phone")?.value.trim() || "",
    zalo_name: document.getElementById("reg-zalo-name")?.value.trim() || "",
    password: document.getElementById("reg-pass")?.value || "",
    title: document.getElementById("reg-title")?.value.trim() || "",
    facebook_url: document.getElementById("reg-fb")?.value.trim() || "",
    regions: regions.length ? regions : ["Đài Bắc"],
    bio: document.getElementById("reg-bio")?.value.trim() || ""
  };
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Đang gửi yêu cầu..."; }
  try {
    const res = await api("/api/officer-applications", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    msgEl.style.background = "#ecfdf5";
    msgEl.style.border = "1px solid #a7f3d0";
    msgEl.style.color = "#065f46";
    msgEl.innerHTML = `✅ ${esc(res.message || "Đã gửi yêu cầu đăng ký làm Cán bộ tuyển dụng!")}<br>SĐT Zalo đăng ký: <strong class="tabular">${esc(payload.phone)}</strong> • Trạng thái: <strong>Chờ Admin duyệt</strong>.`;
    msgEl.classList.remove("hidden");
    const checkInp = document.getElementById("check-app-phone");
    if (checkInp) checkInp.value = payload.phone;
    e.target.reset();
    showToast("✅ Đã gửi yêu cầu đăng ký Cán bộ! Vui lòng chờ Admin duyệt.");
  } catch (err) {
    msgEl.style.background = "#fef2f2";
    msgEl.style.border = "1px solid #fecaca";
    msgEl.style.color = "#b91c1c";
    msgEl.textContent = err.message;
    msgEl.classList.remove("hidden");
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "📨 Gửi yêu cầu đăng ký Cán bộ (Chờ Admin duyệt)"; }
  }
}

async function checkOfficerApplicationStatus() {
  const phone = (document.getElementById("check-app-phone")?.value || "").trim();
  const resEl = document.getElementById("check-app-result");
  if (!resEl) return;
  if (!phone) {
    resEl.style.background = "#fef2f2";
    resEl.style.color = "#b91c1c";
    resEl.textContent = "Vui lòng nhập số điện thoại cần tra cứu.";
    resEl.classList.remove("hidden");
    return;
  }
  try {
    const res = await api(`/api/officer-applications/check?phone=${encodeURIComponent(phone)}`);
    if (res.status === "active" || res.status === "approved") {
      resEl.style.background = "#ecfdf5";
      resEl.style.color = "#065f46";
      resEl.innerHTML = `✅ <strong>${esc(res.name || phone)}</strong>: ${esc(res.message)}`;
    } else if (res.status === "pending") {
      resEl.style.background = "#fffbeb";
      resEl.style.color = "#92400e";
      resEl.innerHTML = `⏳ <strong>${esc(res.name || phone)}</strong>: ${esc(res.message)}`;
    } else if (res.status === "rejected") {
      resEl.style.background = "#fef2f2";
      resEl.style.color = "#b91c1c";
      resEl.innerHTML = `✕ <strong>${esc(res.name || phone)}</strong>: ${esc(res.message)}`;
    } else {
      resEl.style.background = "#f1f5f9";
      resEl.style.color = "#334155";
      resEl.textContent = res.message || "Chưa có hồ sơ nào cho số điện thoại này.";
    }
    resEl.classList.remove("hidden");
  } catch (err) {
    resEl.style.background = "#fef2f2";
    resEl.style.color = "#b91c1c";
    resEl.textContent = err.message;
    resEl.classList.remove("hidden");
  }
}

function logout() {
  stopZaloQrCountdown();
  AUTH_TOKEN = "";
  CURRENT_USER = null;
  ZALO_SETUP = null;
  localStorage.removeItem("twpro_token");
  closeModal("zalo-onboarding-modal");
  closeModal("agent-modal");
  syncAuthUI();
  switchView("orders");
  loadOrders();
  showToast("Đã đăng xuất");
}

async function refreshPendingBadge() {
  if (!CURRENT_USER) return;
  try {
    const ordersRes = await api("/api/orders?includePending=true&status=pending");
    let totalPending = Number(ordersRes.count || 0);
    if (CURRENT_USER.role === "admin") {
      try {
        const appsRes = await api("/api/officer-applications?status=pending");
        const appsPending = Number(appsRes.pending_count || appsRes.count || 0);
        totalPending += appsPending;
        const appBadge = document.getElementById("admin-apps-pending-badge");
        if (appBadge) appBadge.textContent = `${appsPending} chờ duyệt`;
      } catch {}
    }
    document.getElementById("pending-badge").textContent = totalPending;
  } catch {}
}

let WATCH_SOURCES_CACHE = [];
let NEXT_SCAN_AT = Date.now() + 30 * 60 * 1000;
let SCAN_TICKER_ID = null;
const BROWSER_DIR_HANDLES = new Map();
let PENDING_UPLOAD_FILES = [];
let HIST_DEBOUNCE = null;

// 2-step Zalo Onboarding State
let ZONB_STEP = 1;
let ZONB_METHOD = "qr";
let ZONB_QR_SESSION_ID = "";
let ZONB_QR_EXPIRES_AT = 0;
let ZONB_QR_TIMER_ID = null;
let ZONB_GROUPS = [];

function formatCountdown(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function startClientAutoScanTicker() {
  if (SCAN_TICKER_ID) return;
  SCAN_TICKER_ID = setInterval(() => {
    const remain = NEXT_SCAN_AT - Date.now();
    const txt = formatCountdown(remain);
    const el = document.getElementById("autoscan-countdown");
    if (el) el.textContent = `Quét tự động sau: ${txt}`;
    const sp = document.getElementById("staff-autoscan-pill");
    if (sp) sp.textContent = `🤖 Quét 30p: ${txt}`;
    if (remain <= 0) {
      NEXT_SCAN_AT = Date.now() + 30 * 60 * 1000;
      if (CURRENT_USER && !isOfficerZaloBlocked()) {
        triggerAutoScanNow(null, true);
      }
    }
  }, 1000);
}

function isOfficerZaloBlocked() {
  return Boolean(CURRENT_USER && CURRENT_USER.role === "officer" && (!ZALO_SETUP || !ZALO_SETUP.ready));
}

function enforceOfficerZaloSetup(showNotice = true) {
  if (!isOfficerZaloBlocked()) return false;
  const targetStep = ZALO_SETUP?.connected ? 2 : 1;
  openZaloOnboardingModal(targetStep);
  if (showNotice) {
    showToast(ZALO_SETUP?.connected
      ? "⚠️ Cán bộ tuyển dụng bắt buộc chọn ít nhất 1 nhóm Zalo trước khi tiếp tục!"
      : "⚠️ Cán bộ tuyển dụng bắt buộc đăng nhập nick Zalo và chọn nhóm trước khi tiếp tục!");
  }
  return true;
}

function zaloMethodLabel(m) {
  if (m === "qr") return "Quét mã QR Zalo";
  if (m === "otp") return "SĐT & OTP Zalo";
  if (m === "cookie") return "Cookie Zalo Web (ZCA)";
  return "Zalo Web";
}

function syncZaloStatusUI() {
  const pill = document.getElementById("staff-zalo-status-pill");
  const alertBox = document.getElementById("staff-zalo-alert");
  const alertText = document.getElementById("staff-zalo-alert-text");
  const badge = document.getElementById("zalo-conn-badge");
  const detail = document.getElementById("zalo-conn-detail");
  const openBtn = document.getElementById("btn-zalo-open-wizard");
  const logoutBtn = document.getElementById("btn-zalo-logout-tab");

  if (!CURRENT_USER) {
    if (alertBox) alertBox.classList.add("hidden");
    return;
  }

  const s = ZALO_SETUP || { connected: false, selected_count: 0, ready: false };
  const connected = Boolean(s.connected);
  const count = Number(s.selected_count) || 0;
  const ready = Boolean(s.ready);
  const nickLabel = s.zalo_name || CURRENT_USER.name || "Zalo";

  if (pill) {
    if (ready) {
      pill.className = "badge b-open";
      pill.textContent = `🟢 Zalo: ${nickLabel} (${count} nhóm)`;
    } else if (connected) {
      pill.className = "badge b-urgent";
      pill.textContent = `⚠️ Zalo: ${nickLabel} (Chưa chọn nhóm)`;
    } else {
      pill.className = "badge b-couple";
      pill.textContent = "⚠️ Zalo: Chưa đăng nhập nick";
    }
  }

  if (alertBox) {
    alertBox.classList.toggle("hidden", ready);
    if (alertText && !ready) {
      alertText.textContent = connected
        ? `Bạn đã đăng nhập nick Zalo "${nickLabel}" nhưng chưa chọn nhóm nào. Hãy tích chọn ít nhất 1 nhóm Zalo theo dõi!`
        : "Vui lòng đăng nhập nick Zalo và chọn ít nhất 1 nhóm Zalo theo dõi để đồng bộ nguồn đơn tự động.";
    }
  }

  if (badge) {
    if (ready) {
      badge.className = "badge b-open";
      badge.textContent = `🟢 Đã đăng nhập (${count} nhóm đang theo dõi)`;
    } else if (connected) {
      badge.className = "badge b-urgent";
      badge.textContent = "⚠️ Đã đăng nhập — Chưa chọn nhóm";
    } else {
      badge.className = "badge b-closed";
      badge.textContent = "⚪ Chưa đăng nhập nick Zalo";
    }
  }

  if (detail) {
    if (connected) {
      const phoneStr = s.zalo_phone ? ` • SĐT: ${s.zalo_phone}` : "";
      const uidStr = s.zalo_uid ? ` • UID: ${s.zalo_uid}` : "";
      detail.innerHTML = `Nick Zalo: <strong>${esc(nickLabel)}</strong>${esc(phoneStr)}${esc(uidStr)} • Phương thức: <strong>${esc(zaloMethodLabel(s.login_method))}</strong>`;
    } else {
      detail.textContent = "Chưa đăng nhập nick Zalo. Bấm nút bên phải để quét mã QR hoặc xác thực OTP Zalo.";
    }
  }

  if (openBtn) {
    openBtn.textContent = connected ? "☑️ Chọn nhóm / Đổi nick Zalo" : "🔐 Đăng nhập nick Zalo & Chọn nhóm";
  }
  if (logoutBtn) {
    logoutBtn.classList.toggle("hidden", !connected);
  }
}

async function loadZaloConnection() {
  if (!CURRENT_USER) return;
  try {
    const res = await api("/api/zalo-connection");
    const c = res.connection || {};
    if (res.zalo_setup) ZALO_SETUP = res.zalo_setup;
    const autoEl = document.getElementById("zc-auto30");
    const dedupEl = document.getElementById("zc-dedup");
    if (autoEl) autoEl.checked = c.auto_scan_30m !== false;
    if (dedupEl) dedupEl.checked = c.ai_dedup !== false;
    syncZaloStatusUI();
  } catch {}
}

async function saveZaloPreferencesUI() {
  if (!CURRENT_USER) return;
  try {
    const res = await api("/api/zalo-connection", {
      method: "POST",
      body: JSON.stringify({
        auto_scan_30m: document.getElementById("zc-auto30")?.checked !== false,
        ai_dedup: document.getElementById("zc-dedup")?.checked !== false
      })
    });
    if (res.zalo_setup) ZALO_SETUP = res.zalo_setup;
    syncZaloStatusUI();
    showToast("✅ Đã lưu tùy chọn quét 30 phút & AI chống trùng Zalo!");
  } catch (err) {
    showToast("Lỗi lưu tùy chọn Zalo: " + err.message);
  }
}

function stopZaloQrCountdown() {
  if (ZONB_QR_TIMER_ID) {
    clearInterval(ZONB_QR_TIMER_ID);
    ZONB_QR_TIMER_ID = null;
  }
}

function renderDeterministicQrSvg(payload) {
  // Generates a crisp 25x25 QR-like matrix SVG with standard 3 finder squares + center Zalo badge
  const size = 25;
  let hash = 2166136261;
  const str = String(payload || "zalo-login");
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const isFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
  const isFinderOn = (r, c) => {
    const lr = r >= size - 7 ? r - (size - 7) : r;
    const lc = c >= size - 7 ? c - (size - 7) : c;
    return lr === 0 || lr === 6 || lc === 0 || lc === 6 || (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
  };
  const rects = [];
  let seed = hash >>> 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (r >= 9 && r <= 15 && c >= 9 && c <= 15) continue; // Center Zalo logo zone
      let on = false;
      if (isFinder(r, c)) {
        on = isFinderOn(r, c);
      } else if (
        (r === 7 && c < 8) || (c === 7 && r < 8) ||
        (r === 7 && c >= size - 8) || (c === size - 8 && r < 8) ||
        (r === size - 8 && c < 8) || (c === 7 && r >= size - 8)
      ) {
        on = false;
      } else {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        on = ((seed >>> 24) & 1) === 1;
      }
      if (on) rects.push(`<rect x="${c + 2}" y="${r + 2}" width="1" height="1" rx="0.15" fill="#0f172a"/>`);
    }
  }
  return `
    <svg viewBox="0 0 29 29" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mã QR đăng nhập Zalo">
      <rect width="29" height="29" rx="2" fill="#ffffff"/>
      ${rects.join("")}
      <rect x="11" y="11" width="7" height="7" rx="1.8" fill="#0068ff"/>
      <text x="14.5" y="15.7" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-size="3.1" font-weight="800">Zalo</text>
    </svg>
  `;
}

function handleZaloModalBackdrop(e) {
  if (e.target.id === "zalo-onboarding-modal") {
    tryCloseZaloOnboardingModal();
  }
}

function tryCloseZaloOnboardingModal() {
  if (isOfficerZaloBlocked()) {
    showToast("⚠️ Cán bộ tuyển dụng bắt buộc đăng nhập nick Zalo và chọn ít nhất 1 nhóm trước khi đóng!");
    return;
  }
  stopZaloQrCountdown();
  closeModal("zalo-onboarding-modal");
}

function updateZaloOnboardingChrome() {
  const mandatory = isOfficerZaloBlocked();
  const isAdmin = CURRENT_USER?.role === "admin";
  const closeBtn = document.getElementById("zonb-close-btn");
  const skipAdminBtn = document.getElementById("zonb-skip-admin-btn");
  const reqBadge = document.getElementById("zonb-req-badge");
  const confirmBtn = document.getElementById("zonb-confirm-groups-btn");

  if (closeBtn) closeBtn.classList.toggle("hidden", mandatory);
  if (skipAdminBtn) skipAdminBtn.classList.toggle("hidden", !(isAdmin && (!ZALO_SETUP || !ZALO_SETUP.ready)));
  if (reqBadge) {
    reqBadge.textContent = mandatory
      ? "🔒 Bắt buộc với Cán bộ tuyển dụng"
      : (ZALO_SETUP?.ready ? "✅ Đã thiết lập nick & nhóm Zalo" : "💬 Thiết lập Nick & Nhóm Zalo");
  }

  const p1 = document.getElementById("zonb-step-pill-1");
  const p2 = document.getElementById("zonb-step-pill-2");
  const connected = Boolean(ZALO_SETUP?.connected);
  if (p1) {
    p1.classList.toggle("active", ZONB_STEP === 1);
    p1.classList.toggle("done", connected && ZONB_STEP === 2);
  }
  if (p2) {
    p2.classList.toggle("active", ZONB_STEP === 2);
    p2.classList.toggle("done", Boolean(ZALO_SETUP?.ready) && ZONB_STEP === 1);
  }
  document.getElementById("zonb-step-1")?.classList.toggle("hidden", ZONB_STEP !== 1);
  document.getElementById("zonb-step-2")?.classList.toggle("hidden", ZONB_STEP !== 2);
  if (confirmBtn) confirmBtn.classList.toggle("hidden", ZONB_STEP !== 2);

  updateZaloSelectionSummary();
}

async function openZaloOnboardingModal(forceStep = null) {
  if (!CURRENT_USER) {
    openLoginModal();
    return;
  }
  const qrName = document.getElementById("zonb-qr-name");
  const qrPhone = document.getElementById("zonb-qr-phone");
  const otpName = document.getElementById("zonb-otp-name");
  const otpPhone = document.getElementById("zonb-otp-phone");
  const ckName = document.getElementById("zonb-ck-name");
  const ckPhone = document.getElementById("zonb-ck-phone");
  const defName = ZALO_SETUP?.zalo_name || CURRENT_USER.name || "";
  const defPhone = ZALO_SETUP?.zalo_phone || CURRENT_USER.phone_raw || "";
  if (qrName && !qrName.value) qrName.value = defName;
  if (qrPhone && !qrPhone.value) qrPhone.value = defPhone;
  if (otpName && !otpName.value) otpName.value = defName;
  if (otpPhone && !otpPhone.value) otpPhone.value = defPhone;
  if (ckName && !ckName.value) ckName.value = defName;
  if (ckPhone && !ckPhone.value) ckPhone.value = defPhone;

  document.getElementById("zonb-step1-err")?.classList.add("hidden");
  document.getElementById("zonb-group-err")?.classList.add("hidden");

  openModal("zalo-onboarding-modal");
  const targetStep = forceStep || (ZALO_SETUP?.connected ? 2 : 1);
  await goZaloOnboardingStep(targetStep);
}

async function goZaloOnboardingStep(step) {
  if (step === 2 && !ZALO_SETUP?.connected) {
    showToast("Vui lòng hoàn tất Bước 1 (Đăng nhập nick Zalo) trước khi chọn nhóm!");
    step = 1;
  }
  ZONB_STEP = step;
  updateZaloOnboardingChrome();
  if (step === 1) {
    switchZaloAuthMethod(ZONB_METHOD || "qr");
  } else {
    stopZaloQrCountdown();
    renderZaloProfileCard();
    await loadZaloOnboardingGroups(false);
  }
}

function switchZaloAuthMethod(method) {
  ZONB_METHOD = method;
  document.querySelectorAll(".zonb-mtab").forEach(b => b.classList.toggle("active", b.dataset.zmethod === method));
  ["qr", "otp", "cookie"].forEach(m => {
    document.getElementById(`zmethod-${m}`)?.classList.toggle("hidden", m !== method);
  });
  document.getElementById("zonb-step1-err")?.classList.add("hidden");
  if (method === "qr") {
    startZaloQrSession();
  } else {
    stopZaloQrCountdown();
  }
}

async function startZaloQrSession() {
  stopZaloQrCountdown();
  const box = document.getElementById("zonb-qr-svg");
  const timerEl = document.getElementById("zonb-qr-timer");
  if (box) box.innerHTML = `<span style="font-size:12px;color:var(--text-muted);">Đang tạo mã QR...</span>`;
  try {
    const res = await api("/api/zalo-auth/qr/start", { method: "POST" });
    ZONB_QR_SESSION_ID = res.session_id;
    ZONB_QR_EXPIRES_AT = new Date(res.expires_at).getTime();
    if (box) box.innerHTML = renderDeterministicQrSvg(res.qr_payload);
    const tick = () => {
      const rem = ZONB_QR_EXPIRES_AT - Date.now();
      if (!timerEl) return;
      if (rem <= 0) {
        timerEl.textContent = "Hết hạn — Tạo mã mới";
        timerEl.className = "badge b-couple";
        stopZaloQrCountdown();
      } else {
        timerEl.textContent = `⏱ ${formatCountdown(rem)}`;
        timerEl.className = "badge b-pending tabular";
      }
    };
    tick();
    ZONB_QR_TIMER_ID = setInterval(tick, 1000);
  } catch (err) {
    if (box) box.innerHTML = `<span style="font-size:12px;color:#b91c1c;">${esc(err.message)}</span>`;
  }
}

async function confirmZaloQrLogin() {
  const errEl = document.getElementById("zonb-step1-err");
  if (errEl) errEl.classList.add("hidden");
  const btn = document.getElementById("btn-zonb-qr-confirm");
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Đang xác thực phiên Zalo..."; }
  try {
    if (!ZONB_QR_SESSION_ID || Date.now() >= ZONB_QR_EXPIRES_AT) {
      await startZaloQrSession();
    }
    const res = await api("/api/zalo-auth/qr/confirm", {
      method: "POST",
      body: JSON.stringify({
        session_id: ZONB_QR_SESSION_ID,
        zalo_name: document.getElementById("zonb-qr-name")?.value.trim() || CURRENT_USER?.name || "",
        zalo_phone: document.getElementById("zonb-qr-phone")?.value.trim() || CURRENT_USER?.phone_raw || ""
      })
    });
    ZALO_SETUP = res.zalo_setup || ZALO_SETUP;
    ZONB_GROUPS = res.groups || [];
    stopZaloQrCountdown();
    syncZaloStatusUI();
    showToast(`✅ Đã đăng nhập nick Zalo "${ZALO_SETUP?.zalo_name}"! Bước 2: Hãy chọn nhóm Zalo theo dõi.`);
    ZONB_STEP = 2;
    updateZaloOnboardingChrome();
    renderZaloProfileCard();
    renderZaloOnboardingGroups();
  } catch (err) {
    if (errEl) { errEl.textContent = err.message; errEl.classList.remove("hidden"); }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "✅ Đã quét mã QR trên điện thoại — Đăng nhập nick Zalo"; }
  }
}

async function requestZaloOtp() {
  const errEl = document.getElementById("zonb-step1-err");
  if (errEl) errEl.classList.add("hidden");
  const phone = document.getElementById("zonb-otp-phone")?.value.trim() || "";
  const name = document.getElementById("zonb-otp-name")?.value.trim() || "";
  try {
    const res = await api("/api/zalo-auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ zalo_phone: phone, zalo_name: name })
    });
    const verifyBox = document.getElementById("zonb-otp-verify-box");
    const hint = document.getElementById("zonb-otp-hint");
    if (verifyBox) verifyBox.classList.remove("hidden");
    if (hint) {
      hint.innerHTML = res.demo_otp
        ? `📩 Đã gửi mã OTP đến Zalo <strong>${esc(res.phone_masked)}</strong>. Mã xác thực của bạn là: <strong style="font-size:15px;color:#0052cc;letter-spacing:1.5px;">${esc(res.demo_otp)}</strong> (hiệu lực 3 phút).`
        : `📩 Đã gửi mã OTP 6 chữ số tới tài khoản Zalo <strong>${esc(res.phone_masked)}</strong>. Vui lòng nhập mã bên dưới.`;
    }
    const codeInp = document.getElementById("zonb-otp-code");
    if (codeInp) {
      codeInp.value = res.demo_otp || "";
      codeInp.focus();
    }
    showToast("📩 Đã gửi mã OTP xác thực nick Zalo!");
  } catch (err) {
    if (errEl) { errEl.textContent = err.message; errEl.classList.remove("hidden"); }
  }
}

async function verifyZaloOtpLogin() {
  const errEl = document.getElementById("zonb-step1-err");
  if (errEl) errEl.classList.add("hidden");
  try {
    const res = await api("/api/zalo-auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({
        zalo_phone: document.getElementById("zonb-otp-phone")?.value.trim() || "",
        zalo_name: document.getElementById("zonb-otp-name")?.value.trim() || "",
        otp: document.getElementById("zonb-otp-code")?.value.trim() || ""
      })
    });
    ZALO_SETUP = res.zalo_setup || ZALO_SETUP;
    ZONB_GROUPS = res.groups || [];
    syncZaloStatusUI();
    showToast(`✅ Xác thực OTP thành công nick Zalo "${ZALO_SETUP?.zalo_name}"! Bước 2: Hãy chọn nhóm Zalo.`);
    ZONB_STEP = 2;
    updateZaloOnboardingChrome();
    renderZaloProfileCard();
    renderZaloOnboardingGroups();
  } catch (err) {
    if (errEl) { errEl.textContent = err.message; errEl.classList.remove("hidden"); }
  }
}

async function submitZaloCookieLogin() {
  const errEl = document.getElementById("zonb-step1-err");
  if (errEl) errEl.classList.add("hidden");
  try {
    const res = await api("/api/zalo-auth/cookie", {
      method: "POST",
      body: JSON.stringify({
        zalo_name: document.getElementById("zonb-ck-name")?.value.trim() || CURRENT_USER?.name || "",
        zalo_phone: document.getElementById("zonb-ck-phone")?.value.trim() || CURRENT_USER?.phone_raw || "",
        imei: document.getElementById("zonb-ck-imei")?.value.trim() || "",
        cookie: document.getElementById("zonb-ck-cookie")?.value.trim() || ""
      })
    });
    ZALO_SETUP = res.zalo_setup || ZALO_SETUP;
    ZONB_GROUPS = res.groups || [];
    syncZaloStatusUI();
    showToast(`✅ Đã kết nối phiên Zalo Web cho nick "${ZALO_SETUP?.zalo_name}"!`);
    ZONB_STEP = 2;
    updateZaloOnboardingChrome();
    renderZaloProfileCard();
    renderZaloOnboardingGroups();
  } catch (err) {
    if (errEl) { errEl.textContent = err.message; errEl.classList.remove("hidden"); }
  }
}

async function handleZaloLogout() {
  if (!CURRENT_USER) return;
  if (!confirm("Đăng xuất nick Zalo hiện tại? Cán bộ tuyển dụng sẽ cần đăng nhập lại nick Zalo và chọn nhóm để tiếp tục.")) return;
  try {
    const res = await api("/api/zalo-auth/logout", { method: "POST" });
    ZALO_SETUP = res.zalo_setup || null;
    ZONB_GROUPS = [];
    await loadWatchSources();
    syncZaloStatusUI();
    showToast("Đã đăng xuất nick Zalo.");
    closeModal("agent-modal");
    openZaloOnboardingModal(1);
  } catch (err) {
    showToast("Lỗi đăng xuất Zalo: " + err.message);
  }
}

function renderZaloProfileCard() {
  const box = document.getElementById("zonb-profile-card");
  if (!box) return;
  const s = ZALO_SETUP || {};
  const initials = (s.zalo_name || CURRENT_USER?.name || "ZL").split(/\s+/).filter(Boolean).slice(-2).map(w => w[0].toUpperCase()).join("");
  box.innerHTML = `
    <div style="display:flex;align-items:center;gap:11px;min-width:0;">
      <div class="avatar" style="background:#0068ff;width:44px;height:44px;font-size:15px;">${esc(initials)}</div>
      <div style="min-width:0;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:14.5px;color:#0f172a;">${esc(s.zalo_name || CURRENT_USER?.name || "Nick Zalo")}</strong>
          <span class="badge b-open">🟢 Đang đăng nhập Zalo</span>
        </div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
          ${s.zalo_phone ? `SĐT: <strong>${esc(s.zalo_phone)}</strong> • ` : ""}UID: <code>${esc(s.zalo_uid || "zalo_active")}</code> • ${esc(zaloMethodLabel(s.login_method))}
        </div>
      </div>
    </div>
    <button type="button" class="btn btn-outline btn-sm" onclick="handleZaloLogout()">⇄ Đổi nick / Đăng xuất Zalo</button>
  `;
}

async function loadZaloOnboardingGroups(forceNotify = false) {
  const listEl = document.getElementById("zonb-group-list");
  if (listEl) listEl.innerHTML = `<div style="grid-column:1/-1;padding:18px;text-align:center;font-size:13px;color:var(--text-muted);">⏳ Đang đồng bộ danh sách nhóm từ nick Zalo của bạn...</div>`;
  try {
    const res = await api("/api/zalo-auth/groups");
    ZONB_GROUPS = res.groups || [];
    if (res.zalo_setup) ZALO_SETUP = res.zalo_setup;
    const autoEl = document.getElementById("zonb-auto30");
    const dedupEl = document.getElementById("zonb-dedup");
    if (autoEl && res.connection) autoEl.checked = res.connection.auto_scan_30m !== false;
    if (dedupEl && res.connection) dedupEl.checked = res.connection.ai_dedup !== false;
    renderZaloOnboardingGroups();
    if (forceNotify) showToast(`🔄 Đã đồng bộ ${ZONB_GROUPS.length} nhóm từ nick Zalo!`);
  } catch (err) {
    if (listEl) listEl.innerHTML = `<div style="grid-column:1/-1;padding:14px;color:#b91c1c;font-size:13px;">${esc(err.message)}</div>`;
  }
}

function renderZaloOnboardingGroups() {
  const listEl = document.getElementById("zonb-group-list");
  if (!listEl) return;
  const q = (document.getElementById("zonb-group-search")?.value || "").trim().toLowerCase();
  const visible = q
    ? ZONB_GROUPS.filter(g => `${g.name} ${g.group_id} ${g.region || ""}`.toLowerCase().includes(q))
    : ZONB_GROUPS;

  if (!visible.length) {
    listEl.innerHTML = `<div style="grid-column:1/-1;padding:16px;text-align:center;color:var(--text-muted);font-size:13px;">Không tìm thấy nhóm Zalo khớp "${esc(q)}". Bạn có thể nhập thêm nhóm bằng Link/ID ngay bên dưới.</div>`;
  } else {
    listEl.innerHTML = visible.map(g => `
      <label class="zonb-group-card${g.selected ? " selected" : ""}">
        <input type="checkbox" ${g.selected ? "checked" : ""} onchange="toggleZaloOnboardingGroup('${esc(g.group_id)}', this.checked, this)" />
        <div style="flex:1;min-width:0;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
            <strong style="font-size:13.5px;color:#0f172a;line-height:1.3;">💬 ${esc(g.name)}</strong>
            ${g.region ? `<span class="badge b-neutral" style="flex-shrink:0;">${esc(g.region)}</span>` : ""}
          </div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">
            👥 ${Number(g.members || 0)} thành viên • 🕒 ${esc(g.last_active || "Đang hoạt động")} • <code>${esc(g.group_id)}</code>
          </div>
          <div style="margin-top:6px;display:flex;align-items:center;gap:6px;" onclick="event.preventDefault();event.stopPropagation();">
            <span style="font-size:11.5px;color:var(--text-muted);">Khi có đơn mới:</span>
            <select class="select" style="width:auto;padding:3px 8px;font-size:11.5px;" onchange="changeZaloOnboardingGroupStatus('${esc(g.group_id)}', this.value)">
              <option value="open" ${g.default_status === "open" ? "selected" : ""}>Đăng công khai ngay</option>
              <option value="pending" ${g.default_status === "pending" ? "selected" : ""}>Chờ duyệt</option>
              <option value="urgent" ${g.default_status === "urgent" ? "selected" : ""}>Đăng Tuyển gấp</option>
            </select>
          </div>
        </div>
      </label>
    `).join("");
  }
  updateZaloSelectionSummary();
}

function toggleZaloOnboardingGroup(groupId, checked, inputEl) {
  const g = ZONB_GROUPS.find(x => x.group_id === groupId);
  if (g) g.selected = Boolean(checked);
  document.getElementById("zonb-group-err")?.classList.add("hidden");
  const card = inputEl && inputEl.closest ? inputEl.closest(".zonb-group-card") : null;
  if (card) {
    card.classList.toggle("selected", Boolean(checked));
    updateZaloSelectionSummary();
  } else {
    renderZaloOnboardingGroups();
  }
}

function changeZaloOnboardingGroupStatus(groupId, status) {
  const g = ZONB_GROUPS.find(x => x.group_id === groupId);
  if (g) g.default_status = status;
}

function selectAllZaloOnboardingGroups(flag) {
  ZONB_GROUPS.forEach(g => { g.selected = Boolean(flag); });
  document.getElementById("zonb-group-err")?.classList.add("hidden");
  renderZaloOnboardingGroups();
}

function addCustomGroupInOnboarding() {
  const nameInp = document.getElementById("zonb-custom-name");
  const idInp = document.getElementById("zonb-custom-id");
  const name = nameInp?.value.trim() || "";
  const gid = idInp?.value.trim() || "";
  if (!name && !gid) {
    showToast("Vui lòng nhập Tên nhóm Zalo hoặc Link/ID nhóm!");
    return;
  }
  const finalId = gid || `zalo-custom-${Date.now().toString(36)}`;
  const finalName = name || gid;
  const existing = ZONB_GROUPS.find(g => g.group_id === finalId);
  if (existing) {
    existing.name = finalName;
    existing.selected = true;
  } else {
    ZONB_GROUPS.unshift({
      group_id: finalId,
      name: finalName,
      region: "Nhóm thêm mới",
      members: 50,
      last_active: "Vừa thêm",
      default_status: "open",
      selected: true
    });
  }
  if (nameInp) nameInp.value = "";
  if (idInp) idInp.value = "";
  document.getElementById("zonb-group-err")?.classList.add("hidden");
  renderZaloOnboardingGroups();
  showToast(`Đã thêm và tích chọn nhóm "${finalName}"!`);
}

function updateZaloSelectionSummary() {
  const sumEl = document.getElementById("zonb-selection-summary");
  const confirmBtn = document.getElementById("zonb-confirm-groups-btn");
  if (!sumEl) return;
  if (ZONB_STEP === 1) {
    sumEl.textContent = "Bước 1/2: Vui lòng đăng nhập nick Zalo của bạn";
    sumEl.style.color = "var(--brand-dark)";
    return;
  }
  const count = ZONB_GROUPS.filter(g => g.selected).length;
  if (count === 0) {
    sumEl.textContent = "⚠️ Đã chọn 0 nhóm Zalo (cần chọn tối thiểu 1 nhóm)";
    sumEl.style.color = "#b91c1c";
    if (confirmBtn) confirmBtn.disabled = false;
  } else {
    sumEl.textContent = `✅ Đã chọn ${count} / ${ZONB_GROUPS.length} nhóm Zalo để AI tự động theo dõi`;
    sumEl.style.color = "#047857";
    if (confirmBtn) confirmBtn.disabled = false;
  }
}

async function confirmZaloSelectedGroups() {
  const errEl = document.getElementById("zonb-group-err");
  if (errEl) errEl.classList.add("hidden");
  const chosen = ZONB_GROUPS.filter(g => g.selected).map(g => ({
    group_id: g.group_id,
    name: g.name,
    default_status: g.default_status || "open"
  }));
  if (chosen.length === 0) {
    if (errEl) {
      errEl.textContent = "⚠️ Vui lòng tích chọn ít nhất 1 nhóm Zalo trước khi xác nhận hoàn tất!";
      errEl.classList.remove("hidden");
    }
    showToast("Vui lòng chọn ít nhất 1 nhóm Zalo!");
    return;
  }
  const btn = document.getElementById("zonb-confirm-groups-btn");
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Đang lưu nhóm & quét đơn 3 ngày gần nhất..."; }
  try {
    const res = await api("/api/zalo-auth/select-groups", {
      method: "POST",
      body: JSON.stringify({
        groups: chosen,
        scan_days: 3,
        auto_scan_30m: document.getElementById("zonb-auto30")?.checked !== false,
        ai_dedup: document.getElementById("zonb-dedup")?.checked !== false
      })
    });
    ZALO_SETUP = res.zalo_setup || ZALO_SETUP;
    await loadWatchSources();
    syncZaloStatusUI();
    closeModal("zalo-onboarding-modal");
    await loadOrders();
    await refreshPendingBadge();
    if (!document.getElementById("view-admin")?.classList.contains("hidden")) {
      await loadAdminData();
    }
    const hs = res.history_scan;
    if (hs && hs.scannedGroups > 0) {
      showToast(`🎉 Đã chọn ${chosen.length} nhóm Zalo & quét 3 ngày gần nhất → Đăng trực tiếp ${hs.created || 0} đơn mới${hs.updated ? ` | Cập nhật ${hs.updated}` : ""}${hs.duplicatesSkipped ? ` | 🛡️ Chặn trùng ${hs.duplicatesSkipped}` : ""}!`);
    } else {
      showToast(`🎉 Hoàn tất! Đã đăng nhập nick Zalo "${ZALO_SETUP?.zalo_name}" và chọn ${chosen.length} nhóm theo dõi.`);
    }
  } catch (err) {
    if (errEl) { errEl.textContent = err.message; errEl.classList.remove("hidden"); }
    showToast("Lỗi lưu nhóm Zalo: " + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "✅ Xác nhận & Quét đơn 3 ngày gần nhất"; }
  }
}

function renderZaloChecklist(zaloSources) {
  if (!zaloSources.length) {
    return `<div style="grid-column:1/-1;font-size:13px;color:var(--text-muted);padding:8px 0;">Chưa có nhóm Zalo nào. Hãy thêm nhóm Zalo ở khung bên dưới!</div>`;
  }
  return zaloSources.map(s => `
    <label class="zalo-group-item${s.enabled ? " checked" : ""}">
      <input type="checkbox" ${s.enabled ? "checked" : ""} onchange="toggleWatchSource('${esc(s.id)}', this.checked)" />
      <div style="flex:1;min-width:0;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:13.5px;color:var(--text);">💬 ${esc(s.name)}</strong>
          <span class="badge ${s.enabled ? "b-open" : "b-closed"}">${s.enabled ? "Đang quét 30p" : "Đã tắt"}</span>
        </div>
        <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">
          ID/Link: <code>${esc(s.target)}</code> • Chế độ: <strong>${s.default_status === "pending" ? "Chờ duyệt" : (s.default_status === "urgent" ? "Tuyển gấp" : "Đăng ngay")}</strong>
        </div>
        ${s.last_result ? `<div style="font-size:11.5px;color:#0052cc;margin-top:4px;">${esc(s.last_result)}</div>` : ""}
        <div style="display:flex;gap:6px;margin-top:6px;">
          <button type="button" class="btn btn-agent btn-sm" style="padding:3px 9px;font-size:11.5px;" onclick="event.preventDefault();triggerAutoScanNow('${esc(s.id)}')">🔄 Quét nhóm này</button>
          <button type="button" class="btn btn-outline btn-sm" style="padding:3px 9px;font-size:11.5px;" onclick="event.preventDefault();openHistoryForGroup('${esc(s.name)}')">📜 Xem đơn nhóm này</button>
          <button type="button" class="btn btn-danger btn-sm" style="padding:3px 8px;font-size:11.5px;" onclick="event.preventDefault();deleteWatchSourceItem('${esc(s.id)}')">Xóa</button>
        </div>
      </div>
    </label>
  `).join("");
}

function debouncedLoadHistory() {
  clearTimeout(HIST_DEBOUNCE);
  HIST_DEBOUNCE = setTimeout(loadPostingHistory, 180);
}

function openHistoryForOrder(orderId) {
  openAgentModal("history").then(() => {
    const inp = document.getElementById("hist-q");
    if (inp) inp.value = orderId;
    const grp = document.getElementById("hist-group");
    if (grp) grp.value = "all";
    const st = document.getElementById("hist-status");
    if (st) st.value = "all";
    loadPostingHistory();
  });
}

function openHistoryForGroup(groupName) {
  switchAgentTab("history");
  const inp = document.getElementById("hist-q");
  if (inp) inp.value = "";
  const grp = document.getElementById("hist-group");
  if (grp) {
    const opt = Array.from(grp.options).find(o => o.value === groupName);
    grp.value = opt ? groupName : "all";
    if (!opt && inp) inp.value = groupName;
  }
  loadPostingHistory();
}

function copyHistoryRef(orderId, groupName, senderName, senderZalo) {
  const txt = `Tra cứu nguồn đơn ${orderId}\n- Nhóm Zalo / Nguồn: ${groupName || "Không rõ"}\n- Người đăng trong nhóm: ${senderName || "Không rõ"}${senderZalo ? `\n- SĐT/Zalo đầu mối: ${senderZalo}` : ""}`;
  navigator.clipboard?.writeText(txt).then(() => showToast(`Đã copy thông tin nguồn đơn ${orderId}!`)).catch(() => showToast(txt));
}

async function loadPostingHistory() {
  if (!CURRENT_USER) return;
  const q = document.getElementById("hist-q")?.value.trim() || "";
  const group = document.getElementById("hist-group")?.value || "all";
  const status = document.getElementById("hist-status")?.value || "all";
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (group && group !== "all") params.set("group", group);
  if (status && status !== "all") params.set("status", status);

  try {
    const res = await api(`/api/posting-history?${params.toString()}`);
    const list = res.history || [];
    const lbl = document.getElementById("hist-count-label");
    if (lbl) lbl.textContent = `Tìm thấy ${list.length} bản ghi lịch sử đăng đơn & nguồn Zalo`;
    const box = document.getElementById("posting-history-list");
    if (!box) return;
    if (!list.length) {
      box.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text-muted);font-size:13px;">Không tìm thấy lịch sử khớp từ khóa "${esc(q)}". Thử xóa ô tìm kiếm để xem toàn bộ.</div>`;
      return;
    }
    const stBadge = st => {
      if (st === "skipped_duplicate") return `<span class="badge b-dedup">🛡️ AI chặn trùng</span>`;
      if (st === "urgent") return `<span class="badge b-urgent">⚡ Tuyển gấp</span>`;
      if (st === "pending") return `<span class="badge b-pending">⏳ Chờ duyệt</span>`;
      if (st === "updated") return `<span class="badge b-short">♻️ Cập nhật</span>`;
      if (st === "closed") return `<span class="badge b-closed">Đã đóng</span>`;
      return `<span class="badge b-open">✅ Đã đăng</span>`;
    };
    box.innerHTML = list.map(it => `
      <div class="history-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            ${it.order_id ? `<span class="order-code">${esc(it.order_id)}</span>` : ""}
            ${stBadge(it.status)}
            ${it.county ? `<span style="font-size:11.5px;font-weight:700;color:var(--brand);">📍 ${esc(it.county)}</span>` : ""}
          </div>
          <span style="font-size:11px;color:var(--text-muted);" class="tabular">🕒 ${new Date(it.created_at).toLocaleString("vi-VN")}</span>
        </div>
        <div style="font-weight:700;font-size:13.5px;color:var(--text);">${esc(it.title)}</div>
        <div class="history-prov-box">
          <div>💬 <strong>Nhóm Zalo / Nguồn:</strong> <span style="color:#0052cc;font-weight:700;">${esc(it.source_group_name || it.source_ref || "Đăng trực tiếp")}</span></div>
          <div>👤 <strong>Người đăng trong nhóm:</strong> <span style="color:#0f172a;font-weight:700;">${esc(it.source_sender_name || it.officer_name || "Không ghi nhận")}</span>${it.source_sender_zalo ? ` <span style="color:var(--text-muted);">(${esc(it.source_sender_zalo)})</span>` : ""}</div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:11.5px;color:var(--text-muted);">${it.base_salary_ntd ? `Lương CB: ${fmtNtd(it.base_salary_ntd)}` : esc(it.message)}</span>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-outline btn-sm" onclick="copyHistoryRef('${esc(it.order_id)}','${esc(it.source_group_name || it.source_ref)}','${esc(it.source_sender_name || it.officer_name)}','${esc(it.source_sender_zalo || "")}')">📋 Copy nguồn</button>
            ${it.order_id ? `<button type="button" class="btn btn-brand btn-sm" onclick="closeModal('agent-modal');openOrderFromChat('${esc(it.order_id)}')">Xem đơn →</button>` : ""}
          </div>
        </div>
      </div>
    `).join("");
  } catch (err) {
    showToast("Lỗi tải lịch sử: " + err.message);
  }
}

function renderSourceCards(list) {
  if (!list.length) {
    return `<div style="grid-column:1/-1;font-size:13px;color:var(--text-muted);padding:8px 0;">Chưa có Thư mục hoặc Nhóm Zalo nào. Bấm nút <strong>+ Chọn Thư mục</strong> hoặc <strong>+ Chọn Nhóm Zalo</strong> để AI tự quét mỗi 30 phút.</div>`;
  }
  const typeLabel = { word: "Word", pdf: "PDF", image: "Ảnh", txt: "Text", text: "Tin nhắn" };
  return list.map(s => {
    const isZalo = s.source_type === "zalo";
    const fts = (s.file_types || []).map(t => typeLabel[t] || t).join(" · ");
    return `
      <div class="source-card${s.enabled ? "" : " disabled"}">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong>${isZalo ? "💬" : "📁"} ${esc(s.name)}</strong>
            <span class="badge ${s.enabled ? "b-open" : "b-closed"}">${s.enabled ? `Tự quét ${s.interval_minutes || 30}p` : "Tạm dừng"}</span>
          </div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;word-break:break-all;">
            ${isZalo ? "ID/Link nhóm:" : "Thư mục:"} <code>${esc(s.target)}</code>
          </div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">
            Định dạng: <strong>${esc(fts || "Word · PDF · Ảnh")}</strong> • Trạng thái: <strong>${esc(s.default_status === "pending" ? "Chờ duyệt" : (s.default_status === "urgent" ? "Tuyển gấp" : "Đăng ngay"))}</strong>
          </div>
          ${s.last_result ? `<div style="font-size:11.5px;color:var(--brand-dark);margin-top:5px;padding:5px 7px;background:#fff;border-radius:6px;border:1px solid var(--border);">${esc(s.last_result)}</div>` : ""}
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border);">
          <button type="button" class="btn btn-agent btn-sm" style="flex:1;" onclick="triggerAutoScanNow('${esc(s.id)}')">🔄 Quét ngay</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="toggleWatchSource('${esc(s.id)}', ${!s.enabled})">${s.enabled ? "Tạm dừng" : "Bật lại"}</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteWatchSourceItem('${esc(s.id)}')">Xóa</button>
        </div>
      </div>
    `;
  }).join("");
}

function populateSourceDropdown() {
  const sel = document.getElementById("agent-target-source");
  if (sel) {
    const cur = sel.value;
    sel.innerHTML = `<option value="">Đăng trực tiếp lên Website</option>` +
      WATCH_SOURCES_CACHE.map(s => `<option value="${esc(s.id)}">${s.source_type === "zalo" ? "💬 Nhóm Zalo:" : "📁 Thư mục:"} ${esc(s.name)}</option>`).join("");
    if (cur) sel.value = cur;
  }
  const hGrp = document.getElementById("hist-group");
  if (hGrp) {
    const cur = hGrp.value;
    hGrp.innerHTML = `<option value="all">Tất cả Nhóm Zalo &amp; Nguồn</option>` +
      WATCH_SOURCES_CACHE.map(s => `<option value="${esc(s.name)}">${s.source_type === "zalo" ? "💬" : "📁"} ${esc(s.name)}</option>`).join("");
    if (cur) hGrp.value = cur;
  }
}

async function loadWatchSources() {
  if (!CURRENT_USER) return;
  try {
    const res = await api("/api/watch-sources");
    WATCH_SOURCES_CACHE = res.sources || [];
    if (res.scanner?.nextRunAt) {
      const ts = new Date(res.scanner.nextRunAt).getTime();
      if (ts > Date.now()) NEXT_SCAN_AT = ts;
    }
    startClientAutoScanTicker();
    const adminGrid = document.getElementById("watch-sources-grid");
    if (adminGrid) adminGrid.innerHTML = renderSourceCards(WATCH_SOURCES_CACHE);
    const folderGrid = document.getElementById("modal-folder-list");
    if (folderGrid) folderGrid.innerHTML = renderSourceCards(WATCH_SOURCES_CACHE.filter(s => s.source_type === "folder"));
    const zaloChecklist = document.getElementById("zalo-group-checklist");
    if (zaloChecklist) zaloChecklist.innerHTML = renderZaloChecklist(WATCH_SOURCES_CACHE.filter(s => s.source_type === "zalo"));
    populateSourceDropdown();
    await loadZaloConnection();
  } catch (err) {
    console.warn("loadWatchSources:", err.message);
  }
}

async function saveWatchSource(type) {
  if (!CURRENT_USER) return showToast("Vui lòng đăng nhập cán bộ trước!");
  let payload;
  if (type === "folder") {
    const name = document.getElementById("src-folder-name").value.trim();
    const target = document.getElementById("src-folder-path").value.trim();
    const fileTypes = Array.from(document.querySelectorAll(".src-ft:checked")).map(el => el.value);
    const defaultStatus = document.getElementById("src-folder-status").value;
    if (!target && !name) return showToast("Vui lòng chọn thư mục hoặc nhập đường dẫn thư mục!");
    payload = { source_type: "folder", name: name || target, target: target || name, file_types: fileTypes.length ? fileTypes : ["word", "pdf", "image", "txt"], default_status: defaultStatus, interval_minutes: 30, ai_dedup: true };
  } else {
    const name = document.getElementById("src-zalo-name").value.trim();
    const target = document.getElementById("src-zalo-target").value.trim();
    const defaultStatus = document.getElementById("src-zalo-status").value;
    if (!target && !name) return showToast("Vui lòng nhập tên hoặc ID/Link nhóm Zalo!");
    payload = { source_type: "zalo", name: name || target, target: target || name, file_types: ["text", "image", "word", "pdf"], default_status: defaultStatus, interval_minutes: 30, ai_dedup: true, scan_days: 3 };
  }
  const zaloBtn = type === "zalo" ? document.getElementById("btn-save-zalo-source") : null;
  if (zaloBtn) { zaloBtn.disabled = true; zaloBtn.textContent = "⏳ Đang thêm nhóm & quét 3 ngày..."; }
  try {
    const res = await api("/api/watch-sources", { method: "POST", body: JSON.stringify(payload) });
    if (res.zalo_setup) ZALO_SETUP = res.zalo_setup;
    if (type === "folder" && window._lastPickedDirHandle && res.source?.id) {
      BROWSER_DIR_HANDLES.set(res.source.id, window._lastPickedDirHandle);
      window._lastPickedDirHandle = null;
    }
    if (type === "folder") {
      document.getElementById("src-folder-name").value = "";
      document.getElementById("src-folder-path").value = "";
      showToast("Đã lưu Thư mục tự quét mỗi 30 phút (có AI chống trùng)!");
    } else {
      document.getElementById("src-zalo-name").value = "";
      document.getElementById("src-zalo-target").value = "";
      const hs = res.history_scan;
      const banner = document.getElementById("zalo-history-scan-banner");
      if (hs && banner) {
        const ordList = (hs.publishedOrders || []).map(o =>
          `<span class="badge b-open" style="margin:2px 4px 2px 0;">${esc(o.id)} • ${esc(o.county || o.region || "")}</span>`
        ).join("");
        banner.innerHTML = `
          <div><strong>⚡ Đã quét xong đơn hàng 3 ngày gần nhất trong nhóm "${esc(res.source?.name || payload.name)}":</strong></div>
          <div style="margin-top:3px;">Quét <strong>${hs.scannedMessages || 0}</strong> đơn trong 3 ngày${hs.olderSkipped ? ` (bỏ qua ${hs.olderSkipped} tin cũ >3 ngày)` : ""} → ✅ Đăng trực tiếp lên website: <strong>${hs.created || 0}</strong> • ♻️ Cập nhật: <strong>${hs.updated || 0}</strong> • 🛡️ AI chặn trùng: <strong>${hs.duplicatesSkipped || 0}</strong></div>
          ${ordList ? `<div style="margin-top:6px;">${ordList}</div>` : ""}
        `;
        banner.classList.remove("hidden");
      }
      showToast(hs
        ? `⚡ Đã thêm nhóm "${res.source?.name}" & quét 3 ngày gần nhất → Đăng trực tiếp ${hs.created || 0} đơn mới lên website!`
        : `Đã lưu Nhóm Zalo tự quét mỗi 30 phút!`);
    }
    await loadWatchSources();
    syncZaloStatusUI();
    if (type === "zalo") {
      await loadOrders();
      await refreshPendingBadge();
      if (!document.getElementById("view-admin")?.classList.contains("hidden")) {
        await loadAdminData();
      }
    }
  } catch (err) {
    showToast("Lỗi lưu nguồn: " + err.message);
  } finally {
    if (zaloBtn) { zaloBtn.disabled = false; zaloBtn.textContent = "+ Thêm Nhóm & Quét 3 Ngày Gần Nhất"; }
  }
}

async function toggleWatchSource(id, enabled) {
  try {
    const res = await api(`/api/watch-sources/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
    if (res.zalo_setup) ZALO_SETUP = res.zalo_setup;
    showToast(enabled ? "Đã bật tự động quét 30 phút!" : "Đã tạm dừng nguồn quét.");
    await loadWatchSources();
    syncZaloStatusUI();
  } catch (err) {
    showToast("Lỗi cập nhật nguồn: " + err.message);
  }
}

async function deleteWatchSourceItem(id) {
  if (!confirm("Xóa nguồn tự quét này?")) return;
  try {
    const res = await api(`/api/watch-sources/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.zalo_setup) ZALO_SETUP = res.zalo_setup;
    BROWSER_DIR_HANDLES.delete(id);
    showToast("Đã xóa nguồn theo dõi.");
    await loadWatchSources();
    syncZaloStatusUI();
  } catch (err) {
    showToast("Lỗi xóa nguồn: " + err.message);
  }
}

async function readBrowserFileToText(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (ext === "txt" || ext === "md") {
    return { fileName: file.name, text: await file.text() };
  }
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  const base64 = btoa(binary);
  const mime = file.type || (ext === "pdf" ? "application/pdf" : (ext === "png" ? "image/png" : "image/jpeg"));
  // Try extracting readable UTF-8 text snippets if available
  const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const cleanText = decoded.replace(/[^\x20-\x7E\u00C0-\u1EF9\n\r]/g, " ").replace(/\s+/g, " ").trim();
  return {
    fileName: file.name,
    text: cleanText.length > 60 ? cleanText.slice(0, 3000) : `File đơn hàng (${ext.toUpperCase()}): ${file.name}`,
    image_base64: base64,
    image_mime_type: mime
  };
}

async function pickBrowserFolder() {
  if (typeof window.showDirectoryPicker === "function") {
    try {
      const handle = await window.showDirectoryPicker();
      window._lastPickedDirHandle = handle;
      document.getElementById("src-folder-name").value = `Thư mục: ${handle.name}`;
      document.getElementById("src-folder-path").value = handle.name;
      showToast(`Đã chọn thư mục "${handle.name}"! Bấm Lưu để kích hoạt tự quét mỗi 30 phút.`);
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  const fallback = document.getElementById("hidden-dir-picker");
  if (fallback) fallback.click();
}

async function handleFallbackDirPick(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  const rel = files[0].webkitRelativePath || "";
  const folderName = rel.split("/")[0] || "ThuMucDonHang";
  document.getElementById("src-folder-name").value = `Thư mục: ${folderName}`;
  document.getElementById("src-folder-path").value = folderName;
  PENDING_UPLOAD_FILES = files;
  showToast(`Đã nhận thư mục "${folderName}" (${files.length} file). Bấm Lưu để thêm vào danh sách quét 30 phút!`);
}

async function handleAgentFilePick(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  PENDING_UPLOAD_FILES = files;
  if (files.length === 1) {
    const parsed = await readBrowserFileToText(files[0]);
    document.getElementById("agent-raw").value = parsed.text;
    showToast(`Đã đọc file "${files[0].name}". Bấm "AI Kiểm Tra Trùng & Đăng Đơn" để đăng!`);
  } else {
    showToast(`Đã chọn ${files.length} file (Word/PDF/Ảnh). Bấm "AI Kiểm Tra Trùng & Đăng Đơn" để quét hàng loạt!`);
  }
}

async function collectFilesFromBrowserDirHandle(handle) {
  const items = [];
  const allowed = new Set(["txt", "md", "docx", "pdf", "png", "jpg", "jpeg", "webp"]);
  for await (const entry of handle.values()) {
    if (entry.kind !== "file") continue;
    const ext = (entry.name.split(".").pop() || "").toLowerCase();
    if (!allowed.has(ext)) continue;
    const file = await entry.getFile();
    items.push(await readBrowserFileToText(file));
  }
  return items;
}

async function triggerAutoScanNow(sourceId = null, isScheduled = false) {
  if (!CURRENT_USER) return;
  if (isOfficerZaloBlocked()) {
    if (!isScheduled) enforceOfficerZaloSetup(true);
    return;
  }
  const btn = document.getElementById("btn-scan-now");
  if (btn) { btn.disabled = true; btn.textContent = "⏳ AI đang quét..."; }
  try {
    let browserItems = [];
    if (sourceId && BROWSER_DIR_HANDLES.has(sourceId)) {
      browserItems = await collectFilesFromBrowserDirHandle(BROWSER_DIR_HANDLES.get(sourceId));
    } else if (!sourceId && BROWSER_DIR_HANDLES.size > 0) {
      for (const h of BROWSER_DIR_HANDLES.values()) {
        const sub = await collectFilesFromBrowserDirHandle(h);
        browserItems = browserItems.concat(sub);
      }
    }

    const res = await api("/api/watch-sources/scan", {
      method: "POST",
      body: JSON.stringify({
        source_id: sourceId || undefined,
        items: browserItems.length ? browserItems : undefined
      })
    });
    const r = res.report || {};
    if (res.scanner?.nextRunAt) {
      NEXT_SCAN_AT = new Date(res.scanner.nextRunAt).getTime();
    } else {
      NEXT_SCAN_AT = Date.now() + 30 * 60 * 1000;
    }
    const prefix = isScheduled ? "[Tự quét 30 phút] " : "";
    showToast(`${prefix}Quét xong ${r.scannedItems || 0} mục → ✅ Mới: ${r.created || 0} | ♻️ Cập nhật: ${r.updated || 0} | 🛡️ AI chặn trùng: ${r.duplicatesSkipped || 0}`);
    await loadWatchSources();
    await loadAdminData();
    await loadOrders();
  } catch (err) {
    if (err.code === "ZALO_SETUP_REQUIRED") {
      if (err.zalo_setup) ZALO_SETUP = err.zalo_setup;
      syncZaloStatusUI();
      if (!isScheduled) enforceOfficerZaloSetup(true);
    } else {
      showToast("Lỗi quét tự động: " + err.message);
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "🔄 Quét ngay bây giờ"; }
  }
}

let ADMIN_APPS_FILTER = "pending";

function setAdminAppsFilter(st) {
  ADMIN_APPS_FILTER = st;
  document.querySelectorAll(".app-filter-btn").forEach(b => b.classList.toggle("active", b.dataset.appst === st));
  loadOfficerApplications();
}

async function loadOfficerApplications() {
  if (!CURRENT_USER || CURRENT_USER.role !== "admin") return 0;
  const listEl = document.getElementById("admin-applications-list");
  const badgeEl = document.getElementById("admin-apps-pending-badge");
  try {
    const res = await api(`/api/officer-applications?status=${encodeURIComponent(ADMIN_APPS_FILTER)}`);
    const apps = res.applications || [];
    const pendingCount = Number(res.pending_count || 0);
    if (badgeEl) {
      badgeEl.textContent = `${pendingCount} chờ duyệt`;
      badgeEl.className = pendingCount > 0 ? "badge b-urgent tabular" : "badge b-open tabular";
    }
    if (!listEl) return pendingCount;
    if (!apps.length) {
      listEl.innerHTML = `<div style="grid-column:1/-1;font-size:13px;color:var(--text-muted);padding:10px 0;">Không có yêu cầu đăng ký Cán bộ nào trong mục này.</div>`;
      return pendingCount;
    }
    const statusPill = st => {
      if (st === "approved") return `<span class="badge b-open">✅ Đã duyệt</span>`;
      if (st === "rejected") return `<span class="badge b-couple">✕ Từ chối</span>`;
      return `<span class="badge b-pending">⏳ Chờ Admin duyệt</span>`;
    };
    listEl.innerHTML = apps.map(a => `
      <div class="app-review-card ${esc(a.status)}">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:14.5px;color:var(--text);">${esc(a.name)}</strong>
              <div style="font-size:12px;color:var(--text-muted);">${esc(a.title || "Cán bộ tuyển dụng Đài Loan")}</div>
            </div>
            ${statusPill(a.status)}
          </div>
          <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px 12px;font-size:12.5px;">
            <span>📱 SĐT Zalo: <strong class="tabular">${esc(a.phone)}</strong> (<a href="${esc(a.zalo_url || `https://zalo.me/${a.phone}`)}" target="_blank" rel="noopener" style="color:#0068ff;font-weight:700;">Mở Zalo</a>)</span>
            ${a.zalo_name ? `<span>💬 Nick Zalo: <strong>${esc(a.zalo_name)}</strong></span>` : ""}
          </div>
          ${Array.isArray(a.regions) && a.regions.length ? `<div class="tag-row" style="margin-top:6px;">${a.regions.map(r => `<span class="badge b-neutral">${esc(r)}</span>`).join("")}</div>` : ""}
          ${a.bio ? `<div style="margin-top:6px;font-size:12.5px;color:var(--text-muted);">${esc(a.bio)}</div>` : ""}
          ${a.status === "rejected" && a.reject_reason ? `<div style="margin-top:6px;font-size:12px;color:#b91c1c;"><strong>Lý do từ chối:</strong> ${esc(a.reject_reason)}</div>` : ""}
          <div style="margin-top:6px;font-size:11px;color:var(--text-muted);" class="tabular">Gửi lúc: ${new Date(a.created_at).toLocaleString("vi-VN")}</div>
        </div>
        ${a.status === "pending" ? `
          <div style="display:flex;gap:7px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--border);">
            <button type="button" class="btn btn-call btn-sm" style="flex:1;" onclick="approveOfficerApp('${esc(a.id)}')">✅ Duyệt &amp; Cấp tài khoản</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="rejectOfficerApp('${esc(a.id)}')">✕ Từ chối</button>
          </div>
        ` : ""}
      </div>
    `).join("");
    return pendingCount;
  } catch (err) {
    if (listEl) listEl.innerHTML = `<div style="grid-column:1/-1;color:#b91c1c;font-size:13px;">Lỗi tải danh sách đăng ký Cán bộ: ${esc(err.message)}</div>`;
    return 0;
  }
}

async function approveOfficerApp(appId) {
  if (!confirm("Duyệt hồ sơ này và cấp tài khoản Cán bộ tuyển dụng đăng nhập bằng SĐT Zalo?")) return;
  try {
    const res = await api(`/api/officer-applications/${encodeURIComponent(appId)}/approve`, { method: "POST" });
    showToast(`✅ ${res.message || `Đã duyệt ${res.officer?.name || "Cán bộ"} thành công!`}`);
    await loadOfficers();
    await loadOfficerApplications();
    await refreshPendingBadge();
  } catch (err) {
    showToast("Lỗi duyệt hồ sơ: " + err.message);
  }
}

async function rejectOfficerApp(appId) {
  const reason = prompt("Nhập lý do từ chối hồ sơ Cán bộ (tùy chọn):", "Chưa xác minh được thông tin SĐT Zalo / nguồn đơn");
  if (reason === null) return;
  try {
    const res = await api(`/api/officer-applications/${encodeURIComponent(appId)}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason })
    });
    showToast(res.message || "Đã từ chối yêu cầu đăng ký Cán bộ.");
    await loadOfficerApplications();
    await refreshPendingBadge();
  } catch (err) {
    showToast("Lỗi từ chối hồ sơ: " + err.message);
  }
}

async function loadAdminData() {
  if (!CURRENT_USER) return;
  try {
    const [ordersRes, logsRes, _, pendingAppsCount] = await Promise.all([
      api("/api/orders?includePending=true"),
      api("/api/ingest-logs"),
      loadWatchSources(),
      CURRENT_USER.role === "admin" ? loadOfficerApplications() : Promise.resolve(0)
    ]);
    const list = ordersRes.orders || [];
    const pendingOrdersCount = list.filter(o => o.status === "pending").length;
    document.getElementById("pending-badge").textContent = pendingOrdersCount + Number(pendingAppsCount || 0);

    document.getElementById("admin-orders-tbody").innerHTML = list.map(o => `
      <tr>
        <td>
          <div style="font-weight:700;">${esc(o.id)}</div>
          <div style="font-size:12px;color:var(--text-muted);max-width:260px;">${esc(o.title)}</div>
        </td>
        <td style="white-space:nowrap;">${esc(o.region)}<br><span style="font-size:11.5px;color:var(--text-muted);">${esc(o.county)}</span></td>
        <td>${statusBadge(o.status)}</td>
        <td><span class="badge b-neutral">${esc(o.source)}</span></td>
        <td style="white-space:nowrap;">
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            ${o.status === "pending" ? `<button class="btn btn-call btn-sm" onclick="approveOrder('${esc(o.id)}')">Duyệt đăng</button>` : ""}
            ${o.status !== "closed" ? `<button class="btn btn-outline btn-sm" onclick="closeOrderStatus('${esc(o.id)}')">Đóng đơn</button>` : `<button class="btn btn-outline btn-sm" onclick="approveOrder('${esc(o.id)}')">Mở lại</button>`}
            <button class="btn btn-danger btn-sm" onclick="removeOrder('${esc(o.id)}')">Xóa</button>
          </div>
        </td>
      </tr>
    `).join("");

    const logs = logsRes.logs || [];
    const logBadge = st => {
      if (st === "skipped_duplicate") return `<span class="badge b-dedup">🛡️ Chặn trùng</span>`;
      if (st === "updated") return `<span class="badge b-short">♻️ Cập nhật</span>`;
      if (st === "error") return `<span class="badge b-couple">Lỗi</span>`;
      if (st === "pending") return `<span class="badge b-pending">Chờ duyệt</span>`;
      return `<span class="badge b-open">✅ Đã đăng</span>`;
    };
    document.getElementById("admin-logs-list").innerHTML = logs.length === 0
      ? `<div style="font-size:13px;color:var(--text-muted);">Chưa có nhật ký chạy AI Agent. Bấm <strong>🔄 Quét ngay bây giờ</strong> ở khung trên để chạy lượt quét đầu tiên!</div>`
      : logs.map(l => `
          <div style="padding:9px 11px;border-radius:9px;background:var(--surface-subtle);border:1px solid var(--border);font-size:12px;">
            <div style="display:flex;justify-content:space-between;gap:6px;align-items:center;">
              <strong>${esc(l.agent_type)}</strong>
              ${logBadge(l.status)}
            </div>
            <div style="margin-top:4px;">${esc(l.message)}</div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${esc(l.source_ref)} • ${new Date(l.created_at).toLocaleString("vi-VN")}</div>
          </div>
        `).join("");
  } catch (err) {
    showToast("Lỗi tải dữ liệu quản trị: " + err.message);
  }
}

async function approveOrder(id) {
  await api(`/api/orders/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status: "open" }) });
  showToast(`Đã duyệt & đăng công khai đơn ${id}!`);
  await loadAdminData();
  await loadOrders();
}
async function closeOrderStatus(id) {
  await api(`/api/orders/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status: "closed" }) });
  showToast(`Đã chuyển đơn ${id} sang Đã tuyển xong`);
  await loadAdminData();
  await loadOrders();
}
async function removeOrder(id) {
  if (!confirm(`Xóa đơn hàng ${id}?`)) return;
  await api(`/api/orders/${encodeURIComponent(id)}`, { method: "DELETE" });
  showToast(`Đã xóa đơn ${id}`);
  await loadAdminData();
  await loadOrders();
}

function switchAgentTab(tab) {
  ["zalo", "paste", "history", "folder"].forEach(t => {
    const pane = document.getElementById(`atab-${t}`);
    if (pane) pane.classList.toggle("hidden", t !== tab);
  });
  document.querySelectorAll(".mtab-btn").forEach(b => b.classList.toggle("active", b.dataset.mtab === tab));
  if (tab === "history") loadPostingHistory();
  if (tab === "zalo") loadZaloConnection();
}

async function openAgentModal(initialTab = "zalo") {
  if (enforceOfficerZaloSetup(true)) return;
  document.getElementById("agent-result-preview").classList.add("hidden");
  PENDING_UPLOAD_FILES = [];
  const fInput = document.getElementById("agent-file-input");
  if (fInput) fInput.value = "";
  openModal("agent-modal");
  await loadWatchSources();
  switchAgentTab(initialTab);
}

function loadSampleHangDieu() {
  document.getElementById("agent-raw").value = `MS 0053 – ĐẦY ĐỦ GIẤY TỜ , ĐÓNG VISA LUÔN
CÔNG TY : HẰNG DIỆU (恒耀工業股份有限公司)
Địa điểm: KHU NHÂN ĐỨC , ĐÀI NAM ( 台南市仁德區)
Số Lượng: 5 NAM
Tuổi: 20-35 tuổi , chiều cao: 165 cm trở lên, cân nặng tương đối
Yêu cầu: Không cận thị , có thể lực tốt, chăm chỉ, chịu khó, nhanh nhẹn, phối hợp tốt
Nội dung công việc: Sản xuất các loại ốc vít （cung cấp cho ngành hàng không , điện tử , cơ khí ）lên xuống nguyên liệu , thao tác máy,kiểm tra sản phẩm , đóng gói......và các công việc khác cho chủ sắp xếp.
Lương cơ bản: 30.900 Đài tệ/ tháng + TĂNG CA KHOẢNG 3-4 H
Tăng ca: theo tình hình thực tế công việc và năng lực làm việc , phối hợp tiến độ sản xuất xưởng có nhiều người việt ( HIỆN tăng ca 3 -4 H / NGÀY )
Phí ăn ở : 2500 đài tệ / tháng ( CUNG CẤP 3 BỮA )
Có xe công ty đưa đón đi làm
Hình thức tuyển dụng form + pv line`;
}

function loadSampleNewOrder() {
  const num = Math.floor(200 + Math.random() * 750);
  const snd = document.getElementById("agent-sender-name");
  if (snd && !snd.value.trim()) snd.value = "Chị Hạnh (CTV Đài Nam)";
  document.getElementById("agent-raw").value = `MS 0${num} – ĐƠN MỚI CẬP NHẬT BAY NHANH PHÍ THẤP
CÔNG TY : ĐẠI THÀNH LINH KIỆN NHỰA (大成塑膠工業)
Địa điểm: KHU VĨNH KHANG , ĐÀI NAM (台南市永康區)
Số Lượng: 10 NAM / NỮ (nhận cặp vợ chồng)
Tuổi: 20-40 tuổi , chiều cao: 155 cm trở lên, nhận thấp bé, lấy hình xăm kín
Yêu cầu: Không yêu cầu kinh nghiệm, chăm chỉ, phối hợp tăng ca tốt
Nội dung công việc: Thao tác máy ép nhựa tự động, kiểm tra chất lượng và đóng gói sản phẩm gia dụng.
Lương cơ bản: 29.800 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày
Phí ăn ở : 2.500 đài tệ / tháng (bao ăn 2 bữa) • Phí thấp ưu đãi
Hình thức tuyển dụng: Tuyển Form + PV Line lấy nhanh`;
}

async function submitAgentIngest(forcePublish = false) {
  const raw = document.getElementById("agent-raw").value.trim();
  const status = document.getElementById("agent-status").value;
  const aiDedupOn = document.getElementById("agent-ai-dedup")?.checked !== false;
  const selectedSourceId = document.getElementById("agent-target-source")?.value || "";
  const selectedSource = WATCH_SOURCES_CACHE.find(s => s.id === selectedSourceId);
  const sourceType = selectedSource ? (selectedSource.source_type === "zalo" ? "agent_zalo" : "agent_local") : "web_agent_paste";
  const sourceGroupName = selectedSource ? selectedSource.name : "Đăng trực tiếp trên Web";
  const sourceGroupId = selectedSource ? selectedSource.target : "";
  const sourceSenderName = document.getElementById("agent-sender-name")?.value.trim() || (CURRENT_USER ? CURRENT_USER.name : "");
  const sourceSenderZalo = document.getElementById("agent-sender-zalo")?.value.trim() || "";
  const sourceRef = selectedSource ? `${selectedSource.source_type === "zalo" ? "Zalo:" : "Thư mục:"}${selectedSource.name}` : "Đăng trực tiếp trên Web";
  const box = document.getElementById("agent-result-preview");

  // Batch multi-file upload support
  if (PENDING_UPLOAD_FILES.length > 1 && !raw) {
    let created = 0, updated = 0, dup = 0;
    for (const file of PENDING_UPLOAD_FILES) {
      const parsed = await readBrowserFileToText(file);
      const r = await api("/api/orders/ingest", {
        method: "POST",
        body: JSON.stringify({
          raw_text: parsed.text,
          image_base64: parsed.image_base64,
          image_mime_type: parsed.image_mime_type,
          status,
          source: sourceType,
          source_ref: `${sourceRef}/${file.name}`,
          source_group_name: sourceGroupName,
          source_group_id: sourceGroupId,
          source_sender_name: sourceSenderName,
          source_sender_zalo: sourceSenderZalo,
          force_publish: forcePublish || !aiDedupOn
        })
      });
      if (r.duplicate) dup++;
      else if (r.updated) updated++;
      else created++;
    }
    PENDING_UPLOAD_FILES = [];
    box.innerHTML = `<strong>🤖 Hoàn tất quét ${created + updated + dup} file:</strong> ✅ Đăng mới: <strong>${created}</strong> • ♻️ Cập nhật: <strong>${updated}</strong> • 🛡️ AI chặn trùng đơn cũ: <strong>${dup}</strong>`;
    box.classList.remove("hidden");
    showToast(`Quét file xong: Mới ${created}, AI chặn trùng ${dup}!`);
    await loadOrders();
    await loadAdminData();
    return;
  }

  if (!raw) return showToast("Vui lòng dán nội dung đơn hàng hoặc chọn file Word/PDF/Ảnh trước!");
  try {
    let extraFile = {};
    if (PENDING_UPLOAD_FILES.length === 1) {
      const fInfo = await readBrowserFileToText(PENDING_UPLOAD_FILES[0]);
      extraFile = { image_base64: fInfo.image_base64, image_mime_type: fInfo.image_mime_type };
    }
    const res = await api("/api/orders/ingest", {
      method: "POST",
      body: JSON.stringify({
        raw_text: raw,
        ...extraFile,
        status,
        source: sourceType,
        source_ref: sourceRef,
        source_group_name: sourceGroupName,
        source_group_id: sourceGroupId,
        source_sender_name: sourceSenderName,
        source_sender_zalo: sourceSenderZalo,
        force_publish: forcePublish || !aiDedupOn
      })
    });

    if (res.duplicate) {
      box.innerHTML = `
        <div style="color:#6d28d9;font-weight:800;margin-bottom:4px;">🛡️ AI Agent đã tự động CHẶN ĐƠN TRÙNG LẶP (${esc(res.similarity || 95)}%)</div>
        <div>${esc(res.reason)}</div>
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm" onclick="openDetail('${esc(res.matched_order_id)}')">Xem đơn cũ (${esc(res.matched_order_id)})</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="submitAgentIngest(true)">Vẫn đăng mới (bỏ qua cảnh báo trùng)</button>
        </div>
      `;
      box.classList.remove("hidden");
      showToast(`🛡️ AI chặn đơn trùng: ${res.matched_order_id}`);
      await loadAdminData();
      return;
    }

    const o = res.order;
    box.innerHTML = res.updated
      ? `<strong style="color:var(--sky);">♻️ AI phát hiện đơn cũ có cập nhật mới → Đã cập nhật đơn ${esc(o.id)}:</strong><br>${esc(o.title)} • ${esc(o.region)} (${esc(o.county)}) • Lương CB ${fmtNtd(o.base_salary_ntd)}`
      : `<strong style="color:var(--emerald-dark);">✅ AI xác nhận đơn mới 100% &amp; đã đăng thành công:</strong><br>Mã: <strong>${esc(o.id)}</strong> • ${esc(o.title)} • ${esc(o.region)} (${esc(o.county)}) • Lương CB ${fmtNtd(o.base_salary_ntd)} • Nguồn: <strong>${esc(sourceRef)}</strong>`;
    box.classList.remove("hidden");
    PENDING_UPLOAD_FILES = [];
    showToast(res.updated ? `Đã cập nhật đơn ${o.id}!` : `Đã đăng đơn mới ${o.id} thành công!`);
    await loadOrders();
    await loadAdminData();
  } catch (err) {
    if (err.code === "ZALO_SETUP_REQUIRED") {
      if (err.zalo_setup) ZALO_SETUP = err.zalo_setup;
      closeModal("agent-modal");
      syncZaloStatusUI();
      enforceOfficerZaloSetup(true);
    } else {
      showToast("Lỗi đăng đơn: " + err.message);
    }
  }
}

function openProfileModal() {
  if (!CURRENT_USER) return;
  document.getElementById("pf-name").value = CURRENT_USER.name || "";
  document.getElementById("pf-title").value = CURRENT_USER.title || "";
  document.getElementById("pf-phone").value = CURRENT_USER.phone_raw || "";
  document.getElementById("pf-fb").value = CURRENT_USER.facebook_url || "";
  document.getElementById("pf-regions").value = (CURRENT_USER.regions || []).join(", ");
  document.getElementById("pf-avatar").value = CURRENT_USER.avatar_url || "";
  document.getElementById("pf-bio").value = CURRENT_USER.bio || "";
  openModal("profile-modal");
}

async function saveMyProfile(e) {
  e.preventDefault();
  try {
    const res = await api(`/api/officers/${encodeURIComponent(CURRENT_USER.id)}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: document.getElementById("pf-name").value,
        title: document.getElementById("pf-title").value,
        phone: document.getElementById("pf-phone").value,
        facebook_url: document.getElementById("pf-fb").value,
        regions: document.getElementById("pf-regions").value,
        avatar_url: document.getElementById("pf-avatar").value,
        bio: document.getElementById("pf-bio").value
      })
    });
    CURRENT_USER = res.officer;
    syncAuthUI();
    closeModal("profile-modal");
    await loadOfficers();
    await loadOrders();
    showToast("Đã cập nhật hồ sơ cán bộ!");
  } catch (err) {
    showToast("Lỗi cập nhật: " + err.message);
  }
}

function openCreateOfficerModal() { openModal("create-officer-modal"); }
async function handleCreateOfficer(e) {
  e.preventDefault();
  try {
    await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("co-name").value,
        email: document.getElementById("co-email").value,
        password: document.getElementById("co-pass").value,
        phone: document.getElementById("co-phone").value,
        facebook_url: document.getElementById("co-fb").value,
        regions: document.getElementById("co-regions").value.split(",").map(s => s.trim()).filter(Boolean)
      })
    });
    closeModal("create-officer-modal");
    e.target.reset();
    await loadOfficers();
    showToast("Đã tạo tài khoản cán bộ mới!");
  } catch (err) {
    showToast("Lỗi: " + err.message);
  }
}

// =========================================================================
// MODULE 4: FLOATING AI CHATBOT & VOICE-TO-TEXT (WEB SPEECH API)
// =========================================================================
function toggleChatDrawer() {
  const drawer = document.getElementById("chat-drawer");
  drawer.classList.toggle("hidden");
  if (!drawer.classList.contains("hidden")) {
    document.getElementById("chat-input").focus();
  }
}

function sendChatPreset(text) {
  document.getElementById("chat-input").value = text;
  handleChatSubmit(new Event("submit"));
}

function appendChatBubble(role, htmlContent) {
  const box = document.getElementById("chat-messages");
  const div = document.createElement("div");
  div.className = `msg-bubble ${role === "user" ? "msg-user" : "msg-ai"}`;
  div.innerHTML = htmlContent;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
  return div;
}

function formatSimpleMarkdown(str) {
  return esc(str)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`(.+?)`/g, "<code style='background:#f1f5f9;padding:1px 4px;border-radius:4px;'>$1</code>");
}

let LAST_AI_FILTERS = null;

async function handleChatSubmit(e) {
  e.preventDefault();
  const input = document.getElementById("chat-input");
  const text = input.value.trim();
  if (!text) return;

  input.value = "";
  appendChatBubble("user", esc(text));
  CHAT_HISTORY.push({ role: "user", text });

  const typing = appendChatBubble("assistant", "<em>Đang phân tích hồ sơ &amp; lọc đơn trong SQLite...</em>");

  try {
    const res = await api("/api/chat", {
      method: "POST",
      body: JSON.stringify({ message: text, history: CHAT_HISTORY })
    });
    typing.remove();

    let html = formatSimpleMarkdown(res.reply || "");
    if (res.appliedFilters) {
      LAST_AI_FILTERS = res.appliedFilters;
      html += `<div style="margin-top:8px;"><button class="btn btn-outline btn-sm" onclick="applyFiltersFromAI(LAST_AI_FILTERS)">⚡ Áp dụng bộ lọc này lên màn hình chính</button></div>`;
    }
    if (Array.isArray(res.orders) && res.orders.length > 0) {
      html += res.orders.map(o => {
        const off = o.officer || findOfficer(o.officer_id);
        return `
          <div class="chat-order-mini">
            <div style="display:flex;justify-content:space-between;gap:6px;">
              <strong>${esc(o.id)} • ${esc(o.county)}</strong>
              <span style="color:var(--emerald);font-weight:700;" class="tabular">${fmtNtd(o.base_salary_ntd)}</span>
            </div>
            <div style="margin:3px 0;font-weight:600;">${esc(o.title)}</div>
            <div style="color:var(--text-muted);">Tổng TN: ${Number(o.total_income_min_ntd).toLocaleString("vi-VN")}–${Number(o.total_income_max_ntd).toLocaleString("vi-VN")} NT$ • ${o.age_min}–${o.age_max}t</div>
            <div style="margin-top:6px;display:flex;gap:6px;">
              <button class="btn btn-brand btn-sm" onclick="openOrderFromChat('${esc(o.id)}')">Xem chi tiết</button>
              <button class="btn btn-zalo btn-sm" onclick="openZalo('${esc(off.id)}')">Zalo ${esc(off.name.split(' ').pop())}</button>
            </div>
          </div>
        `;
      }).join("");
    }

    appendChatBubble("assistant", html);
    CHAT_HISTORY.push({ role: "assistant", text: res.reply || "" });
  } catch (err) {
    typing.innerHTML = `<span style="color:#b91c1c;">Lỗi: ${esc(err.message)}</span>`;
  }
}

async function openOrderFromChat(id) {
  let found = ALL_ORDERS_CACHE.find(o => o.id === id);
  if (!found) {
    try {
      const res = await api(`/api/orders/${encodeURIComponent(id)}`);
      if (res.order) {
        ALL_ORDERS_CACHE.push(res.order);
        found = res.order;
      }
    } catch {}
  }
  if (found) openDetail(id);
}

function toggleVoiceInput() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    showToast("Trình duyệt này chưa hỗ trợ Web Speech API (hãy dùng Chrome hoặc Edge trên Windows 11).");
    return;
  }
  const btn = document.getElementById("chat-mic-btn");
  if (IS_LISTENING && VOICE_RECOGNITION) {
    VOICE_RECOGNITION.stop();
    return;
  }
  VOICE_RECOGNITION = new SpeechRec();
  VOICE_RECOGNITION.lang = "vi-VN";
  VOICE_RECOGNITION.interimResults = false;
  VOICE_RECOGNITION.maxAlternatives = 1;

  VOICE_RECOGNITION.onstart = () => {
    IS_LISTENING = true;
    btn.classList.add("listening");
    showToast("Đang lắng nghe giọng nói tiếng Việt...");
  };
  VOICE_RECOGNITION.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript || "";
    if (transcript) {
      document.getElementById("chat-input").value = transcript;
      handleChatSubmit(new Event("submit"));
    }
  };
  VOICE_RECOGNITION.onerror = (ev) => {
    showToast("Không nhận được giọng nói (" + ev.error + "). Hãy kiểm tra quyền Micro.");
  };
  VOICE_RECOGNITION.onend = () => {
    IS_LISTENING = false;
    btn.classList.remove("listening");
  };
  VOICE_RECOGNITION.start();
}

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    ["detail-modal", "login-modal", "agent-modal", "profile-modal", "create-officer-modal", "call-modal"].forEach(closeModal);
    const zonb = document.getElementById("zalo-onboarding-modal");
    if (zonb && !zonb.classList.contains("hidden")) {
      tryCloseZaloOnboardingModal();
    }
  }
});

boot();
