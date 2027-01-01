/**
 * Soi đơn, chỉ có ở web hai tab (nâng cấp lần 6). Nạp trước admin.js, sau các tệp dùng chung.
 * Trong màn hình đơn (sheet): từng ô lấy từ câu nào, chỗ chữ và ảnh ghi khác nhau, lịch sử từng lần sửa, so một tệp với đơn.
 * Tìm đơn đang có bằng chữ, ảnh, tệp: ô tìm ở trang Đơn hàng (search), khung trợ lý (chat, list), trang Tìm đơn, khớp hồ sơ (page).
 * Mọi việc đọc, so, che nguồn đều ở máy chủ (server/finder.js, clashes.js, evidence.js, order-history.js); ở đây chỉ bày ra. Không có việc nào ở đây tự lưu vào đơn: người dùng bấm Lưu mới lưu.
 */
window.TWSoiDon = T => {
  const { $, $$, esc, nf, when, may, opt, api, toast, dialog, act, st, go } = T, base = (side = T.side()) => (side === "chau_au" ? "/admin/eu" : "/admin"), cfg = side => T.DON.SIDES[side || T.side()];
  Object.assign(T.NAMES, { interview_type: "Hình thức thi", height_male: "Chiều cao nam", height_female: "Chiều cao nữ", weight_male: "Cân nặng nam", weight_female: "Cân nặng nữ", total_income_min_ntd: "Thu nhập từ", total_income_max_ntd: "Thu nhập đến", overtime_hours: "Giờ tăng ca", flight_text: "Vé máy bay", language_text: "Ngoại ngữ", depart_text: "Dự kiến bay", docs_text: "Giấy tờ hồ sơ", ctv_note: "Ghi chú gửi cộng tác viên", internal_note: "Ghi chú nội bộ", fee_plan_id: "Quy trình phí", status: "Trạng thái" });
  const name = k => cfg().names[k] || T.NAMES[k] || k, STATUS = { pending: "Chờ duyệt", published: "Đang đăng", closed: "Ngừng nhận", archived: "Lưu trữ" };
  /** Giá trị của một ô thành chữ. text: máy chủ đã đổi sẵn ra tên người. */
  const show = (k, v, text) => (text !== undefined && text !== "" ? text : v === null || v === undefined || v === "" ? "để trống" : k === "status" ? STATUS[v] || v : /_date$|^deadline$/.test(k) ? String(v).split("-").reverse().join("/") : String(T.SO.say(cfg(), k, { [k]: v })));
  const secs = ms => (ms >= 90e3 ? `${nf(Math.round(ms / 60e3))} phút` : `${nf(Math.max(1, Math.round(ms / 1000)))} giây`);

  // ---------- Gửi tệp để đọc, không lưu ----------
  /** Đơn nào đang có đúng ảnh này? Chỉ gửi vân tay của ảnh (van-anh.js). Trả về như kết quả tìm, hoặc null khi chưa nhận ra hay không phải ảnh. */
  async function same(file) { const prints = window.VAN ? await VAN.prints(file) : []; if (!prints.length) return null; try { const r = await api("POST", `${base()}/find-print`, { prints }); return r.groups ? r : null; } catch { return null; } }
  /** Tệp chỉ nằm trong bộ nhớ máy chủ lúc đọc. say(chữ) được gọi khi có tin mới. still(): còn ở màn hình cũ không, rời đi thì thôi hỏi. */
  async function read(file, query, say = () => {}, still = () => true, full = false) {
    const at = base();
    // Ảnh đã có trên web thì nhận ra ngay bằng vân tay, không phải gửi tệp và chờ đọc chữ.
    if (query.mode === "find" && !full) { say("Đang tìm ảnh này trên web..."); const known = await same(file); if (!still()) return null; if (known) return known; }
    const f = await T.fitPic(file); if (f.size > 20e6) throw new Error("Tệp lớn hơn 20 MB."); say("Đang gửi tệp...");
    let r = await api("POST", `${at}/find-file?${new URLSearchParams({ name: file.name || "anh-dan.jpg", ...query })}`, f, { raw: true });
    for (let first = true, bad = 0; r.status === "reading"; first = false) {
      say(r.ahead ? `Đang chờ, còn ${nf(r.ahead)} tệp phía trước...` : r.slow ? "Tệp này đọc lâu hơn thường lệ, vẫn đang đọc..." : "Đang đọc tệp..."); if (!first) await new Promise(ok => setTimeout(ok, 400)); if (!still()) return null;
      try { r = { ...r, ...(await api("GET", `${at}/find-file/${r.id}?cho=1`)) }; bad = 0; } catch (err) { if (err.status || ++bad > 4) throw err; await new Promise(ok => setTimeout(ok, 1500)); }
    }
    if (r.status === "error") throw new Error(r.note || "Không đọc được tệp này."); return r;
  }
  const pickFile = (done, more = {}) => { const i = Object.assign(document.createElement("input"), { type: "file", accept: T.ACCEPT, ...more }); i.onchange = () => { if (i.files.length) done(i.files[0]); }; i.click(); };
  /** Chữ vừa dán có phải cả một tin tuyển dụng không, hay chỉ là mấy chữ để tìm. */
  const isPost = t => t.trim().length >= 60 || (t.trim().length >= 30 && /\n/.test(t.trim())) || /\/hai-ben(\/chau-au)?\/don\/\d+/.test(t);

  // ---------- Kết quả tìm ----------
  const LIVE = x => (x.is_filled ? st("closed", "Đã tuyển xong") : x.expired ? st("closed", "Hết hạn") : st(x.status, STATUS[x.status]));
  const whose = x => (x.mine ? "Anh/chị phụ trách" : x.owner_name ? `Phụ trách: ${x.owner_name}` : "Chưa giao cho ai");
  const score = x => (x.score === undefined ? "" : `<span class="sg${x.by || x.same ? " dung" : ""}">${x.by ? `${esc(x.by)}${x.percent ? `, giống ${nf(x.percent)}%` : ""}` : `${x.kind ? `${esc(x.kind.name)}, ` : ""}giống ${nf(x.score)}%`}</span>`);
  /** Một đơn tìm được: ở đâu, tình trạng gì, ai phụ trách, và nút hỏi người đó khi nguồn đơn đang khóa. */
  const card = x => `<li class="sd-r"><div class="sd-r1">${LIVE(x)}${score(x)}</div><strong>${esc(x.code)} – ${esc(x.title)}</strong><span class="muted">${esc([x.place, x.pay, x.people].filter(Boolean).join(" • "))}</span>${x.kind && x.kind.changed && x.kind.changed.length ? `<span class="muted">Khác nhau: ${esc(x.kind.changed.join(", "))}</span>` : ""}<b class="sd-w${x.mine || x.owner_name ? "" : " khong"}">${esc(whose(x))}</b>
    <div class="row"><button type="button" class="btn btn-outline btn-sm" data-act="sdmo" data-m="${x.market}" data-id="${x.id}">Mở đơn</button>${x.source_hidden && T.PH ? `<button type="button" class="btn btn-brand btn-sm" data-act="sdhoi2" data-m="${x.market}" data-id="${x.id}">Yêu cầu phối hợp</button>` : ""}</div></li>`;
  /** Ảnh sắp nạp có phải đúng ảnh của một đơn đang có không, để báo trùng ngay, khỏi chờ đọc chữ. */
  async function known(file) { if (T.visiting()) return null; const r = await same(file), x = r && r.groups[0].found[0]; return x ? { id: x.id, market: x.market, code: x.code, title: x.title, say: `${x.is_filled ? "Đã tuyển xong" : x.expired ? "Hết hạn" : STATUS[x.status]}. ${whose(x)}.` } : null; }
  const list = items => `<ul class="sd-l">${items.map(card).join("")}</ul>`;
  /** Đơn ở bên kia thì sang bên đó trước, vì màn hình đơn luôn theo bên đang chọn. */
  const across = async (market, then) => { if (market && market !== T.side()) await T.setSide(market); return then(); };
  /** get(): các đơn đang hiện, để nút hỏi biết hỏi đơn nào. */
  const acts = get => ({ sdmo: d => across(d.m, () => T.DON.open(d.id)), sdhoi2: d => { const x = get().find(o => o.id === Number(d.id) && o.market === d.m); return across(d.m, () => T.PH.ask({ id: x.id, code: x.code, source_hidden: x.source_hidden }, "Tôi có tin giống đơn này. Đơn còn nhận người không, phối hợp thế nào?")); } });
  const all = r => (r.groups || []).flatMap(g => g.found);
  function say(r) {
    const many = r.groups.length > 1, n = all(r).length, sides = Object.fromEntries(T.sides()), other = r.market && r.market !== T.side() ? ` <strong>Các đơn này thuộc bên ${esc(sides[r.market] || "")}.</strong>` : "";
    return `${n ? `<p class="sd-s">${many ? `Trong nội dung này có ${nf(r.groups.length)} đơn.` : all(r)[0].by || all(r)[0].same ? "Đơn này đã có trên web." : "Chưa thấy đơn trùng hẳn, đây là các đơn gần giống nhất."}${other}</p>` : `<p class="sd-s">${esc(r.note)}</p>`}${r.groups.filter(g => g.found.length || many).map(g => `${many ? `<h3>${esc(g.n)}. ${esc(g.title)}</h3>` : ""}${g.found.length ? list(g.found) : '<p class="muted">Chưa có đơn nào giống.</p>'}`).join("")}`;
  }
  /**
   * Tìm rồi vẽ vào el. what: { text } hoặc { file }. Trả về kết quả, hoặc null khi đã rời đi.
   * Nút Tạo đơn mới chỉ hiện cho người được nạp đơn; đơn tạo ra vẫn nằm ở Chờ duyệt.
   */
  async function find(el, what, still = () => el.isConnected) {
    let r; const word = t => { if (still()) el.innerHTML = `<p class="sd-s" role="status">${esc(t)}</p>`; }; word("Đang tìm...");
    try { r = what.file ? await read(what.file, { mode: "find" }, word, still, what.full) : await api("POST", `${base()}/find`, { text: what.text }); } catch (err) { if (still()) el.innerHTML = `<div class="err" role="alert">${esc(err.message)}</div>`; return null; }
    if (!r || !still()) return null; const make = may("orders.create");
    el.innerHTML = `${say(r)}<div class="row sd-e">${make ? `<button type="button" class="btn btn-outline btn-sm" data-act="sdtao">Tạo đơn mới từ ${what.file ? "tệp này" : "tin này"}</button>` : ""}${r.ms ? `<span class="muted">Đọc tệp mất ${secs(r.ms)}. Web không lưu tệp này.</span>` : what.file ? '<button type="button" class="btn btn-outline btn-sm sd-them">Đọc chữ trong ảnh để tìm thêm đơn giống</button>' : ""}</div>${r.text ? `<details><summary>Chữ web đọc được</summary><pre class="raw">${esc(r.text)}</pre></details>` : ""}`; 
    // Nơi gọi đang giữ r để biết đơn nào đang hiện, nên kết quả đọc thêm ghi đè vào chính r.
    const more = el.querySelector(".sd-them"); if (more) more.onclick = async () => { const next = await find(el, { ...what, full: true }, still); if (next) Object.assign(r, next); }; return r;
  }
  /** Tạo đơn mới từ đúng chữ hay tệp vừa tìm: đi đường nạp đơn như thường, kể cả phần so trùng. */
  async function create(what) {
    const at = base(), c = cfg(); if (what.text) { const r = await api("POST", `${at}/intake/paste`, { text: what.text }), it = r.items || []; toast(it.length > 1 ? `Đã tạo ${nf(it.length)} đơn ở Chờ duyệt.` : "Đã tạo đơn ở Chờ duyệt."); return it.length === 1 && it[0].order ? T.DON.open(it[0].order.id) : go(c.intake, { tab: "dan" }); }
    await api("POST", `${at}/files?${new URLSearchParams({ name: what.file.name || "anh-dan.jpg" })}`, await T.fitPic(what.file), { raw: true }); toast("Đã nhận tệp. Đọc xong đơn nằm ở Chờ duyệt."); return go(c.intake, { tab: "tep" });
  }

  // ---------- Ô tìm ở trang Đơn hàng ----------
  /** Dán cả tin hay dán ảnh vào ô tìm thì tìm theo nội dung; gõ vài chữ thì ô tìm vẫn lọc như cũ. */
  function search(input, el) {
    let what = null, got = null, n = 0;
    const run = async w => { what = w; const my = ++n; el.hidden = false; el.innerHTML = `<div class="head"><h2>Tìm theo ${w.file ? "ảnh, tệp" : "tin"} vừa dán</h2><button type="button" class="btn btn-outline btn-sm" data-act="sddong">Đóng</button></div><div class="sd-k"></div>`; got = await find($(".sd-k", el), w, () => my === n && el.isConnected && !el.hidden); };
    input.addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])][0], t = e.clipboardData?.getData("text") || ""; if (f) { e.preventDefault(); run({ file: f }); } else if (isPost(t)) { e.preventDefault(); run({ text: t }); } });
    act(el, { ...acts(() => (got ? all(got) : [])), sddong: () => { n++; el.hidden = true; el.innerHTML = ""; }, sdtao: () => create(what) }); return { pick: () => pickFile(f => run({ file: f })) };
  }

  // ---------- Trợ lý ----------
  /** Ảnh, tệp dán vào khung trợ lý: tìm đơn đang có trước, chưa có thì mới bấm để đọc thành đơn mới. make(tệp): đường cũ, tạo đơn. */
  async function chat(files, add, make) {
    for (const file of files.slice(0, 5)) {
      add("me", esc(file.name || "Ảnh vừa dán")); const w = add("ai", ""), box = document.createElement("div"); w.append(box); const r = await find(box, { file }, () => w.isConnected), down = () => { w.parentElement.scrollTop = w.offsetTop - 60; };
      if (!w.isConnected) return; if (r) act(w, { ...acts(() => all(r)), sdtao: (_d, b) => { b.remove(); return make([file]); } }); else if (may("orders.create")) { w.insertAdjacentHTML("beforeend", '<div class="row sd-e"><button type="button" class="btn btn-outline btn-sm" data-act="sdtao">Đọc thành đơn mới</button></div>'); act(w, { sdtao: (_d, b) => { b.remove(); return make([file]); } }); } down();
    }
  }
  /** Câu trả lời của trợ lý có kèm đơn tìm được: vẽ đủ tình trạng, người phụ trách. */
  const reply = (el, orders) => { const l = orders.filter(o => o.owner_name !== undefined && o.market); if (!l.length) return false; const d = document.createElement("div"); d.innerHTML = list(l); el.append(d); act(d, acts(() => l)); return true; };

  // ---------- Trong màn hình đơn: căn cứ từng ô ----------
  const SURE = { chac: "Có trong tin", suy: "Web suy ra", xem: "Nên xem lại", khong: "Không thấy trong tin", nguoi: "Người sửa" };
  let kept = { key: "", proof: null };
  const evidence = f => (f.sure === "nguoi" ? `${esc(f.by)} sửa ${esc(when(f.at))}${f.was !== null && f.was !== undefined ? `. Lúc đầu web đọc: ${esc(show(f.k, f.was))}` : ""}` : `${f.why ? esc(f.why) : ""}${f.line ? `<q>${esc(f.line)}</q>` : ""}${f.also ? `<q>${esc(f.also)}</q>` : ""}${f.file ? `<small>Tệp ${esc(f.file)}</small>` : ""}`);
  const line = (o, f) => `<li class="cu-${f.sure}"><div><button type="button" class="link" data-od="goto" data-f="${f.k}">${esc(name(f.k))}</button><b>${esc(show(f.k, o[f.k]))}</b><em>${SURE[f.sure]}</em></div><p>${evidence(f)}</p></li>`;
  function proofBox(o, p, edit) {
    const look = p.fields.filter(f => ["xem", "khong"].includes(f.sure)), rest = p.fields.filter(f => !look.includes(f)), n = k => p.fields.filter(f => f.sure === k).length;
    const off = p.clashes.length ? `<div class="cu-l"><p><strong>Chữ và ảnh ghi khác nhau</strong></p>${p.clashes.map(c => `<div class="cu-2"><p><b>${esc(name(c.k))}</b>: đơn đang ghi <strong>${esc(show(c.k, c.mine))}</strong>, tệp ${esc(c.file)} ghi <strong>${esc(show(c.k, c.theirs))}</strong></p>${c.line ? `<q>${esc(c.line)}</q>` : ""}${edit ? `<div class="row"><button type="button" class="btn btn-outline btn-sm" data-act="cugiu" data-id="${c.id}">Giữ ${esc(show(c.k, c.mine))}</button><button type="button" class="btn btn-brand btn-sm" data-act="culay" data-k="${esc(c.k)}" data-id="${c.id}">Lấy ${esc(show(c.k, c.theirs))}</button></div>` : ""}</div>`).join("")}</div>` : "";
    return `<h3>Căn cứ từng ô</h3>${off}${p.manual ? `<p class="muted">Đơn nhập tay${p.by ? `, ${esc(p.by)} nhập` : ""}. Không có tin gốc để đối chiếu.</p>` : `<ul class="cu-t"><li><b>Nguồn tin</b><span>${esc(p.trust.text)}</span></li><li><b>Web đọc</b><span>${nf(n("chac"))} ô có trong tin${n("suy") ? `, ${nf(n("suy"))} ô web suy ra` : ""}${n("nguoi") ? `, ${nf(n("nguoi"))} ô người đã sửa` : ""}, <strong>${look.length ? `${nf(look.length)} ô nên xem lại` : "không ô nào phải xem lại"}</strong></span></li><li><b>Người duyệt</b><span>${p.seen.by ? `${esc(p.seen.by)}, ${esc(when(p.seen.at))}` : p.seen.auto ? "Web tự đăng, chưa có người xem" : "Chưa có"}</span></li></ul>
      ${look.length ? `<ul class="cu">${look.map(f => line(o, f)).join("")}</ul>` : ""}${rest.length ? `<details><summary>Xem căn cứ của ${nf(rest.length)} ô còn lại</summary><ul class="cu">${rest.map(f => line(o, f)).join("")}</ul></details>` : ""}`}${edit ? '<button type="button" class="btn btn-outline btn-sm cu-so" data-act="cuso">So một tệp với đơn này</button>' : ""}`;
  }

  // ---------- Lịch sử đơn ----------
  const change = c => `<li><b>${esc(name(c.k))}</b>: ${esc(show(c.k, c.from, c.from_text))} <span aria-label="thành">→</span> ${esc(show(c.k, c.to, c.to_text))}</li>`;
  const step = v => `<li><div class="ls-h"><strong>${v.first ? "Bản đọc đầu tiên" : `Lần ${nf(v.no - 1)}`}</strong><span class="muted">${esc(when(v.at))}, ${esc(v.by)}</span></div><p>${esc(v.action)}${v.note ? `: ${esc(v.note)}` : ""}</p>${v.changes.length ? `<ul>${v.changes.map(change).join("")}</ul>` : ""}${v.first && v.rebuilt ? '<p class="muted">Dựng lại từ nhật ký cũ, có thể thiếu vài chi tiết.</p>' : ""}<button type="button" class="link" data-act="lsxem" data-no="${v.no}">Xem ${v.first ? "bản này" : "đơn lúc đó"}</button></li>`;
  async function look(o, no) {
    const v = await api("GET", `${base()}/orders/${o.id}/history/${no}`), rows = Object.entries(v.values).filter(([k]) => !["salary_assumed", "currency"].includes(k));
    dialog({ title: v.no === 1 ? "Bản đọc đầu tiên" : `Đơn sau lần ${nf(v.no - 1)}`, body: `<p class="muted" style="margin:0 0 8px;">${esc(when(v.at))}, ${esc(v.by)}: ${esc(v.action)}. Chỉ để xem, đơn hiện tại không đổi.</p><table class="t cmp"><tbody>${rows.map(([k, x]) => `<tr><td>${esc(name(k))}</td><td>${esc(show(k, x, k === "officer_id" ? v.officer_name : undefined))}</td></tr>`).join("")}</tbody></table>`, foot: '<button type="button" class="btn btn-brand" data-close>Đóng</button>' });
  }

  /** Chỗ trống trong cột tin gốc của màn hình đơn. Đơn mới chưa lưu, đơn đang bị che nguồn thì không có. */
  const place = o => (o.source_hidden ? "" : '<section class="card sd-can" hidden></section><details class="card sd-su"><summary>Lịch sử đơn</summary><div><p class="muted">Đang tải...</p></div></details>');
  /** hook: { edit: được sửa đơn không, fill(ô và giá trị): điền vào các ô đang mở, chưa lưu }. */
  function sheet(box, o, hook) {
    const el = $(".sd-can", box), su = $(".sd-su", box); if (!el || !su) return; const key = `${T.side()}${o.id}`, draw = p => { kept = { key, proof: p }; if (!el.isConnected) return; el.hidden = !(p.manual ? p.clashes.length || hook.edit : true); el.innerHTML = proofBox(o, p, hook.edit); }; if (kept.key === key && kept.proof) draw(kept.proof);
    api("GET", `${base()}/orders/${o.id}/proof`).then(draw).catch(() => { /* mở lại đơn là tải lại */ });
    act(el, { cugiu: async d => { draw(await api("POST", `${base()}/orders/${o.id}/clashes/${d.id}`, { choice: "keep" })); toast("Đã giữ số đang có trong đơn."); }, culay: d => { const c = kept.proof.clashes.find(x => x.id === Number(d.id)); hook.fill({ [d.k]: c.theirs }); toast("Đã điền số trong tệp. Xem lại rồi bấm Lưu."); }, cuso: () => compare(o, hook) });
    let told = false; su.ontoggle = async () => { if (!su.open || told) return; told = true; try { const r = await api("GET", `${base()}/orders/${o.id}/history`); $("div", su).innerHTML = r.versions.length ? `<p class="muted">Mỗi lần sửa được giữ lại, không ai xóa được.</p><ol class="ls">${r.versions.map(step).join("")}</ol>` : '<p class="muted">Chưa có lần sửa nào.</p>'; } catch (err) { told = false; $("div", su).innerHTML = `<p class="err">${esc(err.message)}</p>`; } };
    act(su, { lsxem: d => look(o, d.no) });
  }

  // ---------- So một tệp với đơn ----------
  const SAID = { khac: "Khác nhau", moi: "Đơn đang trống", giong: "Giống nhau" };
  function compare(o, hook) {
    const d = dialog({ title: `So một tệp với đơn ${o.code}`, body: '<div class="sx-t"><p style="margin:0 0 10px;">Chọn ảnh, PDF, Word hay Excel. Web đọc rồi đặt cạnh đơn, bấm ô nào thì ô đó mới đổi. Web không lưu tệp này.</p><button type="button" class="btn btn-brand" data-act="sochon">Chọn tệp</button><div class="sx-k" aria-live="polite"></div></div>', foot: '<button type="button" class="btn btn-outline" data-close>Đóng</button>' }), el = $(".sx-t", d), out = $(".sx-k", d); let r = null;
    const row = f => `<li class="sx-${f.state}" data-k="${esc(f.k)}"><b>${esc(name(f.k))}</b><div><span>Đơn: ${esc(show(f.k, f.mine))}</span><span>Tệp: <strong>${esc(show(f.k, f.theirs))}</strong>${f.sure === "xem" ? ' <em>nên so với ảnh</em>' : ""}</span>${f.line ? `<q>${esc(f.line)}</q>` : ""}</div>${f.state === "giong" ? "" : `<button type="button" class="btn btn-outline btn-sm" data-act="solay" data-k="${esc(f.k)}">Lấy theo tệp</button>`}</li>`;
    const run = async file => {
      out.innerHTML = '<p class="sd-s">Đang gửi tệp...</p>';
      try { r = await read(file, { mode: "compare", order: o.id }, t => { out.innerHTML = `<p class="sd-s" role="status">${esc(t)}</p>`; }, () => out.isConnected); if (!r) return; } catch (err) { out.innerHTML = `<div class="err" role="alert">${esc(err.message)}</div>`; return; }
      const same = r.fields.filter(f => f.state === "giong"), diff = r.fields.filter(f => f.state !== "giong"); if (r.note) { out.innerHTML = `<p class="sd-s">${esc(r.note)}</p>`; return; }
      out.innerHTML = `<p class="sd-s"><strong>Giống ${nf(r.score)}%.</strong> ${r.score < 60 ? "Tệp này có vẻ là của đơn khác, xem kỹ trước khi lấy. " : ""}${diff.length ? `${nf(diff.length)} ô khác hoặc đơn đang trống.` : "Mọi ô web đọc được đều giống đơn."}${r.many > 1 ? ` Tệp có ${nf(r.many)} đơn, đây là đơn gần nhất.` : ""} <span class="muted">Đọc mất ${secs(r.ms)}.</span></p>${diff.length ? `<ul class="sx">${["khac", "moi"].filter(s => diff.some(f => f.state === s)).map(s => `<li class="sx-h">${SAID[s]}</li>${diff.filter(f => f.state === s).map(row).join("")}`).join("")}</ul>` : ""}${same.length ? `<details><summary>${nf(same.length)} ô giống nhau</summary><ul class="sx">${same.map(row).join("")}</ul></details>` : ""}`;
    };
    act(el, { sochon: () => pickFile(run), solay: (x, b) => { const f = r.fields.find(y => y.k === x.k); hook.fill({ [f.k]: f.theirs }); b.replaceWith(Object.assign(document.createElement("span"), { className: "sx-ok", textContent: "Đã điền, chưa lưu" })); } });
    for (const k of ["dragover", "drop"]) d.addEventListener(k, e => { if (!el.isConnected) return; e.preventDefault(); if (k === "drop" && e.dataTransfer.files[0]) run(e.dataTransfer.files[0]); }); el.addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])][0]; if (f) { e.preventDefault(); e.stopPropagation(); run(f); } });
  }

  // ---------- Đơn trùng: loại, lý do, đã xử lý gần đây ----------
  const kind = p => (p && p.kind ? `<p class="lo-k"><b class="lo-${p.kind.kind}">${esc(p.kind.name)}</b> <span class="muted">${esc(p.kind.say)}${p.kind.changed.length ? ` Khác: ${esc(p.kind.changed.join(", "))}.` : ""}</span></p>` : "");
  const why = p => (p && p.kind ? '<div class="f lo-w"><label for="lo-w">Lý do (không bắt buộc)</label><input class="input" id="lo-w" name="reason" maxlength="200" placeholder="Ví dụ: nhà máy đăng lại, tăng số lượng"></div>' : "");
  /** Cùng một đơn vừa đổi số liệu: đưa số mới vào đơn cũ để người dùng xem rồi lưu, thay vì có hai đơn. Chỉ khi thấy đủ cả hai đơn. */
  const KEY = { dai_loan: ["total_slots", "gender", "age_min", "age_max", "base_salary_ntd", "deadline", "interview_date"], chau_au: ["total_slots", "gender", "age_min", "age_max", "salary_min", "salary_max", "deadline", "interview_date"] };
  const newer = p => { const a = p.mine.order, b = p.old.order; return a && b ? Object.fromEntries(KEY[T.side()].filter(k => a[k] !== null && a[k] !== undefined && a[k] !== "" && !(k === "base_salary_ntd" && a.salary_assumed) && String(a[k]) !== String(b[k] ?? "")).map(k => [k, a[k]])) : {}; };
  const canUpdate = p => !!p && !p.locked && !!p.kind && p.kind.kind === "phien_ban" && p.old.status !== "archived" && Object.keys(newer(p)).length > 0 && (may(p.old.status === "pending" ? "orders.edit_unpublished" : "orders.edit_published") || p.old.order.officer_id === T.me().id);
  const update = (p, done) => T.DON.open(p.old.id, { fill: newer(p), done });
  async function doneBox(el, ok) {
    const r = await api("GET", `${cfg().api}/duplicates/done`).catch(() => null); if (!r || !ok() || !el.isConnected) return; el.classList.toggle("hidden", !r.items.length);
    const link = x => (x ? `<button type="button" class="link" data-act="open" data-id="${x.id}">${esc(x.code)}</button>` : "tin trong nhóm");
    el.innerHTML = r.items.length ? `<details><summary>Đơn trùng đã xử lý trong 30 ngày (${nf(r.items.length)})</summary><ul class="lo-l">${r.items.map(x => `<li><strong>${esc(x.action)}</strong> <span class="muted">${esc(x.by)}, ${esc(when(x.at))}</span><br>${esc(x.title)}: ${link(x.order)} và ${link(x.other)}, giống ${nf(x.score)}%${x.kind ? `, ${esc(x.kind.toLowerCase())}` : ""}${x.reason ? `<br><span class="muted">Lý do: ${esc(x.reason)}</span>` : ""}</li>`).join("")}</ul></details>` : "";
  }

  // ---------- Trang Tìm đơn, khớp hồ sơ ----------
  let tab = "tim";
  async function page(m, arg, ok) {
    if (arg && arg.tab) tab = arg.tab; m.innerHTML = `<div class="head"><h1>Tìm đơn, khớp hồ sơ</h1></div><div class="big-tabs" role="tablist">${[["tim", "Tìm đơn"], ["hoso", "Khớp hồ sơ"]].map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-act="tab" data-t="${k}">${l}</button>`).join("")}</div><div id="sd-p"></div>`;
    const turn = { tab: d => go("tracuu", { tab: d.t }) }; return tab === "hoso" ? people(m, turn, ok) : finder(m, turn, ok);
  }
  const drop = (t, more) => `<div class="tha sd-th" id="tha"><strong>${t}</strong><button type="button" class="btn btn-outline" data-act="chon">Chọn ảnh, tệp</button><p>${more}</p></div>`;
  /** Kéo thả, dán tệp vào trang. */
  function catches(m, take) {
    const z = $("#tha"); for (const k of ["dragover", "dragleave", "drop"]) z.addEventListener(k, e => { e.preventDefault(); z.classList.toggle("on", k === "dragover"); if (k === "drop" && e.dataTransfer.files[0]) take(e.dataTransfer.files[0]); });
    const paste = e => { if (!z.isConnected) return document.removeEventListener("paste", paste); const f = [...(e.clipboardData?.files || [])][0]; if (!f || $("#dlg").open || T.DON.busy()) return; e.preventDefault(); take(f); }; document.addEventListener("paste", paste);
  }
  function finder(m, turn) {
    $("#sd-p").innerHTML = `<section class="panel"><p style="margin:0 0 12px;">Dán tin hoặc đưa ảnh, tệp vào để biết đơn đã có trên web chưa, ở tình trạng nào, ai phụ trách. Web chỉ tìm, không tạo đơn.</p><div class="f"><label for="sd-x">Tin tuyển dụng, hoặc link đơn</label><textarea class="textarea" id="sd-x" rows="5" maxlength="20000" placeholder="Dán cả tin vào đây"></textarea></div><button type="button" class="btn btn-brand" data-act="timchu" style="margin-top:10px;">Tìm đơn</button>${drop("Hoặc kéo ảnh, Word, PDF, Excel vào đây", "Dán ảnh vừa chụp cũng được. Đọc xong web bỏ tệp, không lưu.")}</section><section class="panel hidden" id="sd-o" aria-live="polite"></section>`;
    let what = null, got = null, n = 0; const out = $("#sd-o"), run = async w => { what = w; const my = ++n; out.classList.remove("hidden"); out.scrollIntoView({ block: "nearest" }); got = await find(out, w, () => my === n && out.isConnected); }; catches(m, f => run({ file: f }));
    act(m, { ...turn, ...acts(() => (got ? all(got) : [])), sdtao: () => create(what), chon: () => pickFile(f => run({ file: f })), timchu: () => { const t = $("#sd-x").value.trim(); if (t.length < 8) throw new Error("Hãy dán nội dung tin hoặc link đơn."); return run({ text: t }); } });
  }

  const trades = () => (T.side() === "chau_au" ? T.meta().eu.INDUSTRIES : T.meta().industries);
  function people(m, turn) {
    const box = (n, l, more = "") => `<div class="f half"><label for="hs-${n}">${l}</label><input class="input" id="hs-${n}" name="${n}" inputmode="numeric" ${more}></div>`;
    $("#sd-p").innerHTML = `<section class="panel"><p style="margin:0 0 12px;">Đưa CV (Word, PDF, ảnh) vào, web đọc tuổi, giới tính, chiều cao, nghề rồi tìm đơn đang tuyển hợp với người đó. Xem lại các ô trước khi bấm tìm. <strong>Web không lưu hồ sơ.</strong></p>${drop("Kéo hồ sơ vào đây", "Hoặc bỏ qua, điền tay các ô bên dưới.")}<div id="hs-s" aria-live="polite"></div>
      <form id="hs" class="form" style="margin-top:14px;" novalidate>${box("age", "Tuổi")}<div class="f half"><label for="hs-gender">Giới tính</label><select class="select" id="hs-gender" name="gender">${opt("", "Chưa rõ", "")}${opt("Nam", "Nam", "")}${opt("Nữ", "Nữ", "")}</select></div>${box("height", "Chiều cao (cm)")}${box("weight", "Cân nặng (kg)")}<div class="f"><label for="hs-trade">Ngành muốn làm</label><select class="select" id="hs-trade" name="trade">${opt("", "Ngành nào cũng được", "")}${trades().map(x => opt(x, x, "")).join("")}</select></div><div class="f"><label for="hs-work">Việc đã làm, muốn làm</label><input class="input" id="hs-work" name="work" maxlength="200" placeholder="Ví dụ: hàn MIG, may công nghiệp"></div>${box("years", "Số năm kinh nghiệm")}
      <div class="wide hs-c"><label class="check"><input type="checkbox" name="returnee"> <span>Đã từng đi nước ngoài làm việc</span></label><label class="check"><input type="checkbox" name="tattoo"> <span>Có hình xăm</span></label><label class="check"><input type="checkbox" name="couple"> <span>Đi cùng vợ hoặc chồng</span></label></div><div class="wide"><button class="btn btn-brand">Tìm đơn hợp</button></div></form></section><section class="panel hidden" id="hs-o" aria-live="polite"></section>`;
    const f = $("#hs"), say2 = $("#hs-s"), out = $("#hs-o"); let n = 0;
    const put = p => { for (const k of ["age", "height", "weight", "years", "gender"]) f.elements[k].value = p[k] ?? ""; const t = (p.trades || {})[T.side()] || []; f.elements.trade.value = t[0] && trades().includes(t[0]) ? t[0] : ""; f.elements.work.value = ""; f.elements.returnee.checked = !!p.returnee; f.elements.tattoo.checked = !!p.tattoo; f.elements.couple.checked = false; };
    const take = async file => { const my = ++n; try { const r = await read(file, { mode: "cv" }, t => { if (my === n) say2.innerHTML = `<p class="sd-s" role="status">${esc(t)}</p>`; }, () => my === n && say2.isConnected); if (!r) return; put(r.profile); const no = r.profile.missing || []; say2.innerHTML = `<p class="sd-s"><strong>Đã đọc xong, mất ${secs(r.ms)}.</strong> ${no.length ? `Hồ sơ không ghi: ${esc(no.join(", "))}.` : ""} Xem lại các ô rồi bấm Tìm đơn hợp. Web đã bỏ hồ sơ này.</p>`; } catch (err) { if (my === n) say2.innerHTML = `<div class="err" role="alert">${esc(err.message)}</div>`; } }; catches(m, take);
    const chips = (l, cls) => l.map(x => `<span class="hs-i ${cls}">${esc(x)}</span>`).join(""), row = x => `<li class="sd-r"><strong>${esc(x.code)} – ${esc(x.title)}</strong><span class="muted">${esc([x.place, x.pay].filter(Boolean).join(" • "))}</span><div class="hs-l">${chips(x.no, "no")}${chips(x.ok, "ok")}${chips(x.ask, "ask")}</div><b class="sd-w${x.owner_name ? "" : " khong"}">${x.owner_name ? `Phụ trách: ${esc(x.owner_name)}` : "Chưa giao cho ai"}</b><div class="row"><button type="button" class="btn btn-outline btn-sm" data-act="sdmo" data-m="${x.market}" data-id="${x.id}">Mở đơn</button></div></li>`;
    m.onsubmit = async e => {
      if (e.target !== f) return; e.preventDefault(); const p = {}; for (const x of f.elements) if (x.name) p[x.name] = x.type === "checkbox" ? x.checked : x.inputMode === "numeric" ? (x.value.trim() ? Number(x.value.replace(/\D/g, "")) : null) : x.value.trim();
      try { const r = await api("POST", `${base()}/match`, p); out.classList.remove("hidden"); out.innerHTML = `<h2>${r.total ? `${nf(r.total)} đơn hợp` : "Chưa có đơn nào hợp hẳn"}</h2><p class="muted">Đã xem ${nf(r.checked)} đơn đang tuyển. Màu vàng là điều hồ sơ hoặc đơn chưa ghi, phải hỏi thêm.</p>${r.fit.length ? `<ul class="sd-l">${r.fit.map(row).join("")}</ul>` : ""}${r.total > r.fit.length ? `<p class="muted">Đang hiện ${nf(r.fit.length)} đơn hợp nhất.</p>` : ""}${r.near.length ? `<details ${r.total ? "" : "open"}><summary>${nf(r.near.length)} đơn chỉ vướng một điều kiện</summary><ul class="sd-l">${r.near.map(row).join("")}</ul></details>` : ""}`; out.scrollIntoView({ block: "start" }); } catch (err) { toast(err.message); }
    };
    act(m, { ...turn, ...acts(() => []), chon: () => pickFile(take) });
  }

  /** Cho ô tìm trên cùng (bo-cuc.js): chọn ảnh, tìm, và các nút của kết quả. */
  const foundActs = (got, what) => ({ ...acts(() => (got() ? all(got()) : [])), sdtao: () => create(what()) });
  return { pick: done => pickFile(done), find, foundActs, place, sheet, known, open: x => across(x.market, () => T.DON.open(x.id)), search, chat, reply, list, kind, why, canUpdate, update, doneBox, page };
};
