/** Hỏi tên miền và mã kết nối Cloudflare Tunnel, lưu vào .env trên máy này. Mã không được gửi đi đâu và không đưa lên GitHub. */
const fs = require("fs");
const path = require("path");
const readline = require("readline/promises");
const ENV = path.join(__dirname, "..", ".env");

/** Nhận cả khi người dùng dán nguyên đường link. */
function cleanDomain(v) {
  const d = String(v || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(d) ? d : "";
}
/** Nhận cả khi người dùng dán nguyên câu lệnh Cloudflare đưa ra; chỉ lấy phần mã. */
function cleanToken(v) {
  for (const m of String(v || "").match(/eyJ[A-Za-z0-9+/_=-]{40,}/g) || []) {
    try { const o = JSON.parse(Buffer.from(m, "base64").toString("utf8")); if (o.a && o.t && o.s) return m; } catch { /* không phải mã đường hầm */ }
  }
  return "";
}
function setEnv(text, values) {
  let out = String(text || "").replace(/\r\n/g, "\n");
  for (const [k, v] of Object.entries(values)) {
    const line = `${k}=${v}`, re = new RegExp(`^${k}=.*$`, "m");
    out = re.test(out) ? out.replace(re, () => line) : `${out}${out && !out.endsWith("\n") ? "\n" : ""}${line}\n`;
  }
  return out;
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log("\nNối tên miền cố định vào web. Cần làm trước trên trang Cloudflare, xem mục \"Tên miền cố định\" trong README.md.\nĐể trống tên miền rồi Enter nếu muốn quay về link tạm.\n");
    const raw = await rl.question("Tên miền (ví dụ dailoan.tencongty.vn): ");
    const old = fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8") : "";
    if (!raw.trim()) { fs.writeFileSync(ENV, setEnv(old, { TEN_MIEN: "", TUNNEL_TOKEN: "" }), { mode: 0o600 }); return console.log("Đã quay về dùng link tạm."); }
    const domain = cleanDomain(raw); if (!domain) return console.log("Tên miền chưa đúng, ví dụ đúng: dailoan.tencongty.vn. Chưa lưu gì.");
    const token = cleanToken(await rl.question("Dán mã kết nối (hoặc dán cả câu lệnh Cloudflare đưa ra): "));
    if (!token) return console.log("Không thấy mã kết nối hợp lệ. Mã bắt đầu bằng eyJ. Chưa lưu gì.");
    fs.writeFileSync(ENV, setEnv(old, { TEN_MIEN: domain, TUNNEL_TOKEN: token }), { mode: 0o600 });
    console.log(`\nĐã lưu. Bấm đúp MO-LINK-INTERNET.bat, web sẽ chạy tại https://${domain}`);
  } finally { rl.close(); }
}
if (require.main === module) main();
module.exports = { cleanDomain, cleanToken, setEnv };
