/**
 * Yêu cầu phối hợp, chỉ có ở web hai tab: hỏi người phụ trách một đơn mà mình không xem được nguồn (server/requests.js).
 * Nạp trước admin.js, sau các tệp dùng chung. Ba chỗ hiện: thẻ trong màn hình đơn (sheet), cảnh báo đơn trùng (twin), hai danh sách ở Tổng quan (panel).
 * Ai được hỏi, câu hỏi tới ai, có nói tên người phụ trách hay không đều do máy chủ quyết định; ở đây chỉ bày ra.
 */
window.TWPhoiHop = T => {
  const { esc, nf, when, api, toast, dialog, confirmBox, badge, act } = T, at = (side = T.side()) => (side === "chau_au" ? "/admin/eu" : "/admin"), NOBODY = "Chưa giao cho ai", where = () => (T.visiting() ? "đầu trang Đơn hàng" : "trang Hôm nay");
  Object.assign(T.NAMES, { muc_do: "Mức độ" });

  // ---------- Một câu hỏi ----------
  const line = t => `<p class="ph-q">${esc(t)}</p>`, gap = x => (x.urgent ? '<span class="ph-g">Gấp</span>' : ""), btn = (k, x, t, kind = "outline") => `<button type="button" class="btn btn-${kind} btn-sm" data-act="${k}" data-id="${x.id}">${t}</button>`;
  /** full: kèm tên đơn, dùng ở Tổng quan. Trong màn hình đơn thì không cần. */
  function item(x, full) {
    const open = x.state === "open", head = `<div class="ph-t">${gap(x)}${full ? `<button type="button" class="link" data-act="phdon" data-id="${x.order.id}">${esc(x.order.code)} – ${esc(x.order.title)}</button>` : ""}<span class="muted">${x.mine ? "Anh/chị hỏi" : `${esc(x.from)} hỏi`} ${esc(when(x.at))}</span></div>${line(x.question)}`;
    const said = open ? "" : `<div class="ph-a${x.state === "refused" ? " khong" : ""}"><strong>${esc(x.by)} ${x.state === "refused" ? "từ chối" : "trả lời"}</strong> <span class="muted">${esc(when(x.done_at))}</span>${line(x.answer)}</div>`;
    if (!x.mine) return `<li class="ph-i${x.urgent && open ? " gap" : ""}">${head}${x.passed ? `<p class="muted ph-n">Câu hỏi được chuyển cho quản lý.${x.note ? ` Lời nhắn: ${esc(x.note)}` : ""}</p>` : ""}${said}${open ? `<div class="ph-b">${btn("phtl", x, "Trả lời", "brand")}${x.can_pass ? btn("phql", x, "Chuyển quản lý") : ""}${btn("phtc", x, "Từ chối")}</div>` : ""}</li>`;
    const wait = x.yours ? "Đơn này nay do anh/chị phụ trách, không cần chờ trả lời nữa." : x.passed ? "Đã chuyển cho quản lý, đang chờ trả lời." : `Đang chờ ${x.to === "Người phụ trách đơn" ? "người phụ trách đơn" : esc(x.to)} trả lời.`;
    return `<li class="ph-i${x.unseen ? " moi" : ""}">${head}${open ? `<p class="muted ph-n">${wait}</p><div class="ph-b">${btn("phbo", x, "Bỏ câu hỏi")}</div>` : said}${x.unseen ? `<div class="ph-b">${btn("phxem", x, "Đã xem")}</div>` : ""}</li>`;
  }
  const ul = (list, full) => `<ul class="ph-l">${list.map(x => item(x, full)).join("")}</ul>`;

  // ---------- Gửi, trả lời ----------
  const area = (label, ph, max, more = "") => `<div class="f"><label for="ph-x">${label}</label><textarea class="textarea" id="ph-x" name="text" rows="4" maxlength="${max}" placeholder="${esc(ph)}"></textarea></div>${more}`;
  const foot = label => `<button type="button" class="btn btn-outline" data-close>Thôi</button><button class="btn btn-brand">${label}</button>`;
  /** o: { id, code, source_hidden }. preset: câu gợi ý khi hỏi từ cảnh báo đơn trùng. done(dữ liệu mới của đơn) chạy sau khi gửi. */
  async function ask(o, preset = "", done = () => {}) {
    const side = T.side(), url = `${at(side)}/orders/${o.id}/asks`, cur = await api("GET", url), sent = cur.mine.find(x => x.state === "open");
    if (sent) { const d = dialog({ title: `Đã hỏi về đơn ${o.code}`, body: ul([sent]), foot: '<button type="button" class="btn btn-outline" data-close>Đóng</button>' }); act(d.querySelector(".dlg-b"), acts(() => cur, async () => { d.close(); done(await api("GET", url)); })); return; }
    if (!cur.can_ask) throw new Error("Anh/chị đang xem được nguồn của đơn này nên không cần gửi yêu cầu phối hợp.");
    dialog({ title: `Yêu cầu phối hợp về đơn ${o.code}`, body: `<p style="margin:0 0 12px;">${o.source_hidden === NOBODY ? "Đơn chưa có người phụ trách nên câu hỏi tới Super Admin." : "Web tự chuyển câu hỏi tới người phụ trách đơn."} Người nhận thấy tên anh/chị.</p>${area("Câu hỏi", "Ví dụ: Đơn này còn nhận người không? Tôi có 2 lao động phù hợp.", 1000, '<label class="check"><input type="checkbox" name="urgent"> <span>Cần trả lời gấp</span></label><p class="muted" style="margin:8px 0 0;">Không ghi tên, số điện thoại của khách.</p>')}`, foot: foot("Gửi câu hỏi"),
      onSubmit: async f => { const r = await api("POST", url, { question: f.elements.text.value, urgent: f.elements.urgent.checked }); toast(`Đã gửi. Câu trả lời hiện ở ${where()}, mục Tôi đã hỏi.`); look(); done(r); } }).querySelector("textarea").value = preset;
  }
  /** Các nút trên từng câu hỏi. get(): dữ liệu đang hiện; after(): tải lại chỗ đang xem. */
  function acts(get, after) {
    const find = d => { const r = get(); return [...(r.waiting || []), ...(r.mine || []), ...(r.done || [])].find(x => x.id === Number(d.id)); }, send = async (x, action, text) => { await api("POST", `${at()}/asks/${x.id}`, { action, text }); look(); await after(); };
    const reply = (action, title, label, ph, button, hint, said) => d => { const x = find(d); dialog({ title, body: `<div class="ph-d">${gap(x)}<strong>${esc(x.from)}</strong> hỏi về đơn ${esc(x.order.code)}:${line(x.question)}</div>${area(label, ph, action === "pass" ? 1000 : 2000)}<p class="muted" style="margin:8px 0 0;">${hint}</p>`, foot: foot(button), onSubmit: async f => { await send(x, action, f.elements.text.value); toast(said); } }); };
    return {
      phtl: reply("answer", "Trả lời", "Câu trả lời", "Viết câu trả lời", "Gửi trả lời", "Người hỏi chỉ thấy những gì anh/chị viết ở đây, không xem thêm được nguồn đơn.", "Đã gửi trả lời."),
      phql: reply("pass", "Chuyển quản lý", "Lời nhắn cho quản lý (không bắt buộc)", "Ví dụ: nhờ anh/chị quyết định giúp", "Chuyển quản lý", "Người hỏi được báo là câu hỏi đã chuyển cho quản lý, không thấy lời nhắn này.", "Đã chuyển cho quản lý."),
      phtc: reply("refuse", "Từ chối", "Lý do", "Ví dụ: đơn này khách yêu cầu giữ kín", "Từ chối", "Người hỏi sẽ thấy lý do này.", "Đã từ chối."),
      phbo: d => confirmBox("Bỏ câu hỏi này?", "Người nhận sẽ không thấy câu hỏi nữa.", "Bỏ câu hỏi", () => send(find(d), "withdraw")),
      phxem: d => send(find(d), "seen"),
      phdon: d => T.DON.open(d.id, { done: after })
    };
  }

  // ---------- Trong màn hình đơn ----------
  /** el: thẻ trống ở đầu màn hình đơn. Người không xem được nguồn thì thấy nút hỏi; người đang phải trả lời thì thấy câu hỏi. */
  async function sheet(el, o) {
    if (!el) return; let r = null;
    const draw = () => {
      const mine = r.mine.filter(x => x.state === "open" || x.unseen || x === r.mine[0]), show = r.can_ask || r.waiting.length || mine.length; el.hidden = !show; if (!show) { el.innerHTML = ""; return; }
      el.innerHTML = `${r.waiting.length ? `<h3>Cán bộ khác hỏi về đơn này</h3>${ul(r.waiting)}` : ""}${r.can_ask || mine.length ? `<h3>Yêu cầu phối hợp</h3>${mine.length ? ul(mine) : `<p class="muted boxsub">${o.source_hidden === NOBODY ? "Đơn chưa giao cho ai. Cần biết thêm thì gửi câu hỏi tới Super Admin." : "Nguồn đơn thuộc cán bộ khác. Cần biết thêm thì gửi câu hỏi, web tự chuyển tới người phụ trách."}</p>`}${r.can_ask ? `<button type="button" class="btn btn-brand ph-ask" data-act="phhoi">${mine.length ? "Hỏi câu khác" : "Yêu cầu phối hợp"}</button>` : ""}` : ""}`;
    };
    const load = async () => { const x = await api("GET", `${at()}/orders/${o.id}/asks`); if (!el.isConnected) return; r = x; draw(); };
    act(el, { ...acts(() => r, load), phhoi: () => ask(o, "", x => { r = x; draw(); }) }); await load().catch(() => { /* mở lại đơn là tải lại */ });
  }

  // ---------- Ở cảnh báo đơn trùng ----------
  /** Đơn của người khác trong một cặp trùng. Tin trong nhóm Zalo chưa thành đơn thì chưa có gì để hỏi. */
  const hidden = p => [p.old, p.mine].find(v => v && v.id && v.source_hidden);
  const twinBtn = (p, attr) => (hidden(p) ? `<button type="button" class="btn btn-brand" ${attr}>Yêu cầu phối hợp</button>` : "");
  const twin = p => { const o = hidden(p), me = o === p.old ? p.mine : p.old; return ask(o, `${me && me.code ? `Đơn ${me.code} của tôi` : "Tôi có một đơn"} có khả năng trùng với đơn này. Anh/chị xem giúp có phải cùng một đơn không?`); };

  /** Liên hệ người phụ trách đơn đang có: gọi, mở Zalo, hoặc hỏi ngay trong web. Số chỉ tải về khi bấm. back(): quay lại hộp so hai đơn. */
  async function contact(p, back = null) {
    const r = await api("GET", `${at()}/orders/${p.old.id}/contact`), text = `Chào ${r.name}, tôi là ${T.me().name}. Tôi có đơn "${p.mine.title}", web báo giống ${p.score}% đơn ${r.code} do anh/chị phụ trách. Hai đơn này có phải là một không?`;
    const d = dialog({ title: `Liên hệ ${r.name}`, body: `<p style="margin:0 0 12px;">Phụ trách đơn <strong>${esc(r.code)}</strong> – ${esc(p.old.title)}.</p>${r.phone ? `<div class="lead-call"><div class="grow"><b>${esc(r.phone)}</b></div><a class="btn btn-call btn-sm" href="tel:${esc(r.phone)}">Gọi</a><button type="button" class="btn btn-zalo btn-sm" id="lh-z">Chép câu và mở Zalo</button></div>` : '<p class="muted">Người này chưa có số điện thoại trong web.</p>'}<div class="f" style="margin-top:14px;"><label for="lh-x">Câu nhắn soạn sẵn, sửa được</label><textarea class="textarea" id="lh-x" rows="7">${esc(text)}</textarea></div><p class="muted" style="margin:8px 0 0;">Mở Zalo rồi dán vào khung chat và bấm gửi. Web không tự gửi.</p>`, foot: `${back ? '<button type="button" class="btn btn-outline" id="lh-v">Quay lại so hai đơn</button>' : '<button type="button" class="btn btn-outline" data-close>Đóng</button>'}${twinBtn(p, 'id="lh-h"').replace("btn-brand", "btn-outline").replace("Yêu cầu phối hợp", "Hỏi trong web")}` });
    const on = (id, f) => { const b = d.querySelector(id); if (b) b.onclick = f; }, x = d.querySelector("#lh-x"); on("#lh-v", back); on("#lh-h", () => twin(p).catch(err => toast(err.message)));
    on("#lh-z", async () => { try { await navigator.clipboard.writeText(x.value); } catch { x.select(); document.execCommand("copy"); } toast("Đã chép câu nhắn."); const t = open(`https://zalo.me/${r.phone.replace("+", "")}`, "_blank"); if (t) t.opener = null; else toast("Đã chép. Máy chặn mở trang mới, anh/chị mở Zalo rồi dán."); });
  }

  // ---------- Hai danh sách ở Tổng quan ----------
  const load = () => (T.may("orders.view") ? api("GET", `${at()}/asks`).catch(() => null) : null);
  const hot = r => !!r && (r.waiting.length > 0 || r.mine.some(x => x.unseen) || !!r.other);
  /** top: đang có việc thì nằm trên bảng số liệu, không có gì mới thì nằm dưới. */
  function panel(r, top) {
    if (!r || hot(r) !== top || !(r.on || r.waiting.length || r.mine.length || r.done.length)) return "";
    const part = (name, list, none) => `<h3>${name}${list.length ? ` <b>${nf(list.length)}</b>` : ""}</h3>${list.length ? ul(list, true) : `<p class="muted">${none}</p>`}`;
    return `<section class="panel ph${top ? " co" : ""}"><h2>Yêu cầu phối hợp</h2>${r.other ? `<p class="ph-o">Bên ${esc(r.other.name)} có ${nf(r.other.n)} câu chờ anh/chị trả lời. <button type="button" class="link" data-act="phben" data-s="${r.other.side}">Sang bên ${esc(r.other.name)}</button></p>` : ""}
      ${part("Chờ tôi trả lời", r.waiting, "Không có câu hỏi nào đang chờ.")}${r.can_ask || r.mine.length ? part("Tôi đã hỏi", r.mine, "Chưa có câu nào. Muốn hỏi thì mở đơn của cán bộ khác, bấm Yêu cầu phối hợp.") : ""}${r.done.length ? `<details><summary>Đã xong trong 30 ngày qua (${nf(r.done.length)})</summary>${ul(r.done, true)}</details>` : ""}</section>`;
  }
  const panelActs = (r, after) => ({ ...acts(() => r || {}, after), phben: d => T.setSide(d.s) });

  // ---------- Báo có câu hỏi mới khi đang mở trang quản trị ----------
  let timer = null, seen = null, look = async () => {};
  function watch() {
    clearInterval(timer); seen = null; const side = T.side(), id = side === "chau_au" ? "euoverview" : "overview", at0 = where(); look = async () => {}; if (!T.may("orders.view")) return;
    look = async () => {
      if (!T.me() || document.hidden) return; const c = await api("GET", `${at(side)}/asks/count`).catch(() => null); if (!c || !T.me() || T.side() !== side) return; badge(id, c.waiting + c.answered);
      if (seen && c.waiting > seen.waiting) toast(`Có câu hỏi mới chờ anh/chị trả lời. Xem ở ${at0}.`); else if (seen && c.answered > seen.answered) toast(`Câu hỏi của anh/chị đã có trả lời. Xem ở ${at0}.`); seen = c;
    };
    look(); timer = setInterval(() => look(), 60e3);
  }
  return { sheet, ask, twin, twinBtn, contact, load, panel, acts: panelActs, watch };
};
