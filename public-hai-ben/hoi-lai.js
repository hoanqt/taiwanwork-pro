/** Hỏi lại nơi gửi đơn, và Tìm tất cả. Chỉ web hai tab (lần 11), nạp trước admin.js. Web chỉ soạn tin để chép, không tự gửi cho ai. */
window.TWHoiLai = T => {
  const { $, $$, esc, nf, api, act, go, toast, dialog, confirmBox, val, when, copyBox } = T, pick = new Set(); let side = "", at = "";
  const needs = o => o.needs.map(n => `<span class="hl-b${n.guests ? " hoi" : ""}">${esc(n.name)}${n.guests ? `, khách hỏi ${nf(n.guests)} lần` : ""}</span>`).join(" "), name = o => `<button type="button" class="link" data-act="mo" data-id="${o.id}">${esc(o.title)}</button>`;
  async function page(m, _arg, ok) {
    if (side !== T.side()) { side = T.side(); pick.clear(); } const r = await api("GET", `/admin/source-asks?side=${side}`); if (!ok()) return; const all = r.places.reduce((a, p) => a + p.n, 0), alive = new Set(r.places.flatMap(p => p.orders.map(o => o.id))); for (const id of [...pick]) if (!alive.has(id)) pick.delete(id);
    const place = (p, i) => `<details class="panel" ${p.key === at || (!at && !i) ? "open" : ""} data-k="${esc(p.key)}"><summary><b>${esc(p.name)}</b> <span class="muted">${p.kind ? `${p.kind}, ` : ""}${nf(p.n)} đơn cần hỏi</span></summary><ul class="hl-l">${p.orders.map(o => `<li><label class="check"><input type="checkbox" value="${o.id}" ${pick.has(o.id) ? "checked" : ""} aria-label="Chọn đơn ${esc(o.title)}"> <span></span></label><div>${name(o)}<div class="hr-n">${needs(o)}</div></div></li>`).join("")}</ul>${p.n > p.orders.length ? `<p class="muted">Đang hiện ${p.orders.length} đơn khách hỏi nhiều nhất.</p>` : ""}<div class="row"><button class="btn btn-brand" data-act="soan">Soạn tin hỏi các đơn đã chọn</button></div></details>`;
    m.innerHTML = `<div class="hl hr"><div class="head"><h1>Hỏi lại nơi gửi đơn</h1></div><p>Web gom những điều đơn chưa ghi và điều khách đã hỏi. Chọn đơn, soạn tin, chép rồi tự gửi cho người đăng đơn. Web không gửi thay.</p>
      ${r.waiting.length ? `<section class="panel"><h2>Đã hỏi, chờ trả lời (${nf(r.waiting.length)})</h2><ul class="hl-l">${r.waiting.map(o => `<li><div>${name(o)}<br><span class="muted">${esc(o.asked.by)} hỏi ${when(o.asked.at)}: ${esc(o.asked.fields.join(", "))}</span>${o.asked.old ? '<br><b class="ct-g">Đã quá 3 ngày, nên nhắc lại</b>' : ""}</div><div class="row"><button class="btn btn-brand btn-sm" data-act="ghi" data-id="${o.asked.id}">Ghi câu trả lời</button><button class="link" data-act="thoi" data-id="${o.asked.id}">Thôi hỏi</button></div></li>`).join("")}</ul></section>` : ""}
      ${r.answered.length ? `<section class="panel"><h2>Đã có câu trả lời (${nf(r.answered.length)})</h2><ul class="hl-l">${r.answered.map(o => `<li><div>${name(o)}<br>${esc(o.asked.answer).replace(/\n/g, "<br>")}<br><span class="muted">${esc(o.asked.answered_by)} ghi ${when(o.asked.answered_at)}. ${o.needs.length ? `Đơn còn thiếu: ${esc(o.needs.map(n => n.name).join(", "))}.` : "Đơn đã đủ."}</span></div><div class="row"><button class="btn btn-outline btn-sm" data-act="mo" data-id="${o.id}">Mở đơn để điền</button><button class="link" data-act="thoi" data-id="${o.asked.id}">Xong, bỏ khỏi đây</button></div></li>`).join("")}</ul></section>` : ""}
      <h2>Cần hỏi (${nf(all)} đơn)</h2>${r.places.map(place).join("") || '<p class="muted">Không còn đơn nào cần hỏi. Chỉ hiện đơn anh/chị sửa được và xem được nguồn.</p>'}</div>`;
    m.onchange = e => { const c = e.target; if (c.type !== "checkbox") return; if (c.checked && pick.size >= r.max) { c.checked = false; return toast(`Mỗi tin hỏi tối đa ${r.max} đơn.`); } pick[c.checked ? "add" : "delete"](Number(c.value)); };
    m.querySelectorAll("details[data-k]").forEach(d => { d.ontoggle = () => { if (d.open) at = d.dataset.k; }; });
    act(m, {
      mo: d => T.DON.open(Number(d.id), { done: () => go("hoilai") }), thoi: async d => { await api("DELETE", `/admin/source-asks/${d.id}`); go("hoilai"); },
      ghi: d => { dialog({ title: "Ghi câu trả lời", body: '<label for="hr-t">Nơi gửi đơn trả lời thế nào?</label><textarea class="textarea" id="hr-t" name="text" rows="5" maxlength="1500" required></textarea><p class="muted">Câu này được mã hóa khi lưu. Web không tự sửa đơn: ghi xong thì mở đơn ra điền.</p>', foot: '<button class="btn btn-brand">Lưu và mở đơn</button>', onSubmit: async f => { const x = await api("POST", `/admin/source-asks/${d.id}/answer`, { text: val(f, "text") }); setTimeout(() => T.DON.open(x.order_id, { done: () => go("hoilai") }).catch(err => toast(err.message))); } }); },
      soan: async (_d, b) => {
        const box = b.closest("details"), ids = $$("input:checked", box).map(x => Number(x.value)); if (!ids.length) return toast("Hãy tích đơn cần hỏi trong danh sách này."); const x = await api("POST", "/admin/source-asks/compose", { side, ids });
        copyBox("Tin hỏi nơi gửi đơn", "Chép rồi dán vào Zalo cho người đăng đơn. Sửa lời chào cho hợp người nhận.", x.text, `<p><button type="button" class="btn btn-outline" id="hr-da">Tôi đã gửi, chờ trả lời</button></p>`); $("#hr-da").onclick = async e => { e.target.disabled = true; try { await api("POST", "/admin/source-asks/mark", { side, ids }); ids.forEach(i => pick.delete(i)); $("#dlg").close(); toast("Đã ghi. Có câu trả lời thì bấm Ghi câu trả lời."); go("hoilai"); } catch (err) { toast(err.message); e.target.disabled = false; } };
      }
    });
  }

  // ---------- Tìm tất cả ----------
  let asked = "", seq = 0;
  async function findPage(m) {
    m.innerHTML = `<div class="hl"><div class="head"><h1>Tìm tất cả</h1></div><input class="input" type="search" id="tt" value="${esc(asked)}" placeholder="Tên đơn, mã đơn, tên khách, mã phiếu, tên nhóm..." aria-label="Tìm trên cả trang quản trị" autocomplete="off" maxlength="80"><div id="tt-r" aria-live="polite"></div></div>`; let found = null, t;
    const look = async () => {
      const q = $("#tt").value.trim(), my = ++seq; asked = q; const el = $("#tt-r"); if (q.length < 2) { el.innerHTML = '<p class="muted">Gõ từ 2 chữ. Chỉ ra những gì tài khoản này được xem. Tìm khách bằng số điện thoại thì gõ từ 3 số cuối.</p>'; return; }
      const r = await api("GET", `/admin/find-all?q=${encodeURIComponent(q)}`); if (my !== seq || !$("#tt-r")) return; found = r;
      el.innerHTML = groups(r) || '<p class="muted">Không thấy gì khớp. Thử gõ ít chữ hơn.</p>';
    };
    act(m, groupActs(() => found, () => asked)); $("#tt").oninput = () => { clearTimeout(t); t = setTimeout(() => look().catch(err => toast(err.message)), 300); }; if (!matchMedia("(pointer: coarse)").matches || !asked) $("#tt").focus(); await look();
  }
  /** Kết quả tìm theo từng nhóm, và việc bấm vào từng dòng. Trang Tìm của bo-cuc.js cũng dùng. */
  const groups = r => r.groups.map(g => `<section class="panel"><div class="hl-h"><h2>${esc(g.name)} (${nf(g.total)})</h2>${g.total > g.rows.length ? `<button class="link" data-act="het" data-g="${g.id}">Xem hết</button>` : ""}</div><ul class="tt-l">${g.rows.map((x, i) => `<li><button type="button" data-act="toi" data-g="${g.id}" data-i="${i}"><b>${esc(x.title)}</b><span>${esc(x.sub)}</span></button></li>`).join("")}</ul></section>`).join("");
  function groupActs(found, asked) {
    const ben = async (s, p) => { if (s && s !== T.side()) await T.setSide(s, () => p); }, GO = { orders: x => ben("dai_loan", "orders").then(() => T.DON.open(x.id)), euorders: x => ben("chau_au", "euorders").then(() => T.DON.open(x.id)), leads: x => T.CS.open(x.id), hoso: x => go("hoso", { tab: "ds", id: x.id }), phieu: x => T.CS.openTicket(x.id), nhom: x => ben(x.side, x.side === "chau_au" ? "euintake" : "scan").then(() => go(x.side === "chau_au" ? "euintake" : "scan", { tab: "zalo" })), users: () => go("users") };
    const ALL = { orders: q => ben("dai_loan", "orders").then(() => go("orders", { status: "all", gap: "", q, page: 1 })), euorders: q => ben("chau_au", "euorders").then(() => go("euorders", { status: "all", gap: "", q, page: 1 })), leads: q => go("leads", { status: "all", officer: "", q, page: 1 }), hoso: q => go("hoso", { tab: "ds", id: 0, status: "all", q, page: 1 }), phieu: q => go("phieu", { status: "all", q, page: 1 }) };
    return { toi: d => GO[d.g](found().groups.find(g => g.id === d.g).rows[Number(d.i)]), het: d => (ALL[d.g] || GO[d.g])(asked()) };
  }
  return { VIEW: { hoilai: page, timhet: findPage }, groups, groupActs };
};
