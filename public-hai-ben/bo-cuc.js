/**
 * Cách sắp xếp trang quản trị của web hai tab: các mục gom thành vài nhóm, mỗi nhóm một dãy tab; một ô tìm luôn nằm trên cùng; trang Hôm nay theo vai trò; tìm đơn theo điều khách nói rồi soạn tin gửi khách.
 * Chỉ web hai tab có tệp này, nạp trước admin.js. Chỉ sắp xếp và bày ra: quyền, số liệu đều do máy chủ quyết định, địa chỉ của từng trang giữ như cũ.
 */
window.TWBoCuc = T => {
  const { $, $$, esc, nf, may, api, toast, dialog, act, go, st } = T, P = d => `<path d="${d}"/>`;
  const ICON = {
    homnay: P("M4 11l8-7 8 7v9h-5v-6H9v6H4z"), lay: P("M12 3v11m0 0l-4-4m4 4l4-4M4 16v4h16v-4"), don: P("M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"), khach: `<circle cx="12" cy="8" r="4"/>${P("M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5")}`,
    tim: `<circle cx="11" cy="11" r="6.5"/>${P("M16 16l4.5 4.5")}`, so: P("M4 20h16M7 16v-5M12 16V6M17 16v-8"), quantri: `<circle cx="12" cy="12" r="3"/>${P("M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2")}`, toi: `<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3"/>${P("M6.5 18.5c1.2-2 3-3 5.5-3s4.3 1 5.5 3")}`,
    them: P("M4 7h16M4 12h16M4 17h16"), anh: `<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/>${P("M5 17l4.5-4 3 2.5L16 12l4 4")}`, nhap: `<circle cx="10" cy="8" r="4"/>${P("M3 20c1.3-3.3 4-5 7-5M18 14v6M15 17h6")}`, hop: `<circle cx="9" cy="8" r="3.5"/>${P("M3 20c1-3.5 3.3-5 6-5M14 17l2.5 2.5L21 15")}`, hoi: P("M4 5h16v11H9l-5 4zM8 9h8M8 12h5")
  };
  /** [nhóm, tên, [trang, tên trên tab]...]. Trang chưa có ở đây thì vẫn mở được bằng địa chỉ, và tự nằm vào nhóm Quản trị. */
  const HUBS = [
    ["homnay", "Hôm nay", [["overview", "Hôm nay"], ["euoverview", "Hôm nay"], ["viec", "Hôm nay"]]],
    ["tim", "Tìm, tư vấn", [["timhet", "Tìm đơn, khách"], ["tracuu", "Khớp hồ sơ"], ["assistant", "Hỏi trợ lý"]]],
    ["lay", "Lấy đơn", [["scan", "Lấy đơn"], ["euintake", "Lấy đơn"], ["sources", "Nguồn đơn"], ["eusources", "Nguồn đơn"], ["hoilai", "Hỏi lại nơi gửi"]]],
    ["don", "Đơn hàng", [["orders", "Danh sách đơn"], ["euorders", "Danh sách đơn"], ["eufees", "Quy trình đóng phí"]]],
    ["khach", "Khách hàng", [["leads", "Khách"], ["phieu", "Phiếu hỗ trợ"], ["hoso", "Hồ sơ đi làm"]]],
    ["so", "Số liệu", [["solieu", "Báo cáo"], ["insight", "Khách hỏi gì"], ["luotxem", "Lượt xem"], ["gopy", "Góp ý"]]],
    ["quantri", "Quản trị", [["users", "Tài khoản"], ["orphans", "Giao người phụ trách"], ["settings", "Cài đặt"], ["khomau", "Mẫu bài đăng"], ["audit", "Nhật ký"]]],
    ["toi", "Tôi", [["me", "Tài khoản của tôi"], ["huongdan", "Hướng dẫn dùng web"]]]
  ], FIRST = ["homnay", "lay", "don", "khach"];
  const svg = (k, n = 22) => T.DON.icon(ICON[k] || "", n), todayId = () => (T.side() === "chau_au" ? "euoverview" : "overview");
  let has = () => false, hubs = [];
  /** Việc hôm nay nay nằm trong trang Hôm nay. Người không xem đơn thì trang Việc hôm nay chính là trang đầu. */
  const moved = id => (id === "viec" && may("orders.view") ? todayId() : id), hubOf = p => hubs.find(h => h.pages.some(([id]) => id === p));

  // ---------- Khung: ô tìm trên cùng, menu, thanh dưới, dãy tab của nhóm ----------
  function draw({ mine, count, names, sides, brand, foot }) {
    has = id => id === "me" || mine.some(p => p[0] === id); const known = new Set(HUBS.flatMap(h => h[2].map(x => x[0]))), extra = mine.filter(p => !known.has(p[0])).map(p => [p[0], p[1]]);
    $(".shell").classList.add("bc"); hubs = HUBS.map(([id, name, pages]) => ({ id, name, pages: [...pages, ...(id === "quantri" ? extra : [])].filter(([p]) => has(p) && !(p === "viec" && may("orders.view"))) })).filter(h => h.pages.length);
    const tab = ([id, name]) => `<button data-page="${id}">${name}${count(id)}</button>`, main = [...FIRST, "so", "quantri"].map(k => hubs.find(h => h.id === k)).filter(Boolean).slice(0, 4);
    // Sang bên kia thì chỉ có đơn của chính mình nên không có ô tìm chung; chỗ đó ghi rõ đang đứng ở bên nào.
    $(".top").innerHTML = T.visiting() ? `<p class="bc-kia"><strong>Đang ở bên ${esc(beside())}</strong><span>Chỉ hiện đơn của anh/chị</span></p>${sides}` : `<form class="bc-s" role="search">${svg("tim", 20)}<input id="bc-q" type="search" enterkeyhint="search" autocomplete="off" maxlength="20000" placeholder="${may("orders.view") ? "Tìm đơn, khách, hoặc dán tin" : "Tìm khách, phiếu"}" aria-label="Tìm đơn, khách, hoặc dán cả tin, dán ảnh" value="${esc(asked)}">${T.SD && may("orders.view") ? `<button type="button" id="bc-a" aria-label="Tìm bằng ảnh">${svg("anh")}</button>` : ""}</form>${sides}`;
    $(".side").innerHTML = `${brand}<div class="side-list">${hubs.map(h => `<div class="bc-h" data-hub="${h.id}"><button class="bc-hb" data-page="${h.pages[0][0]}">${svg(h.id)}<span>${h.name}</span>${h.pages.length === 1 ? count(h.pages[0][0]) : ""}</button>${h.pages.length > 1 ? `<div class="bc-hs">${h.pages.map(tab).join("")}</div>` : ""}</div>`).join("")}${foot}</div>`;
    $(".bot").innerHTML = `${main.map(h => `<button data-page="${h.pages[0][0]}" data-hub="${h.id}">${svg(h.id)}<span>${h.name}</span>${count(h.pages[0][0])}</button>`).join("")}<button data-menu aria-expanded="false" aria-controls="side">${svg("them")}<span>Thêm</span></button>`;
    if (!$(".bc-t")) $("#main").insertAdjacentHTML("beforebegin", '<nav class="bc-t" aria-label="Các phần của mục này" hidden></nav>'); tabs = tab; bindSearch();
  }
  const beside = (s = T.side()) => (s === "chau_au" ? "Châu Âu, nước khác" : "Đài Loan");
  /** Đầu trang Đơn hàng khi cán bộ bên này sang bên kia: nói rõ ở đây thấy gì, và các câu hỏi phối hợp, vì bên đó không có trang Hôm nay. */
  async function away(el, ok) {
    const draw = async () => {
      const r = await T.PH.load(); if (!ok() || !el || !el.isConnected) return; const ask = T.PH.panel(r, true) + T.PH.panel(r, false);
      el.innerHTML = `<p class="bc-ke">Bên ${esc(beside())}: anh/chị lấy đơn, đăng đơn và thêm nhóm Zalo của mình được. Đơn của cán bộ khác không hiện ở đây; web báo trùng với đơn của ai thì bấm <strong>Liên hệ</strong> để gọi, nhắn Zalo hoặc hỏi trong web.</p>${r && (r.waiting.length || r.mine.length || r.done.length) ? ask : ""}`; act(el, T.PH.acts(r, draw));
    };
    await draw();
  }
  let tabs = () => "";
  /** Gọi mỗi lần đổi trang: tô sáng nhóm đang đứng, vẽ dãy tab của nhóm. */
  function on(p) {
    const h = hubOf(p); document.body.classList.toggle("bc-tim", p === "timhet"); $$("[data-hub]").forEach(b => (h && b.dataset.hub === h.id ? b.setAttribute("aria-current", b.classList.contains("bc-h") ? "true" : "page") : b.removeAttribute("aria-current"))); $(".bot [data-menu]")?.classList.toggle("on", !(h && $(`.bot [data-hub="${h.id}"]`)));
    const n = $(".bc-t"); if (!n) return; n.hidden = !h || h.pages.length < 2; if (n.hidden) { n.innerHTML = ""; return; }
    if (n.dataset.hub !== h.id + T.side()) { n.dataset.hub = h.id + T.side(); n.innerHTML = h.pages.map(tabs).join(""); $$("[data-count]", n).forEach(e => { const s = $(`.side [data-count="${e.dataset.count}"]`); if (s) { e.textContent = s.textContent; e.className = s.className; } }); }
    else if (!n.innerHTML) n.innerHTML = h.pages.map(tabs).join("");
    $$("button", n).forEach(b => (b.dataset.page === p ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"))); $('[aria-current="page"]', n)?.scrollIntoView({ block: "nearest", inline: "center" });
  }

  // ---------- Ô tìm ----------
  let asked = "", what = null, got = null, found = null, adv = null, seq = 0, timer = null; const chosen = new Set();
  const isPost = t => t.trim().length >= 60 || (t.trim().length >= 30 && /\n/.test(t.trim())) || /\/hai-ben(\/chau-au)?\/don\/\d+/.test(t);
  const open = async () => { if (T.page() === "timhet" && $("#bc-r")) return true; if (!(await T.DON.leave({ nav: true }))) return false; await go("timhet"); return true; };
  const ask = async w => { what = w; if (T.page() === "timhet" && $("#bc-r")) return look(); return open(); };
  function bindSearch() {
    const i = $("#bc-q"), f = $(".bc-s"); if (!i) return; const typed = now => { clearTimeout(timer); asked = i.value; const t = asked.trim(); if (!t) { what = null; if (T.page() === "timhet") look(); return; } if (t.length < 2) return; timer = setTimeout(() => ask(isPost(t) ? { text: t } : { q: t }).catch(err => toast(err.message)), now ? 0 : 350); };
    f.onsubmit = e => { e.preventDefault(); typed(true); i.blur(); }; i.oninput = () => typed(false);
    i.onpaste = e => { const pic = [...(e.clipboardData?.files || [])][0], t = e.clipboardData?.getData("text") || ""; if (pic && T.SD) { e.preventDefault(); ask({ file: pic }); } else if (isPost(t) && T.SD) { e.preventDefault(); asked = i.value = t.replace(/\s+/g, " ").slice(0, 120); ask({ text: t }); } };
    if ($("#bc-a")) $("#bc-a").onclick = () => T.SD.pick(pic => { asked = i.value = ""; ask({ file: pic }); });
  }
  const tips = () => `<div class="bc-m"><h2>Một ô tìm cho mọi thứ</h2><ul>${[may("orders.view") && ["hop", "Gõ điều khách nói", "“nữ 38 tuổi cao m52 muốn làm nông” ra đơn hợp, soạn sẵn tin gửi khách"], T.SD && may("orders.view") && ["anh", "Dán cả tin, hoặc bấm hình bức ảnh", "Biết đơn đã có trên web chưa, giống bao nhiêu phần trăm, ai phụ trách"], ["tim", "Gõ tên, mã đơn, 3 số cuối điện thoại", "Ra đơn, khách, phiếu, hồ sơ, nhóm Zalo mà anh/chị được xem"]].filter(Boolean).map(([k, a, b]) => `<li>${svg(k)}<div><strong>${a}</strong><span>${b}</span></div></li>`).join("")}</ul></div>`;
  async function findPage(m) { m.innerHTML = '<h1 class="bc-an">Tìm đơn, khách</h1><div id="bc-r" aria-live="polite"></div>'; act(m, ACTS); m.onchange = e => { if (e.target.name !== "tv") return; const id = Number(e.target.value); if (e.target.checked && chosen.size >= 5) { e.target.checked = false; return toast("Mỗi tin nên gửi tối đa 5 đơn để khách dễ chọn."); } chosen[e.target.checked ? "add" : "delete"](id); send(); }; await look(); if (!what && !matchMedia("(pointer: coarse)").matches) $("#bc-q").focus(); }
  async function look() {
    const el = $("#bc-r"), my = ++seq, still = () => my === seq && el && el.isConnected; if (!el) return; got = found = adv = null; chosen.clear(); if (!what) { el.innerHTML = tips(); return; }
    if (what.file || what.text) { el.innerHTML = '<section class="panel" id="bc-k"></section>'; got = await T.SD.find($("#bc-k"), what, still); return; }
    const q = what.q, side = T.side(); if (!el.innerHTML || $(".bc-m", el)) el.innerHTML = '<p class="muted">Đang tìm...</p>';
    const [a, b] = await Promise.all([api("GET", `/admin/find-all?q=${encodeURIComponent(q.slice(0, 80))}`), may("orders.view") ? api("POST", `/admin${side === "chau_au" ? "/eu" : ""}/advise`, { text: q }).catch(() => null) : null]); if (!still()) return; found = a; adv = b && b.n && (b.rows.length || b.who) ? b : null;
    // Câu nói về một người đi làm thì đơn hợp đứng trước; gõ tên đơn, tên khách thì kết quả đúng chữ đứng trước.
    const list = T.HL.groups(a), fit = adv ? adviseBox(adv) : ""; el.innerHTML = (adv && (adv.who || adv.n > 1) ? fit + list : list + fit) || `<p class="muted">Không thấy gì khớp với “${esc(q)}”. Thử gõ ít chữ hơn, hoặc dán cả tin.</p>`; send();
  }
  const adviseBox = r => `<section class="panel bc-tv"><h2>${r.who ? "Đơn hợp với người này" : "Đơn đang tuyển theo ý này"} <b>${nf(r.total)}</b></h2><p class="bc-y">${r.said.map(x => `<span>${esc(x)}</span>`).join("")}</p>${r.dropped.length ? `<p class="bc-b">Không đơn nào đủ hết điều kiện. Đang bỏ: <strong>${esc(r.dropped.join(", "))}</strong>.</p>` : ""}${r.choice ? `<p class="bc-b">${esc(r.choice.say)}</p>` : ""}
    ${r.rows.length ? `<ul>${r.rows.map(x => `<li><label><input type="checkbox" name="tv" value="${x.id}" aria-label="Chọn đơn ${esc(x.title)}"></label><div><button type="button" class="link" data-act="bcmo" data-id="${x.id}">${esc(x.title)}</button><span>${esc([x.pay, x.people].filter(Boolean).join(" • "))}</span>${x.ok.length ? `<span class="bc-ok">${esc(x.ok.join(", "))}</span>` : ""}${x.ask.length ? `<span class="muted">Đơn chưa ghi: ${esc(x.ask.join(", "))}</span>` : ""}<span class="muted">${x.owner_name ? `Phụ trách: ${esc(x.owner_name)}` : "Chưa giao cho ai"}</span></div></li>`).join("")}</ul>${r.total > r.rows.length ? `<p class="muted">Đang hiện ${nf(r.rows.length)} đơn hợp nhất. Gõ thêm nơi làm, nghề hay mức lương để lọc tiếp.</p>` : ""}<div class="bc-g"><span></span><button type="button" class="btn btn-brand" data-act="bctin">Soạn tin gửi khách</button></div>` : '<p class="muted">Chưa có đơn nào hợp. Thử bỏ bớt điều kiện.</p>'}</section>`;
  const send = () => { const g = $(".bc-g"); if (g) $("span", g).textContent = chosen.size ? `Đã chọn ${nf(chosen.size)} đơn` : "Tích đơn muốn gửi khách"; };
  async function letter() {
    if (!chosen.size) return toast("Hãy tích từ 1 đến 5 đơn muốn gửi khách."); const r = await api("POST", `/admin${T.side() === "chau_au" ? "/eu" : ""}/advise/letter`, { ids: [...chosen] }), share = !!navigator.share;
    const d = dialog({ title: "Tin gửi khách", body: `<p class="muted" style="margin:0 0 8px;">Sửa được trước khi chép. Web không tự gửi, anh/chị dán vào Zalo rồi bấm gửi.${r.left ? ` ${nf(r.left)} đơn vừa rời khỏi web nên đã bỏ ra.` : ""}</p><textarea class="textarea" id="bc-tx" rows="12" aria-label="Tin gửi khách">${esc(r.text)}</textarea><div class="row"><button type="button" class="btn btn-brand" id="bc-cp">Chép tin</button>${share ? '<button type="button" class="btn btn-outline" id="bc-sh">Gửi qua app khác</button>' : ""}</div>` });
    const t = $("#bc-tx", d); $("#bc-cp", d).onclick = async () => { try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand("copy"); } toast("Đã chép tin. Mở Zalo rồi dán vào khung chat."); }; if (share) $("#bc-sh", d).onclick = () => navigator.share({ text: t.value }).catch(() => {});
  }
  const ACTS = new Proxy({ bcmo: d => T.DON.open(Number(d.id), { done: () => go("timhet") }), bctin: letter }, { get: (own, k) => own[k] || (found && T.HL.groupActs(() => found, () => what.q)[k]) || (T.SD && T.SD.foundActs(() => got, () => what)[k]) });

  // ---------- Trang Hôm nay ----------
  const DAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
  const todayText = () => { const d = new Date(Date.now() + 7 * 3600e3); return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };
  async function home(m, _a, ok) {
    const eu = T.side() === "chau_au", me = todayId(), boss = may("leads.all") || may("orders.publish");
    const [o, khoa, hoi, r, dup] = await Promise.all([api("GET", eu ? "/admin/eu/overview" : "/admin/overview"), T.lockInfo(), T.PH.load(), may("leads.own") ? api("GET", `/admin/today?market=${T.side()}`).catch(() => null) : null, api("GET", `${eu ? "/admin/eu" : "/admin"}/duplicates`).catch(() => null)]); if (!ok()) return;
    T.badge(eu ? "euorders" : "orders", o.orders.pending); if (eu) T.badge("eufees", o.fees_unread); else T.badge("users", o.applications || 0); if (o.leads) T.badge("leads", o.leads.todo);
    const w = (r && r.waiting) || {}, self = T.DON.selfPost(), c = o.orders, row = (n, text, button, a, bad = false, more = "") => (n ? `<li class="${bad ? "gap" : ""}"><b>${nf(n)}</b><span>${text}</span><button class="btn ${bad ? "btn-brand" : "btn-outline"} btn-sm" data-act="${a}" ${more}>${button}</button></li>` : "");
    const now = [row(o.leads && o.leads.late, "khách quá giờ gọi", "Gọi ngay", "lead", true, 'data-s="late"'), row(hoi && hoi.waiting.length, "câu hỏi của cán bộ khác chờ anh/chị trả lời", "Trả lời", "toi-hoi", true), row(w.leads, "khách chưa có người chăm sóc", "Chia khách", "chia", true), row(w.tickets, "phiếu hỗ trợ chưa có người xử lý", "Giao phiếu", "giao", true),
      row(dup && dup.total, `đơn giống đơn đã có từ ${dup ? dup.same : 95}%, chờ chọn`, "So và chọn", "nap"), row(c.pending, self ? "đơn chờ đăng" : "đơn chờ duyệt", self ? "Mở đơn của tôi" : "Duyệt lần lượt", "queue"), row(o.leads && o.leads.todo - (o.leads.late || 0), "khách cần gọi, chưa tới hạn", "Xem", "lead", false, 'data-s="todo"')].join("");
    const quick = [may("orders.create") && ["nap", "lay", "Lấy đơn"], r && ["nhap", "nhap", "Nhập khách"], may("orders.view") && ["khop", "hop", "Tìm đơn cho khách"], boss ? ["so", "so", "Báo cáo"] : ["troly", "hoi", "Hỏi trợ lý"]].filter(Boolean);
    const num = (n, l, s) => (n === undefined ? "" : `<button data-act="list" data-s="${s}"><b>${nf(n)}</b><span>${l}</span></button>`), nums = `<div class="bc-n">${num(c.published, "đơn đang đăng", "published")}${num(c.filled, "đã tuyển xong", "filled")}${num(c.closed, "hết hạn", "closed")}${o.leads ? `<button data-act="lead" data-s="todo"><b>${nf(o.leads.todo)}</b><span>khách cần gọi</span></button>` : ""}</div>`;
    m.innerHTML = `<div class="head bc-d"><h1>Hôm nay</h1><span class="muted">${todayText()}</span></div>${T.lockTop(khoa)}
      <div class="bc-qk">${quick.map(([a, i, l]) => `<button data-act="${a}">${svg(i, 24)}<span>${l}</span></button>`).join("")}</div><div id="bc-moi"></div>
      <section class="panel bc-l"><h2>Cần làm ngay</h2>${now ? `<ul>${now}</ul>` : '<p class="muted">Không còn việc gấp nào.</p>'}${o.warnings.filter(x => !/đã quá giờ hẹn gọi lại|khách chưa có cán bộ chăm sóc/.test(x.text)).map(x => `<p class="bc-c"><span>${esc(x.text)}</span>${T.canOpen(x.page) ? `<button class="link" data-act="to" data-p="${x.page}">Xử lý</button>` : ""}</p>`).join("")}</section>
      ${T.installPanel()}${boss ? nums : ""}<div id="bc-hoi">${T.PH.panel(hoi, true)}</div><div id="bc-v"></div>${boss ? "" : nums}<div class="dl-gap" id="thieu"></div>${T.PH.panel(hoi, false)}
      <details class="panel bc-x"><summary>Đơn đủ thông tin tới đâu</summary>${T.DD.panel(o.info)}</details>${o.last_scan ? `<details class="panel"><summary>Lần lấy đơn từ nhóm Zalo gần nhất: ${T.when(o.last_scan.started_at)}, ${nf(o.last_scan.total.found)} đơn</summary>${T.NZ.scanTable(o.last_scan)}</details>` : ""}${T.sidesTable(o.sides)}`;
    act(m, { ...T.installActs, ...T.lockActs(khoa), ...T.PH.acts(hoi, () => go(me)), ...T.DD.acts(), ...T.DON.boardActs(() => go(me)), to: d => go(d.p), side: d => T.setSide(d.s), items: T.NZ.showItems, nhap: () => T.CS.enter(), khop: () => { what = null; asked = ""; $("#bc-q").value = ""; return go("timhet").then(() => $("#bc-q").focus()); }, troly: () => go("assistant"), so: () => go("solieu"), "toi-hoi": () => $("#bc-hoi").scrollIntoView({ behavior: "smooth" }), chia: () => go("leads", { status: "unassigned", officer: "", q: "", page: 1 }), giao: () => go("phieu", { status: "unassigned", kind: "", officer: "", q: "", page: 1 }) });
    T.TK.invite($("#bc-moi")); if (r) await T.CS.today($("#bc-v"), r, ok); await T.DON.boardGaps(ok, true);
  }

  return { moved, draw, on, away, VIEW: { overview: home, euoverview: home, timhet: findPage }, clear: () => { asked = ""; what = null; const i = $("#bc-q"); if (i) i.value = ""; } };
};
