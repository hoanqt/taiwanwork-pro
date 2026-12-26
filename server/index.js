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

const config = loadConfig();
// Chặn ở đây để mọi cách mở web (CHAY-WEB.bat, npm start...) đều không chạy lại bản dữ liệu cũ và giành Zalo với máy mới.
if (fs.existsSync(path.join(config.dataDir, MOVED))) { console.error("Web đã chuyển sang máy khác và đang chạy ở đó, nên không mở ở máy này. Muốn xem thử bản đang sửa: bấm đúp CHAY-THU.bat."); process.exit(1); }
const system = createSystem(config);
const server = createApp(system).listen(config.port, config.host, () => {
  system.startJobs();
  const base = `http://localhost:${config.port}`;
  console.log(`\nTaiwanWork đang chạy\n  Trang công khai: ${base}\n  Trang quản trị:  ${base}/admin.html\n  Dữ liệu lưu tại: ${config.dataDir}`);
  if (system.setup.code) console.log(`\n>>> MÃ THIẾT LẬP LẦN ĐẦU: ${system.setup.code}\n    Mở trang quản trị và nhập mã này để tạo Super Admin.\n`);
});
server.on("error", err => { console.error(err.code === "EADDRINUSE" ? `Cổng ${config.port} đang có chương trình khác dùng. Có thể web đã chạy sẵn ở cửa sổ khác.` : err); process.exit(1); });

let stopping = false;
async function stop() { if (stopping) return; stopping = true; console.log("Đang tắt an toàn..."); server.close(); server.closeIdleConnections(); try { await system.stop(); } catch (err) { console.error(err); } process.exit(0); }
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, stop);
system.move.onMoved = stop;
// Windows không gửi được SIGTERM tử tế cho tiến trình con nên tiến trình cha báo dừng bằng tin nhắn.
if (process.send) { process.on("message", m => { if (m === "dung") stop(); }); process.on("disconnect", stop); }
process.on("unhandledRejection", err => console.error("Lỗi chưa xử lý:", err));
process.on("uncaughtException", err => { console.error("Lỗi nghiêm trọng, máy chủ sẽ tắt để giữ an toàn dữ liệu:", err); stop().finally(() => process.exit(1)); });
