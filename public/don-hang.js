/**
 * Danh sách đơn và màn hình sửa đơn, dùng chung cho hai bên. Nạp trước don-dai-loan.js, quan-ly-au.js và admin.js.
 * Mỗi bên khai các ô nhập, câu chữ và địa chỉ máy chủ của mình bằng add(). Ở đây chỉ lo cách bày và cách làm việc,
 * nên sửa một chỗ là hai bên cùng đổi. Ai được làm gì vẫn do máy chủ quyết định; ở đây chỉ ẩn nút cho gọn.
 */
window.TWDonHang = T => {
  const { $, $$, esc, nf, when, may, opt, api, toast, dialog, confirmBox, badge, act, st, S, go } = T;
  const SIDES = {}, add = c => { SIDES[c.side] = c; state[c.side] = { status: c.start, ...NO_FILTER }; return c; }, here = () => SIDES[T.side()];
  const NO_FILTER = { q: "", source: "", poster: "", importer: "", officer: "", gap: "", country: "", page: 1 }, state = {};
  const wide = () => matchMedia("(min-width: 861px)").matches;

  // ---------- Những mẩu dùng ở nhiều chỗ ----------
  const icon = (d, n = 18) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = { back: icon('<path d="M15 5l-7 7 7 7"/>', 22), next: icon('<path d="M9 5l7 7-7 7"/>', 22), more: icon('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>', 20), person: icon('<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/>', 15), fee: icon('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>', 15) };
  const ago = iso => { if (!iso) return ""; const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 1 ? "vừa xong" : m < 60 ? `${m} phút trước` : m < 1440 ? `${Math.round(m / 60)} giờ trước` : m < 10080 ? `${Math.round(m / 1440)} ngày trước` : when(iso).split(" ").pop(); };
  const SUPPLIER = { company: "Công ty", other: "Đơn vị khác" };
  const officers = () => T.officers(), who = u => (u.phone ? `${u.name} – ${u.phone}` : u.name);
  const own = o => !may(o.status === "pending" ? "orders.edit_unpublished" : "orders.edit_published") && may("orders.edit_own") && o.officer_id === T.me().id;
  const canEdit = o => o.status !== "archived" && (may(o.status === "pending" ? "orders.edit_unpublished" : "orders.edit_published") || own(o));
  const label = o => (o.status === "closed" && !o.closed_reason ? "Đã tuyển xong" : "");
  const day = d => (d ? d.split("-").reverse().join("/") : ""), plainNum = v => { const d = String(v ?? "").replace(/\D/g, ""); return d ? Number(d) : null; };

  // ---------- Việc làm với một đơn ----------
  const DONE = { publish: "Đã đăng đơn lên web.", close: "Đã đánh dấu tuyển xong.", restore: "Đã khôi phục vào Chờ duyệt.", archive: "Đã lưu trữ." };
  /** Những việc ít dùng, gom vào một nút để danh sách và màn hình đơn khỏi rối. */
  const items = o => { const c = here(), pub = may("orders.publish"), arch = may("orders.archive"); return [
    o.status === "published" && pub && ["close", "Đã tuyển xong, ngừng nhận"], o.status === "closed" && pub && ["publish", "Đăng lại lên web"], ...(c.more ? c.more(o) : []),
    o.status === "published" && ["view", "Xem như khách"], may("orders.create") && ["clone", "Chép thành đơn mới"], o.status === "archived" && arch && ["restore", "Khôi phục vào Chờ duyệt"], o.status !== "archived" && arch && ["archive", "Lưu trữ đơn này"]
  ].filter(Boolean); };
  function menu(o, after) {
    const d = dialog({ title: o.title, small: true, body: `<div class="menu">${items(o).map(([k, l]) => `<button type="button" data-k="${k}">${esc(l)}</button>`).join("")}</div>` });
    $("form", d).onclick = e => { const b = e.target.closest("[data-k]"); if (!b) return; d.close(); Promise.resolve(run(o, b.dataset.k, after)).catch(err => toast(err.message)); };
  }
  /** after(việc vừa làm) được gọi khi trạng thái đơn đã đổi. */
  async function run(o, k, after = () => {}) {
    const c = here();
    if (k === "view") return void window.open(c.guest(o), "_blank", "noopener"); if (k === "clone") return clone(o.id); if (c.runs && c.runs[k]) return c.runs[k](o);
    const send = async () => { await api("POST", `${c.api}/orders/${o.id}/${k}`); toast(DONE[k]); await after(k); };
    if (k === "archive") return void confirmBox("Lưu trữ đơn này?", "Đơn rời khỏi web, khôi phục lại được trong mục Lưu trữ.", "Lưu trữ", send); return send();
  }
  /** Sửa nhanh một ô của một hay nhiều đơn mà không phải mở từng đơn. list: các đơn, chỉ cần id và giá trị đang có. */
  function quick(kind, list, after) {
    const c = here(), many = list.length > 1, o = many ? {} : list[0], hints = T.meta()[c.hints] || { names: [], officers: [] }, n = many ? ` cho ${list.length} đơn` : "", keep = many ? '<p class="muted" style="margin:0;">Ô để trống thì giữ nguyên như cũ.</p>' : "";
    const text = (k, l, ph, hintsOf) => `<div class="f"><label for="q-${k}">${l}</label><input class="input" id="q-${k}" name="${k}" value="${esc(o[k])}" placeholder="${esc(ph)}"${hintsOf ? ` list="ql-${k}" autocomplete="off"` : ""}>${hintsOf ? `<datalist id="ql-${k}">${hintsOf.map(x => `<option value="${esc(x)}"></option>`).join("")}</datalist>` : ""}</div>`;
    const pick = (k, l, first, rows) => `<div class="f"><label for="q-${k}">${l}</label><select class="select" id="q-${k}" name="${k}">${many ? '<option value="-">Chọn...</option>' : ""}${opt("", first, many ? "-" : o[k])}${rows.map(([v, x]) => opt(v, x, many ? "-" : o[k])).join("")}</select></div>`;
    const K = {
      officer: [`Giao cán bộ phụ trách${n}`, () => `${pick("officer_id", "Cán bộ phụ trách", "Không giao ai, khách gọi hotline", officers().map(u => [u.id, who(u)]))}<p class="muted" style="margin:0;">Khách thấy tên người này trên đơn, bấm Liên hệ mới ra số.</p>`],
      fee: [`Ghi phí${n}`, () => `${text("fee_internal", "Phí nội bộ (khách không thấy)", "Ví dụ: 49 + pp")}${text("fee_text", "Phí báo cho khách (hiện trên web)", "Chỉ ghi khi công ty đã chốt")}${c.feePick ? c.feePick(pick) : ""}${keep}`],
      supplier: [`Đơn vị tuyển${n}`, () => `${pick("supplier", "Khách thấy trên đơn", c.side === "dai_loan" ? "Theo lựa chọn của nhóm Zalo" : "Chưa rõ, khách thấy: đang cập nhật", [["company", "Công ty trực tiếp tuyển"], ["other", "Đơn vị khác tuyển"]])}`],
      source: [`Nguồn đơn${n}`, () => `${text("source_name", "Nguồn đơn", "Nhóm Zalo, công ty, đối tác...", hints.names)}${text("source_officer", "Người đăng tin", "Tên Zalo của người gửi đơn", hints.officers)}${keep}`]
    }[kind];
    dialog({ title: K[0], small: true, body: K[1](), foot: '<button type="button" class="btn btn-outline" data-close>Thôi</button><button class="btn btn-brand">Lưu</button>', onSubmit: async f => {
      const patch = {}; for (const e of f.elements) if (e.name) { const v = e.value.trim(); if (many && (v === "-" || (v === "" && e.tagName === "INPUT"))) continue; patch[e.name] = ["officer_id", "fee_plan_id"].includes(e.name) ? v || null : v; }
      if (!Object.keys(patch).length) throw new Error("Chưa chọn gì để lưu."); const x = await api("POST", `${c.api}/orders/bulk-edit`, { ids: list.map(y => y.id), patch });
      if (!many && x.failed.length) throw new Error(x.failed[0].reason); await after(); if (x.failed.length) { failed(`Đã lưu ${x.ok} đơn, ${x.failed.length} đơn chưa sửa được`, x.failed); return false; } toast(many ? `Đã lưu ${x.ok} đơn.` : "Đã lưu.");
    } });
  }
  const failed = (title, list) => dialog({ title, small: true, body: `<ul style="margin:0;padding-left:18px;">${list.map(y => `<li><strong>${esc(y.code)}</strong>: ${esc(y.reason)}</li>`).join("")}</ul>`, foot: '<button type="button" class="btn btn-brand" data-close>Đã hiểu</button>' });

  // ---------- Một dòng đơn ----------
  const feeCell = o => (o.fee_internal || o.fee_text ? `${o.fee_internal ? `<b>${esc(o.fee_internal)}</b>` : ""}${o.fee_text ? `<span>${o.fee_hidden ? "Mã phí, khách không thấy: " : "Khách: "}${esc(o.fee_text)}</span>` : ""}` : o.fee_plan_id ? "<b>Theo quy trình phí</b>" : '<em>Chưa ghi phí</em>');
  /** pick: có ô chọn nhiều đơn. mixed: danh sách lẫn nhiều trạng thái nên phải ghi rõ từng đơn. */
  function row(o, { pick = false, picked = false, mixed = false } = {}) {
    const s = o.origin, edit = canEdit(o), swap = edit && !own(o), pub = may("orders.publish"), c = here(), lack = o.missing.length ? `<span class="dr-m">Thiếu: ${esc(o.missing.join(", ").toLowerCase())}</span>` : o.similar && o.status === "pending" ? `<span class="dr-m">Giống đơn ${esc(o.similar.code)}</span>` : "";
    const why = o.status === "closed" && o.closed_reason ? (o.closed_reason === "old" ? "Tự hết hạn vì đăng đã lâu" : "Quá hạn nộp hồ sơ") : o.status === "archived" ? o.archived_reason : "";
    const cell = (k, cls, html, on, name) => (on ? `<button class="dr-e ${cls}" data-act="quick" data-k="${k}" data-id="${o.id}" title="Bấm để sửa ${name}">${html}</button>` : `<div class="dr-e ${cls} khoa">${html}</div>`);
    return `<li class="dr${pick ? "" : " no-pick"}" data-row="${o.id}">${pick ? `<label class="dr-c"><input type="checkbox" class="c" value="${o.id}" ${picked ? "checked" : ""} aria-label="Chọn đơn ${esc(o.code)}"></label>` : ""}
      <button class="dr-t" data-act="open" data-id="${o.id}"><span class="dr-h">${mixed ? st(o.status, label(o)) : ""}${o.urgent ? st("late", "Gấp") : ""}<span>${esc(o.code)}</span></span><strong>${esc(o.title)}</strong><span class="dr-x">${esc(c.facts(o).filter(Boolean).join(" • "))}</span>${lack}${why ? `<span class="dr-m nhat">${esc(why)}</span>` : ""}</button>
      <div class="dr-s"><b>${esc(s.source_name)}</b><span>${esc(s.poster || "Chưa rõ người đăng")}</span></div>
      ${cell("officer", "dr-w", `${I.person}${o.officer_name ? `<b>${esc(o.officer_name)}</b>` : "<em>Chưa giao ai</em>"}`, swap, "người phụ trách")}
      ${cell("fee", "dr-f", `${I.fee}<span class="dr-ff">${feeCell(o)}</span>`, edit, "phí")}
      <div class="dr-d"><span>${esc(ago(s.posted_at || o.created_at))}</span>${o.deadline ? `<span>Hạn ${day(o.deadline).slice(0, 5)}</span>` : ""}</div>
      <div class="dr-a">${o.status === "pending" && pub ? (o.missing.length ? `<button class="btn btn-outline btn-sm" data-act="open" data-id="${o.id}">Bổ sung</button>` : `<button class="btn btn-brand btn-sm" data-act="publish" data-id="${o.id}">Đăng</button>`) : ""}<button class="dr-n" data-act="menu" data-id="${o.id}" aria-label="Việc khác với đơn ${esc(o.code)}">${I.more}</button></div></li>`;
  }
  const HEAD = pick => `<div class="dr dr-head${pick ? "" : " no-pick"}">${pick ? '<label class="dr-c"><input type="checkbox" id="ca" aria-label="Chọn cả trang"></label>' : ""}<span>Đơn</span><span>Nguồn, người đăng</span><span>Phụ trách</span><span>Phí</span><span>Đăng lúc</span><span></span></div>`;
  const rows = (list, o = {}) => (list.length ? `${HEAD(o.pick)}<ul class="drs">${list.map(x => row(x, { ...o, picked: o.chosen && o.chosen.has(x.id) })).join("")}</ul>` : "");
  /** Các nút bấm trên dòng đơn. get(): { orders, ids, queue } đang hiện; after(): tải lại danh sách. */
  const rowActs = (get, after) => {
    const find = d => get().orders.find(o => o.id === Number(d.id));
    return { open: d => open(d.id, { ...get(), done: after }), menu: d => menu(find(d), after), publish: d => run(find(d), "publish", after), quick: d => quick(d.k, [find(d)], after) };
  };

  // ---------- Trang danh sách đơn ----------
  let reload = null;
  async function list(m, arg, ok) {
    const c = here(); if (arg) state[c.side] = { ...state[c.side], ...arg }; const q = () => state[c.side], set = v => { state[c.side] = { ...state[c.side], ...v }; };
    const chosen = new Set(), pick = may("orders.edit_unpublished"), pub = may("orders.publish"), arch = may("orders.archive"); let r = null, src = null, seq = 0;
    const load = async (facets = false) => {
      const my = ++seq, [a, b] = await Promise.all([api("GET", `${c.api}/orders?${new URLSearchParams(q())}`), facets || !src ? api("GET", `${c.api}/sources`) : src]); if (!ok() || my !== seq) return;
      if (!a.orders.length && a.total && q().page > 1) { set({ page: 1 }); return load(); } r = a; src = b; draw();
    };
    m.innerHTML = `<div class="head"><h1>${c.title}</h1>${may("orders.create") ? `<div class="row"><button class="btn btn-outline" data-act="new">Nhập tay</button><button class="btn btn-brand" data-act="nap">Lấy đơn mới</button></div>` : ""}</div>
      <div class="tabs" id="dl-tab" role="tablist"></div><div class="dl-find"><input class="input" id="q" type="search" placeholder="Tìm mã đơn, tên việc, nhà máy, người đăng, nhóm Zalo..." value="${esc(q().q)}" aria-label="Tìm đơn"><button class="btn btn-outline" data-act="filters" aria-expanded="false">Lọc<span id="dl-n"></span></button></div>
      <div class="dl-fil" id="dl-fil"></div><div class="dl-gap" id="dl-gap"></div><div class="panel dl" id="dl"><p class="muted">Đang tải...</p></div><div id="dl-pg"></div><div class="dl-bulk hidden" id="dl-bulk" role="region" aria-label="Việc với các đơn đã chọn"></div>`;
    const FIL = () => [["source", "Mọi nguồn đơn", src.facets.group.map(x => [x.key, `${x.name || "Chưa rõ"} (${nf(x.n)})`])], ["poster", "Mọi người đăng", src.facets.poster.map(x => [x.key, `${x.name || "Chưa rõ"} (${nf(x.n)})`])], ["officer", "Mọi người phụ trách", [["none", "Chưa giao ai"], ...officers().map(u => [u.id, u.name])]], ["importer", "Mọi người lấy về", src.facets.importer.map(x => [x.key, `${x.name || "Chưa rõ"} (${nf(x.n)})`])], ...(c.filters ? c.filters() : [])];
    const draw = () => {
      const f = q(), F = FIL(), on = F.filter(([k]) => f[k]).length, sure = r.found; badge(c.page, r.counts.pending); for (const id of [...chosen]) if (!r.ids.includes(id)) chosen.delete(id);
      $("#dl-tab").innerHTML = [["pending", "Chờ duyệt"], ["published", "Đang đăng"], ["closed", "Hết hạn"], ["archived", "Lưu trữ"], ["all", "Tất cả"]].map(([k, l]) => `<button role="tab" aria-selected="${k === f.status}" data-act="tab" data-s="${k}">${l} <b>${nf(k === "all" ? Object.values(sure).reduce((t, x) => t + x, 0) : sure[k])}</b></button>`).join("");
      $("#dl-fil").innerHTML = `${F.map(([k, l, xs]) => `<select class="select${f[k] ? " on" : ""}" data-f="${k}" aria-label="${l}">${opt("", l, f[k])}${xs.map(([v, x]) => opt(v, x, f[k])).join("")}</select>`).join("")}${on || f.q || f.gap ? '<button class="btn btn-outline btn-sm" data-act="nofilter">Bỏ lọc</button>' : ""}`; $("#dl-n").textContent = on ? ` (${on})` : "";
      const gaps = Object.entries(T.gaps).filter(([k]) => r.gaps[k] || f.gap === k); $("#dl-gap").innerHTML = gaps.length ? `<span class="muted">Cần bổ sung:</span>${gaps.map(([k, l]) => `<button class="chip" aria-pressed="${f.gap === k}" data-act="gap" data-k="${k}">${l} <b>${nf(r.gaps[k])}</b></button>`).join("")}` : "";
      $("#dl").innerHTML = rows(r.orders, { pick, chosen, mixed: f.status === "all" }) || `<p class="muted" style="margin:0;">${on || f.q || f.gap ? "Không có đơn nào khớp. Bỏ bớt điều kiện lọc." : f.status === "pending" ? "Không còn đơn nào chờ duyệt." : "Chưa có đơn nào ở mục này."}</p>`;
      $("#dl-pg").innerHTML = r.total > r.size ? `<div class="row" style="justify-content:center;"><button class="btn btn-outline" data-act="pg" data-d="-1" ${f.page <= 1 ? "disabled" : ""}>Trang trước</button><span>Trang ${f.page}/${Math.ceil(r.total / r.size)}</span><button class="btn btn-outline" data-act="pg" data-d="1" ${f.page * r.size >= r.total ? "disabled" : ""}>Trang sau</button></div>` : ""; bar();
    };
    const bar = () => {
      const b = $("#dl-bulk"), n = chosen.size, all = $("#ca"); b.classList.toggle("hidden", !n); m.classList.toggle("has-bulk", !!n); if (all && r) { all.checked = r.orders.length > 0 && r.orders.every(o => chosen.has(o.id)); all.indeterminate = n > 0 && !all.checked; }
      if (n) b.innerHTML = `<strong>${nf(n)} đơn đã chọn</strong><div>${[pub && ["publish", "Đăng"], ["officer", "Giao cán bộ"], ["fee", "Ghi phí"], ["source", "Nguồn đơn"], ["supplier", "Đơn vị tuyển"], arch && ["archive", "Lưu trữ"]].filter(Boolean).map(([k, l]) => `<button class="btn ${k === "publish" ? "btn-brand" : "btn-outline"} btn-sm" data-act="many" data-k="${k}">${l}</button>`).join("")}<button class="link" data-act="none">Bỏ chọn</button></div>`;
    };
    const again = async () => { await load(true); }, move = v => { set({ page: 1, ...v }); chosen.clear(); return load(); }; reload = again;
    const many = k => {
      const ids = [...chosen], after = async () => { chosen.clear(); await again(); }; if (ids.length > 100) return toast("Mỗi lần làm tối đa 100 đơn."); if (!["publish", "archive"].includes(k)) return quick(k, ids.map(id => ({ id })), after); const up = k === "publish";
      confirmBox(up ? `Đăng ${ids.length} đơn?` : `Lưu trữ ${ids.length} đơn?`, up ? "Các đơn này sẽ hiện công khai trên web. Đơn thiếu thông tin hoặc quá hạn thì không đăng, web báo lại lý do." : "Đơn rời khỏi web, khôi phục lại được trong mục Lưu trữ.", up ? "Đăng" : "Lưu trữ", async () => { const x = await api("POST", `${c.api}/orders/bulk`, { ids, action: k }); await after(); if (x.failed.length) { failed(`${up ? "Đã đăng" : "Đã lưu trữ"} ${x.ok} đơn, ${x.failed.length} đơn chưa làm được`, x.failed); return false; } toast(`${up ? "Đã đăng" : "Đã lưu trữ"} ${x.ok} đơn.`); });
    };
    act(m, { ...rowActs(() => ({ orders: r.orders, ids: r.ids, queue: q().status === "pending" }), again), new: () => create({}, { done: again }), nap: () => go(c.intake), tab: d => move({ status: d.s, gap: "" }), gap: d => move({ gap: q().gap === d.k ? "" : d.k }), nofilter: () => { $("#q").value = ""; return move({ ...NO_FILTER }); }, pg: async d => { set({ page: q().page + Number(d.d) }); await load(); scrollTo(0, 0); },
      filters: (_d, b) => { const on = $("#dl-fil").classList.toggle("open"); b.setAttribute("aria-expanded", on); }, many: d => many(d.k), none: () => { chosen.clear(); $$(".c", m).forEach(x => { x.checked = false; }); bar(); } });
    m.onchange = e => { const t = e.target; if (t.dataset.f) return move({ [t.dataset.f]: t.value }).catch(err => toast(err.message)); if (t.id === "ca") $$(".c", m).forEach(x => { x.checked = t.checked; chosen[t.checked ? "add" : "delete"](Number(x.value)); }); else if (t.classList.contains("c")) chosen[t.checked ? "add" : "delete"](Number(t.value)); else return; bar(); };
    let deb; $("#q").oninput = e => { clearTimeout(deb); deb = setTimeout(() => move({ q: e.target.value }).catch(err => toast(err.message)), 350); };
    await load();
  }

  // ---------- Đầu trang Tổng quan: việc cần làm, bấm là làm luôn ----------
  function board(counts, leads) {
    const card = (n, l, how, a, extra = "", cls = "") => `<button class="viec ${cls}" data-act="${a}" ${extra}><b>${nf(n)}</b><span>${l}</span><em>${how}</em></button>`;
    return `<div class="viecs">${card(counts.pending, "đơn chờ duyệt", counts.pending ? "Duyệt lần lượt" : "Đã duyệt hết", counts.pending ? "queue" : "list", 'data-s="pending"', counts.pending ? "can" : "")}${leads ? card(leads.todo, "khách cần gọi", leads.late ? `${nf(leads.late)} khách quá giờ` : "Mở danh sách khách", "lead", `data-s="${leads.late ? "late" : "todo"}"`, leads.late ? "gap" : "") : ""}${card(counts.published, "đơn đang đăng", "Xem danh sách", "list", 'data-s="published"')}${card(counts.closed, "đơn hết hạn", "Xem, đăng lại", "list", 'data-s="closed"')}</div><div class="dl-gap" id="thieu"></div>`;
  }
  const boardActs = again => { const c = () => here(), to = f => go(c().page, { ...NO_FILTER, ...f }); return { nap: () => go(c().intake), list: d => to({ status: d.s }), gap: d => to({ status: "published", gap: d.k }), lead: d => go("leads", { status: d.s, officer: "", q: "", page: 1 }), queue: async () => { const r = await api("GET", `${c().api}/orders?status=pending&size=1`); if (!r.ids.length) return toast("Không còn đơn nào chờ duyệt."); await open(r.ids[0], { ids: r.ids, queue: true, done: again }); } }; };
  /** Đơn đang đăng còn thiếu gì, đếm sau khi trang đã hiện để mở trang cho nhanh. */
  async function boardGaps(ok) { const r = await api("GET", `${here().api}/orders?status=published&size=1`).catch(() => null), e = $("#thieu"); if (!r || !ok() || !e) return; const g = Object.entries(T.gaps).filter(([k]) => r.gaps[k]); if (g.length) e.innerHTML = `<span class="muted">Đơn đang đăng cần bổ sung:</span>${g.map(([k, l]) => `<button class="chip" data-act="gap" data-k="${k}">${l} <b>${nf(r.gaps[k])}</b></button>`).join("")}`; }

  // ---------- Các kiểu ô nhập trong màn hình đơn ----------
  /** miss: tên các ô bắt buộc còn trống, để tô vàng. x: { wide, hint, ph, list }. */
  const kit = (o, miss) => {
    const cls = n => (miss.has(n) ? " miss" : ""), wrap = (n, l, html, x = {}) => `<div class="f${x.wide ? " wide" : ""}${x.half ? " half" : ""}"><label for="o-${n}">${l}</label>${html}${x.hint ? `<p class="hint">${x.hint}</p>` : ""}</div>`;
    const input = (n, x = {}, extra = "") => `<input class="input${cls(n)}${x.auto ? " auto" : ""}" id="o-${n}" name="${n}" value="${esc(x.value ?? o[n])}" placeholder="${esc(x.ph)}" ${extra}>`;
    const numIn = (n, name = "") => input(n, { value: o[n] ? nf(o[n]) : "" }, `inputmode="numeric" data-num autocomplete="off"${name ? ` aria-label="${name}"` : ""}`), YES = [["1", "Có"], ["0", "Không"], ["", "Chưa rõ"]], tri = v => (v === null || v === undefined || v === "" ? "" : Number(v) ? "1" : "0");
    const seg = (n, l, list, cur, x = {}) => `<fieldset class="f seg${x.wide ? " wide" : ""}${x.tri ? " tri" : ""}${cls(n)}" ${x.off ? "disabled" : ""}><legend>${l}</legend><div id="o-${n}" tabindex="-1">${list.map(([v, t]) => `<label><input type="radio" name="${n}" value="${esc(v)}" ${String(cur ?? "") === v ? "checked" : ""}><span>${esc(t)}</span></label>`).join("")}</div>${x.hint ? `<p class="hint">${x.hint}</p>` : ""}</fieldset>`;
    return {
      t: (n, l, x = {}) => wrap(n, l, `${input(n, x, x.list ? `list="dl-${n}" autocomplete="off"` : "")}${x.list ? `<datalist id="dl-${n}">${[...new Set(x.list.filter(Boolean))].map(v => `<option value="${esc(v)}"></option>`).join("")}</datalist>` : ""}`, x),
      num: (n, l, x = {}) => wrap(n, l, numIn(n), { half: true, ...x }), date: (n, l, x = {}) => wrap(n, l, `<input class="input${cls(n)}" id="o-${n}" name="${n}" type="date" value="${esc(o[n])}">`, { half: true, ...x }),
      area: (n, l, rows, x = {}) => wrap(n, l, `<textarea class="textarea${cls(n)}" id="o-${n}" name="${n}" rows="${rows}" placeholder="${esc(x.ph)}">${esc(x.value ?? o[n])}</textarea>`, { wide: true, ...x }),
      sel: (n, l, list, none, x = {}) => wrap(n, l, `<select class="select${cls(n)}" id="o-${n}" name="${n}" ${x.off ? "disabled" : ""}>${none === null ? "" : opt("", none, x.value ?? o[n])}${x.html || list.map(v => (Array.isArray(v) ? opt(v[0], v[1], x.value ?? o[n]) : opt(v, v, x.value ?? o[n]))).join("")}</select>`, x),
      /** Hai ô đi đôi: tuổi từ, đến; chiều cao nam, nữ. */
      pair: (l, a, b, words = ["Từ", "Đến"], unit = "") => `<div class="f duo" role="group" aria-label="${l}"><span>${l}${unit ? ` <small>(${unit})</small>` : ""}</span><div>${[a, b].map((n, i) => `<label for="o-${n}"><i>${words[i]}</i>${numIn(n, `${l}: ${words[i].toLowerCase()}`)}</label>`).join("")}</div></div>`,
      seg, tri: (n, l) => seg(n, l, YES, tri(o[n]), { tri: true }), check: (n, l) => `<label class="check"><input type="checkbox" name="${n}" ${o[n] ? "checked" : ""}> <span>${l}</span></label>`
    };
  };

  // ---------- Thẻ Quản lý đơn: nguồn, người phụ trách, phí, đơn vị tuyển ----------
  function manage(o, K, c, x) {
    const h = T.meta()[c.hints] || { names: [], officers: [] }, s = o.origin, off = !cur.isNew && own(o), g = SUPPLIER[o.supplier_group];
    /** Ô chưa gõ gì nhưng web đã biết theo nhóm Zalo: hiện sẵn giá trị đó, gõ vào thì thay. */
    const theo = (known, ph) => (known ? { ph: known, auto: true } : { ph });
    const from = s ? `${{ scan: "Quét từ nhóm Zalo", auto: "Web tự quét", manual: "Nhập tay", paste: "Dán tin", file: "Đọc từ tệp" }[s.how]}, ${esc(s.importer || "chưa rõ ai")} lấy về ${when(s.imported_at)}${s.posted_at ? `. Tin đăng ${when(s.posted_at)}` : ""}.${s.again.length ? ` Cũng thấy ở: ${s.again.slice(0, 3).map(a => esc(a.group_name)).join(", ")}.` : ""}` : "";
    return `<section class="card quanly" id="p-ql"><h3>Quản lý đơn</h3><p class="muted boxsub">Nguồn đơn và phí nội bộ chỉ cán bộ thấy.</p><div class="form">
      ${K.t("source_name", "Nguồn đơn", { list: h.names, ...theo(!o.source_name && s && s.source_key.startsWith("g:") && s.source_name, "Nhóm Zalo, công ty, đối tác...") })}${K.t("source_officer", "Người đăng tin", { list: [...h.officers, ...officers().map(who)], ...theo(!o.source_officer && s && s.poster, "Tên Zalo của người gửi đơn") })}${from ? `<p class="hint wide">${from}</p>` : ""}
      ${K.sel("officer_id", "Cán bộ phụ trách", officers().map(u => [u.id, who(u)]), "Không giao ai, khách gọi hotline", { off, hint: "Khách thấy tên, bấm Liên hệ mới ra số." })}
      ${K.seg("supplier", "Đơn vị tuyển (khách thấy)", [["company", "Công ty"], ["other", "Đơn vị khác"], ["", g ? "Theo nhóm" : "Chưa rõ"]], o.supplier || "", { off, hint: g ? `Nhóm Zalo của đơn đang chọn: ${g.toLowerCase()}.` : "" })}
      ${K.t("fee_internal", "Phí nội bộ (khách không thấy)", { ph: "Ví dụ: 49 + pp" })}${K.t("fee_text", "Phí báo cho khách (hiện trên web)", { ph: "Chỉ ghi khi công ty đã chốt", hint: o.fee_hidden ? 'Đây là mã phí nội bộ nên web không cho khách thấy. <button type="button" class="link" data-od="movefee">Chuyển sang ô phí nội bộ</button>' : "" })}${c.manage ? c.manage(o, K, x) : ""}</div></section>`;
  }

  // ---------- Cột tin gốc, tệp gốc, đơn giống ----------
  const digits = raw => String(raw).split(/(\d[\d.,:/-]*\d|\d)/).map((x, i) => (i % 2 ? `<b>${esc(x)}</b>` : esc(x))).join("");
  function sourcePane(o) {
    const files = o.files || [], pics = files.filter(f => f.on_disk && T.isPic(f.kind)), rest = files.filter(f => !pics.includes(f)), sim = o.similar; if (!o.raw_text && !files.length && !sim) return "";
    return `<aside class="od-src" aria-label="Tin gốc">${sim ? `<section class="card giong"><h3>Giống đơn ${esc(sim.code)}${sim.score ? ` (${sim.score}%)` : ""}</h3><p class="muted">${esc(sim.title)} ${st(sim.status)}</p><div id="od-cmp"><button type="button" class="btn btn-outline btn-sm" data-od="compare">So hai đơn</button></div></section>` : ""}
      ${pics.map(f => `<section class="card"><h3>Ảnh gốc</h3><div class="od-pic" data-pic="${f.id}"><p class="muted">Đang mở ảnh ${esc(f.name)}...</p></div></section>`).join("")}${rest.length ? `<section class="card"><h3>Tệp gốc</h3><div class="row">${rest.map(f => (f.on_disk ? `<button type="button" class="btn btn-outline btn-sm" data-od="file" data-id="${f.id}" data-n="${esc(f.name)}">Tải ${esc(f.name)}</button>` : `<span class="muted">${esc(f.name)}: tệp gốc không còn trên máy</span>`)).join("")}</div></section>` : ""}
      ${o.leftover && o.leftover.length ? `<section class="card"><h3>Chưa xếp vào ô nào</h3><p class="muted">Xem có cần ghi thêm vào đơn không.</p><ul class="sot">${o.leftover.map(x => `<li>${esc(x)}</li>`).join("")}</ul></section>` : ""}
      ${o.raw_text ? `<section class="card"><h3>${files.length ? "Chữ web đọc được" : "Tin gốc"}</h3><pre class="raw">${digits(o.raw_text)}</pre></section>` : ""}</aside>`;
  }
  async function compare() {
    const c = cur.cfg, a = (await api("GET", `${c.api}/orders/${cur.order.similar.id}`)).order, b = { ...cur.order, ...read() }, name = v => (v === null || v === undefined || v === "" ? "Chưa ghi" : typeof v === "number" ? nf(v) : v === true ? "Có" : v === false ? "Không" : v);
    const say = (k, o) => (k === "officer_id" ? o.officer_name || "Chưa giao ai" : c.tris.includes(k) || ["urgent", "fast_visa", "salary_assumed"].includes(k) ? (o[k] === null || o[k] === undefined || o[k] === "" ? "Chưa ghi" : Number(o[k]) ? "Có" : "Không") : k === "supplier" ? SUPPLIER[o[k]] || "Chưa rõ" : name(o[k]));
    const diff = Object.entries(c.names).filter(([k]) => k in a && say(k, a) !== say(k, b) && !["code"].includes(k)), el = $("#od-cmp"); if (!el) return;
    el.innerHTML = `${diff.length ? `<table class="t cmp"><thead><tr><th></th><th>Đơn này</th><th>Đơn ${esc(a.code)}</th></tr></thead><tbody>${diff.map(([k, l]) => `<tr><td>${esc(l)}</td><td>${esc(say(k, b))}</td><td>${esc(say(k, a))}</td></tr>`).join("")}</tbody></table>` : '<p>Các ô chính giống hệt nhau.</p>'}<div class="row" style="margin-top:10px;"><button type="button" class="btn btn-outline btn-sm" data-od="other" data-id="${a.id}">Mở đơn ${esc(a.code)}</button>${may("orders.archive") && cur.order.status !== "archived" ? '<button type="button" class="btn btn-outline btn-sm" data-od="twin">Đơn này trùng, lưu trữ</button>' : ""}</div>`;
  }

  // ---------- Màn hình đơn ----------
  /** Đơn đang mở: { cfg, order, isNew, x: dữ liệu thêm của từng bên, ids, queue, done, changed, snap }. null là không mở. */
  let cur = null, pushed = false;
  const box = document.createElement("div"); box.id = "sheet"; box.hidden = true; document.body.append(box);
  const form = () => $("form", box);
  function read() {
    const c = cur.cfg, o = {}; for (const e of form().elements) { if (!e.name || e.closest("[data-skip]") || e.matches(":disabled")) continue; if (e.type === "radio") { if (e.checked) o[e.name] = e.value; } else o[e.name] = e.type === "checkbox" ? e.checked : e.dataset.num !== undefined ? plainNum(e.value) : e.value.trim(); }
    for (const k of c.tris) if (k in o) o[k] = o[k] === "" ? null : o[k] === "1"; for (const k of c.nulls) if (k in o) o[k] = o[k] || null; return c.read ? c.read(o) : o;
  }
  const dirty = () => !!cur && !!form() && !cur.locked && JSON.stringify(read()) !== cur.snap;
  const lack = o => { const c = cur.cfg, must = o.missing || [], names = c.required(); return { must: must.map(l => [names[l] || "title", l]), should: [!o.officer_id && ["officer_id", "Cán bộ phụ trách"], !o.fee_internal && !o.fee_text && !o.fee_plan_id && ["fee_internal", "Phí"], !o.supplier && !o.supplier_group && ["supplier", "Đơn vị tuyển"], ...(c.advised ? c.advised(o) : [])].filter(Boolean) }; };

  function draw() {
    const { cfg: c, order: o, isNew, x } = cur, editable = isNew || canEdit(o), L = lack(o), K = kit(o, new Set(L.must.map(y => y[0]))), parts = c.parts(o, K, x), src = isNew ? "" : sourcePane(o), pub = may("orders.publish") && editable && ["pending", "closed"].includes(isNew ? "pending" : o.status), at = cur.ids ? cur.ids.indexOf(o.id) : -1;
    const why = [...(o.pending_reasons || []), ...(o.warnings || [])].filter(t => !/^(Thiếu:|Giống \d|Đủ thông tin)/.test(t)); cur.locked = !editable; cur.view = cur.view && src ? cur.view : "";
    const btns = `${editable ? `<button class="btn btn-outline" value="save">${isNew ? "Lưu, chờ duyệt" : "Lưu"}</button>` : ""}${pub ? `<button class="btn btn-brand" value="publish">${isNew ? "Đăng ngay" : o.status === "closed" ? "Lưu và đăng lại" : "Lưu và đăng"}</button>` : ""}`, chip = ([f, l], k) => `<button type="button" class="chip ${k}" data-od="goto" data-f="${f}">${esc(l)}</button>`;
    box.innerHTML = `<form class="od${src ? "" : " mot"}" novalidate aria-label="${isNew ? "Tạo đơn" : `Đơn ${esc(o.code)}`}"><header class="od-h"><button type="button" class="od-i" data-od="close" aria-label="Quay lại danh sách">${I.back}</button>
        <div class="od-tt"><h2 tabindex="-1">${esc(isNew ? cur.title : o.title)}</h2><div>${isNew ? '<span class="muted">Đơn mới, chưa lưu</span>' : `${st(o.status, label(o))}<span class="muted">${esc(o.code)}${o.published_by ? ` • ${esc(o.published_by)} đăng ${esc(ago(o.published_at))}` : ""}</span>`}</div></div>
        ${at >= 0 && cur.ids.length > 1 ? `<div class="od-nav"><button type="button" class="od-i" data-od="step" data-d="-1" aria-label="Đơn trước" ${at ? "" : "disabled"}>${I.back}</button><span>${nf(at + 1)}/${nf(cur.ids.length)}</span><button type="button" class="od-i" data-od="step" data-d="1" aria-label="Đơn sau" ${at < cur.ids.length - 1 ? "" : "disabled"}>${I.next}</button></div>` : ""}
        ${isNew ? "" : `<button type="button" class="od-i" data-od="menu" aria-label="Việc khác với đơn này">${I.more}</button>`}<div class="od-b">${btns}</div></header>
      <nav class="od-j" aria-label="Các phần của đơn">${src ? `<button type="button" class="od-v" data-od="view" aria-pressed="${cur.view === "src"}">Tin gốc</button>` : ""}<button type="button" data-od="jump" data-p="ql">Quản lý</button>${parts.map(p => `<button type="button" data-od="jump" data-p="${p.id}">${esc(p.short || p.name)}</button>`).join("")}</nav>
      <div class="od-w" data-view="${cur.view}"><div class="od-main">${isNew ? "" : `<section class="card dai${L.must.length ? " bad" : o.status === "pending" && !why.length ? " xong" : ""}">${o.status === "archived" ? "<p>Đơn đang lưu trữ. Khôi phục rồi mới sửa được.</p>" : !editable ? "<p>Anh/chị chỉ xem được đơn này.</p>" : L.must.length ? `<p><strong>Chưa đăng được, còn thiếu:</strong></p><div class="chips">${L.must.map(y => chip(y, "must")).join("")}</div>` : o.status === "pending" ? '<p><strong>Đủ thông tin để đăng.</strong> So lại với tin gốc rồi bấm Lưu và đăng.</p>' : ""}${editable && L.should.length ? `<p class="muted">Nên bổ sung:</p><div class="chips">${L.should.map(y => chip(y, "")).join("")}</div>` : ""}${why.length ? `<ul class="reasons">${why.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}</section>`}
        <fieldset class="plainset" ${editable ? "" : "disabled"}>${manage(o, K, c, x)}${parts.map(p => `<section class="card" id="p-${p.id}"><h3>${esc(p.name)}</h3>${p.sub ? `<p class="muted boxsub">${p.sub}</p>` : ""}<div class="form">${p.html}</div></section>`).join("")}</fieldset></div>${src}</div>
      <footer class="od-f${btns ? "" : " hidden"}"><div class="err" role="alert" hidden></div>${src ? `<button type="button" class="btn btn-outline od-v" data-od="view">${cur.view === "src" ? "Sửa đơn" : "Tin gốc"}</button>` : ""}${btns}</footer></form>`;
    const strip = $(".card.dai", box); if (strip && !strip.textContent.trim()) strip.remove(); if (c.wire) c.wire(box, o, x); cur.snap = JSON.stringify(read());
    $$("[data-num]", box).forEach(e => { e.onblur = () => { const n = plainNum(e.value); e.value = n === null ? "" : nf(n); }; }); $$("[data-pic]", box).forEach(async e => { try { e.innerHTML = `<img class="ndimg" src="${await T.picture(c.api, e.dataset.pic)}" alt="Ảnh gốc của đơn">`; } catch (err) { e.innerHTML = `<p class="muted">${esc(err.message)}</p>`; } });
  }
  function show() { if (box.hidden) { box.hidden = false; document.body.classList.add("co-don"); } if (!pushed) { history.pushState({ don: 1 }, ""); pushed = true; } }
  /** nav: đang chuyển sang trang khác, không lùi lịch sử để khỏi giật về trang cũ. swap: đóng đơn này để mở ngay đơn khác. */
  function hide({ nav = false, swap = false } = {}) {
    if (!cur) return; const { done, changed } = cur; cur = null; if (swap) return; box.hidden = true; box.innerHTML = ""; document.body.classList.remove("co-don"); if (pushed) { pushed = false; if (!nav) history.back(); } if (changed && done && !nav) Promise.resolve(done()).catch(err => toast(err.message));
  }
  addEventListener("popstate", async () => { if (!cur || !pushed) return; pushed = false; if (!dirty()) return hide(); show(); if (await ask()) hide(); });
  addEventListener("beforeunload", e => { if (dirty()) e.preventDefault(); });
  /** Còn thay đổi chưa lưu thì hỏi. Trả về true khi được rời đi. */
  const ask = () => new Promise(done => {
    let yes = false; const d = dialog({ title: "Còn thay đổi chưa lưu", small: true, body: `<p style="margin:0;">Anh/chị vừa sửa ${cur.isNew ? "đơn mới" : `đơn ${esc(cur.order.code)}`} mà chưa lưu.</p>`, foot: '<button type="button" class="btn btn-outline" data-close>Ở lại</button><button class="btn btn-outline" value="drop">Bỏ thay đổi</button><button class="btn btn-brand" value="save">Lưu lại</button>', onSubmit: async (_f, how) => { if (how === "save") await store(); yes = true; } });
    d.addEventListener("close", () => done(yes), { once: true });
  });
  const leave = async o => { if (!cur) return true; if (dirty() && !(await ask())) return false; hide(o); return true; };

  async function load(id) {
    const c = cur.cfg, my = cur; box.setAttribute("aria-busy", "true");
    try { const r = await c.load(id); if (cur !== my) return; Object.assign(cur, { order: r.order, x: r.x || {}, isNew: false }); draw(); const w = $(".od-w", box); w.scrollTop = 0; $(".od-tt h2", box).focus({ preventScroll: true }); }
    catch (err) { if (cur !== my) return; if (!form()) { hide(); throw err; } fail(err); } finally { box.removeAttribute("aria-busy"); }
  }
  /** Đóng đơn mà đang đứng ở trang Đơn hàng thì tải lại danh sách. */
  const back = c => () => { if (reload && here() === c && T.page() === c.page) return reload(); };
  /** ids: các đơn trong danh sách đang xem để bấm trước, sau. queue: đang duyệt đơn chờ, đăng xong thì mở đơn kế tiếp. */
  async function open(id, { ids = null, queue = false, done = null } = {}) {
    const was = cur; if (cur && !(await leave({ swap: true }))) return; const c = here(); cur = { cfg: c, ids: ids && ids.includes(Number(id)) ? [...ids] : null, queue, done: done || (was && was.done) || back(c), changed: !!was && !!was.changed, view: "" };
    box.innerHTML = '<p class="boot">Đang mở đơn...</p>'; show(); await load(Number(id));
  }
  async function create(draft = {}, { title = "Tạo đơn mới", done = null, focus = "title" } = {}) {
    const was = cur; if (cur && !(await leave({ swap: true }))) return; const c = here(), blank = await c.blank(); cur = { cfg: c, isNew: true, title, ids: null, changed: !!was && !!was.changed, done: done || (was && was.done) || back(c), order: { ...blank.order, ...draft }, x: blank.x || {}, view: "" }; draw(); show(); const e = $(`#o-${focus}`, box); if (e && wide()) e.focus();
  }
  async function clone(id) { const c = here(), o = (await api("GET", `${c.api}/orders/${id}`)).order, keep = Object.fromEntries(c.keep.map(k => [k, o[k]])); await create(keep, { title: "Đơn mới, chép từ đơn cũ", focus: c.first }); toast("Đã chép. Điền lại những ô riêng của đơn này."); }

  /** Lưu những gì đang gõ. Lỗi thì ném ra để nơi gọi hiện. */
  async function store(publish = false) {
    const c = cur.cfg, my = cur;
    if (cur.isNew) { const r = await api("POST", `${c.api}/orders`, { ...read(), publish }); cur.changed = true; return r.order; }
    if (!dirty()) return cur.order; const r = await api("PATCH", `${c.api}/orders/${cur.order.id}`, { ...read(), version: cur.order.version }); if (cur !== my) return r.order; cur.changed = true; cur.order = { ...cur.order, ...r.order }; cur.snap = JSON.stringify(read()); return cur.order;
  }
  const fail = err => { const e = $(".od-f:not(.hidden) .err", box); if (!e) return toast(err.message); e.textContent = err.message; e.hidden = false; if (err.code === "STALE") e.insertAdjacentHTML("beforeend", ' <button type="button" class="link" data-od="reload">Mở bản mới nhất</button>'); if (err.code === "DUPLICATE" && err.data && err.data.order_id) e.insertAdjacentHTML("beforeend", ` <button type="button" class="link" data-od="other" data-id="${err.data.order_id}">Mở đơn đó</button>`); };
  /** Đăng mà còn thiếu ô: tô các ô đó và đưa tới ô đầu tiên. Đơn mới thì chỉ tô, không vẽ lại, để giữ những gì đang gõ. */
  const need = err => {
    if (!cur.isNew) { redraw(); fail(err); } const list = Object.entries(cur.cfg.required()).filter(([l]) => err.message.includes(l)).map(([, f]) => $(`#o-${f}`, box)).filter(Boolean);
    list.forEach(e => (e.closest(".seg") || e).classList.add("miss")); if (list.length) jump(list[0].closest(".f") || list[0]);
  };
  const redraw = () => { const w = $(".od-w", box), at = w.scrollTop; draw(); $(".od-w", box).scrollTop = at; };
  async function submit(how) {
    const my = cur, wasNew = cur.isNew, o = await store(how === "publish"); if (cur !== my) return;
    if (wasNew) { hide(); return toast(`Đã ${how === "publish" ? "đăng" : "lưu"} đơn ${o.code}.`); }
    if (how !== "publish") { redraw(); return toast("Đã lưu."); } await api("POST", `${cur.cfg.api}/orders/${o.id}/publish`); await moved("Đã đăng đơn lên web.");
  }
  /** Đơn vừa rời khỏi hàng chờ duyệt: mở đơn kế tiếp, hết thì về danh sách. Không phải đang duyệt lần lượt thì ở lại đơn. */
  async function moved(say) {
    cur.changed = true; if (!cur.queue || !cur.ids) { toast(say); return load(cur.order.id); } const at = cur.ids.indexOf(cur.order.id); cur.ids.splice(at, 1);
    if (!cur.ids.length) { hide(); return toast(`${say} Hết đơn chờ duyệt.`); } toast(`${say} Sang đơn kế tiếp.`); cur.view = ""; return load(cur.ids[Math.min(at, cur.ids.length - 1)]);
  }

  const jump = el => { if (!el) return; const w = $(".od-w", box); if (cur.view) { cur.view = ""; view(); } const main = $(".od-main", box), pane = wide() && getComputedStyle(main).overflowY === "auto" ? main : w; pane.scrollTo({ top: el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 12, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const view = () => { $(".od-w", box).dataset.view = cur.view; $(".od-w", box).scrollTop = 0; $$(".od-v", box).forEach(b => { if (b.closest(".od-f")) b.textContent = cur.view === "src" ? "Sửa đơn" : "Tin gốc"; else b.setAttribute("aria-pressed", cur.view === "src"); }); };
  const DO = {
    close: () => leave(), reload: () => load(cur.order.id), view: () => { cur.view = cur.view === "src" ? "" : "src"; view(); }, jump: d => jump($(`#p-${d.p}`, box)), compare, menu: () => menu(cur.order, async k => (k === "archive" || k === "publish" ? moved(DONE[k]) : (cur.changed = true, load(cur.order.id)))),
    goto: d => { const e = $(`#o-${d.f}`, box); if (!e) return; jump(e.closest(".f") || e); (e.matches("input, select, textarea") ? e : $("input", e) || e).focus({ preventScroll: true }); },
    step: async d => { const to = cur.ids[cur.ids.indexOf(cur.order.id) + Number(d.d)]; if (to && (!dirty() || (await ask()))) await load(to); },
    movefee: () => { const a = $("#o-fee_text", box), b = $("#o-fee_internal", box); b.value = [b.value.trim(), a.value.trim()].filter(Boolean).join("; "); a.value = ""; toast("Đã chuyển. Nhớ bấm Lưu."); },
    file: d => T.saveFile(cur.cfg.api, d.id, d.n), other: d => open(d.id, { done: cur.done }), twin: () => run(cur.order, "archive", () => moved("Đã lưu trữ đơn trùng."))
  };
  box.addEventListener("click", async e => { const b = e.target.closest("[data-od]"); if (!b || b.disabled || !cur) return; b.disabled = true; try { await DO[b.dataset.od](b.dataset); } catch (err) { toast(err.message); } finally { b.disabled = b.dataset.od === "step" && !b.isConnected; } });
  box.addEventListener("submit", async e => {
    e.preventDefault(); if (!cur || cur.saving) return; const how = e.submitter?.value || "save", my = cur, btns = $$(".od-h button, .od-f button", box); my.saving = true; $(".od-f .err", box).hidden = true; btns.forEach(b => { b.dataset.was = b.disabled; b.disabled = true; });
    try { await submit(how); } catch (err) { if (cur === my) { fail(err); if (err.code === "MISSING_FIELDS") need(err); } } finally { my.saving = false; btns.forEach(b => { b.disabled = b.dataset.was === "true"; }); }
  });
  // Điền xong ô nào thì dấu nhắc của ô đó tự đổi màu, để thấy ngay còn thiếu gì.
  const tick = e => { const n = e.target.name; if (!n) return; const b = $(`.dai [data-f="${n}"]`, box); if (b) b.classList.toggle("ok", e.target.type === "radio" ? !!e.target.value : !!e.target.value.trim()); }; box.addEventListener("input", tick); box.addEventListener("change", tick);
  document.addEventListener("keydown", e => {
    if (!cur || $("#dlg").open) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); const b = $('.od-h [value="save"]', box); if (b && form()) form().requestSubmit(b); } else if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); leave(); }
  });

  return { add, SIDES, list, board, boardActs, boardGaps, rows, rowActs, open, create, leave, hide, busy: () => !!cur, state, NO_FILTER, icon };
};
