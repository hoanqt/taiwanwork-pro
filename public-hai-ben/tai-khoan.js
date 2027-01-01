/**
 * Phần tài khoản riêng của web hai tab: quyền từng người, xem trước quyền, nhập Excel, link đặt mật khẩu, máy lạ, mã 6 số. Nạp trước admin.js, nhận bộ công cụ T từ đó.
 * Chỉ là giao diện. Quyền thật và phần xem trước đều do máy chủ tính (server/users.js, server/sign-in.js).
 */
window.TWTaiKhoan = T => {
  const { $, $$, esc, nf, when, opt, api, toast, dialog, confirmBox, val, badge, act, st, go, field, KIA, kiaLink, LUU } = T;
  const HASH = "kich-hoat=", MAY = `${LUU}may`; let R = null; // R: dữ liệu trang Tài khoản lần gần nhất

  // ---------- Máy này ----------
  /** Mã ngẫu nhiên của máy này, chỉ để web nhận ra máy quen. Không chứa thông tin gì về máy. */
  function may() {
    try { let v = localStorage.getItem(MAY); if (!v) { v = [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, "0")).join(""); localStorage.setItem(MAY, v); } return v; } catch { return ""; }
  }
  const hello = () => { const id = may(); if (id) api("POST", "/auth/device", { may: id }).catch(() => {}); };

  // ---------- Đăng nhập ----------
  const login = f => ({ may: may(), ...(f.elements.code ? { code: val(f, "code") } : {}) });
  /** Mật khẩu đúng nhưng tài khoản có bật mã 6 số: hiện thêm một ô, giữ nguyên những gì đã gõ. */
  function askCode(f, err) {
    if (!["NEED_CODE", "BAD_CODE"].includes(err.code)) return;
    if (!f.elements.code) $(".err", f).insertAdjacentHTML("beforebegin", `<div class="f"><label for="i-code">Mã 6 số</label><input class="input" id="i-code" name="code" type="text" inputmode="text" autocomplete="one-time-code" maxlength="11"><p class="muted" style="margin:6px 0 0;">Mở ứng dụng xác thực trên điện thoại để lấy mã. Mất điện thoại thì nhập một mã dự phòng.</p></div>`);
    f.elements.code.value = ""; f.elements.code.focus();
  }

  // ---------- Hiện mật khẩu, đăng nhập bằng vân tay, khuôn mặt của máy ----------
  const VT = `${LUU}van_tay`, NHAC = `${LUU}van_tay_nhac`, b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), raw = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const nho = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ""; if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* máy chặn lưu */ } return ""; };
  /** Máy này có vân tay, khuôn mặt hoặc mã khóa màn hình dùng được cho web hay không. */
  const canKey = async () => { try { return !!(window.PublicKeyCredential && navigator.credentials && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; } };
  const keyErr = err => (err && ["NotAllowedError", "AbortError"].includes(err.name) ? new Error("Chưa xác nhận xong trên máy. Bấm lại, hoặc dùng mật khẩu.") : err && err.name === "InvalidStateError" ? new Error("Máy này đã bật rồi.") : err);
  /** Ô đăng nhập: nút hiện chữ trong ô mật khẩu; máy đã bật vân tay thì có nút đăng nhập không cần gõ gì. */
  function form(f) {
    const pw = f.elements.password, eye = document.createElement("button"); eye.type = "button"; eye.className = "link tk-mat"; eye.textContent = "Hiện mật khẩu";
    eye.onclick = () => { const on = pw.type === "password"; pw.type = on ? "text" : "password"; eye.textContent = on ? "Ẩn mật khẩu" : "Hiện mật khẩu"; }; pw.after(eye);
    f.addEventListener("submit", () => { pw.type = "password"; eye.textContent = "Hiện mật khẩu"; }, true);
    if (!nho(VT)) return; if (document.activeElement) document.activeElement.blur();
    const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-brand tk-vt"; b.textContent = "Đăng nhập bằng vân tay, khuôn mặt"; f.prepend(b); b.insertAdjacentHTML("afterend", '<p class="tk-hoac">hoặc dùng mật khẩu</p>'); let giu = null;
    b.onclick = async () => {
      const box = $(".err", f); b.disabled = true; box.hidden = true;
      try {
        if (!giu || !f.elements.code) {
          const s = await api("POST", "/auth/key/start"), c = await navigator.credentials.get({ publicKey: { challenge: raw(s.challenge), rpId: s.rp, userVerification: "required", timeout: 120000 } });
          giu = { id: b64(c.rawId), client_data: b64(c.response.clientDataJSON), auth_data: b64(c.response.authenticatorData), signature: b64(c.response.signature) };
        }
        await T.enter(await api("POST", "/auth/key", { ...giu, ...login(f), remember: f.elements.remember ? f.elements.remember.checked : false }));
      } catch (e) {
        const err = keyErr(e), ma = ["NEED_CODE", "BAD_CODE"].includes(err.code); askCode(f, err); if (err.code === "BAD_KEY") nho(VT, ""); if (!ma) { giu = null; if (f.elements.code) f.elements.code.closest(".f").remove(); }
        box.textContent = err.code === "NEED_CODE" ? "Nhập mã 6 số rồi bấm lại nút vân tay, khuôn mặt." : err.message; box.hidden = false;
      } finally { b.disabled = false; }
    };
  }
  function keyOn(after) {
    dialog({ title: "Đăng nhập bằng vân tay, khuôn mặt", small: true, body: `<p style="margin:0;">Lần sau vào web chỉ cần chạm vân tay, nhìn vào máy, hoặc nhập mã khóa màn hình. Vân tay, khuôn mặt nằm trong máy của anh/chị, web không nhận được. Chỉ bật trên máy của riêng mình.</p>${field("password", "Nhập lại mật khẩu để bật", "password", 'autocomplete="current-password" required')}`, foot: '<button class="btn btn-brand">Bật trên máy này</button>', onSubmit: async f => {
      try {
        const s = await api("POST", "/auth/keys/start", { password: f.elements.password.value });
        const c = await navigator.credentials.create({ publicKey: { challenge: raw(s.challenge), rp: { id: s.rp, name: "Quản trị web hai tab" }, user: { id: raw(s.user), name: s.name, displayName: s.name }, pubKeyCredParams: [-7, -257, -8].map(alg => ({ type: "public-key", alg })), excludeCredentials: s.have.map(id => ({ type: "public-key", id: raw(id) })), authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", requireResidentKey: true, userVerification: "required" }, attestation: "none", timeout: 120000 } });
        await api("POST", "/auth/keys", { id: b64(c.rawId), client_data: b64(c.response.clientDataJSON), auth_data: b64(c.response.getAuthenticatorData()), public_key: b64(c.response.getPublicKey()), alg: c.response.getPublicKeyAlgorithm() });
      } catch (e) { const err = keyErr(e); if (err.message === "Máy này đã bật rồi.") nho(VT, "1"); throw err; }
      nho(VT, "1"); toast("Đã bật. Lần sau đăng nhập bấm nút vân tay, khuôn mặt."); after();
    } });
  }
  /** Lời mời ở trang Hôm nay, chỉ trên điện thoại chưa bật, bấm Để sau là thôi. */
  async function invite(box) {
    if (!T.phone() || nho(VT) || nho(NHAC) || !(await canKey()) || !box.isConnected) return;
    box.innerHTML = '<div class="tk-moi"><span>Lần sau vào web bằng vân tay hoặc khuôn mặt, khỏi gõ mật khẩu.</span><button class="btn btn-outline btn-sm" id="vt-b">Bật</button><button class="link" id="vt-s">Để sau</button></div>';
    $("#vt-b", box).onclick = () => keyOn(() => { box.innerHTML = ""; }); $("#vt-s", box).onclick = () => { nho(NHAC, "1"); box.innerHTML = ""; };
  }
  async function keyPanel(m) {
    const { keys } = await api("GET", "/auth/keys"), ok = await canKey(), at = $("#pw", m); if (!at) return; if (!keys.length) nho(VT, ""); const p = document.createElement("section"); p.className = "panel";
    p.innerHTML = `<h2>Đăng nhập bằng vân tay, khuôn mặt</h2><p class="muted">Bật trên máy nào thì máy đó vào web không phải gõ mật khẩu. Mật khẩu vẫn dùng được. Mất máy thì bỏ máy đó ở đây.</p>${keys.length ? `<ul class="plain">${keys.map(k => `<li><span><b>${esc(k.label)}</b><br><span class="muted">Bật ${when(k.created_at)}${k.used_at ? `, dùng gần nhất ${when(k.used_at)}` : ""}</span></span><button class="link" data-k="${esc(k.key)}">Bỏ máy này</button></li>`).join("")}</ul>` : ""}${ok ? (nho(VT) ? "" : '<button class="btn btn-brand" id="vt-on">Bật trên máy này</button>') : '<p class="muted">Máy đang dùng không có vân tay, khuôn mặt hay mã khóa màn hình cho web, hoặc trình duyệt chưa cho dùng.</p>'}`;
    at.after(p); if ($("#vt-on", p)) $("#vt-on", p).onclick = () => keyOn(() => go("me"));
    for (const b of $$("[data-k]", p)) b.onclick = () => confirmBox("Bỏ máy này?", "Máy đó đăng nhập lại phải gõ mật khẩu.", "Bỏ máy", async () => { await api("DELETE", `/auth/keys/${b.dataset.k}`); go("me"); });
  }

  // ---------- Mở bằng link đặt mật khẩu ----------
  /** Trả về true nếu địa chỉ là link đặt mật khẩu. Mã được xóa khỏi thanh địa chỉ ngay, để không nằm lại trong lịch sử. */
  function link() {
    const h = location.hash.slice(1); if (!h.startsWith(HASH)) return false; const token = h.slice(HASH.length); history.replaceState(null, "", location.pathname); activate(token); return true;
  }
  async function activate(token) {
    const busy = !!T.store.get(); T.setMe(null); $("#dlg").close(); let a;
    try { a = await api("POST", "/auth/activate/check", { token }); }
    catch (err) {
      T.authForm({ title: "Link không dùng được", sub: esc(err.message), fields: "", button: "Về trang đăng nhập", submit: async () => location.reload() }); return;
    }
    T.authForm({ title: "Đặt mật khẩu", sub: `Chào <strong>${esc(a.name)}</strong>. Tài khoản đăng nhập bằng số điện thoại có đuôi <strong>${esc(a.phone_tail)}</strong>. Hãy đặt mật khẩu của riêng anh/chị, không ai khác biết.`, note: busy ? "Máy này đang đăng nhập một tài khoản khác. Đặt xong thì máy chuyển sang tài khoản mới." : "", button: "Đặt mật khẩu và vào trang quản trị",
      fields: field("password", "Mật khẩu mới (từ 10 ký tự, có chữ và số)", "password", 'autocomplete="new-password" required') + field("again", "Nhập lại mật khẩu", "password", 'autocomplete="new-password" required') + (T.phone() ? `<label class="check"><input type="checkbox" name="remember" checked> <span>Giữ đăng nhập 30 ngày trên điện thoại này</span></label>` : ""),
      submit: async f => {
        const password = f.elements.password.value; if (password !== f.elements.again.value) throw new Error("Hai lần nhập mật khẩu không giống nhau.");
        const u = await api("POST", "/auth/activate", { token, password }); T.store.set("");
        try { await T.enter(await api("POST", "/auth/login", { phone: u.phone, password, remember: val(f, "remember") === true, may: may() })); } catch { T.login(`Đã đặt mật khẩu cho số ${u.phone}. Hãy đăng nhập.`); }
      } });
  }

  // ---------- Trang Tài khoản ----------
  const roles = () => T.meta().roles, sides = () => T.meta().markets, sideName = m => (m === "all" ? "Cả hai bên" : sides()[m]), user = id => R.users.find(x => x.id === id);
  const roleSel = cur => `<div class="f"><label for="r-role">Vai trò</label><select class="select" name="role" id="r-role">${Object.entries(roles()).map(([k, l]) => opt(k, l, cur)).join("")}</select></div>`;
  const sideSel = (cur, hide) => `<div class="f" id="u-ben"${hide ? " hidden" : ""}><label for="r-market">Bên làm việc</label><select class="select" name="market" id="r-market">${Object.entries(sides()).map(([k, l]) => opt(k, `Bên ${l}`, cur)).join("")}${opt("all", "Cả hai bên (Quản lý web, chỉ một người)", cur)}</select></div>`;
  const reload = async msg => { T.setMeta(await api("GET", "/admin/meta")); toast(msg); go("users"); };
  const tuned = u => Object.keys(u.own || {}).length || u.see_sources || u.see_personal;
  const ROLE_TEXT = { super_admin: "Toàn quyền: tài khoản, quyền, khóa nguồn đơn, nick Zalo của mọi người, sao lưu; sang được quản trị của web kia", manager: "Thêm và gỡ nhóm, quét, đăng, lưu trữ đơn, xem nhật ký; xem, chia, xuất, xóa khách. Chỉ trong bên của mình", web_admin: "Đổi cài đặt web, xem Khách hỏi gì. Không xem đơn trong quản trị, không đụng tài khoản, khóa nguồn đơn, sao lưu", recruiter: "Tự nối một nick Zalo, tự thêm nhóm của mình; quét, tạo, sửa và tự đăng đơn mình phụ trách. Đơn của người khác thì không đăng, không sửa được. Chỉ thấy khách được chia", care: "Chỉ thấy và chăm sóc khách được giao cho mình. Không xem đơn trong quản trị, không thấy nguồn đơn", editor: "Sửa, duyệt và đăng đơn; không quét, không thấy khách", viewer: "Xem đơn và kết quả quét" };

  async function users(m, _a, ok) {
    const r = await api("GET", "/admin/users"); if (!ok()) return; R = r; const me = T.me(), wait = r.applications.filter(a => a.status === "pending"), fresh = r.alerts.filter(a => !a.answer), seen = r.alerts.filter(a => a.answer), webMan = r.users.find(x => x.role === "manager" && x.market === "all" && x.status === "active"), lock = T.meta().lock;
    badge("users", wait.length + fresh.length);
    const person = u => `<div class="item tk-u"><span></span><div><div class="row"><strong>${esc(u.name)}</strong>${st("role", u.role_name)}${st(`ben-${u.market}`, sideName(u.market))}${u.status === "locked" ? st("locked") : ""}${u.no_password ? st("pending", "Chờ đặt mật khẩu") : ""}${u.code_on ? st("published", "Có mã 6 số") : ""}</div>
      <div class="muted">${esc(u.phone)} • ${u.last_login_at ? `đăng nhập ${when(u.last_login_at)}` : "chưa đăng nhập lần nào"} • ${u.show_public ? "hiện trên web" : "không hiện trên web"}${u.takes_leads ? " • đang nhận khách mới" : ""}${u.link_until ? ` • link đặt mật khẩu dùng được tới ${when(u.link_until)}` : ""}</div>${tuned(u) ? `<div class="tk-q">${esc(ownLine(u))}</div>` : ""}</div>
      <div class="acts"><button class="btn btn-outline btn-sm" data-act="edit" data-id="${u.id}">Sửa</button>${u.id === me.id || u.role === "super_admin" ? "" : `<button class="btn btn-outline btn-sm" data-act="rights" data-id="${u.id}">Quyền</button>`}${u.id === me.id ? "" : `<button class="btn btn-outline btn-sm" data-act="pw" data-id="${u.id}">Đặt mật khẩu</button><button class="btn ${u.status === "active" ? "btn-danger" : "btn-outline"} btn-sm" data-act="lock" data-id="${u.id}" data-s="${u.status === "active" ? "locked" : "active"}">${u.status === "active" ? "Khóa" : "Mở khóa"}</button>`}</div></div>`;
    m.innerHTML = `<div class="head"><h1>Tài khoản</h1><div class="row"><button class="btn btn-outline" data-act="excel">Nhập từ Excel</button><button class="btn btn-brand" data-act="new">Thêm tài khoản</button></div></div>
      ${fresh.length ? `<section class="panel ml" aria-labelledby="ml-t"><h2 id="ml-t">Đăng nhập từ máy lạ (${fresh.length})</h2><p class="muted">Tài khoản vừa đăng nhập trên một máy web chưa gặp lần nào. Hỏi người đó, đúng thì bấm xác nhận để lần sau không báo nữa.</p>${fresh.map(alertRow).join("")}</section>` : ""}
      ${KIA ? `<div class="panel tk-w"><span>Đang xem tài khoản cán bộ của <strong>${esc(T.ten[0].toLowerCase() + T.ten.slice(1))}</strong>. Mỗi web có tài khoản riêng, khóa ở web này không khóa ở web kia.</span>${kiaLink(`Quản lý tài khoản ${esc(KIA.ten)}`, "users", "btn btn-outline btn-sm")}</div>` : ""}
      ${wait.length ? `<div class="panel"><h2>Hồ sơ đăng ký chờ duyệt</h2>${wait.map(a => `<div class="item"><span></span><div><strong>${esc(a.name)}</strong> • ${esc(a.phone)}<div class="muted">${when(a.created_at)}${a.note ? ` • ${esc(a.note)}` : ""}</div></div><div class="acts"><button class="btn btn-brand btn-sm" data-act="yes" data-id="${a.id}">Duyệt</button><button class="btn btn-outline btn-sm" data-act="no" data-id="${a.id}">Từ chối</button></div></div>`).join("")}</div>` : ""}
      <div class="panel">${r.users.map(person).join("")}</div>
      <div class="panel"><h2>Ai thấy bên nào, ai xem được nguồn đơn</h2><p style="margin:0 0 6px;">Cán bộ bên Đài Loan và bên Châu Âu không thấy đơn, khách, nhật ký và người đăng của nhau. Họ sang được bên kia để đăng đơn và thêm nhóm Zalo của chính mình; tắt từng người ở nút Quyền. Thấy hết cả hai bên: Super Admin và <strong>một</strong> Quản lý web, hiện nay là <strong>${webMan ? esc(webMan.name) : "chưa chọn"}</strong>.</p>${lock ? `<p class="muted" style="margin:0;">Khóa nguồn đơn theo cán bộ <strong>${lock.on ? "đang bật" : "đang tắt"}</strong>. Xem được mọi nguồn: ${esc(r.users.filter(u => u.status === "active" && (u.role === "super_admin" || u.see_sources)).map(u => u.name).join(", "))}. Muốn cấp thêm thì bấm Quyền ở từng người. Bật hoặc tắt khóa ở đầu trang Tổng quan.</p>` : ""}</div>
      <details class="panel"><summary><strong>Vai trò làm được gì</strong></summary><dl class="tk-v">${Object.entries(roles()).map(([k, l]) => `<div><dt>${esc(l)}</dt><dd>${esc(ROLE_TEXT[k] || "")}</dd></div>`).join("")}</dl><p class="muted" style="margin:10px 0 0;">Đây là mặc định. Từng người bật thêm hay tắt bớt được ở nút Quyền.</p></details>
      ${seen.length ? `<details class="panel"><summary><strong>Máy lạ đã xem</strong></summary>${seen.map(alertRow).join("")}</details>` : ""}`;
    act(m, { new: () => editor(null), edit: d => editor(user(d.id)), rights: d => rights(user(d.id)), pw: d => password(user(d.id)), excel: () => excel(),
      good: d => answer(d.id, true), bad: d => { const a = R.alerts.find(x => x.id === Number(d.id)); confirmBox(a.mine ? "Không phải anh/chị đăng nhập?" : `Khóa tài khoản ${a.name}?`, a.mine ? "Web đăng xuất mọi máy khác đang dùng tài khoản của anh/chị. Xong thì đổi mật khẩu ngay ở mục Tài khoản của tôi." : "Người này bị thoát khỏi mọi máy và không đăng nhập được nữa. Khi yên tâm rồi thì đặt mật khẩu mới và mở khóa lại.", a.mine ? "Đăng xuất các máy khác" : "Khóa tài khoản", () => answer(d.id, false)); },
      lock: d => { const u = user(d.id), run = async () => { await api("PATCH", `/admin/users/${u.id}`, { status: d.s }); await reload("Đã cập nhật."); }; return d.s === "locked" ? T.NC.confirmLock(u, run) : confirmBox(`Mở khóa ${u.name}?`, "Người này sẽ đăng nhập lại được. Nick Zalo của người này đang khóa thì vẫn khóa, muốn dùng thì mở lại ở trang Lấy đơn.", "Mở khóa", run); },
      yes: d => { const x = dialog({ title: "Duyệt hồ sơ", small: true, body: roleSel("recruiter") + sideSel(T.side()), foot: '<button class="btn btn-brand">Duyệt</button>', onSubmit: async f => { await api("POST", `/admin/applications/${d.id}/approve`, { role: val(f, "role"), ...(val(f, "role") === "super_admin" ? {} : { market: val(f, "market") }) }); await reload("Đã duyệt."); } }); hideSide(x); },
      no: d => { dialog({ title: "Từ chối hồ sơ", small: true, body: field("reason", "Lý do"), foot: '<button class="btn btn-brand">Từ chối</button>', onSubmit: async f => { await api("POST", `/admin/applications/${d.id}/reject`, { reason: val(f, "reason") }); go("users"); } }); } });
  }
  const alertRow = a => `<div class="item"><span></span><div><strong>${esc(a.name)}</strong>${a.mine ? " (anh/chị)" : ""} • ${esc(a.role_name)}<div class="muted">${esc(a.label)} • ${when(a.at)}${a.ip ? ` • địa chỉ mạng ${esc(a.ip)}` : ""}</div>${a.answer ? `<div class="muted">${a.answer === "ok" ? "Đúng người" : a.mine ? "Không phải, đã đăng xuất các máy khác" : "Không phải, đã khóa tài khoản"} • ${esc(a.done_by)} xem lúc ${when(a.done_at)}</div>` : ""}${a.wait ? '<div class="muted">Đây là máy anh/chị đang dùng. Mở trang này trên máy quen để xác nhận, nhờ Super Admin khác, hoặc chờ đủ 24 giờ.</div>' : ""}</div>${a.answer || a.wait ? "<div></div>" : `<div class="acts"><button class="btn btn-brand btn-sm" data-act="good" data-id="${a.id}">${a.mine ? "Đúng là tôi" : "Đúng người"}</button><button class="btn btn-danger btn-sm" data-act="bad" data-id="${a.id}">Không phải</button></div>`}</div>`;
  const answer = async (id, good) => { const r = await api("POST", `/admin/login-alerts/${id}`, { good }); await reload(good ? "Đã nhớ máy này." : r.locked ? "Đã khóa tài khoản." : "Đã đăng xuất các máy khác. Hãy đổi mật khẩu ngay."); if (r.signed_out) go("me"); };
  /** Super Admin luôn thấy cả hai bên, vai trò khác mới hỏi làm bên nào. */
  function hideSide(x) { const role = $('[name="role"]', x), ben = $("#u-ben", x); if (role && ben) role.onchange = () => { ben.hidden = role.value === "super_admin"; }; }

  /** Quyền riêng của một người viết thành một dòng, để nhìn danh sách là biết. */
  function ownLine(u) {
    const say = on => [...R.rights.grants.filter(g => (u.own || {})[g.id] === on).map(g => g.label), ...(on ? Object.keys(R.rights.sees).filter(k => u[k]).map(k => R.rights.sees[k]) : [])];
    const more = say(true), less = say(false); return [more.length && `Bật thêm: ${more.join("; ")}`, less.length && `Tắt bớt: ${less.join("; ")}`].filter(Boolean).join(". ");
  }

  // ---------- Xem trước rồi mới lưu ----------
  const list = (title, items, cls) => (items && items.length ? `<div class="xt-n ${cls}"><h3>${title}</h3><ul>${items.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "");
  /** patch: đúng những gì sẽ gửi đi. back: mở lại bước trước với những gì đã chọn. */
  async function preview({ id = "", name, patch, label, back, save }) {
    const { preview: p } = await api("POST", "/admin/users/preview", { id, ...patch }), change = id ? (p.changed ? (p.gains.length || p.loses.length ? `<div class="xt-d">${list("Được thêm", p.gains, "them")}${list("Mất đi", p.loses, "bo-di")}</div>` : "") : '<p class="muted" style="margin:0;">Quyền không đổi so với hiện nay.</p>') : "";
    const move = id && p.was.role_name !== p.role_name ? `<p style="margin:0;">Vai trò: ${esc(p.was.role_name)} đổi thành <strong>${esc(p.role_name)}</strong>.</p>` : "", from = id && String(p.was.sides) !== String(p.sides) ? `<p style="margin:0;">Bên làm việc: ${esc(p.was.sides.join(" và "))} đổi thành <strong>${esc(p.sides.join(" và "))}</strong>.</p>` : "";
    const x = dialog({ title: "Xem trước khi lưu", body: `<p style="margin:0;"><strong>${esc(name)}</strong> sẽ là ${esc(p.role_name)}, ${p.sides.length > 1 ? "thấy cả hai bên" : `bên ${esc(p.sides[0])}`}. Có tác dụng ngay khi lưu, kể cả khi người này đang mở web.</p>${move}${from}${change}<div class="xt">${list("Xem được", p.sees, "xem")}${list("Làm được", p.does, "lam")}${list("Không có", p.none, "khong")}</div>`,
      foot: `<button type="button" class="btn btn-outline" id="xt-b">Quay lại sửa</button><button class="btn btn-brand">${esc(label)}</button>`, onSubmit: async () => save() });
    $("#xt-b", x).onclick = back; x.scrollTop = 0; return false;
  }

  // ---------- Thêm, sửa ----------
  function editor(u, keep = null) {
    const me = T.me(), now = u || {}, v = { ...now, ...(keep || {}) }, self = u && u.id === me.id, role = v.role || "recruiter";
    const body = `<div class="form">${field("name", "Họ và tên", "text", `value="${esc(v.name)}"`)}${field("phone", "Số điện thoại có Zalo", "tel", `value="${esc(v.phone)}"`)}${self ? "" : roleSel(role) + sideSel(v.market === "all" && role === "super_admin" ? "dai_loan" : v.market || T.side(), role === "super_admin")}${field("title", "Chức danh hiện trên web", "text", `value="${esc(v.title)}"`)}${field("working_hours", "Giờ hỗ trợ", "text", `value="${esc(v.working_hours)}" placeholder="8:00 – 21:00"`)}${field("facebook_url", "Link Facebook", "url", `value="${esc(v.facebook_url)}"`)}<div class="wide f"><label for="i-bio">Giới thiệu</label><textarea class="textarea" name="bio" id="i-bio" rows="2">${esc(v.bio)}</textarea></div>
      <label class="check wide"><input type="checkbox" name="show_public" ${v.show_public ? "checked" : ""}> <span>Hiện người này trong mục Cán bộ trên web <span class="muted">(đã gán phụ trách đơn thì số luôn hiện ở đơn đó, dù không chọn ô này)</span></span></label><label class="check wide"><input type="checkbox" name="takes_leads" ${u || keep ? (v.takes_leads ? "checked" : "") : "checked"}> <span>Nhận khách mới từ web <span class="muted">(chỉ có tác dụng với người có quyền Chăm sóc khách được giao)</span></span></label></div>
      ${u ? "" : `<fieldset class="tk-m"><legend>Mật khẩu</legend><label class="check"><input type="radio" name="how" value="link" ${v.how === "temp" ? "" : "checked"}> <span><strong>Người đó tự đặt bằng link</strong> <span class="muted">(nên dùng; web đưa link để anh/chị gửi, dùng một lần)</span></span></label><label class="check"><input type="radio" name="how" value="temp" ${v.how === "temp" ? "checked" : ""}> <span>Tôi đặt mật khẩu tạm <span class="muted">(người đó phải đổi ở lần đăng nhập đầu)</span></span></label><div id="tk-p" ${v.how === "temp" ? "" : "hidden"}>${field("password", "Mật khẩu tạm (từ 10 ký tự, có chữ và số)", "text", `autocomplete="off" value="${esc(v.password)}"`)}</div></fieldset>`}`;
    const read = f => Object.fromEntries(["name", "phone", "role", "market", "title", "working_hours", "facebook_url", "bio", "show_public", "takes_leads"].map(k => [k, val(f, k)]).filter(x => x[1] !== undefined));
    const x = dialog({ title: u ? "Sửa tài khoản" : "Thêm tài khoản", body, foot: `<button class="btn btn-brand">${self ? "Lưu" : "Tiếp"}</button>`, onSubmit: async f => {
      const d = read(f); if (d.role === "super_admin") delete d.market; const how = u ? "" : f.elements.how.value, stay = { ...d, how, password: how === "temp" ? f.elements.password.value : "" };
      if (u) { const save = async () => { await api("PATCH", `/admin/users/${u.id}`, d); await reload("Đã lưu."); }; if (self || ((d.role === undefined || d.role === u.role) && (d.market === undefined || d.market === u.market))) return save(); return preview({ id: u.id, name: d.name, patch: { role: d.role, market: d.market }, label: "Lưu", back: () => editor(u, stay), save }); }
      if (d.name.length < 2) throw new Error("Hãy nhập họ và tên."); if (d.phone.replace(/\D/g, "").length < 9) throw new Error("Hãy nhập số điện thoại."); if (how === "temp" && stay.password.length < 10) throw new Error("Mật khẩu tạm phải có ít nhất 10 ký tự.");
      return preview({ name: d.name, patch: { role: d.role, market: d.market }, label: "Tạo tài khoản", back: () => editor(null, stay), save: async () => {
        const r = await api("POST", "/admin/users", { ...d, ...(how === "link" ? { link: true } : { password: stay.password }) }); await reload("Đã tạo tài khoản."); if (r.link) { links([r.link]); return false; }
      } });
    } });
    hideSide(x); for (const r of $$('[name="how"]', x)) r.onchange = () => { $("#tk-p", x).hidden = $('[name="how"]:checked', x).value !== "temp"; };
  }

  // ---------- Bảng quyền ----------
  function rights(u, keep = null) {
    const { grants, defaults, sees } = R.rights, base = new Set(defaults[u.role]), mine = u.market === "all" ? ["dai_loan", "chau_au"] : [u.market], shown = grants.filter(g => !g.only || mine.includes(g.only)), byId = Object.fromEntries(grants.map(g => [g.id, g]));
    const on = keep || Object.fromEntries([...grants.map(g => [g.id, (u.own || {})[g.id] ?? base.has(g.id)]), ...Object.keys(sees).map(k => [k, !!u[k]])]);
    for (const g of grants) if (g.needs && !on[g.needs]) on[g.id] = false; // việc nền đang tắt thì việc dựa vào nó cũng đang tắt
    const NOTES = { see_sources: "nhóm Zalo, người gửi, tin gốc, tệp gốc, phí nội bộ; có tác dụng khi bật khóa nguồn đơn", see_personal: "dùng cho người quản lý mọi khách, khi bật khóa nguồn đơn" };
    const row = (id, label, note, std) => `<label class="sw"><span class="sw-t">${esc(label)}${note ? `<span class="muted">${esc(note)}</span>` : ""}<em class="sw-k" ${on[id] === std ? "hidden" : ""}>${std ? "vai trò này vốn có" : "thêm so với vai trò"}</em></span><input type="checkbox" role="switch" name="${id}" ${on[id] ? "checked" : ""}></label>`;
    const groups = [...new Set(shown.map(g => g.group))], x = dialog({ title: `Quyền của ${u.name}`, body: `<p style="margin:0;">Vai trò <strong>${esc(u.role_name)}</strong>, ${u.market === "all" ? "cả hai bên" : `bên ${esc(sides()[u.market])}`}. Bật hay tắt từng việc, chỉ áp dụng cho riêng người này. <button type="button" class="link" id="q-std">Về đúng như vai trò</button></p>
      ${groups.map(g => `<fieldset class="swg"><legend>${esc(g)}</legend>${shown.filter(x => x.group === g).map(x => row(x.id, x.label, x.note, base.has(x.id))).join("")}</fieldset>`).join("")}<fieldset class="swg"><legend>Nguồn đơn và khách của cán bộ khác</legend>${Object.entries(sees).map(([k, l]) => row(k, l, NOTES[k], false)).join("")}</fieldset>
      <p class="muted" style="margin:0;">Không cấp được cho ai ngoài Super Admin: tài khoản và quyền, bật tắt khóa nguồn đơn, nick Zalo của người khác, sao lưu, máy chạy web, duyệt đề xuất.</p>`,
      foot: `<button type="button" class="btn btn-outline" data-close>Thôi</button><button class="btn btn-brand">Xem trước</button>`, onSubmit: async f => {
        const pick = {}; for (const g of shown) pick[g.id] = f.elements[g.id].checked; const patch = { grants: pick, ...Object.fromEntries(Object.keys(sees).map(k => [k, f.elements[k].checked])) }, all = { ...on, ...pick, ...Object.fromEntries(Object.keys(sees).map(k => [k, patch[k]])) };
        return preview({ id: u.id, name: u.name, patch, label: "Lưu quyền", back: () => rights(u, all), save: async () => { await api("PATCH", `/admin/users/${u.id}`, patch); await reload("Đã lưu quyền."); } });
      } });
    const box = id => $(`[name="${id}"]`, x), mark = () => { for (const b of $$(".sw input", x)) $(".sw-k", b.closest(".sw")).hidden = b.checked === base.has(b.name); };
    // Bật một việc thì bật luôn việc nó cần; tắt thì tắt luôn các việc dựa vào nó.
    const link = b => { if (b.checked) for (let g = byId[b.name]; g && g.needs; g = byId[g.needs]) { const p = box(g.needs); if (p) p.checked = true; } else for (const g of shown) if (g.needs === b.name && box(g.id).checked) { box(g.id).checked = false; link(box(g.id)); } };
    $("form", x).onchange = e => { if (e.target.matches(".sw input")) { link(e.target); mark(); } };
    $("#q-std", x).onclick = () => { for (const b of $$(".sw input", x)) b.checked = base.has(b.name); mark(); }; x.scrollTop = 0;
  }

  // ---------- Mật khẩu, link ----------
  function password(u) {
    const x = dialog({ title: `Đặt mật khẩu cho ${u.name}`, small: true, body: `<label class="check"><input type="radio" name="how" value="link" checked> <span><strong>Người đó tự đặt bằng link</strong><br><span class="muted">Mật khẩu cũ vẫn dùng được tới khi đặt xong mật khẩu mới.</span></span></label><label class="check"><input type="radio" name="how" value="temp"> <span>Tôi đặt mật khẩu tạm<br><span class="muted">Mọi máy đang đăng nhập của người này bị thoát ngay.</span></span></label><div id="tk-p" hidden>${field("password", "Mật khẩu tạm (từ 10 ký tự, có chữ và số)", "text", 'autocomplete="off"')}</div>${u.code_on ? `<p class="muted" style="margin:0;">Người này đang bật mã 6 số. Mất điện thoại và hết mã dự phòng thì <button type="button" class="link" id="ma-off">tắt mã 6 số giúp</button>.</p>` : ""}`,
      foot: '<button class="btn btn-brand">Tiếp</button>', onSubmit: async f => {
        if (f.elements.how.value === "link") { const r = await api("POST", `/admin/users/${u.id}/link`); links([r.link]); return false; }
        await api("POST", `/admin/users/${u.id}/reset-password`, { password: f.elements.password.value }); await reload("Đã đặt lại mật khẩu.");
      } });
    for (const r of $$('[name="how"]', x)) r.onchange = () => { $("#tk-p", x).hidden = $('[name="how"]:checked', x).value !== "temp"; };
    if (u.code_on) $("#ma-off", x).onclick = () => confirmBox(`Tắt mã 6 số của ${u.name}?`, "Người này đăng nhập chỉ cần mật khẩu, tới khi tự bật lại. Chỉ làm khi chắc chắn đang nói chuyện với đúng người.", "Tắt mã", async () => { await api("POST", `/admin/users/${u.id}/code-off`); await reload("Đã tắt mã 6 số."); });
  }
  const urlOf = l => `${location.origin}${location.pathname}#${HASH}${l.token}`;
  const letter = l => `Chào ${l.name}. Đây là link đặt mật khẩu vào trang quản trị (${T.ten}). Bấm vào, tự đặt mật khẩu là vào được. Số đăng nhập: ${l.phone}. Link dùng một lần, tới ${when(l.expires_at)}, không gửi cho ai khác.\n${urlOf(l)}`;
  async function copy(text) { try { await navigator.clipboard.writeText(text); } catch { const t = document.createElement("textarea"); t.value = text; $("#dlg").append(t); t.select(); document.execCommand("copy"); t.remove(); } toast("Đã chép."); }
  /** Link chỉ hiện đúng một lần. Web không tự gửi: anh/chị chép hoặc bấm Gửi để chọn Zalo trên điện thoại. */
  function links(made) {
    const share = typeof navigator.share === "function", x = dialog({ title: made.length > 1 ? `Link của ${made.length} người` : `Link của ${made[0].name}`, body: `<div class="warn" style="margin:0;"><span>Link chỉ hiện lần này. Ai cầm link cũng đặt được mật khẩu, nên gửi riêng cho đúng người, không gửi vào nhóm.</span></div><div class="lk">${made.map((l, i) => `<div class="lk-r"><div><strong>${esc(l.name)}</strong><div class="muted">${esc(l.phone)} • dùng tới ${when(l.expires_at)}</div></div><div class="row">${share ? `<button type="button" class="btn btn-brand btn-sm" data-gui="${i}">Gửi</button>` : ""}<button type="button" class="btn ${share ? "btn-outline" : "btn-brand"} btn-sm" data-chep="${i}">Chép lời nhắn</button></div></div>`).join("")}</div>`,
      foot: `${made.length > 1 ? '<button type="button" class="btn btn-outline" id="lk-all">Chép tất cả, mỗi người một dòng</button>' : ""}<button type="button" class="btn btn-brand" data-close>Xong</button>` });
    $(".lk", x).onclick = async e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.gui) { try { await navigator.share({ text: letter(made[b.dataset.gui]) }); } catch { /* người dùng đóng bảng chia sẻ */ } } else await copy(letter(made[b.dataset.chep])); b.closest(".lk-r").classList.add("done"); };
    if (made.length > 1) $("#lk-all", x).onclick = () => copy(made.map(l => `${l.name}\t${l.phone}\t${urlOf(l)}`).join("\n"));
  }

  // ---------- Nhập từ Excel ----------
  function excel() {
    const x = dialog({ title: "Nhập cán bộ từ Excel", small: true, body: `<ol class="tk-b"><li><button type="button" class="link" id="ex-m">Tải tệp mẫu</button>, điền mỗi người một dòng. Trang thứ hai trong tệp ghi cách điền.</li><li>Chọn tệp đã điền. Web cho xem lại từng dòng, chưa tạo gì.</li></ol><label class="btn btn-brand ex-f">Chọn tệp Excel<input type="file" id="ex-f" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label><p class="muted" style="margin:0;">Không ghi mật khẩu vào tệp. Mỗi người nhận một link để tự đặt.</p>` });
    $("#ex-m", x).onclick = () => T.download("/admin/staff-file/mau.xlsx", "mau-danh-sach-can-bo.xlsx").catch(err => toast(err.message));
    $("#ex-f", x).onchange = async e => { const f = e.target.files[0], er = $(".err", x); if (!f) return; er.hidden = true; try { if (f.size > 2e6) throw new Error("Tệp lớn hơn 2 MB, không phải danh sách cán bộ."); check(await api("POST", "/admin/staff-file", await f.arrayBuffer(), { raw: true })); } catch (err) { er.textContent = err.message; er.hidden = false; e.target.value = ""; } };
  }
  function check(r) {
    const good = r.rows.filter(x => !x.error), x = dialog({ title: "Xem lại danh sách", body: `<p style="margin:0;"><strong>${nf(good.length)}</strong> người tạo được${r.bad ? `, <strong class="ex-no">${nf(r.bad)}</strong> dòng phải sửa trong Excel` : ""}. Quyền theo mặc định của vai trò, chỉnh riêng từng người sau khi tạo.</p><div class="tablewrap"><table class="t stack"><thead><tr><th>Dòng</th><th>Họ và tên</th><th>Số điện thoại</th><th>Vai trò</th><th>Bên</th></tr></thead><tbody>${r.rows.map(p => `<tr${p.error ? ' class="ex-bad"' : ""}><td data-l="Dòng">${p.line}</td><td class="name"><strong>${esc(p.name || "(chưa có tên)")}</strong>${p.error ? `<div class="ex-no">${esc(p.error)}</div>` : ""}</td><td data-l="Số điện thoại">${esc(p.phone)}</td><td data-l="Vai trò">${esc(p.role_name)}</td><td data-l="Bên">${esc(p.market_name)}</td></tr>`).join("")}</tbody></table></div>`,
      foot: `<button type="button" class="btn btn-outline" id="ex-b">Chọn tệp khác</button>${good.length ? `<button class="btn btn-brand">Tạo ${nf(good.length)} tài khoản</button>` : ""}`, onSubmit: async () => { const { made } = await api("POST", "/admin/staff-file/create", { rows: good.map(({ line, name, phone, role, market, title }) => ({ line, name, phone, role, market, title })) }); await reload(`Đã tạo ${made.length} tài khoản.`); links(made); return false; } });
    $("#ex-b", x).onclick = excel; x.scrollTop = 0;
  }

  // ---------- Mã 6 số, trong trang Tài khoản của tôi ----------
  async function mine(m) {
    await keyPanel(m); if (T.me().role !== "super_admin") return; const c = await api("GET", "/auth/code"), p = document.createElement("section"); p.className = "panel ma6"; if (!$("#pw", m)) return;
    p.innerHTML = `<div class="grow"><h2>Mã 6 số khi đăng nhập ${c.on ? st("published", "Đang bật") : st("archived", "Đang tắt")}</h2><p class="muted">${c.on ? `Đăng nhập cần thêm mã trên điện thoại của anh/chị. Bật từ ${when(c.since)}, còn ${c.spare_left} mã dự phòng.` : "Bật thì đăng nhập cần thêm mã 6 số trên điện thoại của anh/chị, người biết mật khẩu cũng không vào được. Miễn phí, không bắt buộc."}</p></div><button class="btn ${c.on ? "btn-outline" : "btn-brand"}" id="ma6-b">${c.on ? "Tắt mã 6 số" : "Bật mã 6 số"}</button>`;
    $("#pw", m).after(p); $("#ma6-b", p).onclick = c.on ? stop : start;
  }
  function start() {
    dialog({ title: "Bật mã 6 số", small: true, body: `<p style="margin:0;">Trước tiên cài một ứng dụng xác thực miễn phí trên điện thoại, ví dụ <strong>Google Authenticator</strong>. Cài xong thì nhập lại mật khẩu để tiếp tục.</p>${field("password", "Mật khẩu của anh/chị", "password", 'autocomplete="current-password" required')}`, foot: '<button class="btn btn-brand">Tiếp</button>', onSubmit: async f => {
      const s = await api("POST", "/auth/code/start", { password: f.elements.password.value }), x = dialog({ title: "Gắn vào ứng dụng xác thực", small: true, body: `<ol class="tk-b"><li>${T.phone() ? `Đang mở trên chính điện thoại đó: <a class="btn btn-brand btn-sm" href="${esc(s.uri)}">Mở ứng dụng xác thực</a>. Mở bằng máy khác thì quét mã này:` : "Trong ứng dụng, bấm dấu cộng rồi quét mã này:"}<img class="ma6-qr" src="${esc(s.qr)}" width="200" height="200" alt="Mã QR để gắn vào ứng dụng xác thực"><details><summary>Không quét được thì gõ khóa này</summary><code class="ma6-k">${esc(s.secret)}</code> <button type="button" class="link" id="ma6-c">Chép</button></details></li><li>Nhập mã 6 số ứng dụng đang hiện:${field("code", "Mã 6 số", "text", 'inputmode="numeric" autocomplete="one-time-code" maxlength="7" required')}</li></ol>`, foot: '<button class="btn btn-brand">Bật mã 6 số</button>', onSubmit: async g => { spare((await api("POST", "/auth/code/confirm", { code: val(g, "code") })).spare); return false; } });
      $("#ma6-c", x).onclick = () => copy(s.secret.replace(/ /g, "")); return false;
    } });
  }
  function spare(codes) {
    const x = dialog({ title: "Cất 10 mã dự phòng", small: true, body: `<p style="margin:0;"><strong>Đã bật mã 6 số.</strong> Mất điện thoại thì dùng một mã dưới đây thay cho mã 6 số, mỗi mã dùng một lần. Các mã này chỉ hiện lần này: chép ra giấy hoặc cất nơi riêng, đừng để trong chính điện thoại đó.</p><ul class="ma6-s">${codes.map(c => `<li><code>${esc(c)}</code></li>`).join("")}</ul><p class="muted" style="margin:0;">Các máy khác đang dùng tài khoản này đã bị thoát.</p>`, foot: '<button type="button" class="btn btn-outline" id="ma6-a">Chép 10 mã</button><button type="button" class="btn btn-brand" data-close>Tôi đã cất</button>' });
    $("#ma6-a", x).onclick = () => copy(codes.join("\n")); go("me");
  }
  function stop() { dialog({ title: "Tắt mã 6 số", small: true, body: `${field("password", "Mật khẩu của anh/chị", "password", 'autocomplete="current-password" required')}${field("code", "Mã 6 số, hoặc một mã dự phòng", "text", 'autocomplete="one-time-code" maxlength="11" required')}`, foot: '<button class="btn btn-brand">Tắt mã 6 số</button>', onSubmit: async f => { await api("POST", "/auth/code/stop", { password: f.elements.password.value, code: val(f, "code") }); toast("Đã tắt mã 6 số."); go("me"); } }); }

  return { users, mine, login, askCode, hello, link, form, invite };
};
