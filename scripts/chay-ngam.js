/**
 * Chạy web trong nền, không cần giữ cửa sổ nào mở, và tự bật lại khi đăng nhập Windows.
 *   bat: khởi động nền + thêm vào mục tự chạy   |   tu-dong: Windows gọi lúc đăng nhập   |   dung: tắt hẳn + bỏ khỏi mục tự chạy   |   giam-sat: tiến trình nền, không gọi tay
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const crypto = require("crypto");
const { loadConfig, ROOT } = require("../server/config");
const { MOVED } = require("../server/move");
const { FLAG } = require("../server/machine");

if (fs.existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
const { port, dataDir } = loadConfig();
const PID = path.join(dataDir, "chay-ngam.pid"), LOG = path.join(dataDir, "nhat-ky-chay-ngam.txt"), LINK = path.join(ROOT, "LINK-NHAN-VIEN.txt");
const wait = ms => new Promise(r => setTimeout(r, ms));
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
/** Số tiến trình chỉ đáng tin khi tiến trình nền vừa "điểm danh": sau khi khởi động lại máy, số cũ có thể đã thuộc về chương trình khác. */
const readPid = () => { try { const n = Number(fs.readFileSync(PID, "utf8")); return n && Date.now() - fs.statSync(PID).mtimeMs < 20000 && alive(n) ? n : 0; } catch { return 0; } };
const healthy = () => new Promise(ok => { const r = http.get(`http://127.0.0.1:${port}/api/health`, { timeout: 3000 }, s => { s.resume(); ok(s.statusCode === 200); }); r.on("timeout", () => r.destroy()); r.on("error", () => ok(false)); });

/** Tệp trong thư mục Startup của Windows; chỉ mở lại chính tệp này rồi tự đóng. */
function startupFile(env = process.env) { return env.APPDATA ? path.join(env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "TaiwanWork-tu-chay.bat") : ""; }
const startupText = (node = process.execPath, self = __filename) => `@echo off\r\nchcp 65001 >nul\r\n"${node}" "${self}" tu-dong\r\n`;

function rotate() { if (fs.existsSync(LOG) && fs.statSync(LOG).size > 2e6) fs.renameSync(LOG, LOG + ".cu"); }

async function start({ autostart = true } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(path.join(dataDir, MOVED))) return `Web đã chuyển sang máy khác nên không chạy ở máy này nữa. Muốn chạy lại ở đây: tắt web ở máy kia trước, rồi xóa tệp ${path.join(dataDir, MOVED)}`;
  const f = startupFile();
  if (autostart && process.platform === "win32" && f && fs.existsSync(path.dirname(f))) fs.writeFileSync(f, startupText());
  if (readPid()) return "Web đang chạy ngầm sẵn rồi.";
  fs.rmSync(LINK, { force: true });
  const p = spawn(process.execPath, [__filename, "giam-sat"], { cwd: ROOT, detached: true, windowsHide: true, stdio: "ignore" });
  fs.writeFileSync(PID, String(p.pid)); p.unref();
  return "";
}

const ownHash = () => { try { return crypto.createHash("sha1").update(fs.readFileSync(__filename)).digest("hex"); } catch { return ""; } };

/** Giữ web luôn chạy: lỗi hay mất mạng thì chờ rồi mở lại. Tệp PID bị xóa là lệnh dừng. Có tệp cờ tự cập nhật thì 2 phút hỏi GitHub một lần. */
async function supervise() {
  let child = null, fails = 0, updater = null, nextCheck = Date.now() + 60e3, renew = false;
  const mine = ownHash(), every = Number(process.env.CAP_NHAT_MOI_GIAY || 120) * 1000;
  if (process.env.CAP_NHAT_MOI_GIAY) nextCheck = Date.now() + every;
  const tick = () => {
    if (updater || Date.now() < nextCheck) return;
    nextCheck = Date.now() + every; if (!fs.existsSync(path.join(dataDir, FLAG))) return;
    // Bản mới có đổi chính tệp giám sát này: nhường cho tiến trình giám sát mới. Máy đang sửa tay (không có cờ) thì không tự làm.
    if (ownHash() && ownHash() !== mine) { renew = true; return; }
    updater = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(__dirname, "tu-cap-nhat.js")], { cwd: ROOT, windowsHide: true, stdio: "ignore" });
    const end = () => { updater = null; nextCheck = Date.now() + every; }; updater.once("exit", end); updater.once("error", end);
  };
  const wanted = () => { try { if (Number(fs.readFileSync(PID, "utf8")) !== process.pid) return false; const t = new Date(); fs.utimesSync(PID, t, t); return true; } catch { return false; } };
  await wait(500);
  while (wanted() && !renew) {
    if (fs.existsSync(path.join(dataDir, MOVED))) { fs.rmSync(PID, { force: true }); return; }
    rotate();
    const out = fs.openSync(LOG, "a"), began = Date.now();
    fs.writeSync(out, `\n--- ${new Date().toLocaleString("vi-VN")} khởi động ---\n`);
    child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(__dirname, "mo-link.js"), "khong-mo-trinh-duyet"], { cwd: ROOT, windowsHide: true, stdio: ["ignore", out, out, "ipc"] });
    fs.closeSync(out);
    let done = false, code = 1; child.once("exit", c => { code = c; done = true; }); child.once("error", () => { done = true; });
    while (!done && wanted() && !renew) { tick(); await wait(1000); }
    if (!done) { if (updater) updater.kill(); if (child.connected) child.send("dung"); for (let i = 0; i < 20 && !done; i++) await wait(500); if (!done) child.kill(); break; }
    // Mã 0 là dừng theo yêu cầu (có bản mới), không phải lỗi.
    fails = code === 0 || Date.now() - began > 10 * 60e3 ? 0 : fails + 1;
    for (let i = 0; i < Math.min(120, 5 * fails) && wanted() && !renew; i++) { tick(); await wait(1000); }
  }
  if (renew && wanted()) { fs.rmSync(PID, { force: true }); await start({ autostart: false }); }
}

async function stop() {
  const f = startupFile(); if (f) fs.rmSync(f, { force: true });
  const pid = readPid(); fs.rmSync(PID, { force: true });
  if (!pid) return (await healthy()) ? "Web không chạy ngầm mà đang mở ở một cửa sổ khác. Đóng cửa sổ đó để tắt." : "Web đang không chạy.";
  for (let i = 0; i < 40 && alive(pid); i++) await wait(500);
  if (alive(pid)) { if (process.platform === "win32") spawn("taskkill", ["/T", "/F", "/PID", String(pid)], { stdio: "ignore" }); else process.kill(pid); await wait(1500); }
  return "Đã tắt web và bỏ chế độ tự chạy khi mở máy.";
}

async function main(cmd) {
  if (cmd === "giam-sat") return supervise();
  if (cmd === "tu-dong") { const note = await start(); if (note && process.stdout.isTTY) console.log(note); return; }
  if (cmd === "dung") return console.log("Đang tắt an toàn..."), console.log(await stop());
  if (cmd !== "bat") throw new Error("Lệnh có: bat | dung");
  if (readPid()) { console.log("Web đang chạy, khởi động lại để dùng bản mới nhất..."); await stop(); }
  const note = await start(); if (note) { console.log(note); if (!readPid()) return; }
  console.log("Đang khởi động, chờ khoảng nửa phút...");
  for (let i = 0; i < 90 && !fs.existsSync(LINK); i++) await wait(1000);
  if (!fs.existsSync(LINK)) { console.log(`Chưa vào được từ internet. Web vẫn tự thử lại trong nền. Xem chi tiết: ${LOG}`); process.exitCode = 1; return; }
  const link = (/https:\/\/\S+/.exec(fs.readFileSync(LINK, "utf8")) || [""])[0];
  console.log(`\nWeb đang chạy ngầm tại ${link}\nĐóng cửa sổ này được, web vẫn chạy và tự bật lại khi mở máy.\nMuốn tắt hẳn: bấm đúp DUNG-WEB.bat`);
}
if (require.main === module) main(process.argv[2]).catch(e => { console.error(e.message); process.exit(1); });
module.exports = { start, stop, healthy, readPid, startupFile, startupText, PID, LOG, LINK };
