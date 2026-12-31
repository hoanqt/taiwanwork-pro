const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { healthOf } = require("../server/health"), { SEVEN, INFO_GAPS, standardOf, lacksOf, infoOf } = require("../server/order-standard"), { months, sameContract } = require("../server/fee-rates");
const { TIN, BANG, KEYS, khoi, doDung } = require("./mau-don"), { textFromBlocks } = require("../server/europe/ocr-layout"), { anh, docx } = require("./tep-mau"), { moWeb } = require("./mo-web"), { boot, lock, ok } = require("./ba-can-bo");

// Hạn nộp, lịch thi để năm 2099: đơn quá hạn thì web không cho đăng, ca thử phải chạy được cả về sau.
const DAI = { title: "Đóng gói bánh kẹo", company_name: "Xưởng Mẫu", industry: "Công xưởng", region: "Đài Trung", total_slots: 5, base_salary_ntd: 31000, age_min: 18, age_max: 40 };
const AU = { title: "Đóng gói thịt", employer: "Trại Mẫu", country: "Ba Lan", industry: "Chế biến thực phẩm", total_slots: 10, salary_min: 1100, currency: "EUR", age_min: 20, age_max: 45 };
const FULL = { fee_text: "5.200 USD", health_text: "Không xăm", deadline: "2099-03-01" };
const HAI = [["dai_loan", "/admin", "ql", "cb", DAI], ["chau_au", "/admin/eu", "auQL", "au", AU]];

test("Bộ mẫu 41 đơn tự đặt: tin chữ, bảng .xls, ảnh chụp bảng; đo đúng từng ô", async t => {
  assert.ok(TIN.length + BANG.reduce((n, b) => n + b.want.length, 0) >= 40, "bộ mẫu phải có từ 40 đơn");
  const w = await moWeb(t), me = w.sys.db.get("SELECT * FROM users WHERE role='super_admin'"), r = await doDung(w.sys, () => ({ ...me, market: "all" }), async b => anh((await textFromBlocks([khoi(b.rows)], [], null, { wide: true, sparse: khoi(b.rows) })).text));
  assert.deepEqual(r.thua, [], "không mẫu nào ra thừa hay thiếu đơn"); const right = Object.values(r.dung).reduce((a, b) => a + b, 0);
  // Con số đo ngày 31/12/2026 là 450/451 ô. Sửa cách đọc mà tụt xuống thì phải xem lại, đừng hạ con số này.
  assert.ok(right >= 450, `đúng ${right}/${r.n * KEYS.length} ô; sai: ${r.sai.join(" | ")}`); for (const k of ["sl", "gt", "tu", "den", "luong", "phi", "sk", "han", "thi"]) assert.equal(r.dung[k], r.n, `ô ${k}: ${r.sai.filter(x => x.includes(` ${k}:`)).join(" | ")}`);
});

test("Đọc yêu cầu sức khỏe: chỉ chép ý có trong tin, giữ đúng chữ không", () => {
  const cases = [["Không xăm, không cận quá 5 độ", "Không xăm, không cận quá 5 độ"], ["Thị lực tốt", "Thị lực tốt"], ["Mắt tốt, không run tay", "Mắt tốt, không run tay"], ["Không hút thuốc, uống rượu, xăm", "Không xăm"], ["Không viêm gan B", "Không viêm gan B"], ["Yêu cầu: khỏe mạnh, chịu khó", "Khỏe mạnh"], ["Không mù màu; không dị tật", "Không mù màu; Không dị tật"], ["Sức khỏe tốt", "Sức khỏe tốt"], ["Thuận tay phải", "Thuận tay phải"],
    // Chữ giống mà nói chuyện khác thì để trống.
    ["Khám sức khỏe tại bệnh viện chỉ định", ""], ["Bảo hiểm y tế, bảo hiểm sức khỏe đầy đủ", ""], ["Chăm sóc người bệnh tại viện dưỡng lão", ""], ["Sản xuất thực phẩm bảo vệ sức khỏe", ""], ["Mài mặt sàng gỗ, đánh mặt sáng", ""], ["Cần người chăm chỉ, cân đối thu chi", ""], ["Giấy khám sức khỏe, hộ chiếu, ảnh thẻ", ""], ["Công ty kính cường lực, cắt kính", ""], ["Phí khám sức khỏe 1.500.000", ""], ["Tốt nghiệp lớp 9, có tay nghề", ""], ["Tay thuận: không yêu cầu", ""], ["", ""]];
  assert.ok(cases.length >= 20); for (const [text, want] of cases) assert.equal(healthOf(text), want, text);
  assert.doesNotMatch(healthOf("Không xăm, liên hệ 0900000123 gặp Mẫu"), /0900000123/); assert.ok(healthOf("Không xăm hình ".repeat(500)).length <= 400);
});

test("Độ đủ 7 thông tin: lương tạm ghi, mã phí nội bộ, tiền ăn ở không tính là có", () => {
  const n = (side, o) => { const i = infoOf(side, o); return [i.n, i.of, i.thieu.join(", ")]; };
  assert.deepEqual(Object.keys(INFO_GAPS), [...Object.keys(SEVEN), "full"]); assert.deepEqual(n("dai_loan", { ...DAI, ...FULL }), [7, 7, ""]); assert.deepEqual(n("chau_au", { ...AU, ...FULL }), [7, 7, ""]);
  assert.deepEqual(n("dai_loan", DAI), [4, 7, "phí, sức khỏe, hạn nộp/lịch thi"]); assert.deepEqual(n("chau_au", {}), [0, 7, "nước, nghề, lương, phí, tuổi, sức khỏe, hạn nộp/lịch thi"]);
  assert.deepEqual(lacksOf("dai_loan", { ...DAI, ...FULL, salary_assumed: 1 }), ["no_salary"]); for (const fee_text of ["49 + pp", "42+500 cọc", "Ăn ở: 2.500 Đài tệ/tháng", "Khấu trừ 2500 Đài tệ mỗi tháng", " "]) assert.deepEqual(lacksOf("dai_loan", { ...DAI, ...FULL, fee_text }), ["no_fee"], fee_text);
  assert.deepEqual(lacksOf("dai_loan", { ...DAI, ...FULL, deadline: null, interview_date: "2099-01-20" }), []); assert.deepEqual(lacksOf("dai_loan", { ...DAI, ...FULL, health_text: "", height_female: 150 }), []);
  // Dạng đơn chung không bao giờ mang theo ô nội bộ.
  const secret = { fee_internal: "KIN_1", internal_note: "KIN_2", source_name: "KIN_3", source_officer: "KIN_4", raw_text: "KIN_5", ctv_note: "KIN_6" }; for (const [side, , , , o] of HAI) assert.doesNotMatch(JSON.stringify(standardOf(side, { ...o, ...FULL, ...secret, fee_text: "49 + pp" })), /KIN_|49 \+ pp/);
});

for (const [side, at, boss, staff, base] of HAI) test(`${side === "dai_loan" ? "Đài Loan" : "Châu Âu"}: đơn thiếu vẫn đăng được; bộ lọc, Tổng quan và phép đếm riêng ra cùng con số`, async t => {
  const w = await moWeb(t), add = async (more = {}, publish = true) => { const r = await w.call("POST", `${at}/orders`, { as: boss, body: { ...base, ...more } }); assert.equal(r.status, 201, JSON.stringify(r.data)); if (publish) assert.equal((await w.call("POST", `${at}/orders/${r.data.order.id}/publish`, { as: boss })).status, 200, "đơn thiếu vẫn đăng được"); return r.data.order; };
  const name = side === "dai_loan" ? "company_name" : "employer", me = w.u[staff].id;
  await add({ ...FULL, [name]: "Xưởng Một", officer_id: me }); await add({ [name]: "Xưởng Hai", total_slots: 7, officer_id: me }); await add({ [name]: "Xưởng Ba", total_slots: 9, fee_text: "6.000 USD" }); await add({ [name]: "Xưởng Bốn", total_slots: 11, health_text: "Không xăm", interview_date: "2099-02-01" }); await add({ [name]: "Xưởng Năm", total_slots: 13 }, false);
  const list = async (q = "") => ok(await w.call("GET", `${at}/orders?${q}`, { as: boss })), info = ok(await w.call("GET", `${at}/overview`, { as: boss })).info;
  // Đếm lại từ đầu bằng dữ liệu trong kho, không dùng hàm của web.
  const rows = w.sys.db.all(`SELECT * FROM ${side === "dai_loan" ? "orders" : "eu_orders"}`), HAVE = { no_country: o => side === "dai_loan" || o.country, no_industry: o => o.industry, no_salary: o => (side === "dai_loan" ? o.base_salary_ntd && !o.salary_assumed : o.salary_min), no_fee: o => o.fee_text, no_age: o => o.age_min || o.age_max, no_health: o => o.health_text, no_due: o => o.deadline || o.interview_date };
  for (const status of ["published", "pending"]) {
    const mine = rows.filter(o => o.status === status), r = await list(`status=${status}`), s = info[status]; assert.equal(s.total, mine.length); assert.equal(s.full, mine.filter(o => Object.values(HAVE).every(f => f(o))).length);
    for (const [k, has] of Object.entries(HAVE)) { const lack = mine.filter(o => !has(o)); assert.equal(s.have[k], mine.length - lack.length, `${status} ${k}`); assert.equal(r.gaps[k] || 0, lack.length, `chip ${k}`); assert.deepEqual((await list(`status=${status}&gap=${k}`)).orders.map(o => o.id).sort(), lack.map(o => o.id).sort(), `lọc ${k}`); }
    assert.equal((await list(`status=${status}&gap=full`)).total, s.full);
  }
  const one = (await list("status=published")).orders.find(o => o[name] === "Xưởng Hai"); assert.deepEqual([one.info.n, one.info.of, one.info.thieu], [4, 7, ["phí", "sức khỏe", "hạn nộp/lịch thi"]]);
  // Bảng so từng cán bộ: chỉ quản lý thấy, và chỉ khi người đó xem được nguồn của mọi cán bộ.
  assert.deepEqual(info.officers.map(o => [o.id, o.total, o.full]).sort(), [["none", 2, 0], [me, 2, 1]].sort()); assert.equal(ok(await w.call("GET", `${at}/overview`, { as: staff })).info.officers, undefined);
  await lock(w, true); assert.equal(ok(await w.call("GET", `${at}/overview`, { as: boss })).info.officers, undefined, "khóa nguồn đang bật thì quản lý chưa được cấp quyền không thấy ai phụ trách gì"); assert.ok(ok(await w.call("GET", `${at}/overview`, { as: "sa" })).info.officers);
});

for (const [side, at, boss, staff, base] of HAI) test(`${side === "dai_loan" ? "Đài Loan" : "Châu Âu"}: ô Sức khỏe tự điền khi dán tin, nạp tệp, gõ tay; chữ người sửa được giữ; khách chưa thấy ô này`, async t => {
  const w = await moWeb(t), m = TIN.find(x => x.side === side && x.want.sk && !x.want.han && !x.want.thi), text = m.text, want = m.want.sk.toLowerCase(); // tin không ghi hạn, để qua ngày hạn ca thử vẫn đăng được
  const o = ok(await w.call("POST", `${at}/intake/paste`, { as: staff, body: { text } })).items[0].order; assert.ok(o.health_text.toLowerCase().includes(want), o.health_text);
  const f = ok(await w.send(staff, "tin.docx", docx(text.replace(/(Xưởng|Công ty|ĐƠN HÀNG)/, "$1 Khác")), at)).file, [read] = await w.wait(f.id, staff, at); assert.ok(read.items[0].order.health_text.toLowerCase().includes(want));
  const hand = ok(await w.call("POST", `${at}/orders`, { as: boss, body: { ...base, requirements: "Chăm chỉ, không mù màu" } })).order; assert.match(hand.health_text, /mù màu/i); const own = ok(await w.call("POST", `${at}/orders`, { as: boss, body: { ...base, total_slots: 21, requirements: "Không mù màu", health_text: "Nhận người cận dưới 2 độ" } })).order; assert.equal(own.health_text, "Nhận người cận dưới 2 độ");
  const edit = ok(await w.call("PATCH", `${at}/orders/${o.id}`, { as: boss, body: { version: o.version, health_text: "Không xăm to MAUKIN" } })).order; assert.equal(edit.health_text, "Không xăm to MAUKIN"); assert.equal(ok(await w.call("GET", `${at}/orders/${o.id}`, { as: boss })).order.health_text, "Không xăm to MAUKIN");
  // Khách: chưa hiện ô mới, vì lần này không đổi trang khách.
  assert.equal((await w.call("POST", `${at}/orders/${o.id}/publish`, { as: boss })).status, 200); const pub = side === "dai_loan" ? "/public/orders" : "/public/eu/orders"; await w.call("PATCH", "/admin/settings", { as: "sa", body: { eu_enabled: true } });
  const all = JSON.stringify([(await w.call("GET", pub)).data, (await w.call("GET", `${pub}/${o.id}`)).data, ok(await w.call("POST", `${at}/orders/preview`, { as: boss, body: { ...base, health_text: "MAUKIN" } }))]) + await (await fetch(`${w.root}${side === "dai_loan" ? "" : "/chau-au"}/don/${o.id}`)).text(); assert.match(all, new RegExp(`"id":${o.id}\\b`)); assert.doesNotMatch(all, /health_text|MAUKIN/);
  // Trợ lý trả lời được, và nói đúng chữ của cán bộ.
  const said = ok(await w.call("POST", "/agent", { body: { market: side, message: "Đơn này yêu cầu sức khỏe thế nào?", context: { focus_id: o.id } } })); assert.match(JSON.stringify(said), /Không xăm to MAUKIN/);
});

test("Đơn có từ trước được điền ô Sức khỏe một lần, không đổi ngày sửa", async t => {
  const w = await moWeb(t), { fillHealth } = require("../server/health"), id = ok(await w.call("POST", "/admin/intake/paste", { as: "cb", body: { text: TIN[0].text } })).items[0].order_id, get = () => w.sys.db.get("SELECT health_text, version, updated_at FROM orders WHERE id=?", id), first = get();
  w.sys.db.run("UPDATE orders SET health_text='' WHERE id=?", id); fillHealth(w.sys); assert.equal(get().health_text, "", "đã điền một lần thì thôi"); w.sys.db.run("DELETE FROM settings WHERE key='health_filled'"); fillHealth(w.sys); assert.deepEqual({ ...get() }, { ...first });
  assert.equal(w.sys.db.all("SELECT id FROM audit_logs WHERE action='Tự điền ô Sức khỏe từ tin gốc'").length, 1);
});

for (const [side, at, boss, staff, base] of HAI) test(`${side === "dai_loan" ? "Đài Loan" : "Châu Âu"}: bảng phí do người giữ Cài đặt nhập; điền nhiều đơn một lượt, không đè ô đã có`, async t => {
  const w = await moWeb(t), eu = side === "chau_au", country = eu ? "Ba Lan" : undefined, rate = (as, body) => w.call("POST", `${at}/fee-rates`, { as, body: { country, ...body } }), name = eu ? "employer" : "company_name";
  assert.equal((await w.call("POST", `${at}/orders/fee-preview`, { as: boss, body: { ids: [1] } })).data.code, "NO_RATES");
  // Chỉ người giữ Cài đặt sửa được bảng; người xem được đơn thì xem được bảng.
  for (const as of [boss, staff]) assert.equal((await rate(as, { fee_text: "1 USD" })).status, 403, as); assert.equal((await w.call("GET", `${at}/fee-rates`, { as: staff })).status, 200); assert.equal((await w.call("GET", `${at}/fee-rates`)).status, 401);
  for (const [body, why] of [[{ fee_text: "" }, "trống"], [{ fee_text: "49 + pp" }, "mã nội bộ"], [{ fee_text: "5.000 USD", industry: "Nghề Lạ" }, "ngành lạ"], [{ fee_text: "5.000 USD", from_date: "31/12/2026" }, "ngày sai"], ...(eu ? [[{ fee_text: "5.000 USD", country: "" }, "thiếu nước"]] : [])]) assert.equal((await rate("sa", body)).status, 400, why);
  const row = async body => { const r = await rate("sa", { from_date: "2026-01-01", ...body }); assert.equal(r.status, 201, JSON.stringify(r.data)); return r.data.rates.find(x => x.fee_text === body.fee_text); };
  await row({ fee_text: "5.000 USD" }); const job = await row({ fee_text: "5.200 USD", industry: base.industry }); await row({ fee_text: "5.300 USD", industry: base.industry, contract: "3 năm" }); const later = await row({ fee_text: "9.900 USD", industry: base.industry, from_date: "2099-01-01" }); assert.equal(later.waiting, true); assert.equal((await rate("sa", { fee_text: "1.000 USD", from_date: "2026-01-01" })).data.code, "DUPLICATE");
  const add = async more => ok(await w.call("POST", `${at}/orders`, { as: boss, body: { ...base, ...more } })).order, fee = async id => ok(await w.call("GET", `${at}/orders/${id}`, { as: boss })).order.fee_text;
  const ids = [(await add({ [name]: "Xưởng Một" })).id, (await add({ [name]: "Xưởng Hai", total_slots: 7, contract_text: "36 tháng" })).id, (await add({ [name]: "Xưởng Ba", total_slots: 9, industry: "Chăn nuôi" })).id, (await add({ [name]: "Xưởng Bốn", total_slots: 11, fee_text: "7.777 USD" })).id], hidden = await add({ [name]: "Xưởng Năm", total_slots: 12, fee_internal: "49 + pp" }); ids.push(hidden.id);
  const p = ok(await w.call("POST", `${at}/orders/fee-preview`, { as: boss, body: { ids } })); assert.equal(p.fill, 4); assert.deepEqual(p.items.map(x => x.fee_text), ["5.200 USD", "5.300 USD", "5.000 USD", "", "5.200 USD"]); assert.match(p.items[3].skip, /giữ nguyên/); assert.equal(await fee(ids[0]), "", "xem trước không ghi gì");
  assert.deepEqual(ok(await w.call("POST", `${at}/orders/fee-fill`, { as: boss, body: { ids, fee_text: "1 USD" } })), { ok: 4, kept: 1, failed: [] }); assert.deepEqual(await Promise.all(ids.map(fee)), ["5.200 USD", "5.300 USD", "5.000 USD", "7.777 USD", "5.200 USD"]); assert.equal(ok(await w.call("GET", `${at}/orders/${hidden.id}`, { as: boss })).order.fee_internal, "49 + pp", "phí nội bộ không đổi");
  // Đổi hay xóa dòng trong bảng không đụng tới đơn đã điền; chạy lại cũng không đè.
  ok(await w.call("PATCH", `${at}/fee-rates/${job.id}`, { as: "sa", body: { country, industry: base.industry, fee_text: "8.000 USD", from_date: "2026-01-01" } })); assert.equal(ok(await w.call("POST", `${at}/orders/fee-fill`, { as: boss, body: { ids } })).ok, 0); assert.equal(await fee(ids[0]), "5.200 USD"); ok(await w.call("DELETE", `${at}/fee-rates/${job.id}`, { as: "sa" })); assert.equal(await fee(ids[0]), "5.200 USD"); assert.equal((await w.call("DELETE", `${at}/fee-rates/${job.id}`, { as: "sa" })).status, 404);
  // Nhân viên chỉ điền được đơn mình được sửa.
  const mine = await add({ [name]: "Xưởng Sáu", total_slots: 14, officer_id: w.u[staff].id }), other = await add({ [name]: "Xưởng Bảy", total_slots: 15, officer_id: w.u[boss].id }), r = ok(await w.call("POST", `${at}/orders/fee-fill`, { as: staff, body: { ids: [mine.id, other.id] } })); assert.deepEqual([r.ok, r.failed.map(x => x.id)], [1, [other.id]]); assert.equal(await fee(other.id), "");
  assert.ok(w.sys.db.get("SELECT 1 AS x FROM audit_logs WHERE action='Thêm dòng bảng phí'")); if (eu) assert.equal(ok(await w.call("GET", "/admin/fee-rates", { as: "sa" })).rates.length, 0, "bảng phí hai bên riêng nhau");
});

test("Loại hợp đồng trong bảng phí: 2 năm là 24 tháng; đơn không ghi hợp đồng thì không đoán", () => {
  assert.deepEqual(["2 năm", "24 tháng", "1,5 năm", "thời vụ", ""].map(months), [24, 24, 18, null, null]); for (const [a, b, want] of [["", "", true], ["2 năm", "24 tháng", true], ["2 năm", "3 năm", false], ["2 năm", "", false], ["thời vụ", "Hợp đồng thời vụ 9 tháng", true]]) assert.equal(sameContract(a, b), want, `${a} | ${b}`);
});

test("Khóa nguồn đơn đang bật: điền phí, độ đủ không lộ đơn của người khác", async t => {
  const w = await boot(t, ["dai_loan"]), x = w.x.dai_loan, [A, B] = ["A", "B"].map(x.as); await lock(w, true); ok(await w.call("POST", "/admin/fee-rates", { as: "sa", body: { fee_text: "5.000 USD", from_date: "2026-01-01" } }));
  const ids = [x.hand.A, x.hand.B], p = ok(await w.call("POST", "/admin/orders/fee-preview", { as: A, body: { ids } })); assert.equal(p.fill, 1); assert.doesNotMatch(JSON.stringify(p), /(NHOMKIN|NGUOIGUI|TINGOC|TEPGOC|NGUONTAY|DAUMOI|PHINOIBO)_B/);
  const r = ok(await w.call("POST", "/admin/orders/fee-fill", { as: A, body: { ids } })); assert.deepEqual([r.ok, r.failed.map(f => f.id)], [1, [x.hand.B]]); assert.equal(ok(await w.call("GET", `/admin/orders/${x.hand.B}`, { as: B })).order.fee_text, ""); assert.equal((await w.call("POST", "/admin/orders/fee-fill", { as: x.viewer, body: { ids } })).status, 403);
});

test("Web chính không có bảng phí, ô Sức khỏe hay độ đủ", async () => {
  const dir = d => path.join(__dirname, "..", d), html = fs.readFileSync(path.join(dir("public-hai-ben"), "admin.html"), "utf8"); assert.ok(!fs.existsSync(path.join(dir("public"), "do-du.js"))); assert.doesNotMatch(fs.readFileSync(path.join(dir("public"), "admin.html"), "utf8"), /do-du/); assert.ok(html.indexOf("do-du.js") > 0 && html.indexOf("do-du.js") < html.indexOf("admin.js\"></script>")); assert.doesNotMatch(fs.readFileSync(path.join(dir("public-hai-ben"), "do-du.js"), "utf8"), /\son\w+=/);
  const os = require("os"), { createSystem } = require("../server/system"), { createApp } = require("../server/app"), { loadConfig } = require("../server/config"), { FakeZalo } = require("./zalo-gia"), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tw-dc-"));
  const sys = createSystem({ ...loadConfig({}), dataDir: tmp }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} }), me = { id: null, name: "Thử" }; assert.equal(sys.feeRates, null); assert.deepEqual(createApp(sys).locals.routes.filter(r => /fee-rates|fee-fill|fee-preview/.test(r.url)), []);
  await sys.users.create(null, { name: "Thử", phone: "0900000001", password: "mat-ma-thu-8642", role: "super_admin" }, { firstAdmin: true }); Object.assign(me, sys.db.get("SELECT * FROM users")); const id = sys.intake.paste(me, TIN[0].text, {}).items[0].order_id, o = sys.orders.byId(id); assert.equal(o.health_text, ""); assert.doesNotMatch(JSON.stringify([sys.orders.staffView(o), sys.orders.listStaff({}).gaps]), /"info"|no_health/);
  await sys.stop(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
});
