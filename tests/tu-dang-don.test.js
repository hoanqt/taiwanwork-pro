/**
 * Nhân viên tuyển dụng tự nối Zalo, tự thêm nhóm, đơn đủ thông tin tự lên web không chờ ai duyệt; đơn giống đơn đang đăng thì web không tự đăng, người đó tự chọn liên hệ hay đăng đơn của mình,
 * đơn cũ luôn giữ nguyên (chủ dự án yêu cầu 16:36, 16:40 ngày 01/01/2027). Chỉ web hai tab. Tên, số tự đặt.
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { permissionsOf } = require("../server/permissions");
const { idOf } = require("../server/zalo/nicks");
const { moWeb } = require("./mo-web");
const { docx } = require("./tep-mau");
const { FakeZalo, msg } = require("./zalo-gia");

const PASS = "mat-ma-thu-8642", ngu = ms => new Promise(r => setTimeout(r, ms)), ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
const doi = async (what, fn) => { for (let i = 0; i < 300; i++) { const v = await fn(); if (v) return v; await ngu(10); } throw new Error(`chờ quá lâu: ${what}`); };
const SIDES = {
  dai_loan: { ten: "Đài Loan", at: "/admin", pub: "/public/orders", n: 1, orders: "orders", scan: async w => { w.sys.scanner.start(null, { window: "new" }); await w.sys.scanner.promise; }, tin: (k, more = "") => `Công ty: Xưởng ${k}\nCông việc: ${k === "Sen" ? "đứng máy ép nhựa, đóng gói" : k === "Cúc" ? "tiện CNC, mài khuôn" : "đóng hộp bánh, xếp thùng"}\nĐịa điểm: ${k === "Sen" ? "Đài Trung" : k === "Cúc" ? "Cao Hùng" : "Đào Viên"}\nSố lượng: ${k === "Sen" ? 3 : k === "Cúc" ? 7 : 12} nam\nĐộ tuổi: 20-40\nLương cơ bản: 30.900${more}`, thieu: "Cần gấp 5 nam làm xưởng gỗ, lương cao, ai đi nhắn em" },
  chau_au: { ten: "Châu Âu", at: "/admin/eu", pub: "/public/eu/orders", n: 2, orders: "eu_orders", scan: async w => { w.sys.euIntake.scan(null); await w.sys.euIntake.promise; }, tin: (k, more = "") => `ĐƠN HÀNG ${k === "Sen" ? "HY LẠP" : k === "Cúc" ? "BA LAN" : "ĐỨC"}\nChủ sử dụng: Trại ${k}\nCông việc: ${k === "Sen" ? "hái cà chua trong nhà kính" : k === "Cúc" ? "đóng gói thịt" : "phụ bếp nhà hàng"}\nSố lượng: ${k === "Sen" ? "04" : k === "Cúc" ? "10" : "15"} người\nĐộ tuổi: 20 - 50 tuổi\nLương cơ bản: 950 EUR/tháng${more}`, thieu: "ĐƠN HÀNG\nCông việc: hái nho\nLương: thỏa thuận" }
};

/** A, B là nhân viên tuyển dụng, mỗi người tự nối nick và thêm nhóm của mình. Nhóm Cũ của nick z0 chưa giao ai. Công tắc Tự động đăng chung đang tắt. */
async function boot(t, side) {
  const pushed = [], w = await moWeb(t), S = SIDES[side]; Object.assign(w, S, { side, pushed }); ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { zalo_auto: false, auto_publish: false, eu_enabled: true } }));
  const tell = w.sys.push.tell.bind(w.sys.push); w.sys.push.tell = (ids, k, ...x) => { pushed.push([k, ...ids]); return tell(ids, k, ...x); };
  const nhom = (id, name) => ({ id, name, member_count: 9, global_id: `c${id}` }), nick = (uid, name, tail, joined) => ({ account: { uid, name, phone_tail: tail }, joined });
  w.zalo.nicks = { z0: nick("z0", "Nick Chung", "100", [nhom("n1", "Nhóm Cũ")]), za: nick("za", "Nick A", "111", [nhom("a1", "Nhóm Của A")]), zb: nick("zb", "Nick B", "222", [nhom("b1", "Nhóm Của B")]) };
  const noi = async (as, uid) => { w.zalo.next = uid; ok(await w.call("POST", "/admin/zalo/qr", { as })); await doi(`nối ${uid}`, () => w.sys.zalo.hub.nicks().some(n => n.id === idOf(uid) && n.state === "connected")); await w.sys.zalo.checking; await ngu(5); };
  for (const [i, k] of ["A", "B"].entries()) {
    const phone = `09000008${S.n}${i}`; w.u[k] = ok(await w.call("POST", "/admin/users", { as: "sa", body: { name: `Người Thử ${k}`, phone, role: "recruiter", market: side, password: PASS } })).user; w.tk[k] = ok(await w.call("POST", "/auth/login", { body: { phone, password: PASS } })).token; ok(await w.call("POST", "/auth/password", { as: k, body: { current: PASS, next: `${PASS}x` } }));
  }
  await noi("sa", "z0"); ok(await w.call("POST", `${S.at}/groups`, { as: "sa", body: { ids: ["n1"] } }));
  for (const [k, uid, g] of [["A", "za", "a1"], ["B", "zb", "b1"]]) { await noi(k, uid); assert.equal(ok(await w.call("POST", `${S.at}/groups`, { as: k, body: { ids: [g] } })).added, 1); }
  w.nhan = async (group, text, gio = 0) => { const uid = { n1: "z0", a1: "za", b1: "zb" }[group]; w.zalo.nicks[uid].session.h.onMessage(msg(group, text, gio)); await S.scan(w); };
  w.rows = () => w.sys.db.all(`SELECT * FROM ${S.orders} ORDER BY id`); w.row = id => w.sys.db.get(`SELECT * FROM ${S.orders} WHERE id=?`, id); w.last = () => w.rows().at(-1);
  w.guest = async () => ok(await w.call("GET", S.pub)).orders; w.twins = async as => ok(await w.call("GET", `${S.at}/duplicates?all=1`, { as })).items; w.post = (as, id, body = {}) => w.call("POST", `${S.at}/orders/${id}/publish`, { as, body });
  w.decide = (as, key, action) => w.call("POST", `${S.at}/duplicates/${key}`, { as, body: { action } }); return w;
}

for (const side of Object.keys(SIDES)) {
  const NAME = SIDES[side].ten;
  test(`${NAME}: đơn đủ thông tin trong nhóm của nhân viên tự lên web; đơn thiếu, đơn của nhóm chưa giao, đơn từ tệp thì chờ; tự đăng được đơn của mình, không đăng được đơn người khác`, async t => {
    const w = await boot(t, side); assert.deepEqual(ok(await w.call("GET", `${w.at}/groups`, { as: "sa" })).groups.map(g => [g.name, g.auto_post]).sort(), [["Nhóm Cũ", false], ["Nhóm Của A", true], ["Nhóm Của B", true]]);
    await w.nhan("a1", w.tin("Sen")); const a = w.last(); assert.equal(a.status, "published", "đủ thông tin thì lên web luôn dù Tự động đăng chung đang tắt"); assert.equal(a.published_by, "Tự động đăng"); let g = await w.guest(); assert.equal(g.length, 1); assert.equal(g[0].officer.name, "Người Thử A", "khách liên hệ đúng người");
    await w.nhan("n1", w.tin("Cúc")); const cu = w.last(); assert.equal(cu.status, "pending", "nhóm chưa giao ai thì vẫn chờ duyệt"); await w.nhan("a1", w.thieu); const th = w.rows().length > 2 ? w.last() : null; if (th) assert.equal(th.status, "pending", "thiếu thông tin thì chờ");

    // Đơn từ tệp của mình: chờ chính mình xem rồi bấm Đăng, không cần ai duyệt.
    ok(await w.send("B", "don.docx", docx(w.tin("Mai")), w.at)); await doi("đọc tệp", () => w.rows().some(o => o.source !== "zalo")); const tep = w.rows().find(o => o.source !== "zalo"); assert.equal(tep.status, "pending", "đơn đọc từ tệp không tự lên web");
    const view = async as => ok(await w.call("GET", `${w.at}/orders/${tep.id}`, { as })).order; assert.equal((await view("B")).can_post, true); assert.ok(!(await view("A")).can_post); assert.equal((await w.post("A", tep.id)).status, 403, "không đăng được đơn của người khác"); assert.equal((await w.post("A", cu.id)).status, 403, "không tự nhận rồi đăng đơn chưa giao");
    assert.equal(ok(await w.call("POST", `${w.at}/orders/bulk`, { as: "A", body: { ids: [tep.id, cu.id], action: "publish" } })).ok, 0); ok(await w.post("B", tep.id)); assert.deepEqual([w.row(tep.id).status, w.row(tep.id).officer_id], ["published", w.u.B.id]);
    const mine = ok(await w.call("GET", `${w.at}/orders?status=published&officer=mine`, { as: "A" })); assert.deepEqual(mine.ids, [a.id], "lọc đơn của tôi");
    // Nhập tay cũng vậy: đăng được khi người phụ trách là chính mình.
    const hand = side === "dai_loan" ? { title: "Đóng gói bánh", company_name: "Xưởng Tay", industry: "Công xưởng", region: "Đài Bắc", county: "Tân Bắc", total_slots: 9, base_salary_ntd: 33000 } : { title: "Hái nho", country: "Pháp", industry: "Nông nghiệp", jobs_text: "Hái nho", total_slots: 9, salary_min: 1500, currency: "EUR" };
    assert.equal((await w.call("POST", `${w.at}/orders`, { as: "A", body: { ...hand, officer_id: w.u.B.id, publish: true } })).status, 403); const r = await w.call("POST", `${w.at}/orders`, { as: "A", body: { ...hand, publish: true } }); assert.equal(ok(r).order.status, "published"); assert.equal(r.data.order.officer_id, w.u.A.id);

    // Tắt công tắc chung của phần này: đơn vào chờ duyệt, người đó vẫn tự bấm Đăng được. Super Admin tắt quyền riêng của một người thì người đó không đăng được nữa.
    ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { staff_auto_publish: false } })); await w.nhan("b1", w.tin("Cúc", "\nGhi chú: phòng hai người").replace(/Cúc/g, "Lan").replace(/7 nam|10 người/, "21 người").replace("Cao Hùng", "Đài Nam").replace("BA LAN", "RUMANI")); const lan = w.last(); assert.equal(lan.status, "pending"); assert.equal(lan.group_id, "b1");
    ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { staff_auto_publish: true } })); ok(await w.call("PATCH", `/admin/users/${w.u.B.id}`, { as: "sa", body: { grants: { "orders.publish_own": false } } })); assert.equal((await w.post("B", lan.id)).status, 403); assert.equal(ok(await w.call("GET", `${w.at}/groups`, { as: "sa" })).groups.find(x => x.id === "b1").auto_post, false);
    ok(await w.call("PATCH", `/admin/users/${w.u.B.id}`, { as: "sa", body: { grants: { "orders.publish_own": true } } })); ok(await w.post("B", lan.id, { compared: true })); assert.equal(w.row(lan.id).officer_id, w.u.B.id, "đăng đơn của nhóm mình thì đứng tên mình");
    // Tắt quyền nền thì quyền tự đăng phải tắt theo.
    ok(await w.call("PATCH", `/admin/users/${w.u.B.id}`, { as: "sa", body: { grants: { "orders.edit_unpublished": false, "orders.edit_own": false, "orders.publish_own": false } } })); assert.ok(!ok(await w.call("GET", "/auth/me", { as: "B" })).user.permissions.includes("orders.publish_own"));
  });

  test(`${NAME}: đơn giống đơn đang đăng thì web không tự đăng; nhân viên thấy giống bao nhiêu, ai phụ trách, liên hệ được, tự chọn đăng hay bỏ; đơn cũ giữ nguyên`, async t => {
    const w = await boot(t, side); await w.nhan("a1", w.tin("Sen")); const a = w.last(); assert.equal(a.status, "published");
    // Bật cả Tự động đăng chung lẫn khóa nguồn: đơn giống vẫn không tự lên web.
    ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { auto_publish: true, source_lock: true } })); await w.nhan("b1", w.tin("Sen")); await w.nhan("b1", w.tin("Sen").replace(/3 nam|04 người/, x => (x[0] === "3" ? "4 nam" : "05 người"))); assert.equal((await w.guest()).length, 1, "web không tự đăng đơn giống");
    assert.deepEqual(w.pushed.filter(x => x[0] === "twin_new"), [["twin_new", w.u.B.id], ["twin_new", w.u.B.id]], "báo cho người có đơn mới, mỗi lần lấy đơn một câu");
    const list = await w.twins("B"); assert.equal(list.length, 2); for (const p of list) { assert.equal(p.can, true); assert.ok(p.score >= 85 && p.score <= 100); assert.equal(p.old.officer_name, "Người Thử A", "biết ai phụ trách đơn đang đăng"); assert.equal(p.old.mine, false); assert.doesNotMatch(JSON.stringify(p), /Nhóm Của A/, "khóa nguồn vẫn che nhóm của A"); }
    assert.ok((await w.twins("A")).every(p => p.can === false && p.old.mine), "A chỉ được biết, không quyết thay B"); for (const p of list) assert.equal((await w.decide("A", p.key, "keep")).status, 403);

    // Liên hệ: chỉ đưa tên và số của người phụ trách, có ghi nhật ký. Người xem không có quyền đăng thì không lấy được.
    const c = ok(await w.call("GET", `${w.at}/orders/${a.id}/contact`, { as: "B" })); assert.deepEqual([c.name, c.phone, c.me], ["Người Thử A", `+84${w.u.A.phone.replace(/^\+?84|^0/, "")}`, false].map((v, i) => (i === 1 ? c.phone : v))); assert.ok(c.phone.endsWith(w.u.A.phone.slice(-9))); assert.ok(w.sys.db.get("SELECT 1 x FROM audit_logs WHERE action='Xem số liên hệ người phụ trách đơn' AND user_name='Người Thử B'"));
    assert.equal((await w.call("GET", `${w.at}/orders/${a.id}/contact`, { as: "xem" })).status, 403); assert.equal((await w.call("GET", `${w.at}/orders/99999/contact`, { as: "B" })).status, 404);

    // Bấm Đăng thẳng ở danh sách thì phải so trước. Chọn đăng: hai đơn cùng trên web. Chọn bỏ: chỉ đơn của mình rời đi.
    const near = w.rows().find(o => o.status === "pending"), before = JSON.stringify(w.row(a.id)); if (near) assert.equal((await w.post("B", near.id)).data.code, "NEAR_DUPLICATE");
    const full = list.find(p => p.score === 100) || list[0], other = list.find(p => p !== full); ok(await w.decide("B", full.key, "publish")); let g = await w.guest(); assert.deepEqual(g.map(o => o.officer.name).sort(), ["Người Thử A", "Người Thử B"]); assert.equal(JSON.stringify(w.row(a.id)), before, "đơn cũ không đổi một chữ");
    ok(await w.decide("B", other.key, "keep")); assert.equal(JSON.stringify(w.row(a.id)), before); assert.equal((await w.guest()).length, 2); assert.ok((await w.twins("B")).every(p => ![full.key, other.key].includes(p.key)));
  });

  test(`${NAME}: đơn cùng nội dung của người khác đã hết hạn thì để yên; đơn người đánh dấu tuyển xong thì nhân viên không tự đăng lại`, async t => {
    const w = await boot(t, side); await w.nhan("a1", w.tin("Sen")); const a = w.last(), close = reason => w.sys.db.run(`UPDATE ${w.orders} SET status='closed', closed_reason=? WHERE id=?`, reason, a.id);
    close("old"); const before = JSON.stringify(w.row(a.id)); await w.nhan("b1", w.tin("Sen")); assert.equal(JSON.stringify(w.row(a.id)), before, "không mở lại, không sửa đơn hết hạn của A"); const b = w.last(); assert.notEqual(b.id, a.id); assert.equal(w.sys.lock.owner(side, b), w.u.B.id);
    if (b.status === "published") w.sys.db.run(`UPDATE ${w.orders} SET status='archived' WHERE id=?`, b.id); ok(await w.post("A", a.id)); assert.equal(w.row(a.id).status, "published", "đơn của mình tự hết hạn thì tự đăng lại được"); close("old"); w.sys.db.run(`UPDATE ${w.orders} SET status='published' WHERE id=?`, b.id);
    const again = await w.post("A", a.id); assert.deepEqual([again.status, again.data.code, again.data.order_id], [409, "NEAR_DUPLICATE", b.id], "đăng lại mà đang có đơn giống thì phải xem trước"); ok(await w.post("A", a.id, { compared: true })); assert.equal((await w.guest()).length, 2);
    close(""); const r = await w.post("A", a.id); assert.equal(r.status, 403); assert.match(r.data.error, /tuyển xong/); assert.equal((await w.post("B", a.id)).status, 403);
  });
}

test("Mã QR: người lấy mã rồi bỏ đó quá 3 phút thì nhường lượt, mã của người trước không ai khác xem được; đang bấm Đăng nhập thì không chen", async t => {
  const w = await boot(t, "dai_loan"), hub = w.sys.zalo.hub, st = async as => ok(await w.call("GET", "/admin/zalo", { as })), qr = as => w.call("POST", "/admin/zalo/qr", { as }); w.zalo.nicks.zc = { account: { uid: "zc", name: "Nick C", phone_tail: "333" }, joined: [] };
  ok(await w.call("POST", "/admin/users", { as: "sa", body: { name: "Người Thử C", phone: "0900000089", role: "recruiter", market: "dai_loan", password: PASS } })); w.tk.C = ok(await w.call("POST", "/auth/login", { body: { phone: "0900000089", password: PASS } })).token; ok(await w.call("POST", "/auth/password", { as: "C", body: { current: PASS, next: `${PASS}x` } }));
  w.zalo.autoLogin = false; ok(await qr("A")); const a = await doi("A có mã", async () => { const s = await st("A"); return s.adding && s.adding.qr && s; }); assert.match(a.adding.qr, /^data:image/, "mã QR có ngay trong khung nối nick");
  assert.equal((await qr("C")).data.code, "NICK_BUSY"); hub.adding.since -= 4 * 60e3; assert.equal((await st("C")).adding.qr, null, "chưa bấm thì không thấy gì của A"); const first = w.zalo.finish;
  ok(await qr("C")); const c = await doi("C có mã", async () => { const s = await st("C"); return s.adding && s.adding.qr && s; }); assert.notEqual(c.screen.code, a.screen.code, "số 6 chữ số cũ hết tác dụng"); assert.equal((await st("A")).adding.state, "other");
  first(); await ngu(30); assert.ok(!hub.nicks().some(n => n.id === idOf("zc")), "lượt cũ của A không còn nối được vào đâu"); hub.adding.since -= 4 * 60e3; hub.adding.state = "scanned"; assert.equal((await qr("A")).data.code, "NICK_BUSY", "đã quét, đang bấm Đăng nhập thì không ai chen"); hub.adding.state = "waiting_qr";
  w.zalo.next = "zc"; w.zalo.autoLogin = true; w.zalo.finish(); await doi("C nối xong", () => hub.nicks().some(n => n.id === idOf("zc") && n.state === "connected")); await w.sys.zalo.checking;
});

test("Web chính không đổi: nhân viên không tự nối nick, không tự đăng, không có công tắc mới", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-tudang-")), sys = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {}, zaloOptions: { pageDelayMs: 0, retryMs: [20] } }), server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const call = async (method, url, token, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" }, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
  const sa = ok(await call("POST", "/auth/setup", "", { code: sys.setup.code, name: "Giám Đốc Thử", phone: "0900000001", password: PASS })).token; ok(await call("POST", "/admin/users", sa, { name: "Cán Bộ Thử", phone: "0900000002", role: "recruiter", password: PASS }));
  const cb = ok(await call("POST", "/auth/login", "", { phone: "0900000002", password: PASS })).token; ok(await call("POST", "/auth/password", cb, { current: PASS, next: `${PASS}x` })); const me = ok(await call("GET", "/auth/me", cb)).user;
  for (const k of ["zalo.own", "orders.publish_own", "orders.publish"]) assert.ok(!me.permissions.includes(k), k); assert.deepEqual(me.permissions.slice().sort(), permissionsOf("recruiter", false).sort());
  const o = ok(await call("POST", "/admin/orders", cb, { title: "Đóng gói", company_name: "Xưởng Thử", industry: "Công xưởng", region: "Đài Nam", total_slots: 3, base_salary_ntd: 31000, officer_id: me.id })).order; assert.ok(!("can_post" in o));
  assert.equal((await call("POST", `/admin/orders/${o.id}/publish`, cb, {})).status, 403); assert.equal((await call("POST", "/admin/zalo/qr", cb)).status, 403); assert.equal((await call("GET", `/admin/orders/${o.id}/contact`, sa)).status, 404);
  const s = ok(await call("GET", "/admin/settings", sa)); assert.ok(!("staff_auto_publish" in s.settings)); await call("PATCH", "/admin/settings", sa, { staff_auto_publish: true }); assert.ok(!("staff_auto_publish" in ok(await call("GET", "/admin/settings", sa)).settings)); assert.ok(!("auto_post" in (ok(await call("GET", "/admin/groups", sa)).groups[0] || {})));
});
