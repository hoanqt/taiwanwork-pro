/** Trang quản trị. Giao diện chỉ ẩn/hiện cho gọn; quyền thật được máy chủ kiểm tra ở từng yêu cầu. */
(() => {
  // Web chính và web hai tab mỗi web có một bộ tệp quản trị giống nhau, khác nhau ở config.js. CFG.luu giữ cho hai nơi đăng nhập riêng.
  const CFG = window.TW_CONFIG || {}, API = String(CFG.apiBase || "").replace(/\/+$/, ""), LUU = CFG.luu || "tw_", BRAND = CFG.webKia && CFG.webKia.url === "/admin.html" ? CFG.ten : "TaiwanWork";
  const NO_SERVER = !API && (location.hostname.endsWith("github.io") || location.protocol === "file:");
  const KEY = `${LUU}phien`;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = { get() { try { return localStorage.getItem(KEY) || ""; } catch { return mem; } }, set(v) { mem = v; try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* trình duyệt chặn lưu */ } } };
  /** Quản trị của web kia. Hai web đăng nhập riêng; Super Admin có tài khoản ở cả hai thì sang thẳng, máy chủ web kia tự kiểm tra rồi mới mở phiên. Người khác tới trang đăng nhập. */
  const KIA = CFG.webKia || null, kiaLink = (label, page = "", cls = "") => (KIA ? `<a${cls ? ` class="${cls}"` : ""} href="${esc(KIA.url)}${page ? `#${page}` : ""}" data-kia>${label}</a>` : "");
  document.addEventListener("click", async e => {
    const a = e.target.closest("a[data-kia]"); if (!a || !me || me.role !== "super_admin" || e.ctrlKey || e.metaKey || a.dataset.dang) return; e.preventDefault(); if (!(await DON.leave({ nav: true }))) return; a.dataset.dang = 1;
    try { const r = await api("POST", "/admin/other-web"); localStorage.setItem(`${KIA.luu}phien`, r.token); location.href = a.href; }
    catch (err) { dialog({ title: `Chưa sang thẳng ${KIA.ten} được`, small: true, body: `<p style="margin:0;">${esc(err.message)}</p>`, foot: `<button type="button" class="btn btn-outline" data-close>Đóng</button><a class="btn btn-brand" href="${esc(a.href)}">Mở trang đăng nhập</a>` }); }
    finally { delete a.dataset.dang; }
  });
  let mem = "", me = null, meta = null, page = "overview", side = "dai_loan", timer = null, seq = 0;

  const nf = n => Number(n || 0).toLocaleString("vi-VN");
  const when = iso => (iso ? new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" }) : "");
  const dur = ms => { if (ms === null || ms === undefined) return ""; const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} giây` : `${Math.floor(s / 60)} phút ${s % 60 ? `${s % 60} giây` : ""}`.trim(); };
  const day = d => (d ? d.split("-").reverse().join("/") : "");
  const may = p => me && me.permissions.includes(p);
  const opt = (v, l, cur) => `<option value="${esc(v)}"${String(v) === String(cur ?? "") ? " selected" : ""}>${esc(l)}</option>`;

  async function api(method, url, body, { raw = false, blob = false } = {}) {
    if (NO_SERVER) throw new Error("Trang này chưa được nối với máy chủ.");
    const t = store.get(); let res;
    try { res = await fetch(API + "/api" + url, { method, headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(raw ? { "Content-Type": "application/octet-stream" } : body ? { "Content-Type": "application/json" } : {}) }, body: raw ? body : body ? JSON.stringify(body) : undefined }); }
    catch { throw new Error("Mất kết nối tới máy chủ. Kiểm tra mạng rồi thử lại."); }
    if (blob && res.ok) return res.blob();
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(d.error || "Máy chủ không phản hồi đúng."); Object.assign(e, { status: res.status, code: d.code, data: d });
      if (res.status === 401 && me) { me = null; store.set(""); stopTimer(); $("#dlg").close(); login("Phiên đăng nhập đã hết hạn hoặc tài khoản bị khóa."); }
      if (d.code === "MUST_CHANGE_PASSWORD") forcePassword();
      if (d.code === "FORBIDDEN" && TK) rights();
      throw e;
    }
    return d;
  }
  /** Web hai tab cấp quyền riêng từng người: đang mở trang mà quyền vừa đổi thì vẽ lại menu theo quyền mới. */
  let asked = 0;
  async function rights() {
    if (!me || Date.now() - asked < 10e3) return; asked = Date.now(); const r = await api("GET", "/auth/me").catch(() => null); if (!r || !me || String(r.user.permissions) === String(me.permissions)) return;
    me = r.user; if (!$("#side")) return; drawSide(); toast("Quyền của anh/chị vừa được Super Admin thay đổi."); if (page !== "me" && !pageOf(page)) { $("#dlg").close(); go(home()); }
  }
  async function download(url, name) { const b = await api("GET", url, null, { blob: true }); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

  let tt; function toast(m) { const e = $("#toast"); e.textContent = m; e.classList.remove("hidden"); clearTimeout(tt); tt = setTimeout(() => e.classList.add("hidden"), 4000); }
  const stopTimer = () => { clearTimeout(timer); timer = null; };

  // ---------- Hộp thoại ----------
  function dialog({ title, body, foot = "", small = false, onSubmit }) {
    const d = $("#dlg"); d.className = small ? "small" : "";
    d.innerHTML = `<form method="dialog" novalidate><div class="dlg-h"><h2>${esc(title)}</h2><button type="button" class="close-x" data-close aria-label="Đóng">×</button></div><div class="dlg-b">${body}<div class="err" role="alert" hidden></div></div>${foot ? `<div class="dlg-f">${foot}</div>` : ""}</form>`;
    const f = $("form", d);
    f.onsubmit = async e => {
      e.preventDefault(); if (!onSubmit) return;
      const btns = $$("button", f); btns.forEach(b => { b.disabled = true; }); $(".err", f).hidden = true;
      try { if ((await onSubmit(f, e.submitter?.value || "")) !== false) d.close(); }
      catch (err) { const x = $(".err", f); x.textContent = err.message; x.hidden = false; x.scrollIntoView({ block: "nearest" }); }
      finally { btns.forEach(b => { b.disabled = false; }); }
    };
    if (!d.open) d.showModal();
    return d;
  }
  $("#dlg").addEventListener("click", e => { if (e.target.closest("[data-close]")) $("#dlg").close(); });
  const confirmBox = (title, text, label, run, extra = "") => dialog({ title, small: true, body: `<p style="margin:0;">${esc(text)}</p>${extra}`, foot: `<button type="button" class="btn btn-outline" data-close>Không</button><button class="btn btn-brand">${esc(label)}</button>`, onSubmit: run });
  const val = (f, n) => { const e = f.elements[n]; return e ? (e.type === "checkbox" ? e.checked : e.value.trim()) : undefined; };

  /** Hộp có sẵn nội dung để chép. Trình duyệt chặn chép tự động thì người dùng vẫn bôi đen được. */
  function copyBox(title, hint, text, after = "") {
    const d = dialog({ title, body: `<p class="muted" style="margin:0 0 8px;">${esc(hint)}</p><textarea class="textarea" rows="6" readonly style="font-family:monospace;font-size:13px;">${esc(text)}</textarea><p><button type="button" class="btn btn-brand" id="cp">Chép</button></p>${after}` });
    $("#cp", d).onclick = async () => { const t = $("textarea", d); t.focus(); t.select(); try { await navigator.clipboard.writeText(text); } catch { document.execCommand("copy"); } toast("Đã chép."); };
  }

  // ---------- Đăng nhập ----------
  const field = (name, label, type = "text", extra = "") => `<div class="f"><label for="i-${name}">${label}</label><input class="input" id="i-${name}" name="${name}" type="${type}" ${extra}></div>`;
  function authForm({ title, sub, fields, button, submit, after = "", note = "" }) {
    stopTimer(); DON.hide({ nav: true }); document.body.classList.remove("mo-menu"); $("#app").innerHTML = `<div class="auth"><div class="panel"><h1>${title}</h1><div class="muted">${sub}</div>${note ? `<div class="warn" style="margin:14px 0 0;">${esc(note)}</div>` : ""}<form>${fields}<div class="err" role="alert" hidden></div><button class="btn btn-brand" style="padding:12px;justify-content:center;">${button}</button></form>${after}</div></div>`;
    const f = $("form");
    f.onsubmit = async e => { e.preventDefault(); const b = $("button", f); b.disabled = true; $(".err", f).hidden = true; try { await submit(f); } catch (err) { const x = $(".err"); if (x) { x.textContent = err.message; x.hidden = false; } } finally { b.disabled = false; } };
    const first = $("input", f); if (first) first.focus();
  }
  async function enter(r) { store.set(r.token); me = r.user; if (me.must_change_password) return forcePassword(); await start(); }
  function login(note = "") {
    authForm({ title: "Đăng nhập quản trị", sub: `${CFG.ten ? `<strong>${esc(CFG.ten)}</strong>. ` : ""}Dùng số điện thoại và mật khẩu do công ty cấp.`, note, button: "Đăng nhập", fields: field("phone", "Số điện thoại", "tel", 'autocomplete="username" required') + field("password", "Mật khẩu", "password", 'autocomplete="current-password" required') + (TWApp.phone() ? `<label class="check"><input type="checkbox" name="remember" ${TWApp.installed() ? "checked" : ""}> <span>Giữ đăng nhập 30 ngày trên điện thoại này</span></label>` : ""),
      submit: async f => { try { await enter(await api("POST", "/auth/login", { phone: val(f, "phone"), password: f.elements.password.value, remember: val(f, "remember") === true, ...(TK ? TK.login(f) : {}) })); } catch (err) { if (TK) TK.askCode(f, err); throw err; } }, after: `<p class="muted" style="margin:16px 0 0;">Chưa có tài khoản? <button class="link" id="to-apply">Đăng ký làm cán bộ</button><br>Quên mật khẩu: nhờ Super Admin đặt lại.</p>` });
    $("#to-apply").onclick = apply;
  }
  function apply() {
    authForm({ title: "Đăng ký làm cán bộ", sub: "Quản trị viên duyệt xong bạn mới đăng nhập được.", button: "Gửi đăng ký", fields: field("name", "Họ và tên") + field("phone", "Số điện thoại có Zalo", "tel") + field("password", "Đặt mật khẩu (từ 10 ký tự, có chữ và số)", "password", 'autocomplete="new-password"') + field("note", "Giới thiệu ngắn"),
      submit: async f => { const r = await api("POST", "/public/applications", { name: val(f, "name"), phone: val(f, "phone"), password: f.elements.password.value, note: val(f, "note") }); login(r.message); }, after: `<p class="muted" style="margin:16px 0 0;"><button class="link" id="to-login">Quay lại đăng nhập</button></p>` });
    $("#to-login").onclick = () => login();
  }
  function setup() {
    authForm({ title: "Thiết lập lần đầu", sub: "Tạo tài khoản Super Admin. Mã thiết lập nằm trong cửa sổ máy chủ hoặc tệp MA-THIET-LAP.txt.", button: "Tạo tài khoản và vào trang quản trị", fields: field("code", "Mã thiết lập (8 số)", "text", 'inputmode="numeric" autocomplete="one-time-code"') + field("name", "Họ và tên") + field("phone", "Số điện thoại", "tel", 'autocomplete="username"') + field("password", "Mật khẩu (từ 10 ký tự, có chữ và số)", "password", 'autocomplete="new-password"') + field("again", "Nhập lại mật khẩu", "password", 'autocomplete="new-password"'),
      submit: async f => { if (f.elements.password.value !== f.elements.again.value) throw new Error("Hai lần nhập mật khẩu không giống nhau."); await enter(await api("POST", "/auth/setup", { code: val(f, "code"), name: val(f, "name"), phone: val(f, "phone"), password: f.elements.password.value })); } });
  }
  function forcePassword() {
    authForm({ title: "Đổi mật khẩu", sub: "Đây là mật khẩu tạm. Hãy đặt mật khẩu của riêng bạn trước khi dùng.", button: "Lưu mật khẩu mới", fields: field("current", "Mật khẩu hiện tại", "password", 'autocomplete="current-password"') + field("next", "Mật khẩu mới (từ 10 ký tự, có chữ và số)", "password", 'autocomplete="new-password"'),
      submit: async f => { await api("POST", "/auth/password", { current: f.elements.current.value, next: f.elements.next.value }); me = (await api("GET", "/auth/me")).user; await start(); } });
  }

  // ---------- Khung trang ----------
  // Mục thứ tư: trang thuộc bên nào. "hai_ben" là trang dùng chung, số liệu trong đó vẫn theo bên đang chọn. Mục cuối: nằm trong nhóm nào của menu.
  const PAGES = [
    ["overview", "Tổng quan", "orders.view", "dai_loan", "don"], ["euoverview", "Tổng quan", "orders.view", "chau_au", "don"], ["scan", "Lấy đơn", "orders.view", "dai_loan", "don"], ["euintake", "Lấy đơn", "orders.view", "chau_au", "don"],
    ["orders", "Đơn hàng", "orders.view", "dai_loan", "don"], ["euorders", "Đơn hàng", "orders.view", "chau_au", "don"], ["sources", "Nguồn đơn", "orders.view", "dai_loan", "don"], ["eusources", "Nguồn đơn", "orders.view", "chau_au", "don"], ["eufees", "Quy trình đóng phí", "fees.view", "chau_au", "don"], ...(window.TWSoiDon ? [["tracuu", "Tìm đơn, khớp hồ sơ", "orders.view", "hai_ben", "don"]] : []),
    ...(window.TWChamSoc ? [["viec", "Việc hôm nay", "leads.own", "hai_ben", "khach"]] : []), ["leads", "Khách hàng", "leads.own", "hai_ben", "khach"], ...(window.TWChamSoc ? [["phieu", "Phiếu hỗ trợ", "leads.own", "hai_ben", "khach"]] : []), ...(window.TWHoSo ? [["hoso", "Hồ sơ người lao động", "leads.own", "hai_ben", "khach"]] : []), ["insight", "Khách hỏi gì", "insight.view", "dai_loan", "khach"], ...(window.TWLuotXem ? [["luotxem", "Lượt xem, liên hệ", "insight.view", "hai_ben", "khach"]] : []), ["assistant", "Trợ lý AI", "orders.view", "hai_ben", "khach"],
    ["users", "Tài khoản", "users.manage", "hai_ben", "quantri"], ["orphans", "Giao người phụ trách", "lock.manage", "hai_ben", "quantri"], ["settings", "Cài đặt", "settings.manage", "hai_ben", "quantri"], ...(window.TWBaiDang ? [["khomau", "Mẫu bài đăng, ảnh", "settings.manage", "hai_ben", "quantri"]] : []), ["audit", "Nhật ký", "audit.view", "hai_ben", "quantri"]
  ], PARTS = { don: "Đơn hàng", khach: "Khách hàng", quantri: "Quản trị" };
  /** Trang cũ đã gộp vào trang khác: địa chỉ người dùng đã lưu và lời nhắc của máy chủ vẫn mở đúng chỗ. */
  const MOVED = { groups: "sources", eugroups: "eusources" }, moved = id => (id === "zalo" ? (side === "chau_au" ? "euintake" : "scan") : MOVED[id] || id);
  const SIDE_KEY = `${LUU}ben`, mySides = () => me.markets || ["dai_loan"], pageOf = id => PAGES.find(p => p[0] === moved(id) && may(p[2]) && (p[0] !== "orphans" || meta.lock) && (p[3] === "hai_ben" || mySides().includes(p[3])));
  /** Trang mở đầu tiên. Người không xem đơn (cán bộ chăm sóc, quản trị web) thì vào thẳng trang việc của mình. */
  const home = () => { const first = side === "chau_au" ? "euoverview" : "overview"; return pageOf(first) ? first : ["viec", "leads", "settings", ...PAGES.map(p => p[0])].find(pageOf) || "me"; }, officersHere = () => meta.officers.filter(u => !u.market || u.market === "all" || u.market === side);
  /** Đổi bên đang làm việc. Chỉ người thấy cả hai bên mới có nút này; máy chủ vẫn kiểm tra quyền ở từng yêu cầu. */
  function setSide(s, open = home) { if (!mySides().includes(s)) return; side = s; try { localStorage.setItem(SIDE_KEY, s); } catch { /* máy chặn lưu */ } leadsState = { status: "todo", officer: "", q: "", page: 1 }; drawSide(); watchLeads(); return go(open()); }
  async function start() {
    meta = await api("GET", "/admin/meta"); let saved = ""; try { saved = localStorage.getItem(SIDE_KEY); } catch { /* máy chặn lưu */ }
    side = mySides().includes(saved) ? saved : mySides()[0] || "dai_loan";
    $("#app").innerHTML = '<div class="shell"><header class="top"></header><nav class="side" id="side" aria-label="Quản trị"></nav><main class="main" id="main"></main><nav class="bot" aria-label="Mục chính"></nav></div>'; drawSide();
    $(".shell").addEventListener("click", async e => {
      if (e.target.closest("#main")) return; const b = e.target.closest("[data-page]"), s = e.target.closest("[data-side]"); if (e.target.closest("[data-menu]")) return openMenu(!document.body.classList.contains("mo-menu"));
      if ((b || s) && !(await DON.leave({ nav: true }))) return; if (b || s) openMenu(false); if (b) return go(b.dataset.page); if (s) return s.dataset.side === side ? undefined : setSide(s.dataset.side);
      if (e.target.closest("#out")) { if (CS) await CS.bye(); try { await api("POST", "/auth/logout"); } catch { /* vẫn thoát */ } me = null; store.set(""); login(); }
    });
    if (TK) TK.hello(); await openHash(); watchLeads();
  }
  /** Trên điện thoại: menu đầy đủ mở từ nút Thêm ở thanh dưới. */
  const openMenu = on => { document.body.classList.toggle("mo-menu", on); $(".bot [data-menu]")?.setAttribute("aria-expanded", on); if (on) $("#side").scrollTop = 0; };
  function drawSide() {
    const names = meta.markets || {}, two = mySides().length > 1, mine = PAGES.filter(p => pageOf(p[0]) && ["hai_ben", side].includes(p[3])), count = id => `<span class="count hidden" data-count="${id}"></span>`, ic = d => DON.icon(d, 22);
    const sides = two ? `<div class="side-two" role="group" aria-label="Bên đang làm việc">${mySides().map(s => `<button data-side="${s}" aria-pressed="${s === side}">${esc(names[s])}</button>`).join("")}</div>` : "";
    $(".top").innerHTML = `<strong>${esc(BRAND)}</strong>${sides || `<span>${meta.markets ? `Bên ${esc(names[side])}` : esc(CFG.ten || "")}</span>`}`;
    $(".side").innerHTML = `<div class="side-brand">TaiwanWork<small>${esc(CFG.ten || "")}${meta.markets && !two ? `, bên ${esc(names[side])}` : ""}</small></div>${sides}<div class="side-list">${Object.entries(PARTS).map(([k, l]) => [l, mine.filter(p => p[4] === k)]).filter(x => x[1].length).map(([l, list]) => `<div class="side-g"><span>${l}</span>${list.map(([id, name]) => `<button data-page="${id}">${name}${count(id)}</button>`).join("")}</div>`).join("")}<div class="side-foot"><div><strong>${esc(me.name)}</strong><br>${esc(me.role_name)}</div><button data-page="me">Tài khoản của tôi</button>${KIA ? kiaLink(`Sang quản trị ${esc(KIA.ten)}`) : ""}<button id="out">Đăng xuất</button></div></div>`;
    const ICON = { overview: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', scan: '<path d="M12 3v11m0 0l-4-4m4 4l4-4M4 16v4h16v-4"/>', orders: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', leads: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/>', sources: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="12" r="2.5"/><path d="M8.3 7.2l7.4 3.7M8.3 16.8l7.4-3.7"/>', viec: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4M16 3v4M8 14l3 3 5-6"/>', phieu: '<path d="M4 5h16v11H9l-5 4zM8 9h8M8 12h5"/>' }, KEY = { euoverview: "overview", euintake: "scan", euorders: "orders", eusources: "sources" };
    const main = mine.filter(p => ICON[KEY[p[0]] || p[0]]).filter((p, _i, a) => (KEY[p[0]] || p[0]) !== "sources" || !a.some(x => x[0] === "leads")).filter((p, _i, a) => !["viec", "phieu"].includes(p[0]) || !a.some(x => (KEY[x[0]] || x[0]) === "orders")); // người xem đơn thì vào Việc hôm nay từ Tổng quan, thanh dưới giữ năm ô
    $(".bot").innerHTML = `${main.map(([id, name]) => `<button data-page="${id}">${ic(ICON[KEY[id] || id])}<span>${name}</span>${count(id)}</button>`).join("")}<button data-menu aria-expanded="false" aria-controls="side">${ic('<path d="M4 7h16M4 12h16M4 17h16"/>')}<span>Thêm</span></button>`;
  }
  /** Đang mở trang quản trị mà có khách mới để lại số thì báo ngay, không phải bấm tải lại. */
  let leadT = null, leadSeen = null, feeSeen = null;
  function watchLeads() {
    if (PH) PH.watch(); if (CS) CS.watch(); clearInterval(leadT); leadSeen = feeSeen = null; const at = side; if (!may("leads.own") && at !== "chau_au") return;
    const look = async () => {
      if (!me || document.hidden) return; const c = may("leads.own") ? await api("GET", `/admin/leads/count?market=${at}`).catch(() => null) : null; if (!me || side !== at) return;
      if (c) { badge("leads", c.todo); if (leadSeen !== null && c.todo > leadSeen) toast("Có khách mới cần gọi. Mở mục Khách hàng."); leadSeen = c.todo; }
      if (at !== "chau_au" || !may("fees.view")) return; const n = await AU.unread().catch(() => null); if (n === null || !me || side !== at) return;
      badge("eufees", n); if (feeSeen !== null && n > feeSeen && page !== "eufees") toast("Quy trình đóng phí vừa cập nhật. Mở mục Quy trình đóng phí để đọc."); feeSeen = n;
    };
    look(); leadT = setInterval(look, 60e3);
  }
  /** Mở đúng trang theo địa chỉ. Lối tắt của app: #dan-tin mở ô dán tin, #chia-se mở những gì vừa được chia sẻ từ Zalo (sw.js giữ, nap-don.js hiện). */
  async function openHash() {
    const h = location.hash.slice(1), at = may("orders.create") && { "dan-tin": "dan", "chia-se": "chia" }[h], p = pageOf(h);
    if (p && p[3] !== "hai_ben" && p[3] !== side) return setSide(p[3], () => h);
    if (at) return go(DON.SIDES[side].intake, { tab: at }); await go(h === "me" || p ? h : home());
  }
  addEventListener("hashchange", async () => { if (TK && TK.link()) return; if (me && $("#main") && (await DON.leave({ nav: true }))) openHash(); });
  // ---------- Cài lên điện thoại ----------
  const LATER = `${LUU}cai_sau`, APP = $('meta[name="apple-mobile-web-app-title"]').content;
  const installPanel = always => { let later = ""; try { later = localStorage.getItem(LATER); } catch { /* máy chặn lưu */ } return !TWApp.phone() || TWApp.installed() || TWApp.done || (later && !always) ? "" : `<div class="panel ins"><img src="./ql-192.png" width="52" height="52" alt=""><div class="grow"><strong>Cài app ${esc(APP)}</strong><div class="muted">Mở nhanh từ màn hình điện thoại, lấy đơn và duyệt đơn ngay trong app.</div></div><div class="row"><button class="btn btn-brand" data-act="ins">Cài app</button>${always ? "" : '<button class="btn btn-outline" data-act="inslater">Để sau</button>'}</div></div>`; };
  const installActs = { ins: async () => { const r = await TWApp.install(); if (r === "xong") { toast("Đang cài. Mở app từ màn hình điện thoại."); $(".ins")?.remove(); } else if (r !== "thoi") dialog({ title: `Cài app ${APP}`, small: true, body: r, foot: '<button type="button" class="btn btn-brand" data-close>Đã hiểu</button>' }); }, inslater: () => { try { localStorage.setItem(LATER, "1"); } catch { /* máy chặn lưu */ } $(".ins")?.remove(); } };
  async function go(p, arg) {
    stopTimer(); if (p === "zalo") arg = { tab: "zalo", ...arg }; p = moved(p); if (page !== p) scrollTo({ top: 0, behavior: "instant" }); page = p; const my = ++seq; history.replaceState(null, "", "#" + p);
    $$(".side [data-page], .bot [data-page]").forEach(b => (b.dataset.page === p ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"))); $(".bot [data-menu]")?.classList.toggle("on", !$(`.bot [data-page="${p}"]`));
    const m = $("#main"); m.onclick = m.onchange = m.oninput = m.onsubmit = null; m.innerHTML = '<p class="muted">Đang tải...</p>';
    try { await VIEW[p](m, arg, () => my === seq); } catch (err) { if (my === seq && me) { m.innerHTML = `<div class="warn bad"><span>${esc(err.message)}</span><button class="btn btn-outline btn-sm" id="retry">Thử lại</button></div>`; $("#retry").onclick = () => go(p, arg); } }
  }
  // App mở lại sau lúc nghỉ lâu: lấy lại số liệu của trang đang xem. Trang Lấy đơn thì tự theo dõi, không tải lại.
  TWApp.busy = () => !me || $("#dlg").open || DON.busy() || ["scan", "euintake", "assistant"].includes(page) || NAP.busy() || !!(CS && CS.busy()) || !!(BD && BD.busy()) || !!(T.HS && T.HS.busy());
  TWApp.refresh = () => { if ($("#main") && ["overview", "euoverview", "euorders", "eufees", "viec", "leads", "phieu", "insight", "orders", "sources", "eusources"].includes(page)) go(page); };
  const badge = (id, n) => { $$(`[data-count="${id}"]`).forEach(e => { e.textContent = n > 99 ? "99+" : n; e.classList.toggle("hidden", !n); }); };
  const act = (m, map) => { m.onclick = async e => { const b = e.target.closest("[data-act]"); if (!b || b.disabled) return; const fn = map[b.dataset.act]; if (!fn) return; b.disabled = true; try { await fn(b.dataset, b); } catch (err) { toast(err.message); } finally { b.disabled = false; } }; };
  const S = { running: "Đang quét", done: "Hoàn tất", cancelled: "Đã hủy", error: "Lỗi", interrupted: "Bị ngắt", partial: "Thiếu một phần", skipped: "Bỏ qua", waiting: "Chờ", fetching: "Đang tải tin", fetched: "Đã tải tin", processing: "Đang đọc đơn", published: "Đang đăng", pending: "Chờ duyệt", closed: "Hết hạn", archived: "Lưu trữ", active: "Đang dùng", paused: "Tạm dừng", locked: "Đã khóa" };
  const st = (s, label) => `<span class="pill-s s-${esc(s)}">${esc(label || S[s] || s)}</span>`;

  const machinePanel = s => `<div class="panel"><h2>Máy đang chạy web</h2><p style="margin:0 0 6px;"><strong>${esc(s.machine)}</strong>, chạy từ ${when(s.started_at)}${s.version ? `, bản <code>${esc(s.version)}</code>` : ""}.</p>
    <p class="muted">${s.auto_update ? "Bản sửa trên GitHub tự lên web sau vài phút." : "Máy này chưa tự lấy bản sửa từ GitHub."} ${s.offsite_at ? `Dữ liệu được chép về máy tính lần gần nhất ${when(s.offsite_at)}.` : "Dữ liệu chưa được chép về máy tính lần nào."}${s.offsite_files ? (s.offsite_files.at ? ` Ảnh, tệp gốc của đơn: đã chép ${nf(s.offsite_files.n)} tệp${s.offsite_files.left ? `, còn ${nf(s.offsite_files.left)} tệp chép tiếp` : ""}, lần gần nhất ${when(s.offsite_files.at)}.` : " Ảnh, tệp gốc của đơn chưa được chép về máy tính lần nào.") : ""}${s.free_disk_mb !== null ? ` Ổ đĩa còn ${nf(s.free_disk_mb)} MB.` : ""}</p>${s.updates.length ? `<p class="muted">${s.updates.map(esc).join("<br>")}</p>` : ""}
    ${API ? `<p class="muted">Web này chạy cùng máy với web chính. Chuyển sang máy khác thì làm ở quản trị web chính, cả hai web đi cùng nhau.</p>` : ""}<div class="row"><button class="btn btn-outline" data-act="slog">Chép nhật ký gửi Claude</button>${s.can_move ? '<button class="btn btn-outline" data-act="move">Chuyển web sang điện thoại Android</button>' : ""}</div></div>`;
  function moveBox() {
    dialog({ title: "Chuyển web sang điện thoại Android", small: true, foot: '<button class="btn btn-brand">Tạo lệnh chuyển</button>',
      body: `<p style="margin:0;">Mở trang này <strong>trên chính điện thoại sẽ giữ web</strong>. Điện thoại đã cài ứng dụng Termux.</p>${field("password", "Nhập lại mật khẩu của anh/chị", "password", 'autocomplete="current-password" required')}<p class="muted" style="margin:0;">Web ở máy cũ chỉ dừng khi điện thoại đã mở thử được. Điện thoại không lên được web thì máy cũ tự chạy lại sau khoảng 10 phút.</p>`,
      onSubmit: async f => {
        const r = await api("POST", "/admin/move", { password: f.elements.password.value }), web = r.origin || location.origin;
        copyBox("Lệnh chuyển web", "Chép dòng này, mở Termux, giữ ngón tay trên màn hình đen, chọn Paste rồi bấm Enter. Dùng được 30 phút. Không gửi cho ai: ai có dòng này lấy được toàn bộ dữ liệu.", `curl -fsSL https://raw.githubusercontent.com/hoanqt/taiwanwork-pro/claude/he-thong-that/scripts/dien-thoai/cai-dat.sh | bash -s -- ${web} ${r.code}`, '<p class="muted">Không đóng Termux cho đến khi hiện chữ XONG.</p>');
        return false;
      } });
  }

  // ---------- Khóa nguồn đơn theo cán bộ, chỉ web hai tab ----------
  const left = r => r.sides.filter(s => s.total || s.groups.length).map(s => `bên ${s.name} còn ${nf(s.total)} đơn và ${nf(s.groups.length)} nhóm Zalo`).join(", ");
  /** Khung khóa: đầu trang Tổng quan và Cài đặt, chỉ Super Admin của web hai tab thấy. Đang tắt thì nổi hẳn lên, đang bật thì thu gọn. */
  const lockInfo = () => (meta.lock && may("lock.manage") ? api("GET", "/admin/orphans").catch(() => null) : null);
  const lockTop = r => (r ? `<section class="kn ${r.on ? "on" : "off"}" aria-labelledby="kn-t"><span class="kn-i">${DON.icon(`<rect x="5" y="11" width="14" height="9" rx="2"/><path d="${r.on ? "M8 11V8a4 4 0 0 1 8 0v3" : "M8 11V7a4 4 0 0 1 7.6-1.7"}"/>`, 26)}</span>
    <div class="kn-c"><h2 id="kn-t">Khóa nguồn đơn <span class="kn-s">${r.on ? "Đang bật" : "Đang tắt"}</span></h2><p>${r.on ? "Mỗi cán bộ chỉ xem được nguồn của đơn mình phụ trách." : "Cán bộ cùng bên đang xem được nhóm Zalo, người gửi, tin gốc và phí nội bộ của nhau."}</p></div>
    <button class="btn ${r.on ? "btn-outline" : "btn-brand"} kn-b" data-act="khoa">${r.on ? "Tắt khóa" : "Bật khóa"}</button>
    <div class="kn-m">${r.limited ? "" : `<p><strong>Khóa chưa che được ai:</strong> mọi tài khoản đều xem được hết nguồn. <button class="link" data-act="tk">Mở Tài khoản để hạ vai trò</button></p>`}${left(r) ? `<p>Chưa có người phụ trách: ${esc(left(r))}. <button class="link" data-act="giao">Giao người phụ trách</button></p>` : ""}
      <details><summary>Khóa này che những gì, ai vẫn xem được hết</summary><p>Che nhóm Zalo, người gửi, tin gốc, tệp gốc, phí nội bộ của đơn người khác. Phần tuyển dụng và mã đơn vẫn thấy. Trang khách không đổi.</p><p>Xem được mọi nguồn: ${esc(r.open.join(", "))}.${r.limited ? ` ${nf(r.limited)} người còn lại chỉ xem nguồn đơn của mình${r.on ? "" : " khi bật khóa"}.` : ""}</p></details></div></section>` : "");
  const lockActs = r => ({ khoa: () => lockBox(r), giao: () => go("orphans"), tk: () => go("users") });
  const lockBox = r => confirmBox(r.on ? "Tắt khóa nguồn đơn?" : "Bật khóa nguồn đơn?", r.on ? "Cán bộ sẽ lại xem được nguồn đơn của nhau." : `Có tác dụng ngay với mọi cán bộ, kể cả người đang đăng nhập. ${left(r) ? `Chưa có người phụ trách: ${left(r)}. Nguồn của các đơn này chỉ Super Admin và người được cấp quyền xem được.` : "Mọi đơn đã có người phụ trách."} Tắt lại được bất cứ lúc nào.`, r.on ? "Tắt khóa" : "Bật khóa", async () => { await api("PATCH", "/admin/settings", { source_lock: !r.on }); meta = await api("GET", "/admin/meta"); toast(r.on ? "Đã tắt khóa nguồn đơn." : "Đã bật khóa nguồn đơn."); go(page); });

  const NAMES = { title: "Tên đơn", company_name: "Nhà máy", region: "Khu vực", county: "Huyện", industry: "Ngành", gender: "Giới tính", total_slots: "Số lượng", age_min: "Tuổi từ", age_max: "Tuổi đến", base_salary_ntd: "Lương cơ bản", fee_text: "Phí báo khách", fee_internal: "Phí nội bộ", source_name: "Nguồn đơn", source_officer: "Người đăng tin", location_detail: "Địa điểm chi tiết", contract_text: "Hợp đồng", interview_date: "Ngày phỏng vấn", housing_text: "Ăn ở", overtime_text: "Tăng ca", deadline: "Hạn nộp", summary: "Công việc", supplier: "Đơn vị tuyển", salary_assumed: "Lương tạm ghi", urgent: "Tuyển gấp", fast_visa: "Bay nhanh", accepts_tattoo: "Nhận hình xăm", accepts_short: "Nhận người thấp bé", couple_friendly: "Nhận vợ chồng", accepts_returnee: "Nhận người đi về", experience_required: "Yêu cầu kinh nghiệm", approval_no: "Số phiếu chấp thuận", requirements: "Yêu cầu", officer_id: "Cán bộ phụ trách", status: "Trạng thái", role: "Vai trò", market: "Bên làm việc", see_sources: "Xem nguồn mọi đơn", see_personal: "Xem dữ liệu cá nhân của khách", source_lock: "Khóa nguồn đơn theo cán bộ", own_perms: "Quyền riêng" };
  /** Các ô có, không được lưu bằng số 0, 1. */
  const YESNO = ["see_sources", "see_personal", "source_lock", "salary_assumed", "urgent", "fast_visa", "accepts_tattoo", "accepts_short", "couple_friendly", "accepts_returnee", "experience_required"], WORDS = { company: "Công ty", other: "Đơn vị khác" };
  // ---------- Khách hàng ----------
  const dayOf = iso => when(iso).split(" ").pop();
  const callLinks = p => `<a class="btn btn-call btn-sm" href="tel:${esc(p)}">Gọi</a><a class="btn btn-zalo btn-sm" href="https://zalo.me/${esc(p.replace("+", ""))}" target="_blank" rel="noopener">Zalo</a>`;
  async function openLead(id) {
    if (CS) return CS.open(id); // web hai tab: thêm mẫu câu, bình luận nội bộ, phiếu hỗ trợ, nhắc việc
    const { lead: l } = await api("GET", `/admin/leads/${id}`), all = may("leads.all"), local = t => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
    const steps = Object.entries({ called: "Đã gọi", appointment: "Hẹn gọi lại", applied: "Nộp hồ sơ", passed: "Trúng tuyển", stopped: "Dừng" });
    const save = async patch => { await api("PATCH", `/admin/leads/${id}`, { ...patch, version: l.version }); toast("Đã lưu."); go(page); };
    dialog({ title: `Khách #${l.id}`, body: `<div class="lead-call"><div class="grow"><strong>${esc(l.name)}</strong> ${st(l.status, l.status_name)}${l.late ? ` ${st("late", "Quá giờ")}` : ""}<br><b>${esc(l.phone)}</b></div>${l.phone ? callLinks(l.phone) : ""}</div>
      <dl class="origin">${[["Đơn quan tâm", l.order_id ? `<a href="${l.market === "chau_au" ? "/hai-ben/chau-au" : API}/don/${l.order_id}" target="_blank" rel="noopener">${esc(l.order_title)}</a>` : "Chưa chọn đơn"], ["Muốn được gọi", esc(l.call_slot)], ...(l.due_at ? [[l.status === "appointment" ? "Hẹn lúc" : "Gọi trước", when(l.due_at)]] : []), ["Đến từ", `${esc(l.source_name)}, ${when(l.created_at)}`], ["Phụ trách", esc(l.officer_name || "Chưa chia")], ["Nhận tin đơn mới", l.want_news ? "Có" : "Không"], ...(l.erased ? [] : [["Tự xóa ngày", `${dayOf(l.delete_at)}, nếu không có liên hệ mới`]])].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
      ${l.erased ? '<p class="muted">Thông tin của khách này đã được xóa.</p>' : `<fieldset class="steps"><legend>Kết quả</legend>${steps.map(([k, n]) => `<label><input type="radio" name="status" value="${k}" ${k === l.status ? "checked" : ""}><span>${n}</span></label>`).join("")}</fieldset>
      <div class="f" id="l-when" ${l.status === "appointment" ? "" : "hidden"}><label for="l-at">Hẹn gọi lại lúc</label><input class="input" type="datetime-local" id="l-at" name="at" value="${l.status === "appointment" && l.due_at ? local(l.due_at) : ""}"></div>
      <div class="f"><label for="l-note">Ghi chú cuộc gọi</label><textarea class="textarea" id="l-note" name="note" rows="3" maxlength="1000" placeholder="Ví dụ: đã đi Đài Loan 3 năm, muốn làm gần Đài Trung"></textarea></div>
      ${all ? `<div class="f"><label for="l-of">Người phụ trách</label><select class="select" id="l-of" name="officer">${opt("", "Chưa chia", l.officer_id || "")}${meta.officers.filter(u => u.care && (!u.market || u.market === "all" || u.market === l.market)).map(u => opt(u.id, u.name, l.officer_id || "")).join("")}</select></div>` : ""}`}
      <details><summary><strong>Đã chăm sóc</strong> <span class="muted">(${l.events.length} lần ghi)</span></summary><ul class="lead-log">${l.events.map(e => `<li><span class="muted">${when(e.at)} • ${esc(e.user_name)}</span><br>${esc(e.text || (l.erased ? "(đã xóa)" : ""))}</li>`).join("")}</ul></details>
      <details><summary><strong>Khách đã đồng ý</strong></summary><p class="muted">${when(l.consent_at)}: “${esc(l.consent_text)}”</p>${!l.erased && l.want_news ? '<button type="button" class="link" id="l-nonews">Khách không muốn nhận tin đơn mới nữa</button>' : ""}${all && !l.erased ? '<br><button type="button" class="link" id="l-erase">Khách yêu cầu xóa thông tin</button>' : ""}</details>`,
      foot: l.erased ? '<button type="button" class="btn btn-outline" data-close>Đóng</button>' : `${["new", "appointment", "called"].includes(l.status) ? '<button class="btn btn-outline" value="miss">Gọi chưa được</button>' : ""}<button class="btn btn-brand" value="save">Lưu</button>`,
      onSubmit: async (f, how) => {
        const note = val(f, "note"), officer = f.elements.officer, moved = officer && officer.value !== (l.officer_id || "") ? { officer_id: officer.value || null } : {};
        if (how === "miss") return save({ no_answer: true, note, ...moved });
        const s = f.elements.status.value, at = f.elements.at.value, step = s && (s !== l.status || s === "appointment") ? { status: s, ...(s === "appointment" ? { next_call_at: at ? new Date(at).toISOString() : "" } : {}) } : {};
        if (!step.status && !note && !("officer_id" in moved)) throw new Error("Hãy chọn kết quả hoặc ghi chú trước khi lưu.");
        return save({ ...step, note, ...moved });
      } });
    $("#dlg form").onchange = e => { if (e.target.name === "status") $("#l-when").hidden = e.target.value !== "appointment"; };
    if ($("#l-nonews")) $("#l-nonews").onclick = async () => { try { await save({ want_news: false }); $("#dlg").close(); } catch (err) { toast(err.message); } };
    if ($("#l-erase")) $("#l-erase").onclick = () => confirmBox("Xóa thông tin khách này?", "Tên, số điện thoại và mọi ghi chú bị xóa hẳn, không khôi phục được. Chỉ làm khi chính khách yêu cầu.", "Xóa hẳn", async () => { await api("DELETE", `/admin/leads/${id}`); toast("Đã xóa thông tin khách."); go(page); });
  }

  let leadsState = { status: "todo", officer: "", q: "", page: 1 }, insightDays = 7;
  const VIEW = {
    async overview(m, _a, ok) {
      const [o, khoa, hoi, viec] = await Promise.all([api("GET", "/admin/overview"), lockInfo(), PH && PH.load(), CS && CS.load()]); if (!ok()) return;
      badge("orders", o.orders.pending); badge("users", o.applications || 0); if (o.leads) badge("leads", o.leads.todo);
      m.innerHTML = `${khoa ? "" : installPanel()}<div class="head"><h1>Tổng quan</h1>${may("orders.create") ? '<button class="btn btn-brand" data-act="nap">Lấy đơn mới</button>' : ""}</div>${lockTop(khoa)}${khoa ? installPanel() : ""}${CS ? CS.card(viec) : ""}${PH ? PH.panel(hoi, true) : ""}${DON.board(o.orders, o.leads)}
        ${o.warnings.map(w => `<div class="warn"><span>${esc(w.text)}</span>${pageOf(w.page) ? `<button class="btn btn-outline btn-sm" data-act="to" data-p="${w.page}">Xử lý</button>` : ""}</div>`).join("")}
        ${PH ? PH.panel(hoi, false) : ""}${DD ? DD.panel(o.info) : ""}<details class="panel"><summary>Lần lấy đơn từ nhóm Zalo gần nhất${o.last_scan ? `: ${when(o.last_scan.started_at)}, ${nf(o.last_scan.total.found)} đơn` : ": chưa có"}</summary>${o.last_scan ? `<p class="muted">${st(o.last_scan.status)} ${esc(o.last_scan.user_name)}${o.last_scan.duration_ms !== null ? ` • ${dur(o.last_scan.duration_ms)}` : ""} • ${nf(o.groups)} nhóm đang dùng</p>${NZ.scanTable(o.last_scan)}` : ""}</details>${AU.sidesTable(o.sides)}
        <p class="muted">Tự động đăng: <strong>${o.auto_publish ? "bật" : "tắt"}</strong>. Tự lấy đơn từ nhóm Zalo: <strong>${o.zalo_auto ? "bật" : "tắt"}</strong>. Trợ lý: <strong>${o.agent_ai ? "có dùng AI" : "trả lời theo luật, không cần khóa AI"}</strong>.</p>`;
      act(m, { ...installActs, ...lockActs(khoa), ...(PH ? PH.acts(hoi, () => go("overview")) : {}), ...(DD ? DD.acts() : {}), ...(CS ? CS.cardActs : {}), ...DON.boardActs(() => go("overview")), to: d => go(d.p), side: d => setSide(d.s), items: NZ.showItems }); await DON.boardGaps(ok);
    },

    async insight(m, arg, ok) {
      if (arg) insightDays = arg.days; const r = await api("GET", `/admin/insight?days=${insightDays}`); if (!ok()) return;
      const wait = r.suggestions.filter(s => s.status === "new"), doing = r.suggestions.filter(s => s.status === "approved"), past = r.suggestions.filter(s => ["done", "dismissed"].includes(s.status)), can = r.can_decide;
      badge("insight", can ? wait.length : 0);
      const pct = v => (v === null ? "chưa có" : `${v}%`), rows = list => (list.length ? `<ul class="plain">${list.map(x => `<li><span>${esc(x.title || x.name)}</span><b>${nf(x.total)}</b></li>`).join("")}</ul>` : '<p class="muted">Chưa có.</p>');
      const PILL = { new: "pending", approved: "called", done: "published", dismissed: "archived" };
      const buttons = s => (s.status === "new" ? `<button class="btn btn-brand" value="approve">${s.kind === "answer" ? "Duyệt cho trợ lý dùng" : "Duyệt"}</button><button class="btn btn-outline" value="dismiss">Bỏ qua</button>` : s.status === "approved" ? '<button class="btn btn-brand" value="done">Đã làm xong</button><button class="btn btn-outline" value="dismiss">Thôi không làm</button>' : '<button class="link" value="reopen">Mở lại</button>');
      const answerBox = s => `${s.current ? `<p class="muted">Trợ lý đang nói: “${esc(s.current)}”</p>` : ""}${can ? `<details ${s.draft ? "open" : ""}><summary>Viết câu trả lời</summary><label for="idea-${s.id}">Câu trả lời của công ty${s.draft ? " (Claude viết nháp, anh/chị đọc kỹ và sửa trước khi duyệt)" : ""}</label><textarea class="textarea" id="idea-${s.id}" name="text" rows="4" maxlength="1500" placeholder="Viết như đang nói với người lao động, ngắn và rõ.">${esc(s.draft)}</textarea></details>` : s.draft ? `<p>“${esc(s.draft)}”</p>` : ""}`;
      const idea = s => `<form class="idea" data-id="${s.id}"><div class="row">${st(PILL[s.status], s.status_name)}<span class="muted">${esc(s.kind_name)} • ${s.origin === "claude" ? "Claude đề xuất" : "Web tự rút ra"}</span></div><h3>${esc(s.title)}</h3><p>${esc(s.detail)}</p>
        ${s.source_url ? `<p class="muted">Nguồn: <a href="${esc(s.source_url)}" target="_blank" rel="noopener noreferrer">${esc(s.source_url)}</a></p>` : ""}${s.kind === "answer" && s.status === "new" ? answerBox(s) : ""}
        ${can ? `<div class="err" role="alert" hidden></div><div class="row">${buttons(s)}</div>` : ""}</form>`;
      const table = (heads, body) => `<div class="tablewrap"><table class="t stack"><thead><tr>${heads.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body.map(([name, ...cells]) => `<tr><td class="name"><strong>${esc(name)}</strong></td>${cells.map((c, i) => `<td data-l="${heads[i + 1]}">${nf(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      m.innerHTML = `<div class="head"><h1>Khách hỏi gì</h1></div>
        ${r.saving ? "" : `<div class="warn"><span>Phần lưu câu hỏi đang tắt nên không có số liệu mới.</span>${may("settings.manage") ? '<button class="btn btn-outline btn-sm" data-act="set">Mở Cài đặt</button>' : ""}</div>`}
        <div class="panel"><h2>Đề xuất chờ duyệt (${wait.length})</h2>${wait.map(idea).join("") || '<p class="muted">Chưa có đề xuất mới. Web tự đề xuất khi thấy nhiều khách hỏi cùng một việc mà chưa được trả lời.</p>'}${doing.length ? `<h2 style="margin-top:20px;">Đã duyệt, chờ làm (${doing.length})</h2>${doing.map(idea).join("")}` : ""}${past.length ? `<details><summary>Đã xong hoặc bỏ qua (${past.length})</summary>${past.map(idea).join("")}</details>` : ""}</div>
        <div class="tabs" role="tablist" aria-label="Khoảng thời gian">${[[1, "Hôm nay"], [7, "7 ngày"], [30, "30 ngày"]].map(([d, l]) => `<button role="tab" aria-selected="${d === r.days}" data-act="days" data-d="${d}">${l}</button>`).join("")}</div>
        <div class="nums">${[[nf(r.total.total), "Câu hỏi trợ lý"], [pct(r.total.rate), "Trợ lý chưa giúp được"], [nf(r.total.contacted), "Lượt bấm Liên hệ"], [nf(r.total.lead), "Lượt gửi Tư Vấn Miễn Phí"], [nf(r.total.visit), "Lượt mở trang"]].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join("")}</div>
        <div class="panel"><h2>Hỏi về việc gì</h2>${r.topics.length ? `${table(["Chủ đề", "Lượt hỏi", "Cộng tác viên hỏi", "Chưa giúp được"], r.topics.map(t => [t.name, t.total, t.ctv, t.unsolved]))}<p class="muted">${r.faces.map(f => `${esc(f.name)}: ${nf(f.total)} câu, chưa giúp được ${pct(f.rate)}`).join(". ")}.</p>` : '<p class="muted">Chưa có câu hỏi nào.</p>'}</div>
        <div class="cols3"><div class="panel"><h2>Khách tìm mà không có đơn</h2>${rows(r.wanted)}</div><div class="panel"><h2>Khách hỏi mà đơn chưa ghi</h2>${rows(r.missing)}</div><div class="panel"><h2>Đơn được hỏi nhiều</h2>${rows(r.orders)}</div></div>
        <div class="panel"><h2>Câu trợ lý chưa giúp được</h2>${r.samples.length ? `<ul class="lead-log">${r.samples.map(q => `<li><span class="muted">${esc(q.topic)} • ${esc(q.outcome)} • ${esc(q.face)} • ${q.total > 1 ? `${nf(q.total)} lần, gần nhất ` : ""}${when(q.at)}</span><br>${esc(q.text)}</li>`).join("")}</ul>` : '<p class="muted">Chưa có.</p>'}<p class="muted">Web tự che số điện thoại, giấy tờ, tên trước khi lưu và xóa nội dung sau ${r.keep_days} ngày. Máy có thể che sót, nên đừng chép các câu này ra ngoài.</p></div>
        ${r.days > 1 ? `<div class="panel"><h2>Từng ngày</h2>${table(["Ngày", "Câu hỏi", "Chưa giúp được", "Bấm Liên hệ", "Tư Vấn Miễn Phí", "Mở trang"], r.by_day.map(d => [day(d.day), d.total, d.unsolved, d.contacted, d.lead, d.visit]))}<p class="muted">Lượt mở trang là số lần mở, không phải số người.</p></div>` : ""}`;
      act(m, { days: d => go("insight", { days: Number(d.d) }), set: () => go("settings") });
      m.onsubmit = async e => {
        const f = e.target.closest(".idea"); if (!f) return; e.preventDefault(); const how = e.submitter.value, x = $(".err", f), btns = $$("button", f); btns.forEach(b => { b.disabled = true; }); x.hidden = true;
        try { const s = (await api("PATCH", `/admin/suggestions/${f.dataset.id}`, { action: how, ...(f.elements.text ? { text: val(f, "text") } : {}) })).suggestion; toast({ approve: s.kind === "answer" ? "Đã duyệt. Trợ lý dùng ngay từ câu hỏi tiếp theo." : "Đã duyệt.", dismiss: "Đã bỏ qua.", done: "Đã đánh dấu xong.", reopen: "Đã mở lại." }[how]); go("insight"); }
        catch (err) { x.textContent = err.message; x.hidden = false; btns.forEach(b => { b.disabled = false; }); const d = $("details", f); if (d) { d.open = true; $("textarea", d).focus(); } }
      };
    },

    async leads(m, arg, ok) {
      if (arg) leadsState = { ...leadsState, ...arg }; const q = leadsState, r = await api("GET", `/admin/leads?${new URLSearchParams({ ...q, market: side })}`); if (!ok()) return;
      badge("leads", r.counts.todo); const all = r.can_all, care = officersHere().filter(u => u.care), TABS = [["todo", "Cần gọi"], ["late", "Quá giờ"], ["expiring", "Sắp xóa"], ...(all ? [["unassigned", "Chưa chia"]] : []), ["called", "Đã gọi"], ["appointment", "Hẹn"], ["applied", "Nộp hồ sơ"], ["passed", "Trúng tuyển"], ["stopped", "Dừng"], ["all", "Tất cả"]];
      const share = n => (n === null ? "chưa có" : `${n}%`), rep = r.report;
      m.innerHTML = `<div class="head"><h1>Khách hàng${side === "chau_au" ? " châu Âu" : ""}</h1>${may("leads.export") ? '<button class="btn btn-outline" data-act="xlsx">Tải Excel</button>' : ""}${CS ? CS.leadHead() : ""}</div>
        ${r.form_open ? "" : `<div class="warn"><span>Nút Tư Vấn Miễn Phí trên web đang tắt nên chưa có khách mới.</span>${may("settings.manage") ? '<button class="btn btn-outline btn-sm" data-act="set">Mở Cài đặt</button>' : ""}</div>`}
        <div class="tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" aria-selected="${k === q.status}" data-act="tab" data-s="${k}">${l} (${nf(r.counts[k])})</button>`).join("")}</div>
        <input class="input" id="lq" type="search" placeholder="Tìm tên, 3 số cuối trở lên, tên đơn..." value="${esc(q.q)}" aria-label="Tìm khách">
        ${all ? `<div class="bysrc"><select class="select" id="lo" aria-label="Lọc theo cán bộ">${opt("", "Mọi cán bộ", q.officer)}${care.map(u => opt(u.id, u.name, q.officer)).join("")}</select></div>` : ""}
        ${q.status === "expiring" ? '<p class="muted">Web đã hứa với khách là tự xóa khi lâu không liên hệ. Còn tư vấn thì gọi lại và ghi kết quả, hạn xóa sẽ tính lại từ đầu.</p>' : ""}
        <div class="panel" style="margin-top:12px;">${r.leads.map(l => `<div class="item">${CS ? CS.leadTick(l) : "<span></span>"}<div><div class="row">${st(l.status, l.status_name)}${l.late ? st("late", "Quá giờ") : ""}${l.expiring ? st("late", `Xóa ngày ${dayOf(l.delete_at)}`) : ""}<strong>${esc(l.name)}</strong><span class="muted">${esc(l.phone)}</span>${CS ? CS.leadMore(l) : ""}</div>
          <h3>${l.order_title ? esc(l.order_title) : "Chưa chọn đơn"}</h3><div class="muted">${["new", "appointment"].includes(l.status) && l.due_at ? `${l.status === "appointment" ? "Hẹn" : "Gọi trước"} <strong>${when(l.due_at)}</strong> • ` : ""}${esc(l.call_slot)}<br>${esc(l.source_name)}, ${when(l.created_at)}${l.who === "ctv" ? " • Cộng tác viên" : ""}${all ? ` • ${l.officer_id ? `Phụ trách: ${esc(l.officer_name || "tài khoản đã xóa")}${l.officer_off ? " (đang khóa)" : ""}` : "<strong>Chưa chia cho ai</strong>"}` : ""}</div></div>
          <div class="acts">${l.phone_full && l.phone ? callLinks(l.phone) : ""}${l.locked ? "" : `<button class="btn btn-brand btn-sm" data-act="open" data-id="${l.id}">Mở</button>`}</div></div>`).join("") || '<p class="muted" style="margin:0;">Không có khách nào ở mục này.</p>'}</div>
        ${r.total > r.size ? `<div class="row" style="justify-content:center;"><button class="btn btn-outline" data-act="pg" data-d="-1" ${q.page <= 1 ? "disabled" : ""}>Trang trước</button><span>Trang ${q.page}/${Math.ceil(r.total / r.size)}</span><button class="btn btn-outline" data-act="pg" data-d="1" ${q.page * r.size >= r.total ? "disabled" : ""}>Trang sau</button></div>` : ""}
        ${rep && rep.total ? `<div class="panel"><h2>${rep.days} ngày qua</h2><div class="tablewrap"><table class="t stack"><thead><tr><th>Cán bộ</th><th>Khách</th><th>Gọi đúng giờ</th><th>Nộp hồ sơ</th><th>Trúng tuyển</th></tr></thead><tbody>${[...rep.officers, { name: "Tổng", ...rep, sum: true }].map(x => `<tr class="${x.sum ? "sum" : ""}"><td class="name"><strong>${esc(x.name)}</strong></td><td data-l="Khách">${nf(x.total)}</td><td data-l="Gọi đúng giờ">${share(x.on_time)}</td><td data-l="Nộp hồ sơ">${nf(x.applied)}</td><td data-l="Trúng tuyển">${nf(x.passed)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}`;
      if (CS) CS.leads(m);
      act(m, { ...(CS ? CS.leadActs() : {}), set: () => go("settings"), tab: d => go("leads", { status: d.s, page: 1 }), pg: d => go("leads", { page: q.page + Number(d.d) }), open: d => openLead(d.id), xlsx: () => confirmBox("Tải danh sách khách?", "Tệp có tên và số điện thoại đầy đủ của mọi khách. Hãy cất ở nơi an toàn, không gửi qua nhóm chat. Khi web tự xóa khách, tệp đã tải vẫn còn, anh/chị nhớ xóa. Lần tải này được ghi vào nhật ký.", "Tải về", () => download(`/admin/leads/export.xlsx?market=${side}`, side === "chau_au" ? "khach-hang-chau-au.xlsx" : "khach-hang.xlsx")) });
      $("#lq").onchange = e => go("leads", { q: e.target.value, page: 1 }); if (all) $("#lo").onchange = e => go("leads", { officer: e.target.value, page: 1 });
    },

    async assistant(m, _a, ok) {
      const eu = side === "chau_au", h = await api("GET", `/agent/hello?market=${side}`); if (!ok()) return; let ctx = {}, hist = [], drafts = [], copies = [], busy = false;
      m.innerHTML = `<div class="head"><h1>${esc(h.name)}</h1></div>${eu ? '<p class="muted">Trợ lý trả lời theo thông tin và ghi chú của đơn châu Âu. Muốn trợ lý nói thêm điều gì thì viết vào Ghi chú của đơn.</p>' : ""}<div class="panel chat"><div class="log" aria-live="polite"><div class="ai">${esc(h.reply)}</div></div><div class="tabs" id="qk" style="margin:0 0 10px;">${h.quick_replies.map(t => `<button data-q>${esc(t)}</button>`).join("")}</div><form><textarea class="textarea" name="t" maxlength="8000" placeholder="Hỏi, hoặc dán tin tuyển dụng vào đây" aria-label="Tin nhắn"></textarea><button class="btn btn-brand">Gửi</button></form></div><p class="muted">${T.SD ? "Dán cả tin, dán ảnh hoặc kéo tệp vào khung chat: trợ lý tìm xem đơn đã có trên web chưa, ai phụ trách. Chưa có thì bấm để đọc thành đơn ở mục Chờ duyệt." : "Đính kèm hoặc kéo thả ảnh, PDF, Word, Excel vào khung chat: trợ lý đọc thành đơn ở mục Chờ duyệt, người có quyền bấm Đăng thì mới lên web."}${eu ? "" : " Tin dán vào khung chat thì trợ lý chỉ soạn nháp, bấm Lưu mới thành đơn."}</p>`;
      const log = $(".log", m), add = (c, html) => { const d = document.createElement("div"); d.className = c; d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; return d; };
      const send = async text => {
        if (!text || busy) return; busy = true; add("me", esc(text)); const w = add("ai", "Đang xử lý...");
        try {
          const r = await api("POST", "/agent", { market: side, message: text, history: hist.slice(-8), context: ctx }); ctx = r.context; hist.push({ role: "user", text }, { role: "assistant", text: r.reply });
          w.innerHTML = esc(r.reply) + r.proposals.map(p => { drafts.push(p.order); return `<div class="draft"><strong>${esc(p.order.title)}</strong><div class="muted">${p.missing.length ? `Thiếu: ${esc(p.missing.join(", "))}` : "Đủ thông tin bắt buộc"}</div>${p.blocked ? `<div class="err">${esc(p.blocked)}</div>` : `<div class="row" style="margin-top:8px;"><button class="btn btn-brand btn-sm" data-act="save" data-i="${drafts.length - 1}">Lưu vào Chờ duyệt</button><button class="btn btn-outline btn-sm" data-act="edit" data-i="${drafts.length - 1}">Sửa trước</button></div>`}</div>`; }).join("")
            + (r.draft ? (copies.push(r.draft.text), `<div class="draft"><pre class="raw">${esc(r.draft.text)}</pre><button class="btn btn-outline btn-sm" data-act="copy" data-i="${copies.length - 1}">Sao chép</button></div>`) : "") + (T.SD && r.staff_orders.some(o => o.owner_name !== undefined) ? [] : r.staff_orders.slice(0, 5)).map(o => `<div style="margin-top:6px;"><button class="link" data-act="open" data-id="${o.id}">Mở ${esc(o.code)}</button></div>`).join(""); if (T.SD) T.SD.reply(w, r.staff_orders);
        } catch (err) { w.textContent = err.message; } finally { busy = false; log.scrollTop = log.scrollHeight; }
      };
      const f = $("form", m), ta = f.elements.t; f.onsubmit = e => { e.preventDefault(); const v = ta.value.trim(); ta.value = ""; send(v); }; ta.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } };
      $("#qk").onclick = e => { if (e.target.matches("[data-q]")) send(e.target.textContent); };
      if (may("orders.create") || T.SD) NAP.chat($(".chat", m), f, add);
      act(m, { save: async (d, b) => { const r = await api("POST", "/admin/orders", { ...drafts[d.i], publish: false }); b.parentElement.innerHTML = `<strong>Đã lưu đơn ${esc(r.order.code)} vào Chờ duyệt.</strong>`; }, edit: d => DON.create(drafts[d.i], { title: "Đơn trợ lý soạn", done: () => {} }), open: d => DON.open(d.id, { done: () => {} }), copy: async d => { await navigator.clipboard.writeText(copies[d.i]); toast("Đã sao chép."); } });
    },

    async users(m, _a, ok) {
      if (TK) return TK.users(m, _a, ok); // web hai tab: quyền riêng từng người, máy lạ, nhập Excel
      const r = await api("GET", "/admin/users"); if (!ok()) return; const wait = r.applications.filter(a => a.status === "pending"); badge("users", wait.length);
      const roleSel = (cur, name = "role") => `<div class="f"><label for="r-${name}">Vai trò</label><select class="select" name="${name}" id="r-${name}">${Object.entries(meta.roles).map(([k, l]) => opt(k, l, cur)).join("")}</select></div>`;
      const webMan = r.users.find(x => x.role === "manager" && x.market === "all" && x.status === "active"), BEN = { ...meta.markets, all: "Cả hai bên" };
      const sideSel = (cur = "dai_loan") => (meta.markets ? `<div class="f"><label for="r-market">Bên làm việc</label><select class="select" name="market" id="r-market">${Object.entries(meta.markets).map(([k, l]) => opt(k, `Bên ${l}`, cur)).join("")}${opt("all", "Cả hai bên (Quản lý web, chỉ một người)", cur)}</select></div>` : "");
      m.innerHTML = `<div class="head"><h1>Tài khoản</h1><button class="btn btn-brand" data-act="new">Thêm tài khoản</button></div>
        ${KIA ? `<div class="panel tk-w"><span>Đang xem tài khoản cán bộ của <strong>${esc(CFG.ten[0].toLowerCase() + CFG.ten.slice(1))}</strong>. Mỗi web có tài khoản riêng, khóa ở web này không khóa ở web kia.</span>${kiaLink(`Quản lý tài khoản ${esc(KIA.ten)}`, "users", "btn btn-outline btn-sm")}</div>` : ""}
        ${wait.length ? `<div class="panel"><h2>Hồ sơ đăng ký chờ duyệt</h2>${wait.map(a => `<div class="item"><span></span><div><strong>${esc(a.name)}</strong> • ${esc(a.phone)}<div class="muted">${when(a.created_at)}${a.note ? ` • ${esc(a.note)}` : ""}</div></div><div class="acts"><button class="btn btn-brand btn-sm" data-act="yes" data-id="${a.id}">Duyệt</button><button class="btn btn-outline btn-sm" data-act="no" data-id="${a.id}">Từ chối</button></div></div>`).join("")}</div>` : ""}
        <div class="panel">${r.users.map(u => `<div class="item"><span></span><div><div class="row"><strong>${esc(u.name)}</strong>${st("role", u.role_name)}${meta.markets && u.market ? st(`ben-${u.market}`, BEN[u.market]) : ""}${u.status === "locked" ? st("locked") : ""}</div><div class="muted">${esc(u.phone)} • ${u.last_login_at ? `đăng nhập ${when(u.last_login_at)}` : "chưa đăng nhập lần nào"} • ${u.show_public ? "hiện trên web" : "không hiện trên web"}${u.takes_leads ? " • đang nhận khách mới" : ""}${u.see_sources ? " • xem nguồn mọi đơn" : ""}${u.see_personal ? " • xem dữ liệu cá nhân của khách" : ""}</div></div><div class="acts"><button class="btn btn-outline btn-sm" data-act="edit" data-id="${u.id}">Sửa</button>${u.id === me.id ? "" : `<button class="btn btn-outline btn-sm" data-act="pw" data-id="${u.id}">Đặt lại mật khẩu</button><button class="btn ${u.status === "active" ? "btn-danger" : "btn-outline"} btn-sm" data-act="lock" data-id="${u.id}" data-s="${u.status === "active" ? "locked" : "active"}">${u.status === "active" ? "Khóa" : "Mở khóa"}</button>`}</div></div>`).join("")}</div>
        ${meta.markets ? `<div class="panel"><h2>Ai thấy bên nào</h2><p style="margin:0 0 6px;">Cán bộ bên Đài Loan và bên Châu Âu không thấy đơn, khách, nhật ký và người đăng của nhau. Thấy cả hai bên: Super Admin và <strong>một</strong> Quản lý web.</p><p class="muted" style="margin:0;">Quản lý web hiện nay: <strong>${webMan ? esc(webMan.name) : "chưa chọn"}</strong>. Chọn bằng cách sửa tài khoản: vai trò Quản lý, bên làm việc Cả hai bên.</p></div>` : ""}
        ${meta.lock ? `<div class="panel"><h2>Ai xem được nguồn đơn</h2><p style="margin:0 0 6px;">Khóa nguồn đơn theo cán bộ: <strong>${meta.lock.on ? "đang bật" : "đang tắt"}</strong>. Khi bật, mỗi người chỉ xem nguồn của đơn mình phụ trách.</p><p class="muted" style="margin:0;">Xem được mọi nguồn: ${esc(r.users.filter(u => u.status === "active" && (u.role === "super_admin" || u.see_sources)).map(u => u.name).join(", "))}. Quản lý không tự có quyền này, muốn cấp thì sửa tài khoản. Bật hoặc tắt khóa ở đầu trang Tổng quan.</p></div>` : ""}
        <div class="panel"><h2>Vai trò làm được gì</h2><div class="tablewrap"><table class="t"><tbody><tr><td><strong>Super Admin</strong></td><td>Toàn quyền: tài khoản cán bộ, thêm và khóa nick Zalo, cài đặt, sao lưu; sang được quản trị của web kia không phải đăng nhập lại</td></tr><tr><td><strong>Quản lý</strong></td><td>Thêm và gỡ nhóm, quét, đăng, lưu trữ đơn, xem nhật ký; xem, chia, xuất và xóa thông tin mọi khách hàng. Chỉ trong bên của mình; bên Châu Âu còn sửa quy trình đóng phí</td></tr><tr><td><strong>Nhân viên tuyển dụng</strong></td><td>Quét, tạo và sửa đơn chờ duyệt, sửa đơn đang đăng mà mình phụ trách; không tự đăng. Chỉ thấy khách được chia cho mình</td></tr><tr><td><strong>Biên tập</strong></td><td>Sửa, duyệt và đăng đơn; không quét</td></tr><tr><td><strong>Chỉ xem</strong></td><td>Xem đơn và kết quả quét</td></tr></tbody></table></div></div>`;
      const fields = u => `<div class="form">${field("name", "Họ và tên", "text", `value="${esc(u.name)}"`)}${field("phone", "Số điện thoại có Zalo", "tel", `value="${esc(u.phone)}"`)}${u.id === me.id ? "" : roleSel(u.role || "recruiter") + (u.role === "super_admin" ? `<div id="u-ben" hidden>${sideSel("dai_loan")}</div>` : sideSel(u.market))}${field("title", "Chức danh hiện trên web", "text", `value="${esc(u.title)}"`)}${field("working_hours", "Giờ hỗ trợ", "text", `value="${esc(u.working_hours)}" placeholder="8:00 – 21:00"`)}${field("facebook_url", "Link Facebook", "url", `value="${esc(u.facebook_url)}"`)}<div class="wide f"><label for="i-bio">Giới thiệu</label><textarea class="textarea" name="bio" id="i-bio" rows="2">${esc(u.bio)}</textarea></div><label class="check wide"><input type="checkbox" name="show_public" ${u.show_public ? "checked" : ""}> <span>Hiện người này trong mục Cán bộ trên web <span class="muted">(đã gán phụ trách đơn thì số luôn hiện ở đơn đó, dù không chọn ô này)</span></span></label>${"takes_leads" in u || !u.id ? `<label class="check wide"><input type="checkbox" name="takes_leads" ${u.takes_leads || !u.id ? "checked" : ""}> <span>Nhận khách mới từ web <span class="muted">(khách hỏi đơn chưa có người phụ trách được chia lần lượt cho những người bật ô này)</span></span></label>` : ""}${meta.lock && u.role !== "super_admin" ? `<label class="check wide"><input type="checkbox" name="see_sources" ${u.see_sources ? "checked" : ""}> <span>Xem nguồn đơn của mọi cán bộ <span class="muted">(nhóm Zalo, người gửi, tin gốc, tệp gốc, phí nội bộ; dùng khi đang bật khóa nguồn đơn)</span></span></label><label class="check wide"><input type="checkbox" name="see_personal" ${u.see_personal ? "checked" : ""}> <span>Xem tên, số điện thoại khách của mọi cán bộ <span class="muted">(chỉ có tác dụng với Quản lý, khi đang bật khóa nguồn đơn)</span></span></label>` : ""}</div>`;
      const read = f => Object.fromEntries(["name", "phone", "role", "market", "title", "working_hours", "facebook_url", "bio", "show_public", "takes_leads", "see_sources", "see_personal"].map(k => [k, val(f, k)]).filter(x => x[1] !== undefined));
      const u = id => r.users.find(x => x.id === id), pw = () => field("password", "Mật khẩu tạm (từ 10 ký tự, có chữ và số)", "text", 'autocomplete="off"');
      const reload = async msg => { meta = await api("GET", "/admin/meta"); toast(msg); go("users"); };
      act(m, { new: () => { dialog({ title: "Thêm tài khoản", body: fields({}) + pw() + '<div class="muted">Người dùng phải đổi mật khẩu ở lần đăng nhập đầu tiên.</div>', foot: '<button class="btn btn-brand">Tạo tài khoản</button>', onSubmit: async f => { await api("POST", "/admin/users", { ...read(f), password: f.elements.password.value }); await reload("Đã tạo tài khoản."); } }); },
        edit: d => {
          // Super Admin luôn thấy cả hai bên. Hạ xuống vai trò khác thì mới hỏi làm bên nào.
          const x = dialog({ title: "Sửa tài khoản", body: fields(u(d.id)), foot: '<button class="btn btn-brand">Lưu</button>', onSubmit: async f => { const v = read(f), ben = $("#u-ben", f); if (ben && ben.hidden) delete v.market; await api("PATCH", `/admin/users/${d.id}`, v); await reload("Đã lưu."); } }), ben = $("#u-ben", x), role = $('[name="role"]', x); if (ben) role.onchange = () => { ben.hidden = role.value === "super_admin"; };
        },
        pw: d => { dialog({ title: `Đặt lại mật khẩu cho ${u(d.id).name}`, small: true, body: pw() + '<div class="muted">Mọi thiết bị đang đăng nhập của người này sẽ bị thoát.</div>', foot: '<button class="btn btn-brand">Đặt lại</button>', onSubmit: async f => { await api("POST", `/admin/users/${d.id}/reset-password`, { password: f.elements.password.value }); toast("Đã đặt lại mật khẩu."); } }); },
        lock: d => { const lock = d.s === "locked"; confirmBox(`${lock ? "Khóa" : "Mở khóa"} ${u(d.id).name}?`, lock ? "Người này bị thoát ngay và không đăng nhập được nữa." : "Người này sẽ đăng nhập lại được.", lock ? "Khóa" : "Mở khóa", async () => { await api("PATCH", `/admin/users/${d.id}`, { status: d.s }); await reload("Đã cập nhật."); }); },
        yes: d => { dialog({ title: "Duyệt hồ sơ", small: true, body: roleSel("recruiter") + sideSel(side), foot: '<button class="btn btn-brand">Duyệt</button>', onSubmit: async f => { await api("POST", `/admin/applications/${d.id}/approve`, { role: val(f, "role"), market: val(f, "market") }); await reload("Đã duyệt."); } }); },
        no: d => { dialog({ title: "Từ chối hồ sơ", small: true, body: field("reason", "Lý do"), foot: '<button class="btn btn-brand">Từ chối</button>', onSubmit: async f => { await api("POST", `/admin/applications/${d.id}/reject`, { reason: val(f, "reason") }); go("users"); } }); } });
    },

    async settings(m, _a, ok) {
      const COMPANY_FIELDS = [["company_name", "Tên công ty đứng tên web", ""], ["company_short", "Tên ngắn", ""], ["license_no", "Số giấy phép", ""], ["company_address", "Địa chỉ", "Chưa điền, khách không thấy"], ["company_rep", "Người đại diện", "Chưa điền, khách không thấy"], ["company_hours", "Giờ làm việc", "Chưa điền, khách không thấy"], ["company_website", "Trang web chính thức", "Chưa điền, khách không thấy"]];
      const [r, b, sys, khoa] = await Promise.all([api("GET", "/admin/settings"), may("backup.manage") ? api("GET", "/admin/backups") : null, may("system.manage") ? api("GET", "/admin/system").catch(() => null) : null, lockInfo()]); if (!ok()) return; const c = r.settings, topics = r.agent.topics;
      m.innerHTML = `<div class="head"><h1>Cài đặt</h1></div>${lockTop(khoa)}<form class="panel" id="sf"><h2>Liên hệ trên web</h2><div class="form">${field("site_name", "Tên web", "text", `value="${esc(c.site_name)}"`)}${field("hotline_phone", "Số hotline 1 (có Zalo)", "tel", `value="${esc(c.hotline_phone)}"`)}${"hotline_phone_2" in c ? field("hotline_phone_2", "Số hotline 2 (có Zalo)", "tel", `value="${esc(c.hotline_phone_2)}"`) : ""}${field("hotline_name", "Tên hiển thị của hotline", "text", `value="${esc(c.hotline_name)}"`)}${field("ntd_to_vnd", "1 Đài tệ = bao nhiêu đồng", "number", `value="${c.ntd_to_vnd}"`)}</div>
        ${"company_name" in c ? `<h2 style="margin-top:22px;">Thông tin công ty</h2><p class="muted">Hiện ở chân trang và mục Công ty trên web, trợ lý cũng trả lời theo đây. Ô nào để trống thì khách không thấy.</p><div class="form">${COMPANY_FIELDS.map(([k, l, ph]) => field(k, l, "text", `value="${esc(c[k])}" placeholder="${ph}"`)).join("")}</div>` : ""}
        ${"lead_form_enabled" in c ? `<h2 style="margin-top:22px;">Tư Vấn Miễn Phí</h2><label class="check"><input type="checkbox" name="lead_form_enabled" ${c.lead_form_enabled ? "checked" : ""}> <span><strong>Cho khách để lại số trên web</strong><br><span class="muted">Chỉ bật khi công ty đã đồng ý nội dung xin phép lưu thông tin và đã có cán bộ gọi lại. Số tháng bên dưới hiện đúng như vậy trong lời xin phép khách đọc.</span></span></label><div class="form">${field("lead_call_minutes", "Phải gọi lại trong mấy phút", "number", `value="${c.lead_call_minutes}"`)}${field("lead_keep_months", "Xóa hẳn thông tin khách sau mấy tháng không liên hệ", "number", `value="${c.lead_keep_months}"`)}</div>` : ""}
        ${"eu_enabled" in c ? `<h2 style="margin-top:22px;">Link web hai tab Đài Loan, Châu Âu</h2><p class="muted">Khách mở ở <a href="/hai-ben" target="_blank" rel="noopener">${esc(location.host)}/hai-ben</a>.</p><label class="check"><input type="checkbox" name="eu_enabled" ${c.eu_enabled ? "checked" : ""}> <span><strong>Cho khách vào link này</strong><br><span class="muted">Tắt thì ai mở link sẽ về web chính. Cán bộ vẫn vào quản trị và soạn đơn được.</span></span></label><div class="form">${field("eur_to_vnd", "1 euro = bao nhiêu đồng (0 thì khách không thấy tiền Việt)", "number", `value="${c.eur_to_vnd}"`)}</div>` : ""}
        <h2 style="margin-top:22px;">Lấy và đăng đơn</h2><label class="check"><input type="checkbox" name="zalo_auto" ${c.zalo_auto ? "checked" : ""}> <span><strong>Tự lấy đơn từ nhóm Zalo</strong><br><span class="muted">Nhóm có tin mới là web tự đọc, đơn vào Chờ duyệt. Tắt thì phải bấm Lấy đơn ngay.</span></span></label><label class="check"><input type="checkbox" name="auto_publish" ${c.auto_publish ? "checked" : ""}> <span><strong>Tự động đăng đơn đủ thông tin và không trùng</strong><br><span class="muted">Nên để tắt trong 2 tuần đầu để có người kiểm tra từng đơn.</span></span></label>
        <div class="form">${field("first_scan_days", "Nhóm mới thêm thì đọc lại mấy ngày", "number", `value="${c.first_scan_days}"`)}${"expire_days" in c ? field("expire_days", "Đơn đăng quá mấy ngày thì tự hết hạn (0 là tắt)", "number", `value="${c.expire_days}"`) : ""}${"default_salary_ntd" in c ? field("default_salary_ntd", "Lương ghi tạm khi tin không nêu lương (Đài tệ, 0 là tắt)", "number", `value="${c.default_salary_ntd}"`) : ""}${field("near_duplicate_percent", "Giống từ bao nhiêu % thì chờ duyệt", "number", `value="${c.near_duplicate_percent}"`)}</div>
        <div style="margin-top:10px;"><strong>Trường bắt buộc để được đăng</strong><div class="form">${Object.entries(meta.required_choices).map(([k, l]) => `<label class="check"><input type="checkbox" class="rq" value="${k}" ${c.required_fields.includes(k) ? "checked" : ""}> ${esc(l)}</label>`).join("")}</div></div>
        <h2 style="margin-top:22px;">Trợ lý AI</h2><label class="check"><input type="checkbox" name="agent_enabled" ${c.agent_enabled ? "checked" : ""}> <span><strong>Bật trợ lý trên web và trang quản trị</strong><br><span class="muted">${r.agent.ai ? "Đang dùng mô hình AI." : "Đang trả lời theo luật, không cần khóa API."}</span></span></label>
        ${"save_questions" in c ? `<label class="check"><input type="checkbox" name="save_questions" ${c.save_questions ? "checked" : ""}> <span><strong>Lưu câu hỏi của khách để thống kê</strong><br><span class="muted">Đã che số điện thoại, giấy tờ, tên; nội dung tự xóa sau 30 ngày. Tắt là xóa luôn nội dung đang lưu. Xem ở mục Khách hỏi gì.</span></span></label><label class="check"><input type="checkbox" name="claude_report" ${c.claude_report ? "checked" : ""}> <span><strong>Cho Claude đọc báo cáo đã che và gửi đề xuất</strong><br><span class="muted">Claude không thấy khách hàng, số điện thoại, nguồn đơn hay tài khoản. Đề xuất nào cũng phải có người duyệt.</span></span></label>` : ""}
        ${topics ? `<p class="muted">${topics.filter(t => t.text || t.auto).length}/${topics.length} chủ đề đã có câu trả lời của công ty. Nhập ở khung <strong>Kiến thức trợ lý</strong> bên dưới.</p>` : ""}
        <div class="err" role="alert" hidden></div><p><button class="btn btn-brand" style="padding:11px 22px;">Lưu cài đặt</button></p></form>
        ${topics ? `<form class="panel" id="kt"><h2>Kiến thức trợ lý</h2><p class="muted">Trợ lý chỉ nói đúng nội dung anh/chị nhập ở đây. Mục để trống thì trợ lý mời khách gọi cán bộ, không tự đoán. Chỉ nhập nội dung công ty đã chốt.</p>
          ${topics.map(t => `<details class="kt"><summary><strong>${esc(t.title)}</strong> ${t.text ? st("published", "Đã có câu trả lời") : t.auto ? st("published", "Tự lấy từ Thông tin công ty") : st("pending", "Chưa có")}</summary>${!t.text && t.auto ? `<p class="muted">Trợ lý đang nói: “${esc(t.auto)}” Muốn nói khác thì viết vào ô dưới.</p>` : ""}<label class="muted" for="kt-${t.id}">Nên ghi: ${esc(t.need)}</label><textarea class="textarea" id="kt-${t.id}" name="${t.id}" rows="5" maxlength="1500" placeholder="${esc(t.draft ? `Bản nháp chưa xác nhận: ${t.draft}` : "Viết như đang nói với người lao động, ngắn và rõ.")}">${esc(t.text)}</textarea></details>`).join("")}
          <div class="err" role="alert" hidden></div><p><button class="btn btn-brand" style="padding:11px 22px;">Lưu cho trợ lý dùng</button></p></form>` : ""}${CS ? '<div id="cs-s"></div>' : ""}${DD ? '<section class="panel" id="bp"><p class="muted">Đang tải bảng phí...</p></section>' : ""}
        ${b ? `<div class="panel"><div class="head" style="margin-bottom:4px;"><h2 style="margin:0;">Sao lưu dữ liệu</h2><button class="btn btn-outline btn-sm" data-act="bk">Sao lưu ngay</button></div><p class="muted">Tự sao lưu mỗi ngày, giữ 14 bản gần nhất. Bản tải về chứa số điện thoại của mọi người, hãy cất ở nơi an toàn.</p>${b.backups.map(x => `<div class="row" style="justify-content:space-between;border-top:1px solid var(--border);padding:8px 0;"><span>${when(x.created_at)} <span class="muted">${nf(Math.round(x.size / 1024))} KB</span></span><button class="link" data-act="dl" data-n="${esc(x.name)}">Tải về</button></div>`).join("") || '<p class="muted">Chưa có bản sao lưu.</p>'}</div>` : ""}
        ${sys ? machinePanel(sys) : ""}`;
      if (topics) $("#kt").onsubmit = async e => { e.preventDefault(); const f = e.target, x = $(".err", f); x.hidden = true; try { await api("PATCH", "/admin/settings", { agent_topics: Object.fromEntries(topics.map(t => [t.id, val(f, t.id)])) }); toast("Đã lưu. Trợ lý dùng ngay từ câu hỏi tiếp theo."); go("settings"); } catch (err) { x.textContent = err.message; x.hidden = false; } };
      $("#sf").onsubmit = async e => { e.preventDefault(); const f = e.target, x = $(".err", f); x.hidden = true; try { await api("PATCH", "/admin/settings", { site_name: val(f, "site_name"), hotline_phone: val(f, "hotline_phone"), ...("hotline_phone_2" in c ? { hotline_phone_2: val(f, "hotline_phone_2") } : {}), hotline_name: val(f, "hotline_name"), ...("company_name" in c ? Object.fromEntries(COMPANY_FIELDS.map(([k]) => [k, val(f, k)])) : {}), ntd_to_vnd: Number(val(f, "ntd_to_vnd")), ...("lead_form_enabled" in c ? { lead_form_enabled: val(f, "lead_form_enabled"), lead_call_minutes: Number(val(f, "lead_call_minutes")), lead_keep_months: Number(val(f, "lead_keep_months")) } : {}), ...("eu_enabled" in c ? { eu_enabled: val(f, "eu_enabled"), eur_to_vnd: Number(val(f, "eur_to_vnd")) } : {}), auto_publish: val(f, "auto_publish"), zalo_auto: val(f, "zalo_auto"), first_scan_days: Number(val(f, "first_scan_days")), near_duplicate_percent: Number(val(f, "near_duplicate_percent")), ...("expire_days" in c ? { expire_days: Number(val(f, "expire_days")) } : {}), ...("default_salary_ntd" in c ? { default_salary_ntd: Number(val(f, "default_salary_ntd")) } : {}), agent_enabled: val(f, "agent_enabled"), ...("save_questions" in c ? { save_questions: val(f, "save_questions"), claude_report: val(f, "claude_report") } : {}), required_fields: $$(".rq", f).filter(i => i.checked).map(i => i.value) }); toast("Đã lưu cài đặt."); } catch (err) { x.textContent = err.message; x.hidden = false; } };
      act(m, { bk: async () => { await api("POST", "/admin/backups"); toast("Đã sao lưu."); go("settings"); }, dl: d => download(`/admin/backups/${d.n}`, d.n), slog: async () => { const { text } = await api("GET", "/admin/system/log"); copyBox("Nhật ký để gửi người sửa lỗi", "Dán vào khung chat với Claude. Số điện thoại và khóa đã được che.", text); }, move: moveBox, ...lockActs(khoa) }); if (CS) await CS.settings($("#cs-s"), _a); if (DD) await DD.fees($("#bp"));
    },

    /** Đơn, nhóm Zalo chưa có người phụ trách của bên đang xem: chọn nhiều mục, giao một lượt. */
    async orphans(m, arg, ok) {
      const r = await api("GET", "/admin/orphans"); if (!ok()) return; let s = r.sides.find(x => x.side === side); const other = r.sides.find(x => x.side !== side), LIMIT = 100, n = x => x.total + x.groups.length, was = x => (x.was ? ` • trước do ${esc(x.was)} phụ trách, tài khoản đã khóa` : "");
      const item = (k, id, title, sub) => `<label class="check gn"><input type="checkbox" name="${k}" value="${esc(id)}"> <span><strong>${esc(title)}</strong><br><span class="muted">${sub}</span></span></label>`, all = k => `<button type="button" class="link" data-act="all" data-k="${k}">Chọn hết</button>`;
      const draw = () => {
        const rest = s.orders.length - LIMIT;
        m.innerHTML = `<div class="head"><h1>Giao người phụ trách</h1></div>
          <p class="muted">${n(s) ? `Bên ${esc(s.name)} còn <strong>${nf(s.total)} đơn</strong> và <strong>${nf(s.groups.length)} nhóm Zalo</strong> chưa có người phụ trách.` : `Bên ${esc(s.name)}: mọi đơn và nhóm Zalo đã có người phụ trách.`} ${T.NC ? "Kể cả phần của tài khoản đã khóa. " : ""}Khi bật khóa nguồn đơn, đơn chưa có người phụ trách chỉ Super Admin và người được cấp quyền xem được nguồn.</p>
          ${n(other) && mySides().includes(other.side) ? `<div class="warn"><span>Bên ${esc(other.name)} còn ${nf(other.total)} đơn, ${nf(other.groups.length)} nhóm chưa giao.</span><button class="btn btn-outline btn-sm" data-act="kia">Sang bên ${esc(other.name)}</button></div>` : ""}
          ${n(s) ? `<form id="gf">${s.groups.length ? `<section class="panel"><div class="head"><h2>Nhóm Zalo</h2>${all("g")}</div><p class="muted">Giao nhóm cho ai thì các đơn lấy từ nhóm mà chưa giao riêng cũng thuộc người đó. Trên trang khách, đơn cũ không đổi.</p>${s.groups.map(g => item("g", g.id, g.name, `${g.orders ? `${nf(g.orders)} đơn chờ giao` : "Chưa có đơn nào chờ giao"}${was(g)}`)).join("")}</section>` : ""}
          ${s.orders.length ? `<section class="panel"><div class="head"><h2>Đơn không thuộc nhóm nào ở trên</h2>${all("o")}</div><p class="muted">Khách sẽ thấy tên người được giao trên đơn đang đăng.</p>${s.orders.slice(0, LIMIT).map(o => item("o", o.id, `${o.code} – ${o.title}`, `${st(o.status)} ${esc(o.by)}${was(o)}`)).join("")}${rest > 0 ? `<p class="muted">Còn ${nf(rest)} đơn nữa, giao xong các đơn này sẽ hiện tiếp.</p>` : ""}</section>` : ""}
          <div class="panel gn-b"><div class="f"><label for="gn-o">Giao các mục đã chọn cho</label><select class="select" id="gn-o" name="officer">${opt("", "Chọn người phụ trách", "")}${officersHere().map(u => opt(u.id, u.name, "")).join("")}</select></div><button class="btn btn-brand" id="gn-ok">Giao</button><div class="err" role="alert" hidden></div></div></form>` : ""}`;
        const f = $("#gf", m); if (!f) return; const picked = k => $$(`[name="${k}"]:checked`, f).map(e => e.value), label = () => { const c = $$('[name="g"]:checked, [name="o"]:checked', f).length; $("#gn-ok").textContent = c ? `Giao ${nf(c)} mục` : "Giao"; };
        f.onchange = label; f.onsubmit = async e => {
          e.preventDefault(); const b = $("#gn-ok"), x = $(".err", f); x.hidden = true; b.disabled = true;
          try { const got = await api("POST", "/admin/orphans", { side: s.side, officer_id: val(f, "officer"), groups: picked("g"), orders: picked("o").map(Number) }); if (!ok()) return; s = got.side; draw(); toast(got.failed ? `Đã giao ${nf(got.done)} mục, ${nf(got.failed)} mục chưa giao được: ${got.errors.join(" ")}` : `Đã giao ${nf(got.done)} mục.`); }
          catch (err) { x.textContent = err.message; x.hidden = false; } finally { b.disabled = false; }
        };
      };
      draw(); act(m, { kia: () => setSide(other.side, () => "orphans"), all: d => { const l = $$(`[name="${d.k}"]`, m), on = !l.every(e => e.checked); l.forEach(e => { e.checked = on; }); $("#gf").dispatchEvent(new Event("change")); } });
    },

    async audit(m, arg, ok) {
      const a = { q: "", page: 1, ...arg }, r = await api("GET", `/admin/audit?${new URLSearchParams({ ...a, market: side })}`); if (!ok()) return;
      const names = side === "chau_au" ? { ...NAMES, ...AU.NAMES } : NAMES, cell = v => (Array.isArray(v) ? v.map(x => (x && typeof x === "object" ? Object.values(x).filter(Boolean).join(", ") : x)).join(" / ") : v && typeof v === "object" ? JSON.stringify(v) : plain(v)), plain = v => meta.markets?.[v] || WORDS[v] || S[v] || meta.roles[v] || meta.officers.find(u => u.id === v)?.name || v;
      const show = (o, all) => (o ? Object.entries(o).filter(([, v]) => all || !(v === null || v === "")).map(([k, v]) => `${names[k] || k}: ${v === null || v === "" ? "trống" : YESNO.includes(k) ? (Number(v) ? "có" : "không") : cell(v)}`).join("; ") : "");
      m.innerHTML = `<div class="head"><h1>Nhật ký hoạt động</h1><input class="input" id="aq" type="search" style="width:260px;" placeholder="Tìm người, thao tác, mã đơn" value="${esc(a.q)}" aria-label="Tìm nhật ký"></div><div class="panel tablewrap"><table class="t log"><thead><tr><th>Lúc</th><th>Người</th><th>Thao tác</th><th>Đối tượng</th><th>Trước, sau</th></tr></thead><tbody>${r.rows.map(x => `<tr><td style="white-space:nowrap;">${when(x.at)}</td><td>${esc(x.user_name)}</td><td>${esc(x.action)}</td><td>${esc(x.target)}</td><td class="muted">${x.before ? `Trước: ${esc(show(x.before, true))}<br>` : ""}${x.after ? `Sau: ${esc(show(x.after, !!x.before))}` : ""}</td></tr>`).join("")}</tbody></table></div><div class="row" style="justify-content:center;"><button class="btn btn-outline" data-act="pg" data-d="-1" ${a.page <= 1 ? "disabled" : ""}>Trang trước</button><span>Trang ${a.page}/${Math.max(1, Math.ceil(r.total / r.size))}</span><button class="btn btn-outline" data-act="pg" data-d="1" ${a.page * r.size >= r.total ? "disabled" : ""}>Trang sau</button></div>`;
      act(m, { pg: d => go("audit", { ...a, page: a.page + Number(d.d) }) }); $("#aq").onchange = e => go("audit", { q: e.target.value, page: 1 });
    },

    async me(m) {
      act(m, { ...installActs, newest: () => location.reload() });
      m.innerHTML = `<div class="head"><h1>Tài khoản của tôi</h1></div>${installPanel(true)}${TWApp.latest ? '<div class="panel app-ver"><div class="grow"><strong>Bản app đang dùng</strong><div class="muted" id="appv">Đang kiểm tra...</div></div><button class="btn btn-outline" data-act="newest">Tải lại bản mới</button></div>' : ""}<form class="panel" id="pf"><h2>Thông tin</h2><p class="muted">${esc(me.phone)} • ${esc(me.role_name)}${meta.markets ? ` • ${mySides().length > 1 ? "Thấy cả hai bên" : `Bên ${esc(meta.markets[side])}`}` : ""}</p><div class="form">${field("name", "Họ và tên", "text", `value="${esc(me.name)}"`)}${field("title", "Chức danh", "text", `value="${esc(me.title)}"`)}${field("working_hours", "Giờ hỗ trợ", "text", `value="${esc(me.working_hours)}"`)}${field("facebook_url", "Link Facebook", "url", `value="${esc(me.facebook_url)}"`)}</div><div class="err" hidden></div><p><button class="btn btn-brand">Lưu</button></p></form><form class="panel" id="pw"><h2>Đổi mật khẩu</h2><div class="form">${field("current", "Mật khẩu hiện tại", "password", 'autocomplete="current-password"')}${field("next", "Mật khẩu mới (từ 10 ký tự, có chữ và số)", "password", 'autocomplete="new-password"')}</div><div class="err" hidden></div><p><button class="btn btn-brand">Đổi mật khẩu</button></p></form>`;
      const bind = (id, fn) => { $(id).onsubmit = async e => { e.preventDefault(); const x = $(".err", e.target); x.hidden = true; try { await fn(e.target); } catch (err) { x.textContent = err.message; x.hidden = false; } }; };
      if (TWApp.latest) TWApp.latest().then(ok => { const e = $("#appv"); if (e) e.textContent = ok === null ? "Chưa hỏi được máy chủ. Thử lại sau." : ok ? "Đang là bản mới nhất. App tự nhận bản mới khi mở lại." : "Đã có bản mới hơn. Bấm Tải lại bản mới."; });
      bind("#pf", async f => { me = (await api("PATCH", "/auth/me", { name: val(f, "name"), title: val(f, "title"), working_hours: val(f, "working_hours"), facebook_url: val(f, "facebook_url") })).user; toast("Đã lưu."); });
      bind("#pw", async f => { await api("POST", "/auth/password", { current: f.elements.current.value, next: f.elements.next.value }); f.reset(); toast("Đã đổi mật khẩu. Các thiết bị khác đã bị thoát."); });
      if (CS) await CS.mine(m); if (TK) await TK.mine(m);
    }
  };

  // ---------- Các phần nằm ở tệp riêng, dùng chung bộ công cụ T ----------
  const T = {
    $, $$, esc, nf, when, dur, may, opt, api, toast, dialog, confirmBox, copyBox, val, badge, act, st, S, go, download, setSide, sides: () => mySides().map(x => [x, (meta.markets || {})[x] || ""]), installPanel, installActs, lockInfo, lockTop, lockActs, app: APP, canOpen: pageOf, phone: () => TWApp.phone(), me: () => me, setMe: u => { me = u; }, meta: () => meta, setMeta: v => { meta = v; }, store, field, authForm, enter, login, LUU, KIA, kiaLink, ten: CFG.ten, NAMES, page: () => page, side: () => side,
    officers: officersHere, mine: () => (officersHere().some(u => u.id === me.id && u.care) ? me.id : null), sourcesPage: () => (side === "chau_au" ? "eusources" : "sources"),
    /** Những chỗ đơn hay thiếu. Khóa phải khớp GAPS ở server/order-list.js. */
    gaps: { missing: "Thiếu thông tin", officer: "Chưa giao cán bộ", fee: "Chưa ghi phí", supplier: "Chưa rõ đơn vị tuyển", similar: "Nghi trùng" }
  };
  const TK = window.TWTaiKhoan ? window.TWTaiKhoan(T) : null, PH = T.PH = window.TWPhoiHop ? window.TWPhoiHop(T) : null; T.NC = window.TWNickCanBo ? window.TWNickCanBo(T) : null; const CS = T.CS = window.TWChamSoc ? window.TWChamSoc(T) : null, DD = T.DD = window.TWDoDu ? window.TWDoDu(T) : null; T.SO = window.TWSoDon(T); T.SD = window.TWSoiDon ? window.TWSoiDon(T) : null; T.TEP = window.TWXemTep(T); T.HS = window.TWHoSo ? window.TWHoSo(T) : null; const BD = T.BD = window.TWBaiDang ? window.TWBaiDang(T) : null; const DON = T.DON = window.TWDonHang(T); window.TWDonDaiLoan(T, DON); const NZ = T.NZ = window.TWNhomZalo(T), NAP = window.TWNapDon(T), AU = window.TWQuanLyAu ? window.TWQuanLyAu(T) : { VIEW: {}, NAMES: {}, sidesTable: () => "", unread: async () => 0 }, nguon = window.TWNguonDon(T);
  Object.assign(VIEW, AU.VIEW, { scan: NAP.page, euintake: NAP.page, orders: DON.list, sources: nguon, eusources: nguon, ...(T.SD ? { tracuu: T.SD.page } : {}), ...(CS ? CS.VIEW : {}), ...(BD ? { khomau: BD.page } : {}), ...(T.HS ? T.HS.VIEW : {}), ...(window.TWLuotXem ? { luotxem: window.TWLuotXem(T).page } : {}) });

  (async () => {
    if (TK && TK.link()) return; // mở bằng link đặt mật khẩu
    if (NO_SERVER) { $("#app").innerHTML = '<div class="auth"><div class="panel"><h1>Chưa nối với máy chủ</h1><p>Trang quản trị cần máy chủ thật để kiểm tra tài khoản. Khi máy chủ chạy, điền địa chỉ vào tệp <strong>docs/config.js</strong>.</p></div></div>'; return; }
    try {
      if (store.get()) { try { me = (await api("GET", "/auth/me")).user; if (me.must_change_password) return forcePassword(); return await start(); } catch (err) { if (err.status !== 401) throw err; store.set(""); me = null; } }
      if ((await api("GET", "/auth/state")).needs_setup) setup(); else login();
    } catch (err) { $("#app").innerHTML = `<div class="auth"><div class="warn bad"><span>${esc(err.message)}</span><button class="btn btn-outline btn-sm" id="again">Thử lại</button></div></div>`; $("#again").onclick = () => location.reload(); }
  })();
})();
