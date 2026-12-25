require("dotenv").config();
const { createApp } = require("./app");
const { initDb } = require("./db");
const { startAutoScanScheduler } = require("./scanner");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";

async function start() {
  await initDb();
  startAutoScanScheduler();
  const app = createApp();
  app.listen(PORT, HOST, () => {
    console.log(`\n=============================================================`);
    console.log(`  TaiwanWork Pro — Web Tuyển Dụng Đài Loan & Agent System`);
    console.log(`  Local URL : http://localhost:${PORT}`);
    console.log(`  Auto-Scan : Mỗi 30 phút (Thư mục Word/PDF/Ảnh & Nhóm Zalo)`);
    console.log(`  Admin mẫu : admin@taiwanwork.vn / Admin@123`);
    console.log(`  Cán bộ mẫu: hung@taiwanwork.vn  / Canbo@123`);
    console.log(`=============================================================\n`);
  });
}

start().catch(err => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
