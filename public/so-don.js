/**
 * So hai đơn giống nhau, dùng chung cho hai bên: khung Đơn trùng ở trang Lấy đơn (từng cặp một, xong cặp này tự sang cặp kế), hộp so sánh khi bấm Đăng một đơn trùng.
 * Nạp trước don-hang.js. Đơn nào là trùng, ai được quyết định đều do máy chủ trả lời (server/duplicates.js); ở đây chỉ bày hai đơn cạnh nhau.
 */
window.TWSoDon = T => {
  const { $, $$, esc, nf, when, may, api, toast, dialog, st } = T;
  const SUPPLIER = { company: "Công ty", other: "Đơn vị khác" }, YES_NO = ["urgent", "fast_visa", "salary_assumed"], blank = v => v === null || v === undefined || v === "", cfg = () => T.DON.SIDES[T.side()];
  const LIVE = { published: "Đơn đang đăng", pending: "Đơn đang chờ duyệt", closed: "Đơn đã hết hạn", archived: "Đơn đang lưu trữ" };

  // ---------- Bảng so từng ô ----------
  const say = (c, k, o) => (k === "officer_id" ? o.officer_name || "Chưa giao ai" : k === "supplier" ? SUPPLIER[o[k]] || "Chưa rõ" : blank(o[k]) ? "Chưa ghi" : c.tris.includes(k) || YES_NO.includes(k) ? (Number(o[k]) ? "Có" : "Không") : k === "docs" && Array.isArray(o[k]) ? o[k].join("\n") || "Chưa ghi" : typeof o[k] === "number" ? nf(o[k]) : o[k]);
  const MANY = 6, LOCKED = "Có khả năng trùng với đơn của cán bộ khác. Người phụ trách đơn mới sẽ chọn, hoặc Super Admin, quản lý được xem nguồn.";
  /** heads: tên hai cột. Ô khác nhau hiện trước và tô màu, ô giống nhau gập lại. few: chỉ bày sẵn mấy chỗ khác đầu tiên, còn lại bấm mới mở. */
  function table(c, mine, old, heads, few = false) {
    const rows = Object.entries(c.names).filter(([k]) => k in old).map(([k, l]) => ({ l, a: String(say(c, k, mine)), b: String(say(c, k, old)) })).filter(r => r.a !== "Chưa ghi" || r.b !== "Chưa ghi"), diff = rows.filter(r => r.a !== r.b), same = rows.filter(r => r.a === r.b);
    const draw = (list, cls) => `<table class="t cmp${cls}"><thead><tr><th></th><th>${esc(heads[0])}</th><th>${esc(heads[1])}</th></tr></thead><tbody>${list.map(r => `<tr><td>${esc(r.l)}</td><td>${esc(r.a)}</td><td>${esc(r.b)}</td></tr>`).join("")}</tbody></table>`;
    return `${diff.length ? `<p class="cmp-n"><strong>${diff.length} chỗ khác nhau</strong></p>${draw(few && diff.length > MANY + 1 ? diff.slice(0, MANY) : diff, " khac")}${few && diff.length > MANY + 1 ? `<details><summary>Xem thêm ${diff.length - MANY} chỗ khác nhau</summary>${draw(diff.slice(MANY), " khac")}</details>` : ""}` : '<p class="cmp-n"><strong>Các ô chính giống hệt nhau.</strong></p>'}${same.length ? `<details><summary>Xem ${same.length} ô giống nhau</summary>${draw(same, "")}</details>` : ""}`;
  }
  /** Đơn này từ đâu ra: nguồn, người đăng, ngày, ai phụ trách. */
  const from = v => v.source_hidden ? [`Nguồn: ${v.source_hidden}`, v.id && v.officer_name && `Phụ trách: ${v.officer_name}`].filter(Boolean) : [v.source_name && `Nguồn: ${v.source_name}`, v.poster && `Người đăng tin: ${v.poster}`, v.posted_at && `Tin đăng ${when(v.posted_at)}`, v.published_at && v.status === "published" && `Lên web ${when(v.published_at)}`, v.id && `Phụ trách: ${v.officer_name || "chưa giao ai"}`].filter(Boolean);
  /** Ảnh, tệp của đơn, bấm là xem to. Ảnh nhỏ được tải sau khi khung đã hiện (fill). */
  const pics = list => (list.length ? `<div class="sd-a">${list.slice(0, 4).map(f => `<button type="button" data-tep="${f.id}" data-k="${esc(f.kind)}" data-n="${esc(f.name)}" aria-label="Xem ${esc(f.name)}">${esc(f.kind.toUpperCase())}</button>`).join("")}${list.length > 4 ? `<span class="muted">và ${list.length - 4} tệp</span>` : ""}</div>` : "");
  function fill(el) {
    const at = cfg().api;
    for (const b of $$(".sd-a [data-tep]", el)) { b.onclick = () => T.TEP.open(at, { id: b.dataset.tep, kind: b.dataset.k, name: b.dataset.n }); T.TEP.thumb(b, at, { id: b.dataset.tep, kind: b.dataset.k }); }
  }
  const card = (v, head) => `<div class="sd-c"><span class="sd-h">${esc(head)}</span><strong>${v.code ? `${esc(v.code)} – ` : ""}${esc(v.title)}</strong><ul>${from(v).map(x => `<li>${esc(x)}</li>`).join("")}${(v.again || []).length ? `<li>Cũng thấy ở: ${v.again.slice(0, 3).map(a => esc(a.group_name)).join(", ")}</li>` : ""}</ul>${pics(v.files || [])}</div>`;
  const raw = (v, head) => (v.order && v.order.raw_text ? `<details><summary>${esc(head)}: tin gốc</summary><pre class="raw">${esc(v.order.raw_text)}</pre></details>` : "");
  /** p: { score, mine, old }, mỗi bên có thông tin nguồn và order là nội dung đơn. */
  const pair = (p, first, few = false) => { const l = p.old.order && p.old.order.is_filled ? "Đơn đã tuyển xong" : LIVE[p.old.status] || "Đơn đã có"; return `<div class="sd-2">${card(p.mine, first)}${card(p.old, l)}</div>${table(cfg(), p.mine.order, p.old.order, [first, l], few)}${raw(p.mine, first)}${raw(p.old, l)}`; };
  const side = o => { const s = o.origin || {}; return { id: o.id, code: o.code, title: o.title, status: o.status, source_name: s.source_name, poster: s.poster, posted_at: s.posted_at || o.created_at, published_at: o.published_at, officer_name: o.officer_name, again: s.again || [], source_hidden: o.source_hidden || "", order: o }; };

  /** Đơn trùng là của cán bộ khác: nút gửi câu hỏi tới người phụ trách. Chỉ web hai tab có (phoi-hop.js). */
  /** Người phụ trách đơn mới tự chọn liên hệ người phụ trách đơn đang có, hay đăng đơn của mình. Chọn gì thì đơn cũ cũng giữ nguyên, và web không tự đăng thay. */
  const self = p => p.can && (p.own || !may("orders.publish")), toi = (p, a, b) => (self(p) ? a : b);
  const ask = (p, attr, kind) => (T.PH && p.old.id && !p.old.mine && p.old.officer_name ? `<button type="button" class="btn btn-${kind}" ${attr}>Liên hệ ${esc(p.old.officer_name)}</button>` : "");
  const lead = p => { if (!self(p)) return p.can ? "" : `<p class="muted">${!T.PH ? "Quản lý hoặc biên tập sẽ quyết định." : p.locked ? LOCKED : "Người phụ trách đơn mới, quản lý hoặc biên tập sẽ quyết định."}</p>`; const l = (LIVE[p.old.status] || "Đơn đã có"), who = p.old.officer_name; return `<div class="warn sd-t"><span>${p.old.mine ? `${l} cũng do anh/chị phụ trách.` : who ? `${l} do <strong>${esc(who)}</strong> phụ trách.` : `${l} chưa có người phụ trách.`} Web không tự đăng đơn giống nhau. Anh/chị chọn ${who && !p.old.mine ? `liên hệ ${esc(who)}, hoặc ` : ""}đăng đơn của mình. Đơn cũ luôn giữ nguyên.</span></div>`; };
  const hoiBtn = (p, attr) => (T.PH ? T.PH.twinBtn(p, attr) : ""), hoi = (d, p) => { const b = $("[data-hoi]", d); if (b) b.onclick = () => T.PH.twin(p).catch(err => toast(err.message)); };

  // ---------- Hộp so sánh, bấm là quyết định luôn ----------
  /** key: "o12" là đơn số 12, "i34" là tin trùng trong nhóm Zalo. done(việc vừa chọn, đơn) được gọi sau khi máy chủ làm xong. */
  async function open(key, done = () => {}) {
    const c = cfg(), url = `${c.api}/duplicates/${key}`, p = await api("GET", url), can = p.waiting && p.can, top = p.score >= 95, live = p.old.status === "published";
    const d = dialog({ title: `${p.locked ? "Có khả năng trùng, giống" : "Giống nhau"} ${p.score}%`, body: `${p.waiting ? lead(p) : ""}${T.SD ? T.SD.kind(p) : ""}${pair(p, "Đơn trùng")}${can && T.SD ? T.SD.why(p) : ""}`, foot: can ? `<button class="btn ${p.score === 100 && !self(p) ? "btn-brand" : "btn-outline"}" value="keep">${toi(p, "Bỏ đơn của tôi", `${live ? "Giữ đơn đang đăng" : "Giữ đơn cũ"}, bỏ đơn trùng`)}</button><button class="btn btn-outline" value="edit">Sửa rồi đăng</button><button class="btn ${p.score === 100 || (self(p) && top) ? "btn-outline" : "btn-brand"}" value="publish">${toi(p, "Đăng đơn của tôi", "Vẫn đăng đơn này")}</button>${ask(p, "data-lh", self(p) && top ? "brand" : "outline")}` : `<button type="button" class="btn btn-outline" data-close>Đóng</button>${hoiBtn(p, "data-hoi")}`,
      onSubmit: async (f, how) => {
        const r = await api("POST", url, { action: how, ...(f.elements.reason ? { reason: f.elements.reason.value.trim() } : {}) }); toast(r.action === "keep" ? "Đã bỏ đơn trùng, giữ đơn cũ." : r.action === "publish" ? "Đã đăng thành đơn riêng." : r.note || "Mở đơn để sửa."); await done(r.action, r.order);
      } });
    fill(d); hoi(d, p); const lh = $("[data-lh]", d); if (lh) lh.onclick = () => T.PH.contact(p, () => open(key, done)).catch(err => toast(err.message));
  }
  /** Đơn đang gõ, chưa có trên máy chủ, trùng với đơn số oldId: xem hai đơn rồi mới lưu thành đơn riêng. yes(): lưu lại với dấu đã so. */
  async function draft(mine, oldId, score, label, yes, first = "Đơn đang nhập") {
    const old = side((await api("GET", `${cfg().api}/orders/${oldId}`)).order), me = { ...side({ ...mine, id: null, origin: { source_name: mine.source_name, poster: mine.source_officer } }), order: mine };
    const p = { mine: me, old: { ...old, officer_name: old.officer_name || old.order.owner_name || "", mine: old.order.officer_id === T.me().id }, score: score || 100 }, show = () => draft(mine, oldId, score, label, yes, first).catch(err => toast(err.message)), d = dialog({ title: `Giống nhau ${score || 100}%`, body: pair(p, first), foot: `<button type="button" class="btn btn-outline" data-close>Quay lại</button>${ask(p, "data-lh", "outline")}<button class="btn btn-brand">${esc(label)}</button>`, onSubmit: yes }), lh = $("[data-lh]", d); if (lh) lh.onclick = () => T.PH.contact(p, show).catch(err => toast(err.message));
  }

  // ---------- Khung đơn trùng ở trang Lấy đơn ----------
  /** Vẽ vào el, trả { load, acts }. Hai đơn nằm cạnh nhau ngay trong trang, quyết định xong thì hiện cặp kế tiếp. changed(): đơn vừa đổi, trang ngoài tải lại phần của mình. */
  function box(el, ok, changed) {
    let data = { items: [], total: 0, near: 0 }, key = "", shown = "", now = null; const why = () => { const e = $("#lo-w", el); return e ? { reason: e.value.trim() } : {}; };
    const at = () => `${cfg().api}/duplicates`, pos = () => Math.max(0, data.items.findIndex(x => x.key === key));
    const again = () => Promise.all([load(), changed()]), after = async (how, o) => { await again(); if (how === "edit" && o) await T.DON.open(o.id, { done: again }); };
    const load = async () => {
      const r = await api("GET", `${at()}?all=1`).catch(() => null); if (!r || !ok()) return; const was = pos(); data = r; el.classList.toggle("hidden", !r.items.length);
      if (!r.items.length) { key = shown = ""; el.innerHTML = ""; return; }
      if (!r.items.some(x => x.key === key)) key = r.items[Math.min(was, r.items.length - 1)].key;
      await draw();
    };
    const draw = async () => {
      const i = pos(), n = data.items.length, one = data.items[i], sure = data.items.filter(x => x.same && x.can), sig = JSON.stringify([key, data.total, data.near, one]); if (sig === shown) return;
      const p = await api("GET", `${at()}/${key}`).catch(() => null); if (!ok() || key !== one.key) return; shown = sig; now = p;
      const live = one.old.status === "published", me = self(one), keep = `<button class="btn ${one.same && !me ? "btn-brand" : "btn-outline"}" data-act="sdo" data-h="keep">${me ? "Bỏ đơn của tôi" : `${live ? "Giữ đơn đang đăng" : "Giữ đơn cũ"}, bỏ đơn này`}</button>`, post = `<button class="btn ${one.same ? "btn-outline" : "btn-brand"}" data-act="sdo" data-h="publish">${me ? "Đăng đơn của tôi" : "Đăng thành đơn riêng"}</button>`, call = ask(one, 'data-act="sdlh"', me && one.same ? "brand" : "outline"), edit = '<button class="btn btn-outline" data-act="sdo" data-h="edit">Sửa rồi đăng</button>';
      const nav = n > 1 ? `<div class="row sd-nav"><button class="btn btn-outline btn-sm" data-act="sdgo" data-d="-1" ${i ? "" : "disabled"}>Cặp trước</button><span class="muted">${i + 1}/${nf(n)}</span><button class="btn btn-outline btn-sm" data-act="sdgo" data-d="1" ${i < n - 1 ? "" : "disabled"}>Cặp sau</button></div>` : "";
      const foot = !p ? "" : !one.can ? `${lead(one)}${hoiBtn(one, 'data-act="sdhoi"')}` : `${T.SD ? T.SD.why(p) : ""}<div class="row sd-b">${T.SD && T.SD.canUpdate(p) ? '<button class="btn btn-brand" data-act="sdmoi">Đưa số liệu mới vào đơn cũ</button>' : ""}${me ? call + post + edit + keep : (one.same ? keep + post : post + keep) + edit + call}</div>`;
      el.innerHTML = `<div class="head"><h2>Đơn trùng cần so (${nf(n)})</h2>${nav}</div>
        <p class="sd-m"><b>${one.score ? `Giống ${one.score}%` : "Có thể trùng"}</b> <span class="muted">${one.must ? `Từ ${data.level}% trở lên web không tự đăng, kể cả khi đang bật Tự động đăng.` : "Chỉ gần giống, có thể là đơn khác. Xem các chỗ khác nhau rồi chọn."}</span></p>${one.can ? lead(one) : ""}${p && T.SD ? T.SD.kind(p) : ""}${p ? pair(p, "Đơn mới lấy về", true) : '<p class="muted">Cặp này vừa có người xử lý.</p>'}
        ${foot}${sure.length > 1 ? `<button class="link sd-all" data-act="sdall">Giữ hết đơn cũ, bỏ ${nf(sure.length)} đơn trùng từ ${data.same}%</button>` : ""}`;
      fill(el);
    };
    const SAID = { keep: "Đã bỏ đơn trùng, giữ đơn cũ.", publish: "Đã đăng thành đơn riêng." };
    return { load, count: () => data.items.length, acts: {
      sdgo: async d => { key = data.items[Math.min(data.items.length - 1, Math.max(0, pos() + Number(d.d)))].key; await draw(); },
      sdhoi: () => T.PH.twin(data.items[pos()]), sdlh: () => T.PH.contact(data.items[pos()]),
      sdmoi: () => T.SD.update(now, again),
      sdo: async d => { const r = await api("POST", `${at()}/${key}`, { action: d.h, ...why() }); toast(SAID[r.action] || r.note || "Mở đơn để sửa."); await after(r.action, r.order); },
      sdall: () => { const keys = data.items.filter(x => x.same && x.can).map(x => x.key); T.confirmBox(`Bỏ ${nf(keys.length)} đơn trùng?`, "Đơn cũ trên web giữ nguyên. Đơn trùng đã tạo thì chuyển vào Lưu trữ, khôi phục lại được.", "Bỏ các đơn trùng", async () => { const r = await api("POST", `${at()}/keep-all`, { keys, ...why() }); toast(`Đã bỏ ${nf(r.ok)} đơn trùng.`); await after("keep"); }); }
    } };
  }

  return { table, say, open, draft, box, near: err => err.code === "NEAR_DUPLICATE", same: err => err.code === "DUPLICATE" && err.data && err.data.order_id };
};
