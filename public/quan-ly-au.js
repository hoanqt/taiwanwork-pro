/**
 * Trang quản trị bên Châu Âu: tổng quan, đơn hàng, quy trình đóng phí. Nạp trước admin.js, nhận các hàm dùng chung (T) từ đó.
 * Chỉ là giao diện: cán bộ Đài Loan gọi vào /admin/eu/ thì máy chủ từ chối.
 */
window.TWQuanLyAu = T => {
  const { $, $$, esc, nf, when, day, may, opt, api, toast, dialog, confirmBox, copyBox, val, badge, act, st, S, go } = T;
  const NAP = window.TWNapDonAu(T, { create: () => newOrder(), edit: (id, done) => editOrder(id, done) });
  const NO_FILTER = { q: "", country: "", page: 1 };
  let state = { status: "published", ...NO_FILTER };

  // ---------- Hai bên đặt cạnh nhau, chỉ người thấy cả hai bên mới có số liệu này ----------
  const sidesTable = sides => (sides ? `<div class="panel"><h2>Hai bên</h2><div class="tablewrap"><table class="t stack"><thead><tr><th>Bên</th><th>Đơn đang đăng</th><th>Chờ duyệt</th><th>Khách cần gọi</th><th>Quá giờ gọi</th><th>Cán bộ</th></tr></thead><tbody>${sides.map(s => `<tr><td class="name"><button class="link" data-act="side" data-s="${s.id}">${esc(s.name)}</button></td><td data-l="Đơn đang đăng">${nf(s.orders.published)}</td><td data-l="Chờ duyệt">${nf(s.orders.pending)}</td><td data-l="Khách cần gọi">${nf(s.leads_todo)}</td><td data-l="Quá giờ gọi">${nf(s.leads_late)}</td><td data-l="Cán bộ">${nf(s.staff)}</td></tr>`).join("")}</tbody></table></div><p class="muted" style="margin-bottom:0;">Chỉ Super Admin và Quản lý web thấy bảng này. Cán bộ mỗi bên không thấy đơn, khách, người đăng của bên kia.</p></div>` : "");

  async function overview(m, _a, ok) {
    const o = await api("GET", "/admin/eu/overview"); if (!ok()) return;
    badge("euorders", o.orders.pending); badge("eufees", o.fees_unread); if (o.leads) badge("leads", o.leads.todo);
    m.innerHTML = `${T.installPanel()}<div class="head"><h1>Tổng quan bên Châu Âu</h1>${may("orders.create") ? '<div class="row"><button class="btn btn-outline" data-act="new">Nhập tay</button><button class="btn btn-brand" data-act="nap">Nạp đơn</button></div>' : ""}</div>
      ${o.warnings.map(w => `<div class="warn${w.bad ? " bad" : ""}"><span>${esc(w.text)}</span>${T.canOpen(w.page) ? `<button class="btn btn-outline btn-sm" data-act="to" data-p="${w.page}">Mở</button>` : ""}</div>`).join("")}
      ${o.leads ? `<div class="nums" style="margin-top:14px;">${[["todo", "Khách cần gọi"], ["late", "Quá giờ gọi"], ...(may("leads.all") ? [["unassigned", "Khách chưa chia"]] : [])].map(([k, l]) => `<button data-act="lead" data-s="${k}"><b>${nf(o.leads[k])}</b><span>${l}</span></button>`).join("")}</div>` : ""}
      <div class="nums" style="margin-top:14px;">${[["published", "Đơn đang đăng"], ["pending", "Chờ duyệt"], ["closed", "Hết hạn"], ["archived", "Lưu trữ"]].map(([k, l]) => `<button data-act="list" data-s="${k}"><b>${nf(o.orders[k])}</b><span>${l}</span></button>`).join("")}</div>${sidesTable(o.sides)}`;
    act(m, { ...T.installActs, new: () => newOrder(), nap: () => go("euintake"), to: d => go(d.p), side: d => T.setSide(d.s), lead: d => go("leads", { status: d.s, officer: "", q: "", page: 1 }), list: d => go("euorders", { ...NO_FILTER, status: d.s }) });
  }

  // ---------- Đơn hàng ----------
  /** Các mục hay bị hỏi. Bấm là chèn sẵn đầu dòng vào ghi chú, cán bộ viết tiếp. */
  const NOTE_HINTS = ["Hợp với ai", "Công việc hằng ngày", "Lương thực nhận", "Thời tiết", "Chỗ ở", "Vợ chồng đi cùng", "Hồ sơ hay bị trả lại", "Đơn có thật không", "Bao lâu thì bay"];
  /** Giấy tờ hay gặp. Bấm là thêm một dòng, sửa lại cho đúng yêu cầu của đơn. */
  const DOC_HINTS = ["Hộ chiếu còn hạn", "Phiếu lý lịch tư pháp số 2", "Giấy khám sức khỏe", "Giấy khai sinh bản sao", "Sơ yếu lý lịch có xác nhận địa phương", "Giấy xác nhận thông tin cư trú", "CCCD bản sao công chứng", "Giấy chứng nhận kết hôn", "Bằng cấp, chứng chỉ nghề", "Bằng lái xe", "Ảnh thẻ"];
  const docLines = v => String(v || "").split(/\s*[;\n]\s*/).map(x => x.trim()).filter(Boolean);
  const NUMS = ["total_slots", "age_min", "age_max", "height_male", "height_female", "weight_male", "weight_female", "salary_min", "salary_max", "fee_plan_id"], TRI = ["experience_required", "couple_friendly"];
  const officers = () => T.meta().officers.filter(u => ["chau_au", "all"].includes(u.market));

  function orderForm(o, plans) {
    const E = T.meta().eu, miss = k => ((o.missing || []).includes({ country: "Nước làm việc", industry: "Ngành nghề", total_slots: "Số lượng", salary_min: "Lương" }[k]) ? " miss" : "");
    const t = (n, l, ph = "", wide = false) => `<div class="f${wide ? " wide" : ""}"><label for="e-${n}">${l}</label><input class="input" id="e-${n}" name="${n}" value="${esc(o[n])}" placeholder="${esc(ph)}"></div>`;
    const num = (n, l) => `<div class="f"><label for="e-${n}">${l}</label><input class="input${miss(n)}" id="e-${n}" name="${n}" type="number" inputmode="numeric" value="${esc(o[n])}"></div>`;
    const sel = (n, l, list, none = "Chưa rõ", cur = o[n]) => `<div class="f"><label for="e-${n}">${l}</label><select class="select${miss(n)}" id="e-${n}" name="${n}">${none === null ? "" : opt("", none, cur)}${list.map(x => (Array.isArray(x) ? opt(x[0], x[1], cur) : opt(x, x, cur))).join("")}</select></div>`;
    const area = (n, l, rows, ph = "") => `<div class="f wide"><label for="e-${n}">${l}</label><textarea class="textarea" id="e-${n}" name="${n}" rows="${rows}" placeholder="${esc(ph)}">${esc(n === "docs_text" ? docLines(o[n]).join("\n") : o[n])}</textarea></div>`;
    const date = (n, l) => `<div class="f"><label for="e-${n}">${l}</label><input class="input" id="e-${n}" name="${n}" type="date" value="${esc(o[n])}"></div>`;
    const yes = v => (v === null || v === undefined ? "" : v ? "1" : "0"), box = (title, sub, html, cls = "") => `<fieldset class="srcbox ${cls}"><legend>${title}</legend>${sub ? `<p class="muted boxsub">${sub}</p>` : ""}<div class="form">${html}</div></fieldset>`;
    return box("Đơn hàng", "", `${t("title", "Tên đơn hàng", "Ví dụ: Trồng, thu hoạch nông sản", true)}${sel("country", "Nước làm việc", E.COUNTRIES)}${t("city", "Thành phố, vùng", "Ví dụ: Ierapetra, đảo Crete")}${sel("industry", "Ngành nghề", E.INDUSTRIES)}${t("employer", "Chủ sử dụng")}${num("total_slots", "Số lượng")}${t("approval_no", "Số phiếu của Cục QLLĐNN")}${sel("supplier", "Đơn vị tuyển (khách thấy)", [["company", "Công ty trực tiếp tuyển"], ["other", "Đơn vị khác tuyển"]], "Chưa rõ, khách thấy: đang cập nhật")}${t("code", "Mã đơn (bỏ trống thì tự đánh số)")}<label class="check wide"><input type="checkbox" name="urgent" ${o.urgent ? "checked" : ""}> Tuyển gấp</label>`)
      + box("Lương và giờ làm", "", `${num("salary_min", "Lương từ (một tháng)")}${num("salary_max", "Lương đến (nếu có)")}${sel("currency", "Loại tiền", E.CURRENCIES, null, o.currency || "EUR")}${t("salary_note", "Nói rõ thêm về lương", "Ví dụ: lương cơ bản, chưa tính làm thêm")}${t("hours_text", "Giờ làm")}${t("overtime_text", "Làm thêm")}`)
      + box("Điều kiện", "", `${sel("gender", "Giới tính", T.meta().genders)}${num("age_min", "Tuổi từ")}${num("age_max", "Tuổi đến")}${num("height_male", "Cao tối thiểu nam (cm)")}${num("height_female", "Cao tối thiểu nữ (cm)")}${num("weight_male", "Nặng tối thiểu nam (kg)")}${num("weight_female", "Nặng tối thiểu nữ (kg)")}${sel("experience_required", "Yêu cầu kinh nghiệm", [["1", "Có"], ["0", "Không"]], "Chưa rõ", yes(o.experience_required))}${sel("couple_friendly", "Nhận vợ chồng", [["1", "Có"], ["0", "Không"]], "Chưa rõ", yes(o.couple_friendly))}${t("language_text", "Ngoại ngữ")}${area("requirements", "Yêu cầu khác", 2)}`)
      + box("Ăn ở, đi lại, hợp đồng", "", `${t("housing_text", "Chỗ ở")}${t("meal_text", "Ăn uống")}${t("flight_text", "Vé máy bay")}${t("contract_text", "Hợp đồng")}${area("summary", "Nội dung công việc", 3)}`)
      + box("Giấy tờ hồ sơ yêu cầu", "Mỗi dòng một giấy tờ. Khách, cộng tác viên và trợ lý đều thấy phần này.", `<div class="wide hints" role="group" aria-label="Thêm giấy tờ">${DOC_HINTS.map(h => `<button type="button" class="chip-add" data-doc="${esc(h)}">+ ${esc(h)}</button>`).join("")}</div>${area("docs_text", "Danh sách giấy tờ", 6, "Hộ chiếu còn hạn tối thiểu 36 tháng\nPhiếu lý lịch tư pháp số 2")}<div class="wide muted" id="e-docs" role="status"></div>`, "docbox")
      + box("Tuyển và hạn nộp", "", `${t("interview_type", "Hình thức tuyển")}${date("interview_date", "Ngày phỏng vấn")}${date("deadline", "Hạn nộp hồ sơ")}${t("depart_text", "Dự kiến bay")}${t("fee_text", "Chi phí (khách thấy, chỉ ghi khi công ty đã chốt)", "", true)}`)
      + box("Ghi chú gửi cộng tác viên", "Mỗi dòng một ý, viết dạng <b>Tên mục: nội dung</b>. Trợ lý đọc phần này để trả lời cộng tác viên và người lao động, nên chỉ ghi điều đúng. Dòng về hoa hồng vẫn nằm trong tin gửi cộng tác viên nhưng trợ lý không nói ra.", `<div class="wide hints" role="group" aria-label="Chèn mục">${NOTE_HINTS.map(h => `<button type="button" class="chip-add" data-hint="${esc(h)}">+ ${esc(h)}</button>`).join("")}</div>${area("ctv_note", "Ghi chú", 8, "Hợp với ai: người quen việc đồng áng\nThời tiết: mùa hè nắng nóng, mang quần áo mỏng")}<div class="wide muted" id="e-count" role="status"></div>`, "ctvbox")
      + box("Nội bộ", "Khách, cộng tác viên và trợ lý trên web không thấy phần này.", `${sel("officer_id", "Cán bộ phụ trách (web hiện tên, bấm Liên hệ mới thấy số)", officers().map(u => [u.id, u.phone ? `${u.name} – ${u.phone}` : u.name]), "Không gán, dùng hotline công ty")}${sel("fee_plan_id", "Quy trình đóng phí", plans.map(p => [p.id, p.name]), "Chưa chọn")}${area("internal_note", "Ghi chú nội bộ", 3)}`);
  }
  /** Sau khi hộp thoại mở: nút chèn mục và dòng đếm ý. */
  function wireNote() {
    const docs = $("#e-docs_text"), many = $("#e-docs");
    if (docs) {
      const show = () => { const n = docLines(docs.value).length; many.textContent = n ? `${n} giấy tờ.` : "Chưa có giấy tờ nào. Khách sẽ thấy: đang cập nhật."; }; docs.addEventListener("input", show); show();
      $(".docbox .hints").onclick = e => { const b = e.target.closest("[data-doc]"); if (!b || docs.matches(":disabled")) return; const have = docLines(docs.value); if (have.some(x => x.toLowerCase().startsWith(b.dataset.doc.toLowerCase()))) return toast("Đã có giấy tờ này."); docs.value = [...have, b.dataset.doc].join("\n"); docs.focus(); docs.scrollTop = docs.scrollHeight; show(); };
    }
    const ta = $("#e-ctv_note"), out = $("#e-count"); if (!ta) return;
    const count = () => { const rows = ta.value.split("\n").filter(l => l.trim()), empty = rows.filter(l => /^[^:]{2,40}:\s*$/.test(l.trim())).length; out.textContent = rows.length ? `${rows.length} ý${empty ? `, ${empty} mục chưa viết nội dung nên sẽ bị bỏ qua` : ""}.` : "Chưa có ghi chú: trợ lý chỉ trả lời được theo các ô ở trên."; };
    ta.addEventListener("input", count); count();
    $(".ctvbox .hints").onclick = e => { const b = e.target.closest("[data-hint]"); if (!b || ta.disabled || ta.matches(":disabled")) return; const at = ta.value.trimEnd(); ta.value = `${at}${at ? "\n" : ""}${b.dataset.hint}: `; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.scrollTop = ta.scrollHeight; count(); };
  }
  function readOrder(f) {
    const o = {}; for (const e of f.elements) if (e.name) o[e.name] = e.type === "checkbox" ? e.checked : e.value.trim();
    o.docs_text = docLines(o.docs_text).join("; ");
    for (const k of NUMS) o[k] = o[k] === "" ? null : Number(o[k]); for (const k of TRI) o[k] = o[k] === "" ? null : o[k] === "1";
    for (const k of ["country", "industry", "gender", "deadline", "interview_date", "officer_id"]) o[k] = o[k] || null; return o;
  }
  const allPlans = async () => (may("fees.view") ? (await api("GET", "/admin/eu/fees")).plans : []);
  const back = () => { if (["euorders", "euoverview"].includes(T.page())) go(T.page()); };

  /** Đơn đọc từ tệp hay nhóm Zalo: hiện tệp gốc, tin gốc cạnh các ô để cán bộ so lại trước khi đăng. */
  function sourceBox(o) {
    if (!["file", "paste", "zalo"].includes(o.source)) return "";
    const pics = (o.files || []).filter(f => f.on_disk && NAP.isPic(f.kind)), rest = (o.files || []).filter(f => !NAP.isPic(f.kind) || !f.on_disk);
    return `<section class="nguon"><div><strong>Trợ lý đọc từ ${o.source === "zalo" ? `nhóm Zalo ${esc(o.group_name || "đã gỡ")}` : esc(o.source_name.toLowerCase())}</strong>${o.source === "zalo" ? `<div class="muted">${esc(o.sender_name || "Chưa rõ tên")} đăng ${when(o.posted_at)}</div>` : ""}</div>
      ${o.warnings.length ? `<ul class="reasons">${o.warnings.map(w => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}${o.leftover.length ? `<div class="muted">Chưa xếp vào ô nào, anh/chị xem có cần ghi thêm không:</div><ul class="sot">${o.leftover.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${pics.map(f => `<details data-pic="${f.id}"><summary>Xem ảnh gốc: ${esc(f.name)}</summary><p class="muted">Đang mở ảnh...</p></details>`).join("")}${rest.length ? `<div class="row">${rest.map(f => (f.on_disk ? `<button type="button" class="btn btn-outline btn-sm" data-get="${f.id}" data-n="${esc(f.name)}">Tải ${esc(f.name)}</button>` : `<span class="muted">${esc(f.name)}: tệp gốc không còn trên máy</span>`)).join("")}</div>` : ""}
      ${o.raw_text ? `<details><summary>Xem chữ trợ lý đọc được</summary><pre class="raw">${esc(o.raw_text)}</pre></details>` : ""}</section>`;
  }
  function wireSource() {
    $$(".nguon [data-pic]").forEach(d => { d.ontoggle = async () => { if (!d.open || d.dataset.on) return; d.dataset.on = 1; try { const src = await NAP.picture(d.dataset.pic); $("p", d).outerHTML = `<img class="ndimg" src="${src}" alt="Ảnh gốc của đơn">`; } catch (err) { $("p", d).textContent = err.message; delete d.dataset.on; } }; });
    $$(".nguon [data-get]").forEach(b => { b.onclick = () => NAP.save(b.dataset.get, b.dataset.n).catch(e => toast(e.message)); });
  }
  async function editOrder(id, done) {
    const [{ order: o, fee_plan: plan }, plans] = await Promise.all([api("GET", `/admin/eu/orders/${id}`), allPlans()]);
    const editable = o.status !== "archived" && (may(o.status === "pending" ? "orders.edit_unpublished" : "orders.edit_published") || (may("orders.edit_own") && o.officer_id === T.me().id)), pub = editable && may("orders.publish") && o.status === "pending";
    dialog({ title: `${o.code}`, body: `<div class="row">${st(o.status)}<span class="muted">${esc(o.created_by)} tạo ${when(o.created_at)}${o.published_by ? ` • ${esc(o.published_by)} đăng ${when(o.published_at)}` : ""}</span></div>
      ${sourceBox(o)}${o.missing.length ? `<ul class="reasons"><li>Thiếu nên chưa đăng được: ${esc(o.missing.join(", "))}</li></ul>` : ""}${o.advised.length ? `<p class="muted" style="margin:0;">Nên bổ sung: ${esc(o.advised.join(", "))}.</p>` : ""}
      <div class="row"><button type="button" class="btn btn-outline btn-sm" id="e-send">Tin gửi cộng tác viên</button>${o.status === "published" ? `<a class="btn btn-outline btn-sm" href="./hai-ben/chau-au/don/${o.id}" target="_blank" rel="noopener">Xem như khách</a>` : ""}</div>
      ${plan ? `<details class="feein"><summary><strong>Quy trình đóng phí: ${esc(plan.name)}</strong> ${plan.read ? "" : st("pending", "Chưa đọc")}</summary>${planBody(plan)}</details>` : ""}
      <fieldset ${editable ? "" : "disabled"} class="plainset">${orderForm(o, plans)}</fieldset>`,
      foot: `<button type="button" class="btn btn-outline" data-close>Đóng</button>${editable ? '<button class="btn btn-outline" value="save">Lưu</button>' : ""}${pub ? '<button class="btn btn-brand" value="publish">Lưu và đăng</button>' : ""}`,
      onSubmit: async (f, how) => { await api("PATCH", `/admin/eu/orders/${id}`, { ...readOrder(f), version: o.version }); if (how === "publish") await api("POST", `/admin/eu/orders/${id}/publish`); toast(how === "publish" ? "Đã đăng đơn lên tab Châu Âu." : "Đã lưu."); (done || back)(); } });
    wireNote(); wireSource(); $("#e-send").onclick = () => sendBox(id).catch(e => toast(e.message));
  }
  async function newOrder(draft = {}, done) {
    const plans = await allPlans(), mine = officers().some(u => u.id === T.me().id && u.care) ? T.me().id : null;
    dialog({ title: "Tạo đơn châu Âu", body: orderForm({ currency: "EUR", officer_id: mine, ...draft }, plans), foot: `<button type="button" class="btn btn-outline" data-close>Đóng</button><button class="btn btn-outline" value="save">Lưu vào Chờ duyệt</button>${may("orders.publish") ? '<button class="btn btn-brand" value="publish">Đăng ngay</button>' : ""}`,
      onSubmit: async (f, how) => { const r = await api("POST", "/admin/eu/orders", { ...readOrder(f), publish: how === "publish" }); toast(`Đã ${how === "publish" ? "đăng" : "lưu"} đơn ${r.order.code}.`); (done || back)(); } });
    wireNote();
  }
  /** Cùng loại việc, khác chủ: chép đơn cũ, bỏ những ô riêng của từng chủ. */
  async function cloneOrder(id) { const { order: o } = await api("GET", `/admin/eu/orders/${id}`); const { id: _i, code, employer, approval_no, deadline, interview_date, missing, advised, files, warnings, leftover, raw_text, source, ...keep } = o; await newOrder(keep); $("#e-employer").focus(); toast("Đã chép đơn. Điền chủ sử dụng, số phiếu và hạn nộp mới."); }
  /** Cán bộ xem lại tin rồi mới gửi. Web không tự gửi Zalo. */
  async function sendBox(id) {
    const { text } = await api("GET", `/admin/eu/orders/${id}/ctv`), share = T.phone() && !!navigator.share;
    copyBox("Tin gửi cộng tác viên", "Đọc lại rồi chép, dán vào Zalo. Tin không có quy trình đóng phí và ghi chú nội bộ.", text, share ? '<p><button type="button" class="btn btn-zalo" id="e-share">Chia sẻ qua Zalo, Messenger</button></p>' : "");
    const ta = $("#dlg textarea"); ta.rows = 16; ta.style.cssText = "font:inherit;font-size:14.5px;line-height:1.55"; if (share) $("#e-share").onclick = () => navigator.share({ text }).catch(() => { /* người dùng thôi không gửi */ });
  }

  async function orders(m, arg, ok) {
    if (arg) state = { ...state, ...arg }; const q = state, r = await api("GET", `/admin/eu/orders?${new URLSearchParams(q)}`); if (!ok()) return;
    const num = s => (q.q || q.country ? r.found : r.counts)[s], all = Object.keys(r.counts).reduce((t, s) => t + num(s), 0), pub = may("orders.publish"), arch = may("orders.archive"); badge("euorders", r.counts.pending);
    const btn = (o, a, l, c = "btn-outline") => `<button class="btn ${c} btn-sm" data-act="${a}" data-id="${o.id}">${l}</button>`;
    m.innerHTML = `<div class="head"><h1>Đơn hàng châu Âu</h1>${may("orders.create") ? '<div class="row"><button class="btn btn-outline" data-act="new">Nhập tay</button><button class="btn btn-brand" data-act="nap">Nạp đơn</button></div>' : ""}</div>
      <div class="tabs" role="tablist"><button role="tab" aria-selected="${q.status === "all"}" data-act="tab" data-s="all">Tất cả (${nf(all)})</button>${["pending", "published", "closed", "archived"].map(s => `<button role="tab" aria-selected="${s === q.status}" data-act="tab" data-s="${s}">${S[s]} (${nf(num(s))})</button>`).join("")}</div>
      <input class="input" id="q" type="search" placeholder="Tìm chủ sử dụng, nước, việc, số phiếu, người đăng..." value="${esc(q.q)}" aria-label="Tìm đơn">
      <div class="bysrc"><select class="select" id="ct" aria-label="Lọc theo nước">${opt("", "Mọi nước", q.country)}${T.meta().eu.COUNTRIES.map(c => opt(c, c, q.country)).join("")}</select></div>
      <div class="panel">${r.orders.map(o => `<div class="item"><span></span><div><div class="row">${st(o.status, o.status === "closed" && !o.closed_reason ? "Đã tuyển xong" : "")}<strong>${esc(o.code)}</strong>${o.urgent ? st("late", "Tuyển gấp") : ""}</div><h3>${esc(o.title)}</h3>
        <div class="muted">${esc([[o.city, o.country].filter(Boolean).join(", ") || "Chưa rõ nơi làm", o.employer, o.pay || "Chưa có lương", o.total_slots ? `${o.total_slots} người` : "", o.deadline ? `hạn ${day(o.deadline)}` : ""].filter(Boolean).join(" • "))}</div>
        <div class="src">Người đăng: <strong>${esc(o.created_by)}</strong> • Phụ trách: <strong>${esc(o.officer_name || "Hotline công ty")}</strong>${o.fee_plan_id ? "" : " • Chưa gắn quy trình phí"} • ${o.docs.length ? `${o.docs.length} giấy tờ hồ sơ` : "Chưa có giấy tờ hồ sơ"}${o.source === "zalo" ? `<br>Nguồn: nhóm Zalo <strong>${esc(o.group_name || "đã gỡ")}</strong>${o.sender_name ? `, ${esc(o.sender_name)} đăng ${when(o.posted_at)}` : ""}` : o.source === "manual" ? "" : `<br>Nguồn: ${esc(o.source_name.toLowerCase())}`}</div>
        ${o.ctv_note ? `<p class="note1">${esc(o.ctv_note.split("\n").filter(Boolean).slice(0, 2).join(" • "))}</p>` : '<p class="note1 none">Chưa có ghi chú gửi cộng tác viên. Trợ lý chưa trả lời kỹ được.</p>'}${o.missing.length || o.warnings.length ? `<ul class="reasons">${o.missing.length ? `<li>Thiếu: ${esc(o.missing.join(", "))}</li>` : ""}${o.warnings.map(w => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}</div>
        <div class="acts">${o.status === "archived" ? btn(o, "open", "Xem") : btn(o, "open", "Xem, sửa")}${o.status !== "archived" ? btn(o, "send", "Gửi CTV") : ""}${o.status === "pending" && pub ? btn(o, "publish", "Đăng", "btn-brand") : ""}${o.status === "published" && pub ? btn(o, "close", "Đã tuyển xong") : ""}${o.status === "closed" && pub ? btn(o, "publish", "Đăng lại") : ""}${may("orders.create") ? btn(o, "clone", "Chép thành đơn mới") : ""}${o.status === "archived" ? (arch ? btn(o, "restore", "Khôi phục") : "") : arch ? btn(o, "archive", "Lưu trữ") : ""}</div></div>`).join("") || `<p class="muted" style="margin:0;">Không có đơn nào ở mục này.</p>`}</div>
      ${r.total > r.size ? `<div class="row" style="justify-content:center;"><button class="btn btn-outline" data-act="pg" data-d="-1" ${q.page <= 1 ? "disabled" : ""}>Trang trước</button><span>Trang ${q.page}/${Math.ceil(r.total / r.size)}</span><button class="btn btn-outline" data-act="pg" data-d="1" ${q.page * r.size >= r.total ? "disabled" : ""}>Trang sau</button></div>` : ""}`;
    const does = (a, msg) => async d => { await api("POST", `/admin/eu/orders/${d.id}/${a}`); toast(msg); go("euorders"); };
    act(m, { new: () => newOrder(), nap: () => go("euintake"), open: d => editOrder(d.id), send: d => sendBox(d.id), clone: d => cloneOrder(d.id), tab: d => go("euorders", { status: d.s, page: 1 }), pg: d => go("euorders", { page: q.page + Number(d.d) }), publish: does("publish", "Đã đăng đơn lên tab Châu Âu."), close: does("close", "Đã đánh dấu tuyển xong."), restore: does("restore", "Đã khôi phục vào Chờ duyệt."),
      archive: d => confirmBox("Lưu trữ đơn này?", "Đơn ẩn khỏi web, khôi phục lại được.", "Lưu trữ", () => does("archive", "Đã lưu trữ.")(d)) });
    let deb; $("#q").oninput = e => { clearTimeout(deb); deb = setTimeout(async () => { await go("euorders", { q: e.target.value, page: 1 }); const i = $("#q"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 450); };
    $("#ct").onchange = e => go("euorders", { country: e.target.value, page: 1 });
  }

  // ---------- Quy trình đóng phí ----------
  const none = v => (v ? esc(v) : '<span class="none">Chưa nhập</span>');
  const planBody = p => `${p.notice ? `<p class="notice">${esc(p.notice)}</p>` : ""}<div class="tablewrap"><table class="t stack fee"><thead><tr><th>Đợt</th><th>Khi nào</th><th>Số tiền</th><th>Cách nộp</th><th>Hoàn lại khi không đi</th></tr></thead><tbody>${p.steps.map(s => `<tr><td class="name"><strong>${esc(s.name)}</strong></td><td data-l="Khi nào">${none(s.when)}</td><td data-l="Số tiền"><strong>${none(s.amount)}</strong></td><td data-l="Cách nộp">${none(s.how)}</td><td data-l="Hoàn lại">${none(s.refund)}</td></tr>`).join("")}</tbody></table></div>`;
  function planForm(p = { steps: [{}, {}, {}] }) {
    const F = [["name", "Tên đợt", "Đợt 1"], ["when", "Đóng khi nào", "Khi nộp hồ sơ"], ["amount", "Số tiền", "Bỏ trống thì hiện Chưa nhập"], ["how", "Cách nộp", "Quầy kế toán, có phiếu thu"], ["refund", "Hoàn lại khi không đi", ""]];
    const row = (s = {}) => `<fieldset class="srcbox step"><legend>Đợt <button type="button" class="link" data-del aria-label="Bỏ đợt này">Bỏ</button></legend><div class="form">${F.map(([k, l, ph]) => `<div class="f${k === "refund" ? " wide" : ""}"><label>${l}<input class="input" data-k="${k}" value="${esc(s[k])}" placeholder="${esc(ph)}"></label></div>`).join("")}</div></fieldset>`;
    dialog({ title: p.id ? "Sửa quy trình đóng phí" : "Thêm quy trình đóng phí", body: `<div class="form"><div class="f"><label for="p-name">Tên quy trình</label><input class="input" id="p-name" name="name" value="${esc(p.name)}" placeholder="Ví dụ: Hy Lạp, nông nghiệp"></div><div class="f"><label for="p-c">Nước</label><select class="select" id="p-c" name="country">${opt("", "Áp dụng chung", p.country)}${T.meta().eu.COUNTRIES.map(c => opt(c, c, p.country)).join("")}</select></div>
        <div class="f wide"><label for="p-n">Thông báo cho cán bộ</label><textarea class="textarea" id="p-n" name="notice" rows="3" placeholder="Ví dụ: từ ngày 1 tháng 3 chỉ thu qua tài khoản công ty">${esc(p.notice)}</textarea></div></div><div id="steps">${p.steps.map(row).join("")}</div><button type="button" class="btn btn-outline" id="p-add">Thêm đợt</button><p class="muted" style="margin:0;">Lưu xong, cán bộ bên Châu Âu thấy thông báo khi mở trang quản trị và phải bấm Tôi đã đọc.</p>`,
      foot: '<button type="button" class="btn btn-outline" data-close>Đóng</button><button class="btn btn-brand">Lưu và thông báo</button>',
      onSubmit: async f => { const steps = $$(".step", f).map(b => Object.fromEntries($$("[data-k]", b).map(i => [i.dataset.k, i.value.trim()]))); await api(p.id ? "PATCH" : "POST", `/admin/eu/fees${p.id ? `/${p.id}` : ""}`, { name: val(f, "name"), country: val(f, "country"), notice: val(f, "notice"), steps, ...(p.id ? { version: p.version } : {}) }); toast("Đã lưu và báo cho cán bộ."); go("eufees"); } });
    $("#p-add").onclick = () => { if ($$(".step").length >= 12) return toast("Tối đa 12 đợt."); $("#steps").insertAdjacentHTML("beforeend", row()); $$(".step").at(-1).querySelector("input").focus(); };
    $("#steps").onclick = e => { if (e.target.closest("[data-del]")) e.target.closest(".step").remove(); };
  }
  async function fees(m, _a, ok) {
    const { plans } = await api("GET", "/admin/eu/fees"); if (!ok()) return; const can = may("fees.manage"); badge("eufees", plans.filter(p => !p.read).length);
    m.innerHTML = `<div class="head"><h1>Quy trình đóng phí</h1>${can ? '<button class="btn btn-brand" data-act="new">Thêm quy trình</button>' : ""}</div><p class="muted">Chỉ nội bộ bên Châu Âu. Khách, cộng tác viên và trợ lý trên web không thấy. Sửa quy trình thì mọi người phải đọc lại.</p>
      ${plans.map(p => `<section class="panel fee-plan${p.read ? "" : " unread"}"><div class="head"><div><h2>${esc(p.name)}</h2><div class="muted">${esc(p.country || "Áp dụng chung")} • ${p.orders} đơn đang dùng • ${esc(p.updated_by)} cập nhật ${when(p.updated_at)}, lần ${p.version}</div></div>${p.read ? st("published", "Đã đọc") : `<button class="btn btn-brand" data-act="read" data-id="${p.id}">Tôi đã đọc</button>`}</div>${planBody(p)}
        ${can ? `${p.readers && p.readers.length ? `<p class="muted readers">Đã đọc: ${esc(p.readers.filter(x => x.read).map(x => x.name).join(", ") || "chưa ai")}.${p.readers.some(x => !x.read) ? ` <strong>Chưa đọc: ${esc(p.readers.filter(x => !x.read).map(x => x.name).join(", "))}.</strong>` : ""}</p>` : ""}<div class="row"><button class="btn btn-outline btn-sm" data-act="edit" data-id="${p.id}">Sửa</button><button class="btn btn-outline btn-sm" data-act="del" data-id="${p.id}">Ngừng dùng</button></div>` : ""}</section>`).join("") || `<div class="panel"><p class="muted" style="margin:0;">Chưa có quy trình nào.${can ? " Bấm Thêm quy trình để nhập các đợt đóng." : ""}</p></div>`}`;
    const by = id => plans.find(p => p.id === Number(id));
    act(m, { new: () => planForm(), edit: d => planForm(by(d.id)), read: async d => { await api("POST", `/admin/eu/fees/${d.id}/read`); toast("Đã ghi nhận."); go("eufees"); },
      del: d => confirmBox(`Ngừng dùng ${by(d.id).name}?`, "Quy trình được gỡ khỏi các đơn đang gắn. Nhật ký vẫn giữ nội dung cũ.", "Ngừng dùng", async () => { await api("DELETE", `/admin/eu/fees/${d.id}`); toast("Đã ngừng dùng."); go("eufees"); }) });
  }

  /** Tên các ô để nhật ký đọc được. */
  const NAMES = { country: "Nước", city: "Nơi làm", employer: "Chủ sử dụng", salary_min: "Lương từ", salary_max: "Lương đến", currency: "Loại tiền", salary_note: "Ghi chú lương", hours_text: "Giờ làm", meal_text: "Ăn uống", flight_text: "Vé máy bay", contract_text: "Hợp đồng", language_text: "Ngoại ngữ", interview_type: "Hình thức tuyển", interview_date: "Ngày phỏng vấn", depart_text: "Dự kiến bay", docs_text: "Giấy tờ hồ sơ", approval_no: "Số phiếu của Cục", ctv_note: "Ghi chú gửi CTV", internal_note: "Ghi chú nội bộ", fee_plan_id: "Quy trình phí", urgent: "Tuyển gấp", code: "Mã đơn", height_male: "Cao nam", height_female: "Cao nữ", weight_male: "Nặng nam", weight_female: "Nặng nữ", experience_required: "Yêu cầu kinh nghiệm", couple_friendly: "Nhận vợ chồng", steps: "Các đợt", notice: "Thông báo" };
  return { NAMES, VIEW: { euoverview: overview, ...NAP.VIEW, euorders: orders, eufees: fees }, chat: NAP.chat, publish: NAP.publish, redraw: NAP.redraw, busy: NAP.busy, sidesTable, editOrder, unread: async () => (may("fees.view") ? (await api("GET", "/admin/eu/fees")).plans.filter(p => !p.read).length : 0) };
};
