const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const { createSystem } = require("../server/system");
const { loadConfig } = require("../server/config");
const { FakeZalo } = require("./zalo-gia");
const { resetPassword, backupNow, listBackups, restore } = require("../scripts/quan-tri");

const PASS = "mat-ma-thu-8642";
async function freePort() { return new Promise(r => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); }); }
async function world() {
  const config = { ...loadConfig({}), dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "tw-ch-")), port: await freePort() };
  const start = () => createSystem(config, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} });
  const sys = start();
  const admin = await sys.users.create(null, { name: "Admin Thử", phone: "0900000001", role: "super_admin", password: PASS });
  sys.orders.createManual(sys.users.byId(admin.id), { title: "Đơn thử trước sao lưu", publish: false });
  return { config, start, sys };
}
const cleanup = w => fs.rmSync(w.config.dataDir, { recursive: true, force: true });

test("Đặt lại mật khẩu từ máy chủ: mật khẩu cũ hết dùng, phải đổi khi vào", async () => {
  const w = await world(); await w.sys.stop();
  const out = await resetPassword(w.config, "0900 000 001"), pw = /: (\S+)\n/.exec(out)[1];
  await assert.rejects(resetPassword(w.config, "0999999999"), /Không có tài khoản/);
  const s = w.start();
  const r = await s.users.login({ phone: "0900000001", password: pw, ip: "127.0.0.1" });
  assert.equal(r.user.must_change_password, true);
  await assert.rejects(async () => s.users.login({ phone: "0900000001", password: PASS, ip: "127.0.0.1" }));
  await s.stop(); cleanup(w);
});

test("Khôi phục: trở về đúng dữ liệu lúc sao lưu, giữ lại bản trước khi khôi phục, bắt đăng nhập lại", async () => {
  const w = await world();
  await w.sys.users.login({ phone: "0900000001", password: PASS, ip: "127.0.0.1" });
  await w.sys.stop();
  backupNow(w.config); const name = listBackups(w.config)[0].name;
  let s = w.start(); const admin = s.db.get("SELECT * FROM users"); s.orders.createManual(admin, { title: "Đơn thêm sau sao lưu", publish: false });
  assert.equal(s.db.get("SELECT COUNT(*) n FROM orders").n, 2); await s.stop();
  await restore(w.config, name);
  s = w.start();
  assert.equal(s.db.get("SELECT COUNT(*) n FROM orders").n, 1); assert.equal(s.db.get("SELECT COUNT(*) n FROM sessions").n, 0);
  assert.ok(fs.readdirSync(w.config.dataDir).some(f => f.startsWith("truoc-khi-khoi-phuc-")));
  await s.stop(); cleanup(w);
});

test("Khôi phục được cả khi dữ liệu đang có đã hỏng hay đã mất, tệp hỏng được cất lại", async () => {
  const w = await world(), file = path.join(w.config.dataDir, "taiwanwork.sqlite"), junk = Buffer.alloc(20000, 9); await w.sys.stop(); backupNow(w.config); const name = listBackups(w.config)[0].name, orders = async () => { const s = w.start(); try { return s.db.get("SELECT COUNT(*) n FROM orders").n; } finally { await s.stop(); } };
  fs.writeFileSync(file, junk); assert.match(await restore(w.config, name), /Đã khôi phục[\s\S]*hong-\d+\.sqlite/); assert.equal(await orders(), 1); const bad = fs.readdirSync(w.config.dataDir).find(f => /^hong-\d+\.sqlite$/.test(f)); assert.ok(fs.readFileSync(path.join(w.config.dataDir, bad)).equals(junk));
  for (const x of ["", "-wal", "-shm"]) fs.rmSync(file + x, { force: true }); assert.match(await restore(w.config, name), /^Đã khôi phục \S+ Mọi người/); assert.equal(await orders(), 1); cleanup(w);
});

test("Không khôi phục khi web đang chạy, không nhận tên tệp lạ", async () => {
  const w = await world(); await w.sys.stop(); backupNow(w.config); const name = listBackups(w.config)[0].name;
  await assert.rejects(restore(w.config, "../taiwanwork.sqlite"));
  const srv = net.createServer().listen(w.config.port, "127.0.0.1"); await new Promise(r => srv.once("listening", r));
  await assert.rejects(restore(w.config, name), /đang chạy/);
  await new Promise(r => srv.close(r)); cleanup(w);
});

test("docs/ giống public/, địa chỉ máy chủ nằm riêng", () => {
  const root = path.join(__dirname, "..");
  for (const f of fs.readdirSync(path.join(root, "public")).filter(x => x !== "config.js")) assert.ok(fs.readFileSync(path.join(root, "public", f)).equals(fs.readFileSync(path.join(root, "docs", f))), `Chạy npm run dong-bo-docs (${f})`);
  assert.match(fs.readFileSync(path.join(root, "docs", "config.js"), "utf8"), /apiBase/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, "public", "admin.html"), "utf8"), /<script>|\son\w+=/);
});
