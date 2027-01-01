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
  const I = { back: icon('<path d="M15 5l-7 7 7 7"/>', 22), next: icon('<path d="M9 5l7 7-7 7"/>', 22), more: icon('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>', 20), person: icon('<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/>', 15), fee: icon('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>', 15), pic: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5.5-5 3.5 3 3-2.5 4.5 4"/>', 15) };
  const ago = iso => { if (!iso) return ""; const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 1 ? "vừa xong" : m < 60 ? `${m} phút trước` : m < 1440 ? `${Math.round(m / 60)} giờ trước` : m < 10080 ? `${Math.round(m / 1440)} ngày trước` : when(iso).split(" ").pop(); };
  const SUPPLIER = { company: "Công ty", other: "Đơn vị khác" };
  const officers = () => T.officers(), who = u => (u.phone ? `${u.name} – ${u.phone}` : u.name);
  /** Khóa nguồn đơn theo cán bộ, chỉ web hai tab có: { on: đang bật, open: người này xem được mọi nguồn }. Web chính trả null, mọi thứ như cũ. */
  const lock = () => T.meta().lock || null, mineId = o => o.officer_id === T.me().id;
  /** Ai đổi được người phụ trách: đơn của mình thì chuyển đi được; đơn khác thì cần quyền chia đơn. Không tự nhận đơn về mình. Máy chủ kiểm tra lại. */
  const canGive = o => !lock() || mineId(o) || may("orders.edit_published"), givable = o => officers().filter(u => !lock() || u.id !== T.me().id || mineId(o) || (may("groups.manage") && lock().open));
  const own = o => !may(o.status === "pending" ? "orders.edit_unpublished" : "orders.edit_published") && may("orders.edit_own") && o.officer_id === T.me().id;
  const canEdit = o => o.status !== "archived" && !o.not_mine && (may(o.status === "pending" ? "orders.edit_unpublished" : "orders.edit_published") || own(o));
  /** Chỉ web hai tab: đơn nước khác nằm ở tab Đài Loan (o.abroad là tên nước), đơn Đài Loan nằm ở bên Châu Âu (o.home). Máy chủ không cho đăng ở đó (server/abroad.js), phải đưa sang đúng bên. */
  const astray = o => !!(o.abroad || o.home), reach = s => !!T.sides && T.sides().some(x => x[0] === s), EU_NAME = "Châu Âu, nước khác", MOVE = `Chuyển sang bên ${EU_NAME}`;
  /** Cán bộ bên này đang đứng ở bên kia: chỉ thấy, chỉ làm với đơn của chính mình (server/both-sides.js). */
  const away = () => !!T.visiting && T.visiting(), GAPS = () => ({ ...T.gaps, abroad: "Đơn nước khác" });
  /** Người đang phụ trách mà không có trong danh sách chọn, như cán bộ bên kia sang đăng đơn: vẫn phải hiện đúng tên, không thì bấm Lưu là mất người phụ trách. */
  const withNow = (o, list) => (!o.officer_id || !o.officer_name || list.some(u => u.id === o.officer_id) ? list : [{ id: o.officer_id, name: o.officer_name }, ...list]);
  /** Đăng được đơn này không. can_post: đơn do chính người này phụ trách, máy chủ cho tự đăng (chỉ web hai tab). selfPost: người chỉ tự đăng đơn của mình, không duyệt đơn của ai khác. */
  const posts = o => !astray(o) && (may("orders.publish") || !!o.can_post), selfPost = () => !may("orders.publish") && may("orders.publish_own");
  const label = o => (o.status === "closed" && !o.closed_reason ? "Đã tuyển xong" : "");
  /** Bên có mục Đã tuyển xong riêng (cfg.filled): quản lý, biên tập gỡ mọi đơn; nhân viên tuyển dụng gỡ đơn mình phụ trách. Máy chủ kiểm tra lại. */
  const isFilled = o => !!here().filled && o.status === "closed" && !o.closed_reason, canFill = o => !!here().filled && (o.status === "published" || (o.status === "closed" && !!o.closed_reason)) && (may("orders.publish") || (may("orders.fill") && o.officer_id === T.me().id));
  /** Người phụ trách để hiện cho cán bộ: đơn của người khác khi khóa nguồn thì máy chủ cho biết cả người phụ trách qua nhóm Zalo (owner_name, chỉ web hai tab). */
  const keeper = o => o.officer_name || o.owner_name || "";
  const doneBy = o => (o.filled ? `Tuyển xong ${when(o.filled.at)}, ${o.filled.by}` : `Tuyển xong ${when(o.updated_at)}`);
  const day = d => (d ? d.split("-").reverse().join("/") : ""), plainNum = v => { const d = String(v ?? "").replace(/\D/g, ""); return d ? Number(d) : null; };

  // ---------- Việc làm với một đơn ----------
  const DONE = { publish: "Đã đăng đơn lên web.", close: "Đã đánh dấu tuyển xong.", restore: "Đã khôi phục vào Chờ duyệt.", archive: "Đã lưu trữ." };
  /** Những việc ít dùng, gom vào một nút để danh sách và màn hình đơn khỏi rối. */
  const items = o => { const c = here(), pub = may("orders.publish"), again = o.status === "closed" && posts(o), arch = may("orders.archive"); return [
    (c.filled ? canFill(o) : o.status === "published" && pub) && ["close", c.filled ? "Đã tuyển xong, gỡ khỏi web" : "Đã tuyển xong, ngừng nhận"], again && ["publish", "Đăng lại lên web"], o.abroad && canEdit(o) && reach("chau_au") && ["cross", MOVE], ...(c.more ? c.more(o) : []),
    o.status === "published" && ["view", "Xem như khách"], T.BD && o.status === "published" && ["posts", "Bài đăng, ảnh giới thiệu"], may("orders.create") && ["clone", "Chép thành đơn mới"], o.status === "archived" && arch && ["restore", "Khôi phục vào Chờ duyệt"], o.status !== "archived" && arch && ["archive", "Lưu trữ đơn này"]
  ].filter(Boolean); };
  function menu(o, after) {
    const d = dialog({ title: o.title, small: true, body: `<div class="menu">${items(o).map(([k, l]) => `<button type="button" data-k="${k}">${esc(l)}</button>`).join("")}</div>` });
    $("form", d).onclick = e => { const b = e.target.closest("[data-k]"); if (!b) return; d.close(); Promise.resolve(run(o, b.dataset.k, after)).catch(err => toast(err.message)); };
  }
  const closing = () => `Khách không còn thấy đơn trên web, thông tin vẫn giữ nguyên trong mục Đã tuyển xong. ${may("orders.publish") ? "Cần tuyển thêm thì đăng lại từ mục đó." : "Cần tuyển thêm thì nhờ quản lý hoặc biên tập đăng lại."}`;
  /** Đăng lại đơn hết hạn mà trên web đang có đơn giống: đặt hai đơn cạnh nhau, xem rồi mới đăng. */
  const lai = async (c, o, err, done) => T.SO.draft((await api("GET", `${c.api}/orders/${o.id}`)).order, err.data.order_id, err.data.score, "Vẫn đăng đơn này", async () => { await api("POST", `${c.api}/orders/${o.id}/publish`, { compared: true }); toast(DONE.publish); await done(); }, "Đơn đăng lại");
  /** after(việc vừa làm) được gọi khi trạng thái đơn đã đổi. */
  async function run(o, k, after = () => {}) {
    const c = here();
    if (k === "view") return void window.open(c.guest(o), "_blank", "noopener"); if (k === "posts") return T.BD.open(o); if (k === "clone") return clone(o.id); if (k === "cross") return cross([o], after); if (c.runs && c.runs[k]) return c.runs[k](o);
    const send = async () => {
      try { await api("POST", `${c.api}/orders/${o.id}/${k}`); } catch (err) { if (!T.SO.near(err)) throw err; if (o.status === "closed") return lai(c, o, err, () => after("publish")); return T.SO.open(`o${o.id}`, (how, x) => (how === "edit" ? open(x.id, { done: after }) : after(how === "keep" ? "archive" : "publish"))); }
      toast(k === "close" && c.filled ? "Đã gỡ khỏi web. Đơn nằm ở mục Đã tuyển xong." : DONE[k]); await after(k);
    };
    if (k === "close" && c.filled) return void confirmBox("Đơn này đã tuyển xong?", `${o.title}. ${closing()}`, "Đã tuyển xong", send);
    if (k === "archive") return void confirmBox("Lưu trữ đơn này?", "Đơn rời khỏi web, khôi phục lại được trong mục Lưu trữ.", "Lưu trữ", send); return send();
  }
  /** Chuyển đơn nước khác từ tab Đài Loan sang bên Châu Âu, chỉ web hai tab (server/side-move.js). Chuyển một đơn thì mở luôn đơn đó ở bên kia để đăng; stay: đang duyệt lần lượt, chuyển xong thì làm tiếp đơn kế. */
  function cross(list, after = () => {}, stay = false) {
    const n = list.length, one = n === 1;
    confirmBox(`Chuyển ${one ? "đơn này" : `${nf(n)} đơn`} sang bên ${EU_NAME}?`, `Ở bên đó đơn nằm ở Chờ duyệt, người phụ trách giữ nguyên.${list.some(o => o.status === "published") ? " Đơn đang đăng tạm rời web tới khi đăng lại ở bên đó." : ""} Bản ở tab Đài Loan vào Lưu trữ, không xóa gì.`, "Chuyển", async () => {
      if (cur && !cur.locked && dirty()) await store(); const x = await api("POST", `${here().api}/orders/move`, { ids: list.map(o => o.id) }); if (one && x.failed.length) throw new Error(x.failed[0].reason);
      const got = x.moved.flatMap(m => m.items), fresh = got.filter(i => i.result === "pending");
      if (one && !stay && fresh.length === 1) { $("#dlg").close(); hide({ nav: true }); await T.setSide("chau_au", () => "euorders", { ...NO_FILTER, status: "pending" }); toast("Đã chuyển. Xem lại từng ô rồi đăng."); await open(fresh[0].order_id); return; }
      await after(); if (x.failed.length) { failed(`Đã chuyển ${x.ok} đơn, ${x.failed.length} đơn chưa chuyển được`, x.failed); return false; }
      toast(one && !fresh.length && got.length ? `Bên ${EU_NAME} đã có đơn này rồi (${got.map(i => i.code).join(", ")}). Bản ở đây đã vào Lưu trữ.` : `Đã chuyển ${x.ok} đơn sang bên ${EU_NAME}, đang nằm ở Chờ duyệt.`);
    });
  }
  /** Sửa nhanh một ô của một hay nhiều đơn mà không phải mở từng đơn. list: các đơn, chỉ cần id và giá trị đang có. */
  function quick(kind, list, after) {
    const c = here(), many = list.length > 1, o = many ? {} : list[0], hints = T.meta()[c.hints] || { names: [], officers: [] }, n = many ? ` cho ${list.length} đơn` : "", keep = many ? '<p class="muted" style="margin:0;">Ô để trống thì giữ nguyên như cũ.</p>' : "";
    const text = (k, l, ph, hintsOf) => `<div class="f"><label for="q-${k}">${l}</label><input class="input" id="q-${k}" name="${k}" value="${esc(o[k])}" placeholder="${esc(ph)}"${hintsOf ? ` list="ql-${k}" autocomplete="off"` : ""}>${hintsOf ? `<datalist id="ql-${k}">${hintsOf.map(x => `<option value="${esc(x)}"></option>`).join("")}</datalist>` : ""}</div>`;
    const pick = (k, l, first, rows) => `<div class="f"><label for="q-${k}">${l}</label><select class="select" id="q-${k}" name="${k}">${many ? '<option value="-">Chọn...</option>' : ""}${opt("", first, many ? "-" : o[k])}${rows.map(([v, x]) => opt(v, x, many ? "-" : o[k])).join("")}</select></div>`;
    const K = {
      officer: [`Giao cán bộ phụ trách${n}`, () => `${pick("officer_id", "Cán bộ phụ trách", "Không giao ai, khách gọi hotline", withNow(o, givable(o)).map(u => [u.id, who(u)]))}<p class="muted" style="margin:0;">Khách thấy tên người này trên đơn, bấm Liên hệ mới ra số.</p>`],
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
  const feeCell = o => (o.source_hidden && !o.fee_text ? "<em>Không xem được</em>" : o.fee_internal || o.fee_text ? `${o.fee_internal ? `<b>${esc(o.fee_internal)}</b>` : ""}${o.fee_text ? `<span>${o.fee_hidden ? "Mã phí, khách không thấy: " : "Khách: "}${esc(o.fee_text)}</span>` : ""}` : o.fee_plan_id ? "<b>Theo quy trình phí</b>" : '<em>Chưa ghi phí</em>');
  /** pick: có ô chọn nhiều đơn. mixed: danh sách lẫn nhiều trạng thái nên phải ghi rõ từng đơn. */
  function row(o, { pick = false, picked = false, mixed = false } = {}) {
    const s = o.origin, edit = canEdit(o), swap = edit && !own(o) && canGive(o) && !away(), pub = posts(o), c = here(), lack = o.abroad ? `<span class="dr-m">Đơn đi ${esc(o.abroad)}, không đăng được ở tab Đài Loan</span>` : o.home ? '<span class="dr-m">Đơn Đài Loan, không đăng được ở bên này</span>' : o.missing.length ? `<span class="dr-m">Thiếu: ${esc(o.missing.join(", ").toLowerCase())}</span>` : o.similar && o.status === "pending" ? `<span class="dr-m">Giống ${o.similar.score ? `${o.similar.score}% ` : ""}đơn ${esc(o.similar.code)}</span>` : "";
    const why = o.status === "closed" && o.closed_reason ? (o.closed_reason === "old" ? "Tự hết hạn vì đăng đã lâu" : "Quá hạn nộp hồ sơ") : isFilled(o) ? doneBy(o) : o.status === "archived" ? o.archived_reason : "";
    const pics = o.n_files ? `<span class="dr-p">${I.pic}${nf(o.n_files)} ảnh, tệp${o.n_held ? `<em>${nf(o.n_held)} chờ cho khách xem</em>` : ""}</span>` : o.n_held ? `<span class="dr-p">${I.pic}<em>Ảnh chụp tin chờ cho khách xem</em></span>` : "";
    const cell = (k, cls, html, on, name) => (on ? `<button class="dr-e ${cls}" data-act="quick" data-k="${k}" data-id="${o.id}" title="Bấm để sửa ${name}">${html}</button>` : `<div class="dr-e ${cls} khoa">${html}</div>`);
    return `<li class="dr${pick ? "" : " no-pick"}" data-row="${o.id}">${pick ? `<label class="dr-c"><input type="checkbox" class="c" value="${o.id}" ${picked ? "checked" : ""} aria-label="Chọn đơn ${esc(o.code)}"></label>` : ""}
      <button class="dr-t" data-act="open" data-id="${o.id}"><span class="dr-h">${mixed ? st(o.status, label(o)) : ""}${o.urgent ? st("late", "Gấp") : ""}<span>${esc(o.code)}</span>${pics}</span><strong>${esc(o.title)}</strong><span class="dr-x">${esc(c.facts(o).filter(Boolean).join(" • "))}</span>${lack}${o.n_clash ? `<span class="dr-m">Chữ và ảnh ghi khác nhau ${nf(o.n_clash)} chỗ</span>` : ""}${T.DD ? T.DD.row(o) : ""}${why ? `<span class="dr-m nhat">${esc(why)}</span>` : ""}</button>
      <div class="dr-s"><b>${esc(s.source_name)}</b>${o.source_hidden ? "" : `<span>${esc(s.poster || "Chưa rõ người đăng")}</span>`}</div>
      ${cell("officer", "dr-w", `${I.person}${keeper(o) ? `<b>${esc(keeper(o))}</b>` : "<em>Chưa giao ai</em>"}`, swap, "người phụ trách")}
      ${cell("fee", "dr-f", `${I.fee}<span class="dr-ff">${feeCell(o)}</span>`, edit && !o.source_hidden, "phí")}
      <div class="dr-d"><span>${esc(ago(s.posted_at || o.created_at))}</span>${o.deadline ? `<span>Hạn ${day(o.deadline).slice(0, 5)}</span>` : ""}</div>
      <div class="dr-a">${o.abroad && edit && reach("chau_au") ? `<button class="btn btn-brand btn-sm" data-act="cross" data-id="${o.id}">Chuyển sang Châu Âu</button>` : o.status === "pending" && pub ? (o.missing.length ? `<button class="btn btn-outline btn-sm" data-act="open" data-id="${o.id}">Bổ sung</button>` : `<button class="btn btn-brand btn-sm" data-act="${twin(o) ? "publish" : "look"}" data-id="${o.id}">${twin(o) ? "So rồi đăng" : "Xem và đăng"}</button>`) : o.status === "published" && canFill(o) ? `<button class="btn btn-outline btn-sm" data-act="fill" data-id="${o.id}">Tuyển xong</button>` : isFilled(o) && pub ? `<button class="btn btn-outline btn-sm" data-act="publish" data-id="${o.id}">Đăng lại</button>` : ""}<button class="dr-n" data-act="menu" data-id="${o.id}" aria-label="Việc khác với đơn ${esc(o.code)}">${I.more}</button></div></li>`;
  }
  /** Đơn chờ duyệt giống một đơn đang đăng tới mức phải so: máy chủ bắt so rồi mới cho đăng. */
  const twin = o => o.status === "pending" && o.similar && o.similar.must && o.similar.status === "published";
  const HEAD = pick => `<div class="dr dr-head${pick ? "" : " no-pick"}">${pick ? '<label class="dr-c"><input type="checkbox" id="ca" aria-label="Chọn cả trang"></label>' : ""}<span>Đơn</span><span>Nguồn, người đăng</span><span>Phụ trách</span><span>Phí</span><span>Đăng lúc</span><span></span></div>`;
  const rows = (list, o = {}) => (list.length ? `${HEAD(o.pick)}<ul class="drs">${list.map(x => row(x, { ...o, picked: o.chosen && o.chosen.has(x.id) })).join("")}</ul>` : "");
  /** Các nút bấm trên dòng đơn. get(): { orders, ids, queue } đang hiện; after(): tải lại danh sách. */
  const rowActs = (get, after) => {
    const find = d => get().orders.find(o => o.id === Number(d.id));
    return { open: d => open(d.id, { ...get(), done: after }), look: d => open(d.id, { ...get(), done: after, look: true }), menu: d => menu(find(d), after), publish: d => run(find(d), "publish", after), cross: d => cross([find(d)], after), fill: d => run(find(d), "close", after), quick: d => quick(d.k, [find(d)], after) };
  };

  // ---------- Trang danh sách đơn ----------
  let reload = null;
  async function list(m, arg, ok) {
    const c = here(); if (arg) state[c.side] = { ...state[c.side], ...arg }; const q = () => state[c.side], set = v => { state[c.side] = { ...state[c.side], ...v }; };
    const chosen = new Set(), pick = may("orders.edit_unpublished"), pub = () => may("orders.publish") || (selfPost() && q().status !== "filled"), fill = !!c.filled && may("orders.fill"), arch = may("orders.archive"), guest = away(), NONE = { facets: { group: [], poster: [], importer: [] } }; let r = null, src = null, seq = 0;
    const load = async (facets = false) => {
      const my = ++seq, [a, b] = await Promise.all([api("GET", `${c.api}/orders?${new URLSearchParams(q())}`), guest ? NONE : facets || !src ? api("GET", `${c.api}/sources`) : src]); if (!ok() || my !== seq) return;
      if (T.BC && !arg && !r && q().status === "pending" && !a.counts.pending && a.counts.published) { set({ status: "published" }); return load(true); } // hết đơn chờ thì mở luôn mục đang đăng, khỏi gặp trang trống
      if (!a.orders.length && a.total && q().page > 1) { set({ page: 1 }); return load(); } r = a; src = b; draw();
    };
    m.innerHTML = `<div class="head"><h1>${c.title}</h1>${may("orders.create") ? `<div class="row"><button class="btn btn-outline" data-act="new">Nhập tay</button><button class="btn btn-brand" data-act="nap">Lấy đơn mới</button></div>` : ""}</div>${guest ? '<div id="dl-kia"></div>' : ""}
      <div class="tabs" id="dl-tab" role="tablist"></div><div class="dl-find"><input class="input" id="q" type="search" placeholder="${T.BC ? "Lọc trong danh sách này" : T.SD ? "Tìm mã đơn, tên việc... hoặc dán cả tin, dán ảnh" : "Tìm mã đơn, tên việc, nhà máy, người đăng, nhóm Zalo..."}" value="${esc(q().q)}" aria-label="Tìm đơn">${T.SD && !T.BC ? '<button class="btn btn-outline" data-act="timanh">Tìm bằng ảnh</button>' : ""}<button class="btn btn-outline" data-act="filters" aria-expanded="false">Lọc<span id="dl-n"></span></button></div>${T.SD ? '<section class="panel" id="dl-tim" aria-live="polite" hidden></section>' : ""}
      <div class="dl-fil" id="dl-fil"></div><div class="dl-gap" id="dl-gap"></div>${T.DD ? '<div class="dl-gap" id="dl-du"></div>' : ""}${T.SL ? '<div id="dl-luu"></div>' : ""}<div class="panel dl" id="dl"><p class="muted">Đang tải...</p></div><div id="dl-pg"></div><div class="dl-bulk hidden" id="dl-bulk" role="region" aria-label="Việc với các đơn đã chọn"></div>`;
    const FIL = () => guest ? (c.filters ? c.filters(r) : []) : [["source", "Mọi nguồn đơn", src.facets.group.map(x => [x.key, `${x.name || "Chưa rõ"} (${nf(x.n)})`])], ["poster", "Mọi người đăng", src.facets.poster.map(x => [x.key, `${x.name || "Chưa rõ"} (${nf(x.n)})`])], ["officer", "Mọi người phụ trách", [...(T.PH ? [["mine", "Đơn của tôi"]] : []), ["none", "Chưa giao ai"], ...officers().map(u => [u.id, u.name])]], ["importer", "Mọi người lấy về", src.facets.importer.map(x => [x.key, `${x.name || "Chưa rõ"} (${nf(x.n)})`])], ...(c.filters ? c.filters(r) : [])];
    const draw = () => {
      const f = q(), F = FIL(), on = F.filter(([k]) => f[k]).length, sure = r.found; badge(c.page, r.counts.pending); for (const id of [...chosen]) if (!r.ids.includes(id)) chosen.delete(id);
      $("#dl-tab").innerHTML = [["pending", "Chờ duyệt"], ["published", "Đang đăng"], c.filled && ["filled", "Đã tuyển xong"], ["closed", "Hết hạn"], ["archived", "Lưu trữ"], ["all", "Tất cả"]].filter(Boolean).map(([k, l]) => `<button role="tab" aria-selected="${k === f.status}" data-act="tab" data-s="${k}">${l} <b>${nf(k === "all" ? Object.values(sure).reduce((t, x) => t + x, 0) : sure[k])}</b></button>`).join("");
      $("#dl-fil").innerHTML = `${F.map(([k, l, xs]) => `<select class="select${f[k] ? " on" : ""}" data-f="${k}" aria-label="${l}">${opt("", l, f[k])}${xs.map(([v, x]) => opt(v, x, f[k])).join("")}</select>`).join("")}${on || f.q || f.gap ? '<button class="btn btn-outline btn-sm" data-act="nofilter">Bỏ lọc</button>' : ""}`; $("#dl-n").textContent = on ? ` (${on})` : "";
      const gaps = Object.entries(GAPS()).filter(([k]) => r.gaps[k] || f.gap === k); $("#dl-gap").innerHTML = gaps.length ? `<span class="muted">Cần bổ sung:</span>${gaps.map(([k, l]) => `<button class="chip" aria-pressed="${f.gap === k}" data-act="gap" data-k="${k}">${l} <b>${nf(r.gaps[k])}</b></button>`).join("")}` : ""; if (T.DD) $("#dl-du").innerHTML = T.DD.chips(r, f);
      $("#dl").innerHTML = rows(r.orders, { pick, chosen, mixed: f.status === "all" }) || `<p class="muted" style="margin:0;">${on || f.q || f.gap ? "Không có đơn nào khớp. Bỏ bớt điều kiện lọc." : f.status === "pending" ? "Không còn đơn nào chờ duyệt." : f.status === "filled" ? "Chưa có đơn nào. Đơn đã đủ người thì vào mục Đang đăng, bấm Tuyển xong: đơn rời khỏi web và nằm ở đây." : "Chưa có đơn nào ở mục này."}</p>`;
      $("#dl-pg").innerHTML = r.total > r.size ? `<div class="row" style="justify-content:center;"><button class="btn btn-outline" data-act="pg" data-d="-1" ${f.page <= 1 ? "disabled" : ""}>Trang trước</button><span>Trang ${f.page}/${Math.ceil(r.total / r.size)}</span><button class="btn btn-outline" data-act="pg" data-d="1" ${f.page * r.size >= r.total ? "disabled" : ""}>Trang sau</button></div>` : ""; bar(); if (saved) saved();
    };
    const bar = () => {
      const b = $("#dl-bulk"), n = chosen.size, all = $("#ca"); b.classList.toggle("hidden", !n); m.classList.toggle("has-bulk", !!n); if (all && r) { all.checked = r.orders.length > 0 && r.orders.every(o => chosen.has(o.id)); all.indeterminate = n > 0 && !all.checked; }
      if (n) b.innerHTML = `<strong>${nf(n)} đơn đã chọn</strong><div>${[pub() && ["publish", q().status === "filled" ? "Đăng lại" : "Đăng"], fill && ["published", "closed", "all"].includes(q().status) && ["close", "Đã tuyển xong"], reach("chau_au") && r.orders.some(o => o.abroad && chosen.has(o.id)) && ["cross", MOVE], !guest && ["officer", "Giao cán bộ"], ["fee", "Ghi phí"], T.DD && !guest && ["rates", "Điền theo bảng phí"], ["source", "Nguồn đơn"], ["supplier", "Đơn vị tuyển"], arch && ["archive", "Lưu trữ"]].filter(Boolean).map(([k, l]) => `<button class="btn ${k === "publish" ? "btn-brand" : "btn-outline"} btn-sm" data-act="many" data-k="${k}">${l}</button>`).join("")}<button class="link" data-act="none">Bỏ chọn</button></div>`;
    };
    const again = async () => { await load(true); }, move = v => { set({ page: 1, ...v }); chosen.clear(); return load(); }; reload = again;
    const many = k => {
      const ids = [...chosen], after = async () => { chosen.clear(); await again(); }; if (ids.length > 100) return toast("Mỗi lần làm tối đa 100 đơn."); if (k === "rates") return T.DD.fill(ids, after); if (k === "cross") return cross(ids.map(id => r.orders.find(o => o.id === id) || { id }), after); const n = ids.length, W = { publish: [`Đăng ${n} đơn?`, "Các đơn này sẽ hiện công khai trên web. Đơn thiếu thông tin hoặc quá hạn thì không đăng, web báo lại lý do.", "Đăng", "Đã đăng"], close: [`${n} đơn này đã tuyển xong?`, closing(), "Đã tuyển xong", "Đã gỡ khỏi web"], archive: [`Lưu trữ ${n} đơn?`, "Đơn rời khỏi web, khôi phục lại được trong mục Lưu trữ.", "Lưu trữ", "Đã lưu trữ"] }[k]; if (!W) return quick(k, ids.map(id => ({ id })), after);
      confirmBox(W[0], W[1], W[2], async () => { const x = await api("POST", `${c.api}/orders/bulk`, { ids, action: k }); await after(); if (x.failed.length) { failed(`${W[3]} ${x.ok} đơn, ${x.failed.length} đơn chưa làm được`, x.failed); return false; } toast(`${W[3]} ${x.ok} đơn.`); });
    };
    const tim = T.SD ? T.SD.search($("#q"), $("#dl-tim")) : null; let saved = null; // bộ lọc đã lưu, chỉ web hai tab
    act(m, { ...rowActs(() => ({ orders: r.orders, ids: r.ids, queue: q().status === "pending" }), again), timanh: () => tim.pick(), new: () => create({}, { done: again }), nap: () => go(c.intake), tab: d => move({ status: d.s, gap: "" }), gap: d => move({ gap: q().gap === d.k ? "" : d.k }), nofilter: () => { $("#q").value = ""; return move({ ...NO_FILTER }); }, pg: async d => { set({ page: q().page + Number(d.d) }); await load(); scrollTo(0, 0); },
      filters: (_d, b) => { const on = $("#dl-fil").classList.toggle("open"); b.setAttribute("aria-expanded", on); }, many: d => many(d.k), none: () => { chosen.clear(); $$(".c", m).forEach(x => { x.checked = false; }); bar(); } });
    m.onchange = e => { const t = e.target; if (t.dataset.f) return move({ [t.dataset.f]: t.value }).catch(err => toast(err.message)); if (t.id === "ca") $$(".c", m).forEach(x => { x.checked = t.checked; chosen[t.checked ? "add" : "delete"](Number(x.value)); }); else if (t.classList.contains("c")) chosen[t.checked ? "add" : "delete"](Number(t.value)); else return; bar(); };
    let deb; $("#q").oninput = e => { clearTimeout(deb); deb = setTimeout(() => move({ q: e.target.value }).catch(err => toast(err.message)), 350); };
    if (guest && T.BC) T.BC.away($("#dl-kia"), ok); await load(); if (T.SL && !guest) saved = await T.SL.views($("#dl-luu"), c.page, () => Object.fromEntries(Object.entries(q()).filter(([k]) => !["page", "size"].includes(k))), v => { $("#q").value = v.q || ""; return move({ ...NO_FILTER, ...v }); });
  }

  // ---------- Đầu trang Tổng quan: việc cần làm, bấm là làm luôn ----------
  function board(counts, leads) {
    const card = (n, l, how, a, extra = "", cls = "") => `<button class="viec ${cls}" data-act="${a}" ${extra}><b>${nf(n)}</b><span>${l}</span><em>${how}</em></button>`;
    return `<div class="viecs">${card(counts.pending, "đơn chờ duyệt", counts.pending ? (selfPost() ? "Mở đơn của tôi" : "Duyệt lần lượt") : "Đã duyệt hết", counts.pending ? "queue" : "list", 'data-s="pending"', counts.pending ? "can" : "")}${leads ? card(leads.todo, "khách cần gọi", leads.late ? `${nf(leads.late)} khách quá giờ` : "Mở danh sách khách", "lead", `data-s="${leads.late ? "late" : "todo"}"`, leads.late ? "gap" : "") : ""}${card(counts.published, "đơn đang đăng", "Xem danh sách", "list", 'data-s="published"')}${counts.filled === undefined ? "" : card(counts.filled, "đơn đã tuyển xong", "Xem, đăng lại", "list", 'data-s="filled"')}${card(counts.closed, "đơn hết hạn", "Xem, đăng lại", "list", 'data-s="closed"')}</div><div class="dl-gap" id="thieu"></div>`;
  }
  const boardActs = again => { const c = () => here(), to = f => go(c().page, { ...NO_FILTER, ...f }); return { nap: () => go(c().intake), list: d => to({ status: d.s }), gap: d => to({ status: "published", gap: d.k }), lead: d => go("leads", { status: d.s, officer: "", q: "", page: 1 }), queue: async () => { const r = await api("GET", `${c().api}/orders?status=pending&size=1${selfPost() ? "&officer=mine" : ""}`); if (!r.ids.length) return toast(selfPost() ? "Anh/chị không còn đơn nào chờ đăng." : "Không còn đơn nào chờ duyệt."); await open(r.ids[0], { ids: r.ids, queue: true, done: again }); } }; };
  /** Đơn đang đăng còn thiếu gì, đếm sau khi trang đã hiện để mở trang cho nhanh. */
  async function boardGaps(ok, short = false) {
    const [r, d] = await Promise.all([api("GET", `${here().api}/orders?status=published&size=1`).catch(() => null), api("GET", `${here().api}/duplicates`).catch(() => null)]), e = $("#thieu"); if (!r || !ok() || !e) return;
    if (d && d.total && !short) e.insertAdjacentHTML("beforebegin", `<div class="warn"><span><strong>${nf(d.total)} đơn trùng từ ${d.same}%</strong> đang chờ so với đơn đã có, web không tự đăng.</span><button class="btn btn-outline btn-sm" data-act="nap">Xem và duyệt</button></div>`); const g = Object.entries(GAPS()).filter(([k]) => r.gaps[k]); if (g.length) e.innerHTML = `<span class="muted">Đơn đang đăng cần bổ sung:</span>${g.map(([k, l]) => `<button class="chip" data-act="gap" data-k="${k}">${l} <b>${nf(r.gaps[k])}</b></button>`).join("")}`;
  }

  // ---------- Các kiểu ô nhập trong màn hình đơn ----------
  /** miss: tên các ô bắt buộc còn trống, để tô vàng. x: { wide, hint, ph, list }. */
  const kit = (o, miss) => {
    const cls = n => (miss.has(n) ? " miss" : ""), wrap = (n, l, html, x = {}) => `<div class="f${x.wide ? " wide" : ""}${x.half ? " half" : ""}"><label for="o-${n}">${l}</label>${html}${x.hint ? `<p class="hint">${x.hint}</p>` : ""}</div>`;
    const input = (n, x = {}, extra = "") => `<input class="input${cls(n)}${x.auto ? " auto" : ""}" id="o-${n}" name="${n}" value="${esc(x.value ?? o[n])}" placeholder="${esc(x.ph)}" ${extra}>`;
    const numIn = (n, name = "") => input(n, { value: o[n] ? nf(o[n]) : "" }, `inputmode="numeric" data-num autocomplete="off"${name ? ` aria-label="${name}"` : ""}`), YES = [["1", "Có"], ["0", "Không"], ["", "Chưa rõ"]], tri = v => (v === null || v === undefined || v === "" ? "" : Number(v) ? "1" : "0");
    const seg = (n, l, list, cur, x = {}) => `<fieldset class="f seg${x.wide ? " wide" : ""}${x.tri ? " tri" : ""}${cls(n)}" ${x.off ? "disabled" : ""}><legend>${l}</legend><div id="o-${n}" tabindex="-1">${list.map(([v, t]) => `<label><input type="radio" name="${n}" value="${esc(v)}" ${String(cur ?? "") === v ? "checked" : ""}><span>${esc(t)}</span></label>`).join("")}</div>${x.hint ? `<p class="hint">${x.hint}</p>` : ""}</fieldset>`;
    // Nguồn của đơn đang khóa với người này: không hiện các ô đó, nên khi lưu cũng không gửi lên.
    const hid = n => !!o.source_hidden && ["source_name", "source_officer", "fee_internal", "internal_note"].includes(n);
    return {
      t: (n, l, x = {}) => hid(n) ? "" : wrap(n, l, `${input(n, x, x.list ? `list="dl-${n}" autocomplete="off"` : "")}${x.list ? `<datalist id="dl-${n}">${[...new Set(x.list.filter(Boolean))].map(v => `<option value="${esc(v)}"></option>`).join("")}</datalist>` : ""}`, x),
      num: (n, l, x = {}) => wrap(n, l, numIn(n), { half: true, ...x }), date: (n, l, x = {}) => wrap(n, l, `<input class="input${cls(n)}" id="o-${n}" name="${n}" type="date" value="${esc(o[n])}">`, { half: true, ...x }),
      area: (n, l, rows, x = {}) => hid(n) ? "" : wrap(n, l, `<textarea class="textarea${cls(n)}" id="o-${n}" name="${n}" rows="${rows}" placeholder="${esc(x.ph)}">${esc(x.value ?? o[n])}</textarea>`, { wide: true, ...x }),
      sel: (n, l, list, none, x = {}) => wrap(n, l, `<select class="select${cls(n)}" id="o-${n}" name="${n}" ${x.off ? "disabled" : ""}>${none === null ? "" : opt("", none, x.value ?? o[n])}${x.html || list.map(v => (Array.isArray(v) ? opt(v[0], v[1], x.value ?? o[n]) : opt(v, v, x.value ?? o[n]))).join("")}</select>`, x),
      /** Hai ô đi đôi: tuổi từ, đến; chiều cao nam, nữ. */
      pair: (l, a, b, words = ["Từ", "Đến"], unit = "") => `<div class="f duo" role="group" aria-label="${l}"><span>${l}${unit ? ` <small>(${unit})</small>` : ""}</span><div>${[a, b].map((n, i) => `<label for="o-${n}"><i>${words[i]}</i>${numIn(n, `${l}: ${words[i].toLowerCase()}`)}</label>`).join("")}</div></div>`,
      seg, tri: (n, l) => seg(n, l, YES, tri(o[n]), { tri: true }), check: (n, l) => `<label class="check"><input type="checkbox" name="${n}" ${o[n] ? "checked" : ""}> <span>${l}</span></label>`
    };
  };

  // ---------- Thẻ Quản lý đơn: nguồn, người phụ trách, phí, đơn vị tuyển ----------
  function manage(o, K, c, x) {
    const h = T.meta()[c.hints] || { names: [], officers: [] }, s = o.origin, off = !cur.isNew && own(o), fix = off || away() || (!cur.isNew && !canGive(o)), g = SUPPLIER[o.supplier_group];
    /** Ô chưa gõ gì nhưng web đã biết theo nhóm Zalo: hiện sẵn giá trị đó, gõ vào thì thay. */
    const theo = (known, ph) => (known ? { ph: known, auto: true } : { ph });
    const from = s && !o.source_hidden ? `${{ scan: "Lấy từ nhóm Zalo", auto: "Web tự lấy từ nhóm Zalo", manual: "Nhập tay", paste: "Dán tin", file: "Đọc từ tệp" }[s.how]}, ${esc(s.importer || "chưa rõ ai")} lấy về ${when(s.imported_at)}${s.posted_at ? `. Tin đăng ${when(s.posted_at)}` : ""}.${s.again.length ? ` Cũng thấy ở: ${s.again.slice(0, 3).map(a => esc(a.group_name)).join(", ")}.` : ""}` : "";
    return `<section class="card quanly" id="p-ql"><h3>Quản lý đơn</h3><p class="muted boxsub">${o.source_hidden ? `<strong>Nguồn đơn: ${esc(o.source_hidden)}.</strong> Nhóm Zalo, người gửi, tin gốc, tệp gốc và phí nội bộ chỉ người phụ trách đơn xem được.${o.owner_name ? ` Người phụ trách: <strong>${esc(o.owner_name)}</strong>.` : ""} ${T.PH ? "Cần biết thêm thì bấm Yêu cầu phối hợp." : "Cần xem thì nhờ Super Admin."}` : lock() && lock().on ? "Nguồn đơn và phí nội bộ chỉ người phụ trách đơn và người được cấp quyền thấy." : "Nguồn đơn và phí nội bộ chỉ cán bộ thấy."}</p><div class="form">
      ${K.t("source_name", "Nguồn đơn", { list: h.names, ...theo(!o.source_name && s && s.source_key.startsWith("g:") && s.source_name, "Nhóm Zalo, công ty, đối tác...") })}${K.t("source_officer", "Người đăng tin", { list: [...h.officers, ...officers().map(who)], ...theo(!o.source_officer && s && s.poster, "Tên Zalo của người gửi đơn") })}${from ? `<p class="hint wide">${from}</p>` : ""}
      ${K.sel("officer_id", "Cán bộ phụ trách", withNow(o, cur.isNew ? officers() : givable(o)).map(u => [u.id, who(u)]), "Không giao ai, khách gọi hotline", { off: fix, hint: away() ? "Ở bên này anh/chị chỉ đăng đơn của chính mình." : fix && !off ? "Super Admin hoặc quản lý giao đơn này." : "Khách thấy tên, bấm Liên hệ mới ra số." })}
      ${K.seg("supplier", "Đơn vị tuyển (khách thấy)", [["company", "Công ty"], ["other", "Đơn vị khác"], ["", g ? "Theo nhóm" : "Chưa rõ"]], o.supplier || "", { off, hint: g ? `Nhóm Zalo của đơn đang chọn: ${g.toLowerCase()}.` : "" })}
      ${K.t("fee_internal", "Phí nội bộ (khách không thấy)", { ph: "Ví dụ: 49 + pp" })}${K.t("fee_text", "Phí báo cho khách (hiện trên web)", { ph: "Chỉ ghi khi công ty đã chốt", hint: o.fee_hidden ? 'Đây là mã phí nội bộ nên web không cho khách thấy. <button type="button" class="link" data-od="movefee">Chuyển sang ô phí nội bộ</button>' : "" })}${c.manage ? c.manage(o, K, x) : ""}</div></section>`;
  }

  // ---------- Cột tin gốc, tệp gốc, đơn giống ----------
  const digits = raw => String(raw).split(/(\d[\d.,:/-]*\d|\d)/).map((x, i) => (i % 2 ? `<b>${esc(x)}</b>` : esc(x))).join("");
  /** Khách có xem được tệp này không, vì sao, và nút để cán bộ quyết. Chỉ bên có ảnh cho khách (cfg.pics) mới có f.guest. */
  function guestBox(f, sua) {
    const g = f.guest; if (!g) return ""; const live = cur.order.status === "published", many = g.pages > 1 ? `, ${g.pages} trang` : "", b = (v, t, k = "outline") => `<button type="button" class="btn btn-${k} btn-sm" data-od="khach" data-id="${f.id}" data-v="${v}">${t}</button>`;
    const it = f.made ? "ảnh này" : "tệp này", say = { cho: "Đang làm bản ảnh cho khách. Lát nữa tự hiện kết quả ở đây.", hien: `${live ? `Khách đang xem được ${it}` : `Khách sẽ xem được ${it} khi đơn đăng`}${many}.`, giu: `Khách chưa thấy ${it} vì ${f.made ? "ảnh" : "tệp"} ${g.why.join("; ")}. Xem kỹ rồi chọn.`, an: `Đã ẩn, khách không thấy ${it}.`, khong: `Khách không xem được ${it}.` }[g.state];
    return `<div class="tepk ${g.state}" data-khach="${f.id}"><p>${esc(say)}${g.state === "hien" && g.why.length ? ` <span class="muted">Lưu ý: ${f.made ? "ảnh" : "tệp"} ${esc(g.why.join("; "))}.</span>` : ""}${g.note ? ` <span class="muted">${esc(g.note)}</span>` : ""}</p>${sua ? `${g.state === "hien" ? b(0, "Ẩn với khách") : ["giu", "an"].includes(g.state) ? b(1, "Cho khách xem", "brand") : ""}${f.made ? "" : `<button type="button" class="link" data-od="botep" data-id="${f.id}" data-n="${esc(f.name)}">Bỏ khỏi đơn</button>`}` : ""}</div>`;
  }
  // ---------- Ảnh, tệp đính kèm: một đơn nhiều ảnh ----------
  const SEEN = { hien: "Khách xem được", giu: "Chờ anh/chị xem", an: "Đã ẩn với khách", cho: "Đang làm ảnh", khong: "Chỉ cán bộ xem" }, TEP_MAX = 20;
  const SAY_ADD = "Thêm ảnh, PDF", tile = (f, x = "") => `<li class="ah ${f.guest ? f.guest.state : ""}" data-an="${f.id}"><button type="button" class="ah-p" data-od="file" data-id="${f.id}" data-k="${esc(f.kind)}" data-n="${esc(f.name)}" data-nho aria-label="Xem ${esc(f.name)}">${esc(f.kind.toUpperCase())}</button><small>${f.guest ? SEEN[f.guest.state] : ""}</small>${x}</li>`;
  /** Ảnh chụp nhà xưởng, chỗ ở thường không có chữ để web kiểm tra. Cán bộ nhìn các ô ảnh rồi cho khách xem một lần, khỏi bấm từng ảnh. Ảnh vướng phí, số lạ... vẫn phải mở xem riêng. */
  const plain = () => (cur.order.files || []).filter(f => f.on_disk && f.guest && f.guest.state === "giu" && f.guest.faint);
  const allBtn = () => { const n = plain().length; return n ? `<button type="button" class="btn btn-brand btn-sm" data-od="khachs">Cho khách xem ${n > 1 ? `cả ${nf(n)} ảnh` : "ảnh"} không có chữ</button>` : ""; };
  /** Bảng ảnh của đơn, trên cùng cột tin gốc: ảnh nhỏ, khách có thấy không, và ô thêm ảnh. */
  const album = (here, sua) => `<section class="card dinhk"><h3>Ảnh, tệp đính kèm${here.length ? ` (${nf(here.length)})` : ""}</h3>${here.length || sua ? `<ul class="ahs">${here.map(f => tile(f)).join("")}${sua && here.filter(f => !f.made).length < TEP_MAX ? `<li class="ah them"><button type="button" class="ah-p" data-od="dinh"><b>+</b><span>${SAY_ADD}</span></button></li>` : ""}</ul>` : '<p class="muted">Đơn này chưa có ảnh.</p>'}
    ${sua ? `<div class="ah-t">${allBtn()}</div><p class="muted">Chọn nhiều ảnh một lần, kéo thả vào đây hoặc dán ảnh vừa chụp màn hình. Khách xem ngay trên trang đơn. Ảnh có phí, số điện thoại lạ, tên công ty khác hoặc không có chữ thì web giữ lại, chờ anh/chị bấm Cho khách xem. Web không nhận ra logo, nên xem kỹ trước khi đăng.</p>` : ""}</section>`;
  /** Đơn mới chưa lưu: giữ ảnh trên máy, lưu đơn xong mới gửi lên. */
  const holdBox = () => { const l = cur.hold || []; return `<section class="card dinhk" id="p-anh"><h3>Ảnh, tệp đính kèm${l.length ? ` (${nf(l.length)})` : ""}</h3><ul class="ahs">${l.map((f, i) => `<li class="ah"><span class="ah-p" ${f.url ? "" : 'data-chu'}>${f.url ? `<img src="${f.url}" alt="">` : "PDF"}</span><small>${esc(f.file.name)}</small><button type="button" class="link" data-od="botam" data-i="${i}">Bỏ</button></li>`).join("")}${l.length < TEP_MAX ? `<li class="ah them"><button type="button" class="ah-p" data-od="dinh"><b>+</b><span>${SAY_ADD}</span></button></li>` : ""}</ul><p class="muted">Ảnh được gửi lên khi anh/chị bấm Lưu hoặc Đăng.</p></section>`; };
  function sourcePane(o) {
    const files = (o.files || []).filter(f => !f.made), here = files.filter(f => f.on_disk), chup = (o.files || []).filter(f => f.made && f.on_disk), sim = o.similar, kin = !!o.source_hidden, sua = canEdit(o) && !kin; if (!o.raw_text && !files.length && !sim && !cur.cfg.pics) return ""; const again = sua && may("orders.create") && (here.length || (o.raw_text && o.source !== "manual") || (o.raw_text && o.intake));
    const raw = o.raw_text ? `<pre class="raw">${digits(o.raw_text)}</pre>` : "";
    return `${kin ? `<section class="card"><h3>Tin gốc, tệp gốc</h3><p class="muted">${esc(o.source_hidden)}. Chỉ người phụ trách đơn và người được cấp quyền Xem nguồn đơn mở được.</p></section>` : cur.cfg.pics ? album([...here, ...chup], sua) : ""}
      ${sim ? `<section class="card giong"><h3>Giống đơn ${esc(sim.code)}${sim.score ? ` (${sim.score}%)` : ""}</h3><p class="muted">${esc(sim.title)} ${st(sim.status, sim.is_filled ? "Đã tuyển xong" : "")}</p>${T.SD ? T.SD.kind(sim) : ""}<div id="od-cmp"><button type="button" class="btn btn-outline btn-sm" data-od="compare">So hai đơn</button></div></section>` : ""}
      ${again ? `<div class="od-lai"><button type="button" class="btn btn-outline btn-sm" data-od="reread">${here.length ? "Đọc lại từ tệp gốc" : "Đọc lại từ tin gốc"}</button><span class="muted">Web điền lại các ô để anh/chị xem, bấm Lưu mới lưu.</span></div>` : ""}${T.SD ? T.SD.place(o) : ""}
      ${here.map((f, i) => `<section class="card tepg" data-tepg="${f.id}"><div class="tep-h"><h3>${here.length > 1 ? `Tệp ${i + 1}/${here.length}` : "Tệp gốc"}</h3><span class="muted">${esc(f.name)}</span><button type="button" class="btn btn-outline btn-sm" data-od="file" data-id="${f.id}" data-k="${esc(f.kind)}" data-n="${esc(f.name)}">Mở to</button></div>${guestBox(f, sua)}<div class="tep" data-tep="${f.id}" data-k="${esc(f.kind)}" data-n="${esc(f.name)}"></div></section>`).join("")}
      ${files.length > here.length ? `<section class="card"><h3>Tệp gốc</h3>${files.filter(f => !f.on_disk).map(f => `<p class="muted">${esc(f.name)}: đã hết hạn giữ, không còn trên máy.</p>`).join("")}</section>` : ""}
      ${o.leftover && o.leftover.length ? `<section class="card"><h3>Chưa xếp vào ô nào</h3><p class="muted">Xem có cần ghi thêm vào đơn không.</p><ul class="sot">${o.leftover.map(x => `<li>${esc(x)}</li>`).join("")}</ul></section>` : ""}
      ${raw ? (here.length ? `<details class="card"><summary>Chữ web đọc được từ tệp</summary>${raw}</details>` : `<section class="card"><h3>${files.length ? "Chữ web đọc được" : "Tin gốc"}</h3>${raw}</section>`) : ""}
      ${chup.map(f => `<section class="card tepg" data-tepg="${f.id}"><div class="tep-h"><h3>Ảnh chụp từ tin chữ</h3><button type="button" class="btn btn-outline btn-sm" data-od="file" data-id="${f.id}" data-k="${esc(f.kind)}" data-n="${esc(f.name)}">Mở to</button></div><p class="muted boxsub">Web tự làm, đã bỏ mã đơn, số thứ tự, phí, số điện thoại.</p>${guestBox(f, sua)}<div class="tep" data-tep="${f.id}" data-k="${esc(f.kind)}" data-n="${esc(f.name)}"></div></section>`).join("")}`;
  }
  const GUEST = `<p class="od-giu" hidden></p><div class="od-kd"><div class="chon2" role="group" aria-label="Xem trang nào"><button type="button" data-od="card" data-c="" aria-pressed="true">Trang đơn</button><button type="button" data-od="card" data-c="1" aria-pressed="false">Thẻ trong danh sách</button></div><p class="muted">Bấm vào dòng nào để sửa dòng đó.</p></div><p class="od-ke" role="status" hidden></p><iframe title="Đơn như khách xem trên web"></iframe>`;
  async function compare() {
    const c = cur.cfg, my = cur, a = (await api("GET", `${c.api}/orders/${cur.order.similar.id}`)).order, el = $("#od-cmp"); if (cur !== my || !el) return; const s = a.origin || {};
    el.innerHTML = `<p class="muted">${esc([s.source_name && `Nguồn: ${s.source_name}`, s.poster && `${s.poster} đăng tin`, s.posted_at && when(s.posted_at), a.officer_name ? `${a.officer_name} phụ trách` : "chưa giao ai"].filter(Boolean).join(" • "))}</p>${T.SO.table(c, { ...cur.order, ...read() }, a, ["Đơn này", `Đơn ${a.code}`])}<div class="row" style="margin-top:10px;"><button type="button" class="btn btn-outline btn-sm" data-od="other" data-id="${a.id}">Mở đơn ${esc(a.code)}</button>${may("orders.archive") && cur.order.status !== "archived" ? '<button type="button" class="btn btn-outline btn-sm" data-od="twin">Đơn này trùng, lưu trữ</button>' : ""}</div>`;
  }

  // ---------- Màn hình đơn ----------
  /**
   * Đơn đang mở: { cfg, order, isNew, x: dữ liệu thêm của từng bên, ids, queue, done, changed, snap, view, side, lai }. null là không mở.
   * view: trên điện thoại đang xem gì ("" là ô nhập, "src" là tin gốc, "guest" là như khách xem). side: cột bên phải trên máy tính. pane: thẻ cột phải mà người dùng chọn lần trước.
   */
  let cur = null, pushed = false, pane = "", shot = 0, soon = null;
  const box = document.createElement("div"); box.id = "sheet"; box.hidden = true; document.body.append(box);
  const form = () => $("form", box);
  function read() {
    const c = cur.cfg, o = {}; for (const e of form().elements) { if (!e.name || e.closest("[data-skip]") || e.matches(":disabled")) continue; if (e.type === "radio") { if (e.checked) o[e.name] = e.value; } else o[e.name] = e.type === "checkbox" ? e.checked : e.dataset.num !== undefined ? plainNum(e.value) : e.value.trim(); }
    for (const k of c.tris) if (k in o) o[k] = o[k] === "" ? null : o[k] === "1"; for (const k of c.nulls) if (k in o) o[k] = o[k] || null; return c.read ? c.read(o) : o;
  }
  const dirty = () => !!cur && !!form() && !cur.locked && (JSON.stringify(read()) !== cur.snap || !!(cur.hold && cur.hold.length));
  const lack = o => { const c = cur.cfg, must = o.missing || [], names = c.required(); return { must: must.map(l => [names[l] || "title", l]), should: [!o.officer_id && ["officer_id", "Cán bộ phụ trách"], !(T.DD && o.info) && !o.source_hidden && !o.fee_internal && !o.fee_text && !o.fee_plan_id && ["fee_internal", "Phí"], !o.source_hidden && !o.supplier && !o.supplier_group && ["supplier", "Đơn vị tuyển"], ...(c.advised ? c.advised(o) : [])].filter(Boolean) }; };

  /** Đơn nằm sai bên: nói rõ vì sao không đăng được ở đây và đưa sang đúng bên bằng một nút. */
  const stray = o => o.abroad ? `<p><strong>Đơn đi ${esc(o.abroad)}, không đăng được ở tab Đài Loan.</strong> ${reach("chau_au") ? `Chuyển sang bên ${EU_NAME} rồi đăng ở đó.` : `Nhờ Super Admin hoặc người làm được cả hai bên chuyển sang bên ${EU_NAME}.`}</p>${reach("chau_au") ? `<p><button type="button" class="btn btn-brand" data-od="cross">${MOVE}</button></p>` : ""}<p class="muted">Web nhận nhầm thì ghi chữ "Đài Loan" vào ô Nơi làm việc rồi bấm Lưu.</p>`
    : `<p><strong>Đây là đơn Đài Loan, không đăng được ở bên ${EU_NAME}.</strong> Hãy lấy đơn này ở bên Đài Loan.</p>${reach("dai_loan") && o.raw_text ? '<p><button type="button" class="btn btn-brand" data-od="veloan">Mang tin này sang bên Đài Loan</button></p>' : ""}<p class="muted">Web nhận nhầm thì ghi tên nước làm việc vào ô Thành phố rồi bấm Lưu.</p>`;

  function draw() {
    const { cfg: c, order: o, isNew, x } = cur, editable = isNew || canEdit(o), L = lack(o), K = kit(o, new Set(L.must.map(y => y[0]))), parts = c.parts(o, K, x), src = isNew ? "" : sourcePane(o), saw = o.status !== "archived", pub = (isNew ? may("orders.publish") || selfPost() : posts(o)) && editable && ["pending", "closed"].includes(isNew ? "pending" : o.status), at = cur.ids ? cur.ids.indexOf(o.id) : -1;
    const why = [...(o.pending_reasons || []), ...(o.warnings || [])].filter(t => !/^(Thiếu:|Giống \d|Đủ thông tin)/.test(t)); cur.locked = !editable; if (cur.view === "src" && !src) cur.view = ""; if (!cur.side) cur.side = cur.view || pane || (o.raw_text || (o.files || []).length || o.similar ? "src" : "guest"); const goc = c.pics ? "Tin gốc, ảnh" : "Tin gốc"; if (cur.side === "src" && !src) cur.side = "guest"; if (cur.side === "guest" && !saw) cur.side = "src"; const two = src || saw;
    const btns = `${editable ? `<button class="btn btn-outline" value="save">${isNew ? "Lưu, chờ duyệt" : "Lưu"}</button>` : ""}${pub ? `<button class="btn btn-brand" value="publish" data-say="${o.status === "closed" ? "Đăng lại lên web" : "Đăng lên web"}">Xem trước và đăng</button>` : ""}${!isNew && o.status === "published" && canFill(o) ? '<button type="button" class="btn btn-outline" data-od="fill">Đã tuyển xong</button>' : ""}${T.BD && !isNew && o.status === "published" ? '<button type="button" class="btn btn-outline" data-od="posts">Bài đăng, ảnh</button>' : ""}`, chip = ([f, l], k) => `<button type="button" class="chip ${k}" data-od="goto" data-f="${f}">${esc(l)}</button>`;
    box.innerHTML = `<form class="od${two ? "" : " mot"}${src && saw ? " ba" : ""}${pub ? " duoc-dang" : ""}" novalidate aria-label="${isNew ? "Tạo đơn" : `Đơn ${esc(o.code)}`}"><header class="od-h"><button type="button" class="od-i" data-od="close" aria-label="Quay lại danh sách">${I.back}</button>
        <div class="od-tt"><h2 tabindex="-1">${esc(isNew ? cur.title : o.title)}</h2><div>${isNew ? '<span class="muted">Đơn mới, chưa lưu</span>' : `${st(o.status, label(o))}<span class="muted">${esc(o.code)}${o.published_by ? ` • ${esc(o.published_by)} đăng ${esc(ago(o.published_at))}` : ""}</span>`}</div></div>
        ${at >= 0 && cur.ids.length > 1 ? `<div class="od-nav"><button type="button" class="od-i" data-od="step" data-d="-1" aria-label="Đơn trước" ${at ? "" : "disabled"}>${I.back}</button><span>${nf(at + 1)}/${nf(cur.ids.length)}</span><button type="button" class="od-i" data-od="step" data-d="1" aria-label="Đơn sau" ${at < cur.ids.length - 1 ? "" : "disabled"}>${I.next}</button></div>` : ""}
        ${isNew ? "" : `<button type="button" class="od-i" data-od="menu" aria-label="Việc khác với đơn này">${I.more}</button>`}<div class="od-b">${btns}</div></header>
      <nav class="od-j" aria-label="Các phần của đơn">${src ? '<button type="button" class="od-v" data-od="view" data-v="src">' + goc + "</button>" : ""}${saw ? '<button type="button" class="od-v" data-od="view" data-v="guest">Như khách xem</button>' : ""}<button type="button" data-od="jump" data-p="ql">Quản lý</button>${parts.map(p => `<button type="button" data-od="jump" data-p="${p.id}">${esc(p.short || p.name)}</button>`).join("")}</nav>
      <div class="od-w"><div class="od-main">${laiBox()}${isNew ? "" : `<section class="card dai${L.must.length || astray(o) ? " bad" : twin(o) ? " bad" : o.status === "pending" && !why.length ? " xong" : ""}">${o.status === "archived" ? "<p>Đơn đang lưu trữ. Khôi phục rồi mới sửa được.</p>" : !editable ? `<p>${o.not_mine ? "Đơn này do cán bộ khác phụ trách. " : ""}Anh/chị chỉ xem được đơn này.</p>` : astray(o) ? stray(o) : L.must.length ? `<p><strong>Chưa đăng được, còn thiếu:</strong></p><div class="chips">${L.must.map(y => chip(y, "must")).join("")}</div>` : twin(o) ? `<p><strong>Giống ${o.similar.score}% đơn ${esc(o.similar.code)} đang đăng.</strong> Xem hai đơn khác nhau chỗ nào rồi mới đăng.</p><p><button type="button" class="btn btn-outline btn-sm" data-od="twins">So hai đơn</button></p>` : isFilled(o) ? `<p><strong>Đơn đã tuyển xong, khách không thấy trên web.</strong> ${esc(doneBy(o))}.</p>` : o.status === "pending" ? '<p><strong>Đủ thông tin để đăng.</strong> So lại với tin gốc, xem đơn như khách xem rồi đăng.</p>' : ""}${T.DD ? T.DD.sheet(o) : ""}${editable && L.should.length ? `<p class="muted">Nên bổ sung:</p><div class="chips">${L.should.map(y => chip(y, "")).join("")}</div>` : ""}${why.length ? `<ul class="reasons">${why.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}</section>`}
        ${T.PH && !isNew ? '<section class="card ph-c" hidden></section>' : ""}${isNew && c.pics ? holdBox() : ""}<fieldset class="plainset" ${editable ? "" : "disabled"}>${manage(o, K, c, x)}${parts.map(p => `<section class="card" id="p-${p.id}"><h3>${esc(p.name)}</h3>${p.sub ? `<p class="muted boxsub">${p.sub}</p>` : ""}<div class="form">${p.html}</div></section>`).join("")}</fieldset></div>${two ? `<aside class="od-src" aria-label="Tin gốc và đơn như khách xem">${src && saw ? '<div class="od-tabs" role="group" aria-label="Cột bên phải"><button type="button" data-od="side" data-s="src">' + goc + '</button><button type="button" data-od="side" data-s="guest">Như khách xem</button></div>' : ""}${src ? `<div class="od-goc">${src}</div>` : ""}${saw ? `<div class="od-khach">${GUEST}</div>` : ""}</aside>` : ""}</div>
      <footer class="od-f${btns ? "" : " hidden"}"><div class="err" role="alert" hidden></div><button type="button" class="btn btn-outline od-s" data-od="view" data-v="">Sửa đơn</button>${btns}</footer></form>`;
    if (T.PH && !isNew) T.PH.sheet($(".ph-c", box), o); if (T.SD && !isNew) T.SD.sheet(box, o, { edit: editable, fill }); if (twin(o)) compare().catch(() => { /* bấm nút So hai đơn để thử lại */ });
    const strip = $(".card.dai", box); if (strip && !strip.textContent.trim()) strip.remove(); if (c.wire) c.wire(box, o, x); cur.snap = JSON.stringify(read()); cur.card = ""; view(); watch();
    $$("[data-num]", box).forEach(e => { e.onblur = () => { const n = plainNum(e.value); e.value = n === null ? "" : nf(n); }; });
  }

  // ---------- Xem như khách ----------
  /** Khung "Như khách xem" có đang hiện không: trên điện thoại là khi mở nó ra, trên màn hình rộng thì hiện sẵn cạnh ô nhập. */
  const seen = () => { const e = $(".od-khach", box); return !!e && e.getClientRects().length > 0; };
  /** Khung là đúng trang khách, chỉ tải khi cần xem. Bấm dòng nào trong khung thì tới ô của dòng đó. */
  const frame = f => f.ready || (f.ready = new Promise((ok, no) => {
    f.onload = () => { const w = f.contentWindow; if (!w || !w.xemThu) { f.ready = null; return no(new Error("Không mở được trang khách.")); } w.xemThu.pick = k => (k && $(`#o-${k}`, box) ? DO.goto({ f: k }) : toast("Đây là bản xem thử, nút trong này không bấm được.")); ok(w); };
    f.src = cur.cfg.preview;
  }));
  async function paint() {
    clearTimeout(soon); if (!cur || !form() || !seen()) return; const my = cur, n = ++shot, note = $(".od-ke", box);
    try { const [r, w] = await Promise.all([api("POST", `${cur.cfg.api}/orders/preview`, { ...(cur.locked ? {} : read()), id: cur.isNew ? undefined : cur.order.id }), frame($(".od-khach iframe", box))]); if (cur !== my || n !== shot || !w.xemThu) return; note.hidden = true; held(); const show = () => w.xemThu.show(r.order, cur.card ? "the" : "don", Object.fromEntries(PICS)); show(); if (await guestPics(r.order.pics) && cur === my && n === shot) show(); }
    catch (err) { if (cur === my && n === shot) { note.textContent = `Chưa xem được: ${err.message}`; note.hidden = false; } }
  }
  // ---------- Ảnh, PDF của đơn như khách thấy ----------
  /** Ảnh đã tải cho khung xem thử, khóa là "số tệp/trang". Khung không tự gọi máy chủ được nên ảnh phải đưa vào sẵn. */
  const PICS = new Map();
  /** Tải những trang chưa có. Trả về true khi có thêm ảnh để vẽ lại. */
  async function guestPics(list) {
    const at = cur.cfg.api, want = (list || []).flatMap(f => f.pages.map((_, i) => `${f.id}/${i + 1}`)).filter(k => !PICS.has(k)); if (PICS.size > 60) PICS.clear();
    const got = await Promise.all(want.map(async k => { const [f, n] = k.split("/"); try { PICS.set(k, await T.TEP.load(`${at}/files/${f}/khach/${n}`)); return true; } catch { return false; } })); return got.some(Boolean);
  }
  /** Trên khung như khách xem, nhắc khi còn tệp đang giữ mà khách chưa thấy. */
  function held() {
    const e = $(".od-giu", box), n = (cur.order.files || []).filter(f => f.guest && f.guest.state === "giu").length; if (!e) return; e.hidden = !n; e.innerHTML = n ? `Khách chưa thấy ${n} tệp của đơn này, web đang giữ lại chờ anh/chị xem. <button type="button" class="link" data-od="${wide() ? "side" : "view"}" data-s="src" data-v="src">Xem tệp</button>` : "";
  }
  /** Danh sách tệp mới từ máy chủ. Cùng các tệp cũ thì chỉ đổi dòng tình trạng, khác thì vẽ lại, giữ nguyên chữ đang gõ. */
  function files(list) {
    const was = cur.order.files || [], same = was.length === list.length && list.every((f, i) => f.id === was[i].id), key = l => l.map(f => `${f.id}${f.guest ? f.guest.state : ""}`).join(), moved2 = key(was) !== key(list); cur.order.files = list;
    for (const f of list) { const e = $(`[data-an="${f.id}"]`, box); if (e && f.guest) { e.className = `ah ${f.guest.state}`; $("small", e).textContent = SEEN[f.guest.state]; } }
    if (!same) { const side = $(".od-src", box), at = side ? side.scrollTop : 0; refill({ ...cur.order, ...read(), files: list }); if ($(".od-src", box)) $(".od-src", box).scrollTop = at; return; }
    for (const f of list) { const e = $(`[data-khach="${f.id}"]`, box); if (e) e.outerHTML = guestBox(f, canEdit(cur.order)); } const t2 = $(".ah-t", box); if (t2) t2.innerHTML = allBtn(); if (moved2) later(); held(); watch();
  }
  /** Máy đang làm bản cho khách của tệp nào thì hỏi lại, thưa dần, tới khi xong hoặc rời đơn. */
  let ask2 = null;
  function watch(wait = 1500) {
    clearTimeout(ask2); const my = cur, id = cur.order.id; if (cur.isNew || !(cur.order.files || []).some(f => f.guest && f.guest.state === "cho")) return;
    ask2 = setTimeout(async () => { if (cur !== my || cur.order.id !== id) return; try { const r = await api("GET", `${cur.cfg.api}/orders/${id}/files`); if (cur !== my || cur.order.id !== id) return; files(r.files); } catch { /* mất mạng: lần sau hỏi lại */ } if (cur === my && cur.order.id === id) watch(Math.min(10000, wait * 1.4)); }, wait);
  }
  /** Chọn ảnh, PDF trong máy, được chọn nhiều tệp một lần. */
  function attach() { const inp = Object.assign(document.createElement("input"), { type: "file", accept: "image/jpeg,image/png,image/webp,application/pdf", multiple: true }); inp.onchange = () => take([...inp.files]); inp.click(); }
  /** Gửi từng tệp một, tệp nào hỏng thì báo tên tệp đó, các tệp khác vẫn vào đơn. onEach: gọi sau mỗi tệp. */
  async function sendFiles(url, list, onEach = () => {}) {
    let r = null; const bad = []; for (const [i, f] of list.entries()) { onEach(i); try { r = await api("POST", `${url}?name=${encodeURIComponent(f.name)}`, f, { raw: true }); } catch (err) { bad.push(`${f.name}: ${err.message}`); } } return { r, bad };
  }
  /** Nhận ảnh từ nút chọn, kéo thả hoặc dán. Đơn chưa lưu thì giữ lại trên máy. */
  async function take(list) {
    if (!cur || !cur.cfg.pics || !list.length) return; const my = cur, id = cur.order.id;
    // Trang quản trị chỉ cho hiện ảnh dạng data:, không cho blob:, nên đọc ảnh ra chữ để xem trước.
    if (cur.isNew) { const got = await Promise.all(list.map(file => new Promise(ok => { if (!/^image\//.test(file.type)) return ok({ file, url: "" }); const r = new FileReader(); r.onload = () => ok({ file, url: r.result }); r.onerror = () => ok({ file, url: "" }); r.readAsDataURL(file); }))); if (cur !== my) return; cur.hold = [...(cur.hold || []), ...got].slice(0, TEP_MAX); return drawHold(); }
    if (!canEdit(cur.order) || cur.order.source_hidden) return toast("Anh/chị chỉ xem được đơn này."); if (cur.sending) return toast("Đang gửi các ảnh trước, chờ một chút."); cur.sending = true; const say = t => { const b = $('.dinhk [data-od="dinh"]', box); if (b) { b.disabled = !!t; $("span", b).textContent = t || SAY_ADD; } };
    try { const { r, bad } = await sendFiles(`${cur.cfg.api}/orders/${id}/files`, list, i => { if (cur === my) say(`Đang gửi ${i + 1}/${list.length}`); }); if (r) my.changed = true; if (cur === my && cur.order.id === id && r) files(r.files); toast(bad.length ? bad.join(" ") : `Đã đính kèm ${list.length} tệp. Web đang xem lại trước khi cho khách thấy.`); }
    finally { my.sending = false; if (cur === my) say(""); }
  }
  const drawHold = () => { const e = $("#p-anh", box); if (e) e.outerHTML = holdBox(); };
  /** Kéo ảnh thả vào màn hình đơn, hoặc dán ảnh vừa chụp. Đang có hộp thoại mở thì thôi. */
  const mayTake = () => cur && cur.cfg.pics && form() && !$("#dlg").open && (cur.isNew || (canEdit(cur.order) && !cur.order.source_hidden));
  for (const k of ["dragover", "dragleave", "drop"]) box.addEventListener(k, e => { if (![...(e.dataTransfer?.types || [])].includes("Files")) return; e.preventDefault(); e.stopPropagation(); const on = mayTake(); for (const c of $$(".dinhk", box)) c.classList.toggle("keo", k === "dragover" && on); if (k === "drop" && on) take([...e.dataTransfer.files]); });
  document.addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])]; if (!f.length || !mayTake()) return; e.preventDefault(); take(f); });
  const later = () => { clearTimeout(soon); soon = setTimeout(paint, 450); };
  /** Mở khung xem trước, dùng khi bấm "Xem trước và đăng". */
  function look() { if (wide()) cur.side = "guest"; else cur.view = "guest"; view(); }

  // ---------- Đọc lại từ tệp, tin gốc ----------
  /** Những ô web không đụng tới khi đọc lại: việc quản lý và ghi chú của cán bộ. */
  const KEEP = new Set(["code", "source_name", "source_officer", "officer_id", "supplier", "fee_internal", "fee_plan_id", "ctv_note", "internal_note", "urgent", "fast_visa", "salary_assumed", "currency", "region", "county"]), DOI = [["age_min", "age_max"], ["salary_min", "salary_max"], ["total_income_min_ntd", "total_income_max_ntd"], ["region", "county"]];
  const laiBox = () => { const l = cur.lai, n = cur.cfg.names; if (!l) return ""; const chips = a => `<div class="chips">${a.map(k => `<button type="button" class="chip" data-od="goto" data-f="${k}">${esc(n[k] || (k === "place" ? n.county : k))}</button>`).join("")}</div>`;
    return `<section class="card lai"><p><strong>${l.done.length ? `Đã điền lại ${nf(l.done.length)} ô, chưa lưu.` : "Đọc lại ra đúng như đang có."}</strong>${l.done.length ? " So với tin gốc rồi bấm Lưu." : ""}</p>${l.done.length ? chips(l.done) : ""}${l.left.length ? `<p class="muted">Không thấy ghi trong tin, đang giữ nội dung cũ:</p>${chips(l.left)}<button type="button" class="link" data-od="dropleft">Để trống các ô này</button>` : ""}${l.done.length ? '<button type="button" class="link" data-od="reload">Bỏ, lấy lại bản đã lưu</button>' : ""}</section>`; };
  /** Vẽ lại với dữ liệu mới mà vẫn tính là chưa lưu. */
  const refill = o => { const snap = cur.snap; cur.order = o; redraw(); cur.snap = snap; for (const k of cur.lai ? cur.lai.done : []) { const e = $(`#o-${k}`, box); if (e) (e.closest(".seg") || e).classList.add("moi"); } };
  /** Điền vài ô từ chỗ khác (tệp đem so, số liệu của đơn trùng) vào màn hình đang mở. Chưa lưu, các ô vừa điền được tô để xem lại. */
  function fill(v) {
    if (!cur || cur.locked) return; const was = read(), at = k => ((k === "county" || k === "region") && !$(`#o-${k}`, box) ? "place" : k), done = [...new Set([...(cur.lai ? cur.lai.done : []), ...Object.keys(v).map(at)])], w = $(".od-w", box).scrollTop, side = $(".od-src", box), s = side ? side.scrollTop : 0;
    cur.lai = { done, left: cur.lai ? cur.lai.left : [] }; refill({ ...cur.order, ...was, ...v }); $(".od-w", box).scrollTop = w; if ($(".od-src", box)) $(".od-src", box).scrollTop = s;
  }
  async function reread() {
    const my = cur, url = `${cur.cfg.api}/orders/${cur.order.id}/reread`, b = $('[data-od="reread"]', box); let r = await api("POST", url); if (cur !== my) return; b.textContent = "Đang đọc lại...";
    try { while (r.status === "reading") { await new Promise(ok => setTimeout(ok, 1000)); if (cur !== my) return; r = await api("GET", url); if (cur !== my) return; } if (r.status !== "done") throw new Error(r.note); } finally { if (b.isConnected) b.textContent = "Đọc lại lần nữa"; }
    const was = read(), v = { ...r.values }, same = (a, b2) => String(a === null || a === undefined || a === false ? "" : a === true ? 1 : a) === String(b2 === null || b2 === undefined || b2 === false ? "" : b2 === true ? 1 : b2); for (const [a, b2] of DOI) if (a in v !== b2 in v) v[a in v ? b2 : a] = null; for (const k of ["source_name", "source_officer", "officer_id", "supplier", "code"]) delete v[k]; if (v.county && v.county === was.county) delete v.region;
    const names = cur.cfg.names, at = k => (k === "county" || k === "region") && !$(`#o-${k}`, box) ? "place" : k, done = [...new Set(Object.keys(v).filter(k => !same(v[k], was[k])).map(at))].filter(k => $(`#o-${k}`, box)), left = Object.keys(names).filter(k => !KEEP.has(k) && !(k in v) && $(`#o-${k}`, box) && !same(was[k], ""));
    cur.lai = { done, left }; refill({ ...cur.order, ...was, ...v }); $(".od-w", box).scrollTop = 0; $(".od-main", box).scrollTop = 0; if (cur.view) { cur.view = ""; view(); }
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
    try { const r = await c.load(id); if (cur !== my) return; Object.assign(cur, { order: r.order, x: r.x || {}, isNew: false, lai: null }); draw(); const w = $(".od-w", box); w.scrollTop = 0; $(".od-tt h2", box).focus({ preventScroll: true }); }
    catch (err) { if (cur !== my) return; if (!form()) { hide(); throw err; } fail(err); } finally { box.removeAttribute("aria-busy"); }
  }
  /** Đóng đơn mà đang đứng ở trang Đơn hàng thì tải lại danh sách. */
  const back = c => () => { if (reload && here() === c && T.page() === c.page) return reload(); };
  /** fill: các ô điền sẵn khi mở, chưa lưu. look: mở thẳng khung như khách xem. ids: các đơn trong danh sách đang xem để bấm trước, sau. queue: đang duyệt đơn chờ, đăng xong thì mở đơn kế tiếp. */
  async function open(id, { ids = null, queue = false, done = null, look = false, fill: put = null } = {}) {
    const was = cur; if (cur && !(await leave({ swap: true }))) return; const c = here(); cur = { cfg: c, ids: ids && ids.includes(Number(id)) ? [...ids] : null, queue, done: done || (was && was.done) || back(c), changed: !!was && !!was.changed, view: look && !wide() ? "guest" : "", side: look ? "guest" : "" };
    box.innerHTML = '<p class="boot">Đang mở đơn...</p>'; show(); await load(Number(id)); if (put && cur && cur.order && cur.order.id === Number(id) && !cur.locked) { fill(put); toast("Đã điền số liệu mới, chưa lưu. Xem lại rồi bấm Lưu."); }
  }
  async function create(draft = {}, { title = "Tạo đơn mới", done = null, focus = "title" } = {}) {
    const was = cur; if (cur && !(await leave({ swap: true }))) return; const c = here(), blank = await c.blank(); cur = { cfg: c, isNew: true, title, ids: null, changed: !!was && !!was.changed, done: done || (was && was.done) || back(c), order: { ...blank.order, ...draft }, x: blank.x || {}, view: "", side: "" }; draw(); show(); view(); const e = $(`#o-${focus}`, box); if (e && wide()) e.focus();
  }
  async function clone(id) { const c = here(), o = (await api("GET", `${c.api}/orders/${id}`)).order, keep = Object.fromEntries(c.keep.map(k => [k, o[k]])); await create(keep, { title: "Đơn mới, chép từ đơn cũ", focus: c.first }); toast("Đã chép. Điền lại những ô riêng của đơn này."); }

  /** Lưu những gì đang gõ. Lỗi thì ném ra để nơi gọi hiện. */
  async function store(publish = false, compared = false) {
    const c = cur.cfg, my = cur, mark = compared ? { compared: true } : {};
    if (cur.isNew) {
      const r = await api("POST", `${c.api}/orders`, { ...read(), publish, ...mark }), hold = (cur.hold || []).map(x => x.file); cur.changed = true; cur.hold = []; if (!hold.length) return r.order;
      const { bad } = await sendFiles(`${c.api}/orders/${r.order.id}/files`, hold, i => toast(`Đã lưu đơn, đang gửi ảnh ${i + 1}/${hold.length}`)); return { ...r.order, bad, sent: hold.length - bad.length };
    }
    if (!dirty()) return cur.order; const r = await api("PATCH", `${c.api}/orders/${cur.order.id}`, { ...read(), version: cur.order.version, ...mark }); if (cur !== my) return r.order; cur.changed = true; cur.order = { ...cur.order, ...r.order }; cur.snap = JSON.stringify(read()); return cur.order;
  }
  const fail = err => { const e = $(".od-f:not(.hidden) .err", box); if (!e) return toast(err.message); e.textContent = err.message; e.hidden = false; if (err.code === "STALE") e.insertAdjacentHTML("beforeend", ' <button type="button" class="link" data-od="reload">Mở bản mới nhất</button>'); if (err.code === "DUPLICATE" && err.data && err.data.order_id) e.insertAdjacentHTML("beforeend", ` <button type="button" class="link" data-od="other" data-id="${err.data.order_id}">Mở đơn đó</button>`); };
  /** Đăng mà còn thiếu ô: tô các ô đó và đưa tới ô đầu tiên. Đơn mới thì chỉ tô, không vẽ lại, để giữ những gì đang gõ. */
  const need = err => {
    if (!cur.isNew) { redraw(); fail(err); } const list = Object.entries(cur.cfg.required()).filter(([l]) => err.message.includes(l)).map(([, f]) => $(`#o-${f}`, box)).filter(Boolean);
    list.forEach(e => (e.closest(".seg") || e).classList.add("miss")); if (list.length) jump(list[0].closest(".f") || list[0]);
  };
  const redraw = () => { const w = $(".od-w", box), at = w.scrollTop; draw(); $(".od-w", box).scrollTop = at; };
  async function submit(how, compared = false) {
    const my = cur, wasNew = cur.isNew; let o;
    // Đang nhập một đơn trùng đơn đã có: đặt hai đơn cạnh nhau, cán bộ xem rồi mới lưu thành đơn riêng.
    try { o = await store(how === "publish", compared); } catch (err) { if (compared || !(T.SO.near(err) || T.SO.same(err))) throw err; return T.SO.draft({ ...cur.order, ...read() }, err.data.order_id, err.data.score, how === "publish" ? "Vẫn đăng đơn này" : "Vẫn lưu thành đơn riêng", () => submit(how, true)); }
    if (cur !== my) return;
    if (wasNew) { hide(); return toast(`Đã ${how === "publish" ? "đăng" : "lưu"} đơn ${o.code}${o.sent ? ` kèm ${o.sent} ảnh, tệp` : ""}.${o.bad && o.bad.length ? ` Chưa gửi được: ${o.bad.join(" ")}` : ""}`); }
    cur.lai = null; if (how !== "publish") { redraw(); return toast("Đã lưu."); } try { await api("POST", `${cur.cfg.api}/orders/${o.id}/publish`); }
    catch (err) { if (["ABROAD", "HOME"].includes(err.code)) redraw(); if (!T.SO.near(err)) throw err; redraw(); if (o.status === "closed") return lai(cur.cfg, o, err, () => (cur === my ? moved("Đã đăng đơn lên web.") : null)); return T.SO.open(`o${o.id}`, how2 => (cur !== my || how2 === "edit" ? null : moved(how2 === "keep" ? "Đã bỏ đơn trùng." : "Đã đăng thành đơn riêng."))); }
    await moved("Đã đăng đơn lên web.");
  }
  /** Đơn vừa rời khỏi hàng chờ duyệt: mở đơn kế tiếp, hết thì về danh sách. Không phải đang duyệt lần lượt thì ở lại đơn. */
  async function moved(say) {
    cur.changed = true; if (!cur.queue || !cur.ids) { toast(say); return load(cur.order.id); } const at = cur.ids.indexOf(cur.order.id); cur.ids.splice(at, 1);
    if (!cur.ids.length) { hide(); return toast(`${say} Hết đơn chờ duyệt.`); } toast(`${say} Sang đơn kế tiếp.`); cur.view = ""; cur.side = ""; return load(cur.ids[Math.min(at, cur.ids.length - 1)]);
  }

  const jump = el => { if (!el) return; const w = $(".od-w", box); if (cur.view) { cur.view = ""; view(); } const main = $(".od-main", box), pane = wide() && getComputedStyle(main).overflowY === "auto" ? main : w; pane.scrollTo({ top: el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 12, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const view = () => {
    const w = $(".od-w", box), v = cur.view, side = $(".od-src", box); form().dataset.view = v; w.dataset.view = v; w.scrollTop = 0; if (side) { side.dataset.side = cur.side; side.scrollTop = 0; }
    $$(".od-v", box).forEach(b => b.setAttribute("aria-pressed", b.dataset.v === v)); $$(".od-tabs button", box).forEach(b => b.setAttribute("aria-pressed", b.dataset.s === cur.side)); const ready = seen();
    $$('[value="publish"]', box).forEach(b => { b.textContent = ready ? b.dataset.say : "Xem trước và đăng"; }); if (ready) paint();
    for (const e of $$("[data-nho]", box)) if (!e.dataset.mo && e.getClientRects().length) { e.dataset.mo = 1; T.TEP.thumb(e, cur.cfg.api, { id: e.dataset.id, kind: e.dataset.k }); }
    (async () => { for (const e of $$("[data-tep]", box)) if (!e.dataset.mo && e.getClientRects().length) { e.dataset.mo = 1; await T.TEP.put(e, cur ? cur.cfg.api : "", { id: e.dataset.tep, kind: e.dataset.k, name: e.dataset.n }); if (!cur) return; } })();
  };
  const DO = {
    close: () => leave(), posts: async () => { if (!dirty() || (await ask())) return T.BD.open(cur.order); }, fill: async () => { if (!dirty() || (await ask())) return run(cur.order, "close", () => { cur.changed = true; return load(cur.order.id); }); }, reload: () => load(cur.order.id), view: d => { cur.view = cur.view === d.v ? "" : d.v; view(); }, side: d => { cur.side = pane = d.s; view(); }, card: d => { cur.card = d.c; $$(".chon2 button", box).forEach(b => b.setAttribute("aria-pressed", b.dataset.c === d.c)); return paint(); }, reread,
    dropleft: () => { const o = { ...cur.order, ...read() }; for (const k of cur.lai.left) o[k] = null; cur.lai = { done: [...cur.lai.done, ...cur.lai.left], left: [] }; refill(o); }, jump: d => jump($(`#p-${d.p}`, box)), compare,
    cross: () => { const stay = !!cur.queue && !!cur.ids && cur.ids.length > 1; cross([cur.order], () => moved("Đã chuyển sang bên kia."), stay); }, veloan: async () => { const t = cur.order.raw_text; if (await leave({ nav: true })) await T.setSide("dai_loan", () => "scan", { tab: "dan", text: t }); },
    twins: async () => { cur.side = "src"; if (!wide()) cur.view = "src"; view(); if (!$("#od-cmp .cmp-n", box)) await compare(); const e = $(".giong", box); if (e) e.scrollIntoView({ block: "start" }); }, menu: () => menu(cur.order, async k => (k === "archive" || k === "publish" ? moved(DONE[k]) : (cur.changed = true, load(cur.order.id)))),
    goto: d => { const e = $(`#o-${d.f}`, box); if (!e) return; jump(e.closest(".f") || e); const x = e.matches("input, select, textarea") ? e : $("input", e) || e; x.focus({ preventScroll: true }); if (/^(?:text|)$/.test(x.type || "") || x.matches("textarea")) try { x.setSelectionRange(x.value.length, x.value.length); } catch { /* ô không có con trỏ */ } },
    step: async d => { const to = cur.ids[cur.ids.indexOf(cur.order.id) + Number(d.d)]; if (to && (!dirty() || (await ask()))) await load(to); },
    movefee: () => { const a = $("#o-fee_text", box), b = $("#o-fee_internal", box); b.value = [b.value.trim(), a.value.trim()].filter(Boolean).join("; "); a.value = ""; later(); toast("Đã chuyển. Nhớ bấm Lưu."); },
    dinh: attach, khach: async d => { const my = cur, r = await api("POST", `${cur.cfg.api}/orders/${cur.order.id}/files/${d.id}/khach`, { show: d.v === "1" }); if (cur !== my) return; files(r.files); toast(d.v === "1" ? "Khách xem được tệp này." : "Đã ẩn với khách."); },
    khachs: async () => { const my = cur, l = plain(); let r = null; for (const f of l) { r = await api("POST", `${my.cfg.api}/orders/${my.order.id}/files/${f.id}/khach`, { show: true }); if (cur !== my) return; } if (r) files(r.files); toast(`Khách xem được thêm ${nf(l.length)} ảnh.`); },
    botep: d => { const my = cur; confirmBox("Bỏ tệp này khỏi đơn?", `${d.n} sẽ không còn trong đơn, khách cũng không xem được nữa. Tệp không dùng cho đơn khác thì bị xóa khỏi máy giữ web.`, "Bỏ tệp", async () => { const r = await api("DELETE", `${my.cfg.api}/orders/${my.order.id}/files/${d.id}`); if (cur === my) files(r.files); toast("Đã bỏ tệp khỏi đơn."); }); },
    file: d => T.TEP.open(cur.cfg.api, { id: d.id, kind: d.k, name: d.n }, (cur.order.files || []).filter(f => f.on_disk)), botam: d => { cur.hold.splice(Number(d.i), 1); drawHold(); }, other: d => open(d.id, { done: cur.done }), twin: () => run(cur.order, "archive", () => moved("Đã lưu trữ đơn trùng."))
  };
  box.addEventListener("click", async e => { const b = e.target.closest("[data-od]"); if (!b || b.disabled || !cur) return; b.disabled = true; try { await DO[b.dataset.od](b.dataset); } catch (err) { toast(err.message); } finally { b.disabled = b.dataset.od === "step" && !b.isConnected; } });
  box.addEventListener("submit", async e => {
    e.preventDefault(); if (!cur || cur.saving) return; const how = e.submitter?.value || "save", my = cur; if (how === "publish" && $(".od-khach", box) && !seen()) return look(); const btns = $$(".od-h button, .od-f button", box); my.saving = true; $(".od-f .err", box).hidden = true; btns.forEach(b => { b.dataset.was = b.disabled; b.disabled = true; });
    try { await submit(how); } catch (err) { if (cur === my) { fail(err); if (err.code === "MISSING_FIELDS") need(err); } } finally { my.saving = false; btns.forEach(b => { b.disabled = b.dataset.was === "true"; }); }
  });
  // Điền xong ô nào thì dấu nhắc của ô đó tự đổi màu, để thấy ngay còn thiếu gì.
  const tick = e => { const n = e.target.name; if (!n) return; const b = $(`.dai [data-f="${n}"]`, box); if (b) b.classList.toggle("ok", e.target.type === "radio" ? !!e.target.value : !!e.target.value.trim()); }; box.addEventListener("input", tick); box.addEventListener("change", tick);
  // Đang mở khung như khách xem thì gõ tới đâu khung đổi tới đó.
  const typed = e => { if (e.target.name) later(); }; box.addEventListener("input", typed); box.addEventListener("change", typed);
  document.addEventListener("keydown", e => {
    if (!cur || $("#dlg").open) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); const b = $('.od-h [value="save"]', box); if (b && form()) form().requestSubmit(b); } else if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); leave(); }
  });

  return { add, SIDES, list, board, boardActs, boardGaps, rows, rowActs, open, create, leave, hide, busy: () => !!cur, state, NO_FILTER, selfPost, icon, failed };
};
