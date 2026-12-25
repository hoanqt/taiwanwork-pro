const path = require("path");

const ROOT = path.resolve(__dirname, "..");

function list(value, fallback) {
  const raw = value === undefined ? fallback : value;
  return String(raw || "").split(",").map(s => s.trim().replace(/\/+$/, "")).filter(Boolean);
}

/** Đọc cấu hình từ biến môi trường. Không có mật khẩu hay khóa mặc định nào ở đây. */
function loadConfig(env = process.env) {
  return {
    root: ROOT,
    port: Number(env.PORT) || 3000,
    // Mặc định chỉ máy này truy cập được; proxy HTTPS (Caddy, Cloudflare) đứng phía trước.
    host: env.HOST || "127.0.0.1",
    dataDir: path.resolve(ROOT, env.DATA_DIR || "data"),
    allowedOrigins: list(env.ALLOWED_ORIGINS, "https://hoanqt.github.io"),
    secretKey: env.SECRET_KEY || "",
    timezoneOffsetHours: 7
  };
}

module.exports = { loadConfig, ROOT };
