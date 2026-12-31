/**
 * Độ đủ thông tin của đơn và bảng phí báo cho khách, chỉ có ở web hai tab. Nạp trước admin.js, sau các tệp dùng chung.
 * Bảy mục phải có và cách đếm nằm ở máy chủ (server/order-standard.js), bảng phí ở server/fee-rates.js; ở đây chỉ bày ra.
 * Các chỗ hiện: dòng đơn (row), dãy nút lọc (chips), thẻ đầu màn hình đơn (sheet), Tổng quan (panel), Cài đặt (fees), nút Điền theo bảng phí (fill).
 */
window.TWDoDu = T => {
  const { $, esc, nf, may, opt, api, toast, dialog, confirmBox, act, go } = T, at = side => (side === "chau_au" ? "/admin/eu" : "/admin"), day = d => d.split("-").reverse().join("/");
  Object.assign(T.NAMES, { health_text: "Sức khỏe", from_date: "Áp dụng từ", dong: "Dòng" });

  // ---------- Từng đơn ----------
  const on = o => o.info && o.status !== "archived" && !o.is_filled && !(o.filled);
  const row = o => (!on(o) ? "" : o.info.n === o.info.of ? `<span class="dd du">Đủ ${o.info.n}/${o.info.of} thông tin</span>` : `<span class="dd">Đủ ${o.info.n}/${o.info.of}, còn thiếu: ${esc(o.info.thieu.join(", "))}</span>`);
  /** Mục thiếu -> ô cần điền. */
  const FIELD = { no_country: "country", no_industry: "industry", no_fee: "fee_text", no_age: "age_min", no_health: "health_text", no_due: "deadline" };
  const sheet = o => (!on(o) ? "" : o.info.n === o.info.of ? `<p class="dd du">Đủ ${o.info.n}/${o.info.of} thông tin khách cần.</p>` : `<p class="dd"><strong>Đủ ${o.info.n}/${o.info.of} thông tin khách cần.</strong> Còn thiếu:</p><div class="chips">${o.info.lacks.map((k, i) => `<button type="button" class="chip" data-od="goto" data-f="${FIELD[k] || (T.side() === "chau_au" ? "salary_min" : "base_salary_ntd")}">${esc(o.info.thieu[i][0].toUpperCase() + o.info.thieu[i].slice(1))}</button>`).join("")}</div>`);
  /** Nút lọc trong danh sách. r: kết quả máy chủ; f: bộ lọc đang chọn. */
  const chips = (r, f) => { const list = Object.entries(T.meta().info_gaps || {}).filter(([k]) => r.gaps[k] || f.gap === k); return list.length ? `<span class="muted">7 thông tin:</span>${list.map(([k, l]) => `<button class="chip" aria-pressed="${f.gap === k}" data-act="gap" data-k="${k}">${l} <b>${nf(r.gaps[k])}</b></button>`).join("")}` : ""; };

  // ---------- Tổng quan ----------
  const up = s => s[0].toUpperCase() + s.slice(1), pct = (n, all) => (all ? Math.round((n / all) * 100) : 0);
  /** Bấm một mục là mở danh sách đơn còn thiếu mục đó, dùng chung nút "gap" của DON.boardActs. */
  function panel(info) {
    const p = info.published, w = info.pending, who = info.officers || []; if (!p.total && !w.total) return "";
    const bar = ([k, name]) => { const have = p.have[k], miss = p.total - have; return `<li><button type="button" class="dd-r" data-act="gap" data-k="${k}" ${miss ? "" : "disabled"}><span>${esc(up(name))}</span><i class="dd-b" aria-hidden="true"><i style="width:${pct(have, p.total)}%"></i></i><b>${nf(have)}/${nf(p.total)}</b><em>${miss ? `Xem ${nf(miss)} đơn thiếu` : "Đủ cả"}</em></button></li>`; };
    return `<section class="panel dd-p"><h2>Đơn đang đăng đủ thông tin tới đâu</h2>${p.total ? `<p><strong>${nf(p.full)}/${nf(p.total)} đơn</strong> đủ cả 7 thông tin người lao động hay hỏi. Trung bình mỗi đơn có ${(p.sum / p.total).toFixed(1).replace(".", ",")} trên 7.</p><ul class="dd-l">${Object.entries(info.names).map(bar).join("")}</ul>` : '<p class="muted">Chưa có đơn nào đang đăng.</p>'}
      ${w.total ? `<p class="muted">Đơn chờ duyệt: ${nf(w.full)}/${nf(w.total)} đơn đủ cả 7. Đơn thiếu vẫn đăng được, khách thấy ô đó là "Đang cập nhật".</p>` : '<p class="muted">Đơn thiếu vẫn đăng được, khách thấy ô đó là "Đang cập nhật".</p>'}
      ${who.length ? `<details><summary>Theo từng cán bộ phụ trách</summary><table class="t stack"><thead><tr><th>Cán bộ</th><th>Đơn đang đăng</th><th>Đủ cả 7</th><th>Độ đủ trung bình</th></tr></thead><tbody>${who.map(u => `<tr><td class="name"><button type="button" class="link" data-act="ddcb" data-id="${esc(u.id)}">${esc(u.name)}</button></td><td data-l="Đơn đang đăng">${nf(u.total)}</td><td data-l="Đủ cả 7">${nf(u.full)}</td><td data-l="Độ đủ trung bình">${u.percent}%</td></tr>`).join("")}</tbody></table></details>` : ""}</section>`;
  }
  const acts = () => ({ ddcb: d => go(T.DON.SIDES[T.side()].page, { q: "", source: "", poster: "", importer: "", country: "", gap: "", page: 1, status: "published", officer: d.id }) });

  // ---------- Điền phí cho nhiều đơn ----------
  const li = x => `<li><strong>${esc(x.code)}</strong> ${esc(x.title)}`;
  async function fill(ids, after) {
    const base = at(T.side()); let r; try { r = await api("POST", `${base}/orders/fee-preview`, { ids }); }
    catch (err) { if (err.code !== "NO_RATES") throw err; const can = may("settings.manage"); return void dialog({ title: "Bảng phí còn trống", small: true, body: `<p style="margin:0;">${can ? "Nhập mức phí công ty đã chốt vào bảng phí ở Cài đặt, rồi quay lại đây để điền cho nhiều đơn một lượt." : "Nhờ Super Admin hoặc Quản trị web nhập bảng phí ở Cài đặt trước."}</p>`, foot: can ? '<button type="button" class="btn btn-outline" data-close>Để sau</button><button class="btn btn-brand">Mở Cài đặt</button>' : '<button type="button" class="btn btn-brand" data-close>Đã hiểu</button>', onSubmit: () => { setTimeout(() => go("settings"), 0); } }); }
    const put = r.items.filter(x => !x.skip), rest = r.items.filter(x => x.skip);
    dialog({ title: "Điền phí theo bảng phí", body: `<p style="margin:0 0 8px;">${put.length ? `Sẽ điền <strong>${nf(put.length)} đơn</strong>. Khách thấy mức phí này trên đơn đang đăng.` : "Không có đơn nào để điền."}</p>${put.length ? `<ul class="dd-x">${put.map(x => `${li(x)}<br><b>${esc(x.fee_text)}</b> <span class="muted">theo dòng ${esc(x.rate)}</span></li>`).join("")}</ul>` : ""}${rest.length ? `<details ${put.length ? "" : "open"}><summary>Để yên ${nf(rest.length)} đơn</summary><ul class="dd-x">${rest.map(x => `${li(x)}<br><span class="muted">${esc(x.skip)}</span></li>`).join("")}</ul></details>` : ""}`,
      foot: put.length ? `<button type="button" class="btn btn-outline" data-close>Thôi</button><button class="btn btn-brand">Điền ${nf(put.length)} đơn</button>` : '<button type="button" class="btn btn-brand" data-close>Đóng</button>',
      onSubmit: async () => { const x = await api("POST", `${base}/orders/fee-fill`, { ids: put.map(y => y.id) }); await after(); if (x.failed.length) { T.DON.failed(`Đã điền ${nf(x.ok)} đơn, ${nf(x.failed.length)} đơn chưa điền được`, x.failed); return false; } toast(`Đã điền phí cho ${nf(x.ok)} đơn.`); } });
  }

  // ---------- Bảng phí trong Cài đặt ----------
  const trades = side => (side === "chau_au" ? T.meta().eu.INDUSTRIES : T.meta().industries);
  async function edit(side, r, done) {
    const eu = side === "chau_au", E = T.meta().eu, sel = (n, l, list, none) => `<div class="f"><label for="bp-${n}">${l}</label><select class="select" id="bp-${n}" name="${n}">${none === null ? "" : opt("", none, r[n] || "")}${list.map(v => opt(v, v, r[n] || "")).join("")}</select></div>`, known = !r.country || !eu || E.COUNTRIES.includes(r.country);
    dialog({ title: r.id ? "Sửa dòng phí" : `Thêm dòng phí${eu ? " bên Châu Âu" : " bên Đài Loan"}`, small: true, body: `${eu ? sel("country", "Nước", known ? E.COUNTRIES : [r.country, ...E.COUNTRIES], "Chọn nước") : ""}${sel("industry", "Ngành nghề", trades(side), "Mọi ngành")}
      <div class="f"><label for="bp-c">Loại hợp đồng</label><input class="input" id="bp-c" name="contract" maxlength="60" value="${esc(r.contract || "")}" placeholder="Bỏ trống là mọi hợp đồng. Ví dụ: 3 năm"></div><div class="f"><label for="bp-f">Mức phí khách thấy</label><input class="input" id="bp-f" name="fee_text" maxlength="200" value="${esc(r.fee_text || "")}" placeholder="Viết rõ số tiền và loại tiền"></div>
      <div class="f"><label for="bp-d">Áp dụng từ ngày</label><input class="input" type="date" id="bp-d" name="from_date" value="${esc(r.from_date || "")}"><p class="hint">Bỏ trống là từ hôm nay.</p></div>`, foot: '<button type="button" class="btn btn-outline" data-close>Thôi</button><button class="btn btn-brand">Lưu</button>',
      onSubmit: async f => { const d = Object.fromEntries(["country", "industry", "contract", "fee_text", "from_date"].filter(k => f.elements[k]).map(k => [k, f.elements[k].value.trim()])); await api(r.id ? "PATCH" : "POST", `${at(side)}/fee-rates${r.id ? `/${r.id}` : ""}`, d); toast("Đã lưu bảng phí."); await done(); } });
  }
  /** el: chỗ trống trong trang Cài đặt. Mỗi bên người này được thấy là một bảng. */
  async function fees(el) {
    const sides = T.sides(), lists = {}, load = async side => { lists[side] = (await api("GET", `${at(side)}/fee-rates`)).rates; };
    const table = ([side, name]) => { const list = lists[side], eu = side === "chau_au"; return `<h3>${sides.length > 1 ? `Bên ${esc(name)}` : "Các mức phí"}</h3>${list.length ? `<ul class="dd-f">${list.map(r => `<li><div><strong>${esc([eu && r.country, r.industry || (eu ? "mọi ngành" : "Mọi ngành"), r.contract && `hợp đồng ${r.contract}`].filter(Boolean).join(", "))}</strong><br><b>${esc(r.fee_text)}</b> <span class="muted">${r.waiting ? "sẽ áp dụng" : "áp dụng"} từ ${day(r.from_date)}</span></div><div class="row"><button type="button" class="btn btn-outline btn-sm" data-act="bpsua" data-s="${side}" data-id="${r.id}">Sửa</button><button type="button" class="link" data-act="bpxoa" data-s="${side}" data-id="${r.id}">Xóa</button></div></li>`).join("")}</ul>` : '<p class="muted">Chưa có dòng nào. Web không tự đặt ra mức phí.</p>'}<p><button type="button" class="btn btn-outline" data-act="bpthem" data-s="${side}">Thêm dòng phí</button></p>`; };
    const draw = () => { el.innerHTML = `<h2>Bảng phí báo cho khách</h2><p class="muted">Nhập mức phí công ty đã chốt. Sau đó vào Đơn hàng, chọn nhiều đơn rồi bấm <strong>Điền theo bảng phí</strong>: web chỉ điền vào ô phí đang trống, đơn đã có phí giữ nguyên. Sửa bảng này không đổi phí của đơn đã điền.</p>${sides.map(table).join("")}`; };
    const one = d => lists[d.s].find(r => r.id === Number(d.id)), again = side => async () => { await load(side); draw(); };
    await Promise.all(sides.map(([s]) => load(s))); if (!el.isConnected) return; draw();
    act(el, { bpthem: d => edit(d.s, {}, again(d.s)), bpsua: d => edit(d.s, one(d), again(d.s)), bpxoa: d => confirmBox("Xóa dòng phí này?", "Đơn đã điền theo dòng này vẫn giữ mức phí của mình.", "Xóa", async () => { await api("DELETE", `${at(d.s)}/fee-rates/${d.id}`); toast("Đã xóa."); await again(d.s)(); }) });
  }

  return { row, sheet, chips, panel, acts, fill, fees };
};
