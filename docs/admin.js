/** Trang quản trị. Giao diện chỉ ẩn/hiện cho gọn; quyền thật được máy chủ kiểm tra ở từng yêu cầu. */
(() => {
  const API = String((window.TW_CONFIG || {}).apiBase || "").replace(/\/+$/, "");
  const NO_SERVER = !API && (location.hostname.endsWith("github.io") || location.protocol === "file:");
  const KEY = "tw_phien";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = { get() { try { return localStorage.getItem(KEY) || ""; } catch { return mem; } }, set(v) { mem = v; try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* trình duyệt chặn lưu */ } } };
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
      throw e;
    }
    return d;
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
    stopTimer(); $("#app").innerHTML = `<div class="auth"><div class="panel"><h1>${title}</h1><div class="muted">${sub}</div>${note ? `<div class="warn" style="margin:14px 0 0;">${esc(note)}</div>` : ""}<form>${fields}<div class="err" role="alert" hidden></div><button class="btn btn-brand" style="padding:12px;justify-content:center;">${button}</button></form>${after}</div></div>`;
    const f = $("form");
    f.onsubmit = async e => { e.preventDefault(); const b = $("button", f); b.disabled = true; $(".err", f).hidden = true; try { await submit(f); } catch (err) { const x = $(".err"); if (x) { x.textContent = err.message; x.hidden = false; } } finally { b.disabled = false; } };
    const first = $("input", f); if (first) first.focus();
  }
  async function enter(r) { store.set(r.token); me = r.user; if (me.must_change_password) return forcePassword(); await start(); }
  function login(note = "") {
    authForm({ title: "Đăng nhập quản trị", sub: "Dùng số điện thoại và mật khẩu do công ty cấp.", note, button: "Đăng nhập", fields: field("phone", "Số điện thoại", "tel", 'autocomplete="username" required') + field("password", "Mật khẩu", "password", 'autocomplete="current-password" required') + (TWApp.phone() ? `<label class="check"><input type="checkbox" name="remember" ${TWApp.installed() ? "checked" : ""}> <span>Giữ đăng nhập 30 ngày trên điện thoại này</span></label>` : ""),
      submit: async f => enter(await api("POST", "/auth/login", { phone: val(f, "phone"), password: f.elements.password.value, remember: val(f, "remember") === true })), after: `<p class="muted" style="margin:16px 0 0;">Chưa có tài khoản? <button class="link" id="to-apply">Đăng ký làm cán bộ</button><br>Quên mật khẩu: nhờ Super Admin đặt lại.</p>` });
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
  // Mục cuối: trang thuộc bên nào. "hai_ben" là trang dùng chung, số liệu trong đó vẫn theo bên đang chọn.
  const PAGES = [["overview", "Tổng quan", "orders.view", "dai_loan"], ["euoverview", "Tổng quan", "orders.view", "chau_au"], ["euintake", "Nạp đơn", "orders.view", "chau_au"], ["leads", "Khách hàng", "leads.own", "hai_ben"], ["insight", "Khách hỏi gì", "insight.view", "dai_loan"], ["scan", "Quét đơn", "scan.view", "dai_loan"], ["orders", "Đơn hàng", "orders.view", "dai_loan"], ["euorders", "Đơn hàng", "orders.view", "chau_au"], ["eufees", "Quy trình đóng phí", "fees.view", "chau_au"], ["sources", "Nguồn đơn", "orders.view", "dai_loan"], ["assistant", "Trợ lý AI", "orders.view", "hai_ben"], ["groups", "Nhóm Zalo", "scan.view", "dai_loan"], ["eugroups", "Nhóm Zalo", "scan.view", "chau_au"], ["zalo", "Kết nối Zalo", "zalo.connect", "hai_ben"], ["users", "Tài khoản", "users.manage", "hai_ben"], ["settings", "Cài đặt", "settings.manage", "hai_ben"], ["audit", "Nhật ký", "audit.view", "hai_ben"]];
  const SIDE_KEY = "tw_ben", mySides = () => me.markets || ["dai_loan"], pageOf = id => PAGES.find(p => p[0] === id && may(p[2]) && (p[3] === "hai_ben" || mySides().includes(p[3])));
  const home = () => (side === "chau_au" ? "euoverview" : "overview"), officersHere = () => meta.officers.filter(u => !u.market || u.market === "all" || u.market === side);
  /** Đổi bên đang làm việc. Chỉ người thấy cả hai bên mới có nút này; máy chủ vẫn kiểm tra quyền ở từng yêu cầu. */
  function setSide(s, open = home) { if (!mySides().includes(s)) return; side = s; try { localStorage.setItem(SIDE_KEY, s); } catch { /* máy chặn lưu */ } leadsState = { status: "todo", officer: "", q: "", page: 1 }; drawSide(); watchLeads(); return go(open()); }
  async function start() {
    meta = await api("GET", "/admin/meta"); let saved = ""; try { saved = localStorage.getItem(SIDE_KEY); } catch { /* máy chặn lưu */ }
    side = mySides().includes(saved) ? saved : mySides()[0] || "dai_loan";
    $("#app").innerHTML = '<div class="shell"><nav class="side" aria-label="Quản trị"></nav><main class="main" id="main"></main></div>'; drawSide();
    $(".side").addEventListener("click", async e => {
      const b = e.target.closest("[data-page]"), s = e.target.closest("[data-side]"); if (b) return go(b.dataset.page); if (s) return s.dataset.side === side ? undefined : setSide(s.dataset.side);
      if (e.target.closest("#out")) { try { await api("POST", "/auth/logout"); } catch { /* vẫn thoát */ } me = null; store.set(""); login(); }
    });
    await openHash(); watchLeads();
  }
  function drawSide() {
    const names = meta.markets || {}, two = mySides().length > 1;
    $(".side").innerHTML = `<div class="side-brand">TaiwanWork${meta.markets && !two ? `<small>Bên ${esc(names[side])}</small>` : ""}</div>${two ? `<div class="side-two" role="group" aria-label="Bên đang làm việc">${mySides().map(s => `<button data-side="${s}" aria-pressed="${s === side}">${esc(names[s])}</button>`).join("")}</div>` : ""}<div class="side-list">${PAGES.filter(p => pageOf(p[0]) && ["hai_ben", side].includes(p[3])).map(([id, name]) => `<button data-page="${id}">${name}<span class="count hidden" data-count="${id}"></span></button>`).join("")}<div class="side-foot"><div><strong>${esc(me.name)}</strong><br>${esc(me.role_name)}</div><button data-page="me">Tài khoản của tôi</button><button id="out">Đăng xuất</button></div></div>`;
  }
  /** Đang mở trang quản trị mà có khách mới để lại số thì báo ngay, không phải bấm tải lại. */
  let leadT = null, leadSeen = null, feeSeen = null;
  function watchLeads() {
    clearInterval(leadT); leadSeen = feeSeen = null; const at = side; if (!may("leads.own") && at !== "chau_au") return;
    const look = async () => {
      if (!me || document.hidden) return; const c = may("leads.own") ? await api("GET", `/admin/leads/count?market=${at}`).catch(() => null) : null; if (!me || side !== at) return;
      if (c) { badge("leads", c.todo); if (leadSeen !== null && c.todo > leadSeen) toast("Có khách mới cần gọi. Mở mục Khách hàng."); leadSeen = c.todo; }
      if (at !== "chau_au") return; const n = await AU.unread().catch(() => null); if (n === null || !me || side !== at) return;
      badge("eufees", n); if (feeSeen !== null && n > feeSeen && page !== "eufees") toast("Quy trình đóng phí vừa cập nhật. Mở mục Quy trình đóng phí để đọc."); feeSeen = n;
    };
    look(); leadT = setInterval(look, 60e3);
  }
  /** Mở đúng trang theo địa chỉ. #dan-tin là lối tắt của app: mở ô dán tin, điền sẵn tin vừa được chia sẻ từ app khác nếu có. */
  async function openHash() {
    const h = location.hash.slice(1), paste = h === "dan-tin" && may("orders.create") && mySides().includes("dai_loan"), p = pageOf(h);
    if (p && p[3] !== "hai_ben" && p[3] !== side) return setSide(p[3], () => h);
    if (paste && side !== "dai_loan") await setSide("dai_loan"); else await go(h === "me" || p ? h : home());
    if (paste) pasteOrder(await takeShared());
  }
  async function takeShared() {
    try { const c = await caches.open("tin-chia-se"), r = await c.match("./tin"); if (!r) return ""; const t = await r.text(); await c.delete("./tin"); return t; } catch { return ""; }
  }
  addEventListener("hashchange", () => { if (me && $("#main")) openHash(); });
  // ---------- Cài lên điện thoại ----------
  const LATER = "tw_cai_sau";
  const installPanel = always => { let later = ""; try { later = localStorage.getItem(LATER); } catch { /* máy chặn lưu */ } return !TWApp.phone() || TWApp.installed() || TWApp.done || (later && !always) ? "" : `<div class="panel ins"><img src="./ql-192.png" width="52" height="52" alt=""><div class="grow"><strong>Cài app TW Quản lý</strong><div class="muted">Mở nhanh từ màn hình điện thoại và quét đơn ngay trong app.</div></div><div class="row"><button class="btn btn-brand" data-act="ins">Cài app</button>${always ? "" : '<button class="btn btn-outline" data-act="inslater">Để sau</button>'}</div></div>`; };
  const installActs = { ins: async () => { const r = await TWApp.install(); if (r === "xong") { toast("Đang cài. Mở app từ màn hình điện thoại."); $(".ins")?.remove(); } else if (r !== "thoi") dialog({ title: "Cài app TW Quản lý", small: true, body: r, foot: '<button type="button" class="btn btn-brand" data-close>Đã hiểu</button>' }); }, inslater: () => { try { localStorage.setItem(LATER, "1"); } catch { /* máy chặn lưu */ } $(".ins")?.remove(); } };
  async function go(p, arg) {
    stopTimer(); page = p; const my = ++seq; history.replaceState(null, "", "#" + p);
    $$(".side [data-page]").forEach(b => (b.dataset.page === p ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
    const m = $("#main"); m.onclick = m.onchange = m.oninput = m.onsubmit = null; m.innerHTML = '<p class="muted">Đang tải...</p>';
    try { await VIEW[p](m, arg, () => my === seq); } catch (err) { if (my === seq && me) { m.innerHTML = `<div class="warn bad"><span>${esc(err.message)}</span><button class="btn btn-outline btn-sm" id="retry">Thử lại</button></div>`; $("#retry").onclick = () => go(p, arg); } }
  }
  // App mở lại sau lúc nghỉ lâu: lấy lại số liệu của trang đang xem. Đang quét hay nối Zalo thì trang tự theo dõi, không tải lại.
  TWApp.busy = () => !me || $("#dlg").open || ["scan", "zalo", "assistant"].includes(page) || AU.busy();
  TWApp.refresh = () => { if ($("#main") && ["overview", "euoverview", "euorders", "eufees", "leads", "insight", "orders", "sources", "groups"].includes(page)) go(page); };
  const badge = (id, n) => { const e = $(`[data-count="${id}"]`); if (e) { e.textContent = n; e.classList.toggle("hidden", !n); } };
  const act = (m, map) => { m.onclick = async e => { const b = e.target.closest("[data-act]"); if (!b || b.disabled) return; const fn = map[b.dataset.act]; if (!fn) return; b.disabled = true; try { await fn(b.dataset, b); } catch (err) { toast(err.message); } finally { b.disabled = false; } }; };
  const S = { running: "Đang quét", done: "Hoàn tất", cancelled: "Đã hủy", error: "Lỗi", interrupted: "Bị ngắt", partial: "Thiếu một phần", skipped: "Bỏ qua", waiting: "Chờ", fetching: "Đang tải tin", fetched: "Đã tải tin", processing: "Đang đọc đơn", published: "Đang đăng", pending: "Chờ duyệt", closed: "Hết hạn", archived: "Lưu trữ", active: "Đang dùng", paused: "Tạm dừng", locked: "Đã khóa" };
  const st = (s, label) => `<span class="pill-s s-${esc(s)}">${esc(label || S[s] || s)}</span>`;

  // ---------- Tài khoản Zalo đang nối ----------
  const zaloName = a => `<strong>${esc(a.name)}</strong>${a.phone_tail ? ` (số cuối ${esc(a.phone_tail)})` : ""}`;
  const openZalo = label => `<a class="btn btn-zalo" href="${TWApp.zalo}">${label}</a>`;
  /**
   * Khung dùng chung cho trang Quét đơn và Kết nối Zalo: đang nối Zalo nào, nối lần đầu, đổi sang Zalo khác.
   * Đổi Zalo thì tài khoản cũ vẫn chạy tới khi tài khoản mới đăng nhập xong. full = có thêm nút ngắt kết nối. changed = gọi khi tài khoản hoặc tình trạng nối đã đổi.
   */
  function zaloPanel(el, ok, { full = false, note = "", changed = () => {} } = {}) {
    let last = "", was = null, t = null; const BUSY = ["connecting", "waiting_qr", "scanned"], can = may("zalo.connect"), here = TWApp.phone(), eu = side === "chau_au";
    const steps = (l, first) => {
      if (l.state === "waiting_qr" && l.qr) {
        const img = `<img class="qr" src="${esc(l.qr)}" alt="Mã QR đăng nhập Zalo">`;
        return here ? `<div class="same"><strong>Zalo nằm trên chính điện thoại này</strong><ol class="ins-steps"><li><button class="btn btn-brand btn-sm" data-act="saveqr">Lưu ảnh mã QR</button></li><li>${openZalo("Mở Zalo")}</li><li>Trong Zalo bấm biểu tượng quét mã QR, chọn <strong>ảnh có sẵn</strong>, lấy ảnh vừa lưu.</li><li>Bấm <strong>Đăng nhập</strong>, rồi quay lại đây.</li></ol></div><div class="same"><strong>Zalo nằm trên điện thoại khác</strong><p class="muted">Dùng Zalo trên máy đó quét thẳng mã này.</p>${img}</div><p class="muted">Mã dùng được khoảng một phút rưỡi, hết hạn thì lấy mã mới.</p>`
          : `<div class="same">${img}<ol class="ins-steps"><li>Mở Zalo trên điện thoại, bấm biểu tượng quét mã QR.</li><li>Quét mã này, bấm <strong>Đăng nhập</strong>.</li></ol><p class="muted">Mã dùng được khoảng một phút rưỡi, hết hạn thì lấy mã mới.</p></div>`;
      }
      if (BUSY.includes(l.state)) return "";
      return first ? `<ol class="ins-steps"><li>Mở Zalo trên điện thoại, xem đã đăng nhập đúng Zalo có các nhóm đơn chưa. Zalo hỏi số điện thoại thì đăng nhập trước.${here ? `<br>${openZalo("Mở Zalo")}` : ""}</li><li>Quay lại đây bấm <strong>Lấy mã QR</strong>.</li></ol>` : "";
    };
    const draw = z => {
      const on = z.state === "connected", l = z.swap || (on ? null : z), busy = l && BUSY.includes(l.state), miss = z.groups_missing || [];
      const sig = JSON.stringify([z.state, z.message, z.account, z.swap, z.qr, miss]); if (sig === last) return; last = sig;
      const top = on ? `<p class="zl-now">${st("connected", "Đã nối")} Zalo ${zaloName(z.account)}</p>${miss.length ? `<div class="warn bad"><span>Zalo này không có trong ${miss.length} nhóm đang dùng: ${esc(miss.slice(0, 3).join(", "))}${miss.length > 3 ? "..." : ""}. Những nhóm đó sẽ không có tin.</span>${may("groups.manage") ? '<button class="btn btn-outline btn-sm" data-act="to" data-p="${eu ? "eugroups" : "groups"}">Chọn nhóm của Zalo này</button>' : ""}</div>` : ""}${note}`
        : `<p class="zl-now">${st(z.state === "error" ? "error" : "pending", busy ? "Đang chờ đăng nhập" : "Chưa nối Zalo")} ${esc(z.message || "Nối Zalo để quét được đơn trong nhóm.")}</p>${z.account && !busy ? `<p class="muted">Lần trước nối Zalo ${zaloName(z.account)}.</p>` : ""}`;
      const login = !l ? "" : !can ? '<p class="muted">Nhờ Super Admin nối Zalo.</p>' : `${on ? `<div class="same"><p><strong>Đổi sang Zalo khác.</strong> ${esc(l.message)}</p></div>` : ""}${steps(l, !on)}`;
      const btn = [];
      if (can) {
        if (busy) btn.push('<button class="btn btn-outline" data-act="zstop">Hủy</button>');
        else {
          if (l) btn.push(`<button class="btn btn-brand" data-act="zqr">${on ? "Lấy mã QR mới" : "Lấy mã QR"}</button>`); else btn.push('<button class="btn btn-outline btn-sm" data-act="zqr">Nối Zalo khác</button>');
          if (!on && z.has_saved_session) btn.push('<button class="btn btn-outline" data-act="zagain">Nối lại Zalo cũ</button>');
          if (on && l) btn.push('<button class="btn btn-outline" data-act="zstop">Giữ Zalo cũ</button>');
          if (on && full && !l) btn.push('<button class="btn btn-danger btn-sm" data-act="zoff">Ngắt kết nối</button>');
        }
      }
      el.innerHTML = `${top}${login}${btn.length ? `<div class="row" style="margin-top:12px;">${btn.join("")}</div>` : ""}`;
    };
    const tick = async () => {
      clearTimeout(t); const z = await api("GET", eu ? "/admin/eu/zalo" : "/admin/zalo").catch(() => null); if (!ok() || !el.isConnected) return; clearTimeout(t);
      if (z) { draw(z); const now = `${z.state === "connected"} ${z.state === "connected" ? z.account.uid : ""}`; if (was !== null && was !== now) { was = now; return changed(z); } was = now; }
      t = setTimeout(tick, z && (z.swap || z.state !== "connected") ? 2000 : 8000);
    };
    const now = async p => { await p; await tick(); };
    // iPhone lưu ảnh qua bảng Chia sẻ. Android tải thẳng về, ảnh nằm trong thư viện.
    const saveqr = async () => {
      const bin = atob(($("img.qr", el)?.src || "").split(",")[1] || ""), file = new File([Uint8Array.from(bin, c => c.charCodeAt(0))], "ma-qr-zalo.png", { type: "image/png" });
      if (TWApp.ios && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* bấm hủy */ } return; }
      const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast("Đã lưu ảnh mã QR. Giờ bấm Mở Zalo.");
    };
    const acts = {
      saveqr, to: d => go(d.p), zqr: async () => { await now(api("POST", "/admin/zalo/qr")); el.scrollIntoView({ block: "start" }); }, zstop: () => now(api("POST", "/admin/zalo/qr/cancel")), zagain: () => now(api("POST", "/admin/zalo/reconnect")),
      zoff: () => { confirmBox("Ngắt kết nối Zalo?", "Hệ thống sẽ ngừng nhận tin và quên phiên đăng nhập này. Muốn dùng lại phải quét mã QR.", "Ngắt kết nối", () => now(api("POST", "/admin/zalo/disconnect"))); }
    };
    return { acts, tick };
  }

  // ---------- Bảng kết quả quét ----------
  const COLS = [["found", "Quét được", ""], ["published", "Đã đăng", "published"], ["duplicate", "Trùng", "duplicate"], ["pending", "Chờ duyệt", "pending"], ["expired", "Hết hạn", "expired"], ["error", "Lỗi", "error"]];
  function scanTable(v) {
    const num = (n, g, r) => (n ? `<button class="link" data-act="items" data-scan="${v.id}" data-group="${esc(g)}" data-result="${r}">${nf(n)}</button>` : "0");
    const line = (g, id) => `<td class="n" data-l="Tin đã đọc">${nf(g.messages)}</td>${COLS.map(([k, l, r]) => `<td class="n" data-l="${l}">${num(g[k], id, r)}</td>`).join("")}`;
    return `<div class="tablewrap"><table class="t stack"><thead><tr><th>Nhóm</th><th class="n">Tin đã đọc</th>${COLS.map(c => `<th class="n">${c[1]}</th>`).join("")}<th>Trạng thái</th></tr></thead><tbody>${v.groups.map(g => `<tr><td class="name"><strong>${esc(g.name)}</strong>${g.note ? `<div class="muted">${esc(g.note)}</div>` : ""}${g.images ? `<div class="muted">${g.images} ảnh không có chữ, cần xem tay trên Zalo</div>` : ""}</td>${line(g, g.group_id)}<td data-l="Trạng thái">${st(g.status)}</td></tr>`).join("")}<tr class="sum"><td class="name">TỔNG ${v.groups.length} nhóm</td>${line(v.total, "")}<td></td></tr></tbody></table></div>`;
  }
  const RES = { published: "Đã đăng", duplicate: "Trùng, không đăng", pending: "Chờ duyệt", expired: "Hết hạn, không đăng", error: "Lỗi" };
  async function showItems({ scan, group, result }, p = 1) {
    const r = await api("GET", `/admin/scans/${scan}/items?group=${encodeURIComponent(group)}&result=${result}&page=${p}`);
    dialog({ title: `${result ? RES[result] : "Tất cả đơn quét được"} (${nf(r.total)})`, body: r.items.map(i => `<div style="border-bottom:1px solid var(--border);padding-bottom:12px;"><div class="row">${st(i.result, RES[i.result])}<span class="muted">${esc(i.group_name)} • ${esc(i.sender_name)} • ${when(i.msg_ts)}</span></div><strong>${esc(i.title)}</strong>${i.reason ? `<div class="muted">${esc(i.reason)}</div>` : ""}<div class="row" style="margin-top:6px;">${i.order_id ? `<button type="button" class="btn btn-outline btn-sm" data-open="${i.order_id}">Mở đơn ${esc(i.order_code)}</button>` : ""}${i.duplicate_of ? `<button type="button" class="btn btn-outline btn-sm" data-open="${i.duplicate_of}">Mở đơn gốc ${esc(i.dup_code)}</button>` : ""}</div><details><summary class="muted">Tin gốc</summary><pre class="raw">${esc(i.excerpt)}</pre></details></div>`).join("") || "Không có đơn nào.",
      foot: r.total > r.page * r.size || p > 1 ? `${p > 1 ? '<button type="button" class="btn btn-outline" data-pg="-1">Trang trước</button>' : ""}${r.total > r.page * r.size ? '<button type="button" class="btn btn-outline" data-pg="1">Trang sau</button>' : ""}` : "" });
    $("#dlg form").onclick = e => { const o = e.target.closest("[data-open]"), g = e.target.closest("[data-pg]"); if (o) editOrder(o.dataset.open).catch(err => toast(err.message)); if (g) showItems({ scan, group, result }, p + Number(g.dataset.pg)); };
  }

  // ---------- Đơn hàng ----------
  const TRI = [["accepts_tattoo", "Nhận hình xăm"], ["accepts_short", "Nhận thấp bé"], ["couple_friendly", "Nhận cặp vợ chồng"], ["accepts_returnee", "Nhận người đi về"], ["experience_required", "Yêu cầu kinh nghiệm"]];
  function orderForm(o, missing = []) {
    const miss = k => (missing.includes(meta.required_choices[k]) ? " miss" : "");
    const t = (n, l, wide) => `<div class="f${wide ? " wide" : ""}"><label for="o-${n}">${l}</label><input class="input${miss(n)}" id="o-${n}" name="${n}" value="${esc(o[n])}"></div>`;
    const num = (n, l) => `<div class="f"><label for="o-${n}">${l}</label><input class="input${miss(n)}" id="o-${n}" name="${n}" type="number" inputmode="numeric" value="${esc(o[n])}"></div>`;
    const area = (n, l, rows = 3) => `<div class="f wide"><label for="o-${n}">${l}</label><textarea class="textarea" id="o-${n}" name="${n}" rows="${rows}">${esc(o[n])}</textarea></div>`;
    const sel = (n, l, list, none = "Chưa rõ") => `<div class="f"><label for="o-${n}">${l}</label><select class="select${miss(n)}" id="o-${n}" name="${n}">${opt("", none, o[n])}${list.map(x => (Array.isArray(x) ? opt(x[0], x[1], o[n]) : opt(x, x, o[n]))).join("")}</select></div>`;
    const date = (n, l) => `<div class="f"><label for="o-${n}">${l}</label><input class="input${miss(n)}" id="o-${n}" name="${n}" type="date" value="${esc(o[n])}"></div>`;
    // Máy chủ bản cũ chưa có mục này thì không hiện, tránh nhập xong mà không lưu được.
    const src = meta.order_sources, uniq = a => [...new Set(a.filter(Boolean))], hint = (n, l, ph, list) => `<div class="f"><label for="o-${n}">${l}</label><input class="input" id="o-${n}" name="${n}" value="${esc(o[n])}" placeholder="${ph}" list="dl-${n}" autocomplete="off"><datalist id="dl-${n}">${uniq(list).map(x => `<option value="${esc(x)}"></option>`).join("")}</datalist></div>`;
    const person = u => (/\d{9}/.test(u.phone || "") ? `${u.name} – ${u.phone}` : u.name); // vai trò không được xem đủ số thì chỉ gợi ý tên
    const source = src ? `<fieldset class="wide srcbox"><legend>Nguồn lấy đơn – cán bộ</legend><div class="muted" style="margin:-2px 0 8px;">Chỉ nội bộ thấy, không hiện trên web.</div><div class="form">${hint("source_name", "Nguồn lấy đơn", "Nhóm Zalo, công ty, đối tác...", src.names)}${hint("source_officer", "Tên cán bộ (tên Zalo)", "Đơn quét từ Zalo tự điền tên người đăng", [...src.officers, ...officersHere().map(person)])}</div></fieldset>` : "";
    return `<div class="form">${source}${t("title", "Tên đơn hàng", 1)}${t("code", "Mã đơn (bỏ trống thì tự đánh số)")}${t("company_name", "Nhà máy / chủ sử dụng")}${sel("industry", "Ngành nghề", meta.industries)}${sel("region", "Khu vực", Object.keys(meta.regions))}${sel("county", "Huyện / thành phố", Object.values(meta.regions).flat())}${t("location_detail", "Địa điểm chi tiết")}
      ${num("base_salary_ntd", o.salary_assumed ? "Lương cơ bản (đang tạm ghi, tin chưa nêu)" : "Lương cơ bản (Đài tệ)")}${num("total_income_min_ntd", "Tổng thu nhập từ")}${num("total_income_max_ntd", "Tổng thu nhập đến")}${num("total_slots", "Số lượng")}${sel("gender", "Giới tính", meta.genders)}${num("age_min", "Tuổi từ")}${num("age_max", "Tuổi đến")}
      ${num("height_male", "Cao tối thiểu nam (cm)")}${num("height_female", "Cao tối thiểu nữ (cm)")}${num("weight_male", "Nặng tối thiểu nam (kg)")}${num("weight_female", "Nặng tối thiểu nữ (kg)")}${date("deadline", "Hạn nộp hồ sơ")}${date("interview_date", "Ngày phỏng vấn")}
      ${t("overtime_text", "Tăng ca")}${t("housing_text", "Ăn ở")}${t("fee_text", "Chi phí")}${t("contract_text", "Hợp đồng")}${t("interview_type", "Hình thức tuyển")}${t("approval_no", "Số phiếu chấp thuận")}
      ${TRI.map(([n, l]) => sel(n, l, [["1", "Có"], ["0", "Không"]])).join("")}${sel("officer_id", "Cán bộ phụ trách (web hiện tên, bấm Liên hệ mới thấy số)", officersHere().map(u => [u.id, u.phone ? `${u.name} – ${u.phone}` : u.name]), "Không gán, dùng hotline công ty")}${"supplier" in o || !o.id ? sel("supplier", "Đơn vị tuyển (khách thấy)", [["company", "Công ty trực tiếp tuyển"], ["other", "Đơn vị khác tuyển"]], o.group_id ? "Theo lựa chọn của nhóm Zalo" : "Chưa rõ, khách thấy: đang cập nhật") : ""}
      <label class="check"><input type="checkbox" name="urgent" ${o.urgent ? "checked" : ""}> Tuyển gấp</label><label class="check"><input type="checkbox" name="fast_visa" ${o.fast_visa ? "checked" : ""}> Bay nhanh, đủ giấy tờ</label>${o.salary_assumed ? '<label class="check"><input type="checkbox" name="salary_assumed" checked> Lương đang tạm ghi. Bỏ dấu này khi đã hỏi được lương thật</label>' : ""}${area("summary", "Nội dung công việc")}${area("requirements", "Yêu cầu", 2)}</div>`;
  }
  function readOrder(f) {
    const o = {}, nums = ["base_salary_ntd", "total_income_min_ntd", "total_income_max_ntd", "total_slots", "age_min", "age_max", "height_male", "height_female", "weight_male", "weight_female"];
    for (const e of f.elements) if (e.name) o[e.name] = e.type === "checkbox" ? e.checked : e.value.trim();
    for (const k of nums) o[k] = o[k] === "" ? null : Number(o[k]);
    for (const [k] of TRI) o[k] = o[k] === "" ? null : o[k] === "1";
    for (const k of ["industry", "region", "county", "gender", "deadline", "interview_date", "officer_id"]) o[k] = o[k] || null;
    return o;
  }
  const machinePanel = s => `<div class="panel"><h2>Máy đang chạy web</h2><p style="margin:0 0 6px;"><strong>${esc(s.machine)}</strong>, chạy từ ${when(s.started_at)}${s.version ? `, bản <code>${esc(s.version)}</code>` : ""}.</p>
    <p class="muted">${s.auto_update ? "Bản sửa trên GitHub tự lên web sau vài phút." : "Máy này chưa tự lấy bản sửa từ GitHub."} ${s.offsite_at ? `Dữ liệu được chép về máy tính lần gần nhất ${when(s.offsite_at)}.` : "Dữ liệu chưa được chép về máy tính lần nào."}${s.free_disk_mb !== null ? ` Ổ đĩa còn ${nf(s.free_disk_mb)} MB.` : ""}</p>${s.updates.length ? `<p class="muted">${s.updates.map(esc).join("<br>")}</p>` : ""}
    <div class="row"><button class="btn btn-outline" data-act="slog">Chép nhật ký gửi Claude</button>${s.can_move ? '<button class="btn btn-outline" data-act="move">Chuyển web sang điện thoại Android</button>' : ""}</div></div>`;
  function moveBox() {
    dialog({ title: "Chuyển web sang điện thoại Android", small: true, foot: '<button class="btn btn-brand">Tạo lệnh chuyển</button>',
      body: `<p style="margin:0;">Mở trang này <strong>trên chính điện thoại sẽ giữ web</strong>. Điện thoại đã cài ứng dụng Termux.</p>${field("password", "Nhập lại mật khẩu của anh/chị", "password", 'autocomplete="current-password" required')}<p class="muted" style="margin:0;">Web ở máy cũ chỉ dừng khi điện thoại đã mở thử được. Điện thoại không lên được web thì máy cũ tự chạy lại sau khoảng 10 phút.</p>`,
      onSubmit: async f => {
        const r = await api("POST", "/admin/move", { password: f.elements.password.value }), web = r.origin || location.origin;
        copyBox("Lệnh chuyển web", "Chép dòng này, mở Termux, giữ ngón tay trên màn hình đen, chọn Paste rồi bấm Enter. Dùng được 30 phút. Không gửi cho ai: ai có dòng này lấy được toàn bộ dữ liệu.", `curl -fsSL https://raw.githubusercontent.com/hoanqt/taiwanwork-pro/claude/he-thong-that/scripts/dien-thoai/cai-dat.sh | bash -s -- ${web} ${r.code}`, '<p class="muted">Không đóng Termux cho đến khi hiện chữ XONG.</p>');
        return false;
      } });
  }

  const NAMES = { title: "Tên đơn", company_name: "Nhà máy", region: "Khu vực", county: "Huyện", industry: "Ngành", gender: "Giới tính", total_slots: "Số lượng", age_min: "Tuổi từ", age_max: "Tuổi đến", base_salary_ntd: "Lương cơ bản", fee_text: "Chi phí", housing_text: "Ăn ở", overtime_text: "Tăng ca", deadline: "Hạn nộp", summary: "Công việc", supplier: "Đơn vị tuyển", salary_assumed: "Lương tạm ghi", requirements: "Yêu cầu", officer_id: "Cán bộ phụ trách", status: "Trạng thái", role: "Vai trò", market: "Bên làm việc" };
  function compare(o) {
    if (!o.similar || !o.similar.order) return "";
    const d = Object.keys(NAMES).filter(k => k !== "status" && k in o.similar.order && (o[k] ?? "") !== (o.similar.order[k] ?? ""));
    return `<details open><summary><strong>So với đơn ${esc(o.similar.code)} đang có (giống ${o.similar.score}%)</strong></summary><div class="tablewrap"><table class="t cmp"><thead><tr><th></th><th>Đơn đang có</th><th>Đơn này</th></tr></thead><tbody>${d.map(k => `<tr><td>${NAMES[k]}</td><td>${esc(o.similar.order[k] ?? "Chưa ghi")}</td><td>${esc(o[k] ?? "Chưa ghi")}</td></tr>`).join("") || '<tr><td colspan="3">Các trường chính giống nhau.</td></tr>'}</tbody></table></div></details>`;
  }
  // ---------- Nguồn của đơn: ai đăng tin, nhóm nào, ai lấy về web ----------
  const HOW = { manual: "Dán tin hoặc nhập tay", scan: "Quét nhóm Zalo", auto: "Web tự quét" };
  const posterName = s => (s.poster ? esc(s.poster) : "Chưa rõ tên");
  const originLine = s => `<div class="src">Người đăng: <button class="link" data-act="by" data-k="poster" data-v="${esc(s.poster_key)}">${posterName(s)}</button> • Nguồn: <button class="link" data-act="by" data-k="source" data-v="${esc(s.source_key)}">${esc(s.source_name)}</button>${s.posted_at ? ` • ${when(s.posted_at)}` : ""}<br>Lấy về web: <button class="link" data-act="by" data-k="importer" data-v="${esc(s.importer_key)}">${esc(s.importer || "Chưa rõ")}</button> • ${when(s.imported_at)}${s.again.length ? ` • Có ${s.again.length} nơi khác cũng đăng` : ""}</div>`;
  const originBox = o => {
    const s = o.origin; if (!s) return "";
    const rows = [["Người đăng tin", `${posterName(s)}${s.posted_at ? `, ${when(s.posted_at)}` : ""}`], ["Nguồn đơn", esc(s.source_name)], ["Lấy về web", `${esc(s.importer || "Chưa rõ")}, ${when(s.imported_at)} (${HOW[s.how].toLowerCase()})`], ...(s.group_added_by ? [["Thêm nhóm vào web", `${esc(s.group_added_by)}, ${when(s.group_added_at)}`]] : []), ...(s.again.length ? [["Cũng đăng tin này", s.again.map(a => `${esc(a.poster || "Chưa rõ tên")} – ${esc(a.group_name)}${a.at ? `, ${when(a.at)}` : ""}`).join("<br>")]] : [])];
    return `<dl class="origin">${rows.map(([l, v]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  };
  async function editOrder(id, done) {
    const { order: o } = await api("GET", `/admin/orders/${id}`);
    const editable = o.status !== "archived" && (may(o.status === "pending" ? "orders.edit_unpublished" : "orders.edit_published") || (may("orders.edit_own") && o.officer_id === me.id)), pub = may("orders.publish") && o.status === "pending";
    dialog({ title: `${o.code} (#${o.id})`, body: `<div class="row">${st(o.status)}</div>${originBox(o)}${o.pending_reasons.length ? `<ul class="reasons">${o.pending_reasons.map(r => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}${compare(o)}${o.raw_text ? `<details><summary><strong>Tin gốc trong nhóm</strong> <span class="muted">(chỉ nội bộ thấy)</span></summary><pre class="raw">${esc(o.raw_text)}</pre></details>` : ""}<fieldset ${editable ? "" : "disabled"} style="border:0;padding:0;margin:0;">${orderForm(o, o.missing)}</fieldset>`,
      foot: `<button type="button" class="btn btn-outline" data-close>Đóng</button>${editable ? `<button class="btn btn-outline" value="save">Lưu</button>` : ""}${editable && pub ? `<button class="btn btn-brand" value="publish">Lưu và đăng</button>` : ""}`,
      onSubmit: async (f, how) => { await api("PATCH", `/admin/orders/${id}`, { ...readOrder(f), version: o.version }); if (how === "publish") await api("POST", `/admin/orders/${id}/publish`); toast(how === "publish" ? "Đã đăng đơn lên web." : "Đã lưu."); (done || refresh)(); } });
  }
  const refresh = () => { if (["orders", "overview"].includes(page)) go(page, ordersState); };
  function newOrder(draft = {}, done) {
    dialog({ title: "Tạo đơn", body: orderForm(draft, []), foot: `<button type="button" class="btn btn-outline" data-close>Đóng</button><button class="btn btn-outline" value="save">Lưu vào Chờ duyệt</button>${may("orders.publish") ? '<button class="btn btn-brand" value="publish">Đăng ngay</button>' : ""}`,
      onSubmit: async (f, how) => { const r = await api("POST", "/admin/orders", { ...readOrder(f), publish: how === "publish" }); toast(`Đã ${how === "publish" ? "đăng" : "lưu"} đơn ${r.order.code}.`); (done || refresh)(); } });
  }
  function pasteOrder(shared) {
    const canRead = !!(navigator.clipboard && navigator.clipboard.readText);
    dialog({ title: "Tạo đơn từ tin có sẵn", body: `${canRead ? '<button type="button" class="btn btn-zalo big" id="p-clip">Dán tin vừa sao chép từ Zalo</button>' : ""}<div class="f"><label for="p-text">Tin tuyển dụng</label><textarea class="textarea" id="p-text" name="text" rows="10" placeholder="Trong Zalo: nhấn giữ tin, chọn Sao chép, rồi dán vào đây"></textarea></div><div class="f"><label for="p-file">Hoặc chọn tệp Word (.docx) hoặc .txt</label><input type="file" id="p-file" accept=".docx,.txt"></div><div class="muted">Hệ thống chỉ điền thông tin có trong tin. Mục nào thiếu sẽ được tô vàng.</div>`, foot: `<button type="button" class="btn btn-outline" id="p-blank">Nhập tay từ đầu</button><button class="btn btn-brand">Đọc tin</button>`,
      onSubmit: async f => { const r = await api("POST", "/admin/orders/preview", { text: f.elements.text.value }); pickDraft(r.items); return false; } });
    if (typeof shared === "string" && shared) $("#p-text").value = shared;
    if (canRead) $("#p-clip").onclick = async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (!t) return toast("Chưa có tin nào được sao chép."); const e = $("#p-text"); e.value = e.value.trim() ? `${e.value.trim()}\n\n${t}` : t; } catch { toast("Điện thoại chưa cho đọc. Nhấn giữ vào ô bên dưới rồi chọn Dán."); $("#p-text").focus(); } };
    $("#p-blank").onclick = () => newOrder();
    $("#p-file").onchange = async e => { const x = e.target.files[0]; if (!x) return; try { $("#p-text").value = (await api("POST", `/admin/orders/read-file?name=${encodeURIComponent(x.name)}`, x, { raw: true })).text; } catch (err) { toast(err.message); } };
  }
  function pickDraft(items) {
    if (items.length === 1) return newOrder(items[0].order);
    dialog({ title: `Tin có ${items.length} đơn`, body: items.map((d, i) => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--border);padding-bottom:10px;"><div class="grow"><strong>${esc(d.order.title)}</strong><div class="muted">${d.missing.length ? `Thiếu: ${esc(d.missing.join(", "))}` : "Đủ thông tin bắt buộc"}${d.similar ? ` • Giống ${esc(d.similar.code)} (${d.similar.score}%)` : ""}</div></div><button type="button" class="btn btn-brand btn-sm" data-i="${i}">Mở</button></div>`).join("") });
    $("#dlg form").onclick = e => { const b = e.target.closest("[data-i]"); if (b) newOrder(items[b.dataset.i].order, () => setTimeout(() => pickDraft(items), 0)); };
  }

  // ---------- Khách hàng ----------
  const dayOf = iso => when(iso).split(" ").pop();
  const callLinks = p => `<a class="btn btn-call btn-sm" href="tel:${esc(p)}">Gọi</a><a class="btn btn-zalo btn-sm" href="https://zalo.me/${esc(p.replace("+", ""))}" target="_blank" rel="noopener">Zalo</a>`;
  async function openLead(id) {
    const { lead: l } = await api("GET", `/admin/leads/${id}`), all = may("leads.all"), local = t => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
    const steps = Object.entries({ called: "Đã gọi", appointment: "Hẹn gọi lại", applied: "Nộp hồ sơ", passed: "Trúng tuyển", stopped: "Dừng" });
    const save = async patch => { await api("PATCH", `/admin/leads/${id}`, { ...patch, version: l.version }); toast("Đã lưu."); go(page); };
    dialog({ title: `Khách #${l.id}`, body: `<div class="lead-call"><div class="grow"><strong>${esc(l.name)}</strong> ${st(l.status, l.status_name)}${l.late ? ` ${st("late", "Quá giờ")}` : ""}<br><b>${esc(l.phone)}</b></div>${l.phone ? callLinks(l.phone) : ""}</div>
      <dl class="origin">${[["Đơn quan tâm", l.order_id ? `<a href="${l.market === "chau_au" ? "/hai-ben/chau-au" : ""}/don/${l.order_id}" target="_blank" rel="noopener">${esc(l.order_title)}</a>` : "Chưa chọn đơn"], ["Muốn được gọi", esc(l.call_slot)], ...(l.due_at ? [[l.status === "appointment" ? "Hẹn lúc" : "Gọi trước", when(l.due_at)]] : []), ["Đến từ", `${esc(l.source_name)}, ${when(l.created_at)}`], ["Phụ trách", esc(l.officer_name || "Chưa chia")], ["Nhận tin đơn mới", l.want_news ? "Có" : "Không"], ...(l.erased ? [] : [["Tự xóa ngày", `${dayOf(l.delete_at)}, nếu không có liên hệ mới`]])].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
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

  const NO_FILTER = { q: "", source: "", poster: "", importer: "", page: 1 };
  let ordersState = { status: "pending", ...NO_FILTER }, sourcesState = { by: "group", q: "" }, leadsState = { status: "todo", officer: "", q: "", page: 1 }, insightDays = 7;
  const VIEW = {
    async overview(m, _a, ok) {
      const o = await api("GET", "/admin/overview"); if (!ok()) return;
      badge("orders", o.orders.pending); badge("users", o.applications || 0); if (o.leads) badge("leads", o.leads.todo);
      m.innerHTML = `${installPanel()}<div class="head"><h1>Tổng quan</h1><div class="row">${may("orders.create") ? '<button class="btn btn-outline" data-act="paste">Tạo đơn</button>' : ""}${may("scan.run") ? '<button class="btn btn-brand" data-act="scan">Quét đơn</button>' : ""}</div></div>
        ${o.warnings.map(w => `<div class="warn"><span>${esc(w.text)}</span>${pageOf(w.page) ? `<button class="btn btn-outline btn-sm" data-act="to" data-p="${w.page}">Xử lý</button>` : ""}</div>`).join("")}
        ${o.leads ? `<div class="nums" style="margin-top:14px;">${[["todo", "Khách cần gọi"], ["late", "Quá giờ gọi"], ...(may("leads.all") ? [["unassigned", "Khách chưa chia"]] : [])].map(([k, l]) => `<button data-act="lead" data-s="${k}"><b>${nf(o.leads[k])}</b><span>${l}</span></button>`).join("")}</div>` : ""}
        <div class="nums" style="margin-top:14px;">${[["published", "Đơn đang đăng"], ["pending", "Chờ duyệt"], ["closed", "Hết hạn"], ["archived", "Lưu trữ"]].map(([k, l]) => `<button data-act="list" data-s="${k}"><b>${nf(o.orders[k])}</b><span>${l}</span></button>`).join("")}<div><b>${nf(o.groups)}</b><span>Nhóm Zalo đang dùng</span></div></div>
        <div class="panel"><h2>Lần quét gần nhất</h2>${o.last_scan ? `<p class="muted" style="margin-top:0;">${st(o.last_scan.status)} ${when(o.last_scan.started_at)} • ${esc(o.last_scan.user_name)}${o.last_scan.duration_ms !== null ? ` • ${dur(o.last_scan.duration_ms)}` : ""}</p>${scanTable(o.last_scan)}` : '<p class="muted">Chưa có lần quét nào.</p>'}</div>${AU.sidesTable(o.sides)}
        <p class="muted">Tự động đăng: <strong>${o.auto_publish ? "bật" : "tắt"}</strong>. Tự quét: <strong>${o.auto_scan_minutes ? `mỗi ${o.auto_scan_minutes} phút` : "tắt"}</strong>. Trợ lý: <strong>${o.agent_ai ? "có dùng AI" : "trả lời theo luật, không cần khóa AI"}</strong>.</p>`;
      act(m, { ...installActs, paste: () => pasteOrder(), scan: () => go("scan"), to: d => go(d.p), side: d => setSide(d.s), lead: d => go("leads", { status: d.s, officer: "", q: "", page: 1 }), list: d => go("orders", { ...NO_FILTER, status: d.s }), items: showItems });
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
      m.innerHTML = `<div class="head"><h1>Khách hàng${side === "chau_au" ? " châu Âu" : ""}</h1>${all ? '<button class="btn btn-outline" data-act="xlsx">Tải Excel</button>' : ""}</div>
        ${r.form_open ? "" : `<div class="warn"><span>Nút Tư Vấn Miễn Phí trên web đang tắt nên chưa có khách mới.</span>${may("settings.manage") ? '<button class="btn btn-outline btn-sm" data-act="set">Mở Cài đặt</button>' : ""}</div>`}
        <div class="tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" aria-selected="${k === q.status}" data-act="tab" data-s="${k}">${l} (${nf(r.counts[k])})</button>`).join("")}</div>
        <input class="input" id="lq" type="search" placeholder="Tìm tên, 3 số cuối trở lên, tên đơn..." value="${esc(q.q)}" aria-label="Tìm khách">
        ${all ? `<div class="bysrc"><select class="select" id="lo" aria-label="Lọc theo cán bộ">${opt("", "Mọi cán bộ", q.officer)}${care.map(u => opt(u.id, u.name, q.officer)).join("")}</select></div>` : ""}
        ${q.status === "expiring" ? '<p class="muted">Web đã hứa với khách là tự xóa khi lâu không liên hệ. Còn tư vấn thì gọi lại và ghi kết quả, hạn xóa sẽ tính lại từ đầu.</p>' : ""}
        <div class="panel" style="margin-top:12px;">${r.leads.map(l => `<div class="item"><span></span><div><div class="row">${st(l.status, l.status_name)}${l.late ? st("late", "Quá giờ") : ""}${l.expiring ? st("late", `Xóa ngày ${dayOf(l.delete_at)}`) : ""}<strong>${esc(l.name)}</strong><span class="muted">${esc(l.phone)}</span></div>
          <h3>${l.order_title ? esc(l.order_title) : "Chưa chọn đơn"}</h3><div class="muted">${["new", "appointment"].includes(l.status) && l.due_at ? `${l.status === "appointment" ? "Hẹn" : "Gọi trước"} <strong>${when(l.due_at)}</strong> • ` : ""}${esc(l.call_slot)}<br>${esc(l.source_name)}, ${when(l.created_at)}${l.who === "ctv" ? " • Cộng tác viên" : ""}${all ? ` • ${l.officer_id ? `Phụ trách: ${esc(l.officer_name || "tài khoản đã xóa")}${l.officer_off ? " (đang khóa)" : ""}` : "<strong>Chưa chia cho ai</strong>"}` : ""}</div></div>
          <div class="acts">${l.phone_full && l.phone ? callLinks(l.phone) : ""}<button class="btn btn-brand btn-sm" data-act="open" data-id="${l.id}">Mở</button></div></div>`).join("") || '<p class="muted" style="margin:0;">Không có khách nào ở mục này.</p>'}</div>
        ${r.total > r.size ? `<div class="row" style="justify-content:center;"><button class="btn btn-outline" data-act="pg" data-d="-1" ${q.page <= 1 ? "disabled" : ""}>Trang trước</button><span>Trang ${q.page}/${Math.ceil(r.total / r.size)}</span><button class="btn btn-outline" data-act="pg" data-d="1" ${q.page * r.size >= r.total ? "disabled" : ""}>Trang sau</button></div>` : ""}
        ${rep && rep.total ? `<div class="panel"><h2>${rep.days} ngày qua</h2><div class="tablewrap"><table class="t stack"><thead><tr><th>Cán bộ</th><th>Khách</th><th>Gọi đúng giờ</th><th>Nộp hồ sơ</th><th>Trúng tuyển</th></tr></thead><tbody>${[...rep.officers, { name: "Tổng", ...rep, sum: true }].map(x => `<tr class="${x.sum ? "sum" : ""}"><td class="name"><strong>${esc(x.name)}</strong></td><td data-l="Khách">${nf(x.total)}</td><td data-l="Gọi đúng giờ">${share(x.on_time)}</td><td data-l="Nộp hồ sơ">${nf(x.applied)}</td><td data-l="Trúng tuyển">${nf(x.passed)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}`;
      act(m, { set: () => go("settings"), tab: d => go("leads", { status: d.s, page: 1 }), pg: d => go("leads", { page: q.page + Number(d.d) }), open: d => openLead(d.id), xlsx: () => confirmBox("Tải danh sách khách?", "Tệp có tên và số điện thoại đầy đủ của mọi khách. Hãy cất ở nơi an toàn, không gửi qua nhóm chat. Khi web tự xóa khách, tệp đã tải vẫn còn, anh/chị nhớ xóa. Lần tải này được ghi vào nhật ký.", "Tải về", () => download(`/admin/leads/export.xlsx?market=${side}`, side === "chau_au" ? "khach-hang-chau-au.xlsx" : "khach-hang.xlsx")) });
      $("#lq").onchange = e => go("leads", { q: e.target.value, page: 1 }); if (all) $("#lo").onchange = e => go("leads", { officer: e.target.value, page: 1 });
    },

    async scan(m, arg, ok) {
      const [g, cur, hist, phone] = await Promise.all([api("GET", "/admin/groups"), api("GET", "/admin/scans/current"), api("GET", "/admin/scans?size=10"), api("GET", "/admin/zalo/phone-sync").catch(() => null)]); if (!ok()) return;
      const active = g.groups.filter(x => x.status === "active"), can = may("scan.run");
      const linked = g.zalo.state === "connected", handheld = matchMedia("(max-width: 860px)").matches, login = g.zalo.login_at ? ` (${when(g.zalo.login_at)})` : "";
      const startBox = can ? `<div class="panel" id="startbox"><h2>Quét tin mới</h2>${!active.length ? '<p>Chưa có nhóm nào đang dùng. Hãy thêm nhóm trong mục Nhóm Zalo trước.</p>' : `<div class="form"><div class="wide" id="gl"><label class="check"><input type="checkbox" id="all" checked> <strong>Tất cả ${active.length} nhóm đang dùng</strong></label>${active.map(x => `<label class="check"><input type="checkbox" class="g" value="${esc(x.id)}" checked> <span>${esc(x.name)} <span class="muted">${x.last_scan_at ? `quét lần trước ${when(x.last_scan_at)}` : "chưa quét lần nào"}</span></span></label>`).join("")}</div><div class="f"><label for="win">Khoảng thời gian</label><select class="select" id="win">${Object.entries(meta.windows).map(([k, l]) => opt(k, l, "new")).join("")}</select></div></div><p id="est" class="muted">Đang tính thời gian dự kiến...</p><button class="btn btn-brand" style="padding:12px 22px;font-size:15px;" data-act="start" ${g.zalo.state === "connected" ? "" : "disabled"}>Bắt đầu quét</button>${g.zalo.state === "connected" ? "" : `<div class="warn bad" style="margin-top:12px;"><span>Nối Zalo ở khung đầu trang trước đã.</span></div>`}`}</div>` : "";
      // Trên điện thoại đây là việc chính nên đứng đầu trang; trên máy tính đứng sau phần quét tin mới.
      const phoneBox = phone && linked && may("groups.manage") && active.length ? `<div class="panel" id="phone"><h2>${handheld ? "Quét tin trong Zalo trên điện thoại" : "Lấy tin cũ từ điện thoại"}</h2>
          <div class="pdays" role="group" aria-label="Lấy tin của mấy ngày">${[1, 2, 3, 7, 14].map(d => `<label><input type="radio" name="pd" value="${d}" ${d === 3 ? "checked" : ""}><span>${d} ngày</span></label>`).join("")}</div><button class="btn btn-brand big" data-act="phone">Quét đơn trong Zalo</button><div id="pst" role="status" aria-live="polite"></div>
          <p class="muted">Bấm quét, rồi mở Zalo ${zaloName(g.zalo.account)} trên điện thoại đang đăng nhập nó và bấm <strong>Đồng bộ ngay</strong>. Chỉ lấy tin của ${active.length} nhóm đang dùng, không lấy chat riêng.${g.zalo.phone_reader === "error" ? " <strong>Zalo vừa đổi cách gửi tin cũ nên phần này tạm hỏng. Tin mới vẫn đọc được.</strong>" : ""}${handheld ? "" : ` Dùng cho tin đăng trước lúc web kết nối Zalo${login}.`}</p></div>` : "";
      const heard = linked && g.zalo.heard ? `<p class="muted">Từ ${when(new Date(g.zalo.heard.since).toISOString())} nghe được ${nf(g.zalo.heard.group)} tin nhóm, trong đó ${nf(g.zalo.heard.kept)} tin của nhóm đang dùng.</p>` : "";
      m.innerHTML = `<div class="head"><h1>Quét đơn từ nhóm Zalo</h1>${may("orders.create") ? '<button class="btn btn-outline" data-act="paste">Dán tin Zalo</button>' : ""}</div><div class="panel" id="zl"><p class="muted" style="margin:0;">Đang xem Zalo...</p></div><div id="live"></div>
        ${handheld ? phoneBox + startBox : startBox + phoneBox}
        <div class="panel"><div class="head" style="margin-bottom:6px;"><h2 style="margin:0;">Lịch sử quét</h2><button class="btn btn-outline btn-sm" data-act="xlsx">Tải Excel</button></div><div id="hist"></div></div>`;
      const drawHist = h => { $("#hist").innerHTML = h.scans.filter(s => s.status !== "running").map((s, i) => `<details ${i === 0 && !(arg && arg.done) ? "open" : ""} style="border-top:1px solid var(--border);padding:10px 0;"><summary style="cursor:pointer;">${st(s.status)} <strong>${when(s.started_at)}</strong> • ${esc(s.user_name)} • ${esc(s.window_name)} • quét được ${s.total.found}, đăng ${s.total.published}, trùng ${s.total.duplicate}</summary>${s.message ? `<p class="muted">${esc(s.message)}</p>` : ""}${scanTable(s)}</details>`).join("") || '<p class="muted">Chưa có lần quét nào.</p>'; };
      drawHist(hist);
      const picked = () => $$(".g", m).filter(x => x.checked).map(x => x.value);
      const est = async () => { const e = $("#est"); if (!e) return; const ids = picked(); const b = $('[data-act="start"]'); if (!ids.length) { e.textContent = "Hãy chọn ít nhất một nhóm."; b.disabled = true; return; } b.disabled = g.zalo.state !== "connected"; try { const r = await api("POST", "/admin/scans/estimate", { group_ids: ids }); e.innerHTML = r.estimated_ms ? `Dự kiến xong trong khoảng <strong>${dur(r.estimated_ms)}</strong> cho ${r.groups} nhóm.` : "Chưa có lần quét nào để tính thời gian. Lần đầu hệ thống sẽ báo thời gian khi đang chạy."; } catch (err) { e.textContent = err.message; } };
      m.onchange = e => { if (e.target.id === "all") $$(".g", m).forEach(x => { x.checked = e.target.checked; }); else if (e.target.classList.contains("g")) $("#all").checked = $$(".g", m).every(x => x.checked); est(); };
      // Tiến trình lấy tin cũ: hỏi máy chủ 2 giây một lần cho đến khi điện thoại gửi xong hoặc báo lỗi.
      const zp = zaloPanel($("#zl"), ok, { note: heard, changed: () => { stopTimer(); go("scan"); } }), who = linked ? zaloName(g.zalo.account) : "", swapBtn = may("zalo.connect") ? '<button class="btn btn-outline btn-sm" data-act="zqr">Nối Zalo khác</button>' : "";
      let phoneT = null, shown = "", ran = false;
      const drawPhone = p => {
        const e = $("#pst"); if (!e || !p || p.state === "idle") return; const run = p.state === "running", wait = run && p.step !== "receiving", here = TWApp.phone();
        const sig = JSON.stringify([p.state, p.step, p.text, p.message]); $('[data-act="phone"]', m).disabled = run;
        if (sig !== shown) {
          shown = sig;
          const help = wait ? `${here ? openZalo("Mở Zalo trên máy này") : ""}<div class="wide muted">Hộp hỏi chỉ hiện trên điện thoại đang đăng nhập Zalo ${who}. ${here ? "Zalo mở ra mà là tài khoản khác hoặc đòi đăng nhập thì cầm đúng điện thoại kia, hoặc nối Zalo của máy này:" : "Không còn dùng Zalo đó thì nối Zalo khác:"} ${swapBtn}</div>`
            : p.state === "error" && p.phone_side ? `<ol class="ins-steps wide"><li>Mở Zalo trên điện thoại, vào <strong>Cá nhân</strong> xem có đúng là ${who} không.</li><li>Đúng rồi: để Zalo mở trên màn hình, quay lại bấm <strong>Quét đơn trong Zalo</strong>.</li><li>Khác tài khoản: ${swapBtn || "nhờ Super Admin nối Zalo của máy này."}</li></ol>` : "";
          e.innerHTML = `<div class="warn${p.state === "error" ? " bad" : p.state === "done" ? " okbox" : ""}"><span>${esc(p.text || p.message)} <span class="muted" id="pwait" aria-hidden="true"></span></span>${help}</div>`;
        }
        const w = $("#pwait"); if (w) w.textContent = run ? `Đã chờ ${dur(Date.now() - Date.parse(p.started_at))}.` : "";
      };
      const pollPhone = async () => { clearTimeout(phoneT); if (!ok()) return; const p = await api("GET", "/admin/zalo/phone-sync").catch(() => null); if (!ok()) return; clearTimeout(phoneT); drawPhone(p); if (!p || p.state === "running") { ran ||= !!p; phoneT = setTimeout(pollPhone, 2000); } else if (p.state === "done" && p.saved && ran) { stopTimer(); go("scan"); } };
      if (phone) { drawPhone(phone); if (phone.state === "running") pollPhone(); }
      // Vừa từ Zalo quay lại thì cập nhật ngay, không đợi nhịp hỏi máy chủ đã bị điện thoại làm chậm.
      const back = () => { if (!ok()) return document.removeEventListener("visibilitychange", back); if (!document.hidden) { if (linked) pollPhone(); zp.tick(); } };
      document.addEventListener("visibilitychange", back); zp.tick();
      let watching = null;
      const drawLive = v => {
        const p = v.progress, L = $("#live");
        L.innerHTML = `<div class="panel live" aria-live="polite"><div class="head" style="margin-bottom:0;"><h2 style="margin:0;">Đang quét nhóm ${p.group_index}/${p.group_total}: ${esc(p.group_name)}</h2>${can ? `<button class="btn btn-danger btn-sm" data-act="cancel" data-id="${v.id}" ${p.cancelling ? "disabled" : ""}>${p.cancelling ? "Đang dừng..." : "Hủy quét"}</button>` : ""}</div>
          <div class="bar" role="progressbar" aria-valuenow="${p.percent}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p.percent}%"></i></div>
          <p style="margin:0 0 12px;">${p.percent}% • Đã chạy ${dur(p.elapsed_ms)} • ${p.eta_ms === null ? "Đang tính thời gian còn lại..." : `Còn khoảng ${dur(p.eta_ms)}`} <span class="muted">• ${p.phase === "fetch" ? `đang tải tin từ Zalo (${nf(p.fetched)} tin)` : `đang đọc tin ${nf(p.processed)}/${nf(p.to_process)}`}</span></p>
          <div class="nums" style="margin:0;">${[["found", "Đơn quét được"], ["published", "Đã đăng"], ["duplicate", "Trùng, không đăng"], ["pending", "Chờ duyệt"], ["expired", "Hết hạn"], ["error", "Lỗi"]].map(([k, l]) => `<div><b>${nf(v.total[k])}</b><span>${l}</span></div>`).join("")}</div></div>`;
      };
      const poll = async () => {
        if (!ok()) return;
        try {
          const c = (await api("GET", "/admin/scans/current")).scan; if (!ok()) return;
          if (c) { watching = c.id; drawLive(c); const s = $("#startbox"); if (s) s.classList.add("hidden"); }
          else if (watching) {
            toast("Đã quét xong."); return go("scan", { done: watching });
          }
        } catch (err) { if (ok() && me) toast(err.message); }
        if (ok() && me) timer = setTimeout(poll, watching ? 1500 : 6000);
      };
      act(m, { ...zp.acts, paste: () => pasteOrder(), phone: async () => { drawPhone(await api("POST", "/admin/zalo/phone-sync", { days: Number($("input[name=pd]:checked", m).value) })); phoneT = setTimeout(pollPhone, 300); }, start: async () => { const all = $("#all").checked; await api("POST", "/admin/scans", { group_ids: all ? [] : picked(), window: $("#win").value }); stopTimer(); await poll(); }, cancel: async d => { drawLive(await api("POST", `/admin/scans/${d.id}/cancel`)); }, items: showItems, review: () => go("orders", { status: "pending", ...NO_FILTER }), xlsx: () => download("/admin/scans/export.xlsx", "lich-su-quet.xlsx") });
      if (can && active.length) est();
      if (arg && arg.done) {
        const v = await api("GET", `/admin/scans/${arg.done}`); if (!ok()) return;
        $("#live").innerHTML = `<div class="panel"><div class="warn ${v.status === "done" ? "okbox" : "bad"}"><strong>${v.status === "done" ? "Quét xong" : S[v.status]} ${v.groups.length} nhóm trong ${dur(v.duration_ms)}: quét được ${v.total.found} đơn, đã đăng ${v.total.published}, trùng không đăng ${v.total.duplicate}, chờ duyệt ${v.total.pending}${v.total.expired ? `, hết hạn ${v.total.expired}` : ""}${v.total.error ? `, lỗi ${v.total.error}` : ""}.</strong>${v.total.pending ? '<button class="btn btn-brand btn-sm" data-act="review">Xem đơn chờ duyệt</button>' : ""}</div>${v.message ? `<p>${esc(v.message)}</p>` : ""}${scanTable(v)}</div>`;
      }
      if (cur.scan) watching = cur.scan.id; await poll();
    },

    async orders(m, arg, ok) {
      if (arg) ordersState = { ...ordersState, ...arg }; const q = ordersState;
      const [r, g] = await Promise.all([api("GET", `/admin/orders?${new URLSearchParams(q)}`), api("GET", "/admin/sources")]); if (!ok()) return;
      const filtered = !!(q.q || q.source || q.poster || q.importer), num = s => (filtered ? r.found : r.counts)[s], all = Object.keys(r.counts).reduce((t, s) => t + num(s), 0);
      const pickBy = (k, label, list) => `<select class="select" data-f="${k}" aria-label="${label}">${opt("", label, q[k])}${list.map(x => opt(x.key, `${x.name || "Chưa rõ"} (${nf(x.n)})`, q[k])).join("")}</select>`;
      badge("orders", r.counts.pending);
      const btn = (o, a, l, c = "btn-outline") => `<button class="btn ${c} btn-sm" data-act="${a}" data-id="${o.id}">${l}</button>`;
      const bulk = q.status === "pending" && may("orders.publish") && r.orders.length > 0;
      m.innerHTML = `<div class="head"><h1>Đơn hàng</h1>${may("orders.create") ? '<button class="btn btn-brand" data-act="paste">Tạo đơn</button>' : ""}</div>
        <div class="tabs" role="tablist"><button role="tab" aria-selected="${q.status === "all"}" data-act="tab" data-s="all">Tất cả (${nf(all)})</button>${["pending", "published", "closed", "archived"].map(s => `<button role="tab" aria-selected="${s === q.status}" data-act="tab" data-s="${s}">${S[s]} (${nf(num(s))})</button>`).join("")}</div>
        <input class="input" id="q" type="search" placeholder="Tìm mã đơn, nhà máy, người đăng, nhóm Zalo..." value="${esc(q.q)}" aria-label="Tìm đơn">
        <div class="bysrc">${pickBy("source", "Mọi nguồn", g.facets.group)}${pickBy("poster", "Mọi người đăng", g.facets.poster)}${pickBy("importer", "Mọi người lấy về", g.facets.importer)}${filtered ? '<button class="btn btn-outline btn-sm" data-act="nofilter">Bỏ lọc</button>' : ""}</div>
        ${bulk ? `<div class="row" style="margin-bottom:10px;"><label class="check"><input type="checkbox" id="ca"> Chọn cả trang</label><button class="btn btn-brand btn-sm" data-act="bulk">Đăng các đơn đã chọn</button></div>` : ""}
        <div class="panel">${r.orders.map(o => `<div class="item">${bulk ? `<input type="checkbox" class="c" value="${o.id}" aria-label="Chọn đơn ${esc(o.code)}">` : "<span></span>"}<div><div class="row">${st(o.status, o.status === "closed" && !o.closed_reason ? "Đã tuyển xong" : "")}<strong>${esc(o.code)}</strong></div><h3>${esc(o.title)}</h3><div class="muted">${esc([o.county || o.region || "Chưa rõ nơi làm", o.industry || "Chưa rõ ngành", o.total_slots ? `${o.total_slots} ${o.gender || "người"}` : "Chưa ghi số lượng", o.base_salary_ntd ? `${nf(o.base_salary_ntd)} NT$${o.salary_assumed ? " (tạm ghi)" : ""}` : "Chưa ghi lương", o.deadline ? `hạn ${day(o.deadline)}` : ""].filter(Boolean).join(" • "))}</div>${originLine(o.origin)}${o.status === "pending" && o.pending_reasons.length ? `<ul class="reasons">${o.pending_reasons.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${o.status === "archived" ? `<div class="muted">${esc(o.archived_reason)}</div>` : ""}${o.status === "closed" && o.closed_reason ? `<div class="muted">${o.closed_reason === "old" ? `Tự hết hạn vì đăng từ ${when(o.posted_at)}. Còn tuyển thì bấm Đăng lại.` : "Tự hết hạn vì quá hạn nộp hồ sơ."}</div>` : ""}</div>
          <div class="acts">${btn(o, "open", "Xem, sửa")}${o.status === "pending" && may("orders.publish") ? btn(o, "publish", "Đăng", "btn-brand") : ""}${o.status === "published" && may("orders.publish") ? btn(o, "close", "Đã tuyển xong") : ""}${o.status === "closed" && may("orders.publish") ? btn(o, "publish", "Đăng lại") : ""}${o.status === "archived" && may("orders.archive") ? btn(o, "restore", "Khôi phục") : ""}${o.status !== "archived" && may("orders.archive") ? btn(o, "archive", "Lưu trữ") : ""}</div></div>`).join("") || '<p class="muted" style="margin:0;">Không có đơn nào ở mục này.</p>'}</div>
        ${r.total > r.size ? `<div class="row" style="justify-content:center;"><button class="btn btn-outline" data-act="pg" data-d="-1" ${q.page <= 1 ? "disabled" : ""}>Trang trước</button><span>Trang ${q.page}/${Math.ceil(r.total / r.size)}</span><button class="btn btn-outline" data-act="pg" data-d="1" ${q.page * r.size >= r.total ? "disabled" : ""}>Trang sau</button></div>` : ""}`;
      const does = (a, msg) => async d => { await api("POST", `/admin/orders/${d.id}/${a}`); toast(msg); go("orders"); };
      act(m, { paste: () => pasteOrder(), open: d => editOrder(d.id), tab: d => go("orders", { status: d.s, page: 1 }), by: d => go("orders", { ...NO_FILTER, status: "all", [d.k]: d.v }), nofilter: () => go("orders", NO_FILTER), pg: d => go("orders", { page: q.page + Number(d.d) }), publish: does("publish", "Đã đăng đơn."), close: does("close", "Đã đánh dấu tuyển xong."), restore: does("restore", "Đã khôi phục về Chờ duyệt."), archive: d => { confirmBox("Lưu trữ đơn?", "Đơn sẽ rời khỏi web nhưng vẫn khôi phục được trong mục Lưu trữ.", "Lưu trữ", () => does("archive", "Đã lưu trữ.")(d)); },
        bulk: () => { const ids = $$(".c", m).filter(x => x.checked).map(x => Number(x.value)); if (!ids.length) return toast("Hãy chọn ít nhất một đơn."); confirmBox(`Đăng ${ids.length} đơn?`, "Các đơn này sẽ hiện công khai trên web. Đơn thiếu thông tin hoặc hết hạn sẽ không được đăng.", "Đăng", async () => { const x = await api("POST", "/admin/orders/bulk", { ids, action: "publish" }); go("orders"); if (x.failed.length) { dialog({ title: `Đã đăng ${x.ok} đơn, ${x.failed.length} đơn chưa đăng được`, body: `<ul>${x.failed.map(y => `<li><strong>${esc(y.code)}</strong>: ${esc(y.reason)}</li>`).join("")}</ul>` }); return false; } toast(`Đã đăng ${x.ok} đơn.`); }); } });
      let deb; $("#q").oninput = e => { clearTimeout(deb); deb = setTimeout(async () => { await go("orders", { q: e.target.value, page: 1 }); const i = $("#q"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 450); };
      $$("[data-f]", m).forEach(e => { e.onchange = () => go("orders", { [e.dataset.f]: e.value, page: 1 }); });
      if (bulk) $("#ca").onchange = e => $$(".c", m).forEach(x => { x.checked = e.target.checked; });
    },

    async sources(m, arg, ok) {
      if (arg) sourcesState = { ...sourcesState, ...arg }; const q = sourcesState, r = await api("GET", `/admin/sources?${new URLSearchParams(q)}`); if (!ok()) return;
      const TAB = { group: "Theo nhóm Zalo", poster: "Theo người đăng", importer: "Theo người lấy về" }, NAME = { group: "Nguồn", poster: "Người đăng", importer: "Lấy về" }, F = { group: "source", poster: "poster", importer: "importer" };
      const side = (v, list, i) => (list.length ? `<div class="src">${NAME[v]}: ${list.slice(0, 6).map(x => `<button class="link" data-act="see" data-k="${F[v]}" data-v="${esc(x.key)}" data-r="${i}">${esc(x.name || "Chưa rõ tên")}</button> (${nf(x.n)})`).join(", ")}${list.length > 6 ? ` và ${list.length - 6} ${v === "group" ? "nguồn" : "người"} khác` : ""}</div>` : "");
      m.innerHTML = `<div class="head"><h1>Nguồn đơn</h1></div><p class="muted">Đơn nào của nhóm Zalo nào, ai đăng tin, ai lấy về web. Chỉ cán bộ đã đăng nhập thấy, khách không thấy.</p>
        <div class="tabs" role="tablist">${Object.entries(TAB).map(([k, l]) => `<button role="tab" aria-selected="${k === r.by}" data-act="tab" data-s="${k}">${l}</button>`).join("")}</div>
        <input class="input" id="sq" type="search" placeholder="Tìm tên nhóm hoặc tên người..." value="${esc(q.q)}" aria-label="Tìm nguồn" style="margin-bottom:14px;">
        <div class="panel">${r.rows.map((x, i) => `<div class="item"><span></span><div><div class="row"><strong>${esc(x.name || "Chưa rõ tên")}</strong>${x.status === "paused" || x.status === "removed" ? st("paused", x.status === "removed" ? "Đã gỡ" : "Tạm dừng") : ""}</div><div class="muted">${nf(x.total)} đơn: ${nf(x.published)} đang đăng, ${nf(x.pending)} chờ duyệt, ${nf(x.closed)} hết hạn${x.archived ? `, ${nf(x.archived)} lưu trữ` : ""}${x.last_at ? ` • tin mới nhất ${when(x.last_at)}` : ""}</div>${Object.entries(x.sides).map(([v, list]) => side(v, list, i)).join("")}${x.zalo ? `<div class="src">Thêm nhóm vào web: ${esc(x.added_by || "chưa rõ")}, ${when(x.added_at)}${x.last_scan_at ? ` • quét gần nhất ${when(x.last_scan_at)}` : " • chưa quét lần nào"}</div>` : ""}</div><div class="acts">${x.total ? `<button class="btn btn-outline btn-sm" data-act="open" data-r="${i}">Xem ${nf(x.total)} đơn</button>` : ""}</div></div>`).join("") || '<p class="muted" style="margin:0;">Không tìm thấy nguồn nào.</p>'}</div>`;
      const open = f => go("orders", { ...NO_FILTER, status: "all", ...f });
      act(m, { tab: d => go("sources", { by: d.s }), open: d => open({ [F[r.by]]: r.rows[d.r].key }), see: d => open({ [F[r.by]]: r.rows[d.r].key, [d.k]: d.v }) });
      let deb; $("#sq").oninput = e => { clearTimeout(deb); deb = setTimeout(async () => { await go("sources", { q: e.target.value }); const i = $("#sq"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 450); };
    },

    async assistant(m, _a, ok) {
      const eu = side === "chau_au", h = await api("GET", `/agent/hello?market=${side}`); if (!ok()) return; let ctx = {}, hist = [], drafts = [], copies = [], busy = false;
      m.innerHTML = `<div class="head"><h1>${esc(h.name)}</h1></div>${eu ? '<p class="muted">Trợ lý trả lời theo thông tin và ghi chú của đơn châu Âu. Muốn trợ lý nói thêm điều gì thì viết vào Ghi chú của đơn.</p>' : ""}<div class="panel chat"><div class="log" aria-live="polite"><div class="ai">${esc(h.reply)}</div></div><div class="tabs" id="qk" style="margin:0 0 10px;">${h.quick_replies.map(t => `<button data-q>${esc(t)}</button>`).join("")}</div><form><textarea class="textarea" name="t" maxlength="8000" placeholder="Hỏi, hoặc dán tin tuyển dụng vào đây" aria-label="Tin nhắn"></textarea><button class="btn btn-brand">Gửi</button></form></div><p class="muted">${eu ? "Đính kèm hoặc kéo thả ảnh, PDF, Word, Excel vào khung chat: trợ lý đọc thành đơn ở mục Chờ duyệt, người có quyền bấm Đăng thì mới lên web." : "Trợ lý chỉ đọc và soạn nháp. Đơn chỉ được lưu khi bạn bấm nút."}</p>`;
      const log = $(".log", m), add = (c, html) => { const d = document.createElement("div"); d.className = c; d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; return d; };
      const send = async text => {
        if (!text || busy) return; busy = true; add("me", esc(text)); const w = add("ai", "Đang xử lý...");
        try {
          const r = await api("POST", "/agent", { market: side, message: text, history: hist.slice(-8), context: ctx }); ctx = r.context; hist.push({ role: "user", text }, { role: "assistant", text: r.reply });
          w.innerHTML = esc(r.reply) + r.proposals.map(p => { drafts.push(p.order); return `<div class="draft"><strong>${esc(p.order.title)}</strong><div class="muted">${p.missing.length ? `Thiếu: ${esc(p.missing.join(", "))}` : "Đủ thông tin bắt buộc"}</div>${p.blocked ? `<div class="err">${esc(p.blocked)}</div>` : `<div class="row" style="margin-top:8px;"><button class="btn btn-brand btn-sm" data-act="save" data-i="${drafts.length - 1}">Lưu vào Chờ duyệt</button><button class="btn btn-outline btn-sm" data-act="edit" data-i="${drafts.length - 1}">Sửa trước</button></div>`}</div>`; }).join("")
            + (r.draft ? (copies.push(r.draft.text), `<div class="draft"><pre class="raw">${esc(r.draft.text)}</pre><button class="btn btn-outline btn-sm" data-act="copy" data-i="${copies.length - 1}">Sao chép</button></div>`) : "") + r.staff_orders.slice(0, 5).map(o => `<div style="margin-top:6px;"><button class="link" data-act="open" data-id="${o.id}">Mở ${esc(o.code)}</button></div>`).join("");
        } catch (err) { w.textContent = err.message; } finally { busy = false; log.scrollTop = log.scrollHeight; }
      };
      const f = $("form", m), ta = f.elements.t; f.onsubmit = e => { e.preventDefault(); const v = ta.value.trim(); ta.value = ""; send(v); }; ta.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } };
      $("#qk").onclick = e => { if (e.target.matches("[data-q]")) send(e.target.textContent); };
      if (eu && may("orders.create")) AU.chat($(".chat", m), f, add);
      act(m, { save: async (d, b) => { const r = await api("POST", "/admin/orders", { ...drafts[d.i], publish: false }); b.parentElement.innerHTML = `<strong>Đã lưu đơn ${esc(r.order.code)} vào Chờ duyệt.</strong>`; }, edit: d => newOrder(drafts[d.i], () => {}), publish: d => AU.publish(d.id), open: d => (eu ? AU.editOrder(d.id, () => AU.redraw(d.id)) : editOrder(d.id, () => {})), copy: async d => { await navigator.clipboard.writeText(copies[d.i]); toast("Đã sao chép."); } });
    },

    /** Dùng chung cho hai bên: mỗi bên một danh sách nhóm riêng, đường dẫn riêng. */
    async groups(m, _a, ok) {
      const eu = side === "chau_au", base = eu ? "/admin/eu/groups" : "/admin/groups", here = eu ? "eugroups" : "groups", r = await api("GET", base); if (!ok()) return; const can = may("groups.manage"), SUP = [["", "Chưa chọn (khách thấy: Đang cập nhật)"], ["company", "Công ty trực tiếp tuyển"], ["other", "Đơn vị khác tuyển"]];
      m.innerHTML = `<div class="head"><h1>Nhóm Zalo${eu ? " bên Châu Âu" : ""}</h1>${can ? `<button class="btn btn-brand" data-act="add" ${r.zalo.state === "connected" ? "" : "disabled"}>Thêm nhóm</button>` : ""}</div><p class="muted">Hệ thống chỉ đọc các nhóm trong danh sách này. Mọi nhóm khác của tài khoản Zalo đều bị bỏ qua, không lưu tin.</p>${can && r.groups.some(g => g.supplier === "") ? '<div class="warn"><span>Hãy chọn ở từng nhóm: đơn do công ty trực tiếp tuyển hay của đơn vị khác. Khách sẽ thấy dòng này trong từng đơn.</span></div>' : ""}${r.zalo.state === "connected" ? "" : `<div class="warn bad"><span>${esc(r.zalo.message || "Chưa kết nối Zalo nên chưa thêm được nhóm.")}</span></div>`}
        <div class="panel">${r.groups.map(g => `<div class="item"><span></span><div><div class="row">${st(g.status)}<strong>${esc(g.name)}</strong></div><div class="muted">${g.member_count ? `${nf(g.member_count)} thành viên • ` : ""}${nf(g.order_count)} đơn, ${nf(g.published_count)} đang đăng • ${g.last_scan_at ? `quét ${when(g.last_scan_at)}` : "chưa quét"}${g.data_from ? ` • có dữ liệu từ ${when(g.data_from)}` : ""}<br>Phụ trách: ${esc(g.officer_name || "chưa gán, dùng hotline")} • Thêm bởi ${esc(g.added_by)} ngày ${when(g.added_at)}</div>${"supplier" in g ? `<label class="supplier"><span>Đơn trong nhóm này do ai tuyển?</span>${can ? `<select class="select" data-sup="${esc(g.id)}">${SUP.map(([k, l]) => opt(k, l, g.supplier)).join("")}</select>` : `<strong>${esc(SUP.find(x => x[0] === g.supplier)[1])}</strong>`}</label>` : ""}</div>${can ? `<div class="acts"><button class="btn btn-outline btn-sm" data-act="officer" data-id="${esc(g.id)}">Gán phụ trách</button><button class="btn btn-outline btn-sm" data-act="toggle" data-id="${esc(g.id)}" data-s="${g.status === "active" ? "paused" : "active"}">${g.status === "active" ? "Tạm dừng" : "Dùng lại"}</button><button class="btn btn-danger btn-sm" data-act="del" data-id="${esc(g.id)}">Gỡ nhóm</button></div>` : ""}</div>`).join("") || '<p class="muted" style="margin:0;">Chưa có nhóm nào. Bấm Thêm nhóm để chọn từ danh sách nhóm của tài khoản Zalo.</p>'}</div>`;
      $$("[data-sup]", m).forEach(e => { e.onchange = async () => { try { await api("PATCH", `${base}/${encodeURIComponent(e.dataset.sup)}`, { supplier: e.value }); toast("Đã lưu. Khách thấy ngay trong các đơn của nhóm."); } catch (err) { toast(err.message); } go(here); }; });
      const byId = id => r.groups.find(g => g.id === id), off = cur => `<div class="f"><label for="of">Cán bộ phụ trách đơn của nhóm</label><select class="select" name="officer" id="of">${opt("", "Không gán, dùng hotline", cur)}${officersHere().map(u => opt(u.id, u.phone ? `${u.name} – ${u.phone}` : u.name, cur)).join("")}</select></div>`;
      act(m, {
        add: async () => {
          const a = (await api("GET", `${base}/available?refresh=1`)).groups;
          dialog({ title: "Chọn nhóm để quét", body: `<input class="input" id="gs" type="search" placeholder="Tìm tên nhóm..." aria-label="Tìm nhóm"><div style="max-height:320px;overflow:auto;">${a.map(g => `<label class="check" data-n="${esc(g.name.toLowerCase())}"><input type="checkbox" name="g" value="${esc(g.id)}" ${g.added ? "checked disabled" : ""}> <span>${esc(g.name)} <span class="muted">${g.added ? "đã thêm" : g.member_count ? `${nf(g.member_count)} thành viên` : ""}</span></span></label>`).join("") || "Tài khoản Zalo này chưa tham gia nhóm nào."}</div>${off("")}`, foot: '<button class="btn btn-brand">Thêm các nhóm đã chọn</button>',
            onSubmit: async f => { const ids = $$('[name="g"]:checked:not(:disabled)', f).map(x => x.value); if (!ids.length) throw new Error("Hãy chọn ít nhất một nhóm."); const x = await api("POST", base, { ids, officer_id: val(f, "officer") || null }); toast(`Đã thêm ${x.added} nhóm.`); go(here); } });
          $("#gs").oninput = e => $$("[data-n]", $("#dlg")).forEach(l => l.classList.toggle("hidden", !l.dataset.n.includes(e.target.value.toLowerCase())));
        },
        officer: d => { dialog({ title: byId(d.id).name, small: true, body: off(byId(d.id).officer_id), foot: '<button class="btn btn-brand">Lưu</button>', onSubmit: async f => { await api("PATCH", `${base}/${encodeURIComponent(d.id)}`, { officer_id: val(f, "officer") || null }); go(here); } }); },
        toggle: async d => { await api("PATCH", `${base}/${encodeURIComponent(d.id)}`, { status: d.s }); go(here); },
        del: d => { const g = byId(d.id); confirmBox(`Gỡ nhóm ${g.name}?`, "Hệ thống sẽ ngừng đọc nhóm này và xóa các tin đã lưu của nhóm.", "Gỡ nhóm", async f => { const x = await api("DELETE", `${base}/${encodeURIComponent(d.id)}?archive=${val(f, "arc") ? 1 : 0}`); toast(`Đã gỡ nhóm, lưu trữ ${x.archived} đơn.`); go(here); }, `<label class="check"><input type="checkbox" name="arc" checked> <span>Gỡ ${nf(g.order_count)} đơn của nhóm khỏi web, chuyển vào Lưu trữ (khôi phục được)</span></label>`); }
      });
    },

    async zalo(m, _a, ok) {
      m.innerHTML = `<div class="head"><h1>Kết nối Zalo</h1></div><div class="panel" id="zl"><p class="muted" style="margin:0;">Đang xem Zalo...</p></div>
        <div class="warn bad"><span><strong>Rủi ro cần biết:</strong> phần này dùng thư viện không chính thức mô phỏng Zalo Web, Zalo có thể khóa tài khoản. Hãy dùng một số Zalo phụ, không dùng số hotline của công ty. Hệ thống chỉ đọc tin, không gửi tin nào.</span></div>`;
      const zp = zaloPanel($("#zl"), ok, { full: true, note: '<p class="muted">Tin mới trong các nhóm đã thêm được nhận ngay khi có người đăng.</p>', changed: () => go("zalo") });
      const back = () => { if (!ok()) return document.removeEventListener("visibilitychange", back); if (!document.hidden) zp.tick(); };
      document.addEventListener("visibilitychange", back); act(m, zp.acts); await zp.tick();
    },

    async users(m, _a, ok) {
      const r = await api("GET", "/admin/users"); if (!ok()) return; const wait = r.applications.filter(a => a.status === "pending"); badge("users", wait.length);
      const roleSel = (cur, name = "role") => `<div class="f"><label for="r-${name}">Vai trò</label><select class="select" name="${name}" id="r-${name}">${Object.entries(meta.roles).map(([k, l]) => opt(k, l, cur)).join("")}</select></div>`;
      const webMan = r.users.find(x => x.role === "manager" && x.market === "all" && x.status === "active"), BEN = { ...meta.markets, all: "Cả hai bên" };
      const sideSel = (cur = "dai_loan") => (meta.markets ? `<div class="f"><label for="r-market">Bên làm việc</label><select class="select" name="market" id="r-market">${Object.entries(meta.markets).map(([k, l]) => opt(k, `Bên ${l}`, cur)).join("")}${opt("all", "Cả hai bên (Quản lý web, chỉ một người)", cur)}</select></div>` : "");
      m.innerHTML = `<div class="head"><h1>Tài khoản</h1><button class="btn btn-brand" data-act="new">Thêm tài khoản</button></div>
        ${wait.length ? `<div class="panel"><h2>Hồ sơ đăng ký chờ duyệt</h2>${wait.map(a => `<div class="item"><span></span><div><strong>${esc(a.name)}</strong> • ${esc(a.phone)}<div class="muted">${when(a.created_at)}${a.note ? ` • ${esc(a.note)}` : ""}</div></div><div class="acts"><button class="btn btn-brand btn-sm" data-act="yes" data-id="${a.id}">Duyệt</button><button class="btn btn-outline btn-sm" data-act="no" data-id="${a.id}">Từ chối</button></div></div>`).join("")}</div>` : ""}
        <div class="panel">${r.users.map(u => `<div class="item"><span></span><div><div class="row"><strong>${esc(u.name)}</strong>${st("role", u.role_name)}${u.market ? st(`ben-${u.market}`, BEN[u.market]) : ""}${u.status === "locked" ? st("locked") : ""}</div><div class="muted">${esc(u.phone)} • ${u.last_login_at ? `đăng nhập ${when(u.last_login_at)}` : "chưa đăng nhập lần nào"} • ${u.show_public ? "hiện trên web" : "không hiện trên web"}${u.takes_leads ? " • đang nhận khách mới" : ""}</div></div><div class="acts"><button class="btn btn-outline btn-sm" data-act="edit" data-id="${u.id}">Sửa</button>${u.id === me.id ? "" : `<button class="btn btn-outline btn-sm" data-act="pw" data-id="${u.id}">Đặt lại mật khẩu</button><button class="btn ${u.status === "active" ? "btn-danger" : "btn-outline"} btn-sm" data-act="lock" data-id="${u.id}" data-s="${u.status === "active" ? "locked" : "active"}">${u.status === "active" ? "Khóa" : "Mở khóa"}</button>`}</div></div>`).join("")}</div>
        ${meta.markets ? `<div class="panel"><h2>Ai thấy bên nào</h2><p style="margin:0 0 6px;">Cán bộ bên Đài Loan và bên Châu Âu không thấy đơn, khách, nhật ký và người đăng của nhau. Thấy cả hai bên: Super Admin và <strong>một</strong> Quản lý web.</p><p class="muted" style="margin:0;">Quản lý web hiện nay: <strong>${webMan ? esc(webMan.name) : "chưa chọn"}</strong>. Chọn bằng cách sửa tài khoản: vai trò Quản lý, bên làm việc Cả hai bên.</p></div>` : ""}
        <div class="panel"><h2>Vai trò làm được gì</h2><div class="tablewrap"><table class="t"><tbody><tr><td><strong>Super Admin</strong></td><td>Toàn quyền: tài khoản, kết nối Zalo, cài đặt, sao lưu</td></tr><tr><td><strong>Quản lý</strong></td><td>Thêm và gỡ nhóm, quét, đăng, lưu trữ đơn, xem nhật ký; xem, chia, xuất và xóa thông tin mọi khách hàng. Chỉ trong bên của mình; bên Châu Âu còn sửa quy trình đóng phí</td></tr><tr><td><strong>Nhân viên tuyển dụng</strong></td><td>Quét, tạo và sửa đơn chờ duyệt, sửa đơn đang đăng mà mình phụ trách; không tự đăng. Chỉ thấy khách được chia cho mình</td></tr><tr><td><strong>Biên tập</strong></td><td>Sửa, duyệt và đăng đơn; không quét</td></tr><tr><td><strong>Chỉ xem</strong></td><td>Xem đơn và kết quả quét</td></tr></tbody></table></div></div>`;
      const fields = u => `<div class="form">${field("name", "Họ và tên", "text", `value="${esc(u.name)}"`)}${field("phone", "Số điện thoại có Zalo", "tel", `value="${esc(u.phone)}"`)}${u.id === me.id ? "" : roleSel(u.role || "recruiter") + (u.role === "super_admin" ? "" : sideSel(u.market))}${field("title", "Chức danh hiện trên web", "text", `value="${esc(u.title)}"`)}${field("working_hours", "Giờ hỗ trợ", "text", `value="${esc(u.working_hours)}" placeholder="8:00 – 21:00"`)}${field("facebook_url", "Link Facebook", "url", `value="${esc(u.facebook_url)}"`)}<div class="wide f"><label for="i-bio">Giới thiệu</label><textarea class="textarea" name="bio" id="i-bio" rows="2">${esc(u.bio)}</textarea></div><label class="check wide"><input type="checkbox" name="show_public" ${u.show_public ? "checked" : ""}> <span>Hiện người này trong mục Cán bộ trên web <span class="muted">(đã gán phụ trách đơn thì số luôn hiện ở đơn đó, dù không chọn ô này)</span></span></label>${"takes_leads" in u || !u.id ? `<label class="check wide"><input type="checkbox" name="takes_leads" ${u.takes_leads || !u.id ? "checked" : ""}> <span>Nhận khách mới từ web <span class="muted">(khách hỏi đơn chưa có người phụ trách được chia lần lượt cho những người bật ô này)</span></span></label>` : ""}</div>`;
      const read = f => Object.fromEntries(["name", "phone", "role", "market", "title", "working_hours", "facebook_url", "bio", "show_public", "takes_leads"].map(k => [k, val(f, k)]).filter(x => x[1] !== undefined));
      const u = id => r.users.find(x => x.id === id), pw = () => field("password", "Mật khẩu tạm (từ 10 ký tự, có chữ và số)", "text", 'autocomplete="off"');
      const reload = async msg => { meta = await api("GET", "/admin/meta"); toast(msg); go("users"); };
      act(m, { new: () => { dialog({ title: "Thêm tài khoản", body: fields({}) + pw() + '<div class="muted">Người dùng phải đổi mật khẩu ở lần đăng nhập đầu tiên.</div>', foot: '<button class="btn btn-brand">Tạo tài khoản</button>', onSubmit: async f => { await api("POST", "/admin/users", { ...read(f), password: f.elements.password.value }); await reload("Đã tạo tài khoản."); } }); },
        edit: d => { dialog({ title: "Sửa tài khoản", body: fields(u(d.id)), foot: '<button class="btn btn-brand">Lưu</button>', onSubmit: async f => { await api("PATCH", `/admin/users/${d.id}`, read(f)); await reload("Đã lưu."); } }); },
        pw: d => { dialog({ title: `Đặt lại mật khẩu cho ${u(d.id).name}`, small: true, body: pw() + '<div class="muted">Mọi thiết bị đang đăng nhập của người này sẽ bị thoát.</div>', foot: '<button class="btn btn-brand">Đặt lại</button>', onSubmit: async f => { await api("POST", `/admin/users/${d.id}/reset-password`, { password: f.elements.password.value }); toast("Đã đặt lại mật khẩu."); } }); },
        lock: d => { const lock = d.s === "locked"; confirmBox(`${lock ? "Khóa" : "Mở khóa"} ${u(d.id).name}?`, lock ? "Người này bị thoát ngay và không đăng nhập được nữa." : "Người này sẽ đăng nhập lại được.", lock ? "Khóa" : "Mở khóa", async () => { await api("PATCH", `/admin/users/${d.id}`, { status: d.s }); await reload("Đã cập nhật."); }); },
        yes: d => { dialog({ title: "Duyệt hồ sơ", small: true, body: roleSel("recruiter") + sideSel(side), foot: '<button class="btn btn-brand">Duyệt</button>', onSubmit: async f => { await api("POST", `/admin/applications/${d.id}/approve`, { role: val(f, "role"), market: val(f, "market") }); await reload("Đã duyệt."); } }); },
        no: d => { dialog({ title: "Từ chối hồ sơ", small: true, body: field("reason", "Lý do"), foot: '<button class="btn btn-brand">Từ chối</button>', onSubmit: async f => { await api("POST", `/admin/applications/${d.id}/reject`, { reason: val(f, "reason") }); go("users"); } }); } });
    },

    async settings(m, _a, ok) {
      const COMPANY_FIELDS = [["company_name", "Tên công ty đứng tên web", ""], ["company_short", "Tên ngắn", ""], ["license_no", "Số giấy phép", ""], ["company_address", "Địa chỉ", "Chưa điền, khách không thấy"], ["company_rep", "Người đại diện", "Chưa điền, khách không thấy"], ["company_hours", "Giờ làm việc", "Chưa điền, khách không thấy"], ["company_website", "Trang web chính thức", "Chưa điền, khách không thấy"]];
      const [r, b, sys] = await Promise.all([api("GET", "/admin/settings"), api("GET", "/admin/backups"), api("GET", "/admin/system").catch(() => null)]); if (!ok()) return; const c = r.settings, topics = r.agent.topics;
      m.innerHTML = `<div class="head"><h1>Cài đặt</h1></div><form class="panel" id="sf"><h2>Liên hệ trên web</h2><div class="form">${field("site_name", "Tên web", "text", `value="${esc(c.site_name)}"`)}${field("hotline_phone", "Số hotline 1 (có Zalo)", "tel", `value="${esc(c.hotline_phone)}"`)}${"hotline_phone_2" in c ? field("hotline_phone_2", "Số hotline 2 (có Zalo)", "tel", `value="${esc(c.hotline_phone_2)}"`) : ""}${field("hotline_name", "Tên hiển thị của hotline", "text", `value="${esc(c.hotline_name)}"`)}${field("ntd_to_vnd", "1 Đài tệ = bao nhiêu đồng", "number", `value="${c.ntd_to_vnd}"`)}</div>
        ${"company_name" in c ? `<h2 style="margin-top:22px;">Thông tin công ty</h2><p class="muted">Hiện ở chân trang và mục Công ty trên web, trợ lý cũng trả lời theo đây. Ô nào để trống thì khách không thấy.</p><div class="form">${COMPANY_FIELDS.map(([k, l, ph]) => field(k, l, "text", `value="${esc(c[k])}" placeholder="${ph}"`)).join("")}</div>` : ""}
        ${"lead_form_enabled" in c ? `<h2 style="margin-top:22px;">Tư Vấn Miễn Phí</h2><label class="check"><input type="checkbox" name="lead_form_enabled" ${c.lead_form_enabled ? "checked" : ""}> <span><strong>Cho khách để lại số trên web</strong><br><span class="muted">Chỉ bật khi công ty đã đồng ý nội dung xin phép lưu thông tin và đã có cán bộ gọi lại. Số tháng bên dưới hiện đúng như vậy trong lời xin phép khách đọc.</span></span></label><div class="form">${field("lead_call_minutes", "Phải gọi lại trong mấy phút", "number", `value="${c.lead_call_minutes}"`)}${field("lead_keep_months", "Xóa hẳn thông tin khách sau mấy tháng không liên hệ", "number", `value="${c.lead_keep_months}"`)}</div>` : ""}
        ${"eu_enabled" in c ? `<h2 style="margin-top:22px;">Link web hai tab Đài Loan, Châu Âu</h2><p class="muted">Bản web riêng, mở ở <a href="./hai-ben" target="_blank" rel="noopener">${esc(location.host)}/hai-ben</a>. Trang chính không có tab, vẫn như trước.</p><label class="check"><input type="checkbox" name="eu_enabled" ${c.eu_enabled ? "checked" : ""}> <span><strong>Cho khách vào link này</strong><br><span class="muted">Tắt thì ai mở link sẽ về trang chính. Cán bộ bên Châu Âu vẫn soạn đơn được.</span></span></label><div class="form">${field("eur_to_vnd", "1 euro = bao nhiêu đồng (0 thì khách không thấy tiền Việt)", "number", `value="${c.eur_to_vnd}"`)}</div>` : ""}
        <h2 style="margin-top:22px;">Quét và đăng đơn</h2><label class="check"><input type="checkbox" name="auto_publish" ${c.auto_publish ? "checked" : ""}> <span><strong>Tự động đăng đơn đủ thông tin và không trùng</strong><br><span class="muted">Nên để tắt trong 2 tuần đầu để có người kiểm tra từng đơn.</span></span></label>
        <div class="form"><div class="f"><label for="asm">Tự quét định kỳ</label><select class="select" name="auto_scan_minutes" id="asm">${[[0, "Tắt"], [15, "Mỗi 15 phút"], [30, "Mỗi 30 phút"], [60, "Mỗi giờ"], [120, "Mỗi 2 giờ"], [240, "Mỗi 4 giờ"]].map(x => opt(x[0], x[1], c.auto_scan_minutes)).join("")}</select></div>${field("first_scan_days", "Lần quét đầu của nhóm đọc lại mấy ngày", "number", `value="${c.first_scan_days}"`)}${"expire_days" in c ? field("expire_days", "Đơn đăng quá mấy ngày thì tự hết hạn (0 là tắt)", "number", `value="${c.expire_days}"`) : ""}${"default_salary_ntd" in c ? field("default_salary_ntd", "Lương ghi tạm khi tin không nêu lương (Đài tệ, 0 là tắt)", "number", `value="${c.default_salary_ntd}"`) : ""}${field("near_duplicate_percent", "Giống từ bao nhiêu % thì chờ duyệt", "number", `value="${c.near_duplicate_percent}"`)}</div>
        <div style="margin-top:10px;"><strong>Trường bắt buộc để được đăng</strong><div class="form">${Object.entries(meta.required_choices).map(([k, l]) => `<label class="check"><input type="checkbox" class="rq" value="${k}" ${c.required_fields.includes(k) ? "checked" : ""}> ${esc(l)}</label>`).join("")}</div></div>
        <h2 style="margin-top:22px;">Trợ lý AI</h2><label class="check"><input type="checkbox" name="agent_enabled" ${c.agent_enabled ? "checked" : ""}> <span><strong>Bật trợ lý trên web và trang quản trị</strong><br><span class="muted">${r.agent.ai ? "Đang dùng mô hình AI." : "Đang trả lời theo luật, không cần khóa API."}</span></span></label>
        ${"save_questions" in c ? `<label class="check"><input type="checkbox" name="save_questions" ${c.save_questions ? "checked" : ""}> <span><strong>Lưu câu hỏi của khách để thống kê</strong><br><span class="muted">Đã che số điện thoại, giấy tờ, tên; nội dung tự xóa sau 30 ngày. Tắt là xóa luôn nội dung đang lưu. Xem ở mục Khách hỏi gì.</span></span></label><label class="check"><input type="checkbox" name="claude_report" ${c.claude_report ? "checked" : ""}> <span><strong>Cho Claude đọc báo cáo đã che và gửi đề xuất</strong><br><span class="muted">Claude không thấy khách hàng, số điện thoại, nguồn đơn hay tài khoản. Đề xuất nào cũng phải có người duyệt.</span></span></label>` : ""}
        ${topics ? `<p class="muted">${topics.filter(t => t.text || t.auto).length}/${topics.length} chủ đề đã có câu trả lời của công ty. Nhập ở khung <strong>Kiến thức trợ lý</strong> bên dưới.</p>` : ""}
        <div class="err" role="alert" hidden></div><p><button class="btn btn-brand" style="padding:11px 22px;">Lưu cài đặt</button></p></form>
        ${topics ? `<form class="panel" id="kt"><h2>Kiến thức trợ lý</h2><p class="muted">Trợ lý chỉ nói đúng nội dung anh/chị nhập ở đây. Mục để trống thì trợ lý mời khách gọi cán bộ, không tự đoán. Chỉ nhập nội dung công ty đã chốt.</p>
          ${topics.map(t => `<details class="kt"><summary><strong>${esc(t.title)}</strong> ${t.text ? st("published", "Đã có câu trả lời") : t.auto ? st("published", "Tự lấy từ Thông tin công ty") : st("pending", "Chưa có")}</summary>${!t.text && t.auto ? `<p class="muted">Trợ lý đang nói: “${esc(t.auto)}” Muốn nói khác thì viết vào ô dưới.</p>` : ""}<label class="muted" for="kt-${t.id}">Nên ghi: ${esc(t.need)}</label><textarea class="textarea" id="kt-${t.id}" name="${t.id}" rows="5" maxlength="1500" placeholder="${esc(t.draft ? `Bản nháp chưa xác nhận: ${t.draft}` : "Viết như đang nói với người lao động, ngắn và rõ.")}">${esc(t.text)}</textarea></details>`).join("")}
          <div class="err" role="alert" hidden></div><p><button class="btn btn-brand" style="padding:11px 22px;">Lưu cho trợ lý dùng</button></p></form>` : ""}
        <div class="panel"><div class="head" style="margin-bottom:4px;"><h2 style="margin:0;">Sao lưu dữ liệu</h2><button class="btn btn-outline btn-sm" data-act="bk">Sao lưu ngay</button></div><p class="muted">Tự sao lưu mỗi ngày, giữ 14 bản gần nhất. Bản tải về chứa số điện thoại của mọi người, hãy cất ở nơi an toàn.</p>${b.backups.map(x => `<div class="row" style="justify-content:space-between;border-top:1px solid var(--border);padding:8px 0;"><span>${when(x.created_at)} <span class="muted">${nf(Math.round(x.size / 1024))} KB</span></span><button class="link" data-act="dl" data-n="${esc(x.name)}">Tải về</button></div>`).join("") || '<p class="muted">Chưa có bản sao lưu.</p>'}</div>
        ${sys ? machinePanel(sys) : ""}`;
      if (topics) $("#kt").onsubmit = async e => { e.preventDefault(); const f = e.target, x = $(".err", f); x.hidden = true; try { await api("PATCH", "/admin/settings", { agent_topics: Object.fromEntries(topics.map(t => [t.id, val(f, t.id)])) }); toast("Đã lưu. Trợ lý dùng ngay từ câu hỏi tiếp theo."); go("settings"); } catch (err) { x.textContent = err.message; x.hidden = false; } };
      $("#sf").onsubmit = async e => { e.preventDefault(); const f = e.target, x = $(".err", f); x.hidden = true; try { await api("PATCH", "/admin/settings", { site_name: val(f, "site_name"), hotline_phone: val(f, "hotline_phone"), ...("hotline_phone_2" in c ? { hotline_phone_2: val(f, "hotline_phone_2") } : {}), hotline_name: val(f, "hotline_name"), ...("company_name" in c ? Object.fromEntries(COMPANY_FIELDS.map(([k]) => [k, val(f, k)])) : {}), ntd_to_vnd: Number(val(f, "ntd_to_vnd")), ...("lead_form_enabled" in c ? { lead_form_enabled: val(f, "lead_form_enabled"), lead_call_minutes: Number(val(f, "lead_call_minutes")), lead_keep_months: Number(val(f, "lead_keep_months")) } : {}), ...("eu_enabled" in c ? { eu_enabled: val(f, "eu_enabled"), eur_to_vnd: Number(val(f, "eur_to_vnd")) } : {}), auto_publish: val(f, "auto_publish"), auto_scan_minutes: Number(val(f, "auto_scan_minutes")), first_scan_days: Number(val(f, "first_scan_days")), near_duplicate_percent: Number(val(f, "near_duplicate_percent")), ...("expire_days" in c ? { expire_days: Number(val(f, "expire_days")) } : {}), ...("default_salary_ntd" in c ? { default_salary_ntd: Number(val(f, "default_salary_ntd")) } : {}), agent_enabled: val(f, "agent_enabled"), ...("save_questions" in c ? { save_questions: val(f, "save_questions"), claude_report: val(f, "claude_report") } : {}), required_fields: $$(".rq", f).filter(i => i.checked).map(i => i.value) }); toast("Đã lưu cài đặt."); } catch (err) { x.textContent = err.message; x.hidden = false; } };
      act(m, { bk: async () => { await api("POST", "/admin/backups"); toast("Đã sao lưu."); go("settings"); }, dl: d => download(`/admin/backups/${d.n}`, d.n), slog: async () => { const { text } = await api("GET", "/admin/system/log"); copyBox("Nhật ký để gửi người sửa lỗi", "Dán vào khung chat với Claude. Số điện thoại và khóa đã được che.", text); }, move: moveBox });
    },

    async audit(m, arg, ok) {
      const a = { q: "", page: 1, ...arg }, r = await api("GET", `/admin/audit?${new URLSearchParams({ ...a, market: side })}`); if (!ok()) return;
      const names = side === "chau_au" ? { ...NAMES, ...AU.NAMES } : NAMES, cell = v => (Array.isArray(v) ? v.map(x => (x && typeof x === "object" ? Object.values(x).filter(Boolean).join(", ") : x)).join(" / ") : v && typeof v === "object" ? JSON.stringify(v) : plain(v)), plain = v => meta.markets?.[v] || S[v] || meta.roles[v] || meta.officers.find(u => u.id === v)?.name || v;
      const show = (o, all) => (o ? Object.entries(o).filter(([, v]) => all || !(v === null || v === "")).map(([k, v]) => `${names[k] || k}: ${v === null || v === "" ? "trống" : cell(v)}`).join("; ") : "");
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
    }
  };

  const AU = window.TWQuanLyAu({ $, $$, esc, nf, when, day, may, opt, api, toast, dialog, confirmBox, copyBox, val, badge, act, st, S, go, connectZalo: () => go("zalo"), setSide, installPanel, installActs, canOpen: pageOf, phone: () => TWApp.phone(), me: () => me, meta: () => meta, page: () => page });
  Object.assign(VIEW, AU.VIEW, { eugroups: VIEW.groups });

  (async () => {
    if (NO_SERVER) { $("#app").innerHTML = '<div class="auth"><div class="panel"><h1>Chưa nối với máy chủ</h1><p>Trang quản trị cần máy chủ thật để kiểm tra tài khoản. Khi máy chủ chạy, điền địa chỉ vào tệp <strong>docs/config.js</strong>.</p></div></div>'; return; }
    try {
      if (store.get()) { try { me = (await api("GET", "/auth/me")).user; if (me.must_change_password) return forcePassword(); return await start(); } catch (err) { if (err.status !== 401) throw err; store.set(""); me = null; } }
      if ((await api("GET", "/auth/state")).needs_setup) setup(); else login();
    } catch (err) { $("#app").innerHTML = `<div class="auth"><div class="warn bad"><span>${esc(err.message)}</span><button class="btn btn-outline btn-sm" id="again">Thử lại</button></div></div>`; $("#again").onclick = () => location.reload(); }
  })();
})();
