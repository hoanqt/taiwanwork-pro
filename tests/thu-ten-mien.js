/** Chạy trên máy thử của GitHub: xác nhận công cụ Cloudflare thật hiểu đúng lệnh và tệp cấu hình của mình. Dùng khóa giả nên phải bị từ chối đăng nhập. */
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const { spawn } = require("child_process");
const { getTool } = require("../scripts/mo-link");
const must = (ok, msg) => { if (!ok) throw new Error("TRƯỢT: " + msg); console.log("ĐẠT: " + msg); };
const run = (tool, args, ms) => new Promise(done => { const p = spawn(tool, args); let o = ""; for (const s of [p.stdout, p.stderr]) s.on("data", d => { o += d; if (/Register tunnel error from server side|Unauthorized/i.test(o)) p.kill(); }); const t = setTimeout(() => p.kill(), ms); p.once("close", () => { clearTimeout(t); done(o); }); });
(async () => {
  const tool = await getTool();
  must((await run(tool, ["tunnel", "create", "--help"], 15000)).includes("--credentials-file"), "lệnh tạo đường hầm nhận nơi lưu khóa");
  must((await run(tool, ["tunnel", "route", "dns", "--help"], 15000)).includes("--overwrite-dns"), "lệnh trỏ tên miền có tùy chọn ghi đè");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "thư mục thử ")), id = crypto.randomUUID(), cred = path.join(dir, "duong-ham.json"), conf = path.join(dir, "config.yml");
  fs.writeFileSync(cred, JSON.stringify({ AccountTag: crypto.randomBytes(16).toString("hex"), TunnelSecret: crypto.randomBytes(32).toString("base64"), TunnelID: id }));
  fs.writeFileSync(conf, `tunnel: ${id}\ncredentials-file: ${JSON.stringify(cred)}\nurl: http://127.0.0.1:3000\n`);
  const out = await run(tool, ["tunnel", "--no-autoupdate", "--config", conf, "run"], 40000);
  const ok = out.includes(id) && /Register tunnel error from server side|Unauthorized/i.test(out); if (!ok) console.log(out.slice(0, 3000));
  must(ok, "đọc đúng cấu hình (kể cả thư mục có dấu), gọi tới Cloudflare và bị từ chối vì khóa giả");
})().catch(e => { console.error(e.message); process.exit(1); });
