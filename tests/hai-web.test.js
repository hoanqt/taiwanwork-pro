/** Hai web tách hẳn: dữ liệu riêng, chương trình riêng, web này hỏng thì web kia vẫn chạy. Xem server/webs.js. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { OtherWeb, prepareTwo, healTwo, twoDir } = require("../server/webs");
const { Wire, pair } = require("../server/wire");
const { collect, MOVED, TWO_DB } = require("../server/move");
const { CONSENT_VERSION } = require("../server/leads");
const { writeData, rehearse } = require("../scripts/nhan-chuyen");
const { copyData } = require("../scripts/tu-dong-bo");
const { Database } = require("../server/db");
const { BackupService } = require("../server/backup");
const { FakeZalo, msg, order } = require("./zalo-gia");

const PASS = "mat-ma-thu-8642", tmp = n => fs.mkdtempSync(path.join(os.tmpdir(), n)), rm = d => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }), sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, fn, ms = 40000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await fn()) return; throw new Error(`chờ quá lâu: ${what}`); };
const system = (WEB, dataDir, o = {}) => createSystem({ ...loadConfig({ WEB, HOST_DATA_DIR: o.host }), dataDir }, { adapter: o.zalo || new FakeZalo(), model: null, env: {}, log: () => {}, zaloOptions: { pageDelayMs: 0, retryMs: [20] } });

const boss = s => s.users.byId(s.db.get("SELECT id FROM users WHERE role='super_admin'").id);

/** Dữ liệu của web chính trước ngày tách: đơn hai bên, cán bộ hai bên, một khách, một phiên đăng nhập, phiên Zalo, tệp đơn. */
async function before(dir) {
  const s = system("hai-ben", dir), A = s.users.byId((await s.users.create(null, { name: "Admin Thử", phone: "0900000001", role: "super_admin", password: PASS }, { firstAdmin: true })).id);
  await s.users.create(A, { name: "Cán Bộ Đài", phone: "0900000011", role: "recruiter", market: "dai_loan", password: PASS }); await s.users.create(A, { name: "Cán Bộ Âu", phone: "0900000021", role: "recruiter", market: "chau_au", password: PASS });
  s.db.run("UPDATE users SET must_change_password=0");
  s.orders.createManual(A, { title: "Đơn có trước khi tách", region: "Đài Trung", industry: "CNC", total_slots: 3, base_salary_ntd: 31000, publish: true });
  s.euOrders.create(A, { title: "Hái dâu thử", country: "Hy Lạp", industry: "Nông nghiệp", employer: "Trang trại Thử", total_slots: 4, salary_min: 920, publish: true });
  s.settings.update({ hotline_phone: "0900000009", company_name: "Công ty Thử" }); s.leads.create({ name: "Khách Kín", phone: "0900000333", consent: true, consent_version: CONSENT_VERSION });
  s.settings.setRaw("zalo_session", "phien-thu"); await s.users.login({ phone: "0900000001", password: PASS }, {}); s.insight.record({ message: "lương bao nhiêu", market: "dai_loan", persona: "lao_dong", topics: [] });
  fs.mkdirSync(path.join(dir, "tep-dai-loan"), { recursive: true }); fs.writeFileSync(path.join(dir, "tep-dai-loan", "a.txt"), "tin gốc"); await s.stop();
}
const count = (dir, t) => { const d = new Database(path.join(dir, "taiwanwork.sqlite")); try { return d.get(`SELECT COUNT(*) n FROM ${t}`).n; } finally { d.close(); } };

test("Tách dữ liệu một lần: có đơn, tài khoản, cài đặt; không có khách, phiên đăng nhập, phiên Zalo; mất dữ liệu thì lấy từ bản sao lưu của chính web đó", async t => {
  const dir = tmp("tw-tach-"), two = twoDir(dir); t.after(() => rm(dir)); await before(dir); assert.deepEqual([count(dir, "leads"), count(dir, "sessions")], [1, 1]);
  fs.mkdirSync(path.join(two, "dang-tach"), { recursive: true }); fs.writeFileSync(path.join(two, "dang-tach", "a.sqlite"), "bản nháp bị tắt ngang");
  assert.equal(prepareTwo(dir), "tu-web-chinh"); assert.ok(!fs.existsSync(path.join(two, "dang-tach")), "không để sót bản nháp có thông tin khách"); assert.deepEqual(["orders", "eu_orders", "users", "leads", "lead_events", "sessions", "agent_questions", "daily_counts", "zalo_messages"].map(x => count(two, x)), [1, 1, 3, 0, 0, 0, 0, 0, 0]);
  const raw = fs.readFileSync(path.join(two, "taiwanwork.sqlite")); assert.ok(!raw.includes("phien-thu"), "xóa hẳn khỏi tệp, không chỉ đánh dấu xóa"); assert.equal(fs.readFileSync(path.join(two, "tep-dai-loan", "a.txt"), "utf8"), "tin gốc"); assert.equal(fs.readFileSync(path.join(two, "secret.key"), "utf8"), fs.readFileSync(path.join(dir, "secret.key"), "utf8"));
  assert.deepEqual([count(dir, "leads"), count(dir, "sessions")], [1, 1], "web chính còn nguyên");
  let s = system("hai-ben", two, { host: dir }); const A = boss(s); assert.equal(s.settings.get("hotline_phone"), "0900000009"); s.orders.createManual(A, { title: "Đơn chỉ ở web hai tab", region: "Đài Nam", industry: "CNC", total_slots: 1, base_salary_ntd: 31000 }); s.backup.create(); await s.stop();
  assert.equal(prepareTwo(dir), "co-san"); assert.equal(count(two, "orders"), 2, "đã có dữ liệu thì không chép đè"); assert.equal(count(dir, "orders"), 1);
  fs.rmSync(path.join(two, "taiwanwork.sqlite")); assert.equal(prepareTwo(dir), "tu-ban-sao"); assert.equal(count(two, "orders"), 2);
});

test("Tệp dữ liệu web hai tab bị hỏng: tự lấy bản sao lưu mới nhất còn đọc được, giữ tệp hỏng; không hỏng hay không có bản sao thì không đụng vào", { timeout: 60000 }, async t => {
  const dir = tmp("tw-hong-"), two = twoDir(dir), file = path.join(two, "taiwanwork.sqlite"), copies = path.join(two, "sao-luu"), aside = () => fs.readdirSync(two).filter(f => /^hong-\d+\.sqlite$/.test(f)); await before(dir); prepareTwo(dir);
  const good = fs.readFileSync(file), junk = Buffer.alloc(30000, 7); fs.writeFileSync(file, junk); assert.equal(healTwo(dir), "", "chưa có bản sao lưu thì để nguyên, không dựng lại từ web chính"); assert.ok(fs.readFileSync(file).equals(junk)); fs.writeFileSync(file, good);
  const s = system("hai-ben", two, { host: dir }); s.orders.createManual(boss(s), { title: "Đơn chỉ ở web hai tab", region: "Đài Nam", industry: "CNC", total_slots: 1, base_salary_ntd: 31000 }); const kept = s.backup.create().name; await s.stop();
  assert.equal(healTwo(dir), "", "tệp còn tốt thì không thay"); assert.deepEqual(aside(), []); fs.writeFileSync(path.join(copies, "taiwanwork-20990101-000000.sqlite"), "bản sao cũng hỏng"); fs.writeFileSync(file, junk);
  // Mở thật: web hai tab chết hai lần liền rồi tự lành, không ai phải bấm gì.
  const said = [], other = new OtherWeb({ config: { ...loadConfig({}), dataDir: dir }, log: (...a) => said.push(a.join(" ")), info: () => {}, waits: [0.2] }); t.after(async () => { await other.stop(); rm(dir); });
  other.start(); await until("tự khôi phục và mở lại", () => other.running); assert.ok(said.some(x => x.includes(`đã tự lấy lại từ bản sao lưu ${kept}`)), said.join("\n")); await other.stop();
  assert.equal(count(two, "orders"), 2); assert.equal(aside().length, 1); assert.ok(fs.readFileSync(path.join(two, aside()[0])).equals(junk), "tệp hỏng còn nguyên để cứu tiếp");
  const d = new Database(file); try { assert.equal(d.get("SELECT COUNT(*) n FROM audit_logs WHERE action LIKE 'Dữ liệu bị hỏng%'").n, 1, "Super Admin thấy trong nhật ký"); } finally { d.close(); }
  const b = new BackupService({ db: null, dir: copies }); assert.equal(b.dropBroken(), 0); assert.ok(b.dropBroken(Date.now() + 8 * 86400e3) > 0, "trong tệp hỏng có thông tin khách nên không giữ lâu"); assert.ok(!fs.readdirSync(two).some(f => f.startsWith("hong-")));
});

test("Chạy thật hai chương trình: tài khoản và đơn độc lập, web hai tab bị tắt ngang thì web chính vẫn chạy và tự mở lại web kia", { timeout: 120000 }, async t => {
  const dir = tmp("tw-hai-"); await before(dir); const zalo = new FakeZalo(), main = system("", dir, { zalo }), said = [];
  const other = new OtherWeb({ config: { ...loadConfig({}), dataDir: dir }, log: (...a) => said.push(a.join(" ")), info: () => {}, waits: [0.5] }), server = createApp(main, { other, wire: other.wire }).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  const site = `http://127.0.0.1:${server.address().port}`, get = (u, o) => fetch(site + u, { redirect: "manual", ...o }), token = {};
  const call = async (at, method, url, body, as) => { const r = await get(`${at}/api${url}`, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(as ? { authorization: `Bearer ${token[as]}` } : {}) }, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  main.link(other.wire); t.after(async () => { await other.stop(); server.close(); server.closeAllConnections(); await main.stop(); rm(dir); });

  // Chưa mở được web hai tab: khách thấy trang chờ, web chính như thường.
  let r = await get("/hai-ben"); assert.equal(r.status, 503); assert.match(await r.text(), /Web đang mở lại[\s\S]*Xem đơn đi Đài Loan/); assert.equal((await call("/hai-ben", "GET", "/public/orders")).data.code, "RESTING"); assert.equal((await call("", "GET", "/health")).data.hai_ben, false);
  other.start(); await until("web hai tab mở", () => other.running); assert.equal((await call("", "GET", "/health")).data.hai_ben, true); assert.equal((await call("/hai-ben", "GET", "/health")).data.ok, true);

  // Cùng mật khẩu lúc tách, nhưng mỗi web một phiên đăng nhập, một danh sách đơn.
  const login = (at, phone) => call(at, "POST", "/auth/login", { phone, password: PASS }); token.chinh = (await login("", "0900000001")).data.token; token.hai = (await login("/hai-ben", "0900000001")).data.token;
  assert.equal((await call("/hai-ben", "GET", "/auth/me", null, "chinh")).status, 401, "phiên của web này không mở được web kia");
  const don = { title: "Đơn riêng web hai tab", region: "Đài Nam", industry: "Công xưởng", total_slots: 2, base_salary_ntd: 31000, publish: true }; assert.equal((await call("/hai-ben", "POST", "/admin/orders", don, "hai")).status, 201);
  const titles = async at => (await call(at, "GET", "/public/orders")).data.orders.map(o => o.title).sort(); assert.equal((await titles("")).length, 1); assert.equal((await titles("/hai-ben")).length, 2); assert.equal((await call("/hai-ben", "GET", "/public/eu/orders")).data.orders.length, 1);
  assert.equal((await call("/hai-ben", "GET", "/admin/leads?status=all", null, "hai")).data.leads.length, 0); assert.equal((await call("", "GET", "/admin/leads?status=all", null, "chinh")).data.leads.length, 1);
  // Cán bộ Châu Âu đăng nhập nhầm ở web chính thì được chỉ sang đúng chỗ.
  const wrong = await login("", "0900000021"); assert.equal(wrong.status, 403); assert.match(wrong.data.error, /\/hai-ben\/admin\.html/); assert.equal((await login("/hai-ben", "0900000021")).status, 200);
  // Tệp gửi lên đi qua web chính vẫn nguyên vẹn; địa chỉ mạng của khách đi theo.
  const up = await get(`/hai-ben/api/admin/files?name=${encodeURIComponent("don.txt")}`, { method: "POST", headers: { authorization: `Bearer ${token.hai}`, "content-type": "application/octet-stream" }, body: Buffer.from("Công ty: Xưởng Gửi Qua\nĐịa điểm: Đài Trung\nSố lượng: 3 nam\nLương cơ bản: 30.900") }); assert.ok(up.status < 300, String(up.status));
  for (let i = 0; i < 12; i++) await call("/hai-ben", "POST", "/auth/login", { phone: "0900000099", password: "sai-mat-khau-1" }); const far = await get("/hai-ben/api/auth/login", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }, body: JSON.stringify({ phone: "0900000001", password: PASS }) }); assert.equal(far.status, 200, "người khác gõ sai nhiều lần thì khách ở địa chỉ khác không bị chặn theo");

  // Zalo nối một lần ở web chính, web hai tab dùng nhờ được ngay. Nhóm và đơn của web nào ở web đó.
  const linked = async () => (await call("/hai-ben", "GET", "/health")).data.zalo; assert.equal(await linked(), false); zalo.joined = [{ id: "N1", name: "Nhóm Một", member_count: 9 }, { id: "N2", name: "Nhóm Hai", member_count: 9 }]; zalo.messages = [msg("N2", order({ company: "Xưởng Nhóm Hai" }))];
  main.settings.removeRaw("zalo_session"); assert.equal((await call("", "POST", "/admin/zalo/qr", null, "chinh")).status, 200); await until("web hai tab dùng nhờ Zalo", linked);
  const z = (await call("/hai-ben", "GET", "/admin/zalo", null, "hai")).data; assert.deepEqual([z.state, z.shared, z.account.name], ["connected", true, "Zalo Phụ Thử"]); assert.equal((await call("", "GET", "/admin/zalo", null, "chinh")).data.shared, false);
  assert.equal((await call("/hai-ben", "GET", "/admin/groups/available", null, "hai")).data.groups.length, 2); assert.equal((await call("/hai-ben", "POST", "/admin/groups", { ids: ["N2"] }, "hai")).data.added, 1); assert.equal((await call("", "GET", "/admin/groups", null, "chinh")).data.groups.length, 0, "thêm nhóm ở web hai tab không thêm ở web chính");
  zalo.session.h.onMessage(msg("N2", order({ company: "Xưởng Tin Mới" }), 0)); const scan = async () => { const v = await call("/hai-ben", "POST", "/admin/scans", {}, "hai"); assert.equal(v.status, 202, JSON.stringify(v.data)); let d; await until("quét xong", async () => (d = (await call("/hai-ben", "GET", `/admin/scans/${v.data.id}`, null, "hai")).data).status !== "running"); return d; };
  const v = await scan(); assert.deepEqual([v.status, v.total.found], ["done", 2], JSON.stringify(v)); assert.equal(main.db.get("SELECT COUNT(*) n FROM zalo_messages").n, 0); assert.equal(main.db.get("SELECT COUNT(*) n FROM orders").n, 1, "web chính không có đơn của nhóm đó");
  // Danh sách nick chung: khóa, mở lại từ web hai tab là làm trên đúng nick của web chính.
  const nick = z.nicks[0].id; assert.deepEqual((await call("/hai-ben", "POST", `/admin/zalo/nick/${nick}/lock`, null, "hai")).data.nicks.map(n => n.state), ["locked"]); assert.equal(main.zalo.connected, false); await until("web hai tab biết", async () => !(await linked()));
  await call("/hai-ben", "POST", `/admin/zalo/nick/${nick}/unlock`, null, "hai"); await until("mở lại cho cả hai", async () => main.zalo.connected && await linked());

  // Super Admin sang quản trị web kia khỏi đăng nhập lại, cả hai chiều. Người khác không có lối này.
  r = await call("", "POST", "/admin/other-web", {}, "chinh"); assert.equal(r.status, 200, JSON.stringify(r.data)); token.sang = r.data.token; assert.equal((await call("/hai-ben", "GET", "/auth/me", null, "sang")).data.user.role, "super_admin"); assert.equal((await call("", "GET", "/auth/me", null, "sang")).status, 401);
  r = await call("/hai-ben", "POST", "/admin/other-web", {}, "hai"); token.ve = r.data.token; assert.equal((await call("", "GET", "/auth/me", null, "ve")).data.user.role, "super_admin"); token.cb = (await login("", "0900000011")).data.token; assert.equal((await call("", "POST", "/admin/other-web", {}, "cb")).status, 403);

  // Tắt ngang web hai tab.
  const old = other.child.pid; other.child.kill("SIGKILL"); await until("biết web kia đã tắt", () => !other.running); r = await get("/hai-ben/admin.html"); assert.equal(r.status, 503); assert.equal((await get("/")).status, 200); assert.equal((await titles("")).length, 1);
  await until("web hai tab tự mở lại", () => other.running); assert.notEqual(other.child.pid, old); assert.equal((await titles("/hai-ben")).length, 2, "dữ liệu còn nguyên"); assert.equal((await call("/hai-ben", "GET", "/auth/me", null, "hai")).status, 200, "không phải đăng nhập lại"); assert.match(said.join("\n"), /Web chính vẫn chạy/);
  assert.equal(main.zalo.connected, true, "web chính vẫn giữ Zalo"); await until("mở lại là dùng chung Zalo tiếp", linked); assert.equal((await scan()).status, "done");
  const child = other.child; await other.stop(); assert.ok(child.exitCode === 0 || child.signalCode, "tắt web chính thì web kia tắt theo"); assert.equal((await get("/hai-ben")).status, 503);
});

test("Web chính không có phần Châu Âu: không đường dẫn, không tên cán bộ, không nút chọn bên", async t => {
  const dir = tmp("tw-chinh-"); t.after(() => rm(dir)); await before(dir); const s = system("", dir), app = createApp(s); try {
    assert.deepEqual(app.locals.routes.filter(r => r.side === "chau_au" || /\/eu\//.test(r.url)), []);
    const server = app.listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r)); const base = `http://127.0.0.1:${server.address().port}/api`, post = await fetch(`${base}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "0900000011", password: PASS }) }), { token } = await post.json();
    const get = async u => (await fetch(base + u, { headers: { authorization: `Bearer ${token}` } })).json(), meta = await get("/admin/meta"); assert.equal(meta.markets, null); assert.equal(meta.eu, null); assert.doesNotMatch(JSON.stringify(meta), /Cán Bộ Âu/); assert.equal((await fetch(`${base}/public/eu/orders`)).status, 404); assert.equal((await fetch(`${base}/admin/eu/orders`, { headers: { authorization: `Bearer ${token}` } })).status, 404);
    await assert.rejects(s.users.create(boss(s), { name: "Người Mới", phone: "0900000051", role: "recruiter", market: "chau_au", password: PASS }), /trang quản trị/); server.close(); server.closeAllConnections();
  } finally { await s.stop(); }
  for (const f of ["admin.js", "admin.css", "don-hang.js", "don-dai-loan.js", "nap-don.js", "nguon-don.js", "so-don.js", "xem-tep.js", "xem-thu.js", "nhom-zalo.js", "anh-don.js", "styles.css", "sw.js", "ma.html", "ma.css", "ma.js"]) assert.equal(...["public", "public-hai-ben"].map(d => fs.readFileSync(path.join(__dirname, "..", d, f), "utf8")), `${f}: trang quản trị hai web phải giống nhau, sửa một bên thì chép sang bên kia`);
  // Super Admin sang quản trị web kia: phiên phải được để đúng chỗ web kia tìm.
  const conf = d => { const w = {}; new Function("window", fs.readFileSync(path.join(__dirname, "..", d, "config.js"), "utf8"))(w); return w.TW_CONFIG; }, one = conf("public"), two = conf("public-hai-ben"); assert.deepEqual([one.webKia.luu, two.webKia.luu], [two.luu, one.luu]); assert.deepEqual([one.webKia.url, two.webKia.url], [`${two.apiBase}/admin.html`, `${one.apiBase}/admin.html`]);
  const read = f => fs.readFileSync(path.join(__dirname, "../public", f), "utf8"); assert.doesNotMatch(read("admin.html"), /quan-ly-au|hai-ben/); assert.ok(!fs.existsSync(path.join(__dirname, "../public/quan-ly-au.js")));
});

test("Chép về máy tính và chuyển sang máy khác đều có đủ dữ liệu của hai web", async t => {
  const dir = tmp("tw-goi-"), pc = tmp("tw-pc2-"), moi = path.join(tmp("tw-moi2-"), "data"); t.after(() => [dir, pc, path.dirname(moi)].forEach(rm)); await before(dir); prepareTwo(dir); let s = system("hai-ben", twoDir(dir), { host: dir }); s.orders.createManual(boss(s), { title: "Đơn chỉ ở web hai tab", region: "Đài Nam", industry: "CNC", total_slots: 1, base_salary_ntd: 31000 }); await s.stop();
  s = system("", dir); const server = createApp(s).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  try {
    fs.copyFileSync(path.join(dir, "secret.key"), path.join(pc, "secret.key")); fs.writeFileSync(path.join(pc, MOVED), "x"); const name = await copyData({ dataDir: pc, web: `http://127.0.0.1:${server.address().port}` });
    const n = f => { const d = new Database(f); try { return d.get("SELECT COUNT(*) n FROM orders").n; } finally { d.close(); } }; assert.equal(n(path.join(pc, "sao-luu", name)), 1); assert.equal(n(path.join(pc, "hai-ben", "sao-luu", name)), 2);
    const files = collect(dir, "", { keepSessions: true }); assert.ok(files[TWO_DB]); await rehearse({ files, env: {} }); writeData(moi, { files, env: {} }); assert.equal(count(moi, "orders"), 1); assert.equal(count(twoDir(moi), "orders"), 2); assert.equal(prepareTwo(moi), "co-san", "máy mới dùng đúng dữ liệu của web hai tab");
  } finally { server.close(); server.closeAllConnections(); await s.stop(); }
});

/** Hai web nối với nhau như khi chạy thật: tin đi qua dạng chữ, tới nơi ở lượt sau. */
function noi(a, b) { const [x, y] = pair(); a.link(x); b.link(y); if (b.zalo.hub !== b.zalo.own) b.zalo.hub.get = async url => Buffer.from(`tải ${url}`); }

test("Nick Zalo chung cho hai web: web nào cũng quản lý được, mỗi web giữ nhóm, tin và đơn riêng", async t => {
  const dir = tmp("tw-chung-"), two = twoDir(dir); t.after(() => rm(dir)); await before(dir); prepareTwo(dir); const z = new FakeZalo(), z2 = new FakeZalo(), a = system("", dir, { zalo: z }), b = system("hai-ben", two, { zalo: z2, host: dir }), A = boss(a), B = boss(b); a.settings.removeRaw("zalo_session");
  const n = (s, table) => s.db.get(`SELECT COUNT(*) n FROM ${table}`).n, acts = s => s.db.all("SELECT action, target, user_name FROM audit_logs WHERE action LIKE '%nick Zalo%' ORDER BY id").map(x => `${x.action}: ${x.target}, ${x.user_name}`); z.joined = ["chung", "rieng", "au", "la"].map(id => ({ id, name: `Nhóm ${id}`, member_count: 3 }));
  try {
    noi(a, b); await until("hỏi được web chính", () => b.zalo.hub.ready, 3000); assert.deepEqual([b.zalo.status().shared, a.zalo.status().shared, b.zalo.connected], [true, false, false]); assert.throws(() => b.scanner.start(B), /Chưa/);
    // Thêm nick từ web hai tab: kết nối và phiên nằm ở web chính, web hai tab chỉ có tên và tình trạng.
    z.autoLogin = false; await b.zalo.manage(B, "qr"); let v; await until("có mã", async () => (v = await b.zalo.view({ full: true })).adding.qr, 3000); const key = await b.zalo.enterScreen(v.screen.code); assert.equal((await b.zalo.lookScreen(key)).state, "waiting_qr"); await assert.rejects(b.zalo.lookScreen("sai"), e => e.status === 410); assert.equal((await a.zalo.view({ full: true })).adding.state, "waiting_qr"); z.autoLogin = true; z.finish();
    await until("web hai tab nối theo", () => b.zalo.connected, 3000); assert.equal(b.zalo.account.phone_tail, "321"); assert.equal(z2.session, null, "web hai tab không tự nối Zalo"); assert.deepEqual([b.settings.getRaw("zalo_session"), b.settings.getRaw("zalo_nicks")], [null, null], "phiên đăng nhập Zalo chỉ nằm ở web chính"); assert.doesNotMatch(JSON.stringify([b.zalo.hub.nicks(), await b.zalo.view({ full: true })]), /cookie|uid/);
    await until("ghi nhật ký hai nơi", () => acts(a).length && acts(b).length, 3000); assert.deepEqual([acts(a), acts(b)], [["Thêm nick Zalo: Zalo Phụ Thử, Admin Thử (web hai tab)"], ["Thêm nick Zalo: Zalo Phụ Thử, Admin Thử"]]);

    await a.groups.add(A, ["chung"]); await b.groups.add(B, ["chung", "rieng"]); await b.euGroups.add(B, ["au"]); assert.deepEqual([a.groups.active().length, b.groups.active().length], [1, 2]);
    const hear = (...m) => m.forEach(x => z.session.h.onMessage(x)); hear(msg("chung", order({ company: "Xưởng Chung" }), 0), msg("rieng", order({ company: "Xưởng Riêng" }), 0), msg("au", "ĐƠN HÀNG BA LAN\nCông việc: Đóng gói thực phẩm\nSố lượng: 5 nam\nTuổi: 20-45\nLương: 5200 PLN/tháng", 0), msg("la", order(), 0));
    await until("tin sang tới web hai tab", () => n(b, "eu_messages") === 1, 3000); assert.deepEqual([n(a, "zalo_messages"), n(b, "zalo_messages")], [1, 2], "nhóm chưa thêm thì không web nào lưu"); assert.deepEqual([b.zalo.status().heard.group, b.zalo.status().heard.kept], [4, 3]); assert.deepEqual([a.zalo.status().nicks[0].groups, b.zalo.status().nicks[0].groups, b.zalo.status({ side: "chau_au" }).nicks[0].groups], [1, 2, 1], "mỗi web, mỗi bên chỉ đếm nhóm của mình");
    z.messages = [msg("rieng", order({ company: "Xưởng Tin Cũ" }), 5, { sender_name: "", sender_uid: "u9" })]; z.names = { u9: "Anh Nguồn" }; b.scanner.start(B); await b.scanner.promise; a.scanner.start(A); await a.scanner.promise;
    const firms = s => s.db.all("SELECT company_name c FROM orders WHERE source='zalo' ORDER BY c").map(r => r.c); assert.deepEqual(firms(b), ["Xưởng Chung", "Xưởng Riêng", "Xưởng Tin Cũ"]); assert.deepEqual(firms(a), ["Xưởng Chung"]); assert.equal(b.db.get("SELECT source_officer x FROM orders WHERE company_name='Xưởng Tin Cũ'").x, "Anh Nguồn", "hỏi được tên người đăng");
    b.euIntake.scan(B); await b.euIntake.promise; assert.equal(n(b, "eu_orders"), 2); assert.equal((await b.zalo.download("https://f.zdn.vn/a.jpg", 99)).toString(), "tải https://f.zdn.vn/a.jpg");
    b.groups.remove(B, "chung"); assert.deepEqual([a.groups.active().length, firms(a).length, n(a, "zalo_messages")], [1, 1, 1], "gỡ nhóm ở web này không đụng web kia");

    // Điện thoại chỉ gửi tin cũ cho một web một lúc, và chỉ xin nhóm của web đang hỏi.
    let go; z.phoneWait = new Promise(r => { go = r; }); z.phoneMessages = [msg("rieng", order({ company: "Xưởng Điện Thoại" }), 20)]; b.zalo.syncPhone(B, 2); await until("điện thoại đang hỏi", () => /Đồng bộ ngay/.test(b.zalo.phoneStatus().text), 3000);
    assert.deepEqual(z.phoneAsked.groupIds, ["rieng"]); assert.throws(() => a.zalo.syncPhone(A, 2), /Web kia đang lấy tin cũ/); go(); await b.zalo.phonePromise; assert.equal(b.zalo.phoneStatus().saved, 1); await b.scanner.promise; assert.ok(firms(b).includes("Xưởng Điện Thoại"));
    z.phoneWait = new Promise(r => { go = r; }); a.zalo.syncPhone(A, 2); b.zalo.syncPhone(B, 2); await b.zalo.phonePromise; assert.match(b.zalo.phoneStatus().text, /Web kia đang lấy tin cũ/); go(); await a.zalo.phonePromise; assert.equal(a.zalo.phoneStatus().state, "done"); z.phoneWait = null;
    const id = a.zalo.status().nicks[0].id; await assert.rejects(b.zalo.hub.call(id, "stop"), /Không có lệnh/, "chỉ hỏi được những gì đã khai trong CALLS"); await assert.rejects(b.zalo.hub.manage("forgetAll"), /Không có lệnh/); await assert.rejects(b.zalo.hub.wire.ask("orders"), /Không có lệnh/, "không có đường lấy đơn của web kia");

    // Rớt mạng rồi tự nối lại, thêm nick thứ hai, khóa và loại bỏ: hai web thấy như nhau.
    z.restoreFails = true; z.session.h.onClosed("network"); await until("web hai tab biết mất kết nối", () => !b.zalo.connected, 3000); assert.match(b.zalo.message, /Zalo Phụ Thử/); z.restoreFails = false; await until("nối lại cả hai", () => a.zalo.connected && b.zalo.connected, 3000);
    z.account = { uid: "7", name: "Nick Bảy", phone_tail: "777" }; await a.zalo.manage(A, "qr"); await until("web hai tab thấy nick mới", () => b.zalo.status().nicks.length === 2, 3000); assert.deepEqual(b.zalo.status().nicks.map(x => x.state), ["connected", "connected"]);
    v = await b.zalo.manage(B, "lock", { id }); assert.deepEqual(v.nicks.map(x => [x.name, x.state]), [["Zalo Phụ Thử", "locked"], ["Nick Bảy", "connected"]]); assert.deepEqual(a.zalo.status({ full: true }).nicks.map(x => x.state), ["locked", "connected"]); await b.zalo.manage(B, "remove", { id }); await assert.rejects(b.zalo.manage(B, "unlock", { id }), e => e.status === 404); assert.equal(a.zalo.status({ full: true }).nicks.length, 1);
  } finally { await b.stop(); await a.stop(); }
});

test("Web hai tab từng nối nick Zalo riêng: nick đó được giao cho web chính giữ, không phải quét lại", async t => {
  const dir = tmp("tw-giao-"), two = twoDir(dir); t.after(() => rm(dir)); await before(dir); prepareTwo(dir); let b = system("hai-ben", two, { host: dir }); const B = () => boss(b); b.zalo.hub.adapter.account = { uid: "2", name: "Nick Riêng", phone_tail: "222" }; await b.zalo.manage(B(), "qr"); await until("nối riêng", () => b.zalo.connected, 3000); await b.stop();
  fs.writeFileSync(path.join(two, "zalo-dang-noi.txt"), "x"); const z = new FakeZalo(), a = system("", dir, { zalo: z }); z.account = { uid: "2", name: "Nick Riêng", phone_tail: "222" }; b = system("hai-ben", two, { host: dir }); assert.ok(!fs.existsSync(path.join(two, "zalo-dang-noi.txt")));
  try { a.settings.removeRaw("zalo_session"); assert.ok(b.settings.getRaw("zalo_nicks")); noi(a, b); await until("web chính nối nick đó", () => a.zalo.connected && b.zalo.connected, 3000); assert.deepEqual(z.restored, ["2"]); assert.equal(b.zalo.account.name, "Nick Riêng"); await until("web hai tab không giữ phiên nữa", () => !b.settings.getRaw("zalo_nicks") && !b.settings.getRaw("zalo_session"), 3000); assert.ok(a.settings.getRaw("zalo_nicks")); }
  finally { await b.stop(); await a.stop(); }
});

test("Sang quản trị web kia: web kia tự kiểm tài khoản, không khớp hoặc không phải Super Admin thì phải đăng nhập bằng mật khẩu", async t => {
  const dir = tmp("tw-sang-"), two = twoDir(dir); t.after(() => rm(dir)); await before(dir); prepareTwo(dir); const a = system("", dir), b = system("hai-ben", two, { host: dir }), [x, y] = pair(); a.link(x); b.link(y); const A = boss(a), open = () => a.users.openOther(x, A, { ip: "10.0.0.1", userAgent: "thử" });
  try {
    const { token } = await open(), u = b.users.authenticate(token); assert.equal(u.id, A.id); assert.equal(a.users.authenticate(token), null); assert.deepEqual({ ...b.db.get("SELECT action, target, ip FROM audit_logs ORDER BY id DESC LIMIT 1") }, { action: "Đăng nhập", target: "từ trang quản trị của web kia", ip: "10.0.0.1" });
    for (const [set, back] of [["phone='0900000077'", "phone='0900000001'"], ["role='manager'", "role='super_admin'"], ["status='locked'", "status='active'"], ["must_change_password=1", "must_change_password=0"]]) { b.db.run(`UPDATE users SET ${set} WHERE id=?`, A.id); await assert.rejects(open(), e => e.status === 403 && /đăng nhập bằng mật khẩu/.test(e.message), set); b.db.run(`UPDATE users SET ${back} WHERE id=?`, A.id); }
    await open(); const dead = new Wire(() => false); await assert.rejects(a.users.openOther(dead, A, {}), e => e.status === 503);
  } finally { await b.stop(); await a.stop(); }
});
