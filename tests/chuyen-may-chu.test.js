const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { spawnSync } = require("child_process");
const { Database } = require("../server/db");
const { collect, buildScript, LIMIT } = require("../scripts/chuyen-may-chu");

test("Chuyển máy chủ: gói đủ dữ liệu, bỏ phiên đăng nhập, bung ra giống hệt, vừa ô khởi tạo", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-goi-")); fs.mkdirSync(path.join(dir, "cloudflare"));
  const { AuditLog } = require("../server/audit"), { UserService } = require("../server/users");
  const db = new Database(path.join(dir, "taiwanwork.sqlite")), users = new UserService({ db, audit: new AuditLog(db) });
  await users.create(null, { name: "Admin Thử", phone: "0900000001", role: "super_admin", password: "mat-ma-thu-8642" }); await users.login({ phone: "0900000001", password: "mat-ma-thu-8642" });
  fs.writeFileSync(path.join(dir, "secret.key"), "ab".repeat(32)); fs.writeFileSync(path.join(dir, "cloudflare", "duong-ham.json"), '{"TunnelID":"x"}');
  const files = collect(dir, "vi-du.dpdns.org"); assert.deepEqual(Object.keys(files).sort(), ["cloudflare/duong-ham.json", "secret.key", "taiwanwork.sqlite", "ten-mien.txt"]);
  assert.equal(db.get("SELECT COUNT(*) n FROM sessions").n, 1, "không đụng vào dữ liệu gốc"); db.close();
  assert.ok(!("ten-mien.txt" in collect(dir, "")));
  const script = buildScript(files); assert.match(script, /^#!\/bin\/bash\n/); assert.doesNotMatch(script, /[^\x00-\x7F]/, "chỉ ký tự ASCII để dán không hỏng"); assert.ok(Buffer.byteLength(script) < LIMIT, String(Buffer.byteLength(script)));
  if (process.platform !== "win32") {
    const out = path.join(dir, "bung"); const unpack = script.replace("R=$(mktemp -d)", `R=${out}; mkdir -p "$R"`).split("\nexport RESTORE")[0];
    const r = spawnSync("bash", ["-c", unpack]); assert.equal(r.status, 0, String(r.stderr));
    for (const [n, b] of Object.entries(files)) assert.ok(fs.readFileSync(path.join(out, n)).equals(b), n);
    const d2 = new Database(path.join(out, "taiwanwork.sqlite")); assert.equal(d2.get("SELECT COUNT(*) n FROM users").n, 1); assert.equal(d2.get("SELECT COUNT(*) n FROM sessions").n, 0); d2.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
