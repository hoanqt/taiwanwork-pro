/** Nhiều nick Zalo nối cùng lúc: mỗi nhóm một nick đọc, nick rớt thì nick khác đọc thay, một tin không thành hai đơn; thêm, khóa, mở lại, loại bỏ từng nick; hai web một danh sách. Tên, số đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { Database } = require("../server/db");
const { encrypt } = require("../server/security");
const { idOf } = require("../server/zalo/nicks");
const { moWeb } = require("./mo-web");
const { msg } = require("./zalo-gia");

const DON = (o = {}) => `Mã đơn: ${o.code || "BK 201"}\nCông ty: ${o.boss || "Xưởng Thử An Khang"}\nĐịa điểm: ${o.at || "Đào Viên"}\nCông việc: ${o.job || "đóng gói thực phẩm"}\nSố lượng: ${o.n || "10 nữ"}\nTuổi: 20-38\nLương cơ bản: 31.000 Đài tệ`;
const nhom = (id, name, global_id = "") => ({ id, name, member_count: 90, global_id }), nick = (uid, name, tail, joined) => ({ account: { uid, name, phone_tail: tail }, joined }), ngu = ms => new Promise(r => setTimeout(r, ms));
const doi = async (what, fn) => { for (let i = 0; i < 300; i++) { const v = await fn(); if (v) return v; await ngu(10); } throw new Error(`chờ quá lâu: ${what}`); };

/** Hai nick: cùng ở nhóm Miền Bắc nhưng thấy bằng mã khác nhau; Miền Trung chỉ nick một có, Miền Nam chỉ nick hai có. */
async function boot(t, { allow, add = ["g1", "g2", "m3"], nicks = ["z1", "z2"] } = {}) {
  const w = await moWeb(t, { allow }); assert.equal((await w.call("PATCH", "/admin/settings", { as: "sa", body: { zalo_auto: false } })).status, 200);
  w.zalo.nicks = { z1: nick("z1", "Nick Một", "111", [nhom("g1", "Đơn Miền Bắc", "c1"), nhom("g2", "Đơn Miền Trung", "c2")]), z2: nick("z2", "Nick Hai", "222", [nhom("m1", "Đơn Miền Bắc", "c1"), nhom("m3", "Đơn Miền Nam", "c3")]) };
  w.st = async (as = "sa", at = "/admin") => (await w.call("GET", `${at}/zalo`, { as })).data; w.on = uid => w.st().then(s => s.nicks.some(n => n.id === idOf(uid) && n.state === "connected"));
  w.settle = async () => { await w.sys.zalo.checking; await ngu(5); await w.sys.zalo.checking; };
  w.them = async uid => { w.zalo.next = uid; assert.equal((await w.call("POST", "/admin/zalo/qr", { as: "sa" })).status, 200); await doi(`thêm ${uid}`, () => w.on(uid)); await w.settle(); };
  w.nick = (uid, what, as = "sa") => w.call(what === "remove" ? "DELETE" : "POST", `/admin/zalo/nick/${idOf(uid)}${what === "remove" ? "" : `/${what}`}`, { as });
  for (const n of nicks) await w.them(n); if (add.length) assert.equal((await w.call("POST", "/admin/groups", { as: "ql", body: { ids: add } })).status, 200);
  w.groups = async (at = "/admin") => (await w.call("GET", `${at}/groups`, { as: at === "/admin" ? "sa" : "auQL" })).data; w.pull = async () => { w.sys.scanner.start(null, { window: "new" }); await w.sys.scanner.promise; };
  w.orders = async () => (await w.call("GET", "/admin/orders?size=50", { as: "ql" })).data.orders; w.tin = () => w.sys.db.all("SELECT group_id, nick, text FROM zalo_messages ORDER BY rowid"); w.says = (uid, m) => w.zalo.nicks[uid].session.h.onMessage(m);
  return w;
}

test("Hai nick cùng nối: nhóm của mọi nick gom vào một bảng, nhóm chung chỉ một dòng, mỗi nhóm một nick đọc", async t => {
  const w = await boot(t, { add: [] }), av = (await w.call("GET", "/admin/groups/available", { as: "ql" })).data.groups;
  assert.deepEqual(av.map(g => [g.name, g.nicks]), [["Đơn Miền Bắc", ["Nick Một", "Nick Hai"]], ["Đơn Miền Nam", ["Nick Hai"]], ["Đơn Miền Trung", ["Nick Một"]]]);
  assert.equal((await w.call("POST", "/admin/groups", { as: "ql", body: { ids: ["m1", "g1", "g2", "m3"] } })).data.added, 3, "hai mã của cùng một nhóm chỉ thành một nhóm"); const g = await w.groups(), id = name => g.groups.find(x => x.name === name).id;
  const s = await w.st(); assert.deepEqual([s.state, s.nicks.map(n => [n.name, n.phone_tail, n.state, n.groups]), s.adding.state], ["connected", [["Nick Một", "111", "connected", 2], ["Nick Hai", "222", "connected", 1]], "done"]); assert.ok(g.groups.every(x => x.state === "quiet")); assert.match(g.groups.find(x => x.name === "Đơn Miền Nam").state_text, /Qua nick Nick Hai/);
  // Một tin trong nhóm chung tới qua cả hai nick, mỗi nick một mã tin: chỉ giữ một, ra một đơn.
  const m = msg("g1", DON(), 0.01); w.says("z1", m); w.says("z2", { ...m, group_id: "m1", msg_id: "khac-1" }); w.says("z2", msg("m3", DON({ code: "NN 5", boss: "Trại Thử Xanh Lá", at: "Vân Lâm", job: "trồng rau" }), 0.01)); w.says("z2", msg("rieng", "tin nhóm không dùng", 0.01));
  assert.deepEqual(w.tin().map(x => [x.group_id, x.nick]), [[id("Đơn Miền Bắc"), idOf("z1")], [id("Đơn Miền Nam"), idOf("z2")]]);
  w.zalo.messages.push(m, { ...m, group_id: "m1", msg_id: "khac-1" }); w.zalo.asked = []; await w.pull(); assert.deepEqual([...w.zalo.asked].sort(), ["z1 g1", "z1 g2", "z2 m3"], "mỗi nhóm chỉ hỏi Zalo qua một nick"); assert.equal((await w.orders()).length, 2);
});

test("Một nick rớt thì nick kia chạy tiếp và đọc thay nhóm chung; nối lại thì về như cũ, tin đọc rồi không ra đơn lần nữa", async t => {
  const w = await boot(t, { allow: [/Kết nối lại Zalo lỗi, nick số 1: hết phiên/] }), m = msg("g1", DON(), 0.02); w.says("z1", m); await w.pull(); assert.equal((await w.orders()).length, 1);
  w.zalo.nicks.z1.restoreFails = true; w.zalo.nicks.z1.session.h.onClosed("network"); let s = await w.st(); assert.equal(s.state, "connected"); assert.deepEqual(s.nicks.map(n => n.state === "connected"), [false, true]); assert.equal(w.zalo.nicks.z2.session.stopped, false);
  const st = async () => Object.fromEntries((await w.groups()).groups.map(x => [x.name, x.state])); assert.deepEqual(await st(), { "Đơn Miền Bắc": "ok", "Đơn Miền Trung": "zalo", "Đơn Miền Nam": "quiet" }); assert.match((await w.groups()).groups.find(x => x.name === "Đơn Miền Trung").state_text, /Nick Một đang mất kết nối/); assert.deepEqual((await w.groups()).lost, [], "đang chờ nối lại thì chưa báo mất nhóm");
  // Tin mới trong nhóm chung nay tới qua nick hai. Vét lại tin cũ qua nick hai không sinh đơn thứ hai.
  w.says("z2", msg("m1", DON({ code: "BK 9", boss: "Xưởng Thử Hoa Sen", job: "lái xe nâng", at: "Cao Hùng" }), 0.01)); w.zalo.messages.push({ ...m, group_id: "m1", msg_id: "khac-2" }); await w.pull(); assert.equal((await w.orders()).length, 2); assert.deepEqual(w.tin().map(x => x.nick), [idOf("z1"), idOf("z2")]);
  w.zalo.nicks.z1.restoreFails = false; await doi("nick một tự nối lại", () => w.on("z1")); await w.settle(); s = await w.st(); assert.deepEqual(s.nicks.map(n => n.groups), [2, 1]); w.says("z2", msg("m1", DON({ code: "BK 10" }), 0.005)); assert.equal(w.tin().length, 2, "nick một đọc lại nhóm chung, tin của nick hai bị bỏ qua");
  // Nick bị mời ra khỏi nhóm: hỏi không được thì thử nick khác, và lần sau nick đó không giữ nhóm nữa.
  w.zalo.nicks.z1.joined = [nhom("g2", "Đơn Miền Trung", "c2")]; w.sys.zalo.onLog = () => {}; w.zalo.asked = []; await w.pull(); assert.ok(w.zalo.asked.includes("z2 m1")); await w.pull(); s = await w.st(); assert.deepEqual(s.nicks.map(n => n.groups), [1, 2]);
});

test("Khóa, mở lại, loại bỏ từng nick: không đụng nick khác, nhóm và đơn giữ nguyên, chỉ Super Admin làm được", async t => {
  const w = await boot(t); w.says("z1", msg("g1", DON(), 0.02)); await w.pull(); const first = w.zalo.nicks.z1.session, second = w.zalo.nicks.z2.session;
  for (const what of ["lock", "unlock", "reconnect", "remove"]) for (const as of ["ql", "cb", "auQL"]) assert.equal((await w.nick("z1", what, as)).status, as === "cb" ? 404 : 403, `${as} ${what}`); // nhân viên tuyển dụng ở web hai tab chỉ có nick của mình assert.equal((await w.call("POST", "/admin/zalo/nick/khong-co/lock", { as: "sa" })).status, 404);
  let r = await w.nick("z1", "lock"); assert.equal(r.status, 200); assert.deepEqual(r.data.nicks.map(n => n.state), ["locked", "connected"]); assert.deepEqual([first.stopped, second.stopped], [true, false]); assert.deepEqual((await w.st("ql")).nicks.map(n => n.name), ["Nick Hai"], "cán bộ không thấy nick đang khóa"); assert.equal((await w.st("ql")).screen, null);
  const g = async name => (await w.groups()).groups.find(x => x.name === name); assert.match((await g("Đơn Miền Trung")).state_text, /Nick Một đang khóa/); assert.match((await g("Đơn Miền Bắc")).state_text, /Qua nick Nick Hai/); assert.equal((await w.nick("z1", "reconnect")).status, 409); await ngu(60); assert.deepEqual((await w.st()).nicks.map(n => n.state), ["locked", "connected"], "khóa thì web không tự nối lại");
  // Mở lại không phải quét mã.
  w.zalo.restored = []; await w.nick("z1", "unlock"); await doi("mở lại", () => w.on("z1")); assert.deepEqual(w.zalo.restored, ["z1"]); await w.settle(); assert.equal((await g("Đơn Miền Trung")).state, "quiet");
  // Loại bỏ: phiên mất hẳn, nhóm và đơn còn. Nick khác vẫn đọc nhóm chung.
  r = await w.nick("z1", "remove"); assert.deepEqual(r.data.nicks.map(n => n.name), ["Nick Hai"]); assert.equal(w.zalo.nicks.z1.session.stopped, true); assert.equal((await g("Đơn Miền Trung")).state, "out"); assert.equal((await w.groups()).groups.length, 3); assert.equal((await w.orders()).length, 1); assert.equal((await w.nick("z1", "unlock")).status, 404);
  const { decrypt } = require("../server/security"), kept = decrypt(w.sys.zalo.hub.secretKey, w.sys.settings.getRaw("zalo_nicks")); assert.doesNotMatch(kept, /Nick Một|z1/); assert.doesNotMatch(w.sys.settings.getRaw("zalo_nicks"), /bi-mat-cookie|Nick/); assert.match(decrypt(w.sys.zalo.hub.secretKey, w.sys.settings.getRaw("zalo_session")), /"z2"/, "quay về bản cũ thì nick còn lại chạy tiếp");
  // Thêm lại đúng nick đó: nhận ra các nhóm cũ.
  await w.them("z1"); assert.notEqual((await g("Đơn Miền Trung")).state, "out"); const acts = w.sys.db.all("SELECT action, target, user_name FROM audit_logs WHERE action LIKE '%nick Zalo%' ORDER BY id").map(x => `${x.action}: ${x.target}, ${x.user_name}`);
  assert.deepEqual(acts, ["Thêm nick Zalo: Nick Một", "Thêm nick Zalo: Nick Hai", "Khóa nick Zalo: Nick Một", "Mở lại nick Zalo: Nick Một", "Loại bỏ nick Zalo: Nick Một", "Thêm nick Zalo: Nick Một"].map(x => `${x}, Giám Đốc Thử`));
  // Loại bỏ hết: không còn phiên nào trên máy.
  await w.nick("z1", "remove"); await w.nick("z2", "remove"); assert.deepEqual(["zalo_nicks", "zalo_session", "zalo_past"].map(k => w.sys.settings.getRaw(k)), [null, null, null]); assert.equal((await w.st()).state, "disconnected"); assert.equal((await w.orders()).length, 1);
});

test("Zalo đăng xuất một nick: báo rõ nick nào, không tự thử lại, quét lại mã là chạy tiếp; quét nhầm nick khác thì thành nick mới", async t => {
  const w = await boot(t); w.zalo.nicks.z1.session.h.onClosed("kicked"); let s = await w.st(); assert.deepEqual(s.nicks.map(n => [n.state, n.stuck]), [["expired", true], ["connected", false]]); w.zalo.restored = []; await ngu(60); assert.deepEqual(w.zalo.restored, []);
  assert.ok((await w.call("GET", "/admin/overview", { as: "sa" })).data.warnings.some(x => /Nick Zalo Nick Một.*Quét lại mã QR/.test(x.text))); assert.match((await w.groups()).groups.find(x => x.name === "Đơn Miền Trung").state_text, /cần quét lại mã QR/);
  await w.them("z1"); s = await w.st(); assert.equal(s.nicks.length, 2); assert.deepEqual([s.adding.nick.again, s.nicks[0].state, s.nicks[0].groups], [true, "connected", 2]);
  w.zalo.nicks.z2.session.h.onClosed("duplicate"); s = await w.st(); assert.match(s.nicks[1].message, /Zalo Web ở nơi khác/); await ngu(60); assert.equal(await w.on("z2"), false, "không giành kết nối"); await w.nick("z2", "reconnect"); await doi("nối lại", () => w.on("z2"));
});

test("Đang thêm nick thì các nick khác vẫn chạy; hủy giữa chừng, nhiều nhất mười nick", async t => {
  const w = await boot(t, { nicks: ["z1"], add: ["g1"] }); w.zalo.autoLogin = false; w.zalo.next = "z2"; await w.call("POST", "/admin/zalo/qr", { as: "sa" }); let s = await doi("có mã", async () => { const x = await w.st(); return x.adding.qr && x; }); assert.deepEqual([s.state, s.adding.state], ["connected", "waiting_qr"]); assert.match(s.screen.code, /^\d{6}$/); for (const [as, at] of [["ql"], ["auQL", "/admin/eu"]]) { const x = await w.st(as, at); assert.deepEqual([x.adding, x.screen], [null, null]); }
  w.says("z1", msg("g1", DON(), 0.01)); assert.equal(w.tin().length, 1); const drop = w.zalo.finish; await w.call("POST", "/admin/zalo/qr/cancel", { as: "sa" }); drop(); await ngu(20); s = await w.st(); assert.deepEqual([s.adding, s.nicks.length], [null, 1]);
  w.zalo.autoLogin = true; for (let i = 2; i <= 11; i++) { const uid = `y${i}`; w.zalo.nicks[uid] = nick(uid, `Nick ${i}`, "000", []); w.zalo.next = uid; await w.call("POST", "/admin/zalo/qr", { as: "sa" }); await doi(`nick ${i}`, async () => ["done", "error"].includes((await w.st()).adding.state)); } s = await w.st(); assert.equal(s.nicks.length, 10); assert.match(s.adding.message, /đủ 10 nick/);
});

test("Lên từ bản một nick: nick đang nối chạy tiếp không quét lại, nick đã nhớ thành nick đang khóa, nhóm và mã cũ giữ nguyên", async t => {
  const w = await boot(t, { nicks: [], add: [] }), db = w.sys.db, key = w.sys.zalo.own.secretKey, put = (k, v) => w.sys.settings.setRaw(k, encrypt(key, JSON.stringify(v)));
  const { ZaloService } = require("../server/zalo/service"), old = uid => ({ cookie: "bi-mat-cookie", imei: "x", userAgent: "y", uid }), mk = () => new ZaloService({ db, settings: w.sys.settings, audit: w.sys.audit, groups: w.sys.groups, euGroups: w.sys.euGroups, adapter: w.zalo, secretKey: key, gapMs: 0, retryMs: [20] });
  put("zalo_session", { credentials: old("z2"), account: { uid: "z2", name: "Nick Hai", phone_tail: "222" } }); put("zalo_past", [{ uid: "z1", name: "Nick Một", phone_tail: "111", credentials: old("z1"), at: "2026-12-27T00:00:00.000Z" }]);
  db.insert("zalo_groups", { id: "g1", name: "Đơn Miền Bắc", status: "active", zalo_id: "m1", global_id: "c1", member_count: 9, added_by: "x", added_at: "x", updated_at: "x" });
  const z = mk(); w.sys.groups.zalo = z; w.zalo.restored = []; await z.start(); await z.checking; assert.deepEqual(w.zalo.restored, ["z2"]); assert.deepEqual(z.status({ full: true }).nicks.map(n => [n.name, n.state, n.groups]), [["Nick Hai", "connected", 1], ["Nick Một", "locked", 0]]); assert.equal(w.sys.settings.getRaw("zalo_past"), null); assert.ok(w.sys.settings.getRaw("zalo_nicks") && w.sys.settings.getRaw("zalo_session"));
  w.zalo.nicks.z2.session.h.onMessage(msg("m1", DON(), 0.01)); assert.deepEqual(w.tin().map(x => [x.group_id, x.nick]), [["g1", idOf("z2")]]); z.shutdown();
  // Mở lại web: cả hai nick đều nhớ, nick nào không khóa thì tự nối. Quay về bản cũ, đổi phiên ở đó rồi lên lại thì lấy phiên mới.
  const z2 = mk(); await z2.hub.manage("unlock", { id: idOf("z1") }); await z2.start(); await z2.checking; assert.deepEqual(z2.status().nicks.map(n => n.state), ["connected", "connected"]); z2.shutdown();
  put("zalo_session", { credentials: { ...old("z2"), imei: "moi" }, account: { uid: "z2", name: "Nick Hai", phone_tail: "222" } }); const z3 = mk(); assert.equal(z3.hub.list.find(n => n.uid === "z2").credentials.imei, "moi"); assert.equal(z3.hub.list.length, 2); z3.shutdown(); w.sys.groups.zalo = w.sys.zalo;
});

test("Nhóm đổi nick mà không có mã chung: chỉ trùng tên thì hỏi, bấm nối lại mới đọc; nhóm của bên kia không bị kéo sang", async t => {
  const w = await boot(t, { nicks: ["z1"], add: ["g1"] }); w.zalo.nicks.z1.joined.push(nhom("g4", "Đơn Không Mã")); w.zalo.nicks.z2.joined.push(nhom("m4", "Đơn Không Mã")); assert.equal((await w.call("GET", "/admin/groups/available?refresh=1", { as: "ql" })).status, 200); await w.call("POST", "/admin/groups", { as: "ql", body: { ids: ["g4"] } }); assert.equal((await w.call("POST", "/admin/eu/groups", { as: "auQL", body: { ids: ["g2"] } })).status, 200);
  w.zalo.nicks.z2.joined.push(nhom("m2", "Đơn Miền Trung", "c2")); await w.them("z2"); await w.nick("z1", "remove"); const g = await w.groups(), eu = await w.groups("/admin/eu"); assert.deepEqual(g.lost.map(x => [x.id, x.match && x.match.id]), [["g4", "m4"]]); assert.deepEqual(eu.groups.map(x => [x.id, x.state]), [["g2", "quiet"]]); assert.doesNotMatch(JSON.stringify(g), /Miền Trung/); assert.doesNotMatch(JSON.stringify(eu), /Miền Bắc|Không Mã/);
  w.says("z2", msg("m4", DON(), 0.01)); assert.equal(w.tin().length, 0, "chưa ai xác nhận thì chưa đọc"); w.says("z2", msg("m2", "Tuyển 5 nam đi Ba Lan đóng gói thực phẩm, lương 1.100 euro", 0.01)); assert.deepEqual(w.sys.db.all("SELECT group_id AS g, nick FROM eu_messages").map(x => [x.g, x.nick]), [["g2", idOf("z2")]]);
  assert.equal((await w.call("POST", "/admin/groups/relink", { as: "ql", body: { ids: ["g4"] } })).data.linked, 1); w.says("z2", msg("m4", DON(), 0.01)); assert.deepEqual(w.tin().map(x => x.group_id), ["g4"]); assert.equal((await w.call("GET", "/admin/groups/available", { as: "ql" })).data.groups.some(x => /Miền Trung/.test(x.name)), false);
});

test("Lấy tin cũ từ điện thoại: chọn được nick, chỉ xin các nhóm nick đó có", async t => {
  const w = await boot(t); w.zalo.phoneMessages = [msg("m3", DON({ code: "NN 7" }), 30), msg("m1", DON(), 30)]; const go = body => w.call("POST", "/admin/zalo/phone-sync", { as: "sa", body: { days: 3, ...body } });
  let ok; w.zalo.phoneWait = new Promise(x => { ok = x; }); let r = await go({ nick: idOf("z2") }); assert.equal(r.status, 202); assert.equal(r.data.nick.name, "Nick Hai"); assert.match(r.data.text, /Zalo "Nick Hai" \(số cuối 222\)|điện thoại/i); ok(); await w.sys.zalo.phonePromise; assert.equal(w.zalo.phoneAsked.uid, "z2"); assert.deepEqual([...w.zalo.phoneAsked.groupIds].sort(), ["m1", "m3"]); assert.equal(w.tin().length, 2); await w.sys.scanner.promise;
  await go(); await w.sys.zalo.phonePromise; assert.equal(w.zalo.phoneAsked.uid, "z1", "không chọn thì lấy nick có nhiều nhóm nhất, bằng nhau thì nick đứng đầu"); await w.sys.scanner.promise; assert.equal((await go({ nick: "la" })).status, 409);
});
