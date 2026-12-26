const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Cần Node.js 22.13 trở lên, máy này đang dùng ${process.versions.node}. Tải bản LTS tại https://nodejs.org`);
  process.exit(1);
}
const fs = require("fs");
const path = require("path");
const { loadConfig, ROOT } = require("./config");

if (fs.existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
const { MOVED } = require("./move");
const { createSystem } = require("./system");
const { createApp } = require("./app");
const { OtherWeb } = require("./webs");
const { ZaloLine } = require("./zalo/shared");

const config = loadConfig(), two = config.web.id === "hai-ben";
// Chặn ở đây để mọi cách mở web (CHAY-WEB.bat, npm start...) đều không chạy lại bản dữ liệu cũ và giành Zalo với máy mới.
if (fs.existsSync(path.join(config.dataDir, MOVED))) { console.error("Web đã chuyển sang máy khác và đang chạy ở đó, nên không mở ở máy này. Muốn xem thử bản đang sửa: bấm đúp CHAY-THU.bat."); process.exit(1); }
// Web hai tab là chương trình con của web chính, ghi chung một nhật ký nên phải nói rõ dòng nào của ai.
const say = out => (...a) => out("[web hai tab]", ...a), system = createSystem(config, two ? { log: say(console.error), info: say(console.log) } : {});
const reconnect = () => setTimeout(() => Promise.resolve().then(() => system.zalo.takeBack()).catch(() => {}), 3000), other = two ? null : new OtherWeb({ config, zalo: system.zalo, ready: () => system.users.hasAnyAdmin(), onMessage: m => { if (m === "noi-lai-zalo") reconnect(); } });
system.zalo.onTaken = () => (two ? process.send && process.send("noi-lai-zalo") : other.send("noi-lai-zalo"));
// Web hai tab dùng nhờ Zalo của web chính, nói chuyện qua đường nối nội bộ với chương trình đã mở nó.
const line = two && process.send ? new ZaloLine(m => { if (process.connected) process.send({ zalo: m }); }) : null;
const server = createApp(system, { other }).listen(two ? 0 : config.port, config.host, () => {
  system.startJobs(); if (line) system.zalo.share(line);
  if (two) { if (process.send) process.send({ port: server.address().port }); return; }
  other.start();
  const base = `http://localhost:${config.port}`;
  console.log(`\nTaiwanWork đang chạy\n  Trang công khai: ${base}\n  Trang quản trị:  ${base}/admin.html\n  Web hai tab:     ${base}/hai-ben, quản trị ở ${base}/hai-ben/admin.html\n  Dữ liệu lưu tại: ${config.dataDir}`);
  if (system.setup.code) console.log(`\n>>> MÃ THIẾT LẬP LẦN ĐẦU: ${system.setup.code}\n    Mở trang quản trị và nhập mã này để tạo Super Admin.\n`);
});
server.on("error", err => { console.error(err.code === "EADDRINUSE" ? `Cổng ${config.port} đang có chương trình khác dùng. Có thể web đã chạy sẵn ở cửa sổ khác.` : err); process.exit(1); });

let stopping = false;
async function stop() { if (stopping) return; stopping = true; console.log("Đang tắt an toàn..."); server.close(); server.closeIdleConnections(); try { await Promise.all([other && other.stop(), system.stop()]); } catch (err) { console.error(err); } process.exit(0); }
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, stop);
system.move.onMoved = stop;
// Windows không gửi được SIGTERM tử tế cho tiến trình con nên tiến trình cha báo dừng bằng tin nhắn.
if (process.send) { process.on("message", m => { if (m === "dung") stop(); if (m === "noi-lai-zalo") reconnect(); if (m && m.zalo && line) line.handle(m.zalo); }); process.on("disconnect", stop); }
process.on("unhandledRejection", err => console.error("Lỗi chưa xử lý:", err));
process.on("uncaughtException", err => { console.error("Lỗi nghiêm trọng, máy chủ sẽ tắt để giữ an toàn dữ liệu:", err); stop().finally(() => process.exit(1)); });
