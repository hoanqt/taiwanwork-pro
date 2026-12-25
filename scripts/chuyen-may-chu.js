/**
 * Gói web trên máy này thành MỘT tệp lệnh để dán vào ô khởi tạo (cloud-init) của máy chủ mới.
 * Tệp có kèm dữ liệu và khóa tên miền nên phải giữ kín như mật khẩu, dùng xong thì xóa.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const readline = require("readline/promises");
const { spawnSync } = require("child_process");
const { loadConfig, ROOT } = require("../server/config");
const { Database } = require("../server/db");
const { healthy, stop } = require("./chay-ngam");

const OUT = path.join(ROOT, "KHOI-TAO-MAY-CHU.txt"), MOVED = "DA-CHUYEN-MAY-CHU.txt";
/** Oracle giới hạn 32.000 byte cho ô khởi tạo. */
const LIMIT = 32000;

/** Lấy bản sao gọn của dữ liệu: bỏ phiên đăng nhập và tin nhắn thô đã đọc để vừa giới hạn. */
function collect(dataDir, domain) {
  const src = path.join(dataDir, "taiwanwork.sqlite"), files = {};
  if (!fs.existsSync(src)) throw new Error("Chưa có dữ liệu trên máy này.");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tw-chuyen-")), copy = path.join(tmp, "a.sqlite"), small = path.join(tmp, "b.sqlite");
  try {
    let db = new Database(src); db.raw.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`); db.close();
    db = new Database(copy); db.run("DELETE FROM sessions"); db.raw.exec(`VACUUM INTO '${small.replace(/'/g, "''")}'`); db.close();
    files["taiwanwork.sqlite"] = fs.readFileSync(small);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  for (const f of ["secret.key", "cloudflare/duong-ham.json"]) if (fs.existsSync(path.join(dataDir, f))) files[f] = fs.readFileSync(path.join(dataDir, f));
  if (domain && files["cloudflare/duong-ham.json"]) files["ten-mien.txt"] = Buffer.from(domain);
  return files;
}
function buildScript(files) {
  const put = Object.entries(files).map(([n, b]) => `base64 -d <<'X' | gunzip > "$R/${n}"\n${zlib.gzipSync(b, { level: 9 }).toString("base64").replace(/.{1,120}/g, "$&\n").trim()}\nX`).join("\n");
  return `#!/bin/bash\n# TaiwanWork - khoi tao may chu. TEP NAY CHUA KHOA BI MAT, KHONG GUI CHO AI.\nset -e\numask 077\nR=$(mktemp -d); mkdir -p "$R/cloudflare"\n${put}\nexport RESTORE="$R"\nfor i in 1 2 3 4 5 6; do curl -fsSL -m 60 https://raw.githubusercontent.com/hoanqt/taiwanwork-pro/claude/he-thong-that/scripts/may-chu/cai-dat.sh -o "$R.sh" && break; sleep 10; done\nbash "$R.sh" 2>&1 | tee /var/log/taiwanwork-cai-dat.log\nrm -rf "$R" "$R.sh"\n`;
}

async function main() {
  if (fs.existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
  const { dataDir } = loadConfig(), rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log("\nTạo tệp chuyển web lên máy chủ. Web trên máy này sẽ DỪNG để không có hai nơi cùng ghi dữ liệu.\nChỉ làm khi đã có trang tạo máy chủ mở sẵn.\n");
    if ((await rl.question("Gõ DONG Y để tiếp tục: ")).trim().toUpperCase() !== "DONG Y") return console.log("Đã hủy, chưa thay đổi gì.");
    await stop();
    if (await healthy()) return console.log("Web đang mở ở một cửa sổ đen khác. Đóng cửa sổ đó rồi chạy lại tệp này.");
    const script = buildScript(collect(dataDir, process.env.TEN_MIEN));
    fs.writeFileSync(OUT, script, { mode: 0o600 });
    fs.writeFileSync(path.join(dataDir, MOVED), "Web đã được chuyển lên máy chủ. Muốn chạy lại trên máy này thì tắt máy chủ trước rồi xóa tệp này.\r\n");
    const size = Buffer.byteLength(script);
    if (process.platform === "win32") spawnSync("clip", { input: script });
    console.log(`\nĐã tạo KHOI-TAO-MAY-CHU.txt (${Math.ceil(size / 1024)} KB)${process.platform === "win32" ? " và chép sẵn vào bộ nhớ tạm" : ""}.\nTại trang tạo máy chủ, dán toàn bộ vào ô khởi tạo (Oracle: Show advanced options > Management > Paste cloud-init script).\nTệp chứa khóa bí mật: không gửi cho ai, web chạy trên máy chủ rồi thì xóa tệp.`);
    if (size > LIMIT) console.log(`\nLƯU Ý: tệp lớn hơn ${LIMIT / 1000} KB nên ô khởi tạo của Oracle không nhận. Cần chép tệp lên máy chủ rồi chạy: sudo bash KHOI-TAO-MAY-CHU.txt`);
  } finally { rl.close(); }
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
module.exports = { collect, buildScript, LIMIT, MOVED };
