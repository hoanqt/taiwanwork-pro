/**
 * Chạy trên MÁY MỚI: nhận web từ máy đang chạy bằng mã chuyển dùng một lần (Cài đặt -> Máy đang chạy web).
 *   node scripts/nhan-chuyen.js https://ten-mien MA-CHUYEN
 * Thứ tự: tải dữ liệu -> mở thử một bản sao, không nối Zalo -> tải lại bản mới nhất -> máy cũ dừng -> máy này lên web. Hỏng ở bước nào thì máy cũ vẫn chạy hoặc tự chạy lại.
 */
const fs = require("fs");
const os = require("os");
const net = require("net");
const path = require("path");
const { spawn } = require("child_process");
const { loadConfig, ROOT } = require("../server/config");
const { unpack, proof, MOVED, TWO_DB } = require("../server/move");
const { Database } = require("../server/db");
const { BackupService } = require("../server/backup");

const wait = ms => new Promise(r => setTimeout(r, ms));
const post = (base, url, body, ms = 120000) => fetch(`${base}/api/public/move/${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
const alive = async (base, ms = 5000) => { try { const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(ms) }); return r.ok && (await r.json()).ok === true; } catch { return false; } };
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });

async function fetchPack(base, code) {
  let r; try { r = await post(base, "package", { proof: proof(code, "tai") }); } catch { throw new Error("Không gọi được web đang chạy. Kiểm tra mạng của máy này."); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Web đang chạy trả lỗi ${r.status}.`);
  return unpack(code, Buffer.from(await r.arrayBuffer()));
}
function writeData(dir, { files, env }) {
  for (const d of ["cloudflare", ...(files[TWO_DB] ? ["hai-ben"] : [])]) fs.mkdirSync(path.join(dir, d), { recursive: true, mode: 0o700 });
  for (const [n, b] of Object.entries(files)) {
    if (!/^((?:hai-ben\/)?taiwanwork\.sqlite|secret\.key|ten-mien\.txt|cloudflare\/duong-ham\.json)$/.test(n)) throw new Error("Gói dữ liệu có tệp lạ nên đã dừng.");
    fs.writeFileSync(path.join(dir, n), b, { mode: 0o600 });
  }
  for (const n of ["taiwanwork.sqlite", TWO_DB]) if (files[n]) BackupService.verify(path.join(dir, n));
  if (files[TWO_DB] && files["secret.key"]) fs.writeFileSync(path.join(dir, "hai-ben", "secret.key"), files["secret.key"], { mode: 0o600 }); // hai web chung một khóa
  const domain = files["ten-mien.txt"] ? files["ten-mien.txt"].toString().trim() : "", cred = path.join(dir, "cloudflare", "duong-ham.json");
  if (domain) fs.writeFileSync(path.join(dir, "cloudflare", "config.yml"), `tunnel: ${JSON.parse(files["cloudflare/duong-ham.json"]).TunnelID}\ncredentials-file: ${cred}\nurl: http://127.0.0.1:${loadConfig().port}\n`, { mode: 0o600 });
  return { ...env, ...(domain ? { TEN_MIEN: domain } : {}) };
}
/** Mở thử bản sao trên cổng khác. Bỏ phiên Zalo để không bao giờ có hai nơi cùng nối một tài khoản. */
async function rehearse(pack) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-thu-")), port = await freePort(); let child = null, log = "";
  try {
    writeData(dir, pack);
    for (const n of ["taiwanwork.sqlite", TWO_DB]) if (pack.files[n]) { const db = new Database(path.join(dir, n)); db.run("DELETE FROM settings WHERE key IN ('zalo_nicks','zalo_session','zalo_past')"); db.close(); }
    child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(ROOT, "server", "index.js")], { cwd: ROOT, env: { ...process.env, ...pack.env, DATA_DIR: dir, PORT: String(port), HOST: "127.0.0.1" }, stdio: ["ignore", "pipe", "pipe"] });
    for (const o of [child.stdout, child.stderr]) o.on("data", d => { log = (log + d).slice(-1500); });
    for (let i = 0; i < 120; i++) { if (await alive(`http://127.0.0.1:${port}`)) return; if (child.exitCode !== null) break; await wait(500); }
    throw new Error(`Máy này không mở được web:\n${log}`);
  } finally { if (child && child.exitCode === null) { const end = new Promise(r => child.once("exit", r)); child.kill(); await Promise.race([end, wait(8000)]); if (child.exitCode === null) child.kill("SIGKILL"); } fs.rmSync(dir, { recursive: true, force: true }); }
}

async function main([url = "", code = ""]) {
  const base = url.replace(/\/+$/, ""); if (!/^https?:\/\/[^/]+$/.test(base) || !code) throw new Error("Thiếu địa chỉ web hoặc mã chuyển. Chép lại nguyên dòng lệnh trong Cài đặt.");
  const run = require("./chay-ngam"), { getTool } = require("./mo-link"), { dataDir } = loadConfig();
  if (run.readPid() || (await run.healthy())) throw new Error("Máy này đang chạy web rồi.");
  console.log("Tải dữ liệu từ web đang chạy..."); const first = await fetchPack(base, code);
  console.log("Mở thử trên máy này..."); await rehearse(first); await getTool();
  console.log("Mở thử tốt. Lấy bản dữ liệu mới nhất và đổi máy...");
  const last = await fetchPack(base, code);
  if (fs.existsSync(path.join(dataDir, "taiwanwork.sqlite")) || fs.existsSync(path.join(dataDir, MOVED))) { const keep = `${dataDir}-cu-${Date.now()}`; fs.renameSync(dataDir, keep); console.log(`Dữ liệu cũ trên máy này được giữ ở ${keep}`); }
  const env = writeData(dataDir, last), envFile = path.join(ROOT, ".env"); if (fs.existsSync(envFile)) fs.renameSync(envFile, `${envFile}.cu`);
  fs.writeFileSync(envFile, Object.entries(env).map(([k, v]) => `${k}=${JSON.stringify(String(v))}\n`).join(""), { mode: 0o600 });
  const r = await post(base, "done", { proof: proof(code, "xong") }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Web cũ chưa chịu nhường chỗ.");
  console.log("Máy cũ đang dừng...");
  for (let i = 0, dead = 0; dead < 2; i++) { if (i > 45) throw new Error("Máy cũ chưa dừng nên máy này chưa bật, để không có hai nơi cùng chạy. Tắt web ở máy cũ rồi thử lại với mã mới."); await wait(2000); dead = (await alive(base)) ? 0 : dead + 1; }
  await run.start(); console.log("Máy này đang lên web, chờ một lát...");
  for (let i = 0; i < 300 && !fs.existsSync(run.LINK); i++) await wait(1000);
  if (!fs.existsSync(run.LINK)) { await run.stop(); throw new Error("Máy này chưa lên được web nên đã tự dừng. Máy cũ sẽ tự chạy lại sau khoảng 10 phút, nếu vẫn đang bật."); }
  console.log(`\nXONG. Web đang chạy trên máy này: ${(/https:\/\/\S+/.exec(fs.readFileSync(run.LINK, "utf8")) || [""])[0]}`);
}
if (require.main === module) main(process.argv.slice(2)).then(() => process.exit(0), e => { console.error(`\nCHƯA CHUYỂN ĐƯỢC: ${e.message}`); process.exit(1); });
module.exports = { main, fetchPack, writeData, rehearse };
