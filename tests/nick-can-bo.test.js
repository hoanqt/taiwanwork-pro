/** Nick Zalo của từng cán bộ, web hai tab (server/zalo/owners.js). Mỗi cán bộ A, B có nick, nhóm riêng và một nhóm chung; nick, nhóm của ai mang dấu của người đó (NICKKIN_A, NHOMKIN_A). Tên, số tự đặt. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { idOf } = require("../server/zalo/nicks");
const { moWeb } = require("./mo-web");
const { FakeZalo, msg } = require("./zalo-gia");

const PASS = "mat-ma-thu-8642", ngu = ms => new Promise(r => setTimeout(r, ms)), ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
const doi = async (what, fn) => { for (let i = 0; i < 300; i++) { const v = await fn(); if (v) return v; await ngu(10); } throw new Error(`chờ quá lâu: ${what}`); };
const SIDES = {
  dai_loan: { at: "/admin", boss: "ql", other: "/admin/eu", n: 1, orders: "orders", scan: async w => { w.sys.scanner.start(null, { window: "new" }); await w.sys.scanner.promise; }, tin: k => `Công ty: Xưởng ${k}\nCông việc: đứng máy ép nhựa, đóng gói\nĐịa điểm: Đài Trung\nSố lượng: 3 nam\nĐộ tuổi: 20-40\nLương cơ bản: 30.900` },
  chau_au: { at: "/admin/eu", boss: "auQL", other: "/admin", n: 2, orders: "eu_orders", scan: async w => { w.sys.euIntake.scan(null); await w.sys.euIntake.promise; }, tin: k => `ĐƠN HÀNG HY LẠP\nChủ sử dụng: Trại ${k}\nCông việc: hái cà chua trong nhà kính\nSố lượng: 04 người\nĐộ tuổi: 20 - 50 tuổi\nLương cơ bản: 950 EUR/tháng` }
};

/** Super Admin nối sẵn nick chung z0. A, B là nhân viên tuyển dụng nên có sẵn quyền Tự nối nick Zalo; C bị Super Admin tắt quyền này. */
async function boot(t, side) {
  const w = await moWeb(t), S = SIDES[side]; Object.assign(w, S, { side }); ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { zalo_auto: false, eu_enabled: true } }));
  const nhom = (id, name, global_id) => ({ id, name, member_count: 9, global_id }), nick = (uid, name, tail, joined) => ({ account: { uid, name, phone_tail: tail }, joined });
  w.zalo.nicks = { z0: nick("z0", "NICKKIN_0", "100", [nhom("n1", "Nhóm Cũ", "c1")]), za: nick("za", "NICKKIN_A", "111", [nhom("a1", "NHOMKIN_A", "ca"), nhom("a2", "Nhóm Chung", "cc"), nhom("a3", "Nhóm Cũ", "c1")]), zb: nick("zb", "NICKKIN_B", "222", [nhom("b1", "NHOMKIN_B", "cb"), nhom("b2", "Nhóm Chung", "cc")]), zx: nick("zx", "NICKKIN_X", "999", [nhom("x1", "NHOMKIN_X", "cx")]) };
  for (const [i, k] of ["A", "B", "C"].entries()) {
    const phone = `09000007${S.n}${i}`; w.u[k] = ok(await w.call("POST", "/admin/users", { as: "sa", body: { name: `Người Thử ${k}`, phone, role: "recruiter", market: side, password: PASS } })).user; w.tk[k] = ok(await w.call("POST", "/auth/login", { body: { phone, password: PASS } })).token; ok(await w.call("POST", "/auth/password", { as: k, body: { current: PASS, next: `${PASS}x` } }));
  }
  w.grant = (k, on = true) => w.call("PATCH", `/admin/users/${w.u[k].id}`, { as: "sa", body: { grants: { "zalo.own": on } } }).then(ok); await w.grant("C", false);
  w.st = async as => ok(await w.call("GET", `${S.at}/zalo`, { as })); w.settle = async () => { await w.sys.zalo.checking; await ngu(5); await w.sys.zalo.checking; };
  w.qr = (as, uid) => { w.zalo.next = uid; return w.call("POST", "/admin/zalo/qr", { as }); };
  w.them = async (as, uid) => { ok(await w.qr(as, uid)); await doi(`nối ${uid}`, () => w.sys.zalo.hub.nicks().some(n => n.id === idOf(uid) && n.state === "connected")); await w.settle(); };
  w.nick = (uid, what, as) => w.call(what === "remove" ? "DELETE" : "POST", `/admin/zalo/nick/${idOf(uid)}${what === "remove" ? "" : `/${what}`}`, { as }); w.state = uid => (w.sys.zalo.hub.nicks().find(n => n.id === idOf(uid)) || {}).state;
  w.free = async as => ok(await w.call("GET", `${S.at}/groups/available?refresh=1`, { as })).groups; w.add = (as, ids, officer_id) => w.call("POST", `${S.at}/groups`, { as, body: { ids, officer_id } });
  w.groups = async as => ok(await w.call("GET", `${S.at}/groups`, { as })); w.group = async name => (await w.groups("sa")).groups.find(g => g.name === name); w.give = (uid, k, as = "sa") => w.call("PATCH", `/admin/zalo/nick/${idOf(uid)}`, { as, body: { officer_id: k ? w.u[k].id : "" } });
  w.says = (uid, m) => w.zalo.nicks[uid].session.h.onMessage(m); w.log = what => w.sys.db.all("SELECT user_name, action, target FROM audit_logs WHERE action LIKE ? ORDER BY id", `%${what}%`);
  await w.them("sa", "z0"); ok(await w.add(S.boss, ["n1"])); return w;
}

for (const side of Object.keys(SIDES)) {
  test(`${side === "dai_loan" ? "Đài Loan" : "Châu Âu"}: nhân viên tuyển dụng tự nối một nick của mình, không thấy và không đụng được nick của ai khác`, async t => {
    const w = await boot(t, side);
    for (const as of ["C", "xem", w.boss]) for (const r of [await w.qr(as, "zx"), await w.nick("z0", "lock", as), await w.nick("z0", "remove", as), await w.call("POST", "/admin/zalo/screen", { as }), await w.call("POST", "/admin/zalo/qr/cancel", { as })]) assert.equal(r.status, 403, `${as} chưa được cấp quyền`);
    assert.ok(!w.sys.zalo.hub.nicks().some(n => n.id === idOf("zx")));

    // A đang chờ quét: A có mã, không ai khác thấy mã hay 6 số, không ai chen vào được lượt này.
    w.zalo.autoLogin = false; let v = ok(await w.qr("A", "za")); assert.equal(v.adding.state === "waiting_qr" || v.adding.state === "connecting", true); v = await doi("có mã", async () => { const s = await w.st("A"); return s.adding && s.adding.qr && s; }); assert.match(v.screen.code, /^\d{6}$/);
    for (const as of ["sa", "B"]) { const s = await w.st(as); assert.equal(s.adding.state, "other", as); assert.equal(s.adding.qr, null); assert.equal(s.screen, null); assert.ok(!JSON.stringify(s).includes(v.screen.code)); } assert.equal((await w.st("C")).adding, null);
    for (const as of ["sa", "B"]) assert.equal((await w.qr(as, "zb")).data.code, "NICK_BUSY", as); ok(await w.call("POST", "/admin/zalo/screen", { as: "B" })); ok(await w.call("POST", "/admin/zalo/qr/cancel", { as: "B" })); assert.equal((await w.st("A")).screen.code, v.screen.code, "B không hủy, không đổi số của A được");
    assert.equal((await w.call("POST", "/admin/zalo/pasted", { as: "A", body: { session: "x" } })).status, 403, "dán phiên vẫn chỉ Super Admin");
    w.zalo.autoLogin = true; w.zalo.next = "za"; w.zalo.finish(); await doi("A nối xong", () => w.state("za") === "connected"); await w.settle();

    // A chỉ thấy nick của mình; B chưa có nick nào; quản lý và Super Admin thấy như trước.
    v = await w.st("A"); assert.deepEqual(v.nicks.map(n => [n.name, n.mine, n.held]), [["NICKKIN_A", true, false]]); assert.equal(v.others, 1); assert.doesNotMatch(JSON.stringify(v), /NICKKIN_0/); v = await w.st("B"); assert.deepEqual([v.nicks, v.account, v.state, v.others], [[], null, "connected", 2]); assert.doesNotMatch(JSON.stringify(v), /NICKKIN/);
    v = await w.st("sa"); assert.deepEqual(v.nicks.map(n => [n.name, n.owner && n.owner.name]), [["NICKKIN_0", null], ["NICKKIN_A", "Người Thử A"]]); assert.deepEqual((await w.st(w.boss)).nicks.map(n => n.name), ["NICKKIN_0", "NICKKIN_A"]); assert.ok(!("owner" in (await w.st(w.boss)).nicks[0]));
    assert.deepEqual(w.log("Thêm nick").map(l => [l.user_name, l.target]), [["Giám Đốc Thử", "NICKKIN_0"], ["Người Thử A", "NICKKIN_A"]]);

    // Một người một nick; không quét lại được nick của người khác để thành của mình.
    ok(await w.qr("A", "zx")); v = await doi("bị từ chối", async () => { const s = await w.st("A"); return s.adding && s.adding.state === "error" && s; }); assert.match(v.adding.message, /Mỗi người nối một nick/); assert.equal(w.state("zx"), undefined);
    ok(await w.qr("B", "z0")); v = await doi("bị từ chối", async () => { const s = await w.st("B"); return s.adding && s.adding.state === "error" && s; }); assert.match(v.adding.message, /không phải nick của anh\/chị/); assert.doesNotMatch(v.adding.message, /NICKKIN/); assert.equal(w.state("z0"), "connected"); assert.equal(w.sys.nickOwners.ownerOf(idOf("z0")), null);
    for (const uid of ["z0", "za"]) for (const what of ["lock", "unlock", "reconnect", "remove"]) assert.equal((await w.nick(uid, what, "B")).status, 404, `B ${what} ${uid}`); assert.deepEqual([w.state("z0"), w.state("za")], ["connected", "connected"]);

    // Nick của mình thì tự khóa, tự mở; Super Admin khóa thì chủ nick không tự mở, quét lại hay loại bỏ được.
    ok(await w.nick("za", "lock", "A")); assert.equal((await w.st("A")).nicks[0].state, "locked"); assert.equal((await w.st("A")).nicks[0].held, false); ok(await w.nick("za", "unlock", "A")); await doi("mở lại", () => w.state("za") === "connected");
    ok(await w.nick("za", "lock", "sa")); v = await w.st("A"); assert.deepEqual([v.nicks[0].state, v.nicks[0].held], ["locked", true]); for (const what of ["unlock", "reconnect", "remove"]) assert.equal((await w.nick("za", what, "A")).data.code, "NICK_HELD", what); assert.equal((await w.qr("A", "za")).data.code, "NICK_HELD"); assert.equal(w.state("za"), "locked");
    ok(await w.nick("za", "unlock", "sa")); await doi("mở lại", () => w.state("za") === "connected"); assert.equal((await w.st("A")).nicks[0].held, false); await w.settle();

    // Loại bỏ nick cũ thì nối được nick khác. Tắt quyền thì thôi, nick vẫn chạy cho Super Admin quản lý.
    ok(await w.nick("za", "remove", "A")); assert.equal(w.sys.db.get("SELECT COUNT(*) n FROM nick_owners WHERE user_id<>''").n, 0); await w.them("A", "zx"); assert.deepEqual((await w.st("A")).nicks.map(n => n.name), ["NICKKIN_X"]);
    await w.grant("A", false); assert.equal((await w.nick("zx", "lock", "A")).status, 403); assert.equal((await w.free("sa")).some(g => g.name === "NHOMKIN_X"), true); assert.equal((await w.call("GET", `${w.at}/groups/available`, { as: "A" })).status, 403); assert.equal(w.state("zx"), "connected");
  });

  test(`${side === "dai_loan" ? "Đài Loan" : "Châu Âu"}: tự thêm nhóm của mình; nhóm hai người cùng có thì một nick đọc, một đơn, người thêm trước phụ trách`, async t => {
    const w = await boot(t, side); assert.equal((await w.call("GET", `${w.at}/groups/available`, { as: "A" })).data.code, "NO_OWN_NICK"); assert.equal((await w.call("GET", `${w.at}/groups/available`, { as: "C" })).status, 403); await w.them("A", "za"); await w.them("B", "zb");
    let list = await w.free("A"); assert.deepEqual(list.map(g => [g.name, g.why]), [["Nhóm Chung", ""], ["Nhóm Cũ", "ask"], ["NHOMKIN_A", ""]]); assert.doesNotMatch(JSON.stringify(list), /NICKKIN|NHOMKIN_B/); const id = (l, name) => l.find(g => g.name === name).id;
    // Nhóm đang có trong web mà chưa giao ai: không tự nhận được, vì nhận nhóm là nhận luôn đơn cũ của nhóm.
    assert.equal((await w.add("A", [id(list, "Nhóm Cũ")])).data.code, "GROUP_TAKEN"); assert.equal((await w.group("Nhóm Cũ")).officer_id, null); for (const bad of [["b1"], ["x1"], [], "a1"]) assert.equal((await w.add("A", bad)).status, 400, JSON.stringify(bad));
    ok(await w.add("A", [id(list, "NHOMKIN_A"), id(list, "Nhóm Chung")], w.u.B.id)); for (const n of ["NHOMKIN_A", "Nhóm Chung"]) assert.equal((await w.group(n)).officer_id, w.u.A.id, "luôn là của người thêm, dù gửi tên ai");
    assert.deepEqual((await w.free("A")).map(g => g.why), ["mine", "ask", "mine"]); assert.equal(ok(await w.add("A", [id(list, "NHOMKIN_A")])).added, 0);

    // B thêm sau: được báo nhóm đã có cán bộ khác, không nói ai. Super Admin thấy cả hai.
    list = await w.free("B"); assert.deepEqual(list.map(g => [g.name, g.why]), [["Nhóm Chung", "other"], ["NHOMKIN_B", ""]]); assert.doesNotMatch(JSON.stringify(list), /Người Thử|_A/); let r = await w.add("B", [id(list, "Nhóm Chung")]); assert.equal(r.data.code, "GROUP_TAKEN"); assert.match(r.data.error, /cán bộ khác/); assert.doesNotMatch(JSON.stringify(r.data), /Người Thử A/);
    ok(await w.add("B", [id(list, "NHOMKIN_B")])); assert.deepEqual((await w.group("Nhóm Chung")).also, ["Người Thử B"]); assert.deepEqual((await w.group("NHOMKIN_A")).also, []); assert.ok(!("also" in (await w.groups("B")).groups[0]));

    // Cả hai nick cùng nghe tin của nhóm chung: ra một đơn, thuộc A.
    const m = msg("a2", w.tin("Chung"), 0); w.says("za", m); w.says("zb", { ...m, group_id: "b2", msg_id: `${m.msg_id}b` }); w.says("zb", msg("b1", w.tin("Riêng Bê").replace(/hái cà chua trong nhà kính/, "vắt sữa bò").replace(/ép nhựa, đóng gói/, "tiện CNC").replace("Đài Trung", "Cao Hùng"), 0)); await w.scan(w);
    const all = w.sys.db.all(`SELECT id, group_id FROM ${w.orders}`); assert.equal(all.length, 2); const chung = all.find(o => o.group_id === "a2"), rieng = all.find(o => o.group_id === "b1"); assert.ok(chung && rieng); const own = o => w.sys.lock.owner(side, w.sys.db.get(`SELECT * FROM ${w.orders} WHERE id=?`, o.id)); assert.deepEqual([own(chung), own(rieng)], [w.u.A.id, w.u.B.id]);

    // Nhóm của mình thì tạm dừng, lấy trở lại được; đổi người, gỡ nhóm, đụng nhóm người khác thì không.
    const patch = (as, g, body) => w.call("PATCH", `${w.at}/groups/${g}`, { as, body }); let g = (await w.groups("A")).groups; assert.deepEqual(g.filter(x => x.own).map(x => x.name).sort(), ["NHOMKIN_A", "Nhóm Chung"]);
    ok(await patch("A", "a1", { status: "paused" })); assert.equal((await w.group("NHOMKIN_A")).status, "paused"); ok(await patch("A", "a1", { status: "active" })); assert.equal((await patch("A", "a1", { officer_id: w.u.B.id })).status, 403); assert.equal((await patch("A", "a1", { supplier: "cong_ty" })).status, 403); assert.equal((await patch("A", "b1", { status: "paused" })).status, 404); assert.equal((await patch("A", "n1", { status: "paused" })).status, 404); assert.equal((await patch("C", "a1", { status: "paused" })).status, 403); assert.equal((await w.call("DELETE", `${w.at}/groups/a1`, { as: "A" })).status, 403);
    assert.equal(ok(await w.call("GET", `${w.other}/groups/available`, { as: "A" })).groups.find(x => x.id === "a1").why, "side", "sang bên kia thì nhóm đã thêm ở bên này hiện là đã thêm"); const qua = await w.call("POST", `${w.other}/groups`, { as: "A", body: { ids: ["a1"] } }); assert.ok(qua.status >= 400 || qua.data.added === 0, "một nhóm chỉ thuộc một bên"); assert.equal((await w.group("NHOMKIN_A")).officer_id, w.u.A.id);

    // Bật khóa nguồn: A thấy nhóm của mình, không thấy tên nhóm và nick của B. Quản lý chưa được cấp Xem nguồn cũng không thấy tên nick.
    ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { source_lock: true } })); g = await w.groups("A"); assert.deepEqual(g.groups.map(x => x.name).sort(), ["NHOMKIN_A", "Nhóm Chung"]); for (const as of ["A", "B", "C", w.boss]) { const mine = as === "A" || as === "B" ? as : "-", s = JSON.stringify([(await w.st(as)), (await w.groups(as))]); for (const k of ["A", "B", "0"]) if (k !== mine) assert.doesNotMatch(s, new RegExp(`NICKKIN_${k}`), `${as} thấy nick ${k}`); }
    assert.match(JSON.stringify(await w.st("sa")), /NICKKIN_A.*NICKKIN_B/); assert.equal((await w.free("A")).length, 3, "bật khóa vẫn tự thêm nhóm của mình được"); assert.equal((await w.call("GET", `${w.at}/groups/available`, { as: w.boss })).status, 403);

    // Bên kia không biết nhóm này là của bên này: chỉ thấy là không thêm được, không hiện tên trong danh sách.
    const peer = side === "dai_loan" ? "au" : "cb"; w.u.P = w.u[peer]; w.tk.P = w.tk[peer]; ok(await w.call("PATCH", `/admin/users/${w.u.P.id}`, { as: "sa", body: { grants: { "zalo.own": true } } })); w.zalo.nicks.zp = { account: { uid: "zp", name: "NICKKIN_P", phone_tail: "555" }, joined: [{ id: "p1", name: "Nhóm Chung", member_count: 9, global_id: "cc" }, { id: "p2", name: "Nhóm Bên Kia", member_count: 9, global_id: "cp" }] };
    await w.them("P", "zp"); r = ok(await w.call("GET", `${w.other}/groups/available?refresh=1`, { as: "P" })); assert.deepEqual(r.groups.map(x => x.name), ["Nhóm Bên Kia"]); r = await w.call("POST", `${w.other}/groups`, { as: "P", body: { ids: ["p1"] } }); assert.equal(r.status, 400); assert.doesNotMatch(r.data.error, /Nhóm Chung/); ok(await w.call("POST", `${w.other}/groups`, { as: "P", body: { ids: ["p2"] } }));
  });

  test(`${side === "dai_loan" ? "Đài Loan" : "Châu Âu"}: Super Admin giao nick, giao luôn nhóm chưa có chủ; khóa tài khoản thì nick khóa theo, nhóm và đơn chờ giao lại`, async t => {
    const w = await boot(t, side), hold = async k => ok(await w.call("GET", `/admin/users/${w.u[k].id}/holdings`, { as: "sa" })), orphans = async () => ok(await w.call("GET", "/admin/orphans", { as: "sa" })).sides.find(s => s.side === side);
    for (const as of ["A", "C", w.boss]) { assert.equal((await w.give("z0", "A", as)).status, 403, as); assert.equal((await w.call("GET", `/admin/users/${w.u.A.id}/holdings`, { as })).status, 403); }
    w.says("z0", msg("n1", w.tin("Cũ"), 0)); await w.scan(w); const o = w.sys.db.get(`SELECT id FROM ${w.orders}`).id, row = () => w.sys.db.get(`SELECT * FROM ${w.orders} WHERE id=?`, o);
    // Giao nick chỉ gợi ý nhóm chưa có chủ, chưa giao gì khi Super Admin chưa bấm.
    let r = ok(await w.give("z0", "C")); assert.deepEqual(r.free, [{ side, groups: [{ id: "n1", name: "Nhóm Cũ" }] }]); assert.equal((await w.group("Nhóm Cũ")).officer_id, null); assert.equal((await w.st("sa")).nicks[0].owner.name, "Người Thử C"); assert.equal((await w.st("C")).nicks[0].mine, true); assert.equal((await w.nick("z0", "lock", "C")).status, 403, "giữ nick mà chưa có quyền thì chỉ xem");
    ok(await w.call("POST", "/admin/orphans", { as: "sa", body: { side, officer_id: w.u.C.id, groups: ["n1"] } })); assert.deepEqual(ok(await w.give("z0", "C")).free, []); assert.equal(w.sys.lock.owner(side, row()), w.u.C.id); assert.deepEqual(w.log("Đổi người giữ nick").map(l => l.target), ["NICKKIN_0"]);
    assert.equal((await w.give("khong-co", "C")).status, 404); assert.equal((await w.call("PATCH", `/admin/zalo/nick/${idOf("z0")}`, { as: "sa", body: { officer_id: "la" } })).status, 400);

    // Một đơn giao thẳng tên C, để biết đơn đó cũng theo nhóm sang người mới.
    w.sys.db.run(`UPDATE ${w.orders} SET officer_id=? WHERE id=?`, w.u.C.id, o); assert.deepEqual(await hold("C"), { nicks: [{ name: "NICKKIN_0", locked: false }], sides: [{ side, groups: 1, orders: 1 }] }); assert.deepEqual(await hold("B"), { nicks: [], sides: [] });
    const lockUser = (k, status) => w.call("PATCH", `/admin/users/${w.u[k].id}`, { as: "sa", body: { status } }).then(ok); await lockUser("C", "locked"); assert.equal(w.state("z0"), "locked"); assert.deepEqual(w.log("Khóa nick").map(l => [l.user_name, l.target]), [["Giám Đốc Thử", "NICKKIN_0"]]);
    let s = await orphans(); assert.equal(s.total, 1); assert.deepEqual(s.groups.map(g => [g.id, g.orders, g.was]), [["n1", 1, "Người Thử C"]]); assert.equal(row().officer_id, w.u.C.id, "chưa giao lại thì chưa đổi gì"); assert.equal(w.sys.db.get(`SELECT COUNT(*) n FROM ${w.orders}`).n, 1); assert.equal((await w.give("z0", "C")).status, 400, "không giao nick cho tài khoản đang khóa"); assert.equal((await w.st("sa")).nicks[0].owner.gone, true);

    // Super Admin mở lại nick để nhóm tiếp tục có đơn: web không khóa lại lần nữa.
    ok(await w.nick("z0", "unlock", "sa")); await doi("nick chạy lại", () => w.state("z0") === "connected"); await w.sys.nickOwners.follow(); await w.settle(); assert.equal(w.state("z0"), "connected");
    r = ok(await w.call("POST", "/admin/orphans", { as: "sa", body: { side, officer_id: w.u.B.id, groups: ["n1"] } })); assert.equal(r.side.total, 0); assert.equal(row().officer_id, w.u.B.id); assert.equal((await w.group("Nhóm Cũ")).officer_id, w.u.B.id); s = await orphans(); assert.deepEqual([s.total, s.groups], [0, []]);
    // Mở lại tài khoản: nick vẫn của người đó, lần khóa sau lại khóa nick theo.
    await lockUser("C", "active"); assert.equal(w.state("z0"), "connected"); await lockUser("C", "locked"); assert.equal(w.state("z0"), "locked"); await lockUser("C", "active"); assert.equal(w.state("z0"), "locked", "mở tài khoản không tự mở nick");
    ok(await w.give("z0", "")); assert.equal(w.sys.nickOwners.ownerOf(idOf("z0")), null);
  });
}

test("Quyền Tự nối nick Zalo bật sẵn với nhân viên tuyển dụng, tắt được từng người, tắt sẵn với vai trò khác; người vừa có quyền này vừa là quản lý thì thêm nhóm qua mọi nick như cũ", async t => {
  const w = await boot(t, "dai_loan"); const me = ok(await w.call("GET", "/auth/me", { as: "C" })).user; assert.ok(!me.permissions.includes("zalo.own")); for (const k of ["A", "cb"]) assert.ok(ok(await w.call("GET", "/auth/me", { as: k })).user.permissions.includes("zalo.own"), k); assert.ok(!ok(await w.call("GET", "/auth/me", { as: "ql" })).user.permissions.includes("zalo.own"));
  ok(await w.call("PATCH", `/admin/users/${w.u.ql.id}`, { as: "sa", body: { grants: { "zalo.own": true } } })); const l = await w.free("ql"); assert.deepEqual(l.map(g => [g.name, g.added, g.nicks]), [["Nhóm Cũ", true, ["NICKKIN_0"]]]); assert.deepEqual((await w.st("ql")).nicks.map(n => [n.name, !!n.mine]), [["NICKKIN_0", false]]); assert.equal((await w.nick("z0", "lock", "ql")).status, 404, "quản lý vẫn không đụng được nick của người khác");
  await w.them("ql", "zx"); assert.deepEqual((await w.free("ql")).map(g => g.name), ["Nhóm Cũ", "NHOMKIN_X"]); ok(await w.add("ql", ["x1"], w.u.C.id)); assert.equal((await w.group("NHOMKIN_X")).officer_id, w.u.C.id);
  // Đổi vai trò thì quyền riêng về mặc định, như mọi quyền riêng khác.
  ok(await w.call("PATCH", `/admin/users/${w.u.A.id}`, { as: "sa", body: { role: "viewer" } })); assert.equal((await w.qr("A", "za")).status, 403);
});

test("Web chính không có phần nick của cán bộ: không bảng chủ nick, không đường dẫn, nick chỉ Super Admin quản lý như trước", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-nick-")), zalo = new FakeZalo(), sys = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: zalo, model: null, env: {}, log: () => {}, zaloOptions: { pageDelayMs: 0, retryMs: [20] } }), server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const call = async (method, url, token, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
  const sa = (await call("POST", "/auth/setup", "", { code: sys.setup.code, name: "Giám Đốc Thử", phone: "0900000001", password: PASS })).data.token; ok(await call("POST", "/admin/users", sa, { name: "Quản Lý", phone: "0900000602", role: "manager", password: PASS, grants: { "zalo.own": true } })); const ql = (await call("POST", "/auth/login", "", { phone: "0900000602", password: PASS })).data.token; await call("POST", "/auth/password", ql, { current: PASS, next: `${PASS}x` });
  assert.equal(sys.nickOwners, null); assert.equal(sys.zalo.owners, null); assert.equal((await call("POST", "/admin/zalo/qr", ql)).status, 403); ok(await call("POST", "/admin/zalo/qr", sa)); await doi("nối", () => sys.zalo.connected); const v = ok(await call("GET", "/admin/zalo", sa)), id = v.nicks[0].id;
  assert.ok(!("owner" in v.nicks[0]) && !("mine" in v.nicks[0]) && !("others" in v)); assert.equal(ok(await call("GET", "/admin/zalo", ql)).nicks[0].name, "Zalo Phụ Thử"); assert.equal((await call("PATCH", `/admin/zalo/nick/${id}`, sa, { officer_id: "" })).status, 404); assert.equal((await call("GET", `/admin/users/x/holdings`, sa)).status, 404);
  for (const what of ["lock", "unlock", "reconnect"]) assert.equal((await call("POST", `/admin/zalo/nick/${id}/${what}`, ql)).status, 403, what); assert.equal((await call("DELETE", `/admin/zalo/nick/${id}`, ql)).status, 403); ok(await call("POST", `/admin/zalo/nick/${id}/lock`, sa)); assert.equal(sys.db.get("SELECT COUNT(*) n FROM nick_owners").n, 0);
});

test("Phần nick của cán bộ chỉ nằm ở web hai tab, khung Zalo chung vẫn chạy khi không có tệp đó", () => {
  const dir = d => path.join(__dirname, "..", d), read = (d, f) => fs.readFileSync(path.join(dir(d), f), "utf8"), html = read("public-hai-ben", "admin.html");
  assert.ok(!fs.existsSync(path.join(dir("public"), "nick-can-bo.js"))); assert.doesNotMatch(read("public", "admin.html"), /nick-can-bo/); assert.ok(html.indexOf("nick-can-bo.js") > 0 && html.indexOf("nick-can-bo.js") < html.indexOf("admin.js\"></script>")); assert.match(read("public", "admin.js"), /T\.NC = window\.TWNickCanBo \? /);
  assert.doesNotMatch(read("public", "nhom-zalo.js").replaceAll("T.NC ? T.NC.line(n, ", "").replaceAll("T.NC && can ? T.NC.acts(", "").replace(/\(T\.NC, web chính không có\)/, ""), /T\.NC/, "chỗ nào dùng T.NC cũng phải tính lúc không có");
});
