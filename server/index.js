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
    console.log(`  Admin mặc định: 0968267813 / Dailoan@123`);
    console.log(`  Cán bộ mẫu    : 0985412668 / Canbo@123 (hoặc OTP Zalo)`);
    console.log(`=============================================================\n`);
  });
}

start().catch(err => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
