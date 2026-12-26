/**
 * Trang Lấy đơn, dùng chung cho hai bên: quét nhóm Zalo, nạp ảnh và tệp, dán tin. Nạp sau don-hang.js.
 * Trình duyệt chỉ gửi tệp và hiện kết quả. Đọc chữ, tách đơn, kiểm tra quyền đều ở máy chủ (server/scanner.js, server/file-intake.js).
 */
window.TWNapDon = T => {
  const { $, $$, esc, nf, when, dur, may, opt, api, toast, dialog, confirmBox, badge, act, st, S, go, DON } = T;
  const ACCEPT = "image/*,.pdf,.doc,.docx,.xlsx,.txt,.csv", MAX_MB = 20, SIDE_PX = 2600, KIND = { png: "Ảnh", jpg: "Ảnh", webp: "Ảnh", bmp: "Ảnh", pdf: "PDF", docx: "Word", doc: "Word", xlsx: "Excel", txt: "Chữ" };
  const base = () => DON.SIDES[T.side()].api;
  let tab = "zalo", mode = "new", local = [], seq = 0, sending = Promise.resolve(), text = ""; const given = {};
  const size = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`), isPic = f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|bmp|heic|heif)$/i.test(f.name);

  // ---------- Gửi tệp ----------
  /** Ảnh điện thoại chụp thường quá lớn và nằm ngang theo cảm biến. Thu nhỏ và xoay đúng chiều trước khi gửi: gửi nhanh hơn, đọc đúng hơn. Không làm được thì gửi nguyên tệp. */
  async function fit(file) {
    if (!isPic(file) || !window.createImageBitmap || (file.type === "image/png" && file.size < 1.5e6)) return file;
    try {
      const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, SIDE_PX / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close(); const out = await new Promise(r => { c.toBlob(r, "image/jpeg", 0.92); }); return out && out.size ? out : file;
    } catch { return file; }
  }
  /** Gửi lần lượt từng tệp. together: các tệp là các trang của một thông báo. meta: nguồn, người đăng, cán bộ chọn lúc nạp. onRow(dòng) được gọi mỗi khi một tệp đổi trạng thái. */
  function send(files, { together = false, meta = {}, onRow = () => {} } = {}) {
    const at = base(), rows = [...files].slice(0, 20).map(f => ({ key: `l${++seq}`, side: T.side(), name: f.name || "Ảnh vừa dán", state: "wait", file: f })); if (files.length > 20) toast("Mỗi lần gửi tối đa 20 tệp. Các tệp sau hãy gửi tiếp.");
    together = together && rows.length > 1; local = [...rows, ...local]; rows.forEach(r => onRow(r));
    const run = async () => {
      for (const r of rows) {
        r.state = "sending"; onRow(r);
        try { const f = await fit(r.file); if (f.size > MAX_MB * 1e6) throw new Error(`Tệp lớn hơn ${MAX_MB} MB.`); const x = await api("POST", `${at}/files?${new URLSearchParams({ name: r.name, ...(together ? { hold: 1 } : {}), ...meta })}`, f, { raw: true }); Object.assign(r, { state: "sent", id: x.file.id, again: x.again }); }
        catch (err) { Object.assign(r, { state: "failed", error: err.message }); }
        r.file = null; onRow(r);
      }
      const held = together ? rows.filter(r => r.state === "sent" && !r.again).map(r => r.id) : []; if (held.length) await api("POST", `${at}/files/read`, { ids: held }).catch(e => toast(e.message)); return rows;
    };
    return (sending = sending.then(run, run));
  }
  const busy = () => local.some(r => ["wait", "sending"].includes(r.state));
  /** Ảnh hiện ngay trong trang; tệp khác tải về máy để mở bằng Word, Excel. */
  async function saveFile(at, id, name) { const b = await api("GET", `${at}/files/${id}/content`, null, { blob: true }), a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  const see = (id, kind, name) => T.TEP.open(base(), { id, kind, name });
  T.saveFile = saveFile;

  const found = list => list.flatMap(f => f.items), fresh = list => found(list).filter(i => i.result === "pending").length;
  function fileRow(f) {
    const n = fresh([f]), dup = f.items.length - n, wait = ["waiting", "reading"].includes(f.status);
    const pill = wait ? st("running", f.status === "reading" ? "Đang đọc" : "Chờ đọc") : f.status === "done" ? st("done", n ? `Ra ${n} đơn mới` : "Đơn đã có từ trước") : f.status === "none" ? st("closed", "Không có đơn") : st("error", "Chưa đọc được");
    return `<div class="nd"><div class="nd-h"><span class="ndk k-${esc(f.kind)}" aria-hidden="true">${esc(KIND[f.kind] || "Tệp")}</span><div class="nd-n"><strong>${esc(f.name)}</strong><div class="muted">${pill} ${f.source === "zalo" ? `Nhóm ${esc(f.group_name)}${f.sender_name ? `, ${esc(f.sender_name)} gửi` : ""} ${when(f.posted_at)}` : `${esc(f.created_by)} nạp ${when(f.created_at)}`} • ${size(f.size)}${n && dup ? ` • ${dup} đơn đã có từ trước` : ""}</div>${f.note ? `<p class="muted">${esc(f.note)}</p>` : ""}</div>
      <div class="row">${f.on_disk ? `<button class="btn btn-outline btn-sm" data-act="see" data-id="${f.id}" data-k="${esc(f.kind)}" data-n="${esc(f.name)}">Xem tệp</button>` : ""}${f.on_disk && f.source === "upload" && ["none", "error"].includes(f.status) && may("orders.create") ? `<button class="btn btn-outline btn-sm" data-act="reread" data-id="${f.id}">Đọc lại</button>` : ""}${!wait && may("orders.archive") ? `<button class="btn btn-outline btn-sm" data-act="drop" data-id="${f.id}" data-n="${esc(f.name)}">Xóa tệp</button>` : ""}</div></div>${DON.rows(f.items.map(i => i.order), { mixed: true })}</div>`;
  }
  const localRow = r => `<div class="nd"><div class="nd-h"><span class="ndk" aria-hidden="true">Tệp</span><div class="nd-n"><strong>${esc(r.name)}</strong><div class="muted">${r.state === "failed" ? st("error", "Chưa nhận") : st("running", r.state === "wait" ? "Chờ gửi" : "Đang gửi")}</div>${r.error ? `<p class="err" style="margin:4px 0 0;">${esc(r.error)}</p>` : ""}</div>${r.state === "failed" ? `<button class="btn btn-outline btn-sm" data-act="hide" data-k="${r.key}">Bỏ qua</button>` : ""}</div></div>`;

  // ---------- Trang ----------
  const TABS = () => [...(may("scan.view") ? [["zalo", "Nhóm Zalo"]] : []), ["tep", "Ảnh, tệp"], ["dan", "Dán tin"]];
  async function page(m, arg, ok) {
    if (arg && arg.tab) tab = arg.tab; if (arg && arg.mode) mode = arg.mode; if (arg && arg.text) text = arg.text; if (!TABS().some(x => x[0] === tab)) tab = "tep"; const c = DON.SIDES[T.side()], add = may("orders.create");
    m.innerHTML = `<div class="head"><h1>Lấy đơn</h1>${add ? '<button class="btn btn-outline" data-act="hand">Nhập tay</button>' : ""}</div>
      <div class="big-tabs" role="tablist">${TABS().map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-act="tab" data-t="${k}">${l}</button>`).join("")}</div><div id="nd"></div>
      <section class="panel hidden" id="trung" aria-live="polite"></section>
      <section class="panel" id="moi" aria-live="polite"><p class="muted" style="margin:0;">Đang tải đơn chờ duyệt...</p></section>`;
    // Đơn vừa lấy về nằm ngay dưới, để lấy xong là kiểm tra và đăng luôn mà không phải sang trang khác.
    let wait = { orders: [], ids: [], total: 0 }, pane = {}; const known = new Map();
    const twins = T.SO.box($("#trung"), ok, () => Promise.all([list(), pane.refresh && pane.refresh()])), pend = () => Promise.all([list(), twins.load()]);
    const list = async () => {
      const r = await api("GET", `${c.api}/orders?status=pending&size=8`).catch(() => null); if (!r || !ok()) return; wait = r; badge(c.page, r.counts.pending); r.orders.forEach(o => known.set(o.id, o));
      $("#moi").innerHTML = `<div class="head"><h2>Đơn chờ duyệt${r.total ? ` (${nf(r.total)})` : ""}</h2>${r.total ? `<div class="row"><button class="btn btn-outline btn-sm" data-act="all">Xem tất cả</button><button class="btn btn-brand btn-sm" data-act="queue">Duyệt lần lượt</button></div>` : ""}</div>${DON.rows(r.orders) || '<p class="muted" style="margin:0;">Không còn đơn nào chờ duyệt. Lấy đơn mới ở khung trên.</p>'}`;
    };
    const refresh = async () => { await Promise.all([pend(), pane.refresh && pane.refresh()]); };
    const acts = { ...DON.rowActs(() => ({ orders: [...known.values()], ids: wait.ids, queue: true }), refresh), tab: d => go(c.intake, { tab: d.t }), hand: () => DON.create({}, { done: refresh }), all: () => go(c.page, { ...DON.NO_FILTER, status: "pending" }), queue: () => DON.open(wait.ids[0], { ids: wait.ids, queue: true, done: refresh }), ...twins.acts };
    act(m, acts); pane = { zalo: zaloTab, tep: fileTab, dan: pasteTab }[tab]($("#nd"), m, { ok, add, c, known, pend, refresh, acts });
    await Promise.all([pend(), pane.ready]);
  }

  // ---------- Nguồn, người đăng, người phụ trách cho cả lượt nạp ----------
  const chosen = () => (given[T.side()] ||= { source_name: "", source_officer: "", officer_id: T.mine() || "" });
  function giveBox() {
    const v = chosen(), h = T.meta()[DON.SIDES[T.side()].hints] || { names: [], officers: [] }, list = (id, a) => `<datalist id="${id}">${[...new Set(a)].map(x => `<option value="${esc(x)}"></option>`).join("")}</datalist>`, wide = matchMedia("(min-width: 861px)").matches;
    return `<details class="gan" ${wide || v.source_name || v.source_officer ? "open" : ""}><summary>Ghi sẵn cho các đơn nạp lần này</summary><div class="form"><div class="f"><label for="g-n">Nguồn đơn</label><input class="input" id="g-n" data-g="source_name" value="${esc(v.source_name)}" placeholder="Nhóm Zalo, công ty, đối tác..." list="gl-n" autocomplete="off">${list("gl-n", h.names)}</div><div class="f"><label for="g-o">Người đăng tin</label><input class="input" id="g-o" data-g="source_officer" value="${esc(v.source_officer)}" placeholder="Tên người gửi đơn" list="gl-o" autocomplete="off">${list("gl-o", h.officers)}</div><div class="f"><label for="g-c">Cán bộ phụ trách</label><select class="select" id="g-c" data-g="officer_id">${opt("", "Không giao ai, khách gọi hotline", v.officer_id)}${T.officers().map(u => opt(u.id, u.name, v.officer_id)).join("")}</select></div></div></details>`;
  }
  const keepGiven = el => el.addEventListener("input", e => { const k = e.target.dataset.g; if (k) chosen()[k] = e.target.value.trim(); });
  const NO_ADD = '<div class="warn"><span>Tài khoản của anh/chị chỉ xem được, không nạp được đơn.</span></div>';

  // ---------- Ảnh, tệp ----------
  function fileTab(el, m, X) {
    const { ok, add, c } = X, touch = !matchMedia("(hover: hover)").matches; let pg = 1, last = "", t = null, data = { files: [], total: 0, size: 10, waiting: 0 }, pending = null; const later = ms => { clearTimeout(t); if (ok()) t = setTimeout(load, ms); };
    el.innerHTML = `${add ? `<div class="panel"><div class="tha" id="tha"><strong>${touch ? "Chọn ảnh, PDF, Word, Excel có đơn hàng" : "Kéo thả ảnh, PDF, Word, Excel vào đây"}</strong><label class="btn btn-brand big" for="tep">Chọn ảnh hoặc tệp</label><input type="file" id="tep" class="an" multiple accept="${ACCEPT}"><p class="muted">Web đọc chữ trong tệp rồi tách từng đơn, để ở Chờ duyệt cho anh/chị kiểm tra. Tối đa ${MAX_MB} MB một tệp.${touch ? "" : " Chép ảnh rồi bấm Ctrl+V cũng được."}</p></div>
        <label class="check"><input type="checkbox" id="gop"> <span>Các ảnh chọn cùng lúc là nhiều trang của <strong>một</strong> thông báo</span></label>${giveBox()}</div>` : NO_ADD}<div class="panel hidden" id="dsb"><h2>Tệp đã nạp</h2><div id="ds" aria-live="polite"></div></div>`; keepGiven(el);
    const mine = () => local.filter(x => x.side === c.side), draw = r => {
      const have = new Set(r.files.map(f => f.id)); local = local.filter(x => x.state !== "sent" || (pg === 1 && !have.has(x.id) && Date.now() - (x.at ||= Date.now()) < 15e3)); found(r.files).forEach(i => X.known.set(i.order.id, i.order));
      const html = `${mine().filter(x => x.state !== "sent").map(localRow).join("")}${r.files.map(fileRow).join("")}`, nav = r.total > r.size ? `<div class="row" style="justify-content:center;margin-top:12px;"><button class="btn btn-outline" data-act="pg" data-d="-1" ${pg <= 1 ? "disabled" : ""}>Trang trước</button><span>Trang ${pg}/${Math.ceil(r.total / r.size)}</span><button class="btn btn-outline" data-act="pg" data-d="1" ${pg * r.size >= r.total ? "disabled" : ""}>Trang sau</button></div>` : "";
      if (html + nav !== last) { last = html + nav; $("#ds").innerHTML = last; $("#dsb").classList.toggle("hidden", !last); }
    };
    async function load() {
      if (!ok()) return; const r = await api("GET", `${c.api}/files?size=10&page=${pg}`).catch(e => { toast(e.message); return null; }); if (!ok()) return;
      if (r) { data = r; draw(r); if (pending !== null && pending !== r.pending) X.pend(); pending = r.pending; } if (busy() || !r || data.waiting) later(busy() ? 1200 : 1800);
    }
    const push = files => { if (!files.length) return; pg = 1; const e = $("#gop"); send(files, { together: e.checked, meta: { ...chosen() }, onRow: () => { if (ok()) draw(data); } }).then(() => { if (!ok()) return; e.checked = false; load(); }); later(700); $("#dsb").scrollIntoView({ block: "nearest", behavior: "smooth" }); };
    if (add) {
      const zone = $("#tha"), pick = $("#tep"), on = v => zone.classList.toggle("on", v); pick.onchange = () => { push([...pick.files]); pick.value = ""; };
      // Thả lệch ra ngoài ô thì vẫn nhận, để trình duyệt không mở tệp đè lên trang.
      const drag = e => { if (![...(e.dataTransfer?.types || [])].includes("Files")) return; e.preventDefault(); on(e.type === "dragover"); if (e.type === "drop") push([...e.dataTransfer.files]); }, paste = e => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !$("#dlg").open && !DON.busy()) { e.preventDefault(); push(f); } };
      for (const [k, fn] of [["dragover", drag], ["dragleave", drag], ["drop", drag], ["paste", paste]]) { const h = e => { if (!ok() || !zone.isConnected) return document.removeEventListener(k, h); fn(e); }; document.addEventListener(k, h); }
    }
    Object.assign(X.acts, { see: d => see(d.id, d.k, d.n), pg: d => { pg += Number(d.d); return load(); }, hide: d => { local = local.filter(x => x.key !== d.k); draw(data); }, reread: async d => { await api("POST", `${c.api}/files/read`, { ids: [Number(d.id)] }); await load(); },
      drop: d => confirmBox(`Xóa tệp ${d.n}?`, "Chỉ xóa tệp gốc. Đơn đã tạo từ tệp vẫn giữ nguyên.", "Xóa tệp", async () => { await api("DELETE", `${c.api}/files/${d.id}`); toast("Đã xóa tệp."); load(); }) });
    return { refresh: load, ready: load() };
  }

  // ---------- Dán tin ----------
  function pasteTab(el, m, X) {
    const { add, c } = X, clip = !!(navigator.clipboard && navigator.clipboard.readText); if (!add) { el.innerHTML = NO_ADD; return {}; }
    el.innerHTML = `<div class="panel">${clip ? '<button class="btn btn-zalo big" data-act="clip">Dán tin vừa sao chép từ Zalo</button>' : ""}<div class="f" style="margin:12px 0;"><label for="dan">Tin tuyển dụng</label><textarea class="textarea" id="dan" rows="8" maxlength="100000" placeholder="Trong Zalo: nhấn giữ tin, chọn Sao chép, rồi dán vào đây. Một lần dán nhiều đơn cũng được."></textarea></div>${giveBox()}<div class="row" style="margin-top:14px;"><button class="btn btn-brand big" data-act="read">Đọc tin</button></div><div id="kq" role="status"></div></div>`; keepGiven(el);
    const ta = $("#dan"); ta.value = text; ta.oninput = () => { text = ta.value; };
    Object.assign(X.acts, {
      clip: async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (!t) return toast("Chưa có tin nào được sao chép."); ta.value = text = ta.value.trim() ? `${ta.value.trim()}\n\n${t}` : t; } catch { toast("Máy chưa cho đọc. Nhấn giữ vào ô bên dưới rồi chọn Dán."); ta.focus(); } },
      read: async () => {
        if (!ta.value.trim()) { ta.focus(); throw new Error("Chưa có tin nào trong ô."); } const r = await api("POST", `${c.api}/intake/paste`, { text: ta.value, ...chosen() }), n = r.items.filter(i => i.result === "pending"), old = r.items.length - n.length; ta.value = text = ""; r.items.forEach(i => i.order && X.known.set(i.order.id, i.order)); await X.pend();
        $("#kq").innerHTML = `<div class="warn okbox" style="margin-top:14px;"><strong>${n.length ? `Đã tạo ${n.length} đơn chờ duyệt${old ? `, ${old} đơn đã có từ trước` : ""}.` : "Đơn này đã có trên web nên không tạo thêm."}</strong></div>${r.note ? `<p class="muted">${esc(r.note)}</p>` : ""}${old || !n.length ? DON.rows(r.items.filter(i => i.result !== "pending" && i.order).map(i => i.order), { mixed: true }) : ""}`;
        if (n.length === 1) await DON.open(n[0].order_id, { done: X.refresh });
      }
    });
    return {};
  }

  // ---------- Nhóm Zalo ----------
  const COLS = [["found", "Quét được", ""], ["published", "Đã đăng", "published"], ["duplicate", "Trùng", "duplicate"], ["pending", "Chờ duyệt", "pending"], ["expired", "Hết hạn", "expired"], ["error", "Lỗi", "error"]];
  function scanTable(v) {
    const num = (n, g, r) => (n ? `<button class="link" data-act="items" data-scan="${v.id}" data-group="${esc(g)}" data-result="${r}">${nf(n)}</button>` : "0");
    const line = (g, id) => `<td class="n" data-l="Tin đã đọc">${nf(g.messages)}</td>${COLS.map(([k, l, r]) => `<td class="n" data-l="${l}">${num(g[k], id, r)}</td>`).join("")}`;
    return `<div class="tablewrap"><table class="t stack"><thead><tr><th>Nhóm</th><th class="n">Tin đã đọc</th>${COLS.map(c => `<th class="n">${c[1]}</th>`).join("")}<th>Trạng thái</th></tr></thead><tbody>${v.groups.map(g => `<tr><td class="name"><strong>${esc(g.name)}</strong>${g.note ? `<div class="muted">${esc(g.note)}</div>` : ""}${g.images ? `<div class="muted">${g.images} ảnh không có chữ. Lưu ảnh về rồi nạp ở mục Ảnh, tệp</div>` : ""}</td>${line(g, g.group_id)}<td data-l="Trạng thái">${st(g.status)}</td></tr>`).join("")}<tr class="sum"><td class="name">TỔNG ${v.groups.length} nhóm</td>${line(v.total, "")}<td></td></tr></tbody></table></div>`;
  }
  const RES = { published: "Đã đăng", duplicate: "Trùng, không đăng", pending: "Chờ duyệt", expired: "Hết hạn, không đăng", error: "Lỗi" };
  async function showItems({ scan, group, result }, p = 1) {
    const r = await api("GET", `/admin/scans/${scan}/items?group=${encodeURIComponent(group)}&result=${result}&page=${p}`), more = r.total > r.page * r.size;
    const d = dialog({ title: `${result ? RES[result] : "Tất cả đơn quét được"} (${nf(r.total)})`, body: r.items.map(i => `<div class="qi"><div class="row">${st(i.result, RES[i.result])}<span class="muted">${esc(i.group_name)} • ${esc(i.sender_name)} • ${when(i.msg_ts)}</span></div><strong>${esc(i.title)}</strong>${i.reason ? `<div class="muted">${esc(i.reason)}</div>` : ""}<div class="row">${i.order_id ? `<button type="button" class="btn btn-outline btn-sm" data-open="${i.order_id}">Mở đơn ${esc(i.order_code)}</button>` : ""}${i.duplicate_of ? `<button type="button" class="btn btn-outline btn-sm" data-so="i${i.id}">So với đơn ${esc(i.dup_code)}</button><button type="button" class="btn btn-outline btn-sm" data-open="${i.duplicate_of}">Mở đơn ${esc(i.dup_code)}</button>` : ""}</div><details><summary class="muted">Tin gốc</summary><pre class="raw">${esc(i.excerpt)}</pre></details></div>`).join("") || "Không có đơn nào.",
      foot: more || p > 1 ? `${p > 1 ? '<button type="button" class="btn btn-outline" data-pg="-1">Trang trước</button>' : ""}${more ? '<button type="button" class="btn btn-outline" data-pg="1">Trang sau</button>' : ""}` : "" });
    $("form", d).onclick = e => { const o = e.target.closest("[data-open]"), g = e.target.closest("[data-pg]"), c = e.target.closest("[data-so]"); if (c) T.SO.open(c.dataset.so, () => T.go(T.page())).catch(err => toast(err.message)); if (o) { d.close(); DON.open(o.dataset.open).catch(err => toast(err.message)); } if (g) showItems({ scan, group, result }, p + Number(g.dataset.pg)); };
  }
  const WHAT = { pending: ["pending", "Đơn mới"], duplicate: ["closed", "Đã có"], none: ["closed", "Không có đơn"], error: ["error", "Lỗi"] }, KW = { text: "Tin chữ", image: "Ảnh", file: "Tệp" }, EU_COLS = [["messages", "Tin"], ["files", "Ảnh, tệp"], ["orders", "Đơn mới"], ["duplicate", "Đã có"], ["error", "Lỗi"]];
  /** Hai bên quét bằng hai bộ máy khác nhau (bên Châu Âu đọc cả ảnh, tệp trong nhóm). Chỗ khác nhau gom hết vào đây. */
  const SCAN = {
    dai_loan: {
      windows: () => Object.entries(T.meta().windows), running: async () => (await api("GET", "/admin/scans/current")).scan, list: async () => (await api("GET", "/admin/scans?size=10")).scans, view: id => api("GET", `/admin/scans/${id}`), table: scanTable, about: "Đọc tin chữ trong các nhóm đang dùng.",
      line: t => `${nf(t.found)} đơn: ${nf(t.pending)} chờ duyệt, ${nf(t.published)} tự đăng, ${nf(t.duplicate)} đã có${t.expired ? `, ${nf(t.expired)} hết hạn` : ""}${t.error ? `, ${nf(t.error)} lỗi` : ""}`,
      live: v => { const p = v.progress; return { title: `Đang quét nhóm ${p.group_index}/${p.group_total}: ${p.group_name}`, percent: p.percent, stopping: p.cancelling, text: `${p.percent}% • đã chạy ${dur(p.elapsed_ms)}${p.eta_ms === null ? "" : ` • còn khoảng ${dur(p.eta_ms)}`} • ${p.phase === "fetch" ? `đang tải tin từ Zalo (${nf(p.fetched)} tin)` : `đang đọc tin ${nf(p.processed)}/${nf(p.to_process)}`}` }; }
    },
    chau_au: {
      windows: () => [["new", "Từ lần quét trước"], ["24h", "24 giờ qua"], ["7d", "7 ngày qua"], ["30d", "30 ngày qua"]], view: id => api("GET", `/admin/eu/scans/${id}`), list: async () => (await api("GET", "/admin/eu/scans")).scans, about: "Đọc tin chữ, ảnh, PDF, Word, Excel trong nhóm. Ảnh hộ chiếu, căn cước và ảnh không có đơn thì web xóa ngay.",
      running: async () => { const r = await api("GET", "/admin/eu/scans"); if (!r.live) return null; const v = await api("GET", `/admin/eu/scans/${r.live}`); return v.status === "running" ? v : null; },
      line: t => `${nf(t.messages)} tin, trong đó ${nf(t.files)} ảnh và tệp: ${nf(t.orders)} đơn chờ duyệt, ${nf(t.duplicate)} đã có${t.error ? `, ${nf(t.error)} lỗi` : ""}`,
      table: v => `<div class="tablewrap"><table class="t stack"><thead><tr><th>Nhóm</th>${EU_COLS.map(x => `<th class="n">${x[1]}</th>`).join("")}</tr></thead><tbody>${v.groups.map(g => `<tr><td class="name"><strong>${esc(g.name)}</strong>${g.note ? `<div class="muted">${esc(g.note)}</div>` : ""}</td>${EU_COLS.map(([k, l]) => `<td class="n" data-l="${l}">${nf(g[k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${(v.items || []).map(i => `<div class="qi"><div class="row">${st(...WHAT[i.result])}${i.order_id ? `<button class="link" data-act="open" data-id="${i.order_id}">${esc(i.code)} – ${esc(i.title)}</button>` : `<strong>${esc(i.title || KW[i.kind])}</strong>`}</div><div class="muted">${esc(KW[i.kind])} • ${esc(i.group)}${i.sender ? ` • ${esc(i.sender)}` : ""} • ${when(i.at)}${i.reason ? `<br>${esc(i.reason)}` : ""}</div></div>`).join("")}`,
      live: v => { const p = v.progress; return { title: `${p && p.phase === "fetch" ? "Đang lấy tin" : "Đang đọc"}: ${p ? p.group : ""}`, percent: p ? p.percent : 100, text: `${p && p.phase === "read" ? `Đã đọc ${nf(p.done)}/${nf(p.todo)} tin. ` : ""}Mỗi ảnh mất vài giây tới vài chục giây. Đóng trang này web vẫn đọc tiếp.` }; }
    }
  };

  const STEPS = who => [`Mở sẵn Zalo ${who} trên điện thoại, để màn hình sáng.`, "Chọn số ngày rồi bấm <strong>Gọi Zalo đồng bộ tin cũ</strong> ở dưới.", "Trong Zalo hiện hộp <strong>Đồng bộ tin nhắn</strong>, bấm <strong>Đồng bộ ngay</strong>.", "Web nhận tin, chờ tới khi báo đã lấy xong.", "Web tự quét đơn trong nhóm. Muốn quét lại thì chọn <strong>Tin web đã nhận</strong>, bấm <strong>Quét đơn</strong>."];
  const AT = { calling: 0, silent: 0, sleeping: 0, relink: 1, confirm: 2, receiving: 3 };
  function zaloTab(el, m, X) {
    const { ok, c } = X, Q = SCAN[c.side], can = may("scan.run"), old = may("groups.manage"), touch = matchMedia("(max-width: 860px)").matches; let timer = null, watching = null, phoneT = null, shown = "", ran = false, active = [], linked = false, shared = false, who = "", zp = null; const later = ms => { clearTimeout(timer); if (ok()) timer = setTimeout(poll, ms); };
    el.innerHTML = `<div class="panel zl" id="zl"><p class="muted" style="margin:0;">Đang xem Zalo...</p></div><div id="live"></div><div id="startbox"></div><details class="panel" id="lsu"><summary>Lịch sử quét</summary><div id="hist"></div></details>`;
    const box = () => {
      const days = [1, 2, 3, 7, 14];
      $("#startbox").innerHTML = !active.length ? `<div class="panel"><h2>Chưa có nhóm nào</h2><p class="muted">Chọn nhóm Zalo có đơn hàng để web đọc.</p>${old ? '<button class="btn btn-brand" data-act="groups">Thêm nhóm Zalo</button>' : "<p>Nhờ quản lý thêm nhóm ở mục Nguồn đơn.</p>"}</div>`
        : `<div class="panel">${old ? `<div class="hai" role="radiogroup" aria-label="Lấy tin nào">${[["new", "Tin web đã nhận", "Đăng từ lúc nối Zalo. Quét được ngay"], ["old", "Tin những ngày trước", "Phải đồng bộ từ điện thoại trước"]].map(([k, l, s]) => `<label><input type="radio" name="mode" value="${k}" ${mode === k ? "checked" : ""}><span><strong>${l}</strong><small>${s}</small></span></label>`).join("")}</div>` : ""}
          <div data-m="new" ${mode === "new" || !old ? "" : "hidden"}><details class="nhom" id="gl"><summary>Đọc <strong id="gn">tất cả ${active.length} nhóm đang dùng</strong></summary><label class="check"><input type="checkbox" id="all" checked> <strong>Tất cả nhóm</strong></label>${active.map(x => `<label class="check"><input type="checkbox" class="g" value="${esc(x.id)}" checked> <span>${esc(x.name)} <span class="muted">${x.last_scan_at ? `quét ${when(x.last_scan_at)}` : "chưa quét lần nào"}</span></span></label>`).join("")}${old ? '<button class="link" data-act="groups">Thêm, bớt nhóm</button>' : ""}</details>
            <div class="pdays rong" role="radiogroup" aria-label="Khoảng thời gian">${Q.windows().map(([k, l]) => `<label><input type="radio" name="win" value="${esc(k)}" ${k === "new" ? "checked" : ""}><span>${esc(l)}</span></label>`).join("")}</div>
            ${can ? `<button class="btn btn-brand big" data-act="start" ${linked ? "" : "disabled"}>Quét đơn</button>` : ""}<p class="muted" id="est">${linked ? Q.about : "Nối Zalo ở khung trên trước đã."}</p></div>
          ${old ? `<div data-m="old" id="phone" ${mode === "old" ? "" : "hidden"}><p class="muted">Zalo chỉ đưa tin cũ khi anh/chị đồng ý trên điện thoại đang đăng nhập ${who || "Zalo đã nối"}. Làm lần lượt:</p>
            <ol class="buoc" id="buoc">${STEPS(who).map(x => `<li>${x}</li>`).join("")}</ol><div class="pdays" role="radiogroup" aria-label="Lấy tin của mấy ngày">${days.map(d => `<label><input type="radio" name="pd" value="${d}" ${d === 3 ? "checked" : ""}><span>${d} ngày</span></label>`).join("")}</div><button class="btn btn-brand big" data-act="phone" ${linked ? "" : "disabled"}>Gọi Zalo đồng bộ tin cũ</button><div id="pst" role="status" aria-live="polite"></div>
            <p class="muted">Chỉ lấy tin của ${active.length} nhóm đang dùng, không lấy chat riêng.</p></div>` : ""}</div>`;
    };
    const picked = () => $$(".g", el).filter(x => x.checked).map(x => x.value);
    const est = async () => { const e = $("#est"), b = $('[data-act="start"]', el), ids = picked(); if (!e || !b || !linked) return; b.disabled = !ids.length; $("#gn").textContent = ids.length === active.length ? `tất cả ${active.length} nhóm đang dùng` : `${ids.length}/${active.length} nhóm`; if (!ids.length) { e.textContent = "Hãy chọn ít nhất một nhóm."; return; } if (c.side !== "dai_loan" || !can) return; const r = await api("POST", "/admin/scans/estimate", { group_ids: ids }).catch(() => null); if (r && r.estimated_ms && e.isConnected) e.innerHTML = `Dự kiến xong trong khoảng <strong>${dur(r.estimated_ms)}</strong>.`; };
    const hist = list => { const past = list.filter(v => v.status !== "running"); $("#hist").innerHTML = `${c.side === "dai_loan" && past.length ? '<div class="row"><button class="btn btn-outline btn-sm" data-act="xlsx">Tải Excel</button></div>' : ""}${past.map(v => `<details class="ndh" data-scan="${v.id}"><summary>${st(v.status)} <strong>${when(v.started_at)}</strong> • ${esc(v.user_name)} • ${Q.line(v.total)}</summary><div class="its"></div></details>`).join("") || '<p class="muted" style="margin:0;">Chưa có lần quét nào.</p>'}`; $$("[data-scan]", el).forEach(d => { d.ontoggle = async () => { if (!d.open || d.dataset.on) return; d.dataset.on = 1; const v = await Q.view(d.dataset.scan).catch(() => null); if (v && d.isConnected) $(".its", d).innerHTML = `${v.message ? `<p class="muted">${esc(v.message)}</p>` : ""}${Q.table(v)}`; }; }); };
    const live = v => { const p = Q.live(v); $("#live").innerHTML = `<div class="panel live" aria-live="polite"><div class="head" style="margin-bottom:0;"><h2 style="margin:0;">${esc(p.title)}</h2>${can ? `<button class="btn btn-danger btn-sm" data-act="cancel" data-id="${v.id}" ${p.stopping ? "disabled" : ""}>${p.stopping ? "Đang dừng..." : "Dừng"}</button>` : ""}</div><div class="bar" role="progressbar" aria-valuenow="${p.percent}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p.percent}%"></i></div><p style="margin:0;"><strong>${Q.line(v.total)}</strong><br><span class="muted">${esc(p.text)}</span></p></div>`; $("#startbox").classList.add("hidden"); };
    async function poll() {
      if (!ok()) return; const v = await Q.running().catch(() => undefined); if (!ok()) return; if (v === undefined) return later(4000); if (v) { watching = v.id; live(v); return later(1500); }
      if (watching) {
        const d = await Q.view(watching).catch(() => null); watching = null; if (!ok()) return; $("#startbox").classList.remove("hidden");
        if (d) $("#live").innerHTML = `<div class="panel"><div class="warn ${d.status === "done" ? "okbox" : "bad"}" style="margin:0;"><span><strong>${d.status === "done" ? "Quét xong." : `${S[d.status]}.`}</strong> ${Q.line(d.total)}.${d.message ? `<br>${esc(d.message)}` : ""}</span></div><details style="margin-top:10px;"><summary>Xem từng nhóm</summary>${Q.table(d)}</details></div>`;
        X.pend(); Q.list().then(l => ok() && hist(l)).catch(() => { /* lần sau tải lại */ });
      } later(8000);
    }
    // Tiến trình lấy tin cũ: hỏi máy chủ mỗi giây một lần cho đến khi điện thoại gửi xong hoặc báo lỗi.
    const drawPhone = p => {
      const e = $("#pst"), now = !p ? -1 : p.state === "running" && !p.other_side ? AT[p.step] ?? 1 : p.state === "done" ? 4 : -1; $$("#buoc li", el).forEach((x, i) => { x.className = now < 0 ? "" : i < now || (p.step === "calling" && i === 1) ? "xong" : i === now ? "dang" : ""; }); if (!e || !p || (p.state === "idle" && !p.text)) return; const run = p.state === "running", wait = run && !p.other_side && p.step !== "receiving", onPhone = T.phone(), swap = !may("zalo.connect") ? "" : shared ? `<a class="btn btn-outline btn-sm" href="${T.otherZalo()}">Đổi Zalo ở web chính</a>` : '<button class="btn btn-outline btn-sm" data-act="zqr">Nối Zalo khác</button>', sig = JSON.stringify([p.state, p.step, p.text, p.message]); $('[data-act="phone"]', el).disabled = run || !linked;
      if (sig !== shown || !e.innerHTML) {
        shown = sig; const ask = AT[p.step] === 0, help = wait ? `${ask ? `<div class="row wide">${onPhone ? T.openZalo("Mở Zalo trên máy này") : ""}<button class="btn btn-brand" data-act="again">Zalo đã mở, gọi lại ngay</button></div>` : onPhone ? T.openZalo("Mở Zalo trên máy này") : ""}<div class="wide muted">Hộp hỏi chỉ hiện trên điện thoại đang đăng nhập Zalo ${who}, kể cả khi anh/chị bấm từ máy tính. ${onPhone ? "Zalo mở ra mà là tài khoản khác hoặc đòi đăng nhập thì cầm đúng điện thoại kia, hoặc nối Zalo của máy này:" : "Không còn dùng Zalo đó thì nối Zalo khác:"} ${swap}</div>`
          : p.state === "error" && p.phone_side ? `<ol class="ins-steps wide"><li>Mở Zalo trên điện thoại, vào <strong>Cá nhân</strong> xem có đúng là ${who} không.</li><li>Đúng rồi: để Zalo mở trên màn hình, quay lại bấm nút lần nữa.</li><li>Khác tài khoản: ${swap || "nhờ Super Admin nối Zalo của máy này."}</li></ol>` : "";
        e.innerHTML = `<div class="warn${p.state === "error" ? " bad" : p.state === "done" ? " okbox" : ""}"><span>${esc(p.text || p.message)} <span class="muted" id="pwait" aria-hidden="true"></span></span>${help}</div>`;
      } const w = $("#pwait"); if (w) w.textContent = run && p.started_at ? `Đã chờ ${dur(Date.now() - Date.parse(p.started_at))}.` : "";
    };
    const pollPhone = async () => { clearTimeout(phoneT); if (!ok()) return; const p = await api("GET", `${c.api}/zalo/phone-sync`).catch(() => null); if (!ok()) return; clearTimeout(phoneT); drawPhone(p); if (!p || p.state === "running") { ran ||= !!p; phoneT = setTimeout(pollPhone, 1000); } else if (p.state === "done" && ran) { ran = false; poll(); X.pend(); } };
    const setMode = k => { mode = k; $$("[data-m]", el).forEach(x => { x.hidden = x.dataset.m !== k; }); };
    m.onchange = e => { const x = e.target; if (x.name === "mode") return setMode(x.value); if (x.id === "all") $$(".g", el).forEach(y => { y.checked = x.checked; }); else if (x.classList.contains("g")) $("#all").checked = $$(".g", el).every(y => y.checked); else return; est(); };
    const setup = async () => {
      const [g, phone, list, run] = await Promise.all([api("GET", `${c.api}/groups`), old ? api("GET", `${c.api}/zalo/phone-sync`).catch(() => null) : null, Q.list(), Q.running().catch(() => null)]); if (!ok()) return;
      active = g.groups.filter(x => x.status === "active"); linked = g.zalo.state === "connected"; shared = g.zalo.shared === "on"; who = linked && g.zalo.account ? T.zaloName(g.zalo.account) : ""; if (phone && phone.state === "running") { mode = "old"; ran = true; }
      const heard = linked && g.zalo.heard ? `<p class="muted">Từ ${when(new Date(g.zalo.heard.since).toISOString())} nghe được ${nf(g.zalo.heard.group)} tin nhóm, trong đó ${nf(g.zalo.heard.kept)} tin của nhóm đang dùng.</p>` : ""; zp = T.zaloPanel($("#zl"), ok, { note: `${heard}${T.zaloGuide()}`, changed: () => go(c.intake) }); Object.assign(acts, zp.acts); zp.tick(); box(); hist(list); est();
      if (g.zalo.phone_reader === "error" && $("#phone")) $("#phone").insertAdjacentHTML("afterbegin", '<div class="warn bad"><span>Zalo vừa đổi cách gửi tin cũ nên phần này tạm hỏng. Tin mới vẫn đọc được.</span></div>');
      if (phone) { drawPhone(phone); if (phone.state === "running") pollPhone(); } if (run) { watching = run.id; live(run); } later(run ? 1200 : 8000);
      // Vừa từ Zalo quay lại thì cập nhật ngay, không đợi nhịp hỏi máy chủ đã bị điện thoại làm chậm.
      const back = () => { if (!ok()) return document.removeEventListener("visibilitychange", back); if (!document.hidden) { if (linked && old) pollPhone(); zp.tick(); } }; document.addEventListener("visibilitychange", back);
    };
    const acts = X.acts; Object.assign(acts, {
      groups: () => go(T.sourcesPage(), { by: "group" }), items: showItems, xlsx: () => T.download("/admin/scans/export.xlsx", "lich-su-quet.xlsx"), cancel: async d => { live(await api("POST", `${c.api}/scans/${d.id}/cancel`)); toast("Đang dừng. Đơn đã tạo vẫn giữ."); },
      start: async () => { const v = await api("POST", `${c.api}/scans`, { group_ids: $("#all").checked ? [] : picked(), window: $("input[name=win]:checked", el).value }); watching = v.id; live(v); later(600); },
      again: async () => { drawPhone(await api("POST", `${c.api}/zalo/phone-sync/again`, {})); toast("Đang gọi lại. Nhìn vào Zalo trên điện thoại."); },
      phone: async () => { drawPhone(await api("POST", `${c.api}/zalo/phone-sync`, { days: Number($("input[name=pd]:checked", el).value) })); ran = true; phoneT = setTimeout(pollPhone, 300); }
    });
    // Bấm mở Zalo ngay trên máy này: báo web gọi lại sau hai giây, lúc Zalo vừa hiện lên, để hộp hỏi ra liền.
    el.addEventListener("click", e => { if (ran && e.target.closest(".btn-zalo[href]")) api("POST", `${c.api}/zalo/phone-sync/again`, { opening: true }).catch(() => { /* web vẫn tự gọi lại theo nhịp */ }); });
    return { ready: setup() };
  }

  // ---------- Đính kèm tệp trong khung chat với trợ lý ----------
  /** add(kiểu, html) thêm một dòng vào khung chat. */
  function chat(boxEl, form, add) {
    const at = base(), b = document.createElement("label"); b.className = "btn btn-outline kep"; b.htmlFor = "tep"; b.textContent = "Đính kèm"; const i = Object.assign(document.createElement("input"), { type: "file", id: "tep", multiple: true, accept: ACCEPT, className: "an" }); form.prepend(b, i);
    const push = async files => {
      if (!files.length) return; add("me", esc(files.map(f => f.name || "Ảnh vừa dán").join(", "))); const w = add("ai", "Đang nhận tệp..."), log = w.parentElement, down = () => { log.scrollTop = log.scrollHeight; }, rows = await send(files), ids = rows.filter(r => r.id).map(r => r.id), bad = rows.filter(r => r.state === "failed").map(r => `<p class="err">${esc(r.name)}: ${esc(r.error)}</p>`).join("");
      for (let fail = 0; w.isConnected;) {
        const r = ids.length ? await api("GET", `${at}/files?ids=${ids.join(",")}`).catch(() => null) : { files: [] }; if (!r && ++fail < 5) { await new Promise(x => setTimeout(x, 3000)); continue; } const list = r ? r.files : [], left = list.filter(f => ["waiting", "reading"].includes(f.status)).length, n = new Set(found(list).filter(x => x.result === "pending").map(x => x.order_id)).size;
        if (r && r.pending !== undefined) badge(DON.SIDES[T.side()].page, r.pending); w.innerHTML = `${left ? `Đang đọc, còn ${left} tệp...` : n ? `Đã đọc xong. Tôi tạo ${n} đơn ở mục Chờ duyệt, anh/chị kiểm tra lại rồi hãy đăng.` : list.length ? "Đã đọc xong, không có đơn mới." : "Chưa nhận được tệp nào."}${bad}${list.filter(f => !["waiting", "reading"].includes(f.status)).map(f => `<div class="draft"><strong>${esc(f.name)}</strong>${f.note ? `<div class="muted">${esc(f.note)}</div>` : ""}${f.items.map(x => `<div style="margin-top:6px;">${x.result === "duplicate" ? '<span class="muted">Đã có: </span>' : ""}<button class="link" data-act="open" data-id="${x.order_id}">${esc(x.order.code)} – ${esc(x.order.title)}</button>${x.order.missing.length ? `<div class="muted">Thiếu: ${esc(x.order.missing.join(", ").toLowerCase())}</div>` : ""}</div>`).join("")}</div>`).join("")}`; down();
        if (!left) break; await new Promise(x => setTimeout(x, 1500));
      }
    };
    i.onchange = () => { push([...i.files]); i.value = ""; };
    boxEl.addEventListener("dragover", e => { e.preventDefault(); boxEl.classList.add("on"); }); boxEl.addEventListener("dragleave", () => boxEl.classList.remove("on")); boxEl.addEventListener("drop", e => { e.preventDefault(); boxEl.classList.remove("on"); push([...e.dataTransfer.files]); });
    form.addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); push(f); } });
  }

  return { page, chat, busy, scanTable, showItems };
};
