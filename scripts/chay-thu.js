/**
 * Xem thử bản đang sửa trên máy này trước khi đưa lên web thật. Dùng bản chép của dữ liệu cũ trên máy, không nối Zalo, không ra internet.
 * Mỗi lần chạy là chép lại từ đầu, nên thêm, sửa, xóa ở đây không ảnh hưởng gì.
 */
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { loadConfig, ROOT, WEBS } = require("../server/config");
const { AppError } = require("../server/errors");
const { Database } = require("../server/db");
const { twoDir, prepareTwo } = require("../server/webs");
const { pair } = require("../server/wire");

const no = () => { throw new AppError(409, "Đây là bản chạy thử nên không nối Zalo. Zalo chỉ nối ở web thật."); };
const adapter = { loginQr: no, restore: async () => no(), cancelQr() {} };

/** Bản thử không nối Zalo và không cần thông tin khách thật. */
function clean(file) { const db = new Database(file); db.run("DELETE FROM settings WHERE key IN ('zalo_nicks','zalo_session','zalo_past')"); db.run("DELETE FROM sessions"); db.run("DELETE FROM lead_events"); db.run("DELETE FROM leads"); db.close(); }

function prepare(from) {
  const dir = path.join(from, "chay-thu"), src = path.join(from, "taiwanwork.sqlite"), dst = path.join(dir, "taiwanwork.sqlite");
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(src)) return dir;
  const old = new DatabaseSync(src, { readOnly: true }); try { old.exec(`VACUUM INTO '${dst.replace(/'/g, "''")}'`); } finally { old.close(); }
  if (fs.existsSync(path.join(from, "secret.key"))) fs.copyFileSync(path.join(from, "secret.key"), path.join(dir, "secret.key"));
  clean(dst);
  // Web hai tab: đã có dữ liệu riêng hay bản sao lưu của nó thì thử với dữ liệu đó, chưa có thì chép từ web chính như lúc chạy thật.
  const two = twoDir(dir), from2 = twoDir(from); fs.mkdirSync(two, { recursive: true });
  if (fs.existsSync(path.join(from2, "taiwanwork.sqlite"))) { const o = new DatabaseSync(path.join(from2, "taiwanwork.sqlite"), { readOnly: true }); try { o.exec(`VACUUM INTO '${path.join(two, "taiwanwork.sqlite").replace(/'/g, "''")}'`); } finally { o.close(); } }
  else if (fs.existsSync(path.join(from2, "sao-luu"))) fs.cpSync(path.join(from2, "sao-luu"), path.join(two, "sao-luu"), { recursive: true });
  prepareTwo(dir); clean(path.join(two, "taiwanwork.sqlite"));
  return dir;
}

function start({ port = 3100, env = process.env } = {}) {
  const base = loadConfig(env), config = { ...base, dataDir: prepare(base.dataDir), port, host: "127.0.0.1" };
  const { createSystem } = require("../server/system"), { createApp } = require("../server/app"), system = createSystem(config, { adapter, env });
  // Web thật chạy hai chương trình riêng; bản thử gộp vào một cho dễ tắt, dữ liệu vẫn tách.
  const second = fs.existsSync(path.join(twoDir(config.dataDir), "taiwanwork.sqlite")) ? createSystem({ ...config, web: WEBS["hai-ben"], dataDir: twoDir(config.dataDir), hostDir: config.dataDir }, { adapter, env }) : null, other = second && { handle: (req, res) => app2(req, res), running: true };
  const [wire, wire2] = second ? pair() : []; if (second) { system.link(wire); second.link(wire2); } const app2 = second && createApp(second, { wire: wire2 });
  return new Promise((ok, fail) => { const server = createApp(system, { other, wire }).listen(port, config.host, () => ok({ system: { ...system, stop: () => Promise.all([system.stop(), second && second.stop()]) }, second, server, port: server.address().port })); server.once("error", fail); });
}
if (require.main === module) {
  if (fs.existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
  start({ port: Number(process.argv[2]) || 3100 }).then(({ system, server, port }) => {
    console.log(`\nBẢN CHẠY THỬ, chỉ máy này xem được:\n  Trang khách:    http://localhost:${port}\n  Trang quản trị: http://localhost:${port}/admin.html (đăng nhập như web thật lúc chuyển sang điện thoại)\n  Web hai tab:    http://localhost:${port}/hai-ben, quản trị ở /hai-ben/admin.html\nĐóng cửa sổ này là tắt. Web thật không bị ảnh hưởng.`);
    if (system.setup.code) console.log(`  Mã thiết lập: ${system.setup.code}`);
    const stop = () => { server.close(); server.closeAllConnections(); system.stop().finally(() => process.exit(0)); };
    for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, stop);
  }, e => { console.error(e.code === "EADDRINUSE" ? "Bản chạy thử đang mở ở một cửa sổ khác." : e.message); process.exit(1); });
}
module.exports = { start, prepare };
