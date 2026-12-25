/** Chép giao diện từ public/ sang docs/ cho GitHub Pages. docs/config.js (địa chỉ máy chủ) và docs/euro.html được giữ nguyên. */
const fs = require("fs");
const path = require("path");
const from = path.join(__dirname, "..", "public"), to = path.join(__dirname, "..", "docs");
const KEEP = new Set(["config.js"]);

const files = fs.readdirSync(from).filter(f => !KEEP.has(f));
const check = process.argv.includes("--kiem-tra");
let changed = 0;
for (const f of files) {
  const src = fs.readFileSync(path.join(from, f)), dst = path.join(to, f);
  if (fs.existsSync(dst) && fs.readFileSync(dst).equals(src)) continue;
  changed++;
  if (!check) fs.writeFileSync(dst, src);
  console.log(`${check ? "Khác" : "Đã chép"}: ${f}`);
}
const conf = path.join(to, "config.js");
if (!check && !fs.existsSync(conf)) fs.writeFileSync(conf, '// Địa chỉ máy chủ, ví dụ "https://api.tenmien.vn". Để trống thì web GitHub Pages báo đang nâng cấp.\nwindow.TW_CONFIG = { apiBase: "" };\n');
console.log(changed ? `${changed} tệp ${check ? "chưa đồng bộ, chạy: npm run dong-bo-docs" : "đã đồng bộ sang docs/"}.` : "docs/ đã giống public/.");
if (check && changed) process.exit(1);
