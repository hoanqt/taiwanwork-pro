/**
 * Phần riêng của bên Châu Âu trong trang quản trị: tổng quan, các ô của đơn, quy trình đóng phí. Nạp trước admin.js, nhận các hàm dùng chung (T) từ đó.
 * Chỉ là giao diện: cán bộ Đài Loan gọi vào /admin/eu/ thì máy chủ từ chối.
 */
window.TWQuanLyAu = T => {
  const { $, $$, esc, nf, when, may, opt, api, toast, dialog, confirmBox, copyBox, val, badge, act, st, go } = T;

  // ---------- Hai bên đặt cạnh nhau, chỉ người thấy cả hai bên mới có số liệu này ----------
  const sidesTable = sides => (sides ? `<div class="panel"><h2>Hai bên</h2><div class="tablewrap"><table class="t stack"><thead><tr><th>Bên</th><th>Đơn đang đăng</th><th>Chờ duyệt</th><th>Khách cần gọi</th><th>Quá giờ gọi</th><th>Cán bộ</th></tr></thead><tbody>${sides.map(s => `<tr><td class="name"><button class="link" data-act="side" data-s="${s.id}">${esc(s.name)}</button></td><td data-l="Đơn đang đăng">${nf(s.orders.published)}</td><td data-l="Chờ duyệt">${nf(s.orders.pending)}</td><td data-l="Khách cần gọi">${nf(s.leads_todo)}</td><td data-l="Quá giờ gọi">${nf(s.leads_late)}</td><td data-l="Cán bộ">${nf(s.staff)}</td></tr>`).join("")}</tbody></table></div><p class="muted" style="margin-bottom:0;">Chỉ Super Admin và Quản lý web thấy bảng này. Cán bộ mỗi bên không thấy đơn, khách, người đăng của bên kia.</p></div>` : "");

  async function overview(m, _a, ok) {
    const [o, khoa, hoi, viec] = await Promise.all([api("GET", "/admin/eu/overview"), T.lockInfo(), T.PH.load(), T.CS.load()]); if (!ok()) return;
    badge("euorders", o.orders.pending); badge("eufees", o.fees_unread); if (o.leads) badge("leads", o.leads.todo);
    m.innerHTML = `${khoa ? "" : T.installPanel()}<div class="head"><h1>Tổng quan</h1>${may("orders.create") ? '<button class="btn btn-brand" data-act="nap">Lấy đơn mới</button>' : ""}</div>${T.lockTop(khoa)}${khoa ? T.installPanel() : ""}${T.CS.card(viec)}${T.PH.panel(hoi, true)}${T.DON.board(o.orders, o.leads)}
      ${o.warnings.map(w => `<div class="warn${w.bad ? " bad" : ""}"><span>${esc(w.text)}</span>${T.canOpen(w.page) ? `<button class="btn btn-outline btn-sm" data-act="to" data-p="${w.page}">Mở</button>` : ""}</div>`).join("")}
      ${T.PH.panel(hoi, false)}${T.DD.panel(o.info)}${sidesTable(o.sides)}`;
    act(m, { ...T.installActs, ...T.lockActs(khoa), ...T.PH.acts(hoi, () => go("euoverview")), ...T.DD.acts(), ...T.CS.cardActs, ...T.DON.boardActs(() => go("euoverview")), to: d => go(d.p), side: d => T.setSide(d.s) }); await T.DON.boardGaps(ok);
  }

  // ---------- Các ô của đơn châu Âu trong màn hình sửa đơn, cách bày chung ở don-hang.js ----------
  /** Các mục hay bị hỏi. Bấm là chèn sẵn đầu dòng vào ghi chú, cán bộ viết tiếp. */
  const NOTE_HINTS = ["Hợp với ai", "Công việc hằng ngày", "Lương thực nhận", "Thời tiết", "Chỗ ở", "Vợ chồng đi cùng", "Hồ sơ hay bị trả lại", "Đơn có thật không", "Bao lâu thì bay"];
  /** Giấy tờ hay gặp. Bấm là thêm một dòng, sửa lại cho đúng yêu cầu của đơn. */
  const DOC_HINTS = ["Hộ chiếu còn hạn", "Phiếu lý lịch tư pháp số 2", "Giấy khám sức khỏe", "Giấy khai sinh bản sao", "Sơ yếu lý lịch có xác nhận địa phương", "Giấy xác nhận thông tin cư trú", "CCCD bản sao công chứng", "Giấy chứng nhận kết hôn", "Bằng cấp, chứng chỉ nghề", "Bằng lái xe", "Ảnh thẻ"];
  const docLines = v => String(v || "").split(/\s*[;\n]\s*/).map(x => x.trim()).filter(Boolean);
  const allPlans = async () => (may("fees.view") ? (await api("GET", "/admin/eu/fees")).plans : []); let plans = [];
  const chips = (list, k) => `<div class="wide hints" role="group">${list.map(h => `<button type="button" class="chip-add" data-${k}="${esc(h)}">+ ${esc(h)}</button>`).join("")}</div>`;
  /** Nút chèn mục, dòng đếm ý và phần xem quy trình phí. Gọi lại mỗi lần vẽ màn hình đơn. */
  function wire(root) {
    wireCountry(root);
    const docs = $("#o-docs_text", root), many = $("#e-docs", root), ta = $("#o-ctv_note", root), out = $("#e-count", root), plan = $("#o-fee_plan_id", root), off = e => !e || e.matches(":disabled");
    const showDocs = () => { const n = docLines(docs.value).length; many.textContent = n ? `${n} giấy tờ.` : "Chưa có giấy tờ nào. Khách sẽ thấy: đang cập nhật."; }; docs.addEventListener("input", showDocs); showDocs();
    const count = () => { const rows = ta.value.split("\n").filter(l => l.trim()), empty = rows.filter(l => /^[^:]{2,40}:\s*$/.test(l.trim())).length; out.textContent = rows.length ? `${rows.length} ý${empty ? `, ${empty} mục chưa viết nội dung nên sẽ bị bỏ qua` : ""}.` : "Chưa có ghi chú: trợ lý chỉ trả lời được theo các ô ở trên."; }; ta.addEventListener("input", count); count();
    const put = (e, text, at) => { e.value = text; e.focus(); e.setSelectionRange(at, at); e.scrollTop = e.scrollHeight; e.dispatchEvent(new Event("input", { bubbles: true })); };
    $("#p-giay", root).addEventListener("click", e => { const b = e.target.closest("[data-doc]"); if (!b || off(docs)) return; const have = docLines(docs.value); if (have.some(x => x.toLowerCase().startsWith(b.dataset.doc.toLowerCase()))) return toast("Đã có giấy tờ này."); const v = [...have, b.dataset.doc].join("\n"); put(docs, v, v.length); });
    $("#p-ctv", root).addEventListener("click", e => { const b = e.target.closest("[data-hint]"); if (!b || off(ta)) return; const at = ta.value.trimEnd(), v = `${at}${at ? "\n" : ""}${b.dataset.hint}: `; put(ta, v, v.length); });
    const showPlan = () => { const p = plans.find(x => x.id === Number(plan.value)), e = $("#e-plan", root); e.innerHTML = p ? `<details class="feein"><summary><strong>Xem quy trình: ${esc(p.name)}</strong> ${p.read ? "" : st("pending", "Chưa đọc")}</summary>${planBody(p)}</details>` : ""; }; if (plan) { plan.addEventListener("change", showPlan); showPlan(); }
  }
  /** Danh sách nước để chọn: châu Âu, nước khác, và nước cán bộ đã tự gõ. own: có mục cuối để gõ tên nước chưa có trong danh sách. */
  const NEW = "+", countryOpts = (cur, own = false) => { const E = T.meta().eu, group = (l, xs) => `<optgroup label="${l}">${xs.map(c => opt(c, c, cur)).join("")}</optgroup>`; return `${cur && !E.COUNTRIES.includes(cur) ? opt(cur, cur, cur) : ""}${group("Châu Âu", E.EUROPE)}${group("Nước khác (không có trên bản đồ)", E.OTHERS)}${own ? `<option value="${NEW}">Chưa có tên, tự gõ...</option>` : ""}`; };
  const money = () => Object.entries(T.meta().eu.MONEY_NAMES).map(([k, n]) => [k, n ? `${k} – ${n}` : k]);
  /** Chọn "tự gõ" thì mở hộp nhập tên nước, và chọn nước nào thì đổi loại tiền theo khi đơn chưa ghi lương. */
  function wireCountry(root) {
    const e = $("#o-country", root), cur = $("#o-currency", root), pay = $("#o-salary_min", root); if (!e || e.matches(":disabled")) return; let last = e.value;
    const follow = () => { if (cur && !pay.value.trim()) cur.value = T.meta().eu.MONEY_OF[e.value] || "EUR"; };
    e.addEventListener("change", ev => {
      if (e.value !== NEW) { last = e.value; return follow(); } ev.stopImmediatePropagation(); e.value = last;
      dialog({ title: "Nước chưa có trong danh sách", small: true, body: '<div class="f"><label for="n-c">Tên nước</label><input class="input" id="n-c" name="c" maxlength="40" autocomplete="off" placeholder="Ví dụ: Maldives"></div><p class="muted" style="margin:0;">Khách chọn nước này ở mục Nước khác, dưới bản đồ. Đơn Đài Loan đăng ở bên Đài Loan.</p>', foot: '<button type="button" class="btn btn-outline" data-close>Thôi</button><button class="btn btn-brand">Dùng tên này</button>',
        onSubmit: async f => {
          const t = val(f, "c").replace(/\s+/g, " ").trim(), low = x => x.toLocaleLowerCase("vi"); if (t.length < 2) throw new Error("Hãy gõ tên nước."); if (/^(đài loan|dai loan|taiwan)$/i.test(t)) throw new Error("Đơn Đài Loan đăng ở bên Đài Loan, không đăng ở bên này.");
          const name = T.meta().eu.COUNTRIES.find(c => low(c) === low(t)) || t.charAt(0).toLocaleUpperCase("vi") + t.slice(1); if (![...e.options].some(o => o.value === name)) e.insertAdjacentHTML("afterbegin", opt(name, name, "")); e.value = name; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
        } });
      $("#n-c").focus();
    });
  }
  T.DON.add({
    side: "chau_au", api: "/admin/eu", page: "euorders", intake: "euintake", hints: "eu_order_sources", title: "Đơn hàng", start: "published", first: "employer", pics: true, filled: true,
    tris: ["experience_required", "couple_friendly"], nulls: ["country", "industry", "gender", "deadline", "interview_date", "officer_id"],
    names: { title: "Tên đơn", country: "Nước", city: "Nơi làm", industry: "Ngành nghề", employer: "Chủ sử dụng", total_slots: "Số lượng", salary_min: "Lương từ", salary_max: "Lương đến", currency: "Loại tiền", salary_note: "Nói thêm về lương", jobs_text: "Các nghề tuyển", gender: "Giới tính", age_min: "Tuổi từ", age_max: "Tuổi đến", contract_text: "Hợp đồng", hours_text: "Giờ làm", housing_text: "Chỗ ở", meal_text: "Ăn uống", requirements: "Yêu cầu khác", health_text: "Sức khỏe", welfare_text: "Quyền lợi khác", approval_no: "Số phiếu của Cục", deadline: "Hạn nộp", fee_internal: "Phí nội bộ", fee_text: "Phí báo khách", supplier: "Đơn vị tuyển", officer_id: "Cán bộ phụ trách" },
    /** Cùng loại việc, khác chủ: giữ ô chung, bỏ những ô riêng của từng chủ. */
    keep: ["title", "country", "city", "industry", "total_slots", "salary_min", "salary_max", "currency", "salary_note", "hours_text", "overtime_text", "gender", "age_min", "age_max", "height_male", "height_female", "weight_male", "weight_female", "experience_required", "couple_friendly", "language_text", "requirements", "health_text", "housing_text", "meal_text", "flight_text", "contract_text", "summary", "docs_text", "interview_type", "depart_text", "jobs_text", "welfare_text", "fee_text", "fee_internal", "fee_plan_id", "ctv_note", "internal_note", "officer_id", "supplier", "source_name", "source_officer"],
    required: () => ({ "Nước làm việc": "country", "Ngành nghề": "industry", "Số lượng": "total_slots", "Lương": "salary_min" }),
    advised: o => [["ctv_note", "Ghi chú gửi cộng tác viên"], ["contract_text", "Hợp đồng"], ["housing_text", "Chỗ ở"], ["docs_text", "Giấy tờ hồ sơ"], ["approval_no", "Số phiếu của Cục"], ...(T.visiting() ? [] : [["fee_plan_id", "Quy trình đóng phí"]])].filter(([k]) => !o[k]),
    guest: o => `./chau-au/don/${o.id}`, preview: "./chau-au/xem-thu",
    facts: o => [[o.city, o.country].filter(Boolean).join(", ") || "Chưa rõ nơi làm", o.employer, o.total_slots ? `${nf(o.total_slots)} người` : "Chưa ghi số lượng", o.pay || "Chưa có lương", o.ctv_note ? "" : "Chưa có ghi chú CTV"],
    filters: r => [["country", "Mọi nước", r.countries.map(c => [c.name, `${c.name} (${nf(c.n)})`])]],
    more: o => (o.status === "archived" ? [] : [["send", "Soạn tin gửi cộng tác viên"]]), runs: { send: o => sendBox(o.id) },
    feePick: pick => (plans.length ? pick("fee_plan_id", "Quy trình đóng phí (nội bộ)", "Chưa chọn", plans.map(p => [p.id, p.name])) : ""),
    load: async id => { const [r, list] = await Promise.all([api("GET", `/admin/eu/orders/${id}`), allPlans()]); plans = list; return { order: r.order }; },
    blank: async () => { plans = await allPlans(); return { order: { currency: "EUR", officer_id: T.mine() } }; },
    read: o => { if ("docs_text" in o) o.docs_text = docLines(o.docs_text).join("; "); if ("fee_plan_id" in o) o.fee_plan_id = Number(o.fee_plan_id) || null; return o; }, wire,
    manage: (o, K) => `${T.visiting() ? "" : `${K.sel("fee_plan_id", "Quy trình đóng phí (nội bộ)", plans.map(p => [p.id, p.name]), "Chưa chọn", { wide: true })}<div class="wide" id="e-plan"></div>`}${K.area("internal_note", "Ghi chú nội bộ (khách, cộng tác viên và trợ lý không thấy)", 2)}`,
    /** Xếp theo thứ tự của thông báo tuyển dụng, từ trên xuống: nghề, số lượng, lương; yêu cầu; hợp đồng, giờ làm; quyền lợi; cách tuyển; giấy tờ. Trang khách cũng theo thứ tự này. */
    parts: (o, K) => { const E = T.meta().eu; return [
      { id: "don", name: "Đơn hàng", html: `${K.t("title", "Tên đơn khách thấy", { wide: true, ph: "Ví dụ: Trồng, thu hoạch nông sản" })}${K.sel("country", "Nước làm việc", [], "Chưa rõ", { html: countryOpts(o.country, true) })}${K.t("city", "Thành phố, vùng", { ph: "Ví dụ: Ierapetra, đảo Crete" })}${K.sel("industry", "Ngành nghề", E.INDUSTRIES, "Chưa rõ")}${K.t("employer", "Chủ sử dụng")}
        ${K.area("jobs_text", "Các nghề tuyển (khi đơn có nhiều nghề)", Math.min(10, Math.max(2, String(o.jobs_text || "").split("\n").length + 1)), { ph: "Thợ hàn: 6 người; 968 euro/tháng; thu nhập 1.287 euro/tháng\nThợ điện: 10 người; 968 euro/tháng", hint: "Mỗi dòng một nghề, dạng <b>Tên nghề: số lượng; lương; yêu cầu</b>. Khách thấy đúng thứ tự này." })}${K.num("total_slots", "Tổng số lượng tuyển")}${K.seg("gender", "Giới tính", [["Nam", "Nam"], ["Nữ", "Nữ"], ["Nam / Nữ", "Cả hai"], ["", "Chưa rõ"]], o.gender || "")}${K.area("summary", "Nội dung công việc", 3)}${K.t("approval_no", "Số phiếu của Cục QLLĐNN")}${K.t("code", "Mã đơn", { ph: "Bỏ trống thì tự đánh số" })}<div class="f checks">${K.check("urgent", "Tuyển gấp")}</div>` },
      { id: "luong", name: "Lương", html: `${K.pair("Lương một tháng", "salary_min", "salary_max", ["Từ", "Đến"])}${K.sel("currency", "Loại tiền", money(), null, { value: o.currency || "EUR" })}${K.t("salary_note", "Nói rõ thêm về lương", { wide: true, ph: "Ví dụ: sau thuế; thu nhập 35-40 triệu/tháng", hint: "Tin chỉ ghi lương theo giờ thì viết vào đây, ví dụ: 6 euro/giờ, và bỏ trống lương một tháng." })}` },
      { id: "dk", name: "Yêu cầu tuyển", short: "Yêu cầu", html: `${K.pair("Độ tuổi", "age_min", "age_max")}${K.pair("Cao tối thiểu", "height_male", "height_female", ["Nam", "Nữ"], "cm")}${K.pair("Nặng tối thiểu", "weight_male", "weight_female", ["Nam", "Nữ"], "kg")}${K.tri("experience_required", "Yêu cầu kinh nghiệm")}${K.tri("couple_friendly", "Nhận vợ chồng")}${K.area("requirements", "Yêu cầu khác", Math.min(9, Math.max(3, String(o.requirements || "").split("\n").length + 1)), { hint: "Mỗi dòng một yêu cầu." })}${K.area("health_text", "Sức khỏe", 2, { ph: "Chỉ ghi điều tin có nêu: thị lực, viêm gan B, hình xăm...", hint: "Để lọc đơn và để trợ lý trả lời. Trên trang đơn, khách đọc ở Yêu cầu khác." })}${K.t("language_text", "Ngoại ngữ", { wide: true })}` },
      { id: "hd", name: "Hợp đồng, giờ làm", short: "Giờ làm", html: `${K.t("contract_text", "Hợp đồng", { wide: true })}${K.t("hours_text", "Giờ làm", { wide: true })}${K.t("overtime_text", "Làm thêm", { wide: true })}` },
      { id: "ao", name: "Quyền lợi", html: `${K.t("housing_text", "Chỗ ở", { wide: true })}${K.t("meal_text", "Ăn uống", { wide: true })}${K.t("flight_text", "Vé máy bay", { wide: true })}${K.area("welfare_text", "Quyền lợi khác", 2, { ph: "Bảo hiểm, nghỉ phép, xe đạp đi làm, thưởng...", hint: "Mỗi dòng một ý." })}` },
      { id: "han", name: "Cách tuyển, xuất cảnh", short: "Cách tuyển", html: `${K.t("interview_type", "Hình thức tuyển", { wide: true })}${K.date("interview_date", "Ngày phỏng vấn")}${K.date("deadline", "Hạn nộp hồ sơ")}${K.t("depart_text", "Dự kiến bay", { wide: true })}` },
      { id: "giay", name: "Giấy tờ hồ sơ yêu cầu", short: "Giấy tờ", sub: "Mỗi dòng một giấy tờ. Khách, cộng tác viên và trợ lý đều thấy phần này.", html: `${chips(DOC_HINTS, "doc")}${K.area("docs_text", "Danh sách giấy tờ", 6, { value: docLines(o.docs_text).join("\n"), ph: "Hộ chiếu còn hạn tối thiểu 36 tháng\nPhiếu lý lịch tư pháp số 2" })}<div class="wide muted" id="e-docs" role="status"></div>` },
      { id: "ctv", name: "Ghi chú gửi cộng tác viên", short: "Ghi chú CTV", sub: "Mỗi dòng một ý, viết dạng <b>Tên mục: nội dung</b>. Trợ lý đọc phần này để trả lời cộng tác viên và người lao động, nên chỉ ghi điều đúng. Dòng về hoa hồng vẫn nằm trong tin gửi cộng tác viên nhưng trợ lý không nói ra.", html: `${chips(NOTE_HINTS, "hint")}${K.area("ctv_note", "Ghi chú", 8, { ph: "Hợp với ai: người quen việc đồng áng\nThời tiết: mùa hè nắng nóng, mang quần áo mỏng" })}<div class="wide muted" id="e-count" role="status"></div>` }
    ]; }
  });
  /** Cán bộ xem lại tin rồi mới gửi. Web không tự gửi Zalo. */
  async function sendBox(id) {
    const { text } = await api("GET", `/admin/eu/orders/${id}/ctv`), share = T.phone() && !!navigator.share;
    copyBox("Tin gửi cộng tác viên", "Đọc lại rồi chép, dán vào Zalo. Tin không có quy trình đóng phí, phí nội bộ và ghi chú nội bộ.", text, share ? '<p><button type="button" class="btn btn-zalo" id="e-share">Chia sẻ qua Zalo, Messenger</button></p>' : "");
    const ta = $("#dlg textarea"); ta.rows = 16; ta.style.cssText = "font:inherit;font-size:14.5px;line-height:1.55"; if (share) $("#e-share").onclick = () => navigator.share({ text }).catch(() => { /* người dùng thôi không gửi */ });
  }
  async function orders(m, arg, ok) { if (!plans.length) plans = await allPlans().catch(() => []); if (ok()) return T.DON.list(m, arg, ok); }

  // ---------- Quy trình đóng phí ----------
  const none = v => (v ? esc(v) : '<span class="none">Chưa nhập</span>');
  const planBody = p => `${p.notice ? `<p class="notice">${esc(p.notice)}</p>` : ""}<div class="tablewrap"><table class="t stack fee"><thead><tr><th>Đợt</th><th>Khi nào</th><th>Số tiền</th><th>Cách nộp</th><th>Hoàn lại khi không đi</th></tr></thead><tbody>${p.steps.map(s => `<tr><td class="name"><strong>${esc(s.name)}</strong></td><td data-l="Khi nào">${none(s.when)}</td><td data-l="Số tiền"><strong>${none(s.amount)}</strong></td><td data-l="Cách nộp">${none(s.how)}</td><td data-l="Hoàn lại">${none(s.refund)}</td></tr>`).join("")}</tbody></table></div>`;
  function planForm(p = { steps: [{}, {}, {}] }) {
    const F = [["name", "Tên đợt", "Đợt 1"], ["when", "Đóng khi nào", "Khi nộp hồ sơ"], ["amount", "Số tiền", "Bỏ trống thì hiện Chưa nhập"], ["how", "Cách nộp", "Quầy kế toán, có phiếu thu"], ["refund", "Hoàn lại khi không đi", ""]];
    const row = (s = {}) => `<fieldset class="srcbox step"><legend>Đợt <button type="button" class="link" data-del aria-label="Bỏ đợt này">Bỏ</button></legend><div class="form">${F.map(([k, l, ph]) => `<div class="f${k === "refund" ? " wide" : ""}"><label>${l}<input class="input" data-k="${k}" value="${esc(s[k])}" placeholder="${esc(ph)}"></label></div>`).join("")}</div></fieldset>`;
    dialog({ title: p.id ? "Sửa quy trình đóng phí" : "Thêm quy trình đóng phí", body: `<div class="form"><div class="f"><label for="p-name">Tên quy trình</label><input class="input" id="p-name" name="name" value="${esc(p.name)}" placeholder="Ví dụ: Hy Lạp, nông nghiệp"></div><div class="f"><label for="p-c">Nước</label><select class="select" id="p-c" name="country">${opt("", "Áp dụng chung", p.country)}${countryOpts(p.country)}</select></div>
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
  const NAMES = { country: "Nước", city: "Nơi làm", employer: "Chủ sử dụng", salary_min: "Lương từ", salary_max: "Lương đến", currency: "Loại tiền", salary_note: "Ghi chú lương", jobs_text: "Các nghề tuyển", welfare_text: "Quyền lợi khác", hours_text: "Giờ làm", meal_text: "Ăn uống", flight_text: "Vé máy bay", contract_text: "Hợp đồng", language_text: "Ngoại ngữ", interview_type: "Hình thức tuyển", interview_date: "Ngày phỏng vấn", depart_text: "Dự kiến bay", docs_text: "Giấy tờ hồ sơ", approval_no: "Số phiếu của Cục", ctv_note: "Ghi chú gửi CTV", internal_note: "Ghi chú nội bộ", fee_plan_id: "Quy trình phí", urgent: "Tuyển gấp", code: "Mã đơn", height_male: "Cao nam", height_female: "Cao nữ", weight_male: "Nặng nam", weight_female: "Nặng nữ", experience_required: "Yêu cầu kinh nghiệm", couple_friendly: "Nhận vợ chồng", steps: "Các đợt", notice: "Thông báo" };
  return { NAMES, VIEW: { euoverview: overview, euorders: orders, eufees: fees }, sidesTable, unread: async () => (may("fees.view") ? (await api("GET", "/admin/eu/fees")).plans.filter(p => !p.read).length : 0) };
};
