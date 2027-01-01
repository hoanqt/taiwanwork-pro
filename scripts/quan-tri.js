/** Công cụ cứu hộ chạy ngay trên máy chủ: đặt lại mật khẩu, sao lưu, khôi phục. Chạy không tham số để hiện menu. Mỗi web một kho dữ liệu: thêm chữ hai-ben ở cuối lệnh để làm với web hai tab. */
const fs = require("fs");
const net = require("net");
const path = require("path");
const crypto = require("crypto");
const readline = require("readline/promises");
const { loadConfig, ROOT } = require("../server/config");
const { Database } = require("../server/db");
const { AuditLog } = require("../server/audit");
const { UserService } = require("../server/users");
const { BackupService } = require("../server/backup");
const { twoDir, prepareTwo } = require("../server/webs");

const ACTOR = { id: null, name: "Công cụ trên máy chủ" };
const running = port => new Promise(ok => { const s = net.connect(port, "127.0.0.1"); s.once("connect", () => { s.destroy(); ok(true); }); s.once("error", () => ok(false)); });
const tempPassword = () => { const abc = "abcdefghjkmnpqrstuvwxyz", pick = (s, n) => Array.from({ length: n }, () => s[crypto.randomInt(s.length)]).join(""); return `${pick(abc, 5)}-${pick(abc, 5)}-${pick("23456789", 4)}`; };

function open(config) {
  const file = path.join(config.dataDir, "taiwanwork.sqlite");
  if (!fs.existsSync(file)) throw new Error(`Chưa có dữ liệu tại ${config.dataDir}. Hãy chạy web ít nhất một lần trước.`);
  const db = new Database(file);
  return { file, db, users: new UserService({ db, audit: new AuditLog(db) }), backup: new BackupService({ db, dir: path.join(config.dataDir, "sao-luu") }) };
}

async function resetPassword(config, phone) {
  const { db, users } = open(config);
  try {
    const u = db.get("SELECT id,name,phone FROM users WHERE phone=?", String(phone || "").replace(/\D/g, ""));
    if (!u) throw new Error("Không có tài khoản nào dùng số điện thoại này.");
    const pw = tempPassword(); await users.resetPassword(ACTOR, u.id, pw);
    db.run("UPDATE users SET status='active' WHERE id=?", u.id); db.run("DELETE FROM user_codes WHERE user_id=?", u.id); // mất điện thoại giữ mã 6 số thì cũng vào lại được bằng công cụ này
    return `Mật khẩu tạm của ${u.name}: ${pw}\nĐăng nhập bằng mật khẩu này, hệ thống sẽ yêu cầu đổi ngay. Nếu trước đó nhập sai nhiều lần, hãy khởi động lại web rồi đăng nhập.`;
  } finally { db.close(); }
}
function backupNow(config) { const { db, backup } = open(config); try { return `Đã sao lưu: ${backup.create().name}`; } finally { db.close(); } }
function listBackups(config) { return new BackupService({ db: null, dir: path.join(config.dataDir, "sao-luu") }).list(); }
async function restore(config, name) {
  if (await running(config.port)) throw new Error("Web đang chạy. Hãy tắt web trước rồi khôi phục, nếu không dữ liệu sẽ hỏng.");
  const src = new BackupService({ db: null, dir: path.join(config.dataDir, "sao-luu") }).path(name);
  BackupService.verify(src);
  const file = path.join(config.dataDir, "taiwanwork.sqlite"); let old = `truoc-khi-khoi-phuc-${Date.now()}.sqlite`;
  // Dữ liệu đang có bị hỏng hay mất thì chính là lúc cần khôi phục: cất tệp hỏng sang bên rồi làm tiếp, không dừng lại.
  if (!fs.existsSync(file)) old = "";
  else if (BackupService.broken(file)) old = BackupService.setAside(file);
  else {
    const { db } = open(config); try { db.raw.exec(`VACUUM INTO '${path.join(config.dataDir, old).replace(/'/g, "''")}'`); } finally { db.close(); }
    for (const f of [file + "-wal", file + "-shm"]) fs.rmSync(f, { force: true });
  }
  fs.copyFileSync(src, file);
  const now = open(config);
  try { now.db.run("DELETE FROM sessions"); new AuditLog(now.db).write(ACTOR, "Khôi phục bản sao lưu", name); } finally { now.db.close(); }
  return `Đã khôi phục ${name}. ${old ? `Dữ liệu trước khi khôi phục được giữ tại ${old}. ` : ""}Mọi người cần đăng nhập lại.`;
}

async function menu(config) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (fs.existsSync(twoDir(config.dataDir))) { console.log("\nLàm với web nào?\n1. Web chính\n2. Web hai tab (/hai-ben)"); if ((await rl.question("Chọn số: ")).trim() === "2") config = two(config); }
    console.log("\n1. Đặt lại mật khẩu\n2. Sao lưu ngay\n3. Khôi phục bản sao lưu\n0. Thoát");
    const c = (await rl.question("Chọn số: ")).trim();
    if (c === "1") console.log(await resetPassword(config, await rl.question("Số điện thoại của tài khoản: ")));
    else if (c === "2") console.log(backupNow(config));
    else if (c === "3") {
      const all = listBackups(config); if (!all.length) return console.log("Chưa có bản sao lưu nào.");
      all.forEach((b, i) => console.log(`${i + 1}. ${b.name}`));
      const b = all[Number(await rl.question("Chọn bản số: ")) - 1]; if (!b) return console.log("Không có bản này.");
      if ((await rl.question("Dữ liệu hiện tại sẽ bị thay. Gõ DONG Y để tiếp tục: ")).trim().toUpperCase() === "DONG Y") console.log(await restore(config, b.name)); else console.log("Đã hủy.");
    }
  } finally { rl.close(); }
}

/** Chuyển sang kho dữ liệu của web hai tab. Máy này chưa có thì dựng từ bản sao lưu gần nhất của nó. */
function two(config) { prepareTwo(config.dataDir); return { ...config, dataDir: twoDir(config.dataDir) }; }

async function main(args) {
  if (fs.existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
  const [cmd, ...rest] = args, forTwo = rest[rest.length - 1] === "hai-ben", arg = rest[0], config = forTwo ? two(loadConfig()) : loadConfig();
  if (!cmd) return menu(config);
  const run = { "dat-lai-mat-khau": () => resetPassword(config, arg), "sao-luu": () => backupNow(config), "danh-sach": () => listBackups(config).map(b => b.name).join("\n") || "Chưa có bản sao lưu nào.", "khoi-phuc": () => restore(config, String(arg || "")) }[cmd];
  if (!run) throw new Error("Lệnh có: dat-lai-mat-khau <số điện thoại> | sao-luu | danh-sach | khoi-phuc <tên bản>. Thêm hai-ben ở cuối để làm với web hai tab.");
  console.log(await run());
}
if (require.main === module) main(process.argv.slice(2)).catch(err => { console.error(err.message); process.exit(1); });
module.exports = { resetPassword, backupNow, listBackups, restore };
