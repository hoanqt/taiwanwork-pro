/**
 * Trang riêng của người lao động (/hai-ben/ho-so), lần 9. Mở bằng link cán bộ gửi, gõ 4 số cuối điện thoại, đọc câu đồng ý rồi hồ sơ mới được lập.
 * Máy chỉ giữ mã phiên, không giữ số hồ sơ: máy chủ tự biết mã này là của ai, nên sửa địa chỉ không xem được của người khác.
 * #MÃ: link lập hồ sơ. #gt=MÃ: người giới thiệu xem đang ở bước nào.
 */
(() => {
  const C = window.TW_CONFIG || {}, BASE = C.apiBase || "", KEEP = `${C.luu || "hb_"}ho_so`, PUSHED = `${C.luu || "hb_"}ho_so_bao`, box = document.getElementById("hs"), $ = s => box.querySelector(s), $$ = s => [...box.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = (k, v) => { try { if (v === "") localStorage.removeItem(k); else if (v) localStorage.setItem(k, v); return localStorage.getItem(k) || ""; } catch { return ""; } };
  let token = store(KEEP), me = null, guide = false, push = null, kept = { kind: "", text: "" };
  async function call(method, url, body) {
    const r = await fetch(`${BASE}/api/public/${url}`, { method, cache: "no-store", headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { "x-ho-so": token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }).catch(() => { throw new Error("Chưa nối được mạng. Anh/chị kiểm tra mạng rồi thử lại."); }), d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || "Web chưa trả lời. Anh/chị thử lại sau ít giây."), { status: r.status, code: d.code }); return d;
  }
  const VN = { timeZone: "Asia/Ho_Chi_Minh" }, f = (t, o) => new Intl.DateTimeFormat("vi-VN", { ...VN, ...o }).format(new Date(t)), ngay = t => f(t, { day: "2-digit", month: "2-digit", year: "numeric" }), gio = t => f(t, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), thu = t => f(t, { weekday: "long" }), dao = d => d.split("-").reverse().join("/");
  const soNgay = t => { const d = x => Math.floor((new Date(x).getTime() + 7 * 3600e3) / 86400e3), n = d(t) - d(Date.now()); return n < 0 ? "đã qua" : n === 0 ? "hôm nay" : n === 1 ? "ngày mai" : `còn ${n} ngày`; };
  const page = html => { box.innerHTML = html; scrollTo(0, 0); const h = $("h2"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } };
  const error = t => { const e = $(".loi"); if (e) e.textContent = t; };
  /** Bấm nút thì khóa nút tới khi xong, lỗi thì nói ngay tại chỗ. */
  const run = async (b, fn) => { if (b) b.disabled = true; error(""); try { await fn(); } catch (err) { if (err.code === "NO_FILE") { store(KEEP, ""); token = ""; return gone(); } const at = b && b.closest("section, form"), e = (at && at.querySelector(".loi")) || $(".loi"); if (e) e.textContent = err.message; else alertBar(err.message); } finally { if (b) b.disabled = false; } };
  const alertBar = t => { let e = document.querySelector(".bao"); if (!e) { e = document.createElement("p"); e.className = "bao"; e.setAttribute("role", "status"); document.body.append(e); } e.textContent = t; e.hidden = false; clearTimeout(alertBar.t); alertBar.t = setTimeout(() => { e.hidden = true; }, 4500); };
  const home = `<a class="nut vien" href="${BASE || "/"}">Về trang tìm việc</a>`;

  // ---------- Mở link, đồng ý ----------
  const gone = (why = "Trang này mở bằng link riêng do cán bộ của công ty gửi cho từng người. Anh/chị nhắn cán bộ phụ trách gửi link mới.") => page(`<section><h2>Cần link của cán bộ</h2><p>${esc(why)}</p>${home}</section>`);
  function askTail(code, why = "") {
    page(`<section><h2>Nhập 4 số cuối điện thoại</h2><p>Để chắc đúng là anh/chị. Dùng số điện thoại đã đưa cho công ty.</p><form novalidate><label for="so">4 số cuối</label><input id="so" class="so" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="0000"><button class="nut">Mở hồ sơ</button><p class="loi" role="alert">${esc(why)}</p></form></section>`);
    const i = $("#so"); i.focus(); $("form").onsubmit = e => { e.preventDefault(); const tail = i.value.replace(/\D/g, ""); if (tail.length !== 4) return error("Anh/chị nhập đủ 4 số."); run($("form button"), () => open(code, tail)).then(() => { if ($("#so")) $("#so").select(); }); };
  }
  async function open(code, tail, yes) {
    let r; try { r = await call("POST", "ho-so/open", { code, tail, ...(yes || {}) }); } catch (err) { if (err.status === 410) { history.replaceState(null, "", location.pathname); return token ? load() : gone(err.message); } throw err; }
    if (r.need === "consent") return askYes(code, tail, r); token = r.token; store(KEEP, token); history.replaceState(null, "", location.pathname); await load();
  }
  function askYes(code, tail, r) {
    page(`<section><h2>Chào ${esc(r.name)}</h2><p>Công ty xin lập hồ sơ đi làm ở nước ngoài cho anh/chị. Đọc kỹ phần dưới, đồng ý thì mới lập.</p><form novalidate><label class="dong-y"><input type="checkbox" name="ok"><span>${esc(r.consent.main)}</span></label><p class="nho">${esc(r.consent.note)}</p><button class="nut">Đồng ý lập hồ sơ</button><button type="button" class="nut vien" id="khong">Tôi chưa đồng ý</button><p class="loi" role="alert"></p></form></section>`);
    $("form").onsubmit = e => { e.preventDefault(); if (!$('[name="ok"]').checked) return error("Nếu đồng ý, anh/chị tích vào ô ở đầu đoạn rồi bấm lại."); run($("form .nut"), () => open(code, tail, { agree: true, consent_version: r.consent.version })); };
    $("#khong").onclick = () => page(`<section><h2>Web chưa lập hồ sơ</h2><p>Công ty không giữ thêm gì về anh/chị. Đổi ý thì mở lại link cán bộ đã gửi, hoặc nhắn cán bộ gửi link mới.</p>${home}</section>`);
  }

  // ---------- Hồ sơ của tôi ----------
  async function load() {
    me = (await call("GET", "ho-so/me")).me; guide = await call("GET", `guide?market=${me.side}`).then(r => r.sections.length > 0).catch(() => false); push = await pushState().catch(() => null); draw();
  }
  const PAPER = { ok: "Đã có", missing: "Chưa có", soon: "Sắp hết hạn", expired: "Đã hết hạn" };
  const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`, orderUrl = id => `${BASE}${me.side === "chau_au" ? "/chau-au" : ""}/don/${id}`, tienTo = s => `${BASE}${me.side === "chau_au" ? "/chau-au" : ""}/${s}`;
  function draw() {
    const i = me.steps.findIndex(s => s.state === "now"), n = me.steps.filter(s => s.state !== "next").length, lack = me.papers.filter(p => p.state !== "ok"), info = me.info.filter(x => x.value);
    page(`<section class="dau"><h2>${esc(me.name)}</h2><p class="buoc">${me.ended ? `Hồ sơ đang dừng: ${esc(me.step_name.toLowerCase())}` : `Bước ${i + 1} trên ${me.steps.length}: <strong>${esc(me.step_name)}</strong>`}</p><div class="thanh" aria-hidden="true"><i style="width:${Math.round(n / me.steps.length * 100)}%"></i></div><p class="nho">Cập nhật ngày ${ngay(me.step_at)}</p></section>
      <section><h3>Lịch hẹn</h3>${me.dates.length ? `<ul class="lich">${me.dates.map(d => `<li><strong>${esc(d.name)}</strong><span class="luc">${gio(d.at)}, ${thu(d.at)} ngày ${ngay(d.at)}</span><em>${soNgay(d.at)}</em>${d.place ? `<span class="cho">${esc(d.place)}</span>` : ""}</li>`).join("")}</ul><p class="nho">Giờ Việt Nam. Công ty đổi lịch thì trang này đổi theo.</p>` : "<p>Chưa có lịch hẹn nào.</p>"}${pushBox()}</section>
      <section><h3>Giấy tờ${lack.length ? ` <span class="dem">còn ${lack.length} việc</span>` : ""}</h3>${me.papers.length ? `<ul class="giay">${me.papers.map(p => `<li class="g-${p.state}"><span>${esc(p.name)}${p.expires_on ? `<small>Hạn đến ${dao(p.expires_on)}</small>` : ""}</span><b>${PAPER[p.state]}</b></li>`).join("")}</ul>` : "<p>Cán bộ chưa ghi giấy tờ nào.</p>"}<p class="nho">Web không nhận ảnh giấy tờ. Anh/chị đưa giấy trực tiếp cho cán bộ.</p></section>
      <section><h3>Các bước</h3><ol class="cac-buoc">${me.steps.map((s, k) => `<li class="${s.state === "done" ? "xong" : s.state === "now" ? "dang" : ""}"${s.state === "now" ? ' aria-current="step"' : ""}><i aria-hidden="true">${s.state === "done" ? "✓" : k + 1}</i><span>${esc(s.name)}${s.at ? `<small>${ngay(s.at)}</small>` : ""}${s.state === "done" ? '<span class="an">, đã xong</span>' : ""}</span></li>`).join("")}</ol></section>
      ${me.order ? `<section><h3>Đơn đã chọn</h3><p><strong>${esc(me.order.title)}</strong></p>${me.order.public ? `<a class="nut vien" href="${orderUrl(me.order.id)}">Xem đơn</a>` : '<p class="nho">Đơn này không còn hiện trên web. Hỏi cán bộ phụ trách nếu cần.</p>'}</section>` : ""}
      <section id="lh"><h3>Cán bộ phụ trách</h3><p>${me.officer ? `<strong>${esc(me.officer)}</strong>` : "Công ty đang giao người phụ trách. Cần gấp thì gọi hotline."}</p><div class="hang" id="lh-so"><button type="button" class="nut" data-v="goi">${me.officer ? "Liên hệ cán bộ" : "Liên hệ hotline"}</button></div><p class="loi" role="alert"></p></section>
      <section id="yc"><h3>Gửi yêu cầu cho công ty</h3><form novalidate><label for="loai">Việc cần gửi</label><select id="loai" name="kind">${me.kinds.map(k => `<option value="${k.id}"${k.id === kept.kind ? " selected" : ""}>${esc(k.name)}</option>`).join("")}</select><label for="noi-dung">Nội dung</label><textarea id="noi-dung" name="text" rows="4" maxlength="2000">${esc(kept.text)}</textarea><p class="nho">Đừng ghi số hộ chiếu, số căn cước vào đây. Đang nguy hiểm thì gọi ngay số khẩn cấp nơi anh/chị ở${guide ? `, xem trong <a href="${tienTo("chuan-bi")}#su_co">hướng dẫn</a>` : ""}.</p><button class="nut">Gửi yêu cầu</button><p class="loi" role="alert"></p></form>${me.tickets.length ? `<ul class="yc">${me.tickets.map(t => `<li><strong>${esc(t.topic)}</strong> <span class="nho">${esc(t.code)}, gửi ngày ${ngay(t.created_at)}</span><b class="${t.done ? "roi" : ""}">${t.done ? "Đã trả lời" : t.status === "Mới" ? "Chờ trả lời" : esc(t.status)}</b>${t.text ? `<p>${esc(t.text)}</p>` : ""}${t.result ? `<p class="tl"><span class="nho">Công ty trả lời:</span> ${esc(t.result)}</p>` : ""}</li>`).join("")}</ul>` : ""}</section>
      ${guide ? `<section><h3>Chuẩn bị đi</h3><p>Hồ sơ, phỏng vấn, ngôn ngữ, cuộc sống và cách xử lý sự cố ở nơi anh/chị sắp tới.</p><a class="nut vien" href="${tienTo("chuan-bi")}">Đọc hướng dẫn</a></section>` : ""}
      ${me.refer ? referBox() : ""}
      <section><h3>Công ty đang giữ gì về tôi</h3><dl>${row("Họ tên", esc(me.name))}${row("Điện thoại", `${esc(me.phone)} (3 số cuối)`)}${info.map(x => row(esc(x.name), esc(x.value))).join("")}</dl><p class="nho">Cùng với đơn, các bước, lịch hẹn, loại giấy tờ ở trên và ghi chú của cán bộ. Hồ sơ tự xóa ngày ${ngay(me.delete_at)} nếu không có cập nhật mới.</p><div class="hang"><button type="button" class="nut vien" data-v="yc" data-k="sua">Xin sửa thông tin</button><button type="button" class="nut vien" data-v="yc" data-k="xoa">Rút đồng ý, xin xóa hồ sơ</button></div><details><summary>Câu tôi đã đồng ý ngày ${ngay(me.consent_at)}</summary><p class="nho">${esc(me.consent_text)}</p></details></section>
      <section class="cuoi"><p class="nho">Lần sau vào lại bằng chính trình duyệt này, địa chỉ <strong>${esc(location.host + location.pathname)}</strong>, không cần link. Đổi máy thì nhắn cán bộ gửi link mới. Máy mượn thì nhớ bấm Thoát.</p><div class="hang"><button type="button" class="nut vien" data-v="thoat">Thoát khỏi máy này</button>${home}</div></section>`);
    $("#yc form").onsubmit = e => { e.preventDefault(); const x = e.target.elements; run($("#yc .nut"), async () => { const r = await call("POST", "ho-so/ask", { kind: x.kind.value, text: x.text.value }); kept = { kind: "", text: "" }; me = r.me; redraw("#yc"); alertBar(`Đã gửi. Mã yêu cầu ${r.code}. Công ty trả lời ngay trên trang này.`); }); }; $("#yc form").oninput = e => { const x = e.currentTarget.elements; kept = { kind: x.kind.value, text: x.text.value }; };
  }
  /** Vẽ lại mà vẫn đứng yên ở phần đang xem. */
  const redraw = (at = "") => { const y = scrollY; draw(); if (at && $(at)) $(at).scrollIntoView({ block: "start" }); else scrollTo(0, y); };

  // ---------- Nhắc lịch trên máy này: chính người lao động bật ----------
  const can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window, iphone = /iPhone|iPad|iPod/.test(navigator.userAgent), bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const reg = async () => (await navigator.serviceWorker.getRegistration()) || navigator.serviceWorker.register(`${BASE}/sw.js`, { scope: BASE || "/" }), mySub = async () => { const r = can && await navigator.serviceWorker.getRegistration(); return r ? r.pushManager.getSubscription() : null; };
  async function pushState() { if (!can) return { can: false }; const r = await call("GET", "ho-so/push"), sub = await mySub().catch(() => null); return { can: true, key: r.key, on: !!sub && r.devices.some(d => d.mark === store(PUSHED)), blocked: Notification.permission === "denied" }; }
  function pushBox() {
    if (!push) return ""; if (!push.can) return iphone ? '<p class="nho">Muốn điện thoại tự nhắc lịch trên iPhone: bấm nút Chia sẻ của Safari, chọn Thêm vào MH chính, rồi mở lại trang này từ màn hình chính.</p>' : '<p class="nho">Muốn điện thoại tự nhắc lịch: mở trang này bằng Chrome.</p>';
    if (push.blocked) return '<p class="nho">Máy đang chặn thông báo của web này. Muốn được nhắc lịch thì cho phép trong Cài đặt của điện thoại, mục Thông báo.</p>';
    return `<div class="nhac"><p>${push.on ? "<strong>Máy này đang nhắc lịch.</strong> Báo trước 1 ngày, trước 3 giờ, và khi công ty đổi lịch." : "<strong>Cho điện thoại nhắc lịch?</strong> Báo trước 1 ngày, trước 3 giờ, và khi công ty đổi lịch."} <span class="nho">Câu báo không có tên hay chỗ hẹn.</span></p><div class="hang">${push.on ? '<button type="button" class="nut vien" data-v="bao-thu">Báo thử</button><button type="button" class="nut vien" data-v="bao-tat">Tắt nhắc</button>' : '<button type="button" class="nut vien" data-v="bao-bat">Bật nhắc lịch</button>'}</div><p class="loi" role="alert"></p></div>`;
  }
  async function pushOn() {
    if (await Notification.requestPermission() !== "granted") throw new Error("Máy chưa cho phép thông báo. Vào Cài đặt của điện thoại, mục Thông báo, cho phép rồi bấm lại."); const r = await reg(); await navigator.serviceWorker.ready; const old = await r.pushManager.getSubscription(); if (old) await old.unsubscribe();
    const sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(push.key) }), d = await call("POST", "ho-so/push", { subscription: sub.toJSON(), name: iphone ? "iPhone" : "Android" }); store(PUSHED, d.mark);
  }
  async function pushOff() { const sub = await mySub().catch(() => null); if (sub && store(PUSHED)) { await call("POST", "ho-so/push/off", { endpoint: sub.endpoint }); await sub.unsubscribe().catch(() => {}); } store(PUSHED, ""); }

  // ---------- Cho người giới thiệu xem đang ở bước nào ----------
  const referLink = () => `${location.origin}${location.pathname}#gt=${me.refer.code}`;
  const referBox = () => `<section id="gt"><h3>Cho người giới thiệu xem</h3>${me.refer.on ? `<p>Ai có đường dẫn này thấy tên gọi của anh/chị và đang ở bước nào.</p><input readonly value="${esc(referLink())}" aria-label="Đường dẫn cho người giới thiệu"><div class="hang"><button type="button" class="nut" data-v="gt-chep">Chép đường dẫn</button><button type="button" class="nut vien" data-v="gt-tat">Tắt, không cho xem nữa</button></div>` : `<label class="dong-y"><input type="checkbox" name="gt"><span>${esc(me.refer.consent.main)}</span></label><button type="button" class="nut vien" data-v="gt-bat">Tạo đường dẫn</button>`}<p class="loi" role="alert"></p></section>`;
  async function referrer(code) {
    try { const r = await call("POST", "ho-so/refer-view", { code }); page(`<section class="dau"><h2>${esc(r.name)}</h2><p class="buoc">${r.ended ? esc(r.step) : `Bước ${r.no} trên ${r.of}: <strong>${esc(r.step)}</strong>`}</p>${r.ended ? "" : `<div class="thanh" aria-hidden="true"><i style="width:${Math.round(r.no / r.of * 100)}%"></i></div>`}<p class="nho">Cập nhật ngày ${ngay(r.step_at)}</p></section><section><p>Anh/chị xem được trang này vì người lao động đã cho phép và tự gửi đường dẫn. Cần biết thêm thì hỏi trực tiếp người đó.</p>${home}</section>`); document.querySelector("h1").textContent = "Đang ở bước nào"; }
    catch (err) { gone(err.message); }
  }

  const copy = async t => { try { await navigator.clipboard.writeText(t); } catch { const i = $("#gt input"); i.select(); document.execCommand("copy"); } alertBar("Đã chép."); };
  const DO = {
    goi: async b => { const c = await call("POST", "ho-so/contact"); $("#lh-so").innerHTML = `<a class="nut" href="tel:${esc(c.phone)}">Gọi ${esc(c.phone)}</a><a class="nut xanh" href="${esc(c.zalo_url)}" target="_blank" rel="noopener">Nhắn Zalo</a>`; b.remove(); },
    yc: b => { kept = { kind: b.dataset.k, text: kept.text }; $("#loai").value = b.dataset.k; $("#yc").scrollIntoView({ block: "start" }); $("#noi-dung").focus({ preventScroll: true }); },
    "bao-bat": async () => { await pushOn(); push = await pushState(); redraw(); alertBar("Đã bật. Bấm Báo thử để xem máy có hiện không."); }, "bao-tat": async () => { await pushOff(); push = await pushState(); redraw(); alertBar("Máy này thôi nhắc lịch."); }, "bao-thu": async () => { await call("POST", "ho-so/push/test"); alertBar("Đã gửi. Vài giây nữa máy hiện câu Báo thử thành công."); },
    "gt-bat": async () => { if (!$('[name="gt"]').checked) throw new Error("Nếu đồng ý, anh/chị tích vào ô trên rồi bấm lại."); me = (await call("POST", "ho-so/refer", { on: true, consent_version: me.refer.consent.version })).me; redraw(); }, "gt-tat": async () => { me = (await call("POST", "ho-so/refer", { on: false })).me; redraw(); alertBar("Đã tắt. Đường dẫn cũ không mở được nữa."); }, "gt-chep": () => copy(referLink()),
    thoat: async () => { await pushOff().catch(() => {}); await call("POST", "ho-so/out").catch(() => {}); token = ""; store(KEEP, ""); me = null; gone("Đã thoát khỏi máy này. Muốn xem lại, anh/chị nhắn cán bộ phụ trách gửi link mới."); }
  };
  box.addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (b && !b.disabled) run(b, () => DO[b.dataset.v](b)); });
  // Mở lại trang sau lúc nghỉ thì lấy số liệu mới, trừ khi đang gõ dở.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && me && !kept.text && Date.now() - seen > 60e3) { seen = Date.now(); call("GET", "ho-so/me").then(r => { me = r.me; redraw(); }).catch(err => { if (err.code === "NO_FILE") { store(KEEP, ""); token = ""; me = null; gone(); } }); } }); let seen = Date.now();

  async function start() {
    const h = location.hash.slice(1), gt = /^gt=([\w-]{10,80})$/.exec(h); if (gt) return referrer(gt[1]);
    if (/^[\w-]{20,200}$/.test(h)) return askTail(h);
    if (!token) return gone(); page("<p>Đang mở hồ sơ...</p>"); try { await load(); } catch (err) { if (err.code === "NO_FILE") { store(KEEP, ""); token = ""; return gone(err.message); } page(`<section><h2>Chưa mở được hồ sơ</h2><p>${esc(err.message)}</p><button type="button" class="nut" id="lai">Thử lại</button></section>`); $("#lai").onclick = start; }
  }
  fetch(`${BASE}/api/public/meta`).then(r => r.json()).then(m => { const c = m.company || {}; document.getElementById("hs-cty").textContent = c.short || c.name || ""; }).catch(() => {});
  addEventListener("hashchange", () => { if (location.hash.length > 1) start(); }); start();
})();
