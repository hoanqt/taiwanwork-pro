/**
 * Trang Lấy đơn, dùng chung cho hai bên: nhóm Zalo (nhom-zalo.js), nạp ảnh và tệp, dán tin. Nạp sau nhom-zalo.js.
 * Trình duyệt chỉ gửi tệp và hiện kết quả. Đọc chữ, tách đơn, kiểm tra quyền đều ở máy chủ (server/scanner.js, server/file-intake.js).
 */
window.TWNapDon = T => {
  const { $, $$, esc, nf, when, may, opt, api, toast, confirmBox, badge, act, st, go, DON } = T;
  const ACCEPT = "image/*,.pdf,.doc,.docx,.xlsx,.txt,.csv", MAX_MB = 20, SIDE_PX = 2600, KIND = { png: "Ảnh", jpg: "Ảnh", webp: "Ảnh", bmp: "Ảnh", pdf: "PDF", docx: "Word", doc: "Word", xlsx: "Excel", txt: "Chữ" };
  const base = () => DON.SIDES[T.side()].api;
  let tab = "zalo", local = [], seq = 0, sending = Promise.resolve(), text = ""; const given = {};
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
    if (arg && arg.tab) tab = arg.tab; if (arg && arg.text) text = arg.text; if (!TABS().some(x => x[0] === tab)) tab = "tep"; const c = DON.SIDES[T.side()], add = may("orders.create");
    m.innerHTML = `<div class="head"><h1>Lấy đơn</h1>${add ? '<button class="btn btn-outline" data-act="hand">Nhập tay</button>' : ""}</div>
      <div class="big-tabs" role="tablist">${TABS().map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-act="tab" data-t="${k}">${l}</button>`).join("")}</div><div id="nd"></div>
      <section class="panel hidden" id="trung" aria-live="polite"></section>
      <section class="panel" id="moi" aria-live="polite"><p class="muted" style="margin:0;">Đang tải đơn chờ duyệt...</p></section><div id="nd2"></div>`;
    // Đơn vừa lấy về nằm ngay dưới, để lấy xong là kiểm tra và đăng luôn mà không phải sang trang khác.
    let wait = { orders: [], ids: [], total: 0 }, pane = {}; const known = new Map();
    const twins = T.SO.box($("#trung"), ok, () => Promise.all([list(), pane.refresh && pane.refresh()])), pend = () => Promise.all([list(), twins.load()]);
    const list = async () => {
      const r = await api("GET", `${c.api}/orders?status=pending&size=8`).catch(() => null); if (!r || !ok()) return; wait = r; badge(c.page, r.counts.pending); r.orders.forEach(o => known.set(o.id, o));
      $("#moi").innerHTML = `<div class="head"><h2>Đơn chờ duyệt${r.total ? ` (${nf(r.total)})` : ""}</h2>${r.total ? `<div class="row"><button class="btn btn-outline btn-sm" data-act="all">Xem tất cả</button><button class="btn btn-brand btn-sm" data-act="queue">Duyệt lần lượt</button></div>` : ""}</div>${DON.rows(r.orders) || '<p class="muted" style="margin:0;">Không còn đơn nào chờ duyệt. Lấy đơn mới ở khung trên.</p>'}`;
    };
    const refresh = async () => { await Promise.all([pend(), pane.refresh && pane.refresh()]); };
    const acts = { ...DON.rowActs(() => ({ orders: [...known.values()], ids: wait.ids, queue: true }), refresh), tab: d => go(c.intake, { tab: d.t }), hand: () => DON.create({}, { done: refresh }), all: () => go(c.page, { ...DON.NO_FILTER, status: "pending" }), queue: () => DON.open(wait.ids[0], { ids: wait.ids, queue: true, done: refresh }), ...twins.acts };
    act(m, acts); const X = { ok, add, c, known, pend, refresh, acts }; pane = tab === "zalo" ? T.NZ.tab($("#nd"), $("#nd2"), X, arg || {}) : (tab === "tep" ? fileTab : pasteTab)($("#nd"), X);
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
  function fileTab(el, X) {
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
  function pasteTab(el, X) {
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

  return { page, chat, busy };
};
