/**
 * Trang Lượt xem, liên hệ (mục Khách hàng), chỉ có ở web hai tab. Nạp trước admin.js. Số liệu do server/visits.js cộng, chỉ có con số theo ngày, không có ai đã xem.
 */
window.TWLuotXem = T => {
  const { esc, nf, api, act, may, go, st } = T, DAYS = [[1, "Hôm nay"], [7, "7 ngày"], [30, "30 ngày"]]; let days = 7;
  const pct = (n, all) => (all ? `${Math.round((n / all) * 100)}%` : "");
  const name = o => `${may("orders.view") ? `<button type="button" class="link" data-act="open" data-id="${o.id}" data-side="${o.side}">${esc(o.title)}</button>` : `<strong>${esc(o.title)}</strong>`}${o.live ? "" : ` ${st("closed", "Không còn đăng")}`}`;
  const cell = (label, n) => `<td data-l="${label}">${nf(n)}</td>`;
  const table = list => `<div class="tablewrap"><table class="t stack"><thead><tr><th>Đơn</th><th>Xem</th><th>Bấm Liên hệ</th><th>Nhắn Zalo</th><th>Gửi đăng ký</th></tr></thead><tbody>${list.map(o => `<tr><td class="name">${name(o)}</td>${cell("Xem", o.xem)}${cell("Bấm Liên hệ", o.lien_he)}${cell("Nhắn Zalo", o.zalo)}${cell("Gửi đăng ký", o.form_gui)}</tr>`).join("")}</tbody></table></div>`;
  /** Một bên: Đài Loan hoặc Châu Âu. */
  function part(s, many) {
    const t = s.total, list = s.orders.map(o => ({ ...o, side: s.id })), quiet = s.quiet.map(o => ({ ...o, side: s.id })), most = s.filters[0] ? s.filters[0].n : 0;
    const nums = [[t.xem, "Lượt xem đơn"], [t.lien_he, "Bấm Liên hệ"], [t.zalo, "Bấm Nhắn Zalo"], [t.form_mo, "Mở form đăng ký"], [t.form_gui, "Gửi đăng ký"], [t.tim, "Lượt tìm"], [t.tim_0, `Tìm không ra đơn${t.tim ? ` (${pct(t.tim_0, t.tim)})` : ""}`]];
    return `${many ? `<h2 class="lx-b">${esc(s.name)}</h2>` : ""}<div class="nums">${nums.map(([n, l]) => `<div><b>${nf(n)}</b><span>${l}</span></div>`).join("")}</div>${funnel(t)}
      <div class="panel"><h2>Đơn được xem nhiều</h2>${list.length ? table(list) : '<p class="muted">Chưa có lượt xem nào.</p>'}</div>
      ${quiet.length ? `<div class="panel"><h2>Nhiều người xem mà chưa ai liên hệ</h2><p class="muted">Xem từ 10 lượt trở lên, chưa có lượt Liên hệ, Nhắn Zalo hay đăng ký nào. Nên xem lại tên đơn, lương, chi phí đã ghi rõ chưa.</p><ul class="plain">${quiet.map(o => `<li><span>${name(o)}</span><b>${nf(o.xem)} lượt xem</b></li>`).join("")}</ul></div>` : ""}
      <div class="panel"><h2>Khách hay lọc theo</h2>${s.filters.length ? `<ul class="dd-l">${s.filters.slice(0, 12).map(f => `<li><div class="dd-r lx-r"><span>${esc(f.name)}</span><i class="dd-b" aria-hidden="true"><i style="width:${Math.round((f.n / most) * 100)}%"></i></i><b>${nf(f.n)}</b></div></li>`).join("")}</ul>` : '<p class="muted">Chưa có.</p>'}</div>`;
  }
  /** Khách dừng ở đâu trong form Tư Vấn Miễn Phí. Chỉ đếm, không ghi ai, không lưu chữ gõ dở. */
  function funnel(t) {
    if (!t.form_mo) return ""; const steps = [["Mở form", t.form_mo], ["Đã điền tên", t.form_ten], ["Đã điền số điện thoại", t.form_so], ["Đã tích ô đồng ý", t.form_ok], ["Gửi xong", t.form_gui]];
    return `<div class="panel"><h2>Khách dừng ở đâu trong form đăng ký</h2><ul class="dd-l">${steps.map(([name, n]) => `<li><div class="dd-r lx-r"><span>${name}</span><i class="dd-b" aria-hidden="true"><i style="width:${Math.min(100, Math.round((n / t.form_mo) * 100))}%"></i></i><b>${nf(n)}</b></div></li>`).join("")}</ul><p class="muted">Bước nào tụt nhiều so với bước trước thì khách hay bỏ ở đó. Bắt đầu đếm từng bước từ ngày 01/01/2027.</p></div>`;
  }
  async function page(m, arg, ok) {
    if (arg && arg.days) days = arg.days; const r = await api("GET", `/admin/visits?days=${days}`); if (!ok()) return;
    m.innerHTML = `<div class="head"><h1>Lượt xem, liên hệ</h1></div><div class="tabs" role="tablist" aria-label="Khoảng thời gian">${DAYS.map(([d, l]) => `<button role="tab" aria-selected="${d === r.days}" data-act="days" data-d="${d}">${l}</button>`).join("")}</div>
      ${r.sides.map(s => part(s, r.sides.length > 1)).join("")}<p class="muted">Đây là số lượt, không phải số người, và web không ghi ai đã xem. Lượt xem tính lúc khách mở một đơn; cán bộ đang đăng nhập và máy tìm kiếm không tính. Một người mở đi mở lại thì vẫn cộng thêm.</p>`;
    act(m, { days: d => go("luotxem", { days: Number(d.d) }), open: async d => { if (d.side !== T.side()) await T.setSide(d.side, () => "luotxem"); await T.DON.open(Number(d.id)); } });
  }
  return { page };
};
