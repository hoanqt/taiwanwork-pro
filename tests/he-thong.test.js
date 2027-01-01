const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { mapMessage } = require("../server/zalo/zca-adapter");
const { LocalModel } = require("../server/agent/llm");
const { Agent } = require("../server/agent");
const { BackupService } = require("../server/backup");
const { FakeZalo, msg, order } = require("./zalo-gia");

const PASS = "mat-ma-thu-8642";
const wait = ms => new Promise(r => setTimeout(r, ms));

async function boot({ dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-")), zalo = new FakeZalo(), setup = true } = {}) {
  const config = { ...loadConfig({}), dataDir: dir };
  const errors = [];
  const sys = createSystem(config, { adapter: zalo, model: null, env: {}, log: (...a) => errors.push(a.map(String).join(" ")), zaloOptions: { pageDelayMs: 0, retryMs: [20] } });
  const server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, url, { token, body, headers = {}, raw } = {}) => {
    const r = await fetch(base + url, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: raw || (body ? JSON.stringify(body) : undefined) });
    const type = r.headers.get("content-type") || "";
    return { status: r.status, headers: r.headers, data: type.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  const w = { dir, zalo, sys, call, base, errors, tokens: {}, users: {} };
  w.login = async (phone, password = PASS) => (await call("POST", "/auth/login", { body: { phone, password } })).data.token;
  if (setup) {
    const r = await call("POST", "/auth/setup", { body: { code: sys.setup.code, name: "Giám Đốc Thử", phone: "0900000001", password: PASS } });
    assert.equal(r.status, 200, JSON.stringify(r.data)); w.tokens.super_admin = r.data.token; w.users.super_admin = r.data.user;
  }
  w.mk = async (role, phone) => {
    const c = await call("POST", "/admin/users", { token: w.tokens.super_admin, body: { name: `Người ${role}`, phone, role, password: PASS } }); assert.equal(c.status, 201, JSON.stringify(c.data));
    const t = await w.login(phone); const p = await call("POST", "/auth/password", { token: t, body: { current: PASS, next: PASS + "x" } }); assert.equal(p.status, 200, JSON.stringify(p.data));
    w.tokens[role] = t; w.users[role] = c.data.user;
  };
  w.connect = async () => { await call("POST", "/admin/zalo/qr", { token: w.tokens.super_admin }); for (let i = 0; i < 50 && !sys.zalo.connected; i++) await wait(5); assert.ok(sys.zalo.connected); };
  w.addGroups = ids => call("POST", "/admin/groups", { token: w.tokens.super_admin, body: { ids } });
  w.scan = async (body = {}, token = w.tokens.super_admin) => { const r = await call("POST", "/admin/scans", { token, body }); if (r.status !== 202) return r; await sys.scanner.promise; return (await call("GET", `/admin/scans/${r.data.id}`, { token })).data; };
  w.stop = async () => { server.close(); server.closeAllConnections(); await sys.stop(); };
  w.set = body => call("PATCH", "/admin/settings", { token: w.tokens.super_admin, body });
  return w;
}
const balanced = v => { for (const g of [...v.groups, v.total]) assert.equal(g.found, g.published + g.duplicate + g.pending + g.expired + g.error, JSON.stringify(g)); };

test("Thiết lập lần đầu cần đúng mã và chỉ làm được một lần", async () => {
  const w = await boot({ setup: false });
  const body = { name: "Kẻ Lạ", phone: "0911111111", password: PASS };
  assert.equal((await w.call("POST", "/auth/setup", { body: { ...body, code: "00000000" } })).status, 403);
  assert.equal((await w.call("POST", "/auth/setup", { body: { ...body, code: w.sys.setup.code, password: "12345678" } })).status, 400);
  const code = w.sys.setup.code;
  assert.equal((await w.call("POST", "/auth/setup", { body: { ...body, code } })).status, 200);
  assert.equal((await w.call("POST", "/auth/setup", { body: { ...body, phone: "0922222222", code } })).status, 409);
  assert.ok(!fs.existsSync(path.join(w.dir, "MA-THIET-LAP.txt")));
  await w.stop();
});

test("Phân quyền: mọi API đều chặn khách và chặn đúng vai trò", async t => {
  const w = await boot();
  let i = 2; for (const r of ["manager", "recruiter", "editor", "viewer"]) await w.mk(r, `090000000${i++}`);
  const { PERMISSIONS } = require("../server/permissions");
  const app = createApp(w.sys); const routes = app.locals.routes;
  assert.ok(routes.length > 50);
  await t.test("khách không đăng nhập: 401 ở mọi API nội bộ", async () => {
    for (const r of routes.filter(r => r.access !== "public")) {
      const res = await w.call(r.method, r.url.replace("/api", "").replace(/:\w+/g, "999999"), { body: r.method === "GET" || r.method === "DELETE" ? undefined : {} });
      assert.equal(res.status, 401, `${r.method} ${r.url}`);
    }
    const open = routes.filter(r => r.access === "public").map(r => r.url);
    assert.ok(open.every(u => /^\/api\/(health|public|agent|auth\/(state|setup|login))/.test(u)), open.join());
  });
  await t.test("vai trò không có quyền: 403 ở máy chủ", async () => {
    let checked = 0;
    for (const r of routes.filter(r => PERMISSIONS[r.access])) for (const role of ["manager", "recruiter", "editor", "viewer"]) {
      if (PERMISSIONS[r.access].includes(role)) continue;
      const res = await w.call(r.method, r.url.replace("/api", "").replace(/:\w+/g, "999999"), { token: w.tokens[role], body: r.method === "GET" || r.method === "DELETE" ? undefined : {} });
      assert.equal(res.status, 403, `${role} ${r.method} ${r.url}`); checked++;
    }
    assert.ok(checked > 50);
  });
  await t.test("khóa tài khoản đang đăng nhập: mất quyền ngay", async () => {
    assert.equal((await w.call("GET", "/admin/orders", { token: w.tokens.viewer })).status, 200);
    await w.call("PATCH", `/admin/users/${w.users.viewer.id}`, { token: w.tokens.super_admin, body: { status: "locked" } });
    assert.equal((await w.call("GET", "/admin/orders", { token: w.tokens.viewer })).status, 401);
    assert.equal((await w.call("POST", "/auth/login", { body: { phone: "0900000005", password: PASS + "x" } })).status, 403);
  });
  await t.test("đổi vai trò có hiệu lực ngay với phiên đang mở", async () => {
    assert.equal((await w.call("GET", "/admin/audit", { token: w.tokens.manager })).status, 200);
    await w.call("PATCH", `/admin/users/${w.users.manager.id}`, { token: w.tokens.super_admin, body: { role: "viewer" } });
    assert.equal((await w.call("GET", "/admin/audit", { token: w.tokens.manager })).status, 403);
  });
  await t.test("không tự nâng quyền, không mất Super Admin cuối cùng", async () => {
    const me = await w.call("PATCH", "/auth/me", { token: w.tokens.recruiter, body: { role: "super_admin", status: "active", name: "Tên Mới" } });
    assert.equal(me.data.user.role, "recruiter"); assert.equal(me.data.user.name, "Tên Mới");
    const id = w.users.super_admin.id;
    for (const body of [{ role: "viewer" }, { status: "locked" }]) assert.equal((await w.call("PATCH", `/admin/users/${id}`, { token: w.tokens.super_admin, body })).status, 403);
    w.sys.users.update; const other = { id: "khac", name: "Khác" };
    assert.throws(() => w.sys.users.update(other, id, { role: "viewer" }), /ít nhất một Super Admin/);
    assert.equal(w.sys.users.byId(id).role, "super_admin");
  });
  await t.test("nhân viên tuyển dụng tạo được đơn chờ duyệt nhưng không đăng được", async () => {
    const o = { title: "Đơn thử", industry: "CNC", region: "Đài Trung", total_slots: 3, base_salary_ntd: 31000 };
    assert.equal((await w.call("POST", "/admin/orders", { token: w.tokens.recruiter, body: { ...o, publish: true } })).status, 403);
    const c = await w.call("POST", "/admin/orders", { token: w.tokens.recruiter, body: o }); assert.equal(c.data.order.status, "pending");
    await w.call("POST", `/admin/orders/${c.data.order.id}/publish`, { token: w.tokens.editor });
    assert.equal((await w.call("PATCH", `/admin/orders/${c.data.order.id}`, { token: w.tokens.recruiter, body: { title: "Sửa lén" } })).status, 403);
  });
  await t.test("mật khẩu không bao giờ lộ và nhật ký không sửa được", async () => {
    const all = JSON.stringify([(await w.call("GET", "/admin/users", { token: w.tokens.super_admin })).data, (await w.call("GET", "/admin/audit", { token: w.tokens.super_admin })).data]);
    assert.doesNotMatch(all, /scrypt\$|password_hash|mat-ma-thu/);
    assert.throws(() => w.sys.db.run("DELETE FROM audit_logs"), /chỉ được thêm/); assert.throws(() => w.sys.db.run("UPDATE audit_logs SET action='x'"), /chỉ được thêm/);
  });
  await w.stop();
});

test("Đăng nhập sai nhiều lần bị chặn, kể cả gửi song song", async () => {
  const w = await boot();
  const r = await Promise.all(Array.from({ length: 12 }, () => w.call("POST", "/auth/login", { body: { phone: "0900000001", password: "sai-mat-khau-1" } })));
  assert.equal(r.filter(x => x.status === 401).length, 5); assert.equal(r.filter(x => x.status === 429).length, 7);
  await w.stop();
});

test("Quét: chỉ nhóm được thêm, đếm đúng, báo cáo từng nhóm", async t => {
  const w = await boot(); const z = w.zalo;
  z.joined = [{ id: "A", name: "Nhóm A", member_count: 10 }, { id: "B", name: "Nhóm B", member_count: 5 }, { id: "C", name: "Nhóm Trống", member_count: 2 }, { id: "LA", name: "Nhóm Lạ", member_count: 99 }];
  assert.equal((await w.scan()).status, 409, "chưa có nhóm thì không quét");
  const health = async () => (await w.call("GET", "/health")).data;
  assert.equal((await health()).zalo, false, "chưa nối Zalo thì mục kiểm tra từ xa phải nói thật");
  await w.connect();
  const h = await health(); assert.equal(h.zalo, true); assert.deepEqual(Object.keys(h).sort(), ["ok", "version", "zalo"], "mục này ai cũng xem được, không thêm gì khác");
  assert.equal((await w.addGroups(["KHONG-CO"])).status, 400);
  await w.addGroups(["A", "B", "C"]);
  const same = order({ code: "MS 5001", company: "Xưởng Trùng" });
  z.messages = [msg("A", same, 5), msg("A", order({ salary: null }), 4), msg("A", "Chào cả nhà buổi sáng"), msg("A", "", 3, { kind: "image" }), msg("A", order({ extra: "Hạn nộp hồ sơ: 01/01/2025" })),
    msg("B", same + "\n🔥🔥", 2), msg("B", `${order({ code: "MS 5101" })}\n\n${order({ code: "MS 5102" })}`), msg("LA", order({ code: "MS 6666", company: "NHÓM LẠ" }))];
  z.session.h.onMessage(msg("LA", order({ code: "MS 6667" })));
  let first;
  await t.test("tự động đăng tắt: đơn đủ thông tin nằm ở Chờ duyệt", async () => {
    first = await w.scan(); balanced(first);
    const g = Object.fromEntries(first.groups.map(x => [x.name, x]));
    assert.deepEqual([g["Nhóm A"].found, g["Nhóm A"].pending, g["Nhóm A"].expired, g["Nhóm A"].ignored, g["Nhóm A"].images], [3, 2, 1, 1, 1]);
    assert.deepEqual([g["Nhóm B"].found, g["Nhóm B"].pending, g["Nhóm B"].duplicate], [3, 2, 1]);
    assert.deepEqual([g["Nhóm Trống"].found, g["Nhóm Trống"].messages, g["Nhóm Trống"].status], [0, 0, "done"], "nhóm trống phải ra 0, không tự sinh đơn");
    assert.equal(first.total.published, 0);
  });
  await t.test("nhóm ngoài danh sách không được đọc và không được lưu", () => {
    assert.ok(!z.fetchCalls.includes("LA"));
    assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM zalo_messages WHERE group_id='LA'").n, 0);
    assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM orders WHERE raw_text LIKE '%NHÓM LẠ%' OR code LIKE 'MS 666%'").n, 0);
  });
  await t.test("tin không ghi lương: lấy mức công ty quy định và đánh dấu tạm ghi, không tự điền số khác", () => {
    const o = w.sys.db.all("SELECT * FROM orders WHERE salary_assumed=1"); assert.equal(o.length, 1); assert.equal(o[0].base_salary_ntd, 30900); assert.doesNotMatch(o[0].pending_reasons_json, /Lương cơ bản/); assert.equal(o[0].total_income_min_ntd, null);
    assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM orders WHERE base_salary_ntd IS NULL").n, 0);
  });
  await t.test("quét lại cùng dữ liệu: 0 đơn mới", async () => {
    const a = await w.scan(); assert.equal(a.total.found, 0);
    const b = await w.scan({ window: "7d" }); balanced(b); assert.equal(b.total.published + b.total.pending, 0); assert.equal(b.total.duplicate, 5);
  });
  await t.test("bấm vào con số xem được danh sách và đơn gốc", async () => {
    const r = await w.call("GET", `/admin/scans/${first.id}/items?group=B&result=duplicate`, { token: w.tokens.super_admin });
    assert.equal(r.data.total, 1); assert.equal(r.data.items[0].dup_code, "MS 5001"); assert.match(r.data.items[0].reason, /Nhóm A/);
  });
  await t.test("bật tự động đăng: đơn đủ và mới thì lên web, không lộ người đăng", async () => {
    await w.set({ auto_publish: true }); z.messages.push(msg("A", order({ code: "MS 5200" }), 0.1));
    const v = await w.scan(); assert.equal(v.total.published, 1); { const x = w.sys.db.get("SELECT source_name, group_name, source_officer FROM orders WHERE source='zalo' ORDER BY id DESC LIMIT 1"); assert.equal(x.source_name, x.group_name); assert.equal(x.source_officer, "Chị Đầu Mối"); }
    const pub = JSON.stringify((await w.call("GET", "/public/orders")).data);
    assert.equal(JSON.parse(pub).count, 1); assert.doesNotMatch(pub, /MS 5200|0988|777 ?666|chị Hoa|Đầu Mối|Nhóm A|raw_text|group_/);
  });
  await t.test("lương dưới mức tối thiểu, cùng mã khác nội dung: không tự đăng", async () => {
    z.messages.push(msg("A", order({ code: "MS 5300", salary: "28.590" }), 0.05), msg("A", order({ code: "MS 5200", salary: "33.000" }), 0.04));
    const v = await w.scan(); assert.equal(v.total.pending, 2); assert.equal(v.total.published, 0);
    const it = (await w.call("GET", `/admin/scans/${v.id}/items`, { token: w.tokens.super_admin })).data.items.map(i => i.reason).join("|");
    assert.match(it, /tối thiểu/); assert.match(it, /Cùng mã với đơn MS 5200/);
    assert.equal(w.sys.db.get("SELECT base_salary_ntd AS n FROM orders WHERE code='MS 5200' AND status='published'").n, 31000, "không ghi đè đơn đang đăng");
  });
  await t.test("gỡ nhóm: đơn vào Lưu trữ, rời web, khôi phục được, quét lại không mọc lại", async () => {
    const r = await w.call("DELETE", "/admin/groups/A", { token: w.tokens.super_admin }); assert.ok(r.data.archived >= 3);
    assert.equal((await w.call("GET", "/public/orders")).data.count, 0);
    assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM zalo_messages WHERE group_id='A'").n, 0);
    const o = w.sys.db.get("SELECT id FROM orders WHERE code='MS 5200' AND base_salary_ntd=31000");
    const back = await w.call("POST", `/admin/orders/${o.id}/restore`, { token: w.tokens.super_admin }); assert.equal(back.data.order.status, "pending");
    assert.equal((await w.call("POST", `/admin/orders/${o.id}/publish`, { token: w.tokens.super_admin })).data.order.status, "published");
  });
  await t.test("xuất Excel mở được", async () => {
    const x = await w.call("GET", "/admin/scans/export.xlsx", { token: w.tokens.super_admin }); assert.equal(x.status, 200); assert.equal(x.data.subarray(0, 2).toString(), "PK");
  });
  assert.deepEqual(w.errors, []);
  await w.stop();
});

test("Quét: một tiến trình, tiến độ, hủy, nhóm lỗi, thời gian dự kiến", async t => {
  const w = await boot(); const z = w.zalo; await w.mk("recruiter", "0900000009");
  z.joined = ["A", "B", "C"].map(id => ({ id, name: `Nhóm ${id}`, member_count: 1 })); await w.connect(); await w.addGroups(["A", "B", "C"]);
  for (const g of ["A", "B", "C"]) for (let i = 0; i < 4; i++) z.messages.push(msg(g, order(), i + 1));
  const tk = w.tokens.super_admin;
  assert.equal((await w.call("POST", "/admin/scans/estimate", { token: tk, body: {} })).data.estimated_ms, null, "chưa có dữ liệu thì không bịa thời gian");
  await t.test("hai người bấm cùng lúc: chỉ một lần quét", async () => {
    z.delay = 30;
    const r = await Promise.all([w.call("POST", "/admin/scans", { token: tk, body: {} }), w.call("POST", "/admin/scans", { token: w.tokens.recruiter, body: {} })]);
    assert.deepEqual(r.map(x => x.status).sort(), [202, 409]);
    await wait(45);
    const cur = (await w.call("GET", "/admin/scans/current", { token: w.tokens.recruiter })).data.scan;
    assert.equal(cur.status, "running"); assert.ok(cur.progress.percent >= 0 && cur.progress.elapsed_ms > 0 && cur.progress.group_total === 3);
    await w.sys.scanner.promise; assert.equal((await w.call("GET", "/admin/scans/current", { token: tk })).data.scan, null);
    const v = (await w.call("GET", `/admin/scans/${cur.id}`, { token: tk })).data; balanced(v); assert.equal(v.total.found, 12); assert.ok(v.duration_ms >= 0);
  });
  await t.test("có dữ liệu rồi thì đưa ra thời gian dự kiến", async () => { assert.ok((await w.call("POST", "/admin/scans/estimate", { token: tk, body: {} })).data.estimated_ms >= 1000); });
  await t.test("một nhóm lỗi: các nhóm khác vẫn xong", async () => {
    z.delay = 0; z.failGroups.add("B"); z.messages.push(msg("C", order(), 0.1));
    const v = await w.scan(); const g = Object.fromEntries(v.groups.map(x => [x.group_id, x]));
    assert.equal(v.status, "done"); assert.equal(g.B.status, "error"); assert.match(g.B.note, /Zalo không trả tin cũ/); assert.equal(g.A.status, "done"); assert.equal(g.C.found, 1); z.failGroups.clear();
  });
  await t.test("hủy giữa chừng: dừng và có báo cáo phần đã làm", async () => {
    z.delay = 40; const s = (await w.call("POST", "/admin/scans", { token: tk, body: { window: "7d" } })).data;
    await wait(50); assert.equal((await w.call("POST", `/admin/scans/${s.id}/cancel`, { token: tk })).status, 200); await w.sys.scanner.promise;
    const v = (await w.call("GET", `/admin/scans/${s.id}`, { token: tk })).data; assert.equal(v.status, "cancelled"); balanced(v); assert.ok(v.groups.some(g => g.status === "cancelled"));
    assert.equal((await w.call("POST", `/admin/scans/${s.id}/cancel`, { token: tk })).status, 409); z.delay = 0;
  });
  await t.test("tạm dừng nhóm thì không quét nhóm đó", async () => {
    await w.call("PATCH", "/admin/groups/A", { token: tk, body: { status: "paused" } }); z.fetchCalls.length = 0;
    const v = await w.scan(); assert.deepEqual(v.groups.map(g => g.group_id), ["B", "C"]); assert.ok(!z.fetchCalls.includes("A"));
    z.session.h.onMessage(msg("A", order())); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM zalo_messages WHERE group_id='A' AND processed_at IS NULL").n, 0);
    assert.equal((await w.call("POST", "/admin/scans", { token: tk, body: { group_ids: ["A"] } })).status, 400);
  });
  await w.stop();
});

test("Zalo: phiên được mã hóa, tự nối lại, bị đá thì báo rõ", async () => {
  const w = await boot(); const z = w.zalo, tk = w.tokens.super_admin; await w.connect();
  const raw = w.sys.db.get("SELECT value FROM settings WHERE key='zalo_session'").value; assert.doesNotMatch(raw, /bi-mat-cookie/);
  assert.doesNotMatch(JSON.stringify((await w.call("GET", "/admin/zalo", { token: tk })).data), /cookie/);
  z.session.h.onClosed("network"); assert.equal(w.sys.zalo.connected, false); await wait(60); assert.equal(w.sys.zalo.connected, true, "tự nối lại");
  z.session.h.onClosed("duplicate"); assert.match(w.sys.zalo.message, /Zalo Web ở nơi khác/); await wait(60); assert.equal(w.sys.zalo.connected, false, "không giành kết nối");
  assert.equal((await w.scan()).status, 409);
  const id = w.sys.zalo.status().nicks[0].id; assert.equal((await w.call("POST", `/admin/zalo/nick/${id}/reconnect`, { token: tk })).status, 200); await wait(10); assert.equal(w.sys.zalo.connected, true);
  z.session.h.onClosed("kicked"); assert.equal(w.sys.zalo.hasSavedSession(), false); assert.equal(w.sys.db.get("SELECT value FROM settings WHERE key='zalo_session'"), undefined);
  await w.stop();
});

test("Tắt máy rồi bật lại: dữ liệu còn nguyên, lần quét dở được đánh dấu", async () => {
  const w = await boot(); w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 1 }]; await w.connect(); await w.addGroups(["A"]);
  w.zalo.messages = [msg("A", order({ code: "MS 5900" }))]; await w.scan();
  await w.stop();
  const { Database } = require("../server/db"); const d = new Database(path.join(w.dir, "taiwanwork.sqlite")); d.insert("scans", { status: "running", window: "new", started_at: new Date().toISOString() }); d.close();
  const w2 = await boot({ dir: w.dir, zalo: w.zalo, setup: false });
  const t2 = await w2.login("0900000001");
  assert.equal((await w2.call("GET", "/admin/orders", { token: t2 })).data.counts.pending, 1);
  const scans = (await w2.call("GET", "/admin/scans", { token: t2 })).data; assert.equal(scans.total, 2); assert.equal(scans.scans[0].status, "interrupted");
  assert.equal((await w2.call("GET", "/auth/me", { token: w.tokens.super_admin })).status, 200, "phiên đăng nhập còn hiệu lực");
  await w2.sys.zalo.start(); assert.ok(w2.sys.zalo.connected, "dùng lại phiên Zalo đã lưu");
  await w2.stop();
});

test("Sao lưu tạo được, kiểm tra được, tên lạ bị chặn", async () => {
  const w = await boot(); const tk = w.tokens.super_admin;
  const b = await w.call("POST", "/admin/backups", { token: tk }); assert.equal(b.status, 200, JSON.stringify(b.data));
  BackupService.verify(w.sys.backup.path(b.data.name));
  const dl = await w.call("GET", `/admin/backups/${b.data.name}`, { token: tk }); assert.equal(dl.data.subarray(0, 15).toString(), "SQLite format 3");
  assert.equal((await w.call("GET", `/admin/backups/${encodeURIComponent("../secret.key")}`, { token: tk })).status, 400);
  await w.stop();
});

test("Đơn: sửa cùng lúc, trùng khi nhập tay, hết hạn tự đóng, liên hệ công khai", async () => {
  const w = await boot(); const tk = w.tokens.super_admin;
  const o = { code: "ms 1", title: "Đơn A", company_name: "Xưởng A", industry: "CNC", region: "Đài Trung", total_slots: 3, base_salary_ntd: 31000, publish: true, deadline: "2099-01-01" };
  const a = (await w.call("POST", "/admin/orders", { token: tk, body: o })).data.order;
  const dup = await w.call("POST", "/admin/orders", { token: tk, body: o }); assert.equal(dup.status, 409); assert.equal(dup.data.order_id, a.id);
  assert.equal((await w.call("PATCH", `/admin/orders/${a.id}`, { token: tk, body: { version: a.version, title: "Đơn A2" } })).status, 200);
  assert.equal((await w.call("PATCH", `/admin/orders/${a.id}`, { token: tk, body: { version: a.version, title: "Đơn A3" } })).data.code, "STALE");
  assert.equal((await w.call("PATCH", `/admin/orders/${a.id}`, { token: tk, body: { total_slots: null } })).data.code, "MISSING_FIELDS");
  assert.equal((await w.call("POST", "/public/contact", { body: { order_id: a.id } })).status, 503);
  await w.set({ hotline_phone: "0900000009", hotline_name: "Tư vấn" });
  assert.equal((await w.call("POST", "/public/contact", { body: { order_id: a.id } })).data.phone, "0900000009");
  assert.deepEqual((await w.call("GET", "/public/meta")).data.hotlines, ["0900000009"]);
  await w.set({ hotline_phone_2: "0900 000 008" }); const two = (await w.call("POST", "/public/contact", { body: {} })).data;
  assert.deepEqual([two.phone, two.more.map(x => x.phone)], ["0900000009", ["0900000008"]]); assert.deepEqual((await w.call("GET", "/public/meta")).data.hotlines, ["0900000009", "0900000008"]);
  await w.set({ hotline_phone: "" }); assert.equal((await w.call("POST", "/public/contact", { body: {} })).data.phone, "0900000008", "chỉ có số 2 vẫn liên hệ được");
  assert.equal((await w.call("PATCH", "/admin/settings", { token: tk, body: { hotline_phone_2: "12345" } })).status, 400);
  // Chọn cán bộ nào phụ trách thì khách bấm Liên hệ gặp đúng người đó, kể cả khi người đó không nằm trong mục Cán bộ trên web.
  const mk = async (name, phone) => (await w.call("POST", "/admin/users", { token: tk, body: { name, phone, role: "recruiter", password: PASS } })).data, pubOrder = async () => (await w.call("GET", `/public/orders/${a.id}`)).data.order;
  await mk("Cán Bộ Một", "0911111111"); await mk("Cán Bộ Hai", "0922222222");
  const offs = (await w.call("GET", "/admin/meta", { token: tk })).data.officers, idOf = ph => offs.find(x => x.phone === ph).id;
  for (const ph of ["0911111111", "0922222222"]) {
    const cur = w.sys.orders.byId(a.id); assert.equal((await w.call("PATCH", `/admin/orders/${a.id}`, { token: tk, body: { version: cur.version, officer_id: idOf(ph) } })).status, 200);
    const seen = await pubOrder(); assert.ok(seen.officer.name.startsWith("Cán Bộ")); assert.ok(!JSON.stringify([seen, (await w.call("GET", "/public/orders")).data]).includes(ph), "thông tin đơn không được lộ số cán bộ"); assert.equal((await w.call("POST", "/public/contact", { body: { order_id: a.id } })).data.phone, ph);
  }
  assert.ok(!(await w.call("GET", "/public/officers")).data.officers.some(x => x.name === "Cán Bộ Hai"), "không tự đưa vào mục Cán bộ");
  assert.notEqual((await w.call("POST", "/public/contact", { body: { officer_id: idOf("0922222222") } })).data.phone, "0922222222", "không dò được số người không công khai và không phụ trách đơn được hỏi");
  w.sys.db.run("UPDATE users SET status='locked' WHERE phone='0922222222'"); assert.equal((await pubOrder()).officer, null, "cán bộ bị khóa thì quay về hotline"); assert.equal((await w.call("POST", "/public/contact", { body: { order_id: a.id } })).data.phone, "0900000008");
  w.sys.db.run("UPDATE orders SET deadline='2020-01-01' WHERE id=?", a.id); w.sys.jobs.hourly(); assert.equal(w.sys.orders.byId(a.id).status, "closed");
  await w.stop();
});

test("Nguồn lấy đơn và cán bộ nguồn: lưu, sửa, tìm được, đơn Zalo điền sẵn, không lộ ra web", async () => {
  const w = await boot(); const tk = w.tokens.super_admin;
  const body = { title: "Đơn có nguồn", company_name: "Xưởng N", industry: "CNC", region: "Đài Trung", total_slots: 3, base_salary_ntd: 30000, publish: true, source_name: "Công ty Nguồn Thử", source_officer: "Chị Hoa  0912 000 111" };
  const o = (await w.call("POST", "/admin/orders", { token: tk, body })).data.order;
  assert.deepEqual([o.source_name, o.source_officer], ["Công ty Nguồn Thử", "Chị Hoa 0912 000 111"], "giữ nguyên số điện thoại");
  const pub = JSON.stringify([(await w.call("GET", "/public/orders")).data, (await w.call("GET", `/public/orders/${o.id}`)).data, (await w.call("POST", "/agent", { body: { message: `cho xem đơn ${o.code}` } })).data]);
  assert.match(pub, /Đơn có nguồn/); assert.doesNotMatch(pub, /Nguồn Thử|Chị Hoa|0912|source_/, "khách không thấy nguồn");
  const e = (await w.call("PATCH", `/admin/orders/${o.id}`, { token: tk, body: { version: o.version, source_officer: "Anh Nam" } })).data.order || (await w.call("GET", `/admin/orders/${o.id}`, { token: tk })).data.order;
  assert.deepEqual([e.source_name, e.source_officer], ["Công ty Nguồn Thử", "Anh Nam"]);
  assert.equal((await w.call("GET", `/admin/orders?status=all&q=${encodeURIComponent("anh nam")}`, { token: tk })).data.total, 1, "tìm theo cán bộ nguồn");
  assert.deepEqual((await w.call("GET", "/admin/meta", { token: tk })).data.order_sources, { names: ["Công ty Nguồn Thử"], officers: ["Anh Nam"] });
  await w.stop();
});

test("Quét Zalo: nguồn lấy đơn là tên nhóm, tên cán bộ là tên Zalo của đúng người đăng từng tin", async () => {
  const w = await boot(); const z = w.zalo; z.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]);
  z.names = { u9: "Bích T4 Đài Loan" };
  z.messages = [msg("A", order({ code: "MS 9101" }), 3, { sender_uid: "u7", sender_name: "Hoa Xuân T&G" }), msg("A", order({ code: "MS 9102" }), 2, { sender_uid: "u9", sender_name: "" }), msg("A", order({ code: "MS 9103" }), 1, { sender_uid: "u0", sender_name: "" })];
  await w.scan();
  const got = Object.fromEntries((await w.call("GET", "/admin/orders?status=all", { token: w.tokens.super_admin })).data.orders.map(o => [o.code, [o.source_name, o.source_officer]]));
  assert.deepEqual(got, { "MS 9101": ["Nhóm A", "Hoa Xuân T&G"], "MS 9102": ["Nhóm A", "Bích T4 Đài Loan"], "MS 9103": ["Nhóm A", ""] });
  assert.ok(!JSON.stringify((await w.call("GET", "/public/orders")).data).includes("Hoa Xuân T&G"), "trang công khai không lộ tên người đăng");
  await w.stop();
});

test("Nguồn đơn: biết ai đăng tin, nhóm nào, ai lấy về, ai cũng đăng lại; tìm và lọc theo từng người; khách không thấy", async () => {
  const w = await boot(); await w.mk("recruiter", "0900000012"); await w.mk("viewer", "0900000013"); const z = w.zalo, tk = w.tokens.super_admin; z.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }, { id: "B", name: "Nhóm B", member_count: 9 }, { id: "C", name: "Nhóm Trống", member_count: 2 }]; await w.connect(); await w.addGroups(["A", "B", "C"]);
  const same = order({ code: "MS 9201" });
  z.messages = [msg("A", same, 5, { sender_uid: "u7", sender_name: "Hoa Xuân" }), msg("B", same, 3, { sender_uid: "u8", sender_name: "Lan Cò" }), msg("B", order({ code: "MS 9202", company: "Nhà máy Bình Minh" }), 2, { sender_uid: "u8", sender_name: "Lan Cò" })];
  await w.scan(); await w.scan();
  const paste = (await w.call("POST", "/admin/orders", { token: w.tokens.recruiter, body: { title: "Đơn dán tay", company_name: "Xưởng Tay", industry: "CNC", region: "Đài Trung", total_slots: 2, base_salary_ntd: 31000, source_name: "Đối tác Sao Mai", source_officer: "Anh Bảy" } })).data.order;
  const list = async q => (await w.call("GET", `/admin/orders?${new URLSearchParams({ status: "all", ...q })}`, { token: tk })).data, codes = r => r.orders.map(o => o.code).sort();
  const admin = w.sys.db.get("SELECT name FROM users WHERE role='super_admin'").name, rec = w.sys.db.get("SELECT name FROM users WHERE role='recruiter'").name;

  const o = (await list({ q: "MS 9201" })).orders[0].origin;
  assert.deepEqual([o.poster, o.source_name, o.importer, o.how, o.group_added_by], ["Hoa Xuân", "Nhóm A", admin, "scan", admin]);
  assert.deepEqual(o.again.map(x => [x.poster, x.group_name, x.times]), [["Lan Cò", "Nhóm B", 1]], "quét hai lần vẫn chỉ tính một lần đăng lại");
  assert.deepEqual([paste.origin.poster, paste.origin.source_name, paste.origin.importer, paste.origin.how], ["Anh Bảy", "Đối tác Sao Mai", rec, "manual"]);

  assert.deepEqual(codes(await list({ q: "lan co" })), ["MS 9201", "MS 9202"], "tìm người đăng ra cả đơn người đó đăng lại, gõ không dấu cũng được");
  assert.deepEqual(codes(await list({ q: "cò bình minh" })), ["MS 9202"], "gõ nhiều từ, không cần đúng thứ tự");
  assert.deepEqual(codes(await list({ q: rec })), [paste.code]);
  const r = (await w.call("GET", "/admin/sources", { token: w.tokens.viewer })).data, row = n => r.rows.find(x => x.name === n);
  assert.deepEqual([row("Nhóm A").total, row("Nhóm B").total, row("Nhóm Trống").total, row("Đối tác Sao Mai").total], [1, 1, 0, 1]); assert.equal(row("Nhóm Trống").added_by, admin);
  assert.deepEqual(row("Nhóm B").sides.poster.map(x => [x.name, x.n]), [["Lan Cò", 1]]);
  for (const v of [["source", "group"], ["poster", "poster"], ["importer", "importer"]]) for (const x of r.facets[v[1]]) { const got = await list({ [v[0]]: x.key }); assert.equal(got.total, x.n, `lọc ${x.name} ra đúng số đơn đã báo`); assert.equal(Object.values(got.found).reduce((a, b) => a + b, 0), x.n); }
  assert.deepEqual((await w.call("GET", "/admin/sources?by=importer&q=" + encodeURIComponent(rec), { token: tk })).data.rows.map(x => [x.name, x.total]), [[rec, 1]]);
  assert.equal((await w.call("GET", "/admin/sources")).status, 401);
  const pub = JSON.stringify([(await w.call("GET", "/public/orders")).data, (await w.call("GET", "/public/meta")).data]); for (const x of ["Hoa Xuân", "Lan Cò", "Nhóm A", "Anh Bảy", "Sao Mai", "imported_by", "origin"]) assert.ok(!pub.includes(x), `khách không thấy ${x}`);
  await w.stop();
});

test("Tin cũ: quét thường không có thì nói rõ lý do, lấy từ điện thoại rồi tự quét ra đơn", async () => {
  const w = await boot(); const tk = w.tokens.super_admin, wait = ms => new Promise(r => setTimeout(r, ms));
  assert.equal((await w.call("POST", "/admin/zalo/phone-sync", { token: tk, body: { days: 3 } })).status, 409, "chưa kết nối Zalo");
  w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }, { id: "B", name: "Nhóm B", member_count: 5 }]; await w.connect();
  await w.call("POST", "/admin/groups", { token: tk, body: { ids: ["A", "B"] } });
  const v = await w.scan(); assert.equal(v.total.messages, 0); assert.ok(v.groups.every(g => /chỉ cho đọc tin từ lúc web kết nối/.test(g.note)), JSON.stringify(v.groups));

  w.zalo.phoneMessages = [msg("A", order({ code: "MS 8801" }), 40), msg("A", "chào cả nhà", 30), msg("A", order({ code: "MS 8802" }), 100), msg("RIENG", order({ code: "MS 9999" }), 10)];
  let go; w.zalo.phoneWait = new Promise(r => { go = r; });
  assert.equal((await w.call("POST", "/admin/zalo/phone-sync", { token: tk, body: { days: 15 } })).status, 400);
  assert.equal((await w.call("POST", "/admin/zalo/phone-sync", { token: tk, body: { days: 2 } })).status, 202); await wait(20);
  const mid = (await w.call("GET", "/admin/zalo/phone-sync", { token: tk })).data; assert.equal(mid.state, "running"); assert.match(mid.text, /Đồng bộ ngay/);
  assert.equal((await w.call("POST", "/admin/zalo/phone-sync", { token: tk, body: { days: 2 } })).status, 409, "không gọi điện thoại hai lần");
  go(); await w.sys.zalo.phonePromise; await w.sys.scanner.promise;
  const end = (await w.call("GET", "/admin/zalo/phone-sync", { token: tk })).data;
  assert.equal(end.state, "done"); assert.equal(end.saved, 2, "tin quá 2 ngày bị bỏ"); assert.match(end.message, /không có tin của: Nhóm B/);
  assert.deepEqual(w.zalo.phoneAsked.groupIds.sort(), ["A", "B"], "chỉ hỏi nhóm đang dùng"); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM zalo_messages WHERE group_id='RIENG'").n, 0);
  const found = (await w.call("GET", "/admin/orders?status=all", { token: tk })).data.orders; assert.deepEqual(found.map(o => o.code), ["MS 8801"], "tự quét ra đơn từ tin cũ"); assert.equal(found[0].source_officer, "Chị Đầu Mối");

  w.zalo.phoneFail = "The sync request was rejected on the phone"; await w.call("POST", "/admin/zalo/phone-sync", { token: tk, body: { days: 1 } }); await w.sys.zalo.phonePromise;
  assert.match((await w.call("GET", "/admin/zalo/phone-sync", { token: tk })).data.message, /từ chối trên điện thoại/);
  await w.mk("recruiter", "0900000022");
  assert.equal((await w.call("POST", "/admin/zalo/phone-sync", { token: w.tokens.recruiter, body: { days: 1 } })).status, 403);
  await w.stop();
});

test("Cầu nối Zalo: chỉ xin điện thoại nội dung nhóm đã chọn, đọc được chữ, chú thích ảnh và tên người gửi", async () => {
  const path = require("path"), dir = path.join(path.dirname(require.resolve("zca-js")), "sync"), asked = [];
  const conv = [{ convId: "gA", convType: 2, lastTs: 900 }, { convId: "gB", convType: 2, lastTs: 900 }, { convId: "ban", convType: 1, lastTs: 900 }];
  const m = (globalId, content, extra = {}) => ({ senderId: "s1", clientId: `9${globalId}`, globalId, timestamp: 500, msgType: 1, content, meta: { attachs: [], mentions: [] }, ...extra });
  const messages = [m("1", "Đơn CNC"), m("1", "Đơn CNC"), m("0", "{ngoặc thường"), m("3", JSON.stringify({ title: "", description: "Tuyển 5 nam" }), { msgType: 32 }), m("4", "", { msgType: 32, meta: { attachs: [{ title: "Chú thích ảnh" }], mentions: [] } })];
  const fakes = { "session.cjs": { SyncDeviceStatus: { Active: 1, Idle: 2, WaitingConfirm: 3, Confirmed: 4, BypassConfirmed: 5 }, SyncTaskPriority: { High: 0, Low: 2 }, runSyncSession: async (_c, _l, _z, _k, o) => { asked.push(o); o.onDeviceStatus(3); return { errors: [], chunks: [o.type] }; } }, "proto.cjs": { SyncConversationType: { Group: 2 }, decodeConversationChunk: () => ({ conversations: conv }), decodeMessageChunk: () => ({ partitions: [{ id: "group/gA", messages }, { id: "oneone/ban", messages }] }) }};
  const decoder = require("../server/zalo/zproto"), realLoad = decoder.loadZProto; decoder.loadZProto = async () => ({ generateKeyPair: () => ({}) });
  const old = {}; for (const [f, exports] of Object.entries(fakes)) { const id = path.join(dir, f); old[id] = require.cache[id]; require.cache[id] = { id, filename: id, loaded: true, exports }; }
  try {
    const { ZcaAdapter } = require("../server/zalo/zca-adapter"); const zca = require("zca-js"), login = zca.Zalo.prototype.login;
    zca.Zalo.prototype.login = async () => ({ getContext: () => ({}), listener: { on() {}, off() {}, sendRequest() {} }, decryptGlobalID: async ids => ({ data: Object.fromEntries(ids.map(i => [i, { gA: "gA", gB: "B", s1: "u77" }[i]])) }), getGroupMembersInfo: async () => ({ profiles: { u77: { displayName: "Chị Lan" } } }) });
    const steps = [], s = await new ZcaAdapter().restore({}); zca.Zalo.prototype.login = login;
    const r = await s.phoneHistory(["A"], 100, x => steps.push(x));
    assert.deepEqual(asked.map(a => a.queries.map(q => q.partition)), [[""], ["group/gA"]], "không xin nhóm khác hay chat riêng"); assert.ok(steps.includes("confirm"));
    // Zalo im lặng ở lần gọi đầu thì thử lại; im cả hai lần thì ngắt đường truyền để nối lại.
    const lib = require.cache[path.join(dir, "session.cjs")].exports, normal = lib.runSyncSession; let calls = 0, cutOff = 0; s.retryWait = 0; s.api.listener.ws = { terminate: () => cutOff++ };
    lib.runSyncSession = async (...x) => { if (!calls++) throw new Error("Request timed out (cmd 590)"); return normal(...x); }; assert.equal((await s.phoneHistory(["A"], 100)).messages.length, 4); assert.equal(cutOff, 0);
    lib.runSyncSession = async () => { throw new Error("Request timed out (cmd 590)"); }; await assert.rejects(s.phoneHistory(["A"], 100), /timed out/); assert.equal(cutOff, 1);
    assert.deepEqual(r.groups_found, ["A"]); assert.ok(r.messages.every(x => x.group_id === "A" && x.sender_name === "Chị Lan"));
    assert.deepEqual(r.messages.map(x => [x.msg_id, x.kind, x.text]), [["1", "text", "Đơn CNC"], ["c90", "text", "{ngoặc thường"], ["3", "image", "Tuyển 5 nam"], ["4", "image", "Chú thích ảnh"]]);
  } finally { decoder.loadZProto = realLoad; for (const [id, v] of Object.entries(old)) { if (v) require.cache[id] = v; else delete require.cache[id]; } }
});

test("Gọi điện thoại lấy tin cũ: Zalo chưa mở thì gọi lại, mở ra là thấy hộp hỏi; im mãi mới báo lỗi kèm dấu vết", async () => {
  // Chạy với phần đồng bộ thật của zca-js, chỉ giả đường truyền và điện thoại: điện thoại không giữ lại lời gọi lúc nó chưa mở Zalo.
  const { EventEmitter } = require("events"), decoder = require("../server/zalo/zproto"), realLoad = decoder.loadZProto; decoder.loadZProto = async () => ({ generateKeyPair: () => ({ publicKey: new Uint8Array(32), privateKey: new Uint8Array(32) }) });
  const zca = require("zca-js"), login = zca.Zalo.prototype.login, line = new EventEmitter(), sent = []; let phone = () => {};
  line.sendRequest = async (cmd, _sub, data) => { sent.push({ cmd, ...data }); if (cmd === 590) setTimeout(() => phone(data, status => line.emit("sync_event", { act: "transfer_status", data: { syncId: data.syncId, status } })), 1); return { code: 0, data: {} }; }; line.start = line.stop = () => {};
  zca.Zalo.prototype.login = async () => ({ getContext: () => ({}), listener: line, getOwnId: () => "7", fetchAccountInfo: async () => ({ profile: { displayName: "Zalo Thử", phoneNumber: "0900000321" } }), getAllGroups: async () => ({ gridVerMap: { g12: "1", 34: "1" } }) });
  try {
    const { ZcaAdapter } = require("../server/zalo/zca-adapter"), s = await new ZcaAdapter().restore({}), steps = []; s.listen({ onMessage() {}, onConnected() {}, onClosed() {} }); s.times = { silent: 15, idle: 30, confirm: 2000, call: 400 };
    assert.deepEqual(await s.account(), { uid: "7", name: "Zalo Thử", phone_tail: "321" }, "chỉ đưa ra 3 số cuối"); assert.deepEqual((await s.joinedIds()).sort(), ["12", "34"]);
    let turn = 0; phone = (_d, say) => { turn++; if (turn === 3) say(2); if (turn === 4) { say(3); setTimeout(() => say(6), 60); } };
    await assert.rejects(s.phoneHistory(["12"], 100, x => steps.push(x)), e => /rejected/.test(e.message) && /đã gọi 4 lần/.test(e.trace) && /transfer_status:2 transfer_status:3 transfer_status:6/.test(e.trace));
    assert.deepEqual(steps, ["silent", "silent", "sleeping", "sleeping", "confirm"]); const calls = sent.filter(x => x.cmd === 590); assert.equal(calls.length, 4); assert.equal(new Set(calls.map(x => x.syncId)).size, 4); assert.ok(calls.every(x => x.ussidx === 0), "gọi lại vẫn là yêu cầu đầu tiên"); assert.equal(sent.filter(x => x.cmd === 591).length, 4, "lần gọi cũ được đóng trước khi gọi lại");
    phone = () => {}; await assert.rejects(s.phoneHistory(["12"], 100), e => /did not answer/.test(e.message) && /không gì cả/.test(e.trace)); s.stop();
  } finally { zca.Zalo.prototype.login = login; decoder.loadZProto = realLoad; }
});

test("Trang quản trị biết đang nối nick nào; thêm nick khác không đụng nick đang chạy, nick không ở trong nhóm nào thì báo", async () => {
  const w = await boot(), z = w.zalo, tk = w.tokens.super_admin, status = async () => (await w.call("GET", "/admin/zalo", { token: tk })).data;
  z.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]); await wait(10);
  let v = await status(); assert.deepEqual([v.account.name, v.account.phone_tail, v.groups_missing, v.adding.state], ["Zalo Phụ Thử", "321", [], "done"]);
  z.steps = ["silent"]; z.phoneFail = "The phone did not answer the sync request, make sure it is online"; let go; z.phoneWait = new Promise(r => { go = r; });
  const run = (await w.call("POST", "/admin/zalo/phone-sync", { token: tk, body: { days: 3 } })).data; assert.match(run.text, /Zalo "Zalo Phụ Thử" \(số cuối 321\)/); go(); await w.sys.zalo.phonePromise;
  const end = (await w.call("GET", "/admin/zalo/phone-sync", { token: tk })).data; assert.equal(end.phone_side, true); assert.match(end.message, /Zalo Phụ Thử.*không trả lời/);

  // Bỏ dở: nick đang chạy vẫn nghe tin.
  z.autoLogin = false; const old = z.session; let r = await w.call("POST", "/admin/zalo/qr", { token: tk }); assert.equal(r.status, 200); await wait(5); v = await status(); assert.equal(v.state, "connected"); assert.equal(v.adding.state, "waiting_qr"); assert.match(v.adding.qr, /^data:image/);
  await w.mk("recruiter", "0900000022"); assert.equal((await w.call("GET", "/admin/zalo", { token: w.tokens.recruiter })).data.adding, null, "chỉ Super Admin thấy mã QR");
  const drop = z.finish; await w.call("POST", "/admin/zalo/qr/cancel", { token: tk }); drop(); await wait(10); v = await status(); assert.deepEqual([v.state, v.adding, v.nicks.length, old.stopped], ["connected", null, 1, false]);
  old.h.onMessage(msg("A", order({ code: "MS 9101" }))); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM zalo_messages").n, 1);

  // Thêm nick thứ hai, khóa nick đầu: lỗi của lần gọi trước không còn, nhóm không nick nào có thì được báo.
  await w.call("POST", "/admin/zalo/qr", { token: tk }); await wait(5); z.account = { uid: "2", name: "Zalo Mới", phone_tail: null }; z.joined = [{ id: "B", name: "Nhóm B", member_count: 5 }]; z.finish(); await wait(20);
  assert.equal(old.stopped, false); assert.equal(w.sys.zalo.phoneStatus().state, "idle"); v = await status(); await w.call("DELETE", `/admin/zalo/nick/${v.nicks[0].id}`, { token: tk }); v = await status(); assert.deepEqual([v.state, v.account.name, v.groups_missing, old.stopped], ["connected", "Zalo Mới", ["Nhóm A"], true]);
  // Zalo không trả tên khi nối lại: vẫn giữ tên đã biết.
  z.account = { uid: "2", name: "", phone_tail: null }; z.session.h.onClosed("network"); await wait(60); assert.equal((await status()).account.name, "Zalo Mới");
  await w.stop();
});

test("Bộ giải mã tin cũ: tệp lạ thì báo không tương thích, không làm sập web; hỏng thì trang Quét đơn biết trước", async () => {
  const { instantiate } = require("../server/zalo/zproto"); assert.throws(() => instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]), null), e => e.code === "ZPROTO" && /missing export/.test(e.message));
  const w = await boot(); w.zalo.checkFails = "libzproto is not compatible: thử"; await w.connect(); await new Promise(r => setTimeout(r, 30));
  const z = (await w.call("GET", "/admin/groups", { token: w.tokens.super_admin })).data.zalo; assert.equal(z.phone_reader, "error"); assert.match(w.errors.join(), /Bộ giải mã tin cũ: hỏng/);
  await w.stop();
});

test("Đã tích đồng bộ khi quét QR: tự lấy tin 3 ngày của nhóm đang dùng rồi quét ra đơn", async () => {
  const w = await boot(); w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]);
  w.zalo.phoneMessages = [msg("A", order({ code: "MS 8901", slots: "1.nam, 2.nữ" }), 30)];
  w.zalo.session.h.onSyncOffer(); await w.sys.zalo.phonePromise; await w.sys.scanner.promise;
  const o = (await w.call("GET", "/admin/orders?status=all", { token: w.tokens.super_admin })).data.orders; assert.deepEqual(o.map(x => [x.code, x.total_slots, x.gender]), [["MS 8901", 3, "Nam / Nữ"]]);
  await w.stop();
});

test("Đọc số lượng và giới tính theo cách viết trong nhóm Zalo", () => {
  const { parseOrder } = require("../server/parser"), NN = "Nam / Nữ", X = null;
  const T = [
    ["1 nam", 1, "Nam"], ["2 nữ", 2, "Nữ"], ["1.nam", 1, "Nam"], ["2.nữ", 2, "Nữ"], ["2-nam", 2, "Nam"], ["3,- nữ", 3, "Nữ"], ["1 nam 1 nữ", 2, NN], ["1.nam, 2.nữ", 3, NN], ["1.nam\n2.nữ", 3, NN], ["02 nam", 2, "Nam"], ["Số lượng: 02 nam", 2, "Nam"], ["• 人數/Số lượng: 02 nam", 2, "Nam"],
    ["SL: 1nam1nữ", 2, NN], ["2nam+3nữ", 5, NN], ["2 nam / 3 nữ", 5, NN], ["Cần 3 lđ nam", 3, "Nam"], ["Cần 02 chị nữ giúp việc", 2, "Nữ"], ["10 người (nam)", 10, "Nam"], ["Tuyển 5 nam nữ", 5, NN], ["Tuyển: 1 nam hàn, 1 nam tiện", 2, "Nam"], ["Số lượng: 02 Nam hàn xì, 02 ld kho bãi, dưới 35 tuổi", 4, "Nam"], ["Số lượng: 10 người, 5 nam 5 nữ", 10, NN], ["Số lượng: 5 nam (3 nam ca ngày, 2 nam ca đêm)", 5, "Nam"], ["5 nam/nữ", 5, NN], ["Nam: 2, Nữ: 3", 5, NN], ["SL: nam 05", 5, "Nam"], ["Số lượng: 3 (1 nam 2 nữ)", 3, NN], ["Số lượng: 10", 10, X],
    ["1 cặp vợ chồng", 2, NN], ["1 cặp vợ chồng + 2 nam", 4, NN], ["1 cặp vợ chồng (1 nam 1 nữ)", 2, NN], ["3-5 nam", 5, "Nam"], ["Cty điện tử cần gấp 01 Nam 02 Nữ bay ngay", 3, NN], ["Nam Định cần 3 nữ", 3, "Nữ"], ["Khu vực: Đài Nam 3 nữ", 3, "Nữ"], ["Hợp đồng 3 năm, 2 nam", 2, "Nam"],
    // Những chỗ dễ nhầm: tuổi, chiều cao, thời hạn, mã đơn, số thứ tự
    ["Tuổi 20-35, nam", X, "Nam"], ["Độ tuổi: 20-35 nam", X, "Nam"], ["Nam: 20-35 tuổi, nữ: 18-30 tuổi", X, NN], ["nam từ 1m65, nữ từ 1m55", X, NN], ["Cao 165 - nam", X, "Nam"], ["Hợp đồng 3 năm", X, X], ["hop dong 3 nam", X, X], ["2 năm kinh nghiệm, nữ", X, "Nữ"], ["MS 101 - Nam", X, "Nam"], ["Lương 28.590 - nam", X, "Nam"],
    ["Yêu cầu:\n1. Nam cao từ 1m65\n2. Sức khỏe tốt", X, "Nam"], ["Công việc:\n1. Vận hành máy: 2 nam\n2. Đóng gói: 3 nữ", 5, NN], ["Vị trí 1: đứng máy, 4 nam\nVị trí 2: kiểm hàng, 2 nam", 6, "Nam"], ["Số lượng: 6 nam\nYêu cầu:\n1. Nam 20-35 tuổi\n2. Không hình xăm", 6, "Nam"]
  ];
  for (const [t, slots, gender] of T) { const o = parseOrder(`Công ty: Xưởng A\n${t}\nLương: 29500`); assert.deepEqual([o.total_slots, o.gender], [slots, gender], t); }
});

test("Mã đơn chỉ hiện cho admin và cán bộ đã đăng nhập, khách không nhận được ở bất cứ đâu", async () => {
  const w = await boot(); await w.mk("recruiter", "0900000022"); const tk = w.tokens.super_admin;
  await w.call("POST", "/admin/orders", { token: tk, body: { code: "MS 5511", title: "MS 5511 – Xưởng ốc vít", company_name: "Xưởng Ốc", summary: "Mã đơn: 5511. Đứng máy ốc vít", industry: "Công xưởng", region: "Đài Trung", total_slots: 3, base_salary_ntd: 31000, publish: true } });
  const guest = (await w.call("GET", "/public/orders")).data, g = guest.orders[0]; assert.equal(guest.staff, false); assert.ok(!("code" in g)); assert.doesNotMatch(JSON.stringify(guest), /5511/); assert.equal(g.title, "Xưởng ốc vít");
  assert.doesNotMatch(JSON.stringify((await w.call("GET", `/public/orders/${g.id}`)).data), /5511/); assert.equal((await w.call("GET", "/public/orders?q=5511")).data.count, 0, "không dò được mã bằng ô tìm kiếm");
  for (const t of [tk, w.tokens.recruiter]) { const r = (await w.call("GET", "/public/orders", { token: t })).data; assert.equal(r.staff, true); assert.equal(r.orders[0].code, "MS 5511"); assert.equal((await w.call("GET", "/public/orders?q=5511", { token: t })).data.count, 1); }
  assert.ok(!("code" in (await w.call("GET", "/public/orders", { token: "token-bia" })).data.orders[0]), "phiên giả thì như khách");
  for (const persona of ["lao_dong", "ctv"]) for (const message of ["đơn nào tuyển gấp", "nam 25 tuổi đi đài trung", "đơn MS 5511 lương bao nhiêu", "soạn tin zalo đơn này", "em có đủ điều kiện không"]) { const r = (await w.call("POST", "/agent", { body: { persona, message, context: { focus_id: g.id } } })).data; assert.doesNotMatch(JSON.stringify(r), /5511/, `${persona}: ${message}`); }
  await w.stop();
});

test("Sửa cách đọc tin thì đọc lại đơn đã quét, ô nào người đã sửa tay thì giữ nguyên", async () => {
  const w = await boot(), tk = w.tokens.super_admin; w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]);
  w.zalo.messages = [msg("A", order({ code: "MS 7801", slots: "1 nam, 1 nữ" }) + "\nCao: 165/153, Nặng: 55/42", 2), msg("A", order({ code: "MS 7802" }), 1)]; await w.scan();
  const db = w.sys.db, get = c => db.get("SELECT * FROM orders WHERE code=?", c); assert.deepEqual([get("MS 7801").height_male, get("MS 7801").height_female, get("MS 7801").weight_male, get("MS 7801").weight_female], [165, 153, 55, 42]);
  // Cán bộ sửa số lượng và đăng đơn: số đã sửa phải giữ, các ô còn lại vẫn được đọc lại dù đơn đã đăng.
  assert.equal((await w.call("PATCH", `/admin/orders/${get("MS 7802").id}`, { token: tk, body: { total_slots: 5 } })).status, 200); assert.equal((await w.call("POST", `/admin/orders/${get("MS 7802").id}/publish`, { token: tk })).status, 200);
  db.run("UPDATE orders SET height_female=165, weight_male=NULL, age_max=60"); db.run("UPDATE orders SET total_slots=9 WHERE code='MS 7801'"); w.sys.settings.setRaw("parser_version", "1");
  assert.equal(w.sys.scanner.rereadOrders(), 2); assert.deepEqual([get("MS 7801").height_female, get("MS 7801").weight_male, get("MS 7801").total_slots, get("MS 7801").status], [153, 55, 2, "pending"]); assert.deepEqual([get("MS 7802").total_slots, get("MS 7802").age_max, get("MS 7802").status], [5, 38, "published"]);
  assert.equal(w.sys.scanner.rereadOrders(), 0, "chỉ đọc lại một lần cho mỗi phiên bản");
  await w.stop();
});

const COMBO = "TỔNG HỢP ĐƠN HÀNG TUẦN NÀY\n1. Xưởng Thử Một, Vân Lâm, tuyển 2 nữ, lương cơ bản 31.000, đóng gói thực phẩm\n2. Xưởng Thử Hai, Đài Nam, tuyển 1 nam, lương cơ bản 31.500, đứng máy ép nhựa\n3. Xưởng Thử Ba, Đào Viên, tuyển 3 nam, lương cơ bản 31.200, lắp ráp linh kiện";
test("Tin gộp đánh số được tách thành từng đơn, đơn cũ bị đọc gộp được tách lại", async () => {
  const w = await boot(); w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]);
  const { splitOrders } = require("../server/parser"); assert.equal(splitOrders(COMBO).length, 3);
  assert.equal(splitOrders("Công ty: Xưởng A\nĐịa điểm: Đài Trung\nSố lượng: 2 nam\nLương: 31.000\nYêu cầu:\n1. Nam cao từ 1m65\n2. Sức khỏe tốt, chịu khó").length, 1, "gạch đầu dòng đánh số không phải là nhiều đơn");
  w.zalo.messages = [msg("A", COMBO, 1)]; await w.scan(); const db = w.sys.db, all = () => db.all("SELECT * FROM orders ORDER BY item_index"); assert.deepEqual(all().map(o => [o.county || o.region, o.total_slots, o.gender]), [["Vân Lâm", 2, "Nữ"], ["Đài Nam", 1, "Nam"], ["Đào Viên", 3, "Nam"]]);
  // Dựng lại tình trạng cũ: cả tin là một đơn đang đăng.
  db.run("DELETE FROM orders WHERE item_index>0"); db.run("UPDATE orders SET raw_text=?, title='1', status='published', total_slots=2", COMBO); w.sys.settings.setRaw("parser_version", "1");
  assert.equal(w.sys.scanner.rereadOrders(), 1); const one = all()[0]; assert.match(one.title, /^Đóng gói thực phẩm – Vân Lâm$/); assert.doesNotMatch(one.raw_text, /Đài Nam/); assert.match(one.pending_reasons_json, /gộp nhiều đơn/);
  await w.scan(); assert.equal(all().length, 3, "lần quét sau tạo nốt các đơn còn lại"); await w.scan(); assert.equal(all().length, 3);
  await w.stop();
});

test("Tin đăng lại không lên web lần nữa sau khi đổi cách đọc, đơn thiếu nội dung không bị coi là trùng nhau", async () => {
  const w = await boot(), tk = w.tokens.super_admin; w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]);
  const text = "Cần gấp 2 nam Đài Trung, tuổi 20-35, đơn đẹp dễ đi, phòng ở sạch sẽ, lương thỏa thuận khi phỏng vấn"; w.zalo.messages = [msg("A", text, 3)]; await w.scan();
  const db = w.sys.db, o = db.get("SELECT * FROM orders"); assert.ok(o); await w.call("POST", `/admin/orders/${o.id}/archive`, { token: tk }); db.run("UPDATE orders SET content_key='khoa-cu'"); w.sys.settings.setRaw("parser_version", "1"); w.sys.scanner.rereadOrders();
  w.zalo.messages.push(msg("A", text, 0)); const v = await w.scan(); assert.equal(v.total.duplicate, 1); assert.equal(db.get("SELECT COUNT(*) AS n FROM orders").n, 1);
  w.zalo.messages.push(msg("A", text.replace("phòng ở sạch sẽ", "gần chợ, đi làm bằng xe đạp"), 0)); assert.equal((await w.scan()).total.duplicate, 0, "tin khác nhau dù tên đơn giống nhau");
  await w.stop();
});

test("Tên đơn nói rõ việc gì, ở đâu; mã phí nội bộ và nhãn dán không ra tới khách", () => {
  const { parseOrder, dropTradeFee } = require("../server/parser"), p = (lines, extra = "") => parseOrder(`Công ty: Xưởng A (3Y)\n${lines}\nĐịa điểm: Đài Trung\nSố lượng: 2 nam\nLương: 31.000${extra}`);
  const T = [["Nội dung công việc: đóng gói các loại ống sắt và các công việc khác do chủ sắp xếp", "Đóng gói các loại ống sắt – Đài Trung"], ["Công việc: sx hộp quà cao cấp", "Sản xuất hộp quà cao cấp – Đài Trung"], ["Mô tả công việc:\n- Vận hành máy\n- Đóng gói sản phẩm", "Vận hành máy, Đóng gói sản phẩm – Đài Trung"],
    ["Nội dung công việc: làm điện nước, phối hợp ra ngoài làm, nghe theo sự sắp xếp của chủ", "Làm điện nước – Đài Trung"], ["Ngành nghề: Công xưởng", "Công xưởng – Đài Trung"]];
  for (const [l, title] of T) assert.equal(p(l).title.toLowerCase(), title.toLowerCase(), l);
  assert.equal(p("Công việc: đóng gói").company_name, "Xưởng A");
  const bare = parseOrder("Cần 2 nam nhà máy Đài Trung lương 31.000, bay nhanh, đơn dễ đi"); assert.equal(bare.title, "Công nhân nhà máy – Đài Trung"); assert.equal(bare.summary, "", "không có nội dung công việc thì để trống, không chép cả tin");
  for (const fee of ["49 + pp", "42+500 cọc+pp", "44+500 cọc"]) { const r = p("Công việc: đóng gói", `\nPhí: ${fee}`); assert.deepEqual([r.fee_text, r.fee_internal], ["", fee]); } assert.equal(p("Công việc: đóng gói", "\nPhí: 3.500 USD").fee_text, "3.500 USD");
  assert.equal(dropTradeFee("Đứng máy ép nhựa • Phí 49 + pp • Bao ở"), "Đứng máy ép nhựa. Bao ở"); assert.equal(dropTradeFee("Sản xuất túi nhựa PP, dập 2 + 3 lớp"), "Sản xuất túi nhựa PP, dập 2 + 3 lớp");
  assert.doesNotMatch(parseOrder("/-rose /-rose Công ty: Xưởng B\nCông việc: may mặc /-strong\nĐịa điểm: Đài Nam\nSL: 1 nữ").title, /rose|strong/);
  assert.equal(p("Công việc: đóng gói\nChiều cao: 1,65m").height_male, 165); assert.equal(p("Công việc: đóng gói", "\nKhông nhận DVR").accepts_returnee, false); assert.equal(p("Công việc: đóng gói", "\nLuân ca 12h/ngày").overtime_hours, null);
  assert.equal(p("Công việc: đóng gói", "\nK trừ ăn ở").housing_text, "Không trừ tiền ăn ở"); assert.match(p("Công việc: đóng gói", "\nHỗ trợ ăn ở trừ 2500 đài tệ").housing_text, /^Trừ 2\.500/);
});

test("Thông tin công ty: hiện tên và giấy phép, ô để trống thì khách không thấy, trợ lý trả lời theo đó", async () => {
  const w = await boot(), tk = w.tokens.super_admin, meta = async () => (await w.call("GET", "/public/meta")).data.company, ask = async message => (await w.call("POST", "/agent", { body: { message } })).data;
  assert.deepEqual(await meta(), { name: "CÔNG TY CỔ PHẦN ĐÀO TẠO NHÂN LỰC QUỐC TẾ T&G", short: "T&G", license_no: "52/LĐTBXH-GP" });
  for (const q of ["công ty mình tên gì, có giấy phép không", "giấy phép số bao nhiêu", "web này của ai"]) { const r = await ask(q); assert.match(r.reply, /52\/LĐTBXH-GP/, q); assert.match(r.reply, /đơn của đơn vị khác/, q); assert.equal(r.handoff, null); }
  assert.match((await ask("làm sao biết đơn thật hay lừa đảo")).reply, /phiếu thu/);
  assert.equal((await w.set({ company_address: " Số 1  Phố Thử ", company_website: "congty-thu.vn" })).status, 200); assert.equal((await meta()).address, "Số 1 Phố Thử"); assert.equal((await meta()).website, "https://congty-thu.vn/"); assert.match((await ask("công ty tên gì")).reply, /Phố Thử/);
  assert.equal((await w.set({ company_website: "javascript:alert(1)" })).status, 400);
  assert.equal((await w.call("GET", "/admin/settings", { token: tk })).data.agent.topics.find(t => t.id === "thong_tin_cong_ty").auto.includes("52/LĐTBXH-GP"), true);
  await w.set({ agent_topics: { thong_tin_cong_ty: "Câu công ty tự viết." } }); assert.equal((await ask("công ty tên gì")).reply, "Câu công ty tự viết.");
  await w.set({ agent_topics: {}, company_name: "", license_no: "" }); assert.equal("name" in (await meta()), false); assert.equal((await ask("công ty tên gì")).handoff.reason, "can_thong_tin");
  await w.stop();
});

test("Đơn vị tuyển: chưa xác nhận thì không nhận là đơn của công ty; chọn theo nhóm, từng đơn chọn riêng được", async () => {
  const w = await boot(), tk = w.tokens.super_admin; w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]); await w.set({ auto_publish: true });
  w.zalo.messages = [msg("A", order({ code: "MS 7901" }), 2), msg("A", order({ code: "MS 7902" }), 1)]; await w.scan();
  const id = c => w.sys.db.get("SELECT id FROM orders WHERE code=?", c).id, see = async c => (await w.call("GET", `/public/orders/${id(c)}`)).data.order.supplier, who = async c => (await w.call("POST", "/agent", { body: { message: "đơn này của công ty nào", context: { focus_id: id(c) } } })).data.reply;
  assert.equal(await see("MS 7901"), ""); assert.match(await who("MS 7901"), /đang cập nhật/); assert.doesNotMatch(await who("MS 7901"), /trực tiếp tuyển/); assert.match(JSON.stringify((await w.call("GET", "/admin/overview", { token: tk })).data.warnings), /1 nhóm Zalo chưa chọn/);
  assert.equal((await w.call("PATCH", "/admin/groups/A", { token: tk, body: { supplier: "linh tinh" } })).status, 400); assert.equal((await w.call("PATCH", "/admin/groups/A", { token: tk, body: { supplier: "company" } })).status, 200); assert.equal(await see("MS 7901"), "company"); assert.match(await who("MS 7901"), /T&G trực tiếp tuyển/);
  await w.call("PATCH", `/admin/orders/${id("MS 7902")}`, { token: tk, body: { supplier: "other" } }); assert.deepEqual([await see("MS 7901"), await see("MS 7902")], ["company", "other"]); assert.match(await who("MS 7902"), /đơn vị khác/);
  assert.doesNotMatch(JSON.stringify((await w.call("GET", "/public/orders")).data), /Nhóm A|Chị Đầu Mối/, "khách vẫn không thấy tên nhóm nguồn");
  await w.stop();
});

test("Đơn lương thấp có lời nhắc ngay trên đơn, đơn đủ lương thì không", async () => {
  const { wageNote } = require("../server/agent/knowledge"), D = Date.UTC(2026, 11, 26), J = Date.UTC(2027, 0, 2), o = (base_salary_ntd, industry = "Công xưởng") => ({ base_salary_ntd, industry });
  assert.match(wageNote(o(29500), D), /1\/1\/2027.*30\.900/); assert.match(wageNote(o(28590), D), /thấp hơn mức tối thiểu 29\.500/); assert.match(wageNote(o(29500), J), /thấp hơn mức tối thiểu 30\.900/);
  for (const x of [wageNote(o(30900), D), wageNote(o(null), D), wageNote(o(20000, "Giúp việc gia đình"), D)]) assert.equal(x, "");
  const w = await boot(); await w.call("POST", "/admin/orders", { token: w.tokens.super_admin, body: { title: "Đơn thử", industry: "CNC", region: "Đài Trung", total_slots: 2, base_salary_ntd: 25000, fee_text: "42+500 cọc+pp", publish: true } });
  const g = (await w.call("GET", "/public/orders")).data.orders[0]; assert.match(g.wage_note, /thấp hơn mức tối thiểu/); assert.equal(g.fee_text, "", "mã phí nội bộ nhập tay cũng không ra tới khách"); await w.stop();
});

test("Không ghi lương thì tạm ghi mức công ty quy định, khách và trợ lý đều được báo là tạm ghi", async () => {
  const w = await boot(), tk = w.tokens.super_admin; w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]); await w.set({ auto_publish: true });
  w.zalo.messages = [msg("A", order({ code: "MS 8001", salary: null, company: "Xưởng Lương" }), 2), msg("A", order({ code: "MS 8002", salary: "32.000", company: "Điện Tử Đông Lâm", work: "lắp ráp linh kiện điện tử" }), 1)]; const v = await w.scan(); assert.equal(v.total.published, 2, "đủ thông tin nên tự đăng");
  const get = c => w.sys.db.get("SELECT * FROM orders WHERE code=?", c), id = get("MS 8001").id, see = async () => (await w.call("GET", `/public/orders/${id}`)).data.order, patch = body => w.call("PATCH", `/admin/orders/${id}`, { token: tk, body });
  assert.deepEqual([(await see()).base_salary_ntd, (await see()).salary_assumed], [30900, true]); assert.match((await see()).wage_note, /chưa ghi lương cơ bản.*tạm ghi 30\.900/); assert.equal((await w.call("GET", `/public/orders/${get("MS 8002").id}`)).data.order.salary_assumed, false);
  assert.match((await w.call("POST", "/agent", { body: { message: "đơn này lương bao nhiêu", context: { focus_id: id } } })).data.reply, /30\.900 NT\$\/tháng \(tạm ghi, tin chưa nêu lương\)/);
  // Lưu lại mà không đổi lương thì vẫn là tạm ghi; gõ lương thật, hoặc bỏ dấu tạm ghi, thì hết tạm ghi; xóa lương thì lại tạm ghi.
  await patch({ title: "Đơn thử", base_salary_ntd: 30900, salary_assumed: true }); assert.equal(get("MS 8001").salary_assumed, 1); await patch({ base_salary_ntd: 33000, salary_assumed: true }); assert.deepEqual([get("MS 8001").base_salary_ntd, get("MS 8001").salary_assumed, (await see()).wage_note], [33000, 0, ""]);
  await patch({ base_salary_ntd: null }); assert.deepEqual([get("MS 8001").base_salary_ntd, get("MS 8001").salary_assumed], [30900, 1]);
  assert.equal((await w.set({ default_salary_ntd: 31500 })).status, 200); assert.deepEqual([get("MS 8001").base_salary_ntd, get("MS 8002").base_salary_ntd], [31500, 32000], "đổi mức chung thì chỉ đơn tạm ghi đổi theo");
  await patch({ salary_assumed: false }); assert.equal(get("MS 8001").salary_assumed, 0, "cán bộ xác nhận đúng mức này là lương thật"); assert.equal((await w.set({ default_salary_ntd: 500 })).status, 400);
  assert.equal((await w.set({ default_salary_ntd: 0 })).status, 200); w.zalo.messages.push(msg("A", order({ code: "MS 8003", salary: null }), 0)); await w.scan(); assert.deepEqual([get("MS 8003").base_salary_ntd, get("MS 8003").status], [null, "pending"], "tắt mức chung thì đơn thiếu lương lại chờ duyệt");
  // Đơn thiếu lương quét trước khi có quy định này được đọc lại và lên web; đơn còn vướng lý do khác thì vẫn chờ.
  await w.set({ default_salary_ntd: 30900 }); w.sys.db.run("UPDATE orders SET base_salary_ntd=NULL, salary_assumed=0, industry=NULL, status='pending', pending_reasons_json=? WHERE code='MS 8003'", JSON.stringify(["Thiếu: Ngành nghề, Lương cơ bản"]));
  w.zalo.messages.push(msg("A", order({ code: "MS 8004", salary: null }), 0)); await w.scan(); w.sys.db.run("UPDATE orders SET base_salary_ntd=NULL, salary_assumed=0, status='pending', pending_reasons_json=? WHERE code='MS 8004'", JSON.stringify(["Thiếu: Lương cơ bản", "Có thể không phải đơn Đài Loan"]));
  w.sys.settings.setRaw("parser_version", "1"); w.sys.scanner.rereadOrders(); assert.deepEqual([get("MS 8003").status, get("MS 8003").base_salary_ntd, get("MS 8003").industry], ["published", 30900, "Công xưởng"]); assert.deepEqual([get("MS 8004").status, get("MS 8004").pending_reasons_json], ["pending", '["Có thể không phải đơn Đài Loan"]']);
  await w.stop();
});

test("Đơn đăng quá 15 ngày tự hết hạn; nhóm đăng lại thì mở lại; cán bộ đăng lại thì tính từ đầu", async () => {
  const w = await boot(), tk = w.tokens.super_admin; w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]); await w.set({ auto_publish: true, first_scan_days: 30 });
  const get = c => w.sys.db.get("SELECT * FROM orders WHERE code=?", c), D = 24, texts = { a: order({ code: "MS 8201", company: "Xưởng Cũ", work: "đứng máy dập" }), b: order({ code: "MS 8202", company: "Đông Lâm", work: "lắp ráp linh kiện điện tử" }), c: order({ code: "MS 8203", company: "Thượng Thiên", work: "đứng máy CNC" }) };
  w.zalo.messages = [msg("A", texts.a, 14 * D), msg("A", texts.b, 14 * D), msg("A", texts.c, 20 * D)]; const v = await w.scan(); assert.deepEqual([v.total.published, v.total.expired], [2, 1], "tin đã đăng 20 ngày thì không đưa lên web");
  assert.match((await w.call("GET", `/admin/scans/${v.id}/items?result=expired`, { token: tk })).data.items[0].reason, /quá 15 ngày/);
  // Lùi ngày thay vì chờ: đơn vừa đủ 15 ngày thì hết hạn, chưa tới giờ kiểm tra thì khách cũng đã thấy là hết hạn.
  const back = (c, days) => w.sys.db.run("UPDATE orders SET posted_at=? WHERE code=?", new Date(Date.now() - days * 86400e3).toISOString(), c), see = async c => (await w.call("GET", `/public/orders/${get(c).id}`)).data.order;
  w.sys.jobs.hourly(); assert.equal(get("MS 8201").status, "published"); back("MS 8201", 15.1); assert.deepEqual([(await see("MS 8201")).status, (await see("MS 8201")).closed_as], ["closed", "Hết hạn"]);
  w.sys.jobs.hourly(); assert.deepEqual([get("MS 8201").status, get("MS 8201").closed_reason, get("MS 8202").status], ["closed", "old", "published"]); assert.equal((await w.call("GET", "/public/orders?status=recruiting")).data.count, 1); assert.equal((await w.call("GET", "/public/orders?status=closed")).data.count, 1);
  assert.match(w.sys.db.get("SELECT target FROM audit_logs WHERE action='Tự chuyển đơn sang Hết hạn'").target, /1 đơn đăng quá 15 ngày/);
  // Nhóm đăng lại nguyên tin: đơn hết hạn được mở lại, đơn đang đăng được tính lại ngày, không sinh đơn mới.
  back("MS 8202", 14.9); w.zalo.messages.push(msg("A", texts.a + "\n🔥", 1), msg("A", texts.b + "\n🔥", 1)); const n = w.sys.db.get("SELECT COUNT(*) AS n FROM orders").n, v2 = await w.scan(); assert.equal(v2.total.duplicate, 2); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM orders").n, n);
  assert.deepEqual([get("MS 8201").status, get("MS 8201").closed_reason], ["published", ""]); assert.ok(Date.now() - Date.parse(get("MS 8202").posted_at) < 2 * 3600e3); assert.ok((await w.call("GET", `/admin/scans/${v2.id}/items`, { token: tk })).data.items.some(x => /mở lại/.test(x.reason)));
  // Người bấm "Đã tuyển xong" thì nhóm đăng lại cũng không tự mở; người bấm "Đăng lại" thì tính 15 ngày từ lúc bấm.
  const id = get("MS 8201").id; await w.call("POST", `/admin/orders/${id}/close`, { token: tk }); assert.equal((await see("MS 8201")).closed_as, "Đã tuyển xong"); w.zalo.messages.push(msg("A", texts.a + "\n🔥🔥", 0)); await w.scan(); assert.equal(get("MS 8201").status, "closed");
  back("MS 8201", 40); assert.equal((await w.call("POST", `/admin/orders/${id}/publish`, { token: tk })).status, 200); w.sys.jobs.hourly(); assert.equal(get("MS 8201").status, "published");
  // Tắt tự động đăng: đơn đăng lại về Chờ duyệt. Đổi số ngày có hiệu lực ngay; 0 là tắt.
  await w.set({ auto_publish: false }); back("MS 8202", 16); w.sys.jobs.hourly(); w.zalo.messages.push(msg("A", texts.b + "\n🔥🔥", 0)); await w.scan(); assert.equal(get("MS 8202").status, "pending"); assert.match(get("MS 8202").pending_reasons_json, /đăng lại/);
  back("MS 8201", 8); await w.set({ expire_days: 0 }); back("MS 8201", 60); w.sys.jobs.hourly(); assert.equal((await see("MS 8201")).status, "open"); back("MS 8201", 8); await w.set({ expire_days: 7 }); assert.equal(get("MS 8201").status, "closed"); assert.equal((await w.set({ expire_days: 500 })).status, 400);
  await w.stop();
});

test("Xếp nhóm đơn: đọc việc phải làm để biết trồng trọt, chăn nuôi, cơ khí, xây dựng; không rõ thì vào Đơn hàng khác", async () => {
  const { parseOrder } = require("../server/parser"), of = work => parseOrder(`Công ty: Xưởng A\nCông việc: ${work}\nĐịa điểm: Đài Trung\nSố lượng: 2 nam`).industry;
  const T = { "Nông nghiệp": ["trồng cây, chăm sóc cây", "thu hoạch hoa quả", "hái chè, cắt cỏ", "chăm sóc vườn hoa lan", "nuôi trồng nấm", "trồng và chăm sóc rau trong nhà kính", "trong cay an qua", "làm cỏ, phun thuốc"], "Chăn nuôi": ["nuôi gà", "nuôi lợn, dọn chuồng", "chăn nuôi bò sữa", "Nuôi ngỗng, vệ sinh phân ngỗng", "cho cá ăn, nuôi cá", "nuoi heo"],
    "Cơ khí, thợ hàn": ["hàn điện", "hàn xì, làm kết cấu thép", "thợ hàn", "Sản xuất thiết bị cơ khí, lắp đặt dây chuyền sản xuất"], "Xây dựng, lắp đặt": ["lắp đặt đường ống nước", "làm điện nước", "xây trát, cốp pha", "Thi công công trình điện lực", "lắp ráp giàn giáo", "thi công nhà ga tàu điện ngầm\nYêu cầu: biết hàn điện cơ bản"],
    "Công xưởng": ["đóng gói cá đông lạnh", "sx hộp quà cao cấp", "đứng máy ép nhựa trong nhà xưởng, 2 người một ca"], "CNC": ["đứng máy CNC"], "Điện tử": ["hàn bản mạch điện tử", "Mô tả công việc Sản xuất tấm bản mạch sợi thủy tinh: thao tác máy, Tiền ăn ở 4000NT$( bao gồm cả điện nước), ăn ở trong công xưởng"], "Giúp việc gia đình": ["chăm ông, nấu cơm, trồng rau"] };
  for (const [group, works] of Object.entries(T)) for (const x of works) assert.equal(of(x), group, x);
  const title = work => parseOrder(`Công việc: ${work}\nĐịa điểm: Đài Trung`).title;
  assert.equal(title("Mô tả công việc Sản xuất tấm bản mạch: thao tác máy"), "Sản xuất tấm bản mạch, thao tác máy – Đài Trung"); assert.equal(title("cty sản xuât linh kiện ô tô, sang thao tác máy mài"), "Sản xuất linh kiện ô tô, thao tác máy mài – Đài Trung");
  assert.equal(title("sang làm các công việc liên quan tới cơ khí ( nhà máy chế tạo)"), "Làm cơ khí – Đài Trung"); assert.match(title("àm việc tại nông trại"), /^Làm việc tại nông trại/);
  const w = await boot(), tk = w.tokens.super_admin; w.zalo.joined = [{ id: "A", name: "Nhóm A", member_count: 5 }]; await w.connect(); await w.addGroups(["A"]); await w.set({ auto_publish: true });
  w.zalo.messages = [msg("A", "MS 8101\nCông ty: Cát Tường\nĐịa điểm: Đài Trung\nSố lượng: 2 nam\nCông việc: theo sắp xếp của chủ\nTuổi: 20-38\nLương cơ bản: 31.000 đài tệ", 1), msg("A", order({ code: "MS 8102", work: "trồng rau, thu hoạch rau" }), 1)]; await w.scan();
  const m = (await w.call("GET", "/public/meta")).data.industries; for (const g of ["Nông nghiệp", "Chăn nuôi", "Cơ khí, thợ hàn", "Xây dựng, lắp đặt", "Đơn hàng khác"]) assert.ok(m.includes(g), g); assert.equal(m.at(-1), "Đơn hàng khác");
  const list = async g => (await w.call("GET", `/public/orders?industry=${encodeURIComponent(g)}`)).data.orders.map(o => o.title); assert.equal((await list("Đơn hàng khác")).length, 1); assert.match((await list("Nông nghiệp"))[0], /^Trồng rau/); assert.equal((await list("Chăn nuôi")).length, 0);
  assert.equal((await w.call("PATCH", `/admin/orders/${w.sys.db.get("SELECT id FROM orders WHERE code='MS 8102'").id}`, { token: tk, body: { industry: "Cơ khí, thợ hàn" } })).status, 200);
  await w.stop();
});

test("Số điện thoại cán bộ trong trang quản trị chỉ trả đủ cho quản lý", async () => {
  const w = await boot(); await w.mk("manager", "0900000012"); await w.mk("recruiter", "0900000013"); await w.mk("viewer", "0900000014");
  const phones = async r => (await w.call("GET", "/admin/meta", { token: w.tokens[r] })).data.officers.map(u => u.phone);
  assert.ok((await phones("manager")).includes("0900000013")); for (const r of ["recruiter", "viewer"]) { const p = await phones(r); assert.ok(p.includes("...013")); assert.ok(p.every(x => !/\d{4}/.test(x)), r); }
  const site = w.base.replace(/\/api$/, ""), csp = async p => (await fetch(site + p)).headers.get("content-security-policy"); assert.match(await csp("/"), /static\.cloudflareinsights\.com/); assert.doesNotMatch(await csp("/admin.html"), /cloudflare/, "trang quản trị không cho mã ngoài");
  await w.stop();
});

test("Bản mới lỗi thì bản cũ gần đó vẫn mở được dữ liệu đã nâng cấp", () => {
  const { Database } = require("../server/db"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-")), f = path.join(dir, "a.sqlite"); let d = new Database(f);
  const v = d.get("PRAGMA user_version").user_version; assert.ok(Number(d.get("SELECT value FROM settings WHERE key='schema_ok_from'").value) <= v);
  d.raw.exec(`PRAGMA user_version=${v + 1}`); d.close(); d = new Database(f); assert.equal(d.get("PRAGMA user_version").user_version, v + 1, "không hạ số phiên bản dữ liệu");
  d.run("UPDATE settings SET value=? WHERE key='schema_ok_from'", String(v + 1)); d.close(); assert.throws(() => new Database(f), /phiên bản mới hơn/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("Trang web gắn dấu phiên bản vào tệp giao diện để khách thấy bản mới ngay", async () => {
  const w = await boot(); const get = async p => { const r = await fetch(w.base.replace(/\/api$/, "") + p); return { r, t: await r.text() }; };
  for (const [page, files] of [["/", ["khach.css", "config.js", "ban-do.js", "khach.js"]], ["/index.html", ["khach.js"]], ["/admin.html", ["styles.css", "admin.css", "admin.js"]]]) {
    const { r, t } = await get(page); assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /text\/html/); assert.match(r.headers.get("content-security-policy"), /default-src 'self'/); assert.equal(r.headers.get("cache-control"), "no-cache");
    for (const f of files) { const m = new RegExp(`"/${f.replace(".", "\\.")}\\?v=([0-9a-f]{10})"`).exec(t); assert.ok(m, `${page} thiếu dấu phiên bản của ${f}`); const { r } = await get(`/${f}?v=${m[1]}`); assert.equal(r.status, 200); assert.match(r.headers.get("cache-control"), /immutable/, "đúng dấu thì máy khách giữ luôn"); }
    for (const p of [`/${files[0]}`, `/${files[0]}?v=0123456789`]) assert.equal((await get(p)).r.headers.get("cache-control"), "no-cache", "không có dấu hoặc dấu cũ thì không được giữ");
  }
  assert.ok(!/unsafe-inline/.test((await get("/admin.html")).r.headers.get("content-security-policy").split("style-src")[0]), "trang quản trị vẫn cấm mã chèn trong trang");
  await w.stop();
});

test("App điện thoại: tệp cài đúng chuẩn, nhận tin chia sẻ, giữ đăng nhập 30 ngày khi người dùng chọn", async () => {
  const w = await boot(), site = w.base.replace(/\/api$/, ""), pub = require("path").join(__dirname, "..", "public"), fs = require("fs");
  for (const [page, file, start] of [["/", "app.webmanifest", "./index.html"], ["/admin.html", "quan-ly.webmanifest", "./admin.html"]]) {
    assert.ok((await (await fetch(site + page)).text()).includes(`rel="manifest" href="/${file}"`));
    const r = await fetch(`${site}/${file}`), m = await r.json(); assert.match(r.headers.get("content-type"), /manifest\+json/); assert.equal(m.display, "standalone"); assert.equal(m.start_url, start); assert.ok(m.start_url.startsWith(m.scope));
    for (const ic of m.icons) { const b = fs.readFileSync(require("path").join(pub, ic.src)); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, ic.sizes, ic.src); }
    assert.ok(m.icons.some(x => x.purpose === "maskable"));
  }
  const sw = await fetch(site + "/sw.js"); assert.match(sw.headers.get("content-type"), /javascript/); assert.equal(sw.headers.get("cache-control"), "no-cache"); assert.doesNotMatch(await sw.text(), /cache\.addAll|cache\.add\(/, "app không được giữ bản cũ của trang hay đơn hàng");
  const f = new FormData(); f.set("text", "MS 1 tin mật"); const share = await fetch(site + "/admin.html", { method: "POST", body: f, redirect: "manual" }); assert.equal(share.status, 303); assert.equal(share.headers.get("location"), "/admin.html#chia-se");

  const phone = "0900000001", hours = async body => { const t = (await w.call("POST", "/auth/login", { body: { phone, password: PASS, ...body } })).data.token; assert.ok(t); const s = w.sys.db.get("SELECT * FROM sessions ORDER BY rowid DESC LIMIT 1"); return [t, Math.round((Date.parse(s.expires_at) - Date.now()) / 3600e3)]; };
  assert.equal((await hours({}))[1], 12); assert.equal((await hours({ remember: "yes" }))[1], 12, "chỉ nhận đúng lựa chọn của người dùng");
  const [t, h] = await hours({ remember: true }); assert.equal(h, 720);
  w.sys.db.run("UPDATE sessions SET last_seen_at=? WHERE hours=720", new Date(Date.now() - 3600e3).toISOString()); assert.equal((await w.call("GET", "/auth/me", { token: t })).status, 200);
  assert.equal(Math.round((Date.parse(w.sys.db.get("SELECT expires_at FROM sessions WHERE hours=720").expires_at) - Date.now()) / 3600e3), 720, "dùng tiếp thì gia hạn đủ 30 ngày");
  await w.stop();
});

test("App đã cài tự nhận bản mới: máy chủ ghi dấu bản vào trang, mở lại sau lúc nghỉ thì tự tải, đang làm dở thì chỉ mời", async () => {
  const w = await boot(), site = w.base.replace(/\/api$/, ""), html = async p => (await fetch(site + p)).text();
  const { web } = (await w.call("GET", "/public/app")).data; assert.match(web, /^[0-9a-f]{10}$/);
  for (const p of ["/", "/index.html", "/admin.html"]) assert.ok((await html(p)).includes(`<html lang="vi" data-web="${web}">`), p);
  await w.stop();

  const vm = require("vm"), code = require("fs").readFileSync(require("path").join(__dirname, "..", "public", "install.js"), "utf8"), MIN = 60e3;
  const open = ({ mine = "cu", kept = {} } = {}) => {
    const on = {}, a = { now: 1e12, web: mine, busy: false, fields: [], loads: 0, fresh: 0, bar: null, kept, asks: 0 }, listen = (e, f) => { (on[e] = on[e] || []).push(f); };
    const document = { hidden: false, documentElement: { dataset: mine ? { web: mine } : {} }, addEventListener: listen, querySelectorAll: () => a.fields, querySelector: q => (q === ".new-ver" ? a.bar : null), createElement: () => { const kids = {}; return { setAttribute() {}, querySelector: q => (kids[q] = kids[q] || {}), remove() { a.bar = null; } }; }, body: { append: b => { a.bar = b; } } };
    const box = { navigator: { userAgent: "iPhone" }, matchMedia: () => ({ matches: true }), document, location: { hostname: "x", reload: () => { a.loads++; } }, addEventListener: listen, sessionStorage: { getItem: k => a.kept[k] ?? null, setItem: (k, v) => { a.kept[k] = v; } }, Date: { now: () => a.now }, isSecureContext: false,
      setInterval: f => { a.tick = f; }, fetch: async () => { a.asks++; if (!a.web) throw new Error("mất mạng"); return { ok: true, json: async () => ({ web: a.web }) }; } };
    box.window = box; vm.runInNewContext(code, box); box.TWApp.busy = () => a.busy; box.TWApp.refresh = () => { a.fresh++; };
    const settle = () => new Promise(r => setImmediate(r));
    a.away = async ms => { document.hidden = true; a.now += ms; if (a.tick) await a.tick(); document.hidden = false; for (const f of on.visibilitychange || []) f(); await settle(); };
    a.stay = async ms => { for (let t = 0; t < ms; t += 30e3) { a.now += 30e3; await a.tick(); await settle(); } }; a.on = on; return a;
  };
  let a = open(); await a.away(6 * MIN); assert.deepEqual([a.loads, a.fresh], [0, 1], "chưa có bản mới thì chỉ lấy lại số liệu");
  a.web = "moi"; await a.away(2 * 24 * 60 * MIN); assert.equal(a.loads, 1, "nghỉ lâu rồi mở lại thì tự tải bản mới");
  const again = open({ mine: "cu", kept: a.kept }); again.web = "moi"; await again.away(6 * MIN); assert.deepEqual([again.loads, again.bar], [0, null], "đã tải mà vẫn khác thì không tải đi tải lại");

  a = open(); a.web = "moi"; await a.away(2 * MIN); assert.equal(a.asks, 0, "rời app một lát thì để yên"); await a.stay(11 * MIN); assert.equal(a.loads, 0, "đang dùng thì không tự tải lại"); assert.ok(a.bar, "chỉ hiện thanh mời");
  a.bar.querySelector(".nv-x").onclick(); await a.stay(11 * MIN); assert.equal(a.bar, null, "bấm để sau thì không hỏi lại cho bản đó"); a.web = "moi2"; await a.stay(11 * MIN); assert.ok(a.bar); a.bar.querySelector(".nv-go").onclick(); assert.equal(a.loads, 1);
  const box = x => ({ type: "text", tagName: "INPUT", getClientRects: () => [1], value: "", defaultValue: "", ...x });
  for (const [busy, fields] of [[true, []], [false, [box({ value: "Nguyễn Văn Thử" })]], [false, [box({ type: "checkbox", checked: true, defaultChecked: false })]], [false, [box({ tagName: "SELECT", type: "select-one", selectedIndex: 2, options: [{}, {}, {}] })]]]) {
    a = open(); a.busy = busy; a.fields = fields; a.web = "moi"; await a.away(60 * MIN); assert.equal(a.loads, 0, "đang làm dở thì không được mất chữ đã gõ"); assert.ok(a.bar);
  }
  a = open(); a.fields = [box({ value: "Đài Bắc", defaultValue: "Đài Bắc" }), box({ tagName: "SELECT", type: "select-one", selectedIndex: 1, options: [{}, { defaultSelected: true }] }), box({ value: "ẩn", getClientRects: () => [] })]; a.web = "moi"; await a.away(6 * MIN); assert.equal(a.loads, 1, "ô để nguyên hoặc đang ẩn thì không tính là làm dở");
  a = open(); a.web = ""; await a.away(6 * MIN); assert.deepEqual([a.loads, a.bar], [0, null], "máy chủ đang đổi bản thì chờ"); a.web = "moi"; await a.stay(2 * MIN); assert.ok(a.bar, "một phút sau hỏi lại");
  assert.equal(open({ mine: "" }).tick, undefined, "trang không có dấu thì không chạy phần này");
});

test("Kiến thức trợ lý: công ty nhập câu trả lời thì trợ lý dùng ngay, xóa đi thì lại chuyển cán bộ", async () => {
  const w = await boot(); const tk = w.tokens.super_admin, ask = async (message, persona = "lao_dong") => (await w.call("POST", "/agent", { body: { message, persona } })).data;
  assert.equal((await ask("Chi phí đi Đài Loan bao nhiêu?")).handoff.reason, "can_thong_tin");
  const st = (await w.call("GET", "/admin/settings", { token: tk })).data; assert.equal(st.agent.topics.length, 9); assert.ok(st.agent.topics.every(t => t.need && !t.text));
  await w.set({ agent_topics: { chi_phi: "Tổng chi phí theo bảng kê số 01, đóng làm 2 đợt.", hoa_hong_ctv: "Chi trả sau khi ứng viên bay.", linh_tinh: "x", luong_toi_thieu: "bịa" } });
  const a = await ask("Chi phí đi Đài Loan bao nhiêu?"); assert.match(a.reply, /bảng kê số 01/); assert.equal(a.handoff, null);
  for (const q of ["hoa hồng bao nhiêu", "làm cộng tác viên thế nào"]) assert.match((await ask(q, "ctv")).reply, /sau khi ứng viên bay/, q);
  assert.doesNotMatch((await ask("Lương tối thiểu Đài Loan bao nhiêu?")).reply, /bịa/, "không ghi đè nội dung có nguồn chính thức");
  assert.deepEqual(Object.keys((await w.call("GET", "/admin/settings", { token: tk })).data.settings.agent_topics), ["chi_phi", "hoa_hong_ctv"]);
  assert.equal((await w.call("PATCH", "/admin/settings", { token: tk, body: { agent_topics: { chi_phi: "a".repeat(1501) } } })).status, 400);
  await w.set({ agent_topics: { chi_phi: " " } }); assert.equal((await ask("Chi phí đi Đài Loan bao nhiêu?")).handoff.reason, "can_thong_tin");
  assert.ok(!JSON.stringify((await w.call("GET", "/public/meta")).data).includes("agent_topics"));
  await w.stop();
});

test("Trợ lý: hỏi đơn gấp ra đúng đơn tuyển gấp, không nhầm với gặp cán bộ", async () => {
  const w = await boot(); const tk = w.tokens.super_admin, add = (title, urgent) => w.call("POST", "/admin/orders", { token: tk, body: { title, company_name: title, industry: "CNC", region: "Đài Trung", total_slots: 3, base_salary_ntd: 31000, publish: true, urgent } });
  await add("Đơn thường", false); await add("Đơn cần ngay", true); const ask = async message => (await w.call("POST", "/agent", { body: { message } })).data;
  const a = await ask("Đơn nào đang gấp?"); assert.deepEqual(a.orders.map(o => o.title), ["Đơn cần ngay"]);
  assert.equal((await ask("cho tôi gặp cán bộ")).handoff.reason, "yeu_cau_gap_nguoi");
  await w.stop();
});

/** Bật phần Tư Vấn Miễn Phí như khi công ty đã duyệt nội dung xin đồng ý. */
const openLeads = async w => { assert.equal((await w.set({ hotline_phone: "0900000009", lead_form_enabled: true })).status, 200); const f = (await w.call("GET", "/public/meta")).data.lead_form; assert.equal(f.enabled, true); return (x = {}) => w.call("POST", "/public/leads", { body: { name: "Nguyễn Văn Thử", phone: "0900000101", call_slot: "asap", source: "order", consent: true, consent_version: f.consent.version, ...x } }); };

test("Tư Vấn Miễn Phí: tắt được, thiếu tên công ty hay hotline thì không hiện; phải tự tích đồng ý mới lưu; tên và số được mã hóa, không lộ ở nhật ký hay trang công khai", async () => {
  const w = await boot();
  assert.deepEqual((await w.call("GET", "/public/meta")).data.lead_form, { enabled: false }, "chưa có hotline để khách yêu cầu xóa thì không được xin thông tin");
  await w.set({ hotline_phone: "0900000009", lead_form_enabled: false }); assert.deepEqual((await w.call("GET", "/public/meta")).data.lead_form, { enabled: false });
  assert.equal((await w.call("POST", "/public/leads", { body: { name: "Nguyễn Văn Thử", phone: "0900000101", consent: true, consent_version: 1 } })).status, 503);
  await w.set({ hotline_phone: "0900000009", company_name: "" }); await w.set({ lead_form_enabled: true });
  assert.equal((await w.call("GET", "/public/meta")).data.lead_form.enabled, false, "không có tên công ty thì chưa được xin thông tin của khách");
  await w.set({ company_name: "Công ty Thử" }); const send = await openLeads(w), f = (await w.call("GET", "/public/meta")).data.lead_form;
  assert.ok(f.consent.main.includes("Công ty Thử") && f.policy.length >= 6 && f.policy.every(p => p.title && p.text));
  for (const [x, status] of [[{ consent: false }, 400], [{ consent: "true" }, 400], [{ consent: undefined }, 400], [{ consent_version: 0 }, 409], [{ phone: "123" }, 400], [{ phone: "0900000101".replace("09", "02") }, 400], [{ name: "A" }, 400], [{ name: "www.quang-cao.vn" }, 400]]) assert.equal((await send(x)).status, status, JSON.stringify(x));
  assert.equal(w.sys.db.get("SELECT COUNT(*) n FROM leads").n, 0);
  assert.equal((await send({ website: "http://spam" })).status, 200); assert.equal(w.sys.db.get("SELECT COUNT(*) n FROM leads").n, 0, "máy tự điền ô bẫy thì bỏ qua");
  const ok = await send({ phone: `+84 ${"0900000101".slice(1)}`, want_news: true }); assert.equal(ok.status, 200); assert.deepEqual(Object.keys(ok.data), ["message"], "không trả mã khách ra ngoài");
  const row = w.sys.db.get("SELECT * FROM leads"); assert.ok(row.consent_text.includes("Công ty Thử") && row.consent_at && row.want_news === 1);
  w.sys.db.run("PRAGMA wal_checkpoint(TRUNCATE)");
  const raw = fs.readFileSync(path.join(w.dir, "taiwanwork.sqlite")).toString("latin1") + JSON.stringify(w.sys.db.all("SELECT * FROM audit_logs"));
  for (const x of ["0900000101", "0900000101".slice(1), Buffer.from("Nguyễn Văn Thử").toString("latin1"), "Nguyễn Văn Thử"]) assert.ok(!raw.includes(x), `tệp dữ liệu còn chữ rõ: ${x}`);
  const { lead } = (await w.call("GET", `/admin/leads/${row.id}`, { token: w.tokens.super_admin })).data; assert.equal(lead.phone, "0900000101"); assert.equal(lead.name, "Nguyễn Văn Thử");
  await w.stop();
});

test("Khách hàng: đúng cán bộ phụ trách nhận, hết người thì chia lần lượt; cán bộ chỉ thấy khách của mình; chỉ quản lý chia, xuất, xóa", async () => {
  const w = await boot(); await w.mk("manager", "0900000003"); await w.mk("recruiter", "0900000004"); const first = { token: w.tokens.recruiter, id: w.users.recruiter.id }; await w.mk("recruiter", "0900000005"); const second = { token: w.tokens.recruiter, id: w.users.recruiter.id }; await w.mk("viewer", "0900000006");
  const boss = w.tokens.manager, send = await openLeads(w), make = async (title, officer_id) => { const r = await w.call("POST", "/admin/orders", { token: w.tokens.super_admin, body: { title, region: "Đài Trung", industry: "Công xưởng", total_slots: 2, gender: "Nam", base_salary_ntd: 31000, company_name: title, officer_id, publish: true } }); assert.equal(r.status, 201, JSON.stringify(r.data)); return r.data.order.id; };
  const a = await make("Hàn xì – Đài Trung", second.id), b = await make("May công nghiệp – Đài Nam", null);
  const mine = async (who, q = "status=all") => (await w.call("GET", `/admin/leads?${q}`, { token: who })).data;
  await send({ order_id: a, phone: "0900000101" }); assert.equal((await mine(second.token)).total, 1); assert.equal((await mine(first.token)).total, 0, "khách của đơn có người phụ trách thì vào đúng người đó");
  await send({ order_id: b, phone: "0900000102", name: "Trần Thị Mẫu" }); await send({ phone: "0900000103" });
  assert.equal((await mine(first.token)).total, 1); assert.equal((await mine(second.token)).total, 2, "chia lần lượt, ai nhận lâu nhất rồi thì tới lượt");
  const all = await mine(boss); assert.equal(all.total, 3); assert.ok(all.leads.every(l => l.phone.startsWith("...") && !l.phone_full), "danh sách của quản lý chỉ hiện 3 số cuối");
  const x = (await mine(first.token)).leads[0]; assert.equal(x.phone, "0900000102"); assert.equal(x.order_title, "May công nghiệp – Đài Nam");
  // Không xem, không sửa được khách của người khác, dù biết số thứ tự.
  for (const [m, body] of [["GET"], ["PATCH", { status: "called" }]]) assert.equal((await w.call(m, `/admin/leads/${x.id}`, { token: second.token, body })).status, 404);
  assert.equal((await w.call("PATCH", `/admin/leads/${x.id}`, { token: first.token, body: { officer_id: second.id } })).status, 403);
  assert.equal((await w.call("DELETE", `/admin/leads/${x.id}`, { token: first.token })).status, 403); assert.equal((await w.call("GET", "/admin/leads/export.xlsx", { token: first.token })).status, 403); assert.equal((await w.call("GET", "/admin/leads", { token: w.tokens.viewer })).status, 403);
  assert.ok(!("report" in (await mine(first.token))) && (await mine(boss)).report.total === 3);
  // Quản lý mở số đầy đủ thì có nhật ký, trong nhật ký không có tên hay số.
  assert.equal((await w.call("GET", `/admin/leads/${x.id}`, { token: boss })).data.lead.phone, "0900000102");
  const log = JSON.stringify((await w.call("GET", "/admin/audit", { token: boss })).data); assert.ok(log.includes("Mở thông tin khách") && log.includes(`Khách #${x.id}`) && !log.includes("0900000102") && !log.includes("Trần Thị Mẫu"));
  // Các bước chăm sóc, hẹn phải có giờ, sửa cùng lúc thì báo.
  const patch = (body, who = first.token) => w.call("PATCH", `/admin/leads/${x.id}`, { token: who, body });
  assert.equal((await patch({ status: "appointment" })).status, 400); const at = new Date(Date.now() + 864e5).toISOString();
  assert.equal((await patch({ status: "appointment", next_call_at: at, note: "Muốn làm gần Đài Trung" })).data.lead.due_at, at);
  assert.equal((await patch({ status: "called", version: 1 })).status, 409); assert.equal((await patch({ status: "bay" })).status, 400);
  assert.equal((await patch({ no_answer: true })).data.lead.status, "appointment"); assert.equal((await patch({ status: "applied" })).data.lead.due_at, null);
  assert.deepEqual((await w.call("GET", `/admin/leads/${x.id}`, { token: first.token })).data.lead.events.map(e => e.kind), ["status", "no_answer", "status", "created"]);
  // Chuyển khách xong thì người cũ không còn xem được.
  assert.equal((await patch({ officer_id: second.id }, boss)).status, 200); assert.equal((await mine(first.token)).total, 0); assert.equal((await mine(second.token)).total, 3);
  // Xuất Excel đủ số, có nhật ký.
  const f = await w.call("GET", "/admin/leads/export.xlsx", { token: boss }); assert.equal(f.status, 200); const zip = await require("jszip").loadAsync(f.data); const cells = (await Promise.all(Object.values(zip.files).filter(x => x.name.endsWith(".xml")).map(x => x.async("string")))).join(""); assert.ok(cells.includes("0900000102") && cells.includes("Trần Thị Mẫu"));
  // Khóa cán bộ thì khách của người đó hiện ở mục Chưa chia.
  await w.call("PATCH", `/admin/users/${second.id}`, { token: w.tokens.super_admin, body: { status: "locked" } }); assert.equal((await mine(boss, "status=unassigned")).total, 3);
  assert.ok((await w.call("GET", "/admin/overview", { token: boss })).data.warnings.some(v => v.page === "leads" && v.text.startsWith("3 khách")));
  await w.stop();
});

test("Khách hàng: cùng một số chỉ thành một khách; xóa theo yêu cầu và hết hạn giữ là xóa hẳn tên, số, ghi chú", async () => {
  const w = await boot(), send = await openLeads(w), T = w.tokens.super_admin, L = w.sys.leads;
  const a = await send({ phone: "0900000101", name: "Tên Cũ" }), b = await send({ phone: `+84${"0900000101".slice(1)}`, name: "Tên Mới" }); assert.deepEqual(a.data, b.data, "người lạ không dò được số nào đã để lại");
  let r = (await w.call("GET", "/admin/leads?status=all", { token: T })).data; assert.equal(r.total, 1); assert.equal(r.leads[0].name, "Tên Mới"); assert.equal(r.leads[0].officer_id, null); assert.equal(r.counts.unassigned, 1, "chưa có cán bộ nhận khách thì để quản lý chia");
  const id = r.leads[0].id; await w.call("PATCH", `/admin/leads/${id}`, { token: T, body: { note: "ghi chú riêng tư" } });
  assert.equal((await w.call("DELETE", `/admin/leads/${id}`, { token: T })).status, 200); const gone = w.sys.db.get("SELECT * FROM leads WHERE id=?", id); assert.equal(gone.name_enc + gone.phone_enc + gone.phone_key + gone.phone_tail, ""); assert.ok(w.sys.db.all("SELECT text_enc FROM lead_events WHERE lead_id=?", id).every(e => e.text_enc === ""));
  assert.equal((await w.call("PATCH", `/admin/leads/${id}`, { token: T, body: { status: "called" } })).status, 409); assert.equal((await send({ phone: "0900000101" })).status, 200, "đã xóa rồi mà khách để lại số lần nữa thì là khách mới"); assert.equal(w.sys.db.get("SELECT COUNT(*) n FROM leads").n, 2);
  // Mỗi số chỉ để lại được vài lần một ngày, để không ai lấy số người khác ra phá.
  let last; for (let i = 0; i < 8; i++) last = await send({ phone: "0900000177" }); assert.equal(last.status, 429);
  await w.stop();
});

test("Hạn giữ 1 tháng: không liên hệ thì xóa hẳn, có liên hệ hay hẹn thì tính lại, báo trước 7 ngày; đơn hàng và tài khoản không bị đụng tới", async () => {
  const w = await boot(); await w.mk("recruiter", "0900000004"); const send = await openLeads(w), L = w.sys.leads, me = w.tokens.recruiter, now = Date.now(), D = 864e5, order = (await w.call("POST", "/admin/orders", { token: w.tokens.super_admin, body: { title: "Hàn xì – Đài Trung", region: "Đài Trung", industry: "Công xưởng", total_slots: 2, gender: "Nam", base_salary_ntd: 31000, company_name: "A", publish: true } })).data.order;
  const f = (await w.call("GET", "/public/meta")).data.lead_form; assert.match(f.consent.note, /Tự xóa sau 1 tháng không liên hệ/); assert.match(f.policy.find(p => p.title === "Giữ bao lâu").text, /giữ 1 tháng kể từ lần liên hệ cuối, rồi tự xóa hẳn/);
  for (const p of ["0900000101", "0900000102", "0900000103", "0900000104"]) assert.equal((await send({ phone: p, order_id: order.id })).status, 200);
  const list = async s => (await w.call("GET", `/admin/leads?status=${s}`, { token: me })).data, patch = (id, body) => w.call("PATCH", `/admin/leads/${id}`, { token: me, body }), alive = () => w.sys.db.all("SELECT id FROM leads WHERE erased_at IS NULL ORDER BY id").map(l => l.id), ids = alive(), at = d => { L.now = () => now + d * D; };
  await patch(ids[2], { status: "appointment", next_call_at: new Date(now + 60 * D).toISOString() });
  at(20); assert.equal(L.purge(), 0); assert.equal((await list("expiring")).total, 0); assert.equal((await patch(ids[1], { note: "vẫn đang tư vấn" })).status, 200);
  at(26); assert.deepEqual((await list("expiring")).leads.map(l => l.id).sort(), [ids[0], ids[3]]); assert.ok((await w.call("GET", "/admin/overview", { token: me })).data.warnings.some(v => /^2 khách sẽ bị xóa/.test(v.text)));
  // Tăng số tháng trong Cài đặt không áp ngược lên khách đã đồng ý 1 tháng.
  assert.equal((await w.set({ lead_keep_months: 24 })).status, 200); at(32); assert.equal(L.purge(), 2); assert.deepEqual(alive(), [ids[1], ids[2]]);
  at(53); assert.equal(L.purge(), 1); assert.deepEqual(alive(), [ids[2]], "khách có hẹn thì giữ tới sau ngày hẹn 1 tháng"); at(92); assert.equal(L.purge(), 1);
  assert.ok(w.sys.db.all("SELECT * FROM leads").every(l => l.name_enc + l.phone_enc + l.phone_key + l.phone_tail === "") && w.sys.db.all("SELECT * FROM lead_events").every(e => e.text_enc === "")); assert.equal(w.sys.orders.byId(order.id).status, "published"); assert.equal(w.sys.users.list().length, 2);
  const { addMonths } = require("../server/leads"), up = (a, b) => assert.equal(new Date(addMonths(Date.parse(`${a}T05:00:00Z`), 1)).toISOString().slice(0, 10), b); up("2027-01-31", "2027-02-28"); up("2026-12-26", "2027-01-26"); up("2027-03-31", "2027-04-30"); await w.stop();
});

test("Khách đã xóa thì xóa luôn trong bản sao lưu ở điện thoại và máy tính, khách khác và ngày sao lưu giữ nguyên", async () => {
  const w = await boot(), send = await openLeads(w), T = w.tokens.super_admin, { DatabaseSync } = require("node:sqlite"), dir = path.join(w.dir, "sao-luu");
  await send({ phone: "0900000101", name: "Khách Xin Xóa" }); await send({ phone: "0900000102", name: "Khách Còn Lại" }); const [a, b] = w.sys.db.all("SELECT * FROM leads ORDER BY id");
  const old = path.join(dir, w.sys.backup.create().name), before = path.join(w.dir, "taiwanwork.sqlite.truoc-nang-cap-v7-1"); fs.copyFileSync(old, before); const day = new Date(Date.now() - 2 * 864e5); fs.utimesSync(old, day, day);
  const read = f => { const d = new DatabaseSync(f, { readOnly: true }); try { return { rows: d.prepare("SELECT id, name_enc, phone_enc, phone_key FROM leads ORDER BY id").all(), notes: d.prepare("SELECT text_enc FROM lead_events WHERE lead_id=?").all(a.id) }; } finally { d.close(); } }; assert.ok(read(old).rows[0].phone_enc);
  assert.equal((await w.call("DELETE", `/admin/leads/${a.id}`, { token: T })).status, 200);
  for (const f of [old, before]) { const r = read(f); assert.equal(r.rows[0].name_enc + r.rows[0].phone_enc + r.rows[0].phone_key, ""); assert.ok(r.notes.every(n => n.text_enc === "")); assert.equal(r.rows[1].phone_enc, b.phone_enc, "khách khác giữ nguyên"); assert.ok(!fs.readFileSync(f).includes(a.phone_enc), "không còn sót trong phần trống của tệp"); BackupService.verify(f); }
  assert.equal(Math.round(fs.statSync(old).mtimeMs / 1000), Math.round(day / 1000)); assert.equal(w.sys.leads.forgetCopies(), 0, "xóa rồi thì không làm lại");
  w.sys.db.run("PRAGMA wal_checkpoint(TRUNCATE)"); assert.ok(!fs.readFileSync(path.join(w.dir, "taiwanwork.sqlite")).includes(a.phone_enc)); await w.stop();
  // Máy tính: bản cũ còn khách, bản mới chép về cho biết khách đã bị xóa.
  const pc = fs.mkdtempSync(path.join(os.tmpdir(), "tw-pc-")), copies = path.join(pc, "sao-luu"); fs.mkdirSync(copies); const mine = path.join(copies, "taiwanwork-20261201-080000.sqlite"); fs.copyFileSync(old, mine);
  const d = new DatabaseSync(mine); d.prepare("UPDATE leads SET erased_at=NULL, phone_enc=? WHERE id=?").run(a.phone_enc, a.id); d.close(); assert.equal(new BackupService({ db: null, dir: copies }).forget(BackupService.gone(path.join(w.dir, "taiwanwork.sqlite"))), 1); assert.equal(read(mine).rows[0].phone_enc, "");
});

test("Khách hỏi gì: che thông tin riêng trước khi lưu, nội dung không vào bản sao lưu, quá 30 ngày thì xóa, câu khẩn cấp chỉ đếm", async () => {
  const w = await boot(); const tk = w.tokens.super_admin, dir = path.join(w.dir, "cau-hoi"), t0 = Date.now(); let day = 0; w.sys.insight.now = () => t0 + day * 86400e3;
  const ask = (message, persona = "lao_dong", token) => w.call("POST", "/agent", { token, body: { message, persona } });
  await ask("Em tên là Nguyễn Văn An, số 0900000101, chi phí đi Đài Loan hết bao nhiêu tiền"); await ask("Chi phí đi Đài Loan bao nhiêu?", "ctv");
  await ask("tìm đơn khán hộ công ở Đài Bắc"); await ask("chủ đánh đập em, cứu em với"); await ask("đơn này lấy từ nhóm zalo nào"); await ask("chào em"); await ask("tình hình hôm nay", "", tk);
  const files = fs.readdirSync(dir); assert.equal(files.length, 1); assert.doesNotMatch(fs.readFileSync(path.join(dir, files[0]), "utf8"), /chi ph|0900000101/i, "tệp phải được mã hóa");
  const r = (await w.call("GET", "/admin/insight?days=7", { token: tk })).data, text = JSON.stringify(r);
  assert.equal(r.total.total, 5, "lời chào và câu của cán bộ không tính"); assert.equal(r.faces.find(f => f.id === "ctv").total, 1);
  assert.deepEqual(r.topics.find(x => x.id === "chi_phi"), { id: "chi_phi", name: "Chi phí đi Đài Loan", total: 2, ctv: 1, unsolved: 2 }); assert.equal(r.total.unsolved, 3); assert.equal(r.wanted.length, 1); assert.ok(r.topics.some(x => x.id === "khan_cap"));
  assert.match(text, /đã che tên/); assert.equal(r.samples.length, 3); assert.ok(r.samples.every(q => q.total === 1)); assert.doesNotMatch(text, /Văn An|0900000101|đánh đập/, "không lộ tên, số; câu khẩn cấp không lưu chữ");
  const raw = JSON.stringify(w.sys.db.all("SELECT * FROM agent_questions")); assert.doesNotMatch(raw, /bao nhiêu|127\.0\.0\.1/, "cơ sở dữ liệu chỉ có con số");
  day = 31; w.sys.insight.purge(); assert.equal(fs.readdirSync(dir).length, 0); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM agent_questions").n, 5, "con số thống kê còn lại");
  await ask("Chi phí đi Đài Loan bao nhiêu?"); assert.equal(fs.readdirSync(dir).length, 1);
  assert.match(JSON.stringify((await w.call("GET", "/public/meta")).data), /"save_questions":true/);
  await w.set({ save_questions: false }); assert.equal(fs.readdirSync(dir).length, 0, "tắt là xóa nội dung đang lưu"); await ask("Chi phí đi Đài Loan bao nhiêu?"); assert.equal(fs.readdirSync(dir).length, 0);
  await w.stop();
});

test("Chính sách trên web nói đúng việc lưu câu hỏi: đang lưu thì nói, tắt thì thôi", async () => {
  const w = await boot(); await w.set({ hotline_phone: "0900000009" }); const policy = async () => JSON.stringify((await w.call("GET", "/public/meta")).data.lead_form.policy);
  assert.match(await policy(), /giữ nội dung câu hỏi 30 ngày/); assert.match(await policy(), /Claude/);
  await w.set({ claude_report: false }); assert.doesNotMatch(await policy(), /Claude/); await w.set({ save_questions: false }); assert.doesNotMatch(await policy(), /nội dung câu hỏi/);
  await w.stop();
});

test("Đề xuất: web tự rút ra từ câu hỏi, duyệt thì trợ lý trả lời được ngay, bỏ qua thì không hiện lại; quản lý chỉ xem", async () => {
  const w = await boot(); const tk = w.tokens.super_admin; await w.mk("manager", "0900000002"); await w.mk("recruiter", "0900000003");
  const ask = message => w.call("POST", "/agent", { body: { message } }), get = async (token = tk) => (await w.call("GET", "/admin/insight", { token })).data, act = (id, body, token = tk) => w.call("PATCH", `/admin/suggestions/${id}`, { token, body });
  for (let i = 0; i < 2; i++) await ask("Chi phí đi Đài Loan bao nhiêu?"); w.sys.insight.suggest(); assert.equal((await get()).suggestions.length, 0, "ít người hỏi thì chưa đề xuất");
  await ask("Chi phí đi Đài Loan bao nhiêu?"); for (let i = 0; i < 3; i++) await ask("tìm đơn khán hộ công ở Đài Bắc"); w.sys.insight.suggest(); w.sys.insight.suggest();
  const list = (await get()).suggestions; assert.equal(list.length, 2); const fee = list.find(s => s.kind === "answer"), want = list.find(s => s.kind === "data"); assert.match(fee.detail, /3 lượt hỏi/); assert.match(want.title, /Đài Bắc/);
  assert.match(JSON.stringify((await w.call("GET", "/admin/overview", { token: tk })).data.warnings), /2 đề xuất/);
  assert.equal((await w.call("GET", "/admin/insight", { token: w.tokens.recruiter })).status, 403); assert.equal((await get(w.tokens.manager)).can_decide, false); assert.equal((await act(fee.id, { action: "approve", text: "Câu trả lời thử nghiệm" }, w.tokens.manager)).status, 403);
  assert.equal((await act(fee.id, { action: "approve", text: " " })).status, 400);
  assert.equal((await act(fee.id, { action: "approve", text: "Công ty gửi bảng chi phí bằng giấy, có đóng dấu." })).data.suggestion.status, "done"); assert.match((await ask("Chi phí đi Đài Loan bao nhiêu?")).data.reply, /bảng chi phí bằng giấy/);
  assert.equal((await act(fee.id, { action: "approve", text: "Bấm hai lần thì sao" })).status, 409);
  assert.equal((await act(want.id, { action: "dismiss" })).data.suggestion.status, "dismissed"); w.sys.insight.suggest(); assert.deepEqual((await get()).suggestions.map(s => s.status).sort(), ["dismissed", "done"]);
  assert.match(JSON.stringify((await w.call("GET", "/admin/audit", { token: tk })).data), /Đổi câu trả lời của trợ lý/);
  await w.stop();
});

test("Claude đọc báo cáo ẩn danh bằng chữ ký: sai khóa, gửi lại, quá giờ đều bị chặn; chỉ thêm được đề xuất chờ duyệt", async () => {
  const w = await boot(); const tk = w.tokens.super_admin, { signed } = require("../server/insight"), pair = require("crypto").generateKeyPairSync("ed25519"), other = require("crypto").generateKeyPairSync("ed25519");
  const read = body => w.call("POST", "/public/claude/report", { body }), send = (d, key = pair.privateKey, purpose = "de-xuat") => w.call("POST", "/public/claude/suggestions", { body: signed(key, purpose, JSON.stringify(d)) });
  assert.equal((await read(signed(pair.privateKey, "bao-cao"))).status, 403, "khóa lạ, không phải khóa ghi trong mã nguồn"); w.sys.insight.claudeKey = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64");
  await w.set({ hotline_phone: "0900000009" }); const c = (await w.call("GET", "/public/meta")).data.lead_form.consent;
  assert.equal((await w.call("POST", "/public/leads", { body: { name: "Khách Thử", phone: "0900000101", consent: true, consent_version: c.version } })).status, 200);
  for (let i = 0; i < 3; i++) await w.call("POST", "/agent", { body: { message: "Em là Trần Thị Bình 0900000102, chi phí đi Đài Loan bao nhiêu?" } });
  const ok = signed(pair.privateKey, "bao-cao"), r = await read(ok); assert.equal(r.status, 200); assert.equal(r.data.report.total.lead, 1); assert.equal(r.data.suggestions.length, 1); assert.ok(r.data.answers_missing.some(t => t.topic === "chi_phi"));
  assert.doesNotMatch(JSON.stringify(r.data), /Khách Thử|Thị Bình|09000001|0900000001|Giám Đốc/, "không có tên, số của ai");
  assert.equal((await read(ok)).status, 403, "gửi lại y nguyên"); assert.equal((await read(signed(other.privateKey, "bao-cao"))).status, 403); assert.equal((await read(signed(pair.privateKey, "bao-cao", "", Date.now() - 6 * 60e3))).status, 403); assert.equal((await read({})).status, 403);
  assert.equal((await send({}, pair.privateKey, "bao-cao")).status, 403, "chữ ký để đọc không dùng để gửi được"); assert.equal((await send({ items: [{ kind: "answer", topic: "khong_co", title: "Chủ đề lạ" }] })).status, 400);
  const s = await send({ items: [{ kind: "answer", topic: "chi_phi", title: "Chi phí", detail: "Nháp theo câu hỏi của khách", draft: "Câu trả lời nháp của Claude.", source_url: "javascript:alert(1)" }, { kind: "web", title: "Thêm mục hỏi đáp", detail: "Nhiều khách hỏi cùng một câu" }] }); assert.equal(s.status, 200);
  const get = async () => (await w.call("GET", "/admin/insight", { token: tk })).data.suggestions; let list = await get(); assert.equal(list.length, 2, "nháp ghép vào đề xuất đang có"); const fee = list.find(x => x.topic === "chi_phi"), web = list.find(x => x.kind === "web");
  assert.equal(fee.draft, "Câu trả lời nháp của Claude."); assert.equal(fee.source_url, ""); assert.equal(w.sys.settings.get("agent_topics").chi_phi, undefined, "chưa duyệt thì trợ lý chưa được nói");
  assert.deepEqual((await send({ done: [web.id] })).data.done, [], "chưa ai duyệt thì không tự báo xong được"); await w.call("PATCH", `/admin/suggestions/${web.id}`, { token: tk, body: { action: "approve" } }); assert.deepEqual((await send({ done: [web.id, fee.id] })).data.done, [web.id]);
  await w.set({ claude_report: false }); assert.equal((await read(signed(pair.privateKey, "bao-cao"))).status, 403, "tắt trong Cài đặt là dừng ngay");
  await w.stop();
});

test("Giờ phải gọi lại: để lại số lúc khuya thì tính từ 8 giờ sáng, chọn buổi nào thì hạn là hết buổi đó", () => {
  const { dueAt, requireLeadPhone } = require("../server/leads"), vn = t => Date.parse(`${t}:00+07:00`), is = (slot, now, due) => assert.equal(new Date(dueAt(slot, vn(now), 120)).toISOString(), new Date(vn(due)).toISOString(), `${slot} ${now}`);
  is("asap", "2026-12-26T09:00", "2026-12-26T11:00"); is("asap", "2026-12-26T23:30", "2026-12-27T10:00"); is("asap", "2026-12-26T02:00", "2026-12-26T10:00"); is("asap", "2026-12-26T20:00", "2026-12-27T09:00");
  is("morning", "2026-12-26T09:00", "2026-12-26T11:30"); is("morning", "2026-12-26T12:00", "2026-12-27T11:30"); is("evening", "2026-12-26T09:00", "2026-12-26T21:00"); is("afternoon", "2026-12-26T17:25", "2026-12-27T17:30");
  const n = "0900000101", tw = `+886${n.slice(1)}`; assert.equal(requireLeadPhone(`84 ${n.slice(1)}`), n); assert.equal(requireLeadPhone(`+886 ${n}`), tw); assert.equal(requireLeadPhone(`00886${n.slice(1)}`), tw);
});

test("Cán bộ sửa được đơn đang đăng mà mình phụ trách, không sửa đơn người khác, không tự chuyển đơn hay đổi đơn vị tuyển", async () => {
  const w = await boot(); await w.mk("recruiter", "0900000004"); const T = w.tokens.super_admin, me = w.tokens.recruiter;
  const make = async (title, officer_id) => (await w.call("POST", "/admin/orders", { token: T, body: { title, region: "Đài Trung", industry: "Công xưởng", total_slots: 2, gender: "Nam", base_salary_ntd: 31000, company_name: title, officer_id, publish: true } })).data.order;
  const a = await make("Hàn xì – Đài Trung", w.users.recruiter.id), b = await make("May công nghiệp – Đài Nam", null), edit = (id, body) => w.call("PATCH", `/admin/orders/${id}`, { token: me, body });
  assert.equal((await edit(a.id, { fee_text: "Hỏi cán bộ", officer_id: w.users.recruiter.id, supplier: "" })).status, 200); assert.equal((await edit(b.id, { fee_text: "x" })).status, 403);
  assert.equal((await edit(a.id, { officer_id: w.users.super_admin.id })).status, 403); assert.equal((await edit(a.id, { supplier: "company" })).status, 403);
  assert.ok(JSON.stringify((await w.call("GET", "/admin/audit", { token: T })).data).includes("Hỏi cán bộ")); await w.stop();
});

test("Đường dẫn riêng của đơn: Zalo, Facebook thấy đúng tên đơn; không lộ mã đơn; đơn đã gỡ thì về trang chính", async () => {
  const w = await boot(), T = w.tokens.super_admin, site = w.base.replace(/\/api$/, "");
  const o = (await w.call("POST", "/admin/orders", { token: T, body: { title: 'Hàn "xì" <b>– Đài Trung', region: "Đài Trung", industry: "Công xưởng", total_slots: 2, gender: "Nam", base_salary_ntd: null, company_name: "Nhà máy Thử", publish: true } })).data.order;
  const r = await fetch(`${site}/don/${o.id}`), html = await r.text(); assert.equal(r.status, 200); assert.ok(!html.includes(o.code) && !/<b>– Đài Trung/.test(html), "tên đơn phải được viết an toàn trong trang");
  assert.match(html, /<meta property="og:title" content="Hàn &quot;xì&quot;/); assert.match(html, /og:description" content="Lương cơ bản 30\.900 Đài tệ \(tạm ghi, hỏi cán bộ\), tuyển 2 nam/); assert.ok(!/(?:src|href)="\.\//.test(html), "trang nằm sâu hơn một cấp nên tệp phải gọi từ gốc");
  const src = /src="(\/khach\.js\?v=\w+)"/.exec(html)[1]; assert.equal((await fetch(site + src)).status, 200);
  await w.call("POST", `/admin/orders/${o.id}/archive`, { token: T, body: { reason: "thử" } });
  for (const p of [`/don/${o.id}`, "/don/99999", "/don/abc"]) { const x = await fetch(site + p, { redirect: "manual" }); assert.equal(x.status, 302, p); assert.equal(x.headers.get("location"), "/"); }
  await w.stop();
});

test("Trang khách mang sẵn danh sách đơn: đúng như máy chủ trả cho khách, không có mã đơn dù cán bộ đang đăng nhập, chữ trong tin không thành thẻ HTML", async () => {
  const w = await boot(), T = w.tokens.super_admin, site = w.base.replace(/\/api$/, "");
  const o = (await w.call("POST", "/admin/orders", { token: T, body: { code: "MS 8877", title: "Hàn xì </script><script>alert(1)</script> $& $1", region: "Đài Trung", industry: "Công xưởng", total_slots: 2, gender: "Nam", publish: true } })).data.order;
  const guest = (await w.call("GET", "/public/orders")).data, meta = (await w.call("GET", "/public/meta")).data;
  for (const p of ["/", "/index.html", `/don/${o.id}`]) {
    const html = await (await fetch(site + p, { headers: { authorization: `Bearer ${T}` } })).text(), m = /<script type="application\/json" id="du-lieu">([^<]*)<\/script>/.exec(html); assert.ok(m, p);
    const d = JSON.parse(m[1]); assert.deepEqual(d.list, guest, p); assert.deepEqual(d.meta, meta); assert.ok(Math.abs(Date.now() - d.at) < 60e3); assert.equal(d.list.orders[0].code, undefined); assert.ok(!html.includes("MS 8877") && !html.includes("<script>alert"), p);
  }
  assert.ok(!(await (await fetch(site + "/admin.html")).text()).includes("du-lieu")); await w.stop();
});

test("Nén dữ liệu gửi cho khách, trừ phần đăng nhập", async () => {
  const w = await boot(), http = require("http"), get = (p, gz = true) => new Promise((ok, no) => http.get(w.base.replace(/\/api$/, "") + p, { headers: gz ? { "accept-encoding": "gzip" } : {} }, r => { const b = []; r.on("data", d => b.push(d)).on("end", () => ok({ r, body: Buffer.concat(b) })); }).on("error", no));
  for (const p of ["/khach.js", "/khach.css"]) { const a = await get(p), b = await get(p, false); assert.equal(a.r.headers["content-encoding"], "gzip", p); assert.equal(b.r.headers["content-encoding"], undefined); assert.ok(a.body.length < b.body.length / 2); assert.ok(require("zlib").gunzipSync(a.body).equals(b.body), p); assert.match(a.r.headers.vary, /Accept-Encoding/); }
  assert.equal((await get("/")).r.headers["content-encoding"], "gzip"); assert.equal((await get("/api/auth/state")).r.headers["content-encoding"], undefined); await w.stop();
});

test("Nâng cấp dữ liệu cũ: đơn Zalo có sẵn nguồn là nhóm và người đăng, có bản sao trước khi nâng cấp", () => {
  const fs = require("fs"), path = require("path"), os = require("os"), { DatabaseSync } = require("node:sqlite"), { Database } = require("../server/db");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-nc-")), f = path.join(dir, "a.sqlite"); new Database(f).close();
  const raw = new DatabaseSync(f); raw.exec("DROP TABLE passkeys; ALTER TABLE orders DROP COLUMN text_pic; DROP TABLE saved_views; DROP TABLE source_asks; DROP TABLE week_scores; ALTER TABLE agent_questions DROP COLUMN side; ALTER TABLE suggestions DROP COLUMN side; ALTER TABLE suggestions DROP COLUMN cycle; ALTER TABLE suggestions DROP COLUMN by_id; ALTER TABLE suggestions DROP COLUMN by_role; ALTER TABLE suggestions DROP COLUMN note; DROP TABLE worker_sessions; DROP TABLE worker_dates; DROP TABLE worker_papers; DROP TABLE worker_events; DROP TABLE worker_steps; DROP TABLE workers; DROP TABLE push_devices; DROP TABLE staff_tasks; ALTER TABLE leads DROP COLUMN has_zalo; ALTER TABLE leads DROP COLUMN contact_by; ALTER TABLE leads DROP COLUMN entered_by; ALTER TABLE leads DROP COLUMN consent_how; ALTER TABLE leads DROP COLUMN told_for; DROP TABLE guest_counts; DROP TABLE ticket_events; DROP TABLE tickets; DROP TABLE order_versions; DROP TABLE order_sources; DROP TABLE order_clashes; DROP TABLE twin_decisions; DROP TABLE fee_rates; ALTER TABLE orders DROP COLUMN health_text; DROP TABLE nick_owners; DROP TABLE order_asks; DROP TABLE user_links; DROP TABLE user_devices; DROP TABLE login_alerts; DROP TABLE user_codes; ALTER TABLE sessions DROP COLUMN device; ALTER TABLE users DROP COLUMN duty; ALTER TABLE users DROP COLUMN perms_json; ALTER TABLE users DROP COLUMN see_sources; ALTER TABLE users DROP COLUMN see_personal; ALTER TABLE orders DROP COLUMN created_id; DROP TABLE zalo_links; DROP INDEX idx_zalo_messages_ts; ALTER TABLE zalo_messages DROP COLUMN nick; ALTER TABLE zalo_groups DROP COLUMN zalo_id; ALTER TABLE zalo_groups DROP COLUMN global_id; ALTER TABLE zalo_groups DROP COLUMN last_error; ALTER TABLE zalo_messages DROP COLUMN file_url; ALTER TABLE zalo_messages DROP COLUMN file_name; ALTER TABLE zalo_messages DROP COLUMN file_size; ALTER TABLE zalo_messages DROP COLUMN tries; DROP INDEX idx_scan_items_review; ALTER TABLE scan_items DROP COLUMN review; DROP TABLE tw_order_files; DROP TABLE tw_files; ALTER TABLE orders DROP COLUMN fee_internal; ALTER TABLE orders DROP COLUMN intake; DROP TABLE eu_scans; DROP TABLE eu_order_files; DROP TABLE eu_files; DROP TABLE eu_messages; DROP TABLE eu_groups; DROP TABLE eu_orders; DROP TABLE eu_fee_reads; DROP TABLE eu_fee_plans; ALTER TABLE users DROP COLUMN market; ALTER TABLE audit_logs DROP COLUMN market; DROP TABLE agent_questions; DROP TABLE daily_counts; DROP TABLE suggestions; DROP TABLE lead_events; DROP TABLE leads; ALTER TABLE users DROP COLUMN takes_leads; ALTER TABLE users DROP COLUMN last_lead_at; ALTER TABLE orders DROP COLUMN source_name; ALTER TABLE orders DROP COLUMN source_officer; ALTER TABLE sessions DROP COLUMN hours; ALTER TABLE orders DROP COLUMN supplier; ALTER TABLE zalo_groups DROP COLUMN supplier; ALTER TABLE orders DROP COLUMN salary_assumed; ALTER TABLE orders DROP COLUMN posted_at; ALTER TABLE orders DROP COLUMN closed_reason; DROP INDEX idx_scan_items_order; DROP INDEX idx_scan_items_dup; ALTER TABLE orders DROP COLUMN imported_by; UPDATE orders SET industry='Xây dựng'; PRAGMA user_version=1");
  raw.exec("INSERT INTO orders (code,status,title,source,group_id,group_name,msg_id,item_index,sender_name,content_key,created_at,updated_at) VALUES ('MS 1','published','A','zalo','g','Nhóm A','m',0,'Người Đăng','k1','x','x'),('TW-1','pending','B','manual',NULL,'',NULL,NULL,'','k2','x','x')"); raw.close();
  const db = new Database(f); assert.deepEqual(db.all("SELECT code, source_name, source_officer FROM orders ORDER BY id").map(r => ({ ...r })), [{ code: "MS 1", source_name: "Nhóm A", source_officer: "Người Đăng" }, { code: "TW-1", source_name: "", source_officer: "" }]); db.close();
  assert.ok(fs.readdirSync(dir).some(x => x.includes("truoc-nang-cap-v1"))); fs.rmSync(dir, { recursive: true, force: true });
});

test("Đăng ký cán bộ: chờ duyệt, không dò được số đã có tài khoản", async () => {
  const w = await boot(); const tk = w.tokens.super_admin;
  const a = await w.call("POST", "/public/applications", { body: { name: "Người Mới", phone: "0933333333", password: PASS } }), b = await w.call("POST", "/public/applications", { body: { name: "Dò Số", phone: "0900000001", password: PASS } });
  assert.deepEqual([a.status, a.data], [b.status, b.data]);
  assert.equal(await w.login("0933333333"), undefined, "chưa duyệt thì chưa đăng nhập được");
  const apps = (await w.call("GET", "/admin/users", { token: tk })).data.applications; assert.equal(apps.length, 1);
  assert.equal((await w.call("POST", `/admin/applications/${apps[0].id}/approve`, { token: tk, body: { role: "recruiter" } })).status, 200); assert.ok(await w.login("0933333333"));
  await w.stop();
});

test("Agent qua API: khách và cán bộ nhận đúng vai, tắt được từ cài đặt", async () => {
  const w = await boot(); const tk = w.tokens.super_admin;
  await w.call("POST", "/admin/orders", { token: tk, body: { code: "MS 77", title: "Đơn Nữ", company_name: "Xưởng Nữ", industry: "Điện tử", region: "Đài Nam", gender: "Nữ", age_min: 20, age_max: 40, total_slots: 3, base_salary_ntd: 31000, publish: true } });
  const g = (await w.call("POST", "/agent", { body: { message: "nữ 30 tuổi đi Đài Nam", persona: "quan_tri" } })).data; assert.equal(g.face, "lao_dong"); assert.equal(g.orders[0].ref, '"Đơn Nữ"'); assert.doesNotMatch(JSON.stringify(g), /MS 77/);
  assert.equal((await w.call("POST", "/agent", { token: tk, body: { message: "tình hình hôm nay" } })).data.face, "quan_tri");
  assert.equal((await w.call("POST", "/agent", { token: "gia-mao", body: { message: "tình hình hôm nay" } })).data.face, "lao_dong");
  await w.set({ agent_enabled: false }); assert.equal((await w.call("POST", "/agent", { body: { message: "tìm đơn" } })).data.mode, "tat");
  // Nhiều khách dùng 4G có thể chung một địa chỉ mạng: 45 câu một lúc vẫn được, quá 150 câu một phút thì chặn.
  const ask = n => Promise.all(Array.from({ length: n }, () => w.call("POST", "/agent", { body: { message: "a" } }))); assert.ok((await ask(45)).every(r => r.status === 200)); assert.ok((await ask(120)).some(r => r.status === 429));
  await w.stop();
});

test("Mô hình AI chạy tại chỗ (không cần khóa API): đổi định dạng đúng", async () => {
  const w = await boot(); await w.call("POST", "/admin/orders", { token: w.tokens.super_admin, body: { code: "MS 78", title: "Đơn Thử", company_name: "X", industry: "CNC", region: "Đài Trung", total_slots: 3, base_salary_ntd: 31000, publish: true } });
  const seen = [], replies = [{ message: { role: "assistant", content: "", tool_calls: [{ function: { name: "tim_don", arguments: { region: "Đài Trung" } } }] } }, { message: { role: "assistant", content: "<think>nghĩ</think>Có đơn MS 78, lương 31.000 NT$." } }];
  const model = new LocalModel({ model: "thu", fetchImpl: async (url, o) => { seen.push({ url, body: JSON.parse(o.body) }); return { ok: true, json: async () => replies.shift() }; } });
  const r = await new Agent({ ...w.sys, model }).reply({ message: "có đơn nào ở Đài Trung" });
  assert.equal(r.mode, "ai"); assert.equal(r.reply, 'Có đơn "Đơn Thử", lương 31.000 NT$.', "AI nhắc mã thì cũng được thay bằng tên đơn"); assert.equal(seen[0].url, "http://127.0.0.1:11434/api/chat");
  assert.equal(seen[1].body.messages.at(-1).role, "tool"); assert.equal(seen[1].body.messages.at(-1).tool_name, "tim_don"); await w.stop();
});

test("CORS chỉ cho tên miền của web; lỗi máy chủ không lộ chi tiết", async () => {
  const w = await boot();
  const ok = await w.call("GET", "/public/orders", { headers: { origin: "https://hoanqt.github.io" } }), bad = await w.call("GET", "/public/orders", { headers: { origin: "https://ke-xau.example" } });
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://hoanqt.github.io"); assert.equal(bad.headers.get("access-control-allow-origin"), null);
  w.sys.orders.queryPublic = () => { throw new Error("bí mật nội bộ"); }; const e = await w.call("GET", "/public/orders"); assert.equal(e.status, 500); assert.doesNotMatch(JSON.stringify(e.data), /bí mật/);
  await w.stop();
});

test("Đọc tin zca-js: văn bản, ảnh có chú thích, tin riêng bị bỏ", () => {
  const d = { msgId: "9", uidFrom: "5", dName: "Lan", ts: "1700000000000" };
  assert.deepEqual(mapMessage({ type: 1, threadId: "G", data: { ...d, msgType: "webchat", content: "xin chào" } }), { group_id: "G", msg_id: "9", ts: 1700000000000, sender_uid: "5", sender_name: "Lan", kind: "text", text: "xin chào" });
  const p = mapMessage({ type: 1, threadId: "G", data: { ...d, msgType: "chat.photo", content: { title: "Tuyển 5 nam", href: "https://x" } } }); assert.equal(p.kind, "image"); assert.equal(p.text, "Tuyển 5 nam");
  assert.equal(mapMessage({ type: 0, threadId: "U", data: { ...d, content: "tin riêng" } }), null); assert.equal(mapMessage({ type: 1, threadId: "G", data: { content: "x" } }), null);
});

test("Mã nguồn và giao diện không còn mật khẩu mẫu, OTP demo, đơn mẫu", () => {
  const root = path.join(__dirname, ".."), bad = /Dailoan@123|Canbo@123|tw-agent-secret|demo_otp|fillDemo|ZALO_GROUP_HISTORY|buildCustomGroupRecent|DEMO_INCOMING|TWPRO_STATIC_API|zalo-gia/;
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of ["server", "public", "public-hai-ben", "docs", "scripts"].map(x => path.join(root, x)).filter(fs.existsSync).flatMap(walk)) assert.doesNotMatch(fs.readFileSync(f, "utf8"), bad, f);
});
