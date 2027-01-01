/** Tự cải tiến: đề xuất hằng ngày, điểm tuần, lộ trình tháng, góp ý của cán bộ, hỏi lại nơi gửi đơn, trợ lý mời để lại số (lần 11, chỉ web hai tab). */
const test = require("node:test"), assert = require("node:assert/strict");
const { mo } = require("./mo-cham-soc"), { monday, plus, startOf } = require("../server/insight-two"), { CAU, cham } = require("../server/agent/bo-de-tuan"), { signed } = require("../server/insight"), crypto = require("crypto");

const ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; }, vn = (t = Date.now()) => new Date(t + 7 * 3600e3).toISOString().slice(0, 10);
const dem = (w, side, key, n, day = vn()) => w.sys.db.run("INSERT INTO guest_counts (day,side,key,n) VALUES (?,?,?,?)", day, side, key, n), de = (w, more = "") => w.sys.db.all(`SELECT * FROM suggestions WHERE origin<>'staff' ${more}`);
const hoi = (w, day, side, outcome, n, more = {}) => { for (let i = 0; i < n; i++) w.sys.db.insert("agent_questions", { day, face: "lao_dong", topic: "khac", outcome, order_id: null, industry: "", region: "", missing: "", side, ...more }); };

test("Đề xuất hằng ngày: đúng chỗ vướng, kèm con số, và không tự áp dụng gì", async t => {
  const w = await mo(t, { on: [] }); const before = JSON.stringify([w.sys.settings.all(), w.sys.db.all("SELECT * FROM orders"), w.sys.db.all("SELECT * FROM eu_orders")]);
  dem(w, "dai_loan", "tim", 50); dem(w, "dai_loan", "tim_0", 20); dem(w, "dai_loan", "loi:form", 6); dem(w, "chau_au", "loi:tro", 2); dem(w, "dai_loan", `xem:${w.don}`, 30);
  dem(w, "chau_au", "form_mo", 40); dem(w, "chau_au", "form_ten", 36); dem(w, "chau_au", "form_so", 15); dem(w, "chau_au", "form_ok", 14); dem(w, "chau_au", "form_gui", 12); hoi(w, vn(), "chau_au", "missing", 5, { missing: "Phí", order_id: w.donAu });
  w.sys.insight.suggest(); await w.sys.insight.scoring; const co = re => de(w).find(s => re.test(s.title)), tim = co(/tìm không ra đơn/), form = co(/Form đăng ký/), vang = co(/chưa ai liên hệ/);
  assert.match(tim.detail, /20 trong 50 .*40%/); assert.equal(tim.side, "dai_loan"); assert.match(form.title, /số điện thoại/); assert.match(form.detail, /21 người/); assert.equal(form.side, "chau_au"); assert.match(vang.detail, /Đóng gói – Đài Trung \(30 lượt xem\)/); assert.ok(co(/Có lỗi ở form đăng ký/)); assert.ok(!co(/Có lỗi ở khung trợ lý/), "dưới ngưỡng thì chưa nói"); assert.equal(co(/Bổ sung Phí/).side, "chau_au");
  assert.equal(JSON.stringify([w.sys.settings.all(), w.sys.db.all("SELECT * FROM orders"), w.sys.db.all("SELECT * FROM eu_orders")]), before, "chỉ ghi đề xuất, không đổi cài đặt hay đơn"); assert.ok(de(w).every(s => s.status === "new"));
  const n = de(w).length; w.sys.insight.suggest(); assert.equal(de(w).length, n, "chạy lại không đẻ thêm đề xuất trùng");
  const b = ok(await w.call("GET", "/admin/improve?side=chau_au", { as: "ql" })); assert.equal(b.side, "dai_loan", "quản lý Đài Loan không xem được bên Châu Âu"); assert.ok(b.suggestions.every(s => s.side === "dai_loan"));
  for (const as of ["ql", "cb", "au"]) assert.equal((await w.call("PATCH", `/admin/suggestions/${tim.id}`, { as, body: { action: "approve" } })).status, 403, as); assert.equal(ok(await w.call("PATCH", `/admin/suggestions/${tim.id}`, { as: "sa", body: { action: "approve" } })).suggestion.status, "approved");
  for (const as of ["cb", "cs", "au"]) assert.equal((await w.call("GET", "/admin/improve", { as })).status, 403, as);
});

test("Kênh báo cáo cho Claude giữ đúng phần cũ: không có bên Châu Âu, đề xuất theo chu kỳ và góp ý của cán bộ", async t => {
  const w = await mo(t, { on: [] }), ins = w.sys.insight; ok(await w.call("POST", "/admin/ideas", { as: "cb", body: { title: "Góp ý riêng của cán bộ" } })); hoi(w, vn(), "chau_au", "missing", 6, { missing: "Phí châu Âu", order_id: w.donAu }); dem(w, "dai_loan", "tim", 50); dem(w, "dai_loan", "tim_0", 30); ins.suggest(); await ins.scoring;
  const pair = crypto.generateKeyPairSync("ed25519"); ins.claudeKey = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64"); w.sys.settings.update({ claude_report: true }); const r = ins.claudeReport(signed(pair.privateKey, "bao-cao")); assert.equal(r.report.total.total, 0); assert.doesNotMatch(JSON.stringify(r), /Góp ý riêng|Phí châu Âu|không ra đơn|chau_au/);
  const gui = signed(pair.privateKey, "de-xuat", JSON.stringify({ items: [{ kind: "web", title: "Chữ nút nhỏ quá", detail: "Khách bấm nhầm.", side: "chau_au", origin: "staff" }] })); ins.claudeSuggest(gui); const moi = w.sys.db.get("SELECT * FROM suggestions WHERE title='Chữ nút nhỏ quá'"); assert.deepEqual([moi.origin, moi.side, moi.status], ["claude", "dai_loan", "new"]);
});

test("Điểm tuần tính lại bằng tay ra cùng con số, chấm một lần cho mỗi tuần", async t => {
  const w = await mo(t, { on: [] }), db = w.sys.db, ins = w.sys.insight, tuan = plus(monday(vn()), -7), truoc = plus(tuan, -7), giua = new Date(Date.parse(startOf(tuan)) + 86400e3).toISOString();
  hoi(w, tuan, "dai_loan", "ok", 6); hoi(w, plus(tuan, 6), "chau_au", "staff", 2); hoi(w, plus(tuan, 3), "dai_loan", "no_order", 1); hoi(w, plus(tuan, 3), "dai_loan", "contact", 4); hoi(w, plus(tuan, 7), "dai_loan", "staff", 9); hoi(w, plus(tuan, -1), "dai_loan", "staff", 9); // hai dòng cuối nằm ngoài tuần
  // Một đơn web đọc ra 5 ô, cán bộ sửa 1 ô; đơn kia chưa ai xem nên không tính.
  const ban = (id, no, user_id, action, after) => db.insert("order_versions", { side: "dai_loan", order_id: id, no, at: giua, user_id, user_name: "", action, before_json: "{}", after_json: JSON.stringify(after), rebuilt: 0 }); const { id: _i, ...o } = db.get("SELECT * FROM orders WHERE id=?", w.don), them = code => db.insert("orders", { ...o, code, content_key: code, status: "pending" }), x = them("TW-90001"), y = them("TW-90002");
  ban(x, 1, "", "Tạo đơn từ Zalo", { title: o.title, company_name: o.company_name, county: o.county, total_slots: 9, base_salary_ntd: o.base_salary_ntd, fee_internal: "kín" }); ban(x, 2, w.u.cb.id, "Sửa đơn", { total_slots: o.total_slots }); ban(y, 1, "", "Tạo đơn từ Zalo", { title: "B", total_slots: 1 });
  db.insert("week_scores", { week: truoc, data_json: JSON.stringify({ week: truoc, to: plus(truoc, 6), exam: { bo_de: 1, total: 40, right: 20, wrong: [], rate: 50 }, asked: { base: 10, unsolved: 5, rate: 50 }, read: { orders: 1, cells: 10, fixed: 5, added: 0, fields: {}, rate: 50 } }), created_at: "x" });
  await ins.weekly(); const [s, cu] = ins.scores(); assert.equal(s.week, tuan); assert.deepEqual([s.asked.unsolved, s.asked.base, s.asked.rate], [3, 9, 33.3]); assert.deepEqual([s.read.orders, s.read.cells, s.read.fixed, s.read.rate], [1, 5, 1, 80]); assert.equal(s.exam.total, CAU.length); assert.equal(s.exam.right + s.exam.wrong.length, CAU.length); assert.equal(s.exam.rate, Math.round((s.exam.right * 1000) / CAU.length) / 10);
  assert.deepEqual([s.ask_change, s.read_change], [-16.7, 30]); assert.equal(cu.change, null, "tuần đầu chưa có gì để so"); const lan = db.get("SELECT created_at FROM week_scores WHERE week=?", tuan).created_at; await ins.weekly(); assert.equal(db.get("SELECT created_at FROM week_scores WHERE week=?", tuan).created_at, lan); assert.equal(db.get("SELECT COUNT(*) AS n FROM agent_questions WHERE day=?", vn()).n, 0, "chấm bộ đề không ghi vào Khách hỏi gì");
});

test("Bộ đề có từ 30 câu, đủ hai bên; cách chấm bắt được câu trả lời sai", () => {
  assert.ok(CAU.length >= 30); assert.ok(CAU.filter(c => c.ben === "chau_au").length >= 10); assert.equal(new Set(CAU.map(c => c.ben + c.cau)).size, CAU.length);
  for (const c of CAU) assert.notEqual(cham(c, { reply: "Tôi chưa hiểu.", orders: [], handoff: null, context: { profile: {} } }, { live: [], approved: {} }), "", `câu "${c.cau}" trả lời bừa mà vẫn tính đúng`);
});

test("Góp ý của cán bộ: che số điện thoại, xem được tới đâu, không tự duyệt, bên nào biết bên đó", async t => {
  const w = await mo(t, { on: [] }), gui = (as, title, detail = "") => w.call("POST", "/admin/ideas", { as, body: { title, detail } }); const a = ok(await gui("cb", "Thêm nút gọi nhanh", "khách 0900000123 chờ lâu")).idea; assert.doesNotMatch(JSON.stringify(a), /0900000123/); ok(await gui("au", "Đổi màu bản đồ")); assert.equal((await gui("cs", "abc")).status, 400);
  const mine = async as => ok(await w.call("GET", "/admin/ideas", { as })).mine.map(x => [x.title, x.status, x.note]), all = async as => ok(await w.call("GET", "/admin/ideas/all", { as })).ideas.map(x => x.title); assert.deepEqual(await mine("cb"), [["Thêm nút gọi nhanh", "new", ""]]); assert.deepEqual(await mine("cs"), []);
  assert.deepEqual(await all("ql"), ["Thêm nút gọi nhanh"]); assert.deepEqual(await all("auQL"), ["Đổi màu bản đồ"]); assert.equal((await all("sa")).length, 2); assert.equal((await w.call("GET", "/admin/ideas/all", { as: "cb" })).status, 403);
  for (const as of ["cb", "ql"]) assert.equal((await w.call("PATCH", `/admin/suggestions/${a.id}`, { as, body: { action: "approve" } })).status, 403); ok(await w.call("PATCH", `/admin/suggestions/${a.id}`, { as: "sa", body: { action: "approve", note: "Tháng sau làm" } })); assert.deepEqual(await mine("cb"), [["Thêm nút gọi nhanh", "approved", "Tháng sau làm"]]);
  const r = ok(await w.call("GET", "/admin/improve/roadmap", { as: "sa" })); assert.equal(r.groups[0].name, "Nhân viên tuyển dụng"); assert.equal(r.groups[0].items[0].status, "approved"); assert.doesNotMatch(JSON.stringify(ok(await w.call("GET", "/admin/improve/roadmap", { as: "ql" }))), /bản đồ/); for (let i = 0; i < 9; i++) ok(await gui("cb", `Góp ý số ${i}`)); assert.equal((await gui("cb", "Góp ý thứ mười một")).status, 429);
});

test("Hỏi lại nơi gửi đơn: chỉ đơn của mình, tin soạn không có gì nội bộ, câu trả lời mã hóa và không tự sửa đơn", async t => {
  const w = await mo(t, { on: [] }), db = w.sys.db; db.run("UPDATE orders SET fee_internal='49 + pp' WHERE id=?", w.don); db.run("UPDATE eu_orders SET fee_internal='49 + pp', internal_note='ghi chú kín' WHERE id=?", w.donAu); hoi(w, vn(), "dai_loan", "missing", 4, { missing: "Chỗ ở", order_id: w.don });
  const ds = async as => ok(await w.call("GET", "/admin/source-asks", { as })), cb = await ds("cb"), don = cb.places[0].orders[0]; assert.equal(don.id, w.don); assert.equal(don.needs[0].guests, 4, "điều khách hỏi nhiều đứng trước"); assert.ok(don.needs.some(n => n.id === "no_fee")); assert.deepEqual((await ds("au")).places.flatMap(p => p.orders.map(o => o.id)), [w.donAu]); assert.equal((await w.call("GET", "/admin/source-asks", { as: "cs" })).status, 403);
  db.run("UPDATE orders SET officer_id=? WHERE id=?", w.u.ql.id, w.don); assert.deepEqual((await ds("cb")).places, []); assert.equal((await w.call("POST", "/admin/source-asks/mark", { as: "cb", body: { ids: [w.don] } })).status, 400); db.run("UPDATE orders SET officer_id=? WHERE id=?", w.u.cb.id, w.don);
  const tin = ok(await w.call("POST", "/admin/source-asks/compose", { as: "cb", body: { ids: [w.don, w.donAu, 999] } })); assert.match(tin.text, /Đóng gói – Đài Trung/); assert.match(tin.text, /Phí báo cho người lao động/); assert.doesNotMatch(tin.text, /49 \+ pp|ghi chú kín|Hái cà chua/); assert.equal(tin.orders.length, 1); assert.doesNotMatch(ok(await w.call("POST", "/admin/source-asks/compose", { as: "au", body: { ids: [w.donAu] } })).text, /49 \+ pp|ghi chú kín/);
  ok(await w.call("POST", "/admin/source-asks/mark", { as: "cb", body: { ids: [w.don] } })); const cho = await ds("cb"); assert.equal(cho.places.length, 0); const id = cho.waiting[0].asked.id, truoc = JSON.stringify(db.get("SELECT * FROM orders WHERE id=?", w.don)); assert.equal((await w.call("POST", `/admin/source-asks/${id}/answer`, { as: "au", body: { text: "x y" } })).status, 404);
  ok(await w.call("POST", `/admin/source-asks/${id}/answer`, { as: "cb", body: { text: "Phí 110 triệu, gọi chị Mai 0900000077" } })); assert.doesNotMatch(db.get("SELECT answer_enc FROM source_asks WHERE id=?", id).answer_enc, /110|Mai/); assert.equal(JSON.stringify(db.get("SELECT * FROM orders WHERE id=?", w.don)), truoc); assert.match((await ds("cb")).answered[0].asked.answer, /110 triệu/); assert.doesNotMatch(JSON.stringify(db.all("SELECT * FROM audit_logs")), /0900000077|110 triệu/);
  ok(await w.call("DELETE", `/admin/source-asks/${id}`, { as: "cb" })); assert.equal((await ds("cb")).answered.length, 0);
});

test("Trợ lý hết câu để trả lời thì mời để lại số đúng một lần, cả hai bên", async t => {
  const w = await mo(t, { on: [] }), cau = { dai_loan: ["công ty có hỗ trợ vay vốn ngân hàng không", "bên công ty có cho vay trả góp không"], chau_au: ["có được nghỉ lễ giáng sinh không", "bên đó có cho nuôi mèo không"] };
  for (const [market, [a, b]] of Object.entries(cau)) {
    const noi = (message, context) => w.call("POST", "/agent", { body: { market, message, context } }).then(ok), x = await noi(a); if (!x.handoff || x.handoff.reason !== "can_thong_tin") { assert.fail(`${market}: câu thử không còn là câu trợ lý chưa biết: ${x.reply}`); }
    assert.equal(x.invite, true, market); assert.match(x.reply, /để lại số điện thoại/); const y = await noi(b, x.context); assert.equal(y.invite, false, market); assert.doesNotMatch(y.reply, /để lại số điện thoại ở nút/);
  }
  const q = w.sys.db.all("SELECT side, COUNT(*) AS n FROM agent_questions GROUP BY side ORDER BY side"); assert.deepEqual(q.map(x => x.side), ["chau_au", "dai_loan"]); w.sys.settings.update({ lead_form_enabled: false }); assert.equal(ok(await w.call("POST", "/agent", { body: { market: "dai_loan", message: cau.dai_loan[0] } })).invite, false, "form tắt thì không mời");
});

test("Chỗ bấm lỗi: chỉ nhận đúng tên nơi đã khai, không nhận chữ khác", async t => {
  const w = await mo(t, { on: [] }); await fetch(`${w.root}/api/public/dem`, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (Linux; Android 13)" }, body: JSON.stringify({ market: "dai_loan", n: { "loi:form": 1, "loi:TypeError x at 0900000060": 1, "loi:": 1 } }) }); assert.deepEqual(w.sys.db.all("SELECT key, n FROM guest_counts WHERE key LIKE 'loi%'").map(r => ({ ...r })), [{ key: "loi:form", n: 1 }]);
});
