const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { spawnSync } = require("child_process");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig, readVersion, WEBS } = require("../server/config");
const { MoveService, unpack, pack, HANDOVER } = require("../server/move");
const { mask, supportLog } = require("../server/machine");
const { fetchPack, writeData, rehearse } = require("../scripts/nhan-chuyen");
const { yieldTo, getTool, toolError, toolEnv } = require("../scripts/mo-link");
const { update, passed } = require("../scripts/tu-cap-nhat");
const { Database } = require("../server/db");

const PASS = "mat-ma-thu-8642", tmp = n => fs.mkdtempSync(path.join(os.tmpdir(), n));

async function oldMachine() {
  const dir = tmp("tw-cu-"); fs.mkdirSync(path.join(dir, "cloudflare")); fs.writeFileSync(path.join(dir, "cloudflare", "duong-ham.json"), '{"TunnelID":"duong-ham-thu"}');
  const s = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: {}, model: null, log: () => {}, env: { TEN_MIEN: "vi-du.dpdns.org", SECRET_KEY: "", AI_MODEL: "mo-hinh-thu", PATH: "khong-duoc-mang-theo" } });
  const admin = await s.users.create(null, { name: "Admin Thử", phone: "0900000001", role: "super_admin", password: PASS }, { firstAdmin: true });
  const server = createApp(s).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r)); const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, token) => { const r = await fetch(`${base}/api${url}`, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  const token = (await call("POST", "/auth/login", { phone: "0900000001", password: PASS })).data.token;
  return { dir, s, admin, base, call, token, stop: async () => { server.close(); server.closeAllConnections(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test("Chuyển sang điện thoại: hỏi lại mật khẩu, gói mã hóa, mở thử được, máy cũ chỉ dừng khi máy mới báo xong", { timeout: 60000 }, async t => {
  const w = await oldMachine(); t.after(w.stop); let stopped = 0; w.s.move.onMoved = () => { stopped++; };
  w.s.settings.setRaw("zalo_session", "phien-thu");
  assert.equal((await w.call("POST", "/admin/move", { password: "sai-mat-khau-1" }, w.token)).status, 400);
  await assert.rejects(fetchPack(w.base, "AAAA-BBBB"), /hết hạn hoặc chưa được tạo/);
  const made = (await w.call("POST", "/admin/move", { password: PASS }, w.token)).data; assert.match(made.code, /^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/); assert.equal(made.origin, "https://vi-du.dpdns.org");
  await assert.rejects(fetchPack(w.base, "AAAA-BBBB"), /không đúng/);
  const { proof } = require("../server/move");
  assert.equal((await w.call("POST", "/public/move/done", { proof: proof(made.code, "xong") })).status, 409, "chưa tải dữ liệu thì không được bắt máy cũ dừng");
  const got = await fetchPack(w.base, made.code);
  assert.deepEqual(got.env, { AI_MODEL: "mo-hinh-thu" }, "chỉ mang theo cấu hình của web");
  await rehearse(got);
  const dir = path.join(tmp("tw-moi-"), "data"), env = writeData(dir, got); assert.equal(env.TEN_MIEN, "vi-du.dpdns.org");
  assert.match(fs.readFileSync(path.join(dir, "cloudflare", "config.yml"), "utf8"), /tunnel: duong-ham-thu\ncredentials-file: .*duong-ham\.json\n/);
  const db = new Database(path.join(dir, "taiwanwork.sqlite")); assert.equal(db.get("SELECT COUNT(*) n FROM users").n, 1); assert.equal(db.get("SELECT COUNT(*) n FROM sessions").n, 1, "mọi người không phải đăng nhập lại"); assert.ok(db.get("SELECT 1 x FROM settings WHERE key='zalo_session'"), "phiên Zalo đi theo"); db.close();
  assert.equal(stopped, 0); assert.ok(!fs.existsSync(path.join(w.dir, HANDOVER)));
  assert.equal((await w.call("POST", "/public/move/done", { proof: proof(made.code, "tai") })).status, 403, "mã tải không dùng để dừng web được");
  assert.equal((await w.call("POST", "/public/move/done", { proof: proof(made.code, "xong") })).status, 200);
  await new Promise(r => setTimeout(r, 700)); assert.equal(stopped, 1); assert.equal(JSON.parse(fs.readFileSync(path.join(w.dir, HANDOVER), "utf8")).url, "https://vi-du.dpdns.org");
  await assert.rejects(fetchPack(w.base, made.code), /hết hạn/, "mã chỉ dùng một lần");
  const log = w.s.audit.list({}).rows.map(r => r.action); assert.ok(["Tạo mã chuyển web sang máy khác", "Máy mới tải dữ liệu để chuyển web", "Chuyển web sang máy khác"].every(a => log.includes(a)));
  fs.rmSync(path.dirname(dir), { recursive: true, force: true });
});

test("Mã chuyển: hết hạn, dò sai nhiều lần thì hủy, sửa một bit là không mở được", () => {
  let t = 0; const m = new MoveService({ config: { dataDir: tmp("tw-") }, audit: { write() {} }, env: {}, now: () => t });
  assert.throws(() => m.create({}), /tên miền cố định/); m.requireDomain = false;
  m.create({}); t = 31 * 60e3; assert.throws(() => m.package("x"), /hết hạn/);
  m.create({}); for (let i = 0; i < 10; i++) assert.throws(() => m.package("x"), /không đúng/); assert.throws(() => m.package("x"), /hết hạn/);
  const b = pack("AB-CD", { a: Buffer.from("x") }); assert.equal(unpack("abcd", b).files.a.toString(), "x"); b[b.length - 1] ^= 1; assert.throws(() => unpack("ABCD", b)); assert.throws(() => unpack("ABCE", pack("ABCD", {})));
  assert.throws(() => writeData(tmp("tw-"), { files: { "../x": Buffer.from("") }, env: {} }), /tệp lạ/);
});

test("Máy cũ chờ máy mới: lên web thì nghỉ, không lên thì tự chạy lại, mất mạng thì không tính giờ", async () => {
  assert.equal(await yieldTo("u", { check: async () => true, every: 1 }), true);
  assert.equal(await yieldTo("u", { check: async () => false, online: async () => true, minutes: 0.0001, every: 1 }), false);
  let n = 0; assert.equal(await yieldTo("u", { check: async () => ++n > 50, online: async () => false, minutes: 0.00001, every: 1 }), true, "mất mạng 50 lượt vẫn chờ tiếp");
  assert.equal(await yieldTo("", { online: async () => true, minutes: 0.0001, every: 1 }), false);
});

test("Tự cập nhật: chờ kiểm thử, bản tốt lên web, bản hỏng quay về và không thử lại, có sửa tay thì không đụng", () => {
  const root = tmp("tw-git-"), far = path.join(root, "xa"), near = path.join(root, "gan"), data = path.join(root, "data"); fs.mkdirSync(data);
  const git = (cwd, ...a) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=n", ...a], { cwd, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  fs.mkdirSync(far); git(far, "init", "-q"); const commit = (f, v) => { fs.writeFileSync(path.join(far, f), v); git(far, "add", "."); git(far, "commit", "-qm", v); return git(far, "rev-parse", "HEAD"); };
  commit("a.txt", "1"); git(root, "clone", "-q", far, near); const now = () => fs.readFileSync(path.join(near, "a.txt"), "utf8"), notes = [];
  const go = (o = {}) => update({ root: near, dataDir: data, branch: "n", isPassed: async () => true, install: async () => { notes.push("cai"); }, restart: async v => { assert.equal(readVersion(near), v); return now() !== "hong"; }, note: t => notes.push(t), ...o });
  return (async () => {
    assert.equal(await go(), "moi-nhat"); commit("a.txt", "2"); assert.equal(await go({ isPassed: async () => false }), "cho-kiem-thu"); assert.equal(now(), "1");
    assert.equal(await go({ backup: async () => { throw new Error("đầy ổ"); } }), "chua-sao-luu"); assert.equal(now(), "1", "không sao lưu được thì không cập nhật");
    assert.equal(await go(), "da-cap-nhat"); assert.equal(now(), "2"); assert.ok(!notes.includes("cai"), "thư viện không đổi thì không cài lại");
    commit("a.txt", "hong"); assert.equal(await go(), "quay-ve"); assert.equal(now(), "2"); assert.equal(await go(), "ban-loi");
    commit("a.txt", "3"); commit("package-lock.json", "{}"); assert.equal(await go(), "da-cap-nhat"); assert.equal(now(), "3"); assert.ok(notes.includes("cai"));
    commit("a.txt", "4"); fs.writeFileSync(path.join(near, "a.txt"), "sửa tay"); assert.equal(await go(), "co-sua-tay"); assert.equal(now(), "sửa tay");
    fs.rmSync(root, { recursive: true, force: true });
  })();
});

test("Chỉ nhận bản đã đạt hết kiểm thử trên GitHub", async () => {
  const f = runs => async () => ({ ok: true, json: async () => ({ check_runs: runs }) }), r = (name, conclusion, status = "completed") => ({ name, status, conclusion });
  assert.equal(await passed("x", f([r("test (ubuntu-latest)", "success"), r("test (windows-latest)", "success"), r("khac", "failure")])), true);
  assert.equal(await passed("x", f([r("test (ubuntu-latest)", "success"), r("test (windows-latest)", null, "in_progress")])), false);
  assert.equal(await passed("x", f([])), false); assert.equal(await passed("x", async () => { throw new Error("mất mạng"); }), false);
});

test("Nhật ký gửi ra ngoài được che số điện thoại, email, khóa; điện thoại dùng cloudflared của Termux", async () => {
  const m = mask(`Lỗi của 0912 345 678, a.b@c.vn, khóa ${"aB3".repeat(20)} cổng 3000, bản 734ccfa`);
  assert.doesNotMatch(m, /345|@c\.vn|aB3aB3/); assert.match(m, /cổng 3000, bản 734ccfa/);
  const dir = tmp("tw-nk-"); fs.writeFileSync(path.join(dir, "nhat-ky-chay-ngam.txt"), "dòng đầu\ngọi 0900000678\n"); const t = supportLog({ dataDir: dir, version: "abc1234", web: WEBS.chinh }, { nicks: [{ name: "Tên Thử", state: "connected", groups: 2 }, { name: "Tên Hai", state: "expired", groups: 0 }] }); assert.match(t, /abc1234[\s\S]*Zalo của Web chính: nick số 1 connected, đọc 2 nhóm; nick số 2 expired[\s\S]*dòng đầu/); assert.doesNotMatch(t, /Tên Thử/); assert.doesNotMatch(t, /0900000678/);
  const old = process.env.PREFIX; process.env.PREFIX = dir; try { await assert.rejects(getTool(dir, null, "android-arm64"), /pkg install cloudflared/); fs.mkdirSync(path.join(dir, "bin")); fs.writeFileSync(path.join(dir, "bin", "cloudflared"), ""); assert.equal(await getTool(dir, null, "android-arm64"), path.join(dir, "bin", "cloudflared"));
    assert.deepEqual(toolEnv({ PREFIX: dir }, "android"), { PREFIX: dir }); fs.mkdirSync(path.join(dir, "etc", "tls"), { recursive: true }); const c = path.join(dir, "etc", "tls", "cert.pem"); fs.writeFileSync(c, ""); assert.equal(toolEnv({ PREFIX: dir }, "android").SSL_CERT_FILE, c); assert.equal(toolEnv({ PREFIX: dir }, "linux").SSL_CERT_FILE, undefined);
    assert.equal(toolError("x INF a\nfailed: x509\n"), "x INF a\nfailed: x509"); assert.equal(toolError("x INF a\ny ERR b\n"), "y ERR b"); } finally { if (old === undefined) delete process.env.PREFIX; else process.env.PREFIX = old; }
  fs.rmSync(dir, { recursive: true, force: true });
});
