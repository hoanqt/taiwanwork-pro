/** Tài khoản, quyền riêng, nhập Excel, link đặt mật khẩu, máy lạ, mã 6 số của web hai tab. Tên, số điện thoại đều tự đặt. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { moWeb } = require("./mo-web");
const { createSystem } = require("../server/system"), { createApp } = require("../server/app"), { loadConfig } = require("../server/config");
const { ROLES, ROLES_TWO, PERMISSIONS, GRANTS, can, permissionsOf } = require("../server/permissions");
const totp = require("../server/totp"), { matrix } = require("../server/qr");
const { FakeZalo } = require("./zalo-gia");

const PASS = "mat-ma-thu-8642", ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
const may = n => `may-thu-so-${n}-`.padEnd(32, "x"), login = (w, phone, more = {}) => w.call("POST", "/auth/login", { body: { phone, password: PASS, ...more } });
const make = async (w, key, name, phone, role, market = "dai_loan", more = {}) => { const r = await w.call("POST", "/admin/users", { as: "sa", body: { name, phone, role, market, password: PASS, ...more } }); w.u[key] = ok(r).user; w.tk[key] = ok(await login(w, phone)).token; await w.call("POST", "/auth/password", { as: key, body: { current: PASS, next: PASS + "x" } }); return w.u[key]; };
const patch = (w, key, body, as = "sa") => w.call("PATCH", `/admin/users/${w.u[key].id}`, { as, body });
const log = async (w, re) => ok(await w.call("GET", "/admin/audit", { as: "sa" })).rows.filter(r => re.test(r.action));

test("Năm vai trò cũ giữ đúng quyền như trước khi nâng cấp", () => {
  const before = require("./quyen-cu.json"), added = { "lock.manage": ["super_admin"], "leads.export": ["super_admin", "manager"], "zalo.own": ["super_admin", "recruiter"], "orders.publish_own": ["recruiter"], "orders.both": ["super_admin", "manager", "recruiter", "editor"], "reports.export": ["super_admin", "manager"] };
  assert.deepEqual(Object.keys(ROLES).sort(), Object.keys(before).sort());
  for (const role of Object.keys(ROLES)) for (const who of [role, { role, duty: "", perms_json: "" }]) assert.deepEqual(permissionsOf(who).sort(), [...before[role], ...Object.keys(added).filter(p => added[p].includes(role))].sort(), role);
  for (const [k, g] of Object.entries(GRANTS)) { assert.ok(PERMISSIONS[k], k); if (g.needs) for (const role of Object.keys(ROLES_TWO)) assert.ok(!can(role, k) || can(role, g.needs), `${role}: ${k} cần ${g.needs}`); }
  for (const k of ["users.manage", "lock.manage", "zalo.connect", "backup.manage", "system.manage", "insight.decide"]) { assert.ok(!GRANTS[k], k); assert.deepEqual(PERMISSIONS[k], ["super_admin"], k); assert.equal(can({ role: "viewer", duty: "web_admin", perms_json: JSON.stringify({ [k]: true }) }, k), false, "sửa thẳng dữ liệu cũng không thành quyền"); }
  assert.equal(can({ role: "super_admin", duty: "", perms_json: '{"orders.view":false}' }, "orders.view"), true); assert.equal(can({ role: "viewer", duty: "", perms_json: "hỏng" }, "orders.view"), true);
});

test("Quyền riêng: bật tắt có tác dụng ngay, xem trước khớp với cái máy chủ chặn, không tự nâng quyền được", async t => {
  const w = await moWeb(t), go = (m, u, as, body) => w.call(m, u, { as, body }).then(r => r.status);
  assert.equal(await go("GET", "/admin/audit", "cb"), 403); const before = JSON.stringify(ok(await w.call("GET", "/admin/users", { as: "sa" })).users);
  const seen = ok(await w.call("POST", "/admin/users/preview", { as: "sa", body: { id: w.u.cb.id, grants: { "audit.view": true, "scan.run": false } } })).preview;
  assert.deepEqual([seen.gains, seen.loses, seen.changed], [["Xem nhật ký hoạt động"], ["Bấm lấy đơn từ nhóm Zalo"], true]); assert.ok(seen.sees.includes("Xem nhật ký hoạt động")); assert.ok(!seen.does.includes("Bấm lấy đơn từ nhóm Zalo")); assert.ok(!JSON.stringify(seen).includes("quy trình đóng phí"), "người bên Đài Loan không có việc của bên Châu Âu");
  assert.equal(JSON.stringify(ok(await w.call("GET", "/admin/users", { as: "sa" })).users), before, "xem trước không lưu gì");
  ok(await patch(w, "cb", { grants: { "audit.view": true, "scan.run": false } }));
  assert.equal(await go("GET", "/admin/audit", "cb"), 200, "đang đăng nhập cũng có ngay"); assert.equal(await go("POST", "/admin/scans", "cb", {}), 403); assert.equal(await go("GET", "/admin/audit", "au"), 403, "người khác không đổi");
  assert.deepEqual(ok(await patch(w, "cb", { title: "Tư vấn" })).user.own, { "audit.view": true, "scan.run": false }, "sửa ô khác thì giữ quyền riêng");
  const [row] = await log(w, /^Đổi quyền của tài khoản$/); assert.deepEqual([row.before.own_perms, row.after.own_perms], ["Theo vai trò", "Bật thêm: Xem nhật ký hoạt động. Tắt: Bấm lấy đơn từ nhóm Zalo"]);

  // Không cấp được các quyền chỉ dành cho Super Admin, không cấp quyền thiếu quyền nền.
  for (const k of ["users.manage", "lock.manage", "zalo.connect", "backup.manage", "system.manage", "insight.decide", "__proto__", "la"]) assert.equal((await w.call("PATCH", `/admin/users/${w.u.cb.id}`, { as: "sa", body: JSON.parse(`{"grants":{"${k}":true}}`) })).data.code, "NOT_GRANTABLE", k);
  assert.equal((await patch(w, "cb", { grants: { "leads.export": true } })).data.code, "NEEDS_OTHER"); assert.equal((await patch(w, "cb", { grants: { "orders.view": "có" } })).status, 400);
  assert.equal((await w.call("POST", "/admin/users/preview", { as: "sa", body: { id: w.u.cb.id, grants: { "leads.export": true } } })).data.code, "NEEDS_OTHER", "xem trước báo cùng một lỗi");
  // Không ai tự nâng quyền: đường tài khoản chỉ Super Admin vào được, sửa hồ sơ của mình không nhận các ô này.
  for (const as of ["cb", "ql", "auQL", "xem"]) for (const [m, u] of [["PATCH", `/admin/users/${w.u[as].id}`], ["POST", "/admin/users/preview"], ["POST", "/admin/users"], ["POST", `/admin/users/${w.u.xem.id}/link`], ["POST", "/admin/staff-file/create"]]) assert.equal(await go(m, u, as, { role: "super_admin", grants: { "orders.publish": true } }), 403, `${as} ${u}`);
  ok(await w.call("PATCH", "/auth/me", { as: "cb", body: { role: "super_admin", duty: "web_admin", perms_json: '{"orders.publish":true}', grants: { "orders.publish": true }, market: "all", bio: "x" } }));
  const me = ok(await w.call("GET", "/auth/me", { as: "cb" })).user; assert.deepEqual([me.role, me.market, me.permissions.includes("orders.publish"), me.bio], ["recruiter", "dai_loan", false, "x"]);
  const own = ok(await w.call("GET", "/auth/me", { as: "sa" })).user; assert.equal((await w.call("PATCH", `/admin/users/${own.id}`, { as: "sa", body: { role: "viewer" } })).status, 403);
  // Đổi vai trò, đổi bên thì quyền riêng về mặc định.
  assert.deepEqual(ok(await patch(w, "cb", { role: "editor" })).user.own, {}); ok(await patch(w, "cb", { grants: { "audit.view": true } })); assert.deepEqual(ok(await patch(w, "cb", { market: "chau_au" })).user.own, {});
  // Lên Super Admin rồi hạ xuống thì không còn sót quyền riêng nào.
  ok(await patch(w, "cb", { grants: { "audit.view": true }, see_sources: true })); ok(await patch(w, "cb", { role: "super_admin" })); const back = ok(await patch(w, "cb", { role: "recruiter", market: "dai_loan" })).user; assert.deepEqual([back.own, back.see_sources], [{}, false]);
});

test("Người được cấp riêng quyền đăng, lưu trữ vẫn không đụng tới đơn của cán bộ khác", async t => {
  const w = await moWeb(t); await make(w, "b", "Cán Bộ Hai", "0900000041", "recruiter"); ok(await patch(w, "cb", { grants: { "orders.publish": true, "orders.archive": true } }));
  const add = async (as, title, place) => ok(await w.call("POST", "/admin/orders", { as, body: { title, company_name: `Xưởng ${title}`, industry: "Công xưởng", region: place, total_slots: 3, base_salary_ntd: 31000, officer_id: w.u[as].id } })).order.id;
  const mine = await add("cb", "Đơn Của Tôi", "Đài Nam"), his = await add("b", "Đơn Người Khác", "Đài Trung");
  assert.equal((await w.call("POST", `/admin/orders/${mine}/publish`, { as: "cb", body: {} })).status, 200); assert.equal((await w.call("POST", `/admin/orders/${his}/publish`, { as: "cb", body: {} })).status, 403); assert.equal((await w.call("POST", `/admin/orders/${his}/archive`, { as: "cb" })).status, 403);
  assert.equal(ok(await w.call("POST", "/admin/orders/bulk", { as: "cb", body: { ids: [his], action: "publish" } })).done || 0, 0); assert.equal(w.sys.orders.byId(his).status, "pending");
  for (const as of ["ql"]) assert.equal((await w.call("POST", `/admin/orders/${his}/publish`, { as, body: {} })).status, 200, "quản lý làm như cũ");
});

test("Hai vai trò mới: Quản trị web chỉ lo cài đặt, Cán bộ chăm sóc chỉ lo khách được giao", async t => {
  const w = await moWeb(t), at = (m, u, as, body) => w.call(m, u, { as, body }).then(r => r.status);
  await make(w, "wa", "Người Lo Web", "0900000042", "web_admin", "chau_au"); await make(w, "cs", "Người Chăm Sóc", "0900000043", "care");
  assert.deepEqual(w.sys.db.get("SELECT role, duty FROM users WHERE id=?", w.u.cs.id), Object.assign(Object.create(null), { role: "viewer", duty: "care" }), "bản cũ đọc vào chỉ thấy vai trò ít quyền nhất");
  assert.deepEqual([w.u.wa.role, w.u.wa.role_name, w.u.wa.takes_leads, w.u.cs.role_name, w.u.cs.takes_leads], ["web_admin", "Quản trị web", false, "Cán bộ chăm sóc", true]);
  // Quản trị web: đổi được cài đặt dù thuộc bên nào, không đụng tài khoản, khóa nguồn đơn, sao lưu, đơn, khách.
  assert.equal(await at("GET", "/admin/settings", "wa"), 200); assert.equal(await at("PATCH", "/admin/settings", "wa", { hotline_name: "Tổng đài thử" }), 200); assert.equal(w.sys.settings.get("hotline_name"), "Tổng đài thử");
  assert.equal(await at("PATCH", "/admin/settings", "wa", { source_lock: true }), 403); assert.equal(w.sys.lock.active, false); assert.equal(await at("PATCH", "/admin/settings", "wa", { source_lock: false, hotline_name: "A B" }), 200, "gửi kèm giá trị cũ thì bỏ qua");
  for (const u of ["/admin/users", "/admin/orphans", "/admin/backups", "/admin/system", "/admin/audit", "/admin/leads", "/admin/overview", "/admin/orders", "/admin/eu/orders", "/admin/eu/overview", "/admin/groups", "/admin/eu/groups", "/admin/zalo", "/auth/code"]) assert.equal(await at("GET", u, "wa"), 403, u);
  // Cán bộ chăm sóc: chỉ khách của mình, không thấy đơn trong quản trị.
  for (const u of ["/admin/users", "/admin/settings", "/admin/audit", "/admin/overview", "/admin/orders", "/admin/sources", "/admin/scans", "/admin/zalo", "/admin/leads/export.xlsx", "/admin/insight"]) assert.equal(await at("GET", u, "cs"), 403, u);
  ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { lead_form_enabled: true, hotline_phone: "0900000009", company_name: "Công ty Thử" } })); const f = ok(await w.call("GET", "/public/meta")).lead_form;
  for (const [i, n] of ["Khách Một", "Khách Hai", "Khách Ba"].entries()) ok(await w.call("POST", "/public/leads", { body: { name: n, phone: `090000070${i}`, consent: true, consent_version: f.consent.version } }));
  const mine = ok(await w.call("GET", "/admin/leads?status=all", { as: "cs" })); assert.ok(mine.leads.length >= 1 && mine.leads.length < 3, "chia lần lượt với cán bộ khác"); assert.ok(mine.leads.every(l => l.officer_id === w.u.cs.id)); assert.equal(mine.can_all, false);
  assert.equal(await at("PATCH", `/admin/leads/${mine.leads[0].id}`, "cs", { officer_id: w.u.cb.id }), 403); assert.equal(await at("DELETE", `/admin/leads/${mine.leads[0].id}`, "cs"), 403);
  assert.equal(await at("GET", "/admin/leads/export.xlsx", "ql"), 200, "quản lý vẫn xuất Excel như cũ");
  assert.equal((await w.call("POST", "/admin/users", { as: "sa", body: { name: "Sai Bên", phone: "0900000044", role: "care", market: "all", password: PASS } })).status, 400);
});

test("Link đặt mật khẩu: dùng một lần, có hạn, link mới thay link cũ, không lộ trong dữ liệu và nhật ký", async t => {
  const w = await moWeb(t), r = ok(await w.call("POST", "/admin/users", { as: "sa", body: { name: "Người Mới", phone: "0900000051", role: "recruiter", market: "dai_loan", link: true } })), tok = r.link.token;
  assert.equal(r.user.no_password, true); assert.equal((await login(w, "0900000051")).status, 401); assert.equal((await login(w, "0900000051", { password: "chua-dat" })).status, 401);
  assert.deepEqual(Object.keys(ok(await w.call("POST", "/auth/activate/check", { body: { token: tok } }))).sort(), ["expires_at", "name", "phone_tail"]);
  assert.equal((await w.call("POST", "/auth/activate", { body: { token: tok, password: "ngan1" } })).data.code, "WEAK_PASSWORD"); assert.equal((await w.call("POST", "/auth/activate/check", { body: { token: tok + "x" } })).status, 410);
  const two = await Promise.all([1, 2].map(() => w.call("POST", "/auth/activate", { body: { token: tok, password: PASS } }))); assert.deepEqual(two.map(x => x.status).sort(), [200, 410], "hai nơi bấm cùng lúc thì chỉ một nơi được");
  assert.equal(ok(await login(w, "0900000051")).user.must_change_password, false); assert.equal((await w.call("POST", "/auth/activate", { body: { token: tok, password: PASS + "9" } })).status, 410, "dùng lại không được");
  const id = r.user.id, link = async () => ok(await w.call("POST", `/admin/users/${id}/link`, { as: "sa" })).link, a = await link(), b = await link(), check = x => w.call("POST", "/auth/activate/check", { body: { token: x.token } }).then(y => y.status);
  assert.equal(await check(a), 410); assert.equal(await check(b), 200); assert.equal((await login(w, "0900000051")).status, 200, "chưa đặt mật khẩu mới thì mật khẩu cũ còn dùng được");
  w.sys.db.run("UPDATE user_links SET expires_at='2020-01-01T00:00:00.000Z'"); assert.equal(await check(b), 410, "hết hạn"); const c = await link(); ok(await w.call("PATCH", `/admin/users/${id}`, { as: "sa", body: { status: "locked" } })); assert.equal(await check(c), 410, "khóa tài khoản thì link hết dùng"); assert.equal((await w.call("POST", `/admin/users/${id}/link`, { as: "sa" })).status, 400);
  const all = JSON.stringify([w.sys.db.all("SELECT * FROM user_links"), w.sys.db.all("SELECT * FROM audit_logs"), w.sys.db.all("SELECT * FROM users")]); for (const x of [tok, a.token, b.token, c.token, PASS]) assert.ok(!all.includes(x));
  assert.equal((await log(w, /Tạo link đặt mật khẩu/)).length, 4); assert.equal((await log(w, /Tự đặt mật khẩu bằng link/))[0].user_name, "Người Mới");
});

test("Nhập cán bộ từ Excel: báo rõ từng dòng sai, không tạo Super Admin, một dòng hỏng thì không tạo ai", async t => {
  const w = await moWeb(t), lib = require("write-excel-file/node"), write = lib.default || lib;
  const sheet = async rows => { const o = await write(rows.map(r => r.map(v => (typeof v === "number" ? { value: v, type: Number } : { value: v, type: String })))); return Buffer.isBuffer(o) ? o : o.toBuffer(); };
  const send = raw => w.call("POST", "/admin/staff-file", { as: "sa", raw }), HEAD = ["STT", "Họ và tên", "Số điện thoại", "Vai trò", "Bên làm việc", "Chức danh"];
  const r = ok(await send(await sheet([["DANH SÁCH CÁN BỘ"], HEAD, ["1", "Nguyễn Thử Một", 900000061, "Nhân viên tuyển dụng", "Đài Loan", "Tư vấn viên"], ["2", "Trần Thử Hai", ["0900", "000", "062"].join(" "), "cán bộ chăm sóc", "CHÂU ÂU", ""], ["3", "Lê Thử Ba", "0900000061", "Chỉ xem", "Đài Loan", ""], ["4", "Phạm Thử Bốn", "0900000064", "Super Admin", "Đài Loan", ""], ["5", "Vũ Thử Năm", "0900000001", "Chỉ xem", "Đài Loan", ""], ["6", "Hồ Thử Sáu", "12", "Chỉ xem", "Đài Loan", ""], ["7", "Đỗ Thử Bảy", "0900000067", "", "Đài Loan", ""], ["8", "Đỗ Thử Tám", "0900000068", "Chỉ xem", "Cả hai bên", ""]])));
  assert.deepEqual([r.good, r.bad], [2, 6]); assert.deepEqual(r.rows.slice(0, 2).map(x => [x.line, x.name, x.phone, x.role, x.market, x.title]), [[3, "Nguyễn Thử Một", "0900000061", "recruiter", "dai_loan", "Tư vấn viên"], [4, "Trần Thử Hai", "0900000062", "care", "chau_au", ""]], "Excel làm mất số 0 đầu thì web tự thêm lại");
  for (const [i, re] of [[2, /Trùng số điện thoại với dòng 3/], [3, /Super Admin không tạo bằng tệp/], [4, /đã có tài khoản: Giám Đốc Thử/], [5, /không hợp lệ/], [6, /Chưa ghi vai trò/], [7, /ghi Đài Loan hoặc Châu Âu/]]) assert.match(r.rows[i].error, re);
  const count = () => w.sys.db.get("SELECT COUNT(*) AS n FROM users").n, n = count(), create = rows => w.call("POST", "/admin/staff-file/create", { as: "sa", body: { rows } }), good = r.rows.filter(x => !x.error);
  assert.equal((await create([...good, { name: "Lén Vào", phone: "0900000069", role: "super_admin", market: "dai_loan" }])).status, 409); assert.equal(count(), n, "không tạo ai");
  const { made } = ok(await create(good)); assert.equal(count(), n + 2); assert.equal(w.sys.db.all("SELECT * FROM users WHERE role='super_admin'").length, 1);
  ok(await w.call("POST", "/auth/activate", { body: { token: made[1].token, password: PASS } })); assert.equal(ok(await login(w, "0900000062")).user.role, "care"); assert.equal((await create(good)).status, 409, "gửi lại lần nữa thì báo đã có");
  for (const bad of [Buffer.from("không phải excel ".repeat(20)), await sheet([["Tên hàng", "Giá"], ["A", "1"]]), await sheet([HEAD])]) assert.equal((await send(bad)).status, 400);
  const mau = await w.call("GET", "/admin/staff-file/mau.xlsx", { as: "sa" }); assert.equal(mau.status, 200); assert.match((await send(mau.data)).data.error, /chưa có người nào/); assert.equal((await log(w, /Nhập danh sách cán bộ/))[0].target, "2 tài khoản");
});

test("Nhật ký ghi đăng nhập sai, đăng xuất; không ghi số người lạ gõ và không bị làm đầy", async t => {
  const w = await moWeb(t); for (let i = 0; i < 6; i++) await login(w, "0900000011", { password: "sai-mat-khau-1" }); for (let i = 0; i < 4; i++) await login(w, `09000009${i}0`);
  const bad = await log(w, /^Đăng nhập sai/); assert.deepEqual(bad.map(r => [r.action, r.target, r.user_name]).reverse(), [["Đăng nhập sai", "Cán Bộ Đài: sai mật khẩu", "(chưa đăng nhập)"], ["Đăng nhập sai nhiều lần, tạm chặn", "Cán Bộ Đài: sai quá số lần cho phép", "(chưa đăng nhập)"], ["Đăng nhập sai", "Số điện thoại không có trong danh sách tài khoản", "(chưa đăng nhập)"]]);
  assert.ok(!JSON.stringify(w.sys.db.all("SELECT * FROM audit_logs")).match(/09000009\d0|sai-mat-khau/)); ok(await w.call("POST", "/auth/logout", { as: "ql" })); assert.equal((await log(w, /^Đăng xuất$/))[0].user_name, "Quản Lý Đài");
});

test("Máy lạ: máy đầu tiên được nhớ, máy mới thì báo Super Admin; xác nhận, khóa, đăng xuất đúng người", async t => {
  const w = await moWeb(t), users = async () => ok(await w.call("GET", "/admin/users", { as: "sa" })), warn = async (as, u = "/admin/overview") => ok(await w.call("GET", u, { as })).warnings.filter(x => /máy lạ/.test(x.text));
  assert.equal((await users()).alerts.length, 0); const pass = { password: PASS + "x" }, go = (phone, n) => login(w, phone, { ...pass, ...(n ? { may: may(n) } : {}) });
  ok(await go("0900000011", 1)); ok(await go("0900000011", 1)); assert.equal((await users()).alerts.length, 0, "máy đầu tiên thì chỉ nhớ");
  w.tk.la = ok(await go("0900000011", 2)).token; ok(await go("0900000011", 2)); let a = (await users()).alerts; assert.equal(a.length, 1, "cùng một máy lạ thì báo một lần"); assert.equal(a[0].name, "Cán Bộ Đài");
  assert.equal((await warn("sa")).length, 1); assert.equal((await warn("sa", "/admin/eu/overview")).length, 1); assert.equal((await warn("ql")).length, 0, "chỉ Super Admin được báo"); assert.equal((await log(w, /Đăng nhập từ máy lạ/)).length, 1);
  ok(await w.call("POST", `/admin/login-alerts/${a[0].id}`, { as: "sa", body: { good: true } })); ok(await go("0900000011", 2)); assert.equal((await warn("sa")).length, 0, "đã xác nhận thì thành máy quen");
  ok(await go("0900000011", 3)); a = (await users()).alerts.filter(x => !x.answer); assert.equal(ok(await w.call("POST", `/admin/login-alerts/${a[0].id}`, { as: "sa", body: { good: false } })).locked, true); assert.equal((await go("0900000011", 1)).status, 403); assert.equal((await w.call("GET", "/auth/me", { as: "la" })).status, 401, "đang mở cũng bị thoát"); assert.equal((await w.call("POST", `/admin/login-alerts/${a[0].id}`, { as: "sa", body: { good: true } })).status, 409);
  // Phiên có từ trước khi có phần này: coi là máy quen, không báo.
  w.sys.db.run("UPDATE sessions SET device='cu' WHERE user_id=?", w.u.ql.id); ok(await w.call("POST", "/auth/device", { as: "ql", body: { may: may(8) } })); ok(await go("0900000012", 8)); assert.equal((await warn("sa")).length, 0);
  // Chính Super Admin vào bằng máy lạ: không tự xóa lời báo trên máy đó, máy quen thì đăng xuất được máy lạ.
  ok(await w.call("POST", "/auth/device", { as: "sa", body: { may: may(1) } })); w.tk.sa2 = ok(await login(w, "0900000001", { may: may(9) })).token; const [m] = ok(await w.call("GET", "/admin/users", { as: "sa2" })).alerts.filter(x => !x.answer); assert.deepEqual([m.mine, m.wait], [true, true]);
  for (const good of [true, false]) assert.equal((await w.call("POST", `/admin/login-alerts/${m.id}`, { as: "sa2", body: { good } })).data.code, "SAME_DEVICE"); assert.equal(ok(await w.call("POST", `/admin/login-alerts/${m.id}`, { as: "sa", body: { good: false } })).signed_out, true); assert.equal((await w.call("GET", "/auth/me", { as: "sa2" })).status, 401); assert.equal((await w.call("GET", "/auth/me", { as: "sa" })).status, 200);
  assert.ok(!JSON.stringify([w.sys.db.all("SELECT * FROM user_devices"), w.sys.db.all("SELECT * FROM login_alerts")]).includes("may-thu-so"), "mã máy chỉ lưu dạng băm");
});

test("Mã 6 số: tắt sẵn, chỉ Super Admin bật được, mã dùng một lần, có mã dự phòng và lối cứu khi mất điện thoại", async t => {
  const w = await moWeb(t), sa = { as: "sa" }, T0 = Date.now(), step = d => Math.floor(T0 / totp.STEP) + d, me = w.sys.users.list().find(u => u.role === "super_admin");
  w.sys.signIn.now = () => T0; // đứng yên đồng hồ, để bài thử không rơi đúng lúc đổi mã
  // Mã đúng theo ví dụ của chuẩn RFC 6238 (6 số cuối) và mã QR có đủ ba ô định vị.
  for (const [s, c] of [[59, "287082"], [1111111109, "081804"], [2000000000, "279037"]]) assert.equal(totp.codeAt(Buffer.from("12345678901234567890"), Math.floor(s / 30)), c); const q = matrix("otpauth://totp/x?secret=ABC"); for (const [r, c] of [[0, 0], [0, q.length - 7], [q.length - 7, 0]]) assert.equal(q.slice(r, r + 7).map(x => x.slice(c, c + 7).join("")).join("/"), "1111111/1000001/1011101/1011101/1011101/1000001/1111111");
  assert.equal(ok(await w.call("GET", "/auth/code", sa)).on, false); assert.equal((await login(w, me.phone)).status, 200, "chưa bật thì đăng nhập như cũ"); assert.equal((await w.call("POST", "/auth/code/start", { as: "ql", body: { password: PASS + "x" } })).status, 403);
  assert.equal((await w.call("POST", "/auth/code/start", { ...sa, body: { password: "sai-mat-khau-1" } })).status, 400); const s = ok(await w.call("POST", "/auth/code/start", { ...sa, body: { password: PASS } })), key = s.secret.replace(/ /g, "");
  assert.match(s.uri, /^otpauth:\/\/totp\//); assert.match(s.qr, /^data:image\/svg\+xml/); assert.ok(!s.uri.includes(me.phone), "không đưa số điện thoại vào mã QR"); assert.equal((await login(w, me.phone)).status, 200, "chưa xác nhận mã thì chưa có hiệu lực");
  const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", bits = [...key].map(c => ABC.indexOf(c).toString(2).padStart(5, "0")).join(""), secret = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  w.tk.khac = ok(await login(w, me.phone)).token; assert.equal((await w.call("POST", "/auth/code/confirm", { ...sa, body: { code: "000000" } })).data.code, "BAD_CODE"); const c = ok(await w.call("POST", "/auth/code/confirm", { ...sa, body: { code: totp.codeAt(secret, step(-1)) } })); assert.equal(c.spare.length, 10); assert.equal((await w.call("GET", "/auth/me", { as: "khac" })).status, 401, "máy khác bị thoát");
  assert.equal((await login(w, me.phone)).data.code, "NEED_CODE"); assert.equal((await login(w, me.phone, { password: "sai-mat-khau-1" })).data.code, "BAD_LOGIN", "sai mật khẩu thì không nói gì về mã"); assert.equal((await login(w, me.phone, { code: totp.codeAt(secret, step(-1)) })).data.code, "BAD_CODE", "mã đã dùng"); const now = totp.codeAt(secret, step(0)); assert.equal((await login(w, me.phone, { code: now })).status, 200); assert.equal((await login(w, me.phone, { code: now })).data.code, "BAD_CODE", "không dùng lại được");
  assert.equal((await login(w, me.phone, { code: c.spare[0].toLowerCase() })).status, 200); assert.equal((await login(w, me.phone, { code: c.spare[0] })).data.code, "BAD_CODE"); assert.equal(ok(await w.call("GET", "/auth/code", sa)).spare_left, 9);
  const all = JSON.stringify([w.sys.db.all("SELECT * FROM user_codes"), w.sys.db.all("SELECT * FROM audit_logs")]); for (const x of [key, secret.toString("base64"), secret.toString("hex"), ...c.spare]) assert.ok(!all.includes(x));
  // Mất điện thoại: Super Admin khác tắt giúp. Người khác thì không.
  await make(w, "sa3", "Giám Đốc Hai", "0900000052", "super_admin"); assert.equal((await w.call("POST", `/admin/users/${me.id}/code-off`, { as: "ql" })).status, 403); assert.equal((await w.call("POST", `/admin/users/${me.id}/code-off`, sa)).status, 400); ok(await w.call("POST", `/admin/users/${me.id}/code-off`, { as: "sa3" })); assert.equal((await login(w, me.phone)).status, 200);
  // Đoán mã nhiều lần thì bị chặn, dù mật khẩu đúng.
  const s2 = ok(await w.call("POST", "/auth/code/start", { ...sa, body: { password: PASS } })), k2 = Buffer.from([...s2.secret.replace(/ /g, "")].map(x => ABC.indexOf(x).toString(2).padStart(5, "0")).join("").match(/.{8}/g).map(b => parseInt(b, 2))); ok(await w.call("POST", "/auth/code/confirm", { ...sa, body: { code: totp.codeAt(k2, step(0)) } }));
  for (let i = 0; i < 5; i++) await login(w, me.phone, { code: "111111" }); assert.equal((await login(w, me.phone, { code: totp.codeAt(k2, step(1)) })).status, 429);
  // Hạ khỏi Super Admin thì bỏ mã, vì người đó không còn chỗ để tự tắt. Công cụ cứu hộ trên máy cũng tắt được.
  ok(await w.call("PATCH", `/admin/users/${me.id}`, { as: "sa3", body: { role: "manager", market: "dai_loan" } })); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM user_codes").n, 0); assert.match(fs.readFileSync(path.join(__dirname, "../scripts/quan-tri.js"), "utf8"), /DELETE FROM user_codes WHERE user_id/);
});

test("Web chính giữ nguyên: không có vai trò mới, quyền riêng, link, máy lạ, mã 6 số", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-tk-")), sys = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} }), app = createApp(sys), srv = app.listen(0, "127.0.0.1"); await new Promise(r => srv.once("listening", r)); t.after(async () => { srv.close(); srv.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const call = async (method, url, token, body) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api${url}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
  const sa = ok(await call("POST", "/auth/setup", "", { code: sys.setup.code, name: "Giám Đốc Thử", phone: "0900000001", password: PASS })).token; assert.deepEqual(app.locals.routes.filter(r => /activate|auth\/(device|code)|users\/(preview|:id\/(link|code-off))|login-alerts|staff-file/.test(r.url)), []);
  assert.deepEqual(Object.keys(ok(await call("GET", "/admin/meta", sa)).roles), Object.keys(ROLES)); assert.equal((await call("POST", "/admin/users", sa, { name: "Vai Mới", phone: "0900000002", role: "care", password: PASS })).status, 400); assert.equal((await call("POST", "/admin/users", sa, { name: "Bằng Link", phone: "0900000003", role: "viewer", link: true })).status, 400, "vẫn phải có mật khẩu");
  const u = ok(await call("POST", "/admin/users", sa, { name: "Cán Bộ", phone: "0900000004", role: "recruiter", password: PASS, grants: { "orders.publish": true } })).user; ok(await call("PATCH", `/admin/users/${u.id}`, sa, { grants: { "orders.publish": true }, bio: "x" })); assert.ok(!("own" in u) && !("no_password" in u)); assert.equal(sys.db.get("SELECT perms_json FROM users WHERE id=?", u.id).perms_json, "");
  await call("POST", "/auth/login", "", { phone: "0900000004", password: "sai-mat-khau-1", may: may(1) }); const tk = ok(await call("POST", "/auth/login", "", { phone: "0900000004", password: PASS, may: may(1) })).token; ok(await call("POST", "/auth/login", "", { phone: "0900000004", password: PASS, may: may(2) })); ok(await call("POST", "/auth/logout", tk));
  assert.deepEqual(sys.db.all("SELECT DISTINCT action FROM audit_logs WHERE action LIKE 'Đăng%' ORDER BY action").map(r => r.action), ["Đăng nhập"]); assert.equal(sys.db.get("SELECT COUNT(*) AS n FROM login_alerts").n + sys.db.get("SELECT COUNT(*) AS n FROM user_devices").n, 0);
});
