const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
/** Hai web tách riêng, xem webs.js. markets: web đó có những bên nào, bên không có tên thì mọi đường dẫn của bên đó không tồn tại. */
const WEBS = {
  chinh: { id: "chinh", name: "Web chính", dir: "public", base: "", markets: ["dai_loan"] },
  "hai-ben": { id: "hai-ben", name: "Web hai tab", dir: "public-hai-ben", base: "/hai-ben", markets: ["dai_loan", "chau_au"] }
};

function list(value, fallback) {
  const raw = value === undefined ? fallback : value;
  return String(raw || "").split(",").map(s => s.trim().replace(/\/+$/, "")).filter(Boolean);
}

/** Dấu bản đang chạy, đọc thẳng từ .git để biết bản sửa đã lên web chưa. Máy không có .git thì để trống. */
function readVersion(root = ROOT) {
  try {
    const git = path.join(root, ".git"), head = fs.readFileSync(path.join(git, "HEAD"), "utf8").trim();
    if (!head.startsWith("ref: ")) return head.slice(0, 7);
    const ref = head.slice(5), file = path.join(git, ref);
    if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim().slice(0, 7);
    const line = fs.readFileSync(path.join(git, "packed-refs"), "utf8").split("\n").find(l => l.endsWith(` ${ref}`));
    return line ? line.slice(0, 7) : "";
  } catch { return ""; }
}

/** Đọc cấu hình từ biến môi trường. Không có mật khẩu hay khóa mặc định nào ở đây. */
function loadConfig(env = process.env) {
  return {
    root: ROOT,
    // Tiến trình này là web nào trong hai web tách riêng, xem webs.js.
    web: WEBS[env.WEB] || WEBS.chinh,
    port: Number(env.PORT) || 3000,
    // Mặc định chỉ máy này truy cập được; proxy HTTPS (Caddy, Cloudflare) đứng phía trước.
    host: env.HOST || "127.0.0.1",
    dataDir: path.resolve(ROOT, env.DATA_DIR || "data"),
    // Web hai tab chạy nhờ trên máy của web chính: đây là thư mục dữ liệu của web chính, nơi có nhật ký chạy và cờ tự cập nhật của máy.
    hostDir: env.HOST_DATA_DIR ? path.resolve(ROOT, env.HOST_DATA_DIR) : "",
    allowedOrigins: list(env.ALLOWED_ORIGINS, "https://hoanqt.github.io"),
    secretKey: env.SECRET_KEY || "",
    timezoneOffsetHours: 7,
    version: readVersion()
  };
}

module.exports = { loadConfig, readVersion, ROOT, WEBS };
