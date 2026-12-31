const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { spawn } = require("child_process");
const { pull, deploy, keep, list, back, opens, park, check, withLock, waitLive, NEW_OK } = require("../scripts/dong-bo");
const { start } = require("../scripts/chay-thu");
const { MOVED } = require("../server/move");
const { Database } = require("../server/db");

const { git, world } = require("./kho-gia");

test("Đồng bộ: máy tính lấy bản sửa từ điện thoại, không ghi đè phần đang sửa dở", () => {
  const w = world();
  assert.match(pull(w.o), /bản mới nhất/); w.fromPhone("server/b.js", "từ điện thoại"); assert.match(pull(w.o), /Đã lấy bản mới nhất/); assert.equal(w.read(w.pc, "server/b.js"), "từ điện thoại");
  w.write(w.pc, "server/b.js", "đang sửa dở"); w.fromPhone("server/c.js", "tệp khác"); assert.match(pull(w.o), /Đã lấy[\s\S]*Đang sửa dở: server\/b\.js/); assert.equal(w.read(w.pc, "server/b.js"), "đang sửa dở");
  w.fromPhone("server/b.js", "điện thoại sửa tiếp"); assert.throws(() => pull(w.o), /server\/b\.js/); assert.equal(w.read(w.pc, "server/b.js"), "đang sửa dở", "không được mất phần sửa dở");
  assert.throws(() => pull({ ...w.o, branch: "khac" }), /không tự đồng bộ/);
  git(w.pc, "remote", "set-url", "origin", path.join(w.root, "khong-co")); assert.throws(() => pull(w.o), /Chưa hỏi được GitHub/); w.end();
});

test("Đồng bộ: đưa lên web thì ghép bản của điện thoại, kiểm thử trước, cùng sửa một chỗ thì dừng", async () => {
  const w = world(), first = w.top();
  assert.match(await deploy(w.o), /Không có gì mới/); assert.equal(w.tests, 0);
  w.write(w.pc, "server/a.js", "MÁY TÍNH\n2\n3\n4\n5\n6\n7\n8\n9\n");
  assert.equal(await deploy({ ...w.o, test: async () => false }).catch(e => /chưa đạt kiểm thử/.test(e.message)), true); assert.equal(w.top(), first, "không đạt thì không đẩy");
  w.fromPhone("server/a.js", "1\n2\n3\n4\n5\n6\n7\n8\nĐIỆN THOẠI\n");
  assert.match(await deploy({ ...w.o, message: 'Sửa "chữ" & dấu' }), /XONG/); assert.equal(w.read(w.pc, "server/a.js"), "MÁY TÍNH\n2\n3\n4\n5\n6\n7\n8\nĐIỆN THOẠI\n"); assert.equal(git(w.pc, "rev-parse", "HEAD"), w.top());
  w.fromPhone("server/a.js", "điện thoại\n"); w.write(w.pc, "server/a.js", "máy tính\n"); const before = w.top();
  await assert.rejects(deploy(w.o), /cùng sửa một chỗ: server\/a\.js/); assert.equal(w.top(), before); assert.equal(w.read(w.pc, "server/a.js"), "máy tính\n", "bản ở máy còn nguyên"); assert.equal(git(w.pc, "status", "--porcelain"), "");
  assert.match(pull(w.o), /1 bản sửa chưa đưa lên/); w.end();
});

test("Đồng bộ: điện thoại đẩy chen ngang đúng lúc máy tính đang kiểm thử thì ghép lại và thử lại", async () => {
  const w = world(); w.write(w.pc, "server/pc.js", "x"); let n = 0;
  assert.match(await deploy({ ...w.o, test: async () => { if (!n++) w.fromPhone("server/dt.js", "y"); return true; } }), /XONG/);
  assert.equal(n, 2); assert.equal(git(w.far, "show", "n:server/dt.js"), "y"); assert.equal(git(w.far, "show", "n:server/pc.js"), "x"); w.end();
});

test("Đồng bộ: số điện thoại, khóa và giấy tờ để nhầm chỗ không lên GitHub", async () => {
  const w = world(), top = w.top(), phone = "09" + "12345678";
  w.write(w.pc, "server/a.js", `gọi ${phone}\n`); await assert.rejects(deploy(w.o), e => /server\/a\.js dòng 1 \(số điện thoại\)/.test(e.message) && !e.message.includes(phone)); assert.equal(w.top(), top);
  w.write(w.pc, "server/a.js", `k = "sk-${"a1".repeat(15)}"\n`); await assert.rejects(deploy(w.o), /khóa bí mật/);
  // Đã lỡ lưu bằng lệnh git thường thì vẫn phải chặn ở bước đẩy.
  git(w.pc, "commit", "-qam", "lỡ"); await assert.rejects(deploy(w.o), /khóa bí mật/); assert.equal(w.top(), top); git(w.pc, "reset", "-q", "--hard", top);
  w.write(w.pc, "server/a.js", "thử 0900000123\n"); w.write(w.pc, "danh sách khách.xlsx", "x"); w.write(w.pc, "docs/hop-dong.docx", "x"); w.write(w.pc, "server/moi.js", "1"); w.write(w.pc, "data/x.sqlite", "x");
  git(w.pc, "add", "danh sách khách.xlsx", "server/moi.js"); assert.match(await deploy(w.o), /XONG/); assert.match(w.said.join("\n"), /Để lại trên máy.*khách\.xlsx/);
  const up = git(w.far, "-c", "core.quotepath=off", "ls-tree", "-r", "--name-only", "n"); assert.match(up, /server\/moi\.js/); assert.doesNotMatch(up, /xlsx|docx|sqlite/); assert.ok(fs.existsSync(path.join(w.pc, "danh sách khách.xlsx")));
  for (const f of ["DUA-LEN-WEB.bat", ".claude/settings.json", "public/a.webmanifest", "public-hai-ben/chu-viet.woff2", "scripts/may-chu/x.sh"]) assert.match(f, NEW_OK);
  for (const f of [".env", "KHACH.csv", "public/khach.xlsx", "public-hai-ben/khach.xlsx", "ghi-chu.txt"]) assert.doesNotMatch(f, NEW_OK); w.end();
});

test("Bản lưu: lưu đúng bản đang chạy, quay về đúng nội dung, không đụng khi cấu trúc dữ liệu đã đổi", async () => {
  const w = world(), first = w.top(); w.live = first.slice(0, 7);
  const name = /ban-luu-[\d-]+/.exec(await keep(w.o))[0]; assert.match(await keep(w.o), /đã được lưu từ trước/); assert.equal(git(w.far, "rev-parse", `claude/${name}`), w.top());
  w.fromPhone("server/hong.js", "lỗi"); w.fromPhone("server/a.js", "hỏng"); pull(w.o); w.live = w.top().slice(0, 7); assert.match(await keep(w.o), new RegExp(`${name}-2`)); assert.match(list(w.o), new RegExp(`${name}-2 [\\s\\S]*\\n${name} .*đầu`)); assert.equal(git(w.far, "rev-parse", `claude/${name}`), first, "bản lưu cũ không bị đè");
  w.write(w.pc, "server/a.js", "dở"); await assert.rejects(back({ ...w.o, name }), /chưa đưa lên/); git(w.pc, "checkout", "-q", "."); await assert.rejects(back({ ...w.o, name: "ban-luu-la" }), /Không có bản lưu/);
  const top = w.top(); await assert.rejects(back({ ...w.o, name, test: async () => false }), /chưa đạt/); assert.equal(git(w.pc, "rev-parse", "HEAD"), top); assert.equal(w.read(w.pc, "server/a.js"), "hỏng");
  assert.match(await back({ ...w.o, name }), /XONG/); assert.equal(git(w.far, "diff", `claude/${name}`, "n"), "", "giống hệt bản lưu"); assert.ok(!fs.existsSync(path.join(w.pc, "server/hong.js"))); assert.equal(git(w.far, "merge-base", top, "n"), top, "lịch sử còn đủ");
  assert.match(await back({ ...w.o, name: `claude/${name}` }), /không cần quay về/, "gõ tên có hay không có claude/ đều được");
  w.fromPhone("server/db.js", "const MIGRATIONS = [\n  `A`,\n  `B`\n];\n"); await assert.rejects(back({ ...w.o, name }), /cách cất dữ liệu đã đổi/); w.end();
  // Bản mới chỉ thêm bước ở cuối và nói bản cũ vẫn chạy được (SAFE_FROM) thì quay về được.
  const db = (list, safe) => `const MIGRATIONS = [\n${list.map(x => `  \`\n  ${x}\n  \``).join(",\n")}\n];\nconst SAFE_FROM = ${safe};\n`;
  assert.ok(opens(db(["A", "B"], 2), db(["A", "B", "C"], 2))); assert.ok(!opens(db(["A"], 1), db(["A", "B", "C"], 2)), "bản cũ quá"); assert.ok(!opens(db(["A", "X"], 2), db(["A", "B", "C"], 2)), "bước cũ bị sửa"); assert.ok(!opens("", db(["A"], 1)));
});

test("Chờ web thật: đúng bản thì xong, GitHub báo hỏng thì nói ngay", async () => {
  const sha = "abcdef1234"; let n = 0;
  assert.equal(await waitLive(sha, { every: 1, version: async () => ++n > 3 ? "abcdef1" : "cu" }), "da-len");
  assert.equal(await waitLive(sha, { every: 1, version: async () => "cu", checks: async () => ["success", "failure"] }), "hong-kiem-thu");
  assert.equal(await waitLive(sha, { every: 1, minutes: 0.0005, version: async () => "", checks: async () => [null] }), "chua-thay");
});

test("Máy đã nhường web: không mở lại web được, bản chạy thử dùng bản chép và không nối Zalo", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-thu-")), db = new Database(path.join(dir, "taiwanwork.sqlite")); db.run("INSERT INTO settings(key,value,updated_at) VALUES('zalo_session','\"bi-mat\"',1)"); db.close();
  fs.writeFileSync(path.join(dir, MOVED), "x");
  const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(__dirname, "..", "server", "index.js")], { env: { ...process.env, DATA_DIR: dir, PORT: "0" } }); let err = ""; p.stderr.on("data", d => { err += d; });
  assert.equal(await new Promise(r => p.once("exit", r)), 1); assert.match(err, /đã chuyển sang máy khác/);
  const t = await start({ port: 0, env: { DATA_DIR: dir } });
  try {
    assert.equal(t.system.zalo.hasSavedSession(), false); assert.equal((await (await fetch(`http://127.0.0.1:${t.port}/api/health`)).json()).zalo, false);
    await t.system.zalo.manage({ id: null, name: "x" }, "qr"); await new Promise(r => setTimeout(r, 20)); const { adding } = await t.system.zalo.view({ full: true }); assert.equal(adding.state, "error"); assert.match(adding.message, /không nối Zalo/);
  } finally { t.server.close(); t.server.closeAllConnections(); await t.system.stop(); }
  const old = new Database(path.join(dir, "taiwanwork.sqlite")); assert.ok(old.get("SELECT value FROM settings WHERE key='zalo_session'"), "dữ liệu gốc còn nguyên"); old.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test("Bản lưu tự động: mỗi ngày một bản trước lần đưa lên đầu tiên, quay về được bản bất kỳ gần đây", async () => {
  const w = world(), first = w.top(); w.live = first.slice(0, 7);
  w.write(w.pc, "server/a.js", "hai"); await deploy(w.o); const saved = () => git(w.far, "for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads/claude/").split("\n").filter(Boolean);
  assert.equal(saved().length, 1); assert.ok(saved()[0].endsWith(first), "lưu bản đang chạy trước khi đổi"); const second = w.top();
  w.write(w.pc, "server/a.js", "ba"); await deploy(w.o); assert.equal(saved().length, 1, "trong ngày không lưu thêm");
  assert.match(await deploy({ ...w.o }), /Không có gì mới/); assert.match(list(w.o), new RegExp(second.slice(0, 7)));
  assert.match(await back({ ...w.o, name: second.slice(0, 7) }), /XONG/); assert.equal(w.read(w.pc, "server/a.js"), "hai");
  w.write(w.pc, "server/a.js", "bốn"); assert.match(await deploy({ ...w.o, version: async () => { throw new Error("không được hỏi vì hôm nay đã lưu"); } }), /XONG/);
  git(w.phone, "pull", "-q", "origin", "n"); git(w.phone, "rm", "-q", "scripts/tu-dong-bo.js"); git(w.phone, "commit", "-qm", "bỏ"); git(w.phone, "push", "-q", "origin", "n"); const none = w.top(); pull(w.o); w.fromPhone("scripts/tu-dong-bo.js", ""); await assert.rejects(back({ ...w.o, name: none.slice(0, 7) }), /trước phần tự đồng bộ/); w.end();
});

test("Bản sửa bị kẹt: gửi sang nhánh riêng, Claude nơi khác ghép xong thì máy tính tự khớp lại", async () => {
  const w = world(), late = { ...w.o, now: Date.now() + 3600e3 }; w.live = w.top().slice(0, 7); assert.match(await check(late), /KET_QUA: TOT$/);
  w.fromPhone("server/a.js", "điện thoại\n"); w.write(w.pc, "server/a.js", "máy tính\n"); await assert.rejects(deploy(w.o), e => e.code === "xung-dot"); const top = w.top(), b = park(w.o); assert.match(b, /^claude\/cho-xu-ly-[0-9a-f]{7}$/); assert.equal(w.top(), top, "nhánh chính không bị đụng");
  const t = await check(late); assert.match(t, new RegExp(b)); assert.match(t, /quá 20 phút chưa lên/); assert.match(t, /KET_QUA: KET$/);
  git(w.phone, "fetch", "-q", "origin", b); git(w.phone, "merge", "-q", "-X", "theirs", "--no-edit", "FETCH_HEAD"); git(w.phone, "push", "-q", "origin", "n"); w.live = w.top().slice(0, 7);
  assert.match(await check(late), /KET_QUA: TOT$/); assert.match(pull(w.o), /Đã lấy bản mới nhất/); assert.equal(git(w.pc, "rev-parse", "HEAD"), w.top()); assert.equal(park(w.o), "");
  // Có số điện thoại thì không gửi đi đâu cả.
  w.write(w.pc, "server/a.js", `${"09" + "12345678"}\n`); git(w.pc, "commit", "-qam", "lỡ"); assert.equal(park(w.o), ""); w.end();
});

test("Tệp riêng lỡ lưu bằng git: không lên kho công khai, kể cả đã xóa ở lần lưu sau; gỡ ra thì vẫn còn trên máy", async () => {
  const w = world(), top = w.top(), stuck = e => e.code === "bi-mat" && /git reset --soft/.test(e.message);
  for (const f of ["khách hàng.xlsx", "data - Copy/secret.key", ".env.bak"]) w.write(w.pc, f, "riêng"); w.write(w.pc, "server/a.js", "mới"); git(w.pc, "add", "-A"); git(w.pc, "commit", "-qm", "lưu hết");
  await assert.rejects(deploy(w.o), e => stuck(e) && ["khách hàng.xlsx", "secret.key", ".env.bak"].every(f => e.message.includes(f))); assert.equal(park(w.o), "");
  git(w.pc, "rm", "-rq", "--cached", "khách hàng.xlsx", "data - Copy", ".env.bak"); git(w.pc, "commit", "-qm", "bỏ ra"); await assert.rejects(deploy(w.o), stuck, "vẫn còn trong lịch sử"); assert.equal(w.top(), top);
  git(w.pc, "reset", "-q", "--soft", top); assert.match(await deploy(w.o), /XONG/); assert.equal(git(w.far, "show", "n:server/a.js"), "mới"); assert.doesNotMatch(git(w.far, "log", "--name-only", "--format=", "n"), /xlsx|secret|env/); assert.equal(w.read(w.pc, "khách hàng.xlsx"), "riêng");
  // Khóa thêm rồi xóa ở hai lần lưu cũng vậy.
  const before = w.top(); w.write(w.pc, "server/a.js", "sk-" + "a".repeat(30)); git(w.pc, "commit", "-qam", "lỡ"); w.write(w.pc, "server/a.js", "sạch"); git(w.pc, "commit", "-qam", "xóa"); await assert.rejects(deploy(w.o), stuck); assert.equal(w.top(), before); w.end();
});

test("Khóa thư mục: hai lệnh không chạy chồng nhau, khóa của chương trình đã chết thì bỏ qua", async () => {
  const w = world(), log = [], job = n => withLock(w.pc, async () => { log.push(`vào ${n}`); await new Promise(r => setTimeout(r, 60)); log.push(`ra ${n}`); }, { every: 5 });
  await Promise.all([job(1), job(2)]); assert.deepEqual(log.map(x => x.slice(0, 3).trim()), ["vào", "ra", "vào", "ra"]);
  const f = path.join(w.pc, ".git", "tw-dong-bo.lock"); fs.writeFileSync(f, "999999999"); await job(3); assert.ok(!fs.existsSync(f));
  fs.writeFileSync(f, String(process.pid)); await assert.rejects(withLock(w.pc, () => {}, { waitMs: 20, every: 5 }), /đang được đồng bộ/); w.end();
});
