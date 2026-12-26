/** Gọi điện thoại đồng bộ tin cũ: gọi nhanh, gọi lại ngay khi người dùng vừa mở Zalo, đường truyền kẹt thì tự nối lại rồi gọi tiếp. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { msg, order } = require("./zalo-gia");
const { moWeb } = require("./mo-web");

test("Bấm gọi lại thì gọi ngay, không chờ hết nhịp; điện thoại đã hiện hộp hỏi thì không gọi chồng lên", async () => {
  // Chạy với phần đồng bộ thật của zca-js, chỉ giả đường truyền và điện thoại.
  const { EventEmitter } = require("events"), decoder = require("../server/zalo/zproto"), realLoad = decoder.loadZProto; decoder.loadZProto = async () => ({ generateKeyPair: () => ({ publicKey: new Uint8Array(32), privateKey: new Uint8Array(32) }) });
  const zca = require("zca-js"), login = zca.Zalo.prototype.login, line = new EventEmitter(), sent = []; let phone = () => {}, cut = 0; const until = async ok => { for (let i = 0; i < 200 && !ok(); i++) await new Promise(r => setTimeout(r, 5)); assert.ok(ok()); };
  line.sendRequest = async (cmd, _sub, data) => { sent.push({ cmd, ...data }); if (cmd === 590) setTimeout(() => phone(data, status => line.emit("sync_event", { act: "transfer_status", data: { syncId: data.syncId, status } })), 1); return { code: 0, data: {} }; }; line.start = line.stop = () => {};
  const ws = line.ws = Object.assign(new EventEmitter(), { readyState: 1, ping() {}, terminate() { cut++; } }); zca.Zalo.prototype.login = async () => ({ getContext: () => ({}), listener: line, getOwnId: () => "7" });
  try {
    const { ZcaAdapter } = require("../server/zalo/zca-adapter"), s = await new ZcaAdapter().restore({}), steps = [], calls = () => sent.filter(x => x.cmd === 590); s.listen({ onMessage() {}, onConnected() {}, onClosed() {} }); s.times = { silent: 60e3, idle: 60e3, confirm: 60e3, call: 240e3 };
    assert.equal(s.recall(), false, "chưa gọi thì không có gì để gọi lại"); let say = null; phone = (_d, x) => { say = x; }; const at = Date.now(), run = s.phoneHistory(["12"], 100, x => steps.push(x));
    await until(() => calls().length === 1 && say); assert.equal(s.recall(), true); await until(() => calls().length === 2); assert.notEqual(calls()[0].syncId, calls()[1].syncId); assert.ok(sent.some(x => x.cmd === 591 && x.syncId === calls()[0].syncId), "đóng lời gọi cũ trước");
    await until(() => say); say(2); assert.deepEqual(steps, ["calling", "sleeping"]); say = null; assert.equal(s.recall(), true, "Zalo chạy ngầm, vừa mở lên thì gọi lại được"); await until(() => calls().length === 3 && say);
    say(3); assert.equal(s.recall(), false, "đang hiện hộp hỏi thì để yên"); assert.equal(calls().length, 3); say(6); await assert.rejects(run, /rejected/); assert.ok(Date.now() - at < 5000); assert.equal(s.recall(), false);
    // Đường truyền từng đáp nhịp mà nay im: ngắt ngay để nối lại, không gọi vào chỗ chết.
    s.pongWait = 20; line.emit("connected"); ws.emit("pong"); await assert.rejects(s.phoneHistory(["12"], 100), /Request timed out/); assert.equal(cut, 1); assert.equal(calls().length, 3); s.stop();
  } finally { zca.Zalo.prototype.login = login; decoder.loadZProto = realLoad; }
});

test("Đường truyền kẹt lúc gọi: web tự nối lại rồi gọi tiếp, xong thì quét luôn; nút gọi lại đúng quyền, đúng bên", async t => {
  const w = await moWeb(t, { allow: [/Lấy tin cũ từ điện thoại lỗi/] }), z = w.zalo; w.sys.zalo.sleep = () => new Promise(r => setTimeout(r, 2)); z.joined = [{ id: "A", name: "Nhóm Đài Một", member_count: 5 }, { id: "E", name: "Nhóm Âu", member_count: 5 }]; await w.login(); await w.call("POST", "/admin/groups", { as: "ql", body: { ids: ["A"] } }); await w.call("POST", "/admin/eu/groups", { as: "auQL", body: { ids: ["E"] } });
  const url = "/admin/zalo/phone-sync"; z.phoneFails = ["Request timed out (cmd 590)"]; z.phoneMessages = [msg("A", order({ company: "Xưởng Cũ Trong Máy" }), 30)]; z.steps = ["silent"];
  let go; z.phoneWait = new Promise(r => { go = r; }); assert.equal((await w.call("POST", url, { as: "ql", body: { days: 3 } })).status, 202);
  assert.equal((await w.call("POST", `${url}/again`, { as: "cb" })).status, 403); assert.equal((await w.call("POST", `${url}/again`, { as: "auQL" })).status, 403); const p = (await w.call("POST", `${url}/again`, { as: "ql", body: {} })).data; assert.deepEqual([p.state, z.recalls], ["running", 1]);
  await w.call("POST", "/admin/eu/zalo/phone-sync/again", { as: "auQL", body: {} }); assert.equal(z.recalls, 1, "bên kia đang gọi thì bên này không chen vào"); go(); await w.sys.zalo.phonePromise;
  const end = (await w.call("GET", url, { as: "ql" })).data; assert.equal(end.state, "done", end.message); assert.match(end.message, /Đã lấy 1 tin mới/); await w.sys.scanner.promise; assert.equal((await w.call("GET", "/admin/orders?status=pending", { as: "ql" })).data.orders[0].company_name, "Xưởng Cũ Trong Máy");
  z.phoneFails = ["Request timed out", "Request timed out"]; await w.call("POST", url, { as: "ql", body: { days: 3 } }); await w.sys.zalo.phonePromise; assert.match((await w.call("GET", url, { as: "ql" })).data.message, /nối lại chưa được/); assert.deepEqual(z.phoneFails, [], "chỉ tự gọi lại một lần");
});
