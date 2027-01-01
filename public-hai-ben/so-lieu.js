/**
 * Trang Số liệu, báo cáo và bộ lọc đã lưu, chỉ có ở web hai tab (lần 11). Nạp trước admin.js.
 * Con số, phạm vi và định nghĩa đều do server/numbers.js tính; ở đây chỉ hiện ra. Chưa đặt chỉ tiêu: chỉ so với kỳ liền trước.
 */
window.TWSoLieu = T => {
  const { $, esc, nf, api, act, may, go, opt, toast, dialog, val, download } = T, DAYS = [[1, "Hôm nay"], [7, "7 ngày qua"], [30, "30 ngày qua"], [90, "90 ngày qua"], [365, "1 năm qua"]], KEYS = ["officer", "group", "company", "industry", "status"];
  const S = { tab: "chung", days: "30", from: "", to: "", side: "", officer: "", group: "", company: "", industry: "", status: "", open: false }, day = d => d.split("-").reverse().join("/"), pct = v => (v === null || v === undefined ? "" : `${String(v).replace(".", ",")}%`);
  const ask = () => new URLSearchParams(Object.fromEntries(Object.entries(S).filter(([k, v]) => !["tab", "open"].includes(k) && v && (k !== "days" || !S.from)))).toString();
  const was = c => (c.was === undefined ? "" : `<small>Kỳ trước ${nf(c.was)}</small>`);
  const card = c => `<div><strong>${c.of === undefined ? nf(c.n) : c.of ? pct(c.rate) : "–"}</strong><span>${esc(c.name)}</span>${c.of === undefined ? was(c) : `<small>${c.of ? `${nf(c.n)} trên ${nf(c.of)}` : "Chưa có để tính"}${c.was_rate === null || c.was_rate === undefined ? "" : `, kỳ trước ${pct(c.was_rate)}`}</small>`}</div>`;
  const bars = list => { const max = Math.max(1, ...list.map(x => x.n)); return `<ul class="hl-p">${list.map((x, i) => `<li><span>${esc(x.name)}</span><i><b style="width:${Math.round((x.n / max) * 100)}%"></b></i><strong>${nf(x.n)}</strong><small>${x.was !== undefined ? `Kỳ trước ${nf(x.was)}` : i && x.rate !== null ? `${pct(x.rate)} của bước trước` : ""}</small></li>`).join("")}</ul>`; };
  function summary(r) {
    const web = r.funnel.filter(x => ["xem", "lien_he"].includes(x.id)), people = r.funnel.filter(x => !["xem", "lien_he"].includes(x.id));
    return `${r.scope === "own" ? '<p class="muted">Đây là số của đơn, khách, hồ sơ do anh/chị phụ trách.</p>' : ""}<div class="hl-s">${r.cards.map(card).join("")}</div>
      ${web.length ? `<section class="panel"><h2>Trên web, tính theo lượt</h2>${bars(web)}</section>` : ""}
      ${people.length ? `<section class="panel"><h2>Khách mới trong kỳ đã đi tới đâu, tính theo người</h2>${bars(people)}<p class="muted">Khách vừa để lại số thì cần thời gian mới đi tiếp, nên kỳ ngắn luôn thấp ở các bước cuối.${r.typed ? ` Trong đó ${nf(r.typed)} khách do cán bộ nhập thay.` : ""}</p></section>` : ""}
      <p class="muted">Từ ${day(r.from)} tới ${day(r.to)}. Kỳ trước là ${nf(r.days)} ngày liền trước đó. Web chưa đặt chỉ tiêu nào, vì chưa có đủ số nền để biết bao nhiêu là tốt.</p>`;
  }
  const how = r => `<section class="panel"><h2>Mỗi con số tính thế nào</h2><dl class="sl-d">${r.metrics.map(x => `<div><dt>${esc(x.name)}</dt><dd>${esc(x.how)}<small>Lấy từ: ${esc(x.from)}. Kỳ: ${esc(x.period)}. Ai xem: ${esc(x.who)}.</small></dd></div>`).join("")}</dl></section>`;
  const report = (r, id, can) => `<section class="panel"><div class="hl-h"><h2>${esc(r.name)}: ${nf(r.total)} dòng</h2>${can && r.total ? `<div class="row"><button class="btn btn-brand btn-sm" data-act="tai" data-f="xlsx" data-id="${id}">Tải Excel</button><button class="btn btn-outline btn-sm" data-act="tai" data-f="csv" data-id="${id}">Tải CSV</button></div>` : ""}</div>
    ${r.total ? `<div class="tablewrap"><table class="t stack sl-t"><thead><tr>${r.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${r.rows.map(x => `<tr>${x.map((v, i) => `<td${i ? ` data-l="${esc(r.head[i])}"` : ' class="name"'}${typeof v === "number" ? ' data-n' : ""}>${i ? "" : "<strong>"}${typeof v === "number" ? nf(v) : esc(v || "–")}${i ? "" : "</strong>"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${r.total > r.rows.length ? `<p class="muted">Đang hiện ${nf(r.rows.length)} dòng đầu. ${can ? "Tệp tải về có đủ." : "Lọc bớt để xem các dòng còn lại."}</p>` : ""}` : '<p class="muted">Không có dòng nào khớp.</p>'}
    <p class="muted">${esc(r.note)} Báo cáo không có tên, số điện thoại khách và không có nguồn đơn.${can ? " Mỗi lần tải đều ghi nhật ký." : ""}</p></section>`;
  async function page(m, arg, ok) {
    if (arg) Object.assign(S, arg); const r = await api("GET", `/admin/numbers?${ask()}`); if (!ok()) return; for (const k of KEYS) S[k] = r.filter[k];
    if (!["chung", "cach"].includes(S.tab) && !r.reports.some(x => x.id === S.tab)) S.tab = "chung"; const rep = ["chung", "cach"].includes(S.tab) ? null : await api("GET", `/admin/numbers/report/${S.tab}?${ask()}`); if (!ok()) return;
    const c = r.choices, pick = [["officer", "Mọi người phụ trách", c.officers.length ? [{ id: "none", name: "Chưa giao ai" }, ...c.officers] : []], ["group", "Mọi nhóm Zalo", c.groups], ["company", "Mọi công ty, nhà máy", c.companies.map(x => ({ id: x, name: x }))], ["industry", "Mọi ngành", c.industries.map(x => ({ id: x, name: x }))], ["status", "Mọi trạng thái đơn", c.status]].filter(x => x[2].length), on = KEYS.filter(k => S[k]).length;
    const tabs = [["chung", "Tổng hợp"], ...r.reports.map(x => [x.id, x.name]), ["cach", "Cách tính"]];
    m.innerHTML = `<div class="hl sl"><div class="head"><h1>Số liệu, báo cáo</h1></div>
      <div class="tabs" role="tablist" aria-label="Loại số liệu">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === S.tab}" data-act="tab" data-t="${k}">${esc(l)}</button>`).join("")}</div>
      ${S.tab === "cach" ? how(r) : `<div class="sl-k"><select class="select" id="sl-ng" aria-label="Khoảng thời gian">${S.from ? opt("dang", `${day(S.from)} tới ${day(S.to)}`, "dang") : ""}${DAYS.map(([d, l]) => opt(d, l, S.from ? "" : S.days)).join("")}${opt("khac", "Chọn ngày khác...", "")}</select><button class="btn btn-outline sl-m" data-act="mo" aria-expanded="${S.open}">Lọc${on + (S.side ? 1 : 0) ? ` (${on + (S.side ? 1 : 0)})` : ""}</button></div>
      <div class="sl-f${S.open ? " open" : ""}">${r.sides.length > 1 ? `<select class="select" data-f="side" aria-label="Bên">${opt("", "Cả hai bên", S.side)}${r.sides.map(x => opt(x.id, x.name, S.side)).join("")}</select>` : ""}${pick.map(([k, l, xs]) => `<select class="select${S[k] ? " on" : ""}" data-f="${k}" aria-label="${l}">${opt("", l, S[k])}${xs.map(x => opt(x.id, x.name, S[k])).join("")}</select>`).join("")}${on || S.side ? '<button class="btn btn-outline btn-sm" data-act="bo">Bỏ lọc</button>' : ""}</div><div id="sl-v"></div>${rep ? report(rep, S.tab, r.can_export) : summary(r)}`}</div>`;
    act(m, { mo: (_d, b) => { S.open = $(".sl-f").classList.toggle("open"); b.setAttribute("aria-expanded", S.open); }, tab: d => go("solieu", { tab: d.t }), bo: () => go("solieu", Object.fromEntries([...KEYS, "side"].map(k => [k, ""]))), tai: async d => { await download(`/admin/numbers/file/${d.id}?format=${d.f}&${ask()}`, `bao-cao-${d.id.replace("_", "-")}-${r.to}.${d.f}`); toast("Đã tải báo cáo."); } });
    m.onchange = e => { const k = e.target.dataset.f, v = e.target.value; if (e.target.id === "sl-ng") { if (v !== "khac") return v === "dang" ? undefined : go("solieu", { days: v, from: "", to: "" }); e.target.value = S.from ? "dang" : S.days; return range(r); } if (k) go("solieu", { [k]: e.target.value }); }; views($("#sl-v"), "solieu", () => ({ days: S.from ? "" : S.days, ...Object.fromEntries(["side", ...KEYS].map(k => [k, S[k]])) }), q => go("solieu", { ...Object.fromEntries([...KEYS, "side"].map(k => [k, ""])), from: "", to: "", ...q }));
  }
  const range = r => dialog({ title: "Chọn khoảng ngày", small: true, body: `<label for="sl-tu">Từ ngày</label><input class="input" id="sl-tu" name="from" type="date" value="${S.from || r.from}" max="${r.to}" required><label for="sl-toi">Tới ngày</label><input class="input" id="sl-toi" name="to" type="date" value="${S.to || r.to}" required>`, foot: '<button class="btn btn-brand">Xem</button>', onSubmit: async f => { const a = val(f, "from"), b = val(f, "to"); if (!a || !b || a > b) throw new Error("Ngày bắt đầu phải trước ngày kết thúc."); setTimeout(() => go("solieu", { from: a, to: b })); } });

  /**
   * Hàng bộ lọc đã lưu, mỗi người một bộ riêng. now(): bộ lọc đang chọn; use(q): áp dụng một bộ đã lưu.
   * Trên trang Đơn hàng chỉ gọi khi danh sách đã hiện, nên không làm chậm danh sách.
   */
  async function views(el, at, now, use) {
    if (!el) return; let list = (await api("GET", `/admin/views?page=${at}`).catch(() => ({ views: [] }))).views; const same = (a, b) => JSON.stringify(Object.entries(a).filter(x => x[1]).sort()) === JSON.stringify(Object.entries(b).filter(x => x[1]).sort());
    const draw = () => { const q = now(), any = Object.entries(q).some(([k, v]) => v && k !== "days" && !(k === "status" && at !== "solieu")); el.innerHTML = list.length || any ? `<div class="dl-gap sl-v">${list.length ? '<span class="muted">Đã lưu:</span>' : ""}${list.map(v => `<span class="sl-c"><button type="button" class="chip" aria-pressed="${same(v.query, q)}" data-v="${v.id}">${esc(v.name)}</button>${same(v.query, q) ? `<button type="button" class="sl-x" data-x="${v.id}" aria-label="Xóa bộ lọc ${esc(v.name)}">×</button>` : ""}</span>`).join("")}${any && !list.some(v => same(v.query, q)) ? '<button type="button" class="link" data-luu>Lưu bộ lọc này</button>' : ""}</div>` : ""; };
    el.onclick = async e => {
      const b = e.target.closest("button"); if (!b) return; e.stopPropagation();
      try {
        if (b.dataset.v) return use(list.find(v => String(v.id) === b.dataset.v).query); if (b.dataset.x) { list = (await api("DELETE", `/admin/views/${b.dataset.x}`)).views; toast("Đã xóa bộ lọc đã lưu."); return draw(); }
        dialog({ title: "Lưu bộ lọc", small: true, body: '<label for="sl-ten">Tên dễ nhớ</label><input class="input" id="sl-ten" name="name" maxlength="40" placeholder="Ví dụ: Đơn chưa giao ai" required>', foot: '<button class="btn btn-brand">Lưu</button>', onSubmit: async f => { list = (await api("POST", "/admin/views", { page: at, name: val(f, "name"), query: now() })).views; draw(); toast("Đã lưu. Lần sau bấm vào tên là ra."); } });
      } catch (err) { toast(err.message); }
    };
    draw(); return draw;
  }
  return { page, views };
};
