/** Yêu cầu phối hợp giữa các cán bộ, web hai tab (server/requests.js). Dữ liệu ba cán bộ A, B, C ở ba-can-bo.js: nguồn của ai mang dấu của người đó. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { SIDES, mark, lock, ok, boot } = require("./ba-can-bo");
const { MAX_OPEN } = require("../server/requests");

const HOI = "Đơn này còn nhận người không, em có hai lao động", DAP = "Còn nhận tới cuối tháng, gửi hồ sơ cho tôi", LOI = "nhờ quản lý quyết giúp chuyện này";
const kit = (w, x) => ({
  ask: (as, id, body = {}) => w.call("POST", `${x.at}/orders/${id}/asks`, { as, body: { question: HOI, ...body } }),
  act: (as, id, action, text) => w.call("POST", `${x.at}/asks/${id}`, { as, body: { action, text } }),
  list: async as => ok(await w.call("GET", `${x.at}/asks`, { as })), count: async as => ok(await w.call("GET", `${x.at}/asks/count`, { as })), of: async (as, id) => ok(await w.call("GET", `${x.at}/orders/${id}/asks`, { as }))
});

for (const side of Object.keys(SIDES)) {
  test(`${side === "dai_loan" ? "Đài Loan" : "Châu Âu"}: câu hỏi tới đúng người phụ trách, trả lời, từ chối, chuyển quản lý, không lộ thêm nguồn`, async t => {
    const w = await boot(t, [side]), x = w.x[side], [A, B, C] = ["A", "B", "C"].map(x.as), { ask, act, list, count, of } = kit(w, x), waits = async as => (await list(as)).waiting.map(q => q.id);
    // Khóa tắt: ai cũng đang xem được nguồn nên không có gì để hỏi.
    let r = await ask(A, x.hand.B); assert.equal(r.status, 409); assert.equal(r.data.code, "NOT_HIDDEN"); assert.equal((await of(A, x.hand.B)).can_ask, false); assert.equal((await list(A)).on, false); assert.equal((await list(A)).can_ask, false);
    await lock(w, true); assert.equal((await list(A)).can_ask, true); assert.equal((await list("sa")).can_ask, false); assert.equal((await ask(A, x.hand.A)).status, 409, "đơn của mình"); assert.equal((await ask("sa", x.hand.B)).status, 409, "Super Admin xem được hết"); assert.equal((await ask(A, 99999)).status, 404);
    for (const q of ["", "  ", 5, null, "x".repeat(1001)]) assert.equal((await ask(A, x.hand.B, { question: q })).status, 400);

    // Đơn giao thẳng cho B: tên B đã hiện sẵn trên đơn nên câu trả lời cũng ghi tên.
    r = ok(await ask(A, x.hand.B, { urgent: true })); assert.equal(r.can_ask, false); assert.equal(r.mine[0].to, w.u[B].name); assert.equal(r.mine[0].urgent, true); const one = r.mine[0].id;
    assert.equal((await ask(A, x.hand.B)).data.code, "ASKED", "mỗi đơn chỉ một câu đang chờ");
    assert.deepEqual(await waits(B), [one]); for (const as of [A, C, "sa", x.boss, x.editor, x.viewer]) assert.deepEqual(await waits(as), [], as);
    const got = (await list(B)).waiting[0]; assert.equal(got.from, w.u[A].name); assert.equal(got.question, HOI); assert.equal(got.can_pass, true); assert.equal((await of(B, x.hand.B)).waiting.length, 1); assert.deepEqual(await count(B), { waiting: 1, answered: 0 });
    for (const as of [C, "sa", x.boss, x.editor]) for (const how of ["answer", "refuse", "pass", "withdraw", "seen"]) assert.equal((await act(as, one, how, DAP)).status, 404, `${as} ${how}`);
    assert.equal((await act(A, one, "answer", DAP)).status, 404, "không tự trả lời"); assert.equal((await act(B, one, "withdraw")).status, 404); assert.equal((await act(A, one, "seen")).status, 409); assert.equal((await act(B, one, "chia-se", DAP)).status, 400); assert.equal((await act(B, one, "answer", " ")).status, 400);
    ok(await act(B, one, "answer", DAP)); assert.equal((await act(B, one, "refuse", DAP)).status, 409, "đã trả lời rồi"); assert.deepEqual(await waits(B), []);
    let mine = (await list(A)).mine; assert.equal(mine[0].answer, DAP); assert.equal(mine[0].by, w.u[B].name); assert.equal(mine[0].unseen, true); assert.deepEqual(await count(A), { waiting: 0, answered: 1 });
    ok(await act(A, one, "seen")); assert.deepEqual(await count(A), { waiting: 0, answered: 0 }); mine = await list(A); assert.equal(mine.mine.length, 0); assert.equal(mine.done[0].id, one); assert.equal((await list(B)).done[0].id, one, "người trả lời xem lại được"); assert.equal((await list(C)).done.length, 0);
    // Trả lời xong, A vẫn không xem được nguồn đơn của B.
    r = ok(await w.call("GET", `${x.at}/orders/${x.hand.B}`, { as: A })).order; assert.equal(r.source_hidden, "Thuộc cán bộ khác"); assert.doesNotMatch(JSON.stringify(r), mark("B")); assert.equal((await w.call("GET", `${x.at}/files/${x.file.B}/content`, { as: A })).status, 403);

    // Đơn B phụ trách theo nhóm Zalo, và đơn B đọc từ tệp: người hỏi thấy tên B để phối hợp (chủ dự án duyệt lúc 00:38 ngày 01/01/2027), nhưng vẫn không thấy tên nhóm, người gửi, tin gốc.
    for (const id of [x.zalo.B, x.read.B]) w.sys.db.run(`UPDATE ${side === "dai_loan" ? "orders" : "eu_orders"} SET officer_id=NULL WHERE id=?`, id);
    for (const id of [x.zalo.B, x.read.B]) {
      const q = ok(await ask(A, id)).mine[0]; assert.equal(q.to, w.u[B].name); assert.deepEqual(await waits(B), [q.id]);
      assert.equal((await act(B, q.id, "refuse", "")).status, 400, "từ chối phải có lý do"); ok(await act(B, q.id, "refuse", "Khách yêu cầu giữ kín")); const after = JSON.stringify([(await list(A)).mine, await of(A, id), ok(await w.call("GET", `${x.at}/orders/${id}`, { as: A }))]);
      assert.match(after, /Khách yêu cầu giữ kín/); assert.ok(after.includes(`"by":"${w.u[B].name}"`), "thiếu tên người phụ trách"); assert.doesNotMatch(after, mark("B")); ok(await act(A, q.id, "seen"));
    }
    // Chuyển quản lý: quản lý của bên này và Super Admin nhận, B hết việc, người hỏi không thấy lời nhắn.
    const two = ok(await ask(A, x.zalo.B)).mine[0].id; ok(await act(B, two, "pass", LOI)); assert.deepEqual(await waits(B), []); assert.equal((await act(B, two, "answer", DAP)).status, 404);
    const boss = (await list(x.boss)).waiting; assert.deepEqual(boss.map(q => [q.id, q.note, q.can_pass]), [[two, LOI, false]]); assert.doesNotMatch(JSON.stringify(boss), mark("B")); assert.ok(!JSON.stringify(boss).includes(w.u[B].name)); assert.deepEqual(await waits("sa"), [two]); assert.deepEqual(await waits(x.editor), []);
    mine = (await list(A)).mine[0]; assert.equal(mine.to, "Quản lý"); assert.equal(mine.passed, true); assert.ok(!JSON.stringify(mine).includes(LOI)); assert.equal((await act(x.boss, two, "pass", "")).status, 409, "không chuyển vòng quanh");
    ok(await act(x.boss, two, "answer", DAP)); mine = (await list(A)).mine[0]; assert.equal(mine.by, `${w.u[x.boss].name} (Quản lý)`); assert.deepEqual(await waits("sa"), []); assert.equal((await act("sa", two, "answer", DAP)).status, 409);

    // Người chỉ xem cũng hỏi được, và bỏ được câu của mình.
    const three = ok(await ask(x.viewer, x.hand.C)).mine[0].id; assert.equal((await act(A, three, "withdraw")).status, 404); ok(await act(x.viewer, three, "withdraw")); assert.deepEqual(await waits(C), []); assert.equal((await of(x.viewer, x.hand.C)).can_ask, true); assert.equal((await act(C, three, "answer", DAP)).status, 404);

    // Nội dung nằm trong dữ liệu ở dạng mã hóa; nhật ký ghi ai làm gì với đơn nào, không ghi nội dung.
    const kept = JSON.stringify(w.sys.db.all("SELECT * FROM order_asks")); for (const s of [HOI, DAP, LOI, "giữ kín"]) assert.ok(!kept.includes(s), s);
    const log = w.sys.db.all("SELECT * FROM audit_logs WHERE action LIKE '%yêu cầu phối hợp%'"), all = JSON.stringify(log); for (const s of [HOI, DAP, LOI, "giữ kín"]) assert.ok(!all.includes(s), s); assert.ok(log.every(l => l.market === side && /\((Châu Âu )?#\d+\)$/.test(l.target)));
    assert.deepEqual([...new Set(log.map(l => l.action))].sort(), ["Bỏ yêu cầu phối hợp", "Chuyển yêu cầu phối hợp cho quản lý", "Gửi yêu cầu phối hợp", "Trả lời yêu cầu phối hợp", "Từ chối yêu cầu phối hợp"].sort());
  });
}

test("Đơn chưa có người phụ trách thì Super Admin nhận; đổi người phụ trách thì câu hỏi đang chờ sang theo", async t => {
  const w = await boot(t), x = w.x.dai_loan, eu = w.x.chau_au, [A, B, C] = ["A", "B", "C"].map(x.as), { ask, act, list, count } = kit(w, x), waits = async as => (await list(as)).waiting.map(q => q.id), give = (id, officer_id) => w.call("PATCH", `/admin/orders/${id}`, { as: "sa", body: { officer_id, version: w.sys.orders.byId(id).version } }).then(ok);
  const bare = ok(await w.call("POST", "/admin/orders", { as: "sa", body: { title: "Đơn chưa giao", company_name: "Xưởng Trống", industry: "Công xưởng", region: "Đài Nam" } })).order.id; w.sys.db.run("UPDATE orders SET created_id='' WHERE id=?", bare);
  await lock(w, true); assert.equal(ok(await w.call("GET", `/admin/orders/${bare}`, { as: A })).order.source_hidden, "Chưa giao cho ai");
  let q = ok(await ask(A, bare)).mine[0]; assert.equal(q.to, "Super Admin"); assert.deepEqual(await waits("sa"), [q.id]); assert.deepEqual(await waits("ql"), [], "quản lý chỉ nhận khi được chuyển");
  await give(bare, w.u[C].id); assert.deepEqual(await waits("sa"), []); assert.deepEqual(await waits(C), [q.id]); assert.equal((await list(A)).mine[0].to, w.u[C].name);
  // Người phụ trách bị khóa tài khoản: câu hỏi không bị kẹt.
  ok(await w.call("PATCH", `/admin/users/${w.u[C].id}`, { as: "sa", body: { status: "locked" } })); assert.deepEqual(await waits("sa"), [q.id]);
  await give(bare, w.u[A].id); assert.deepEqual(await waits("sa"), []); const own = (await list(A)).mine[0]; assert.equal(own.yours, true); assert.equal(own.to, ""); ok(await act(A, q.id, "withdraw"));
  // Super Admin làm bên Đài Loan vẫn biết bên Châu Âu có câu chờ mình; đường dẫn bên này không mở được câu hỏi bên kia.
  const eb = ok(await w.call("POST", "/admin/eu/orders", { as: "sa", body: { title: "Đơn Âu trống", country: "Đức", industry: "Nông nghiệp" } })).order.id; w.sys.db.run("UPDATE eu_orders SET created_id='' WHERE id=?", eb);
  q = ok(await w.call("POST", `/admin/eu/orders/${eb}/asks`, { as: eu.as("A"), body: { question: HOI } })).mine[0]; assert.deepEqual((await list("sa")).other, { side: "chau_au", name: "Châu Âu", n: 1 }); assert.equal((await list("ql")).other, null); assert.equal((await act("sa", q.id, "answer", DAP)).status, 404);
  // Người bên Đài Loan mở phần câu hỏi của bên Châu Âu thì chỉ thấy câu của chính mình (từ 01/01/2027), tức là trống; câu của người khác thì như không có.
  for (const as of [A, "ql"]) { const l = ok(await w.call("GET", "/admin/eu/asks", { as })); assert.deepEqual([l.waiting, l.mine, l.done], [[], [], []]); assert.equal(ok(await w.call("GET", "/admin/eu/asks/count", { as })).waiting, 0); }
  for (const as of [A, "ql"]) for (const [m, u] of [["GET", `/admin/eu/orders/${eb}/asks`], ["POST", `/admin/eu/orders/${eb}/asks`], ["POST", `/admin/eu/asks/${q.id}`]]) assert.equal((await w.call(m, u, { as, ...(m === "POST" ? { body: { question: HOI, action: "answer", text: DAP } } : {}) })).status, 404, `${as} ${u}`);
  // Mất quyền xem đơn thì không còn hỏi hay nhận câu hỏi.
  const b = ok(await ask(A, x.hand.B)).mine[0].id; ok(await w.call("PATCH", `/admin/users/${w.u[B].id}`, { as: "sa", body: { role: "care", market: "dai_loan" } })); assert.equal((await w.call("GET", "/admin/asks", { as: B })).status, 403); assert.equal((await act(B, b, "answer", DAP)).status, 403); assert.deepEqual(await waits("sa"), [b]);
  // Tắt khóa: câu đang chờ vẫn trả lời được, không gửi câu mới.
  await lock(w, false); assert.equal((await ask(A, x.zalo.B)).status, 409); ok(await act("sa", b, "answer", DAP)); assert.equal((await list(A)).mine[0].by, "Giám Đốc Thử (Super Admin)"); await lock(w, true);
  // Giới hạn số câu đang chờ của một người.
  const add = w.sys.db.raw.prepare("INSERT INTO order_asks (side, order_id, from_id, question_enc, created_at) VALUES ('dai_loan', ?, ?, '', 'x')"); for (let i = 0; i < MAX_OPEN; i++) add.run(90000 + i, w.u[A].id); assert.match(JSON.stringify((await ask(A, x.hand.B)).data), new RegExp(`${MAX_OPEN} câu hỏi`)); assert.deepEqual(await count(A), { waiting: 0, answered: 1 });
});

test("Cảnh báo đơn trùng với đơn của người khác: hỏi được, chỉ quyết được đơn của mình, không thấy nguồn", async t => {
  const w = await boot(t, ["dai_loan"]), x = w.x.dai_loan, [A, B] = ["A", "B"].map(x.as), { list } = kit(w, x); await lock(w, true);
  x.say("A", SIDES.dai_loan.text("B", 1).replace("TINGOC_B", "TINGOC_A").replace("20-40", "20-45"), 0.1); await x.scan("sa");
  const pair = ok(await w.call("GET", "/admin/duplicates?all=1", { as: A })).items.find(p => p.locked); assert.ok(pair, "A thấy cảnh báo có khả năng trùng"); const other = [pair.old, pair.mine].find(v => v.id && v.source_hidden); assert.ok(other, "có đơn để hỏi"); assert.equal(other.id, x.zalo.B); assert.doesNotMatch(JSON.stringify(pair), mark("B"));
  ok(await w.call("POST", `/admin/orders/${other.id}/asks`, { as: A, body: { question: "Có phải cùng một đơn không?" } })); assert.equal((await list(B)).waiting[0].order.id, x.zalo.B); const old = JSON.stringify(w.sys.orders.byId(x.zalo.B));
  assert.equal((await w.call("POST", `/admin/duplicates/${pair.key}`, { as: B, body: { action: "publish" } })).status, 403, "B không quyết thay A"); ok(await w.call("POST", `/admin/duplicates/${pair.key}`, { as: A, body: { action: "keep" } })); assert.equal(JSON.stringify(w.sys.orders.byId(x.zalo.B)), old, "đơn của B giữ nguyên");
});

test("Web chính không có phần yêu cầu phối hợp", () => {
  const dir = d => path.join(__dirname, "..", d), read = f => fs.readFileSync(path.join(dir("public-hai-ben"), f), "utf8"); assert.ok(!fs.existsSync(path.join(dir("public"), "phoi-hop.js"))); assert.doesNotMatch(fs.readFileSync(path.join(dir("public"), "admin.html"), "utf8"), /phoi-hop/);
  const html = read("admin.html"); assert.ok(html.indexOf("phoi-hop.js") > 0 && html.indexOf("phoi-hop.js") < html.indexOf("admin.js\"></script>")); assert.doesNotMatch(read("phoi-hop.js"), /\son\w+=/);
  const os = require("os"), { createSystem } = require("../server/system"), { createApp } = require("../server/app"), { loadConfig } = require("../server/config"), { FakeZalo } = require("./zalo-gia"), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tw-ph-"));
  const sys = createSystem({ ...loadConfig({}), dataDir: tmp }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} }); assert.equal(sys.asks, null); assert.deepEqual(createApp(sys).locals.routes.filter(r => /asks/.test(r.url)), []);
  return sys.stop().then(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
});
