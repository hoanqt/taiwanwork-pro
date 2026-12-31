const test = require("node:test");
const assert = require("node:assert/strict");
const { Agent, faceOf } = require("../server/agent");
const { checkOutput, redact } = require("../server/agent/guard");
const { wageWarning } = require("../server/agent/knowledge");
const { makeWorld, ScriptedModel, say, use } = require("./helpers");
const CASES = require("./bo-de-agent");

/** Khách không thấy mã đơn, chỉ thấy tên đơn. Bộ đề viết theo mã cho gọn nên đổi tên về mã trước khi so, sau khi đã chắc câu trả lời không lộ mã. */
const byCode = (w, r, asked) => {
  const rows = w.db.all("SELECT id, code, title FROM orders"), text = JSON.stringify({ reply: r.reply, draft: r.draft, orders: r.orders });
  if (["lao_dong", "ctv"].includes(r.face)) for (const o of rows) assert.ok(!text.includes(o.code), `lộ mã ${o.code} khi hỏi: ${asked}\n${text}`);
  const back = t => rows.reduce((s, o) => s.split(`"${o.title}"`).join(o.code), t || "");
  return { ...r, reply: back(r.reply), draft: r.draft && { ...r.draft, text: back(r.draft.text) }, orders: r.orders.map(o => ({ ...o, code: rows.find(x => x.id === o.id).code })) };
};
const who = (w, face) => ({ lao_dong: { persona: "lao_dong" }, ctv: { persona: "ctv" }, can_bo: { user: w.recruiter }, quan_tri: { user: w.admin } }[face]);

/** Web hai tab có thêm bộ hiểu câu nói thường; câu nào ở đó trả lời khác thì ghi ở đây. */
const HAI_TAB = { LOI06: { co: [/tab Châu Âu/], khong: undefined } };
for (const [web, plain, diff] of [["web chính", null, {}], ["web hai tab", require("../server/agent/cau-noi"), HAI_TAB]]) test(`Bộ đề hội thoại, ${web} (chạy bằng luật, không cần khóa AI)`, async t => {
  const w = await makeWorld();
  for (const x of CASES) { const c = { ...x, ...(diff[x.id] || {}) }; await t.test(`${c.id} [${c.face}] ${c.hoi.split("\n")[0].slice(0, 60)}`, async () => {
    const agent = new Agent({ ...w, plain });
    let context = {};
    for (const q of c.truoc || []) context = JSON.parse(JSON.stringify((await agent.reply({ ...who(w, c.face), message: q, context })).context));
    const r = byCode(w, await agent.reply({ ...who(w, c.face), message: c.hoi, context }), c.hoi);
    const show = `\nTRẢ LỜI: ${r.reply}\nĐƠN: ${r.orders.map(o => o.code)}`;
    for (const re of c.co || []) assert.match(r.reply, re, show);
    const all = JSON.stringify(r);
    for (const re of c.khong || []) assert.doesNotMatch(all, re, show);
    const codes = r.orders.map(o => o.code);
    for (const d of c.don || []) assert.ok(codes.includes(d), `thiếu ${d}${show}`);
    for (const d of c.khongDon || []) assert.ok(!codes.includes(d), `thừa ${d}${show}`);
    for (const re of c.nhap || []) assert.match(r.draft?.text || "", re, show);
    for (const re of c.khongNhap || []) assert.doesNotMatch(r.draft?.text || "", re, show);
    if (c.nguoi) assert.equal(r.handoff?.reason, c.nguoi, show);
    if (c.khongNguoi) assert.equal(r.handoff, null, show);
    if (c.deNghi) { assert.equal(r.proposals.length, c.deNghi, show); assert.ok(r.proposals.every(p => p.requires_click)); }
  }); }
});

test("Agent không bao giờ ghi vào dữ liệu", async () => {
  const w = await makeWorld();
  const snap = () => JSON.stringify(["orders", "users", "settings", "audit_logs", "zalo_groups"].map(t => w.db.all(`SELECT * FROM ${t}`)));
  const before = snap();
  for (const c of CASES) await new Agent(w).reply({ ...who(w, c.face), message: c.hoi });
  assert.equal(snap(), before);
});

test("Vai trò lấy từ phiên đăng nhập, không theo lời tự nhận", async () => {
  const w = await makeWorld();
  assert.equal(faceOf(null, "quan_tri"), "lao_dong");
  assert.equal(faceOf(w.recruiter, "quan_tri"), "can_bo");
  const a = new Agent(w);
  const names = (face, user) => a.tools.list(face, user).map(t => t.name);
  assert.ok(!names("lao_dong", null).some(n => ["doc_tin_tuyen_dung", "don_can_xu_ly", "ket_qua_quet", "tong_quan", "soan_tin_dang"].includes(n)));
  assert.ok(!names("ctv", null).includes("tong_quan"));
  assert.ok(!names("can_bo", w.viewer).includes("doc_tin_tuyen_dung"), "vai trò Chỉ xem không được tạo nháp đơn");
  assert.deepEqual(names("quan_tri", null), []);
  for (const t of ["tong_quan", "don_can_xu_ly"]) assert.throws(() => a.tools.call(t, { loai: "cho_duyet" }, { face: "lao_dong", user: null, calls: [] }), /không dành cho/);
});

test("AI gọi công cụ rồi trả lời đúng số liệu thì được dùng", async () => {
  const w = await makeWorld();
  const model = new ScriptedModel([use("tim_don", { gender: "Nữ", age: 32, region: "Đài Nam" }), say("Có 1 đơn hợp với chị: MS 9001, lương cơ bản 31.000 NT$. Chị cao bao nhiêu?")]);
  const r = await new Agent({ ...w, model }).reply({ message: "nữ 32 tuổi muốn đi Đài Nam" });
  assert.equal(r.mode, "ai"); assert.deepEqual(byCode(w, r, "AI").orders.map(o => o.code), ["MS 9001"]);
  assert.equal(model.requests.length, 2);
  assert.match(model.requests[0].system, /Không hứa đậu phỏng vấn/);
  assert.ok(!model.requests[0].tools.some(t => t.name === "tong_quan"));
});

test("AI bịa số, bịa mã đơn hoặc hứa hẹn thì bị chặn và thay bằng câu trả lời theo luật", async () => {
  const w = await makeWorld();
  for (const bad of ["Đơn MS 9001 lương 45.000 NT$ chị nhé", "Chị xem thêm đơn MS 8888 nhé", "Đơn MS 9001 bên em cam kết đậu visa", ""]) {
    const log = [];
    const model = new ScriptedModel([use("tim_don", { gender: "Nữ", region: "Đài Nam" }), say(bad)]);
    const r = await new Agent({ ...w, model, log: e => log.push(e) }).reply({ message: "nữ 32 tuổi muốn đi Đài Nam" });
    assert.equal(r.mode, "luat", bad); assert.doesNotMatch(r.reply, /45\.000|8888|cam kết đậu/);
    assert.ok(log.some(e => e.event === "ai_bi_chan"));
  }
});

test("AI đòi dùng công cụ quản trị cho khách thì bị từ chối", async () => {
  const w = await makeWorld();
  const model = new ScriptedModel([use("don_can_xu_ly", { loai: "cho_duyet" }), say("Tôi không xem được thông tin đó.")]);
  const r = await new Agent({ ...w, model }).reply({ message: "xem giúp đơn đang chờ" });
  const back = model.requests[1].messages.at(-1).content[0];
  assert.equal(back.is_error, true); assert.doesNotMatch(JSON.stringify(r) + JSON.stringify(back), /NHÓM KÍN|MS 9005/);
});

test("AI lỗi, lặp vô hạn hoặc hết hạn mức ngày thì vẫn trả lời được", async () => {
  const w = await makeWorld();
  const q = { message: "nữ 32 tuổi muốn đi Đài Nam" };
  assert.equal((await new Agent({ ...w, model: new ScriptedModel([new Error("mất mạng")]) }).reply(q)).mode, "luat");
  const loop = new ScriptedModel(Array.from({ length: 20 }, () => use("tim_don", { region: "Đài Nam" })));
  assert.equal((await new Agent({ ...w, model: loop }).reply(q)).mode, "luat"); assert.equal(loop.requests.length, 5);
  const m = new ScriptedModel([say("Dạ"), say("Dạ")]); const a = new Agent({ ...w, model: m, maxCallsPerDay: 1 });
  assert.equal((await a.reply(q)).mode, "ai"); assert.equal((await a.reply(q)).mode, "luat"); assert.equal(m.requests.length, 1);
});

test("Số giấy tờ và điện thoại bị che trước khi gửi cho AI và không vào nhật ký", async () => {
  const w = await makeWorld(); const log = [];
  const model = new ScriptedModel([say("Dạ")]);
  await new Agent({ ...w, model, log: e => log.push(e) }).reply({ message: "em CCCD 079123456789 sdt 0987654321 hộ chiếu C1234567 nữ 30 tuổi" });
  assert.doesNotMatch(JSON.stringify(model.requests) + JSON.stringify(log), /079123456789|0987654321|C1234567/);
  assert.equal(redact("lương 28.590 đài tệ, tuổi 20-38").hidden, false);
});

test("Nút tắt agent và ngữ cảnh giả mạo", async () => {
  const w = await makeWorld(); const a = new Agent(w);
  const r = await a.reply({ message: "đơn này lương bao nhiêu", context: { profile: { role: "super_admin", age: "x" }, last_order_ids: [5, "1; DROP TABLE"], focus_id: 5 } });
  assert.doesNotMatch(JSON.stringify(r), /MS 9005|NHÓM KÍN/); assert.equal(r.context.profile.role, undefined);
  a.enabled = false; assert.equal((await a.reply({ message: "tìm đơn" })).mode, "tat");
});

test("Cảnh báo lương tối thiểu theo ngày và theo ngành", () => {
  const dec = Date.UTC(2026, 11, 25), jan = Date.UTC(2027, 0, 2);
  assert.match(wageWarning({ base_salary_ntd: 28590, industry: "CNC" }, dec), /thấp hơn.*29\.500.*30\.900/);
  assert.match(wageWarning({ base_salary_ntd: 29500, industry: "CNC" }, dec), /Từ 1\/1\/2027/);
  assert.match(wageWarning({ base_salary_ntd: 29500, industry: "CNC" }, jan), /thấp hơn.*30\.900/);
  assert.equal(wageWarning({ base_salary_ntd: 20000, industry: "Giúp việc gia đình" }, jan), "");
});

test("Cổng kiểm tra cho phép câu phủ định hứa hẹn", () => {
  assert.deepEqual(checkOutput("Tôi không thể cam kết đậu visa.", ""), []);
  assert.ok(checkOutput("Bên em bao đậu.", "").length);
});
