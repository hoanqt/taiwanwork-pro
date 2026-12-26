/** Hai web tách hẳn: dữ liệu riêng, chương trình riêng, web này hỏng thì web kia vẫn chạy. Xem server/webs.js. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { OtherWeb, prepareTwo, twoDir, zaloGuard } = require("../server/webs");
const { collect, MOVED, TWO_DB } = require("../server/move");
const { CONSENT_VERSION } = require("../server/leads");
const { writeData, rehearse } = require("../scripts/nhan-chuyen");
const { copyData } = require("../scripts/tu-dong-bo");
const { Database } = require("../server/db");
const { FakeZalo } = require("./zalo-gia");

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

test("Chạy thật hai chương trình: tài khoản và đơn độc lập, web hai tab bị tắt ngang thì web chính vẫn chạy và tự mở lại web kia", { timeout: 120000 }, async t => {
  const dir = tmp("tw-hai-"); await before(dir); const main = system("", dir), said = [];
  const other = new OtherWeb({ config: { ...loadConfig({}), dataDir: dir }, log: (...a) => said.push(a.join(" ")), info: () => {}, waits: [0.5] }), server = createApp(main, { other }).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  const site = `http://127.0.0.1:${server.address().port}`, get = (u, o) => fetch(site + u, { redirect: "manual", ...o }), token = {};
  const call = async (at, method, url, body, as) => { const r = await get(`${at}/api${url}`, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(as ? { authorization: `Bearer ${token[as]}` } : {}) }, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  t.after(async () => { await other.stop(); server.close(); server.closeAllConnections(); await main.stop(); rm(dir); });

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

  // Tắt ngang web hai tab.
  const old = other.child.pid; other.child.kill("SIGKILL"); await until("biết web kia đã tắt", () => !other.running); r = await get("/hai-ben/admin.html"); assert.equal(r.status, 503); assert.equal((await get("/")).status, 200); assert.equal((await titles("")).length, 1);
  await until("web hai tab tự mở lại", () => other.running); assert.notEqual(other.child.pid, old); assert.equal((await titles("/hai-ben")).length, 2, "dữ liệu còn nguyên"); assert.equal((await call("/hai-ben", "GET", "/auth/me", null, "hai")).status, 200, "không phải đăng nhập lại"); assert.match(said.join("\n"), /Web chính vẫn chạy/);
  const child = other.child; await other.stop(); assert.ok(child.exitCode === 0 || child.signalCode, "tắt web chính thì web kia tắt theo"); assert.equal((await get("/hai-ben")).status, 503);
});

test("Web chính không có phần Châu Âu: không đường dẫn, không tên cán bộ, không nút chọn bên", async t => {
  const dir = tmp("tw-chinh-"); t.after(() => rm(dir)); await before(dir); const s = system("", dir), app = createApp(s); try {
    assert.deepEqual(app.locals.routes.filter(r => r.side === "chau_au" || /\/eu\//.test(r.url)), []);
    const server = app.listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r)); const base = `http://127.0.0.1:${server.address().port}/api`, post = await fetch(`${base}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "0900000011", password: PASS }) }), { token } = await post.json();
    const get = async u => (await fetch(base + u, { headers: { authorization: `Bearer ${token}` } })).json(), meta = await get("/admin/meta"); assert.equal(meta.markets, null); assert.equal(meta.eu, null); assert.doesNotMatch(JSON.stringify(meta), /Cán Bộ Âu/); assert.equal((await fetch(`${base}/public/eu/orders`)).status, 404); assert.equal((await fetch(`${base}/admin/eu/orders`, { headers: { authorization: `Bearer ${token}` } })).status, 404);
    await assert.rejects(s.users.create(boss(s), { name: "Người Mới", phone: "0900000051", role: "recruiter", market: "chau_au", password: PASS }), /trang quản trị/); server.close(); server.closeAllConnections();
  } finally { await s.stop(); }
  for (const f of ["admin.js", "admin.css", "don-hang.js", "don-dai-loan.js", "nap-don.js", "nguon-don.js", "styles.css", "sw.js"]) assert.equal(...["public", "public-hai-ben"].map(d => fs.readFileSync(path.join(__dirname, "..", d, f), "utf8")), `${f}: trang quản trị hai web phải giống nhau, sửa một bên thì chép sang bên kia`);
  const read = f => fs.readFileSync(path.join(__dirname, "../public", f), "utf8"); assert.doesNotMatch(read("admin.html"), /quan-ly-au|hai-ben/); assert.ok(!fs.existsSync(path.join(__dirname, "../public/quan-ly-au.js")));
});

test("Mỗi web một tài khoản Zalo: quét trùng tài khoản web kia đang dùng thì không nối và nói rõ lý do", async t => {
  const dir = tmp("tw-zalo-"), two = twoDir(dir); t.after(() => rm(dir)); await before(dir); prepareTwo(dir); const z1 = new FakeZalo(), z2 = new FakeZalo(), a = system("", dir, { zalo: z1 }), b = system("hai-ben", two, { zalo: z2, host: dir }); let told = 0; b.zalo.onTaken = () => { told++; };
  try {
    a.settings.removeRaw("zalo_session"); a.zalo.startQr(boss(a)); await until("web chính nối Zalo", () => a.zalo.connected, 3000);
    b.zalo.startQr(boss(b)); await until("web hai tab từ chối", () => b.zalo.state === "error", 3000); assert.equal(b.zalo.connected, false); assert.match(JSON.stringify(b.zalo.status()), /đang dùng cho web chính/); assert.equal(told, 1, "báo web chính nối lại"); assert.equal(a.zalo.connected, true);
    // Web chính vừa bị đá vì lần quét nhầm đó: vẫn giữ dấu, và nối lại được phiên cũ.
    z1.session.h.onClosed("kicked"); assert.equal(a.zalo.hasSavedSession(), false); b.zalo.startQr(boss(b)); await until("vẫn từ chối", () => b.zalo.state === "error", 3000); assert.equal(told, 2); await a.zalo.takeBack(); assert.equal(a.zalo.connected, true); assert.equal(a.zalo.hasSavedSession(), true);
    const marks = fs.readFileSync(path.join(dir, "zalo-dang-noi.txt"), "utf8"); assert.match(marks, /^[0-9a-f]{64}$/, "chỉ ghi dấu, không ghi số hay tên");
    z2.account = { uid: "2", name: "Zalo Thứ Hai", phone_tail: "654" }; b.zalo.startQr(boss(b)); await until("web hai tab nối Zalo riêng", () => b.zalo.connected, 3000);
    const g = zaloGuard(dir, two, "web hai tab"); assert.equal(g.taken("2"), true); assert.equal(g.taken("1"), false);
  } finally { await a.stop(); await b.stop(); }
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
