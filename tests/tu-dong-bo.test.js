const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const { spawn } = require("child_process");
const { git, world } = require("./kho-gia");
const { AutoSync, DataCopy, copyData, PAUSE } = require("../scripts/tu-dong-bo");
const { deploy, park, Stop } = require("../scripts/dong-bo");
const { ask } = require("../server/offsite");
const { loadConfig, ROOT } = require("../server/config");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { MOVED } = require("../server/move");
const { Database } = require("../server/db");
const wait = ms => new Promise(r => setTimeout(r, ms)), MIN = 60e3;

/** Đồng bộ ngầm với đồng hồ giả. */
function auto(w, o = {}) {
  const dataDir = path.join(w.pc, "data"); fs.mkdirSync(dataDir, { recursive: true }); const a = { t: 1e12, notes: [], alerts: [], sent: 0 };
  a.s = new AutoSync({ root: w.pc, branch: "n", dataDir, now: () => a.t, note: t => a.notes.push(t), alert: t => a.alerts.push(t), deploy: x => { a.sent++; return deploy({ ...w.o, ...x, ...(o.test ? { test: o.test } : {}) }); }, park });
  a.step = (min = 1) => { a.t += min * MIN; return a.s.step(); }; a.dataDir = dataDir; return a;
}

test("Tự đồng bộ: sửa xong để yên 10 phút thì tự lên web, đang sửa thì chờ", async () => {
  const w = world(), a = auto(w); assert.equal(await a.step(), "khop");
  w.fromPhone("server/dt.js", "x"); assert.equal(await a.step(3), "khop"); assert.equal(w.read(w.pc, "server/dt.js"), "x", "bản sửa từ điện thoại tự về máy tính");
  w.write(w.pc, "server/a.js", "một"); assert.equal(await a.step(), "dang-sua"); assert.equal(await a.step(9), "cho-yen"); w.write(w.pc, "server/a.js", "một rồi hai"); assert.equal(await a.step(2), "dang-sua", "còn sửa thì tính giờ lại"); assert.equal(a.sent, 0);
  assert.equal(await a.step(10), "da-dua-len"); assert.equal(git(w.far, "show", "n:server/a.js"), "một rồi hai"); assert.equal(await a.step(), "khop"); assert.match(a.notes.join("\n"), /XONG/);
  // Trợ lý đã lưu bằng git mà quên đẩy lên thì cũng được đưa lên.
  w.write(w.pc, "server/a.js", "ba"); git(w.pc, "commit", "-qam", "quên đẩy"); await a.step(); assert.equal(await a.step(10), "da-dua-len"); assert.equal(git(w.far, "show", "n:server/a.js"), "ba");
  // Tệp lạ để nhầm trong thư mục: không đưa lên, không thử lại mãi.
  w.write(w.pc, "khách.xlsx", "x"); await a.step(); assert.equal(await a.step(10), "da-dua-len"); const n = a.sent; assert.equal(await a.step(30), "da-xu-ly"); assert.equal(a.sent, n); assert.doesNotMatch(git(w.far, "ls-tree", "-r", "--name-only", "n"), /xlsx/); w.end();
});

test("Tự đồng bộ: tạm dừng, khác nhánh, mất mạng thì không đụng gì", async () => {
  const w = world(), a = auto(w), f = path.join(a.dataDir, PAUSE); w.write(w.pc, "server/a.js", "dở");
  fs.writeFileSync(f, ""); const at = new Date(a.t); fs.utimesSync(f, at, at); assert.equal(await a.step(60), "tam-dung"); assert.equal(await a.step(12 * 60), "dang-sua", "quên xóa tệp tạm dừng thì sau 12 giờ tự chạy lại");
  git(w.pc, "checkout", "-qb", "thu"); assert.equal(await a.step(30), "khong-dong-bo"); git(w.pc, "checkout", "-q", "n");
  const url = git(w.pc, "remote", "get-url", "origin"); git(w.pc, "remote", "set-url", "origin", path.join(w.root, "mat-mang")); await a.step(); assert.equal(await a.step(10), "thu-lai"); assert.equal(await a.step(), "thu-lai"); assert.equal(a.alerts.length, 0);
  git(w.pc, "remote", "set-url", "origin", url); assert.equal(await a.step(), "da-dua-len"); w.end();
});

test("Tự đồng bộ: hỏng kiểm thử hay cùng sửa một chỗ thì gửi cho Claude, lộ số điện thoại thì báo người", async () => {
  const w = world(); let ok = false; const a = auto(w, { test: async () => ok }), top = w.top(), stuck = () => git(w.far, "for-each-ref", "--format=%(refname:short)", "refs/heads/claude/cho-xu-ly-*").split("\n").filter(Boolean);
  w.write(w.pc, "server/a.js", "hỏng"); await a.step(); assert.equal(await a.step(10), "bi-ket"); assert.equal(w.top(), top); assert.equal(stuck().length, 1); assert.equal(await a.step(30), "da-xu-ly", "không thử lại mãi bản hỏng"); assert.equal(a.sent, 1);
  ok = true; w.write(w.pc, "server/a.js", "đã sửa"); await a.step(); assert.equal(await a.step(10), "da-dua-len"); assert.equal(a.alerts.length, 0);
  w.write(w.pc, "server/a.js", "máy tính"); w.fromPhone("server/a.js", "điện thoại"); await a.step(3); assert.equal(await a.step(10), "bi-ket"); assert.equal(git(w.far, "show", "n:server/a.js"), "điện thoại"); assert.equal(stuck().length, 2); assert.equal(w.read(w.pc, "server/a.js"), "máy tính");
  git(w.pc, "reset", "-q", "--hard", w.top()); w.write(w.pc, "server/a.js", "09" + "12345678"); await a.step(); const before = w.top(); assert.equal(await a.step(10), "can-nguoi"); assert.equal(a.alerts.length, 1); assert.equal(w.top(), before); assert.equal(stuck().length, 2); assert.equal(await a.step(30), "da-xu-ly"); w.end();
});

test("Chép dữ liệu về máy tính: mỗi ngày một lần hoặc khi web đổi bản, lỗi thì thử lại sau", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-cs-")), notes = []; let t = 1e12, v = "a", n = 0, bad = false;
  const c = new DataCopy({ dataDir: dir, now: () => t, version: async () => v, note: x => notes.push(x), copy: async () => { if (bad) throw new Error("mạng"); return `ban-${++n}`; } }), go = h => { t += h * 60 * MIN; return c.step(); };
  assert.equal(await go(0), "ban-1"); assert.equal(await go(2), ""); v = "b"; assert.equal(await go(1), "ban-2", "web đổi bản thì chép thêm"); v = "c"; assert.equal(await go(0.5), "", "không chép dồn dập"); assert.equal(await go(1), "ban-3");
  bad = true; assert.equal(await go(21), ""); bad = false; assert.equal(await go(0.5), ""); assert.equal(await go(1), "ban-4"); v = ""; assert.equal(await go(30), "", "web tắt thì thôi"); fs.rmSync(dir, { recursive: true, force: true });
});

/** Web thật giả lập có một đơn, và thư mục máy tính giữ cùng khóa bí mật. */
async function live(pcData) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-web-")), sys = createSystem({ ...loadConfig({}), dataDir: dir, version: "" }, { adapter: {}, model: null, env: {}, log: () => {} });
  const a = await sys.users.create(null, { name: "Admin Thử", phone: "0900000001", role: "super_admin", password: "mat-ma-thu-8642" }, { firstAdmin: true });
  sys.orders.createManual(sys.users.byId(a.id), { title: "Đơn trên web thật", region: "Đài Trung", industry: "CNC", total_slots: 3, base_salary_ntd: 31000, publish: true });
  const server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  fs.mkdirSync(pcData, { recursive: true }); fs.copyFileSync(path.join(dir, "secret.key"), path.join(pcData, "secret.key")); fs.writeFileSync(path.join(pcData, MOVED), "x");
  return { dir, sys, url: `http://127.0.0.1:${server.address().port}`, end: async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const titles = f => { const d = new Database(f); try { return d.all("SELECT title FROM orders").map(x => x.title); } finally { d.close(); } };

test("Bản sao dữ liệu: đúng khóa mới lấy được, gói không đọc được nếu thiếu khóa, lời xin cũ không dùng lại được", async () => {
  const pc = fs.mkdtempSync(path.join(os.tmpdir(), "tw-pc-")), w = await live(pc), post = b => fetch(`${w.url}/api/public/offsite`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  try {
    const key = Buffer.from(fs.readFileSync(path.join(pc, "secret.key"), "utf8").trim(), "hex"), q = ask(key);
    for (const b of [{}, { ...q, proof: "x" }, ask(Buffer.alloc(32)), ask(key, Date.now() - 11 * MIN), { ...q, nonce: "z" }]) assert.equal((await post(b)).status, 403); assert.equal((await post(null)).status, 400);
    const r = await post(q); assert.equal(r.status, 200); const blob = Buffer.from(await r.arrayBuffer()); assert.ok(!blob.includes("SQLite") && !blob.includes("Admin")); assert.equal((await post(q)).status, 403, "gửi lại y nguyên thì từ chối");
    const name = await copyData({ dataDir: pc, web: w.url }); assert.match(name, /^taiwanwork-\d{8}-\d{6}\.sqlite$/); assert.deepEqual(titles(path.join(pc, "sao-luu", name)), ["Đơn trên web thật"]); assert.ok(!fs.readdirSync(path.join(pc, "sao-luu")).some(f => /tmp/.test(f)));
    const d = new Database(path.join(pc, "sao-luu", name)); assert.equal(d.get("SELECT COUNT(*) AS n FROM sessions").n, 0, "không chép phiên đăng nhập"); d.close();
    assert.ok(require("../server/machine").machineInfo(w.sys.config).offsite_at);
    fs.rmSync(path.join(pc, MOVED)); assert.equal(await copyData({ dataDir: pc, web: w.url }), "", "máy đang tự chạy web thì không chép"); fs.writeFileSync(path.join(pc, MOVED), "x"); fs.rmSync(path.join(pc, "secret.key")); assert.equal(await copyData({ dataDir: pc, web: w.url }), ""); assert.ok(!fs.existsSync(path.join(pc, "secret.key")), "không tự tạo khóa mới");
  } finally { await w.end(); fs.rmSync(pc, { recursive: true, force: true }); }
});

test("Tiến trình ngầm thật: lấy bản mới, tự đưa bản sửa lên, chép dữ liệu, chỉ chạy một bản, tắt được", { timeout: 120000 }, async () => {
  const w = world(); for (const d of ["scripts", "server"]) fs.cpSync(path.join(ROOT, d), path.join(w.phone, d), { recursive: true }); w.write(w.phone, "tests/a.test.js", 'require("node:test")("đạt", () => {});'); w.write(w.phone, "scripts/dong-bo.js", w.read(w.phone, "scripts/dong-bo.js").replace('BRANCH = "claude/he-thong-that"', 'BRANCH = "n"'));
  git(w.phone, "add", "."); git(w.phone, "commit", "-qm", "đủ"); git(w.phone, "push", "-q", "origin", "n"); git(w.pc, "pull", "-q", "origin", "n"); fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(w.pc, "node_modules"), "junction"); fs.appendFileSync(path.join(w.pc, ".git", "info", "exclude"), "node_modules\n");
  const data = path.join(w.pc, "data"), web = await live(data), port = await new Promise(r => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  const env = { ...process.env, TW_WEB: web.url, TW_DONG_BO_PORT: String(port), TW_NHIP_GIAY: "1", TW_YEN_GIAY: "3", DATA_DIR: data }; delete env.NODE_TEST_CONTEXT; let err = "";
  const run = cmd => { const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(w.pc, "scripts", "tu-dong-bo.js"), cmd], { cwd: w.pc, env }); p.stderr.on("data", d => { err += d; }); return p; }, log = () => { try { return fs.readFileSync(path.join(data, "nhat-ky-dong-bo.txt"), "utf8"); } catch { return ""; } };
  const until = async (f, s, what) => { for (let i = 0; i < s * 5; i++) { if (f()) return; await wait(200); } assert.fail(`${what}\n${log()}\n${err}`); };
  const p = run("canh"); const gone = new Promise(r => p.once("exit", r));
  try {
    await until(() => /Đã chép dữ liệu/.test(log()) || (web.sys.config.version = w.top().slice(0, 7), false), 20, "chưa chép dữ liệu"); assert.deepEqual(titles(path.join(data, "sao-luu", fs.readdirSync(path.join(data, "sao-luu"))[0])), ["Đơn trên web thật"]);
    w.fromPhone("server/tu-dt.js", "// điện thoại\n"); await until(() => fs.existsSync(path.join(w.pc, "server", "tu-dt.js")), 20, "chưa lấy bản từ điện thoại");
    w.write(w.pc, "server/tu-mt.js", "// máy tính\n"); await until(() => git(w.far, "ls-tree", "--name-only", "n", "server/").includes("tu-mt.js"), 40, "chưa tự đưa lên"); web.sys.config.version = w.top().slice(0, 7);
    const second = run("canh"), t = setTimeout(() => second.kill(), 30000); assert.equal(await new Promise(r => second.once("exit", r)), 0, "bản thứ hai phải tự thoát"); clearTimeout(t); assert.equal(p.exitCode, null);
    await until(() => /XONG\. Web thật/.test(log()), 30, "chưa thấy web chạy bản mới"); await new Promise(r => run("tat").once("exit", r)); assert.equal(await Promise.race([gone, wait(20000).then(() => "chưa tắt")]), 0); assert.match(log(), /Đã dừng tự đồng bộ/);
  } finally { if (p.exitCode === null) { p.kill(); await gone; } await web.end(); fs.unlinkSync(path.join(w.pc, "node_modules")); w.end(); } // gỡ liên kết trước, để dọn thư mục thử không bao giờ đụng thư viện thật
});
