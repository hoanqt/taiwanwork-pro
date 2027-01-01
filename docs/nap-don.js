/**
 * Trang Lấy đơn, dùng chung cho hai bên: nhóm Zalo (nhom-zalo.js), nạp ảnh và tệp, dán tin, tin và ảnh vừa được chia sẻ từ Zalo sang app. Nạp sau nhom-zalo.js.
 * Trình duyệt chỉ gửi tệp và hiện kết quả. Đọc chữ, tách đơn, kiểm tra quyền đều ở máy chủ (server/scanner.js, server/file-intake.js).
 */
window.TWNapDon = T => {
  const { $, $$, esc, nf, when, may, opt, api, toast, dialog, confirmBox, badge, act, st, go, DON } = T;
  const ACCEPT = `image/*,.pdf,.doc,.docx,.xlsx,${(window.TW_CONFIG || {}).xls ? ".xls," : ""}.txt,.csv`, MAX_MB = 20, SIDE_PX = 2600, KIND = { png: "Ảnh", jpg: "Ảnh", webp: "Ảnh", bmp: "Ảnh", pdf: "PDF", docx: "Word", doc: "Word", xlsx: "Excel", xls: "Excel", txt: "Chữ" };
  const base = () => DON.SIDES[T.side()].api;
  let tab = null, local = [], seq = 0, sending = Promise.resolve(), text = ""; const given = {};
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
  /** Gửi lần lượt từng tệp. together: các tệp là các trang của một thông báo. meta: nguồn, người đăng, cán bộ chọn lúc nạp. onRow(dòng) được gọi mỗi khi một tệp đổi trạng thái. look: ảnh đang có trên web rồi thì dừng lại báo ngay, chờ người dùng chọn (chỉ web hai tab, soi-don.js). */
  function send(files, { together = false, meta = {}, onRow = () => {}, look = false } = {}) {
    const at = base(), rows = [...files].slice(0, 20).map(f => ({ key: `l${++seq}`, side: T.side(), name: f.name || "Ảnh vừa dán", state: "wait", file: f })); if (files.length > 20) toast("Mỗi lần gửi tối đa 20 tệp. Các tệp sau hãy gửi tiếp.");
    together = together && rows.length > 1; local = [...rows, ...local]; rows.forEach(r => onRow(r));
    const run = async () => {
      for (const r of rows) {
        r.state = "sending"; onRow(r); const had = look && !together && T.SD && await T.SD.known(r.file); if (had) { Object.assign(r, { state: "known", had }); onRow(r); continue; }
        try { const f = await fit(r.file); if (f.size > MAX_MB * 1e6) throw new Error(`Tệp lớn hơn ${MAX_MB} MB.`); const x = await api("POST", `${at}/files?${new URLSearchParams({ name: r.name, ...(together ? { hold: 1 } : {}), ...meta })}`, f, { raw: true }); if (!x.file) throw new Error(x.message); Object.assign(r, { state: "sent", id: x.file.id, again: x.again }); }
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
  Object.assign(T, { saveFile, fitPic: fit, ACCEPT });

  const found = list => list.flatMap(f => f.items), fresh = list => found(list).filter(i => i.result === "pending").length;
  function fileRow(f) {
    const n = fresh([f]), dup = f.items.length - n, wait = ["waiting", "reading"].includes(f.status);
    const pill = wait ? st("running", f.status === "reading" ? "Đang đọc" : "Chờ đọc") : f.status === "done" ? st("done", n ? `Ra ${n} đơn mới` : "Đơn đã có từ trước") : f.status === "none" ? st("closed", "Không có đơn") : st("error", "Chưa đọc được");
    return `<div class="nd"><div class="nd-h"><span class="ndk k-${esc(f.kind)}" aria-hidden="true">${esc(KIND[f.kind] || "Tệp")}</span><div class="nd-n"><strong>${esc(f.name)}</strong><div class="muted">${pill} ${f.source === "zalo" ? `Nhóm ${esc(f.group_name)}${f.sender_name ? `, ${esc(f.sender_name)} gửi` : ""} ${when(f.posted_at)}` : `${esc(f.created_by)} nạp ${when(f.created_at)}`} • ${size(f.size)}${n && dup ? ` • ${dup} đơn đã có từ trước` : ""}</div>${f.note ? `<p class="muted">${esc(f.note)}</p>` : ""}</div>
      <div class="row">${f.on_disk ? `<button class="btn btn-outline btn-sm" data-act="see" data-id="${f.id}" data-k="${esc(f.kind)}" data-n="${esc(f.name)}">Xem tệp</button>` : ""}${f.on_disk && f.source === "upload" && ["none", "error"].includes(f.status) && may("orders.create") ? `<button class="btn btn-outline btn-sm" data-act="reread" data-id="${f.id}">Đọc lại</button>` : ""}${!wait && may("orders.archive") ? `<button class="btn btn-outline btn-sm" data-act="drop" data-id="${f.id}" data-n="${esc(f.name)}">Xóa tệp</button>` : ""}</div></div>${DON.rows(f.items.map(i => i.order), { mixed: true })}</div>`;
  }
  const localRow = r => r.state === "known" ? `<div class="nd"><div class="nd-h"><span class="ndk" aria-hidden="true">Ảnh</span><div class="nd-n"><strong>${esc(r.name)}</strong><div class="muted">${st("pending", "Ảnh này đã có trên web")}</div><p>${esc(r.had.code)} – ${esc(r.had.title)}<br>${esc(r.had.say)}</p></div></div><div class="row"><button class="btn btn-brand btn-sm" data-act="hadmo" data-k="${r.key}">Mở đơn đó</button><button class="btn btn-outline btn-sm" data-act="hadgui" data-k="${r.key}">Vẫn lấy đơn từ ảnh này</button><button class="btn btn-outline btn-sm" data-act="hide" data-k="${r.key}">Bỏ ảnh này</button></div></div>` : `<div class="nd"><div class="nd-h"><span class="ndk" aria-hidden="true">Tệp</span><div class="nd-n"><strong>${esc(r.name)}</strong><div class="muted">${r.state === "failed" ? st("error", "Chưa nhận") : st("running", r.state === "wait" ? "Chờ gửi" : "Đang gửi")}</div>${r.error ? `<p class="err" style="margin:4px 0 0;">${esc(r.error)}</p>` : ""}</div>${r.state === "failed" ? `<button class="btn btn-outline btn-sm" data-act="hide" data-k="${r.key}">Bỏ qua</button>` : ""}</div></div>`;

  // ---------- Trang ----------
  const TABS = got => [...(got ? [["chia", got.length ? `Vừa nhận (${got.length})` : "Vừa nhận"]] : []), ...(may("scan.view") ? [["zalo", "Nhóm Zalo"]] : []), ["tep", "Ảnh, tệp"], ["dan", "Dán tin"]];
  async function page(m, arg, ok) {
    const c = DON.SIDES[T.side()], add = may("orders.create"), have = add ? await shelf() : []; if (!ok()) return; if (arg && arg.tab) tab = arg.tab; if (arg && arg.text) text = arg.text;
    // Mục Vừa nhận chỉ có khi có gì để xem, hoặc vừa chia sẻ mà không nhận được, để nói vì sao.
    const got = have.length || (arg && arg.tab === "chia") ? have : null, tabs = TABS(got); if (!tabs.some(x => x[0] === tab)) tab = tabs[0][0];
    m.innerHTML = `<div class="head"><h1>Lấy đơn</h1>${add ? '<button class="btn btn-outline" data-act="hand">Nhập tay</button>' : ""}</div>
      <div class="big-tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-act="tab" data-t="${k}">${l}</button>`).join("")}</div><div id="nd"></div>
      <section class="panel hidden" id="trung" aria-live="polite"></section>
      <section class="panel" id="moi" aria-live="polite"><p class="muted" style="margin:0;">Đang tải đơn chờ duyệt...</p></section>${T.SD ? '<section class="panel hidden" id="trungx"></section>' : ""}<div id="nd2"></div>`;
    // Đơn vừa lấy về nằm ngay dưới, để lấy xong là kiểm tra và đăng luôn mà không phải sang trang khác.
    let wait = { orders: [], ids: [], total: 0 }, pane = {}; const known = new Map();
    const twins = T.SO.box($("#trung"), ok, () => Promise.all([list(), pane.refresh && pane.refresh()])), pend = () => Promise.all([list(), twins.load(), T.SD && !T.visiting() ? T.SD.doneBox($("#trungx"), ok) : null]);
    const list = async () => {
      const r = await api("GET", `${c.api}/orders?status=pending&size=8${DON.selfPost() ? "&officer=mine" : ""}`).catch(() => null); if (!r || !ok()) return; wait = r; badge(c.page, r.counts.pending); r.orders.forEach(o => known.set(o.id, o));
      $("#moi").innerHTML = `<div class="head"><h2>${DON.selfPost() ? "Đơn của tôi chờ đăng" : "Đơn chờ duyệt"}${r.total ? ` (${nf(r.total)})` : ""}</h2>${r.total ? `<div class="row"><button class="btn btn-outline btn-sm" data-act="all">Xem tất cả</button><button class="btn btn-brand btn-sm" data-act="queue">${DON.selfPost() ? "Xem và đăng lần lượt" : "Duyệt lần lượt"}</button></div>` : ""}</div>${DON.rows(r.orders) || `<p class="muted" style="margin:0;">${DON.selfPost() ? "Anh/chị không còn đơn nào chờ đăng." : "Không còn đơn nào chờ duyệt."} Lấy đơn mới ở khung trên.</p>`}`;
    };
    const refresh = async () => { await Promise.all([pend(), pane.refresh && pane.refresh()]); };
    const acts = { ...DON.rowActs(() => ({ orders: [...known.values()], ids: wait.ids, queue: true }), refresh), tab: d => go(c.intake, { tab: d.t }), hand: () => DON.create({}, { done: refresh }), all: () => go(c.page, { ...DON.NO_FILTER, status: "pending", ...(DON.selfPost() ? { officer: "mine" } : {}) }), queue: () => DON.open(wait.ids[0], { ids: wait.ids, queue: true, done: refresh }), ...twins.acts, ins: T.installActs.ins };
    act(m, acts); const X = { ok, add, c, known, pend, refresh, acts }; pane = tab === "zalo" ? T.NZ.tab($("#nd"), $("#nd2"), X, arg || {}) : { tep: fileTab, dan: pasteTab, chia: shareTab }[tab]($("#nd"), X, got);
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
    const push = (files, look = true) => { if (!files.length) return; pg = 1; const e = $("#gop"); send(files, { look, together: e.checked, meta: { ...chosen() }, onRow: () => { if (ok()) draw(data); } }).then(() => { if (!ok()) return; e.checked = false; load(); }); later(700); $("#dsb").scrollIntoView({ block: "nearest", behavior: "smooth" }); };
    if (add) {
      const zone = $("#tha"), pick = $("#tep"), on = v => zone.classList.toggle("on", v); pick.onchange = () => { push([...pick.files]); pick.value = ""; };
      // Thả lệch ra ngoài ô thì vẫn nhận, để trình duyệt không mở tệp đè lên trang.
      const drag = e => { if (![...(e.dataTransfer?.types || [])].includes("Files")) return; e.preventDefault(); on(e.type === "dragover"); if (e.type === "drop") push([...e.dataTransfer.files]); }, paste = e => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !$("#dlg").open && !DON.busy()) { e.preventDefault(); push(f); } };
      for (const [k, fn] of [["dragover", drag], ["dragleave", drag], ["drop", drag], ["paste", paste]]) { const h = e => { if (!ok() || !zone.isConnected) return document.removeEventListener(k, h); fn(e); }; document.addEventListener(k, h); }
    }
    Object.assign(X.acts, { see: d => see(d.id, d.k, d.n), pg: d => { pg += Number(d.d); return load(); }, hide: d => { local = local.filter(x => x.key !== d.k); draw(data); },
      hadmo: d => { const r = local.find(x => x.key === d.k); return r && T.SD.open(r.had); }, hadgui: d => { const r = local.find(x => x.key === d.k); local = local.filter(x => x !== r); if (r) push([r.file], false); }, reread: async d => { await api("POST", `${c.api}/files/read`, { ids: [Number(d.id)] }); await load(); },
      drop: d => confirmBox(`Xóa tệp ${d.n}?`, "Chỉ xóa tệp gốc. Đơn đã tạo từ tệp vẫn giữ nguyên.", "Xóa tệp", async () => { await api("DELETE", `${c.api}/files/${d.id}`); toast("Đã xóa tệp."); load(); }) });
    return { refresh: load, ready: load() };
  }

  // ---------- Dán tin ----------
  function pasteTab(el, X) {
    const { add, c } = X, clip = !!(navigator.clipboard && navigator.clipboard.readText); if (!add) { el.innerHTML = NO_ADD; return {}; }
    el.innerHTML = `<div class="panel">${clip ? '<button class="btn btn-zalo big" data-act="clip">Dán tin vừa sao chép từ Zalo</button>' : ""}<div class="f" style="margin:12px 0;"><label for="dan">Tin tuyển dụng</label><textarea class="textarea" id="dan" rows="8" maxlength="100000" placeholder="Trong Zalo: nhấn giữ tin, chọn Sao chép, rồi dán vào đây. Một lần dán nhiều đơn cũng được."></textarea></div>${giveBox()}<div class="row" style="margin-top:14px;"><button class="btn btn-brand big" data-act="read">Đọc tin</button></div><div id="kq" role="status"></div></div>`; keepGiven(el);
    const ta = $("#dan"); ta.value = text; ta.oninput = () => { text = ta.value; };
    Object.assign(X.acts, {
      veloan: () => T.setSide("dai_loan", () => "scan", { tab: "dan" }),
      clip: async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (!t) return toast("Chưa có tin nào được sao chép."); ta.value = text = ta.value.trim() ? `${ta.value.trim()}\n\n${t}` : t; } catch { toast("Máy chưa cho đọc. Nhấn giữ vào ô bên dưới rồi chọn Dán."); ta.focus(); } },
      read: async () => {
        if (!ta.value.trim()) { ta.focus(); throw new Error("Chưa có tin nào trong ô."); } let r; $("#kq").innerHTML = "";
        try { r = await api("POST", `${c.api}/intake/paste`, { text: ta.value, ...chosen() }); }
        catch (err) { if (err.code !== "HOME") throw err; $("#kq").innerHTML = `<div class="warn" style="margin-top:14px;"><span>${esc(err.message)}</span>${T.sides().some(x => x[0] === "dai_loan") ? '<button class="btn btn-brand btn-sm" data-act="veloan">Sang bên Đài Loan lấy đơn này</button>' : ""}</div>`; return; } // đơn Đài Loan dán nhầm vào bên Châu Âu: mang cả tin sang, khỏi chép lại
        const n = r.items.filter(i => i.result === "pending"), old = r.items.length - n.length; ta.value = text = ""; r.items.forEach(i => i.order && X.known.set(i.order.id, i.order)); await X.pend();
        $("#kq").innerHTML = `<div class="warn okbox" style="margin-top:14px;"><strong>${n.length ? `Đã tạo ${n.length} đơn chờ duyệt${old ? `, ${old} đơn đã có từ trước` : ""}.` : "Đơn này đã có trên web nên không tạo thêm."}</strong></div>${r.note ? `<p class="muted">${esc(r.note)}</p>` : ""}${old || !n.length ? DON.rows(r.items.filter(i => i.result !== "pending" && i.order).map(i => i.order), { mixed: true }) : ""}`;
        if (n.length === 1) await DON.open(n[0].order_id, { done: X.refresh });
      }
    });
    return {};
  }

  // ---------- Tin, ảnh vừa chia sẻ từ Zalo sang app (Android) ----------
  // sw.js giữ những gì vừa nhận ngay trên điện thoại này. Người dùng xem, bấm Lấy đơn thì mới gửi lên web; gửi xong thì xóa khỏi máy, để quá một ngày cũng xóa.
  const BOX = "tin-chia-se", HOLD = 24 * 3600e3, going = new Set(), pinnable = f => isPic(f) || /\.pdf$/i.test(f.name);
  async function shelf() {
    const home = new URL("./chia-se/", location.href).pathname, out = [];
    try {
      const box = await caches.open(BOX);
      for (const q of await box.keys()) {
        const path = new URL(q.url).pathname; if (!path.startsWith(home) || going.has(q.url)) continue; const [at, n] = path.slice(home.length).split("-").map(Number); if (!(Date.now() - at < HOLD)) { await box.delete(q); continue; }
        const r = await box.match(q), name = r.headers.get("X-Ten"); out.push(name === null ? { key: q.url, at, n, text: await r.text() } : { key: q.url, at, n, file: new File([await r.blob()], decodeURIComponent(name), { type: r.headers.get("Content-Type") || "" }) });
      }
    } catch { /* máy chặn lưu thì coi như chưa nhận gì */ }
    return out.sort((a, b) => a.at - b.at || a.n - b.n);
  }
  const drop = async list => { try { const box = await caches.open(BOX); await Promise.all(list.map(x => box.delete(x.key))); } catch { /* máy chặn lưu */ } };
  /** Ảnh nhỏ để xem lại. Trang quản trị chỉ cho hiện ảnh dạng data: nên thu nhỏ trước, không thì vài chục ảnh gốc làm máy chậm. */
  async function thumb(f) {
    if (!isPic(f)) return ""; try { const b = await createImageBitmap(f, { imageOrientation: "from-image" }), k = Math.min(1, 260 / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); b.close(); return c.toDataURL("image/jpeg", 0.8); } catch { return ""; }
  }
  /** Đính lần lượt vào một đơn. Trả về những tệp chưa đính được, để còn nguyên trong mục Vừa nhận. */
  async function pin(at, id, list, say) {
    const bad = []; for (const [i, x] of list.entries()) { say(`Đang đính ảnh ${i + 1}/${list.length}...`); try { await api("POST", `${at}/orders/${id}/files?name=${encodeURIComponent(x.file.name)}`, await fit(x.file), { raw: true }); await drop([x]); } catch (err) { bad.push(x); toast(`${x.file.name}: ${err.message}`); } } return bad;
  }
  function chooseOrder(c, done) {
    const d = dialog({ title: "Đính vào đơn nào?", body: '<input class="input" id="cd-q" type="search" placeholder="Tìm nghề, công ty, mã đơn..." aria-label="Tìm đơn"><div class="chon" id="cd-l" aria-live="polite"></div>', foot: '<button type="button" class="btn btn-outline" data-close>Thôi</button>' }), q = $("#cd-q", d), box = $("#cd-l", d); let t = null, run = 0;
    const load = async () => { const my = ++run, r = await api("GET", `${c.api}/orders?${new URLSearchParams({ q: q.value.trim(), size: 15 })}`).catch(err => { toast(err.message); return null; }); if (!r || my !== run || !box.isConnected) return; const list = r.orders.filter(o => o.status !== "archived"); box.innerHTML = list.map(o => `<button type="button" class="cd" data-id="${o.id}"><strong>${esc(o.title)}</strong><span class="muted">${esc(o.code)} • ${esc(T.S[o.status] || o.status)}${o.n_files ? ` • ${o.n_files} ảnh, tệp` : ""}</span></button>`).join("") || '<p class="muted">Không tìm thấy đơn nào.</p>'; };
    q.oninput = () => { clearTimeout(t); t = setTimeout(load, 300); }; box.onclick = e => { const b = e.target.closest("[data-id]"); if (b) { d.close(); done(Number(b.dataset.id)); } }; load();
  }
  function shareTab(el, X, got) {
    const { c, ok } = X; if (!got.length) { el.innerHTML = `<div class="panel"><h2>Chưa nhận được gì</h2><p class="muted">Quay lại Zalo và chia sẻ lại một lần nữa.</p>${T.NZ.how()}</div>`; return {}; }
    let items = got; const sides = T.sides(), files = () => items.filter(x => x.file), words = got.filter(x => x.text).map(x => x.text).join("\n\n");
    el.innerHTML = `<div class="panel"><h2>Vừa nhận từ điện thoại này</h2>${sides.length > 1 ? `<div class="f"><span class="cs-l">Đơn thuộc bên nào?</span><div class="cs-b" role="group" aria-label="Đơn thuộc bên nào">${sides.map(([s, n]) => `<button type="button" data-act="ben" data-s="${s}" aria-pressed="${s === c.side}">${esc(n)}</button>`).join("")}</div></div>` : ""}
      ${words ? '<div class="f" id="cs-t"><label for="cs-c">Tin nhắn, sửa được trước khi lấy đơn</label><textarea class="textarea" id="cs-c" rows="7" maxlength="100000"></textarea></div>' : ""}<ul class="ahs" id="cs-a"></ul><label class="check" id="cs-g"><input type="checkbox" id="cs-1"> <span></span></label>
      ${giveBox()}<div class="row cs-n"><button class="btn btn-brand big" data-act="lay">Lấy đơn</button><button class="btn btn-outline" data-act="dinh">Đính ảnh vào đơn đang có</button><button class="btn btn-outline" data-act="bo">Bỏ hết</button></div><div id="kq" role="status"></div></div>`; keepGiven(el);
    const ta = $("#cs-c"), one = $("#cs-1"), say = t => { const b = $('[data-act="lay"]', el); if (b) b.textContent = t || "Lấy đơn"; }, hasText = () => !!ta && ta.isConnected && !!ta.value.trim(), small = new Map(); if (ta) ta.value = words; one.checked = !!words;
    const next = () => (tab = may("scan.view") ? "zalo" : "tep"), leave = () => go(c.intake, { tab: next() });
    /** Lấy hết rồi: báo gọn, đơn mới hiện ngay ở khung Đơn chờ duyệt bên dưới. */
    const finish = said => { next(); $('.big-tabs [data-t="chia"]').textContent = TABS([])[0][1]; el.innerHTML = `<div class="panel"><div class="warn okbox"><strong>${said}</strong></div></div>`; };
    const draw = () => {
      const list = files(); $("#cs-a").innerHTML = list.map(x => `<li class="ah"><span class="ah-p">${small.get(x.key) ? `<img src="${small.get(x.key)}" alt="">` : `<b>${/\.(\w+)$/.exec(x.file.name)?.[1].toUpperCase().slice(0, 4) || "Tệp"}</b>`}</span><small>${esc(x.file.name)}</small><button type="button" class="link" data-act="bo1" data-k="${esc(x.key)}">Bỏ</button></li>`).join("");
      $("#cs-g").classList.toggle("hidden", !(hasText() ? list.length : list.length > 1)); $("#cs-g span").textContent = hasText() ? "Tin và các ảnh này là của cùng một đơn" : "Các ảnh này là nhiều trang của một thông báo"; $('[data-act="dinh"]', el).classList.toggle("hidden", !list.some(x => pinnable(x.file))); $('.big-tabs [data-t="chia"]').textContent = TABS(items)[0][1];
    };
    draw(); for (const x of files()) thumb(x.file).then(u => { if (u && ok()) { small.set(x.key, u); draw(); } });
    /** Gửi tệp để web đọc ra đơn, rồi sang mục Ảnh, tệp xem kết quả. Chỉ xóa khỏi máy những tệp web đã nhận. */
    const read = (list, together) => { list.forEach(x => going.add(x.key)); const back = new Map(list.map(x => [x.file, x])), sent = []; send(list.map(x => x.file), { together, meta: { ...chosen() }, onRow: r => { if (r.file) r.from = back.get(r.file); else if (r.state === "sent" && r.from) sent.push(r.from); } }).then(async () => { await drop(sent); list.forEach(x => going.delete(x.key)); }); };
    const pinTo = async id => { const list = files().filter(x => pinnable(x.file)), bad = await pin(c.api, id, list, say); say(""); items = items.filter(x => !list.includes(x) || bad.includes(x)); if (!ok()) return; if (files().length || hasText()) draw(); else finish(`Đã đính ${list.length} ảnh, tệp vào đơn.`); await X.pend(); await DON.open(id, { done: X.refresh }); };
    Object.assign(X.acts, {
      ben: d => (d.s === c.side ? undefined : T.setSide(d.s, () => DON.SIDES[d.s].intake)), bo1: async d => { await drop([{ key: d.k }]); items = items.filter(x => x.key !== d.k); return files().length || hasText() ? draw() : leave(); },
      bo: async () => { await drop(items); toast("Đã bỏ. Muốn lấy lại thì chia sẻ lại từ Zalo."); return leave(); }, dinh: () => chooseOrder(c, id => pinTo(id).catch(err => toast(err.message))),
      lay: async () => {
        const list = files(), together = one.checked && !$("#cs-g").classList.contains("hidden"), away = same => { read(list, same); return go(c.intake, { tab: "tep" }); }, noText = async () => { await drop(items.filter(x => x.text)); items = files(); };
        if (!hasText()) { if (!list.length) throw new Error("Không còn gì để lấy đơn."); return away(together); }
        let r; say("Đang đọc tin...");
        try { r = await api("POST", `${c.api}/intake/paste`, { text: ta.value, ...chosen() }); }
        catch (err) { if (!list.length || ![400, 422].includes(err.status) || err.code === "HOME") throw err; await noText(); toast("Tin chữ không có đơn nên web chỉ đọc ảnh."); return away(together); }
        finally { say(""); }
        const made = r.items.filter(i => i.result === "pending"), old = r.items.filter(i => i.result !== "pending" && i.order); r.items.forEach(i => i.order && X.known.set(i.order.id, i.order)); await noText(); if (!ok()) return; $("#cs-t").remove(); await X.pend();
        if (list.length && !together) return away(false);
        if (list.length && made.length === 1) return pinTo(made[0].order_id);
        const said = made.length ? `Đã tạo ${made.length} đơn chờ duyệt${old.length ? `, ${old.length} đơn đã có từ trước` : ""}.` : "Đơn này đã có trên web nên không tạo thêm.", seen = old.length ? DON.rows(old.map(i => i.order), { mixed: true }) : "";
        if (!list.length) { finish(said); $(".panel", el).insertAdjacentHTML("beforeend", seen); if (made.length === 1) await DON.open(made[0].order_id, { done: X.refresh }); return; }
        // Tin ra nhiều đơn, hoặc đơn đã có từ trước: không tự đoán ảnh của đơn nào, để người dùng chọn.
        draw(); $("#kq", el).innerHTML = `<div class="warn" style="margin-top:14px;"><span><strong>${said}</strong> Ảnh vẫn còn ở trên, bấm Đính ảnh vào đơn đang có để chọn đơn.</span></div>${seen}`;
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
    // Web hai tab: tìm đơn đang có trước, chưa có thì mới bấm để đọc thành đơn mới.
    const take = files => (T.SD && files.length ? T.SD.chat(files, add, push) : push(files));
    i.onchange = () => { take([...i.files]); i.value = ""; };
    boxEl.addEventListener("dragover", e => { e.preventDefault(); boxEl.classList.add("on"); }); boxEl.addEventListener("dragleave", () => boxEl.classList.remove("on")); boxEl.addEventListener("drop", e => { e.preventDefault(); boxEl.classList.remove("on"); take([...e.dataTransfer.files]); });
    form.addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); take(f); } });
  }

  return { page, chat, busy };
};
