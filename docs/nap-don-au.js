/**
 * Trang Nạp đơn bên Châu Âu: kéo thả hoặc đính kèm tệp, dán tin, quét nhóm Zalo. Nạp trước quan-ly-au.js.
 * Trình duyệt chỉ gửi tệp và hiện kết quả. Đọc chữ, tách đơn, kiểm tra quyền đều ở máy chủ (server/europe/intake.js).
 */
window.TWNapDonAu = (T, open) => {
  const { $, $$, esc, nf, when, day, may, opt, api, toast, dialog, confirmBox, badge, act, st, go } = T;
  const ACCEPT = "image/*,.pdf,.doc,.docx,.xlsx,.txt,.csv", MAX_MB = 20, SIDE_PX = 2600, KIND = { png: "Ảnh", jpg: "Ảnh", webp: "Ảnh", bmp: "Ảnh", pdf: "PDF", docx: "Word", doc: "Word", xlsx: "Excel", txt: "Chữ" };
  let tab = "tep", local = [], seq = 0, sending = Promise.resolve();
  const size = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
  const isPic = f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|bmp|heic|heif)$/i.test(f.name);

  /** Ảnh điện thoại chụp thường quá lớn và nằm ngang theo cảm biến. Thu nhỏ và xoay đúng chiều trước khi gửi: gửi nhanh hơn, đọc đúng hơn. Không làm được thì gửi nguyên tệp. */
  async function fit(file) {
    if (!isPic(file) || !window.createImageBitmap || (file.type === "image/png" && file.size < 1.5e6)) return file;
    try {
      const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, SIDE_PX / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close(); const out = await new Promise(r => { c.toBlob(r, "image/jpeg", 0.92); }); return out && out.size ? out : file;
    } catch { return file; }
  }
  /** Gửi lần lượt từng tệp. together: các tệp là các trang của một thông báo. onRow(dòng) được gọi mỗi khi một tệp đổi trạng thái. */
  function send(files, { together = false, onRow = () => {} } = {}) {
    const rows = [...files].slice(0, 20).map(f => ({ key: `l${++seq}`, name: f.name || "Ảnh vừa dán", state: "wait", file: f })); if (files.length > 20) toast("Mỗi lần gửi tối đa 20 tệp. Các tệp sau hãy gửi tiếp.");
    together = together && rows.length > 1; local = [...rows, ...local]; rows.forEach(r => onRow(r));
    const run = async () => {
      for (const r of rows) {
        r.state = "sending"; onRow(r);
        try { const f = await fit(r.file); if (f.size > MAX_MB * 1e6) throw new Error(`Tệp lớn hơn ${MAX_MB} MB.`); const x = await api("POST", `/admin/eu/files?name=${encodeURIComponent(r.name)}${together ? "&hold=1" : ""}`, f, { raw: true }); Object.assign(r, { state: "sent", id: x.file.id, again: x.again }); }
        catch (err) { Object.assign(r, { state: "failed", error: err.message }); }
        r.file = null; onRow(r);
      }
      const held = together ? rows.filter(r => r.state === "sent" && !r.again).map(r => r.id) : []; if (held.length) await api("POST", "/admin/eu/files/read", { ids: held }).catch(e => toast(e.message)); return rows;
    };
    return (sending = sending.then(run, run));
  }
  const busy = () => local.some(r => ["wait", "sending"].includes(r.state));

  // ---------- Kết quả ----------
  const age = o => (o.age_min && o.age_max ? `${o.age_min} đến ${o.age_max} tuổi` : o.age_max ? `đến ${o.age_max} tuổi` : o.age_min ? `từ ${o.age_min} tuổi` : "Chưa rõ tuổi");
  const facts = o => [[o.city, o.country].filter(Boolean).join(", ") || "Chưa rõ nước", o.industry || "Chưa rõ ngành", o.total_slots ? `${nf(o.total_slots)} người${o.gender ? ` (${o.gender})` : ""}` : "Chưa rõ số lượng", age(o), o.pay || "Chưa có lương", o.docs.length ? `${o.docs.length} giấy tờ` : "Chưa có giấy tờ"];
  function orderCard(l) {
    const o = l.order; return `<div class="ndo${l.result === "duplicate" ? " cu" : ""}" data-o="${o.id}"><div class="row">${st(o.status)}<button class="link" data-act="open" data-id="${o.id}">${esc(o.code)} – ${esc(o.title)}</button></div>
      <ul class="ndf">${facts(o).map(x => `<li${/^Chưa/.test(x) ? ' class="none"' : ""}>${esc(x)}</li>`).join("")}</ul>
      ${l.result === "duplicate" ? '<p class="muted">Đơn này đã có trên web nên không tạo thêm.</p>' : ""}${o.status === "pending" && (o.missing.length || o.warnings.length) ? `<ul class="reasons">${o.missing.length ? `<li>Thiếu nên chưa đăng được: ${esc(o.missing.join(", "))}</li>` : ""}${o.warnings.map(w => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
      <div class="row"><button class="btn btn-outline btn-sm" data-act="open" data-id="${o.id}">${o.status === "pending" ? "Kiểm tra, sửa" : "Xem đơn"}</button>${o.status === "pending" && !o.missing.length && may("orders.publish") ? `<button class="btn btn-brand btn-sm" data-act="publish" data-id="${o.id}">Đăng</button>` : ""}</div></div>`;
  }
  /** Đăng hoặc sửa xong thì vẽ lại mọi thẻ của đơn đó đang hiện trên trang, kể cả thẻ trong khung chat và kết quả dán tin. */
  async function redraw(id) {
    const cards = () => $$(`.ndo[data-o="${Number(id)}"]`); if (!cards().length) return;
    const r = await api("GET", `/admin/eu/orders/${Number(id)}`).catch(() => null); if (r) cards().forEach(e => { e.outerHTML = orderCard({ result: e.classList.contains("cu") ? "duplicate" : "pending", order: r.order }); });
  }
  async function publish(id) { await api("POST", `/admin/eu/orders/${Number(id)}/publish`); toast("Đã đăng đơn lên tab Châu Âu."); await redraw(id); }
  function fileRow(f) {
    const n = f.items.filter(i => i.result === "pending").length, dup = f.items.length - n, wait = ["waiting", "reading"].includes(f.status);
    const pill = wait ? st("running", f.status === "reading" ? "Đang đọc" : "Chờ đọc") : f.status === "done" ? st("done", n ? `Ra ${n} đơn mới` : "Đơn đã có") : f.status === "none" ? st("closed", "Không có đơn") : st("error", "Chưa đọc được");
    return `<div class="item nd" id="tep-${f.id}"><span class="ndk k-${esc(f.kind)}" aria-hidden="true">${esc(KIND[f.kind] || "Tệp")}</span><div><div class="row">${pill}<strong class="ndn">${esc(f.name)}</strong></div>
      <div class="muted">${f.source === "zalo" ? `Nhóm ${esc(f.group_name)}${f.sender_name ? `, ${esc(f.sender_name)} gửi` : ""} ${when(f.posted_at)}` : `${esc(f.created_by)} nạp ${when(f.created_at)}`} • ${size(f.size)}${n && dup ? ` • ${dup} đơn đã có từ trước` : ""}</div>${f.note ? `<p class="muted ndnote">${esc(f.note)}</p>` : ""}${f.items.map(orderCard).join("")}</div>
      <div class="acts">${f.on_disk ? `<button class="btn btn-outline btn-sm" data-act="see" data-id="${f.id}" data-k="${esc(f.kind)}" data-n="${esc(f.name)}">Xem tệp</button>` : ""}${f.on_disk && f.source === "upload" && ["none", "error"].includes(f.status) && may("orders.create") ? `<button class="btn btn-outline btn-sm" data-act="again" data-id="${f.id}">Đọc lại</button>` : ""}${!wait && may("orders.archive") ? `<button class="btn btn-outline btn-sm" data-act="drop" data-id="${f.id}" data-n="${esc(f.name)}">Xóa tệp</button>` : ""}</div></div>`;
  }
  const localRow = r => `<div class="item nd"><span class="ndk" aria-hidden="true">Tệp</span><div><div class="row">${r.state === "failed" ? st("error", "Chưa nhận") : st("running", r.state === "wait" ? "Chờ gửi" : "Đang gửi")}<strong class="ndn">${esc(r.name)}</strong></div>${r.error ? `<p class="err" style="margin:4px 0 0;">${esc(r.error)}</p>` : ""}</div><div class="acts">${r.state === "failed" ? `<button class="btn btn-outline btn-sm" data-act="hide" data-k="${r.key}">Bỏ qua</button>` : ""}</div></div>`;

  /** Ảnh hiện ngay trong hộp; tệp khác tải về máy để mở bằng Word, Excel. */
  async function picture(id) { const b = await api("GET", `/admin/eu/files/${id}/content`, null, { blob: true }); return new Promise((ok, no) => { const r = new window.FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error("Không mở được ảnh.")); r.readAsDataURL(b); }); }
  async function save(id, name) { const b = await api("GET", `/admin/eu/files/${id}/content`, null, { blob: true }), a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  async function see(id, kind, name) { if (KIND[kind] !== "Ảnh") { await save(id, name); return toast("Đã tải tệp về máy."); } dialog({ title: name, body: `<img class="ndimg" src="${await picture(id)}" alt="Tệp gốc: ${esc(name)}">`, foot: '<button type="button" class="btn btn-outline" data-close>Đóng</button>' }); }

  // ---------- Trang ----------
  async function page(m, arg, ok) {
    if (arg && arg.tab) tab = arg.tab; const zalo = may("scan.view"), add = may("orders.create"); if (tab === "zalo" && !zalo) tab = "tep"; let t = null; const later = (fn, ms) => { clearTimeout(t); if (ok()) t = setTimeout(fn, ms); };
    m.innerHTML = `<div class="head"><h1>Nạp đơn châu Âu</h1>${add ? '<button class="btn btn-outline" data-act="hand">Nhập tay</button>' : ""}</div>
      <div class="tabs" role="tablist"><button role="tab" aria-selected="${tab === "tep"}" data-act="tab" data-t="tep">Từ tệp, tin dán</button>${zalo ? `<button role="tab" aria-selected="${tab === "zalo"}" data-act="tab" data-t="zalo">Từ nhóm Zalo</button>` : ""}</div><div id="nd"></div>`;
    const base = { hand: () => open.create(), tab: d => go("euintake", { tab: d.t }), open: d => open.edit(d.id, async () => { await redraw(d.id); await refresh(); }), see: d => see(d.id, d.k, d.n), publish: async d => { await publish(d.id); await refresh(); } }; let refresh = async () => {};
    if (tab === "zalo") refresh = await zaloTab($("#nd"), m, ok, base, later); else refresh = await fileTab($("#nd"), m, ok, base, later, add);
  }

  async function fileTab(el, m, ok, base, later, add) {
    let pg = 1, last = ""; const touch = !window.matchMedia("(hover: hover)").matches; // điện thoại không kéo thả được
    el.innerHTML = `${add ? `<div class="panel"><div class="tha" id="tha"><strong>${touch ? "Gửi ảnh, PDF, Word, Excel có đơn hàng" : "Kéo thả ảnh, PDF, Word, Excel vào đây"}</strong><p class="muted">Trợ lý đọc chữ trong tệp, tách từng đơn, xếp nước, ngành, số lượng, độ tuổi, lương, giấy tờ. Đơn vào mục Chờ duyệt, chưa lên web.</p><label class="btn btn-brand big" for="tep">Chọn ảnh hoặc tệp</label><input type="file" id="tep" class="an" multiple accept="${ACCEPT}"><p class="muted">Tối đa ${MAX_MB} MB một tệp.${touch ? "" : " Chép ảnh rồi bấm Ctrl+V cũng được."}</p></div>
        <label class="check"><input type="checkbox" id="gop"> <span>Các ảnh tôi chọn cùng lúc là nhiều trang của <strong>một</strong> thông báo</span></label></div>
      <details class="panel"><summary><strong>Dán tin chữ</strong> <span class="muted">chép từ Zalo, Facebook, email</span></summary><textarea class="textarea" id="dan" rows="7" maxlength="100000" placeholder="Dán cả tin vào đây. Một tin có nhiều đơn cũng được." aria-label="Tin tuyển dụng"></textarea><div class="row" style="margin-top:10px;"><button class="btn btn-brand" data-act="paste">Đọc tin</button></div><div id="kq"></div></details>` : '<div class="warn"><span>Tài khoản của anh/chị chỉ xem được, không nạp được đơn.</span></div>'}
      <div class="panel"><div class="head" style="margin-bottom:6px;"><h2 style="margin:0;">Tệp đã nạp</h2><button class="btn btn-outline btn-sm" data-act="pend">Xem đơn chờ duyệt</button></div><div id="ds" aria-live="polite"><p class="muted">Đang tải...</p></div></div>`;
    const draw = r => {
      const have = new Set(r.files.map(f => f.id)); local = local.filter(x => x.state !== "sent" || (pg === 1 && !have.has(x.id) && Date.now() - (x.at ||= Date.now()) < 15e3));
      const html = `${local.filter(x => x.state !== "sent").map(localRow).join("")}${r.files.map(fileRow).join("")}` || '<p class="muted" style="margin:0;">Chưa có tệp nào. Tệp gốc được giữ để so lại, tệp không còn đơn nào dùng thì tự xóa sau 60 ngày.</p>';
      const nav = r.total > r.size ? `<div class="row" style="justify-content:center;margin-top:12px;"><button class="btn btn-outline" data-act="pg" data-d="-1" ${pg <= 1 ? "disabled" : ""}>Trang trước</button><span>Trang ${pg}/${Math.ceil(r.total / r.size)}</span><button class="btn btn-outline" data-act="pg" data-d="1" ${pg * r.size >= r.total ? "disabled" : ""}>Trang sau</button></div>` : "";
      if (html + nav !== last) { last = html + nav; $("#ds").innerHTML = last; }
    };
    let data = { files: [], total: 0, size: 10, waiting: 0 };
    const refresh = async () => { if (!ok()) return; const r = await api("GET", `/admin/eu/files?size=10&page=${pg}`).catch(e => { toast(e.message); return null; }); if (!ok()) return; if (r) { data = r; draw(r); badge("euorders", r.pending); } if (busy() || !r || data.waiting) later(refresh, busy() ? 1200 : 1800); };
    const push = files => { if (!files.length) return; pg = 1; send(files, { together: $("#gop").checked, onRow: () => { if (ok()) draw(data); } }).then(() => { const e = $("#gop"); if (e) e.checked = false; refresh(); }); later(refresh, 700); $("#ds").scrollIntoView({ block: "nearest", behavior: "smooth" }); };
    if (add) {
      const box = $("#tha"), pick = $("#tep"), on = v => box.classList.toggle("on", v); pick.onchange = () => { push([...pick.files]); pick.value = ""; };
      // Thả lệch ra ngoài ô thì vẫn nhận, để trình duyệt không mở tệp đè lên trang.
      const drag = e => { if (![...(e.dataTransfer?.types || [])].includes("Files")) return; e.preventDefault(); on(e.type === "dragover"); if (e.type === "drop") push([...e.dataTransfer.files]); }, paste = e => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !$("#dlg").open) { e.preventDefault(); push(f); } };
      for (const [k, fn] of [["dragover", drag], ["dragleave", drag], ["drop", drag], ["paste", paste]]) { const h = e => { if (!ok() || !box.isConnected) return document.removeEventListener(k, h); fn(e); }; document.addEventListener(k, h); }
    }
    act(m, { ...base, pend: () => go("euorders", { q: "", country: "", page: 1, status: "pending" }), pg: d => { pg += Number(d.d); return refresh(); }, hide: d => { local = local.filter(x => x.key !== d.k); draw(data); }, again: async d => { await api("POST", "/admin/eu/files/read", { ids: [Number(d.id)] }); await refresh(); },
      drop: d => confirmBox(`Xóa tệp ${d.n}?`, "Chỉ xóa tệp gốc. Đơn đã tạo từ tệp vẫn giữ nguyên.", "Xóa tệp", async () => { await api("DELETE", `/admin/eu/files/${d.id}`); toast("Đã xóa tệp."); refresh(); }),
      paste: async () => { const e = $("#dan"), r = await api("POST", "/admin/eu/intake/paste", { text: e.value }), n = r.items.filter(i => i.result === "pending").length; e.value = ""; refresh(); $("#kq").innerHTML = `<div class="warn okbox" style="margin-top:12px;"><strong>${n ? `Đã tạo ${n} đơn chờ duyệt.` : "Đơn này đã có trên web."}</strong></div>${r.note ? `<p class="muted">${esc(r.note)}</p>` : ""}${r.items.filter(i => i.order).map(orderCard).join("")}`; } });
    await refresh(); return refresh;
  }

  // ---------- Nhóm Zalo ----------
  const WHAT = { pending: ["pending", "Đơn mới"], duplicate: ["closed", "Đã có"], none: ["closed", "Không có đơn"], error: ["error", "Lỗi"] }, KW = { text: "Tin chữ", image: "Ảnh", file: "Tệp" };
  const sum = v => `${nf(v.total.messages)} tin mới, trong đó ${nf(v.total.files)} ảnh và tệp: ra ${nf(v.total.orders)} đơn chờ duyệt, ${nf(v.total.duplicate)} đơn đã có${v.total.error ? `, ${nf(v.total.error)} lỗi` : ""}`;
  const report = v => `${v.message ? `<p>${esc(v.message)}</p>` : ""}<div class="tablewrap"><table class="t stack"><thead><tr><th>Nhóm</th><th class="n">Tin</th><th class="n">Ảnh, tệp</th><th class="n">Đơn mới</th><th class="n">Đã có</th><th class="n">Lỗi</th></tr></thead><tbody>${v.groups.map(g => `<tr><td class="name"><strong>${esc(g.name)}</strong>${g.note ? `<div class="muted">${esc(g.note)}</div>` : ""}</td><td class="n" data-l="Tin">${nf(g.messages)}</td><td class="n" data-l="Ảnh, tệp">${nf(g.files)}</td><td class="n" data-l="Đơn mới">${nf(g.orders)}</td><td class="n" data-l="Đã có">${nf(g.duplicate)}</td><td class="n" data-l="Lỗi">${nf(g.error)}</td></tr>`).join("")}</tbody></table></div>`;
  const items = v => (v.items && v.items.length ? v.items.map(i => `<div class="item"><span></span><div><div class="row">${st(...WHAT[i.result])}${i.order_id ? `<button class="link" data-act="open" data-id="${i.order_id}">${esc(i.code)} – ${esc(i.title)}</button>` : `<strong>${esc(i.title || KW[i.kind])}</strong>`}</div><div class="muted">${esc(KW[i.kind])} • ${esc(i.group)}${i.sender ? ` • ${esc(i.sender)}` : ""} • ${when(i.at)}</div>${i.reason ? `<div class="muted">${esc(i.reason)}</div>` : ""}</div></div>`).join("") : "");

  async function zaloTab(el, m, ok, base, later) {
    const [g, s, phone] = await Promise.all([api("GET", "/admin/eu/groups"), api("GET", "/admin/eu/scans"), api("GET", "/admin/eu/zalo/phone-sync")]); if (!ok()) return async () => {};
    const active = g.groups.filter(x => x.status === "active"), linked = g.zalo.state === "connected", run = may("scan.run"), old = may("groups.manage"), a = g.zalo.account || {}, miss = g.zalo.groups_missing || [], who = `<strong>${esc(a.name || "Tài khoản Zalo")}</strong>${a.phone_tail ? ` (số cuối ${esc(a.phone_tail)})` : ""}`;
    el.innerHTML = `<div class="panel"><div class="row">${linked ? `${st("connected", "Đã nối")} <span>Zalo ${who}</span>` : `${st("pending", "Chưa nối Zalo")} <span>${may("zalo.connect") ? "Nối Zalo để quét được đơn trong nhóm." : "Nhờ Super Admin nối Zalo."}</span>${may("zalo.connect") ? '<button class="btn btn-brand btn-sm" data-act="link">Kết nối Zalo</button>' : ""}`}</div>
        ${miss.length ? `<div class="warn bad" style="margin-top:10px;"><span>Zalo này không có trong nhóm: ${esc(miss.join(", "))}. Nhóm đó sẽ không có tin.</span></div>` : ""}
        <p class="muted" style="margin:10px 0 0;">${active.length ? `Đang đọc ${active.length} nhóm: ${esc(active.map(x => x.name).join(", "))}.` : "Chưa có nhóm nào của bên Châu Âu."} <button class="link" data-act="groups">${old ? "Thêm, bớt nhóm" : "Xem nhóm"}</button></p></div>
      <div id="live"></div>
      ${run && active.length ? `<div class="panel" id="startbox"><h2>Quét tin mới</h2><p class="muted">Đọc tin chữ, ảnh, PDF, Word, Excel trong nhóm. Ảnh hộ chiếu, căn cước và ảnh không có đơn thì web xóa ngay, không giữ.</p><div class="bysrc"><select class="select" id="win" aria-label="Khoảng thời gian">${[["new", "Từ lần quét trước"], ["24h", "24 giờ qua"], ["7d", "7 ngày qua"], ["30d", "30 ngày qua"]].map(([k, l]) => opt(k, l, "new")).join("")}</select><button class="btn btn-brand" data-act="scan" ${linked ? "" : "disabled"}>Bắt đầu quét</button></div></div>` : ""}
      ${old && linked && active.length ? `<div class="panel" id="phone"><h2>Lấy tin cũ từ điện thoại</h2><p class="muted">Zalo chỉ cho đọc tin từ lúc web kết nối. Tin cũ hơn thì mở Zalo ${who} trên điện thoại đang đăng nhập nó rồi bấm <strong>Đồng bộ ngay</strong>. Chỉ lấy tin của nhóm châu Âu.</p><div class="pdays" role="group" aria-label="Lấy tin của mấy ngày">${[1, 2, 3, 7, 14].map(d => `<label><input type="radio" name="pd" value="${d}" ${d === 3 ? "checked" : ""}><span>${d} ngày</span></label>`).join("")}</div><button class="btn btn-outline big" data-act="phone">Lấy tin cũ</button><div id="pst" role="status" aria-live="polite"></div></div>` : ""}
      <div class="panel"><h2>Lịch sử quét</h2><div id="hist"></div></div>`;
    let watching = s.live, open1 = null;
    const hist = list => { $("#hist").innerHTML = list.filter(v => v.status !== "running").map(v => `<details class="ndh" data-scan="${v.id}" ${open1 === v.id ? "open" : ""}><summary>${st(v.status)} <strong>${when(v.started_at)}</strong> • ${esc(v.user_name)} • ${sum(v)}</summary>${report(v)}<div class="its"></div></details>`).join("") || '<p class="muted" style="margin:0;">Chưa có lần quét nào.</p>'; $$("[data-scan]", el).forEach(d => { const load = async () => { if (!d.open || d.dataset.on) return; d.dataset.on = 1; const v = await api("GET", `/admin/eu/scans/${d.dataset.scan}`).catch(() => null); if (v && d.isConnected) $(".its", d).innerHTML = items(v); }; d.ontoggle = load; load(); }); };
    const live = v => { const p = v.progress; $("#live").innerHTML = `<div class="panel live" aria-live="polite"><div class="head" style="margin-bottom:0;"><h2 style="margin:0;">${p && p.phase === "fetch" ? "Đang lấy tin" : "Đang đọc"}: ${esc(p ? p.group : "")}</h2>${run ? `<button class="btn btn-danger btn-sm" data-act="cancel" data-id="${v.id}">Dừng</button>` : ""}</div><div class="bar" role="progressbar" aria-valuenow="${p ? p.percent : 100}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p ? p.percent : 100}%"></i></div><p style="margin:0;">${p && p.phase === "read" ? `Đã đọc ${nf(p.done)}/${nf(p.todo)} tin. ` : ""}Ra ${nf(v.total.orders)} đơn chờ duyệt, ${nf(v.total.duplicate)} đơn đã có. <span class="muted">Đọc mỗi ảnh mất vài giây tới vài chục giây, đóng trang này web vẫn đọc tiếp.</span></p></div>`; const b = $("#startbox"); if (b) b.classList.add("hidden"); };
    const refresh = async () => {
      if (!ok()) return; const r = await api("GET", "/admin/eu/scans").catch(() => null); if (!ok()) return; if (!r) return later(refresh, 4000); badge("euorders", r.pending);
      if (r.live) { watching = r.live; const v = await api("GET", `/admin/eu/scans/${r.live}`).catch(() => null); if (!ok()) return; if (v && v.status === "running") live(v); return later(refresh, 1500); }
      if (watching) { open1 = watching; watching = null; $("#live").innerHTML = ""; const b = $("#startbox"); if (b) b.classList.remove("hidden"); toast("Đã quét xong."); } hist(r.scans); later(refresh, 8000);
    };
    let pt = null, ran = false; const drawPhone = p => { const e = $("#pst"); if (!e || !p || (p.state === "idle" && !p.text)) return; e.innerHTML = `<div class="warn${p.state === "error" ? " bad" : p.state === "done" ? " okbox" : ""}" style="margin-top:12px;"><span>${esc(p.text)}</span></div>`; };
    const poll = async () => { clearTimeout(pt); if (!ok()) return; const p = await api("GET", "/admin/eu/zalo/phone-sync").catch(() => null); if (!ok()) return; drawPhone(p); if (!p || p.state === "running") { ran = true; pt = setTimeout(poll, 2000); } else if (ran) { ran = false; refresh(); } };
    if (phone.state !== "idle") drawPhone(phone); if (phone.state === "running") poll();
    act(m, { ...base, link: () => T.connectZalo(), groups: () => go("eugroups"), scan: async () => { live(await api("POST", "/admin/eu/scans", { window: $("#win").value })); watching = true; later(refresh, 600); }, cancel: async d => { await api("POST", `/admin/eu/scans/${d.id}/cancel`); toast("Đang dừng. Đơn đã tạo vẫn giữ."); }, phone: async () => { drawPhone(await api("POST", "/admin/eu/zalo/phone-sync", { days: Number($("input[name=pd]:checked", m).value) })); ran = true; pt = setTimeout(poll, 400); } });
    hist(s.scans); if (s.live) await refresh(); else later(refresh, 8000); return refresh;
  }

  /** Trang Trợ lý AI: đính kèm hoặc kéo thả tệp ngay vào khung chat. add(kiểu, html) thêm một dòng vào khung chat. */
  function chat(box, form, add) {
    const b = document.createElement("label"); b.className = "btn btn-outline kep"; b.htmlFor = "tep"; b.textContent = "Đính kèm"; const i = Object.assign(document.createElement("input"), { type: "file", id: "tep", multiple: true, accept: ACCEPT, className: "an" }); form.prepend(b, i);
    const push = async files => {
      if (!files.length) return; add("me", esc(files.map(f => f.name || "Ảnh vừa dán").join(", "))); const w = add("ai", "Đang nhận tệp..."), log = w.parentElement, down = () => { log.scrollTop = log.scrollHeight; }, rows = await send(files), ids = rows.filter(r => r.id).map(r => r.id), bad = rows.filter(r => r.state === "failed").map(r => `<p class="err">${esc(r.name)}: ${esc(r.error)}</p>`).join("");
      for (let fail = 0; w.isConnected;) {
        const r = ids.length ? await api("GET", `/admin/eu/files?ids=${ids.join(",")}`).catch(() => null) : { files: [] }; if (!r && ++fail < 5) { await new Promise(x => setTimeout(x, 3000)); continue; } const list = r ? r.files : [], left = list.filter(f => ["waiting", "reading"].includes(f.status)).length, n = new Set(list.flatMap(f => f.items.filter(x => x.result === "pending").map(x => x.order_id))).size;
        if (r) badge("euorders", r.pending); w.innerHTML = `${left ? `Đang đọc, còn ${left} tệp...` : n ? `Đã đọc xong. Tôi tạo ${n} đơn ở mục Chờ duyệt, anh/chị kiểm tra lại rồi hãy đăng.` : list.length ? "Đã đọc xong, không có đơn mới." : "Chưa nhận được tệp nào."}${bad}${list.filter(f => !["waiting", "reading"].includes(f.status)).map(f => `<div class="draft"><strong>${esc(f.name)}</strong>${f.note ? `<div class="muted">${esc(f.note)}</div>` : ""}${f.items.map(orderCard).join("")}</div>`).join("")}`; down();
        if (!left) break; await new Promise(x => setTimeout(x, 1500));
      }
    };
    i.onchange = () => { push([...i.files]); i.value = ""; };
    box.addEventListener("dragover", e => { e.preventDefault(); box.classList.add("on"); }); box.addEventListener("dragleave", () => box.classList.remove("on")); box.addEventListener("drop", e => { e.preventDefault(); box.classList.remove("on"); push([...e.dataTransfer.files]); });
    form.addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); push(f); } });
  }

  return { VIEW: { euintake: page }, chat, publish, redraw, busy, picture, save, isPic: k => KIND[k] === "Ảnh", KIND };
};
