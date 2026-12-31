/**
 * Chạy ngầm trên máy Windows đã nhường web, để chủ dự án không phải bấm gì:
 *   - 3 phút một lần lấy bản mới nhất từ GitHub (bản sửa làm từ điện thoại hay nơi khác).
 *   - Có tệp được sửa (bởi Claude, Antigravity hay sửa tay) rồi để yên 10 phút thì tự kiểm thử và đưa lên web.
 *   - Mỗi ngày, và sau mỗi lần web đổi bản, tự chép dữ liệu từ web thật về data/sao-luu.
 * Lệnh: bat | tat | tinh-trang. (nen: Windows gọi lúc đăng nhập, canh: tiến trình ngầm, không gọi tay.)
 * Đang sửa dở việc dài thì tạo tệp data/TAM-DUNG-DONG-BO.txt, xong thì xóa; quá 12 giờ tệp này hết tác dụng.
 */
const fs = require("fs");
const net = require("net");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const sync = require("./dong-bo");
const { startupFile } = require("./chay-ngam");
const { loadConfig, ROOT } = require("../server/config");
const { MOVED } = require("../server/move");
const { ask, openPack, unseal, STORES, DB, TWO_DB } = require("../server/offsite");
const { twoDir } = require("../server/webs");
const { loadSecretKey } = require("../server/security");
const { BackupService } = require("../server/backup");

const PORT = Number(process.env.TW_DONG_BO_PORT) || 31973, PAUSE = "TAM-DUNG-DONG-BO.txt", OFF = "TAT-DONG-BO.txt", LOG = "nhat-ky-dong-bo.txt";
const TICK = (Number(process.env.TW_NHIP_GIAY) || 60) * 1000, QUIET = (Number(process.env.TW_YEN_GIAY) || 600) * 1000;
const MIN = 60e3, HOUR = 60 * MIN, wait = ms => new Promise(r => setTimeout(r, ms));
const { Stop } = sync;

/** Dấu của những gì đang khác GitHub trên máy này. Còn đổi là còn đang sửa. Rỗng là không có gì để đưa lên. */
function signature({ root, branch }) {
  const g = sync.open(root, branch), st = g.lines("status", "--porcelain", "-uall"), ahead = g.raw(["rev-list", "--count", `refs/remotes/origin/${branch}..HEAD`]).stdout.trim();
  if (!st.length && !Number(ahead)) return "";
  const h = crypto.createHash("sha1").update(g.git("rev-parse", "HEAD"));
  for (const l of st) { h.update(l); try { const s = fs.statSync(path.join(root, l.slice(3).replace(/^"|"$/g, ""))); h.update(`${s.mtimeMs}:${s.size}`); } catch { /* tệp đã xóa */ } }
  return h.digest("hex");
}

class AutoSync {
  constructor({ root, branch, dataDir, quiet = QUIET, now = Date.now, pull = sync.pull, deploy = sync.deploy, park = sync.park, note = () => {}, alert = () => {} }) {
    Object.assign(this, { root, branch, dataDir, quiet, now, pull, deploy, park, note, alert }); this.seen = ""; this.since = 0; this.done = ""; this.pulled = 0; this.last = "";
  }
  /** Ghi một lần cho mỗi chuyện, không lặp lại mỗi phút. */
  say(t) { if (t !== this.last) { this.last = t; this.note(t); } }
  paused() { try { return this.now() - fs.statSync(path.join(this.dataDir, PAUSE)).mtimeMs < 12 * HOUR; } catch { return false; } }

  async step() {
    if (this.paused()) { this.say("Đang tạm dừng theo tệp TAM-DUNG-DONG-BO.txt."); return "tam-dung"; }
    try {
      sync.open(this.root, this.branch);
      if (this.now() - this.pulled >= 3 * TICK) { this.pulled = this.now(); const t = await this.pull({ root: this.root, branch: this.branch }); if (/Đã lấy/.test(t)) this.say(t); }
    } catch (e) { if (!(e instanceof Stop)) throw e; this.say(e.message); if (e.code === "khac") return "khong-dong-bo"; }
    const sig = signature(this);
    if (!sig) { this.seen = this.done = ""; return "khop"; }
    if (sig !== this.seen) { this.seen = sig; this.since = this.now(); return "dang-sua"; }
    if (sig === this.done) return "da-xu-ly";
    if (this.now() - this.since < this.quiet) return "cho-yen";
    try {
      this.say("Có bản sửa đã để yên, bắt đầu kiểm thử và đưa lên web.");
      this.say(await this.deploy({ root: this.root, branch: this.branch, message: "Sửa từ máy tính (tự đưa lên)", say: t => this.say(t) }));
      this.seen = this.done = signature(this); return "da-dua-len";
    } catch (e) {
      if (!(e instanceof Stop)) throw e; this.say(e.message); if (e.code === "mang") return "thu-lai";
      this.seen = this.done = signature(this);
      if (e.code === "kiem-thu" || e.code === "xung-dot") { let b = ""; try { b = this.park({ root: this.root, branch: this.branch }); } catch (x) { if (!(x instanceof Stop)) throw x; } if (b) this.say(`Đã gửi bản sửa sang nhánh ${b} để Claude xử lý tiếp.`); return "bi-ket"; }
      this.alert(e.message); return "can-nguoi";
    }
  }
}

/** Lấy bản sao dữ liệu của cả hai web từ web thật, và xóa theo những khách mà web thật đã xóa. Chỉ chạy ở máy đã nhường web và còn giữ khóa bí mật. */
async function copyData({ dataDir, web = sync.WEB, secretKey = "", keep = 30 }) {
  if (!fs.existsSync(path.join(dataDir, MOVED)) || (!secretKey && !fs.existsSync(path.join(dataDir, "secret.key")))) return "";
  const key = loadSecretKey({ dataDir, secretKey }), h = await fetch(`${web}/api/health`, { signal: AbortSignal.timeout(15000) });
  // Lấy giờ của web thật, vì đồng hồ máy tính có thể sai vài phút.
  const q = ask(key, Date.parse(h.headers.get("date")) || Date.now()), r = await fetch(`${web}/api/public/offsite`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(q), signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`web thật trả lỗi ${r.status}`);
  const files = openPack(key, q.nonce, Buffer.from(await r.arrayBuffer())), name = `taiwanwork-${new Date(Date.now() + 7 * HOUR).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)}.sqlite`;
  keepCopy(path.join(dataDir, "sao-luu"), name, files[DB], keep); if (files[TWO_DB]) keepCopy(path.join(twoDir(dataDir), "sao-luu"), name, files[TWO_DB], keep);
  return name;
}
function keepCopy(dir, name, body, keep) {
  const tmp = path.join(dir, "dang-chep.tmp");
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(tmp, body, { mode: 0o600 });
  try { BackupService.verify(tmp); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  // Khách mà web thật đã xóa thì xóa theo trong các bản cũ ở máy này.
  new BackupService({ db: null, dir }).forget(BackupService.gone(tmp));
  fs.renameSync(tmp, path.join(dir, name));
  for (const f of new BackupService({ db: null, dir }).list().slice(keep)) fs.rmSync(path.join(dir, f.name), { force: true });
}
/** Mỗi 20 giờ một bản, hoặc khi web vừa đổi sang bản mới. */
class DataCopy {
  constructor({ dataDir, now = Date.now, copy = copyData, version, note }) { Object.assign(this, { dataDir, now, copy, version, note }); this.file = path.join(dataDir, "ban-sao-gan-nhat.json"); this.next = 0; }
  async step() {
    if (this.now() < this.next) return ""; this.next = this.now() + 10 * MIN;
    let last = {}; try { last = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { /* chưa có lần nào */ }
    const age = this.now() - (last.at || 0), v = await this.version(); if (!v || (age < 20 * HOUR && (v === last.version || age < HOUR))) return "";
    try { const name = await this.copy({ dataDir: this.dataDir, secretKey: process.env.SECRET_KEY || "" }); if (!name) { this.next = this.now() + HOUR; return ""; } fs.writeFileSync(this.file, JSON.stringify({ at: this.now(), version: v })); this.note(`Đã chép dữ liệu từ web thật về máy này: ${name}`); return name; }
    catch (e) { this.next = this.now() + HOUR; this.note(`Chưa chép được dữ liệu từ web thật: ${e.message}`); return ""; }
  }
}

const FILES_INDEX = "tep-goc-da-chep.json", HOLD = 3 * 24 * HOUR;
/**
 * Chép ảnh, tệp gốc của đơn ở web hai tab về data/hai-ben, đúng tên và chỗ như trên máy giữ web, nên khi khôi phục là dùng được ngay. Tệp đã có thì không chép lại; mỗi lượt tối đa MAX tệp, còn lại để lượt sau.
 * Web thật xóa tệp nào thì ở đây xóa theo. Nếu một lúc mất hơn nửa số tệp (web vừa phải lấy lại bản sao lưu cũ chẳng hạn) thì giữ lại 3 ngày rồi mới xóa theo.
 * Trả về null nếu máy này không phải máy đã nhường web, hoặc web đang chạy bản chưa có phần này.
 */
async function copyFiles({ dataDir, web = sync.WEB, secretKey = "", max = 300, bytes = 150e6, gap = 150, now = Date.now }) {
  if (!fs.existsSync(path.join(dataDir, MOVED)) || (!secretKey && !fs.existsSync(path.join(dataDir, "secret.key")))) return null;
  const key = loadSecretKey({ dataDir, secretKey }), h = await fetch(`${web}/api/health`, { signal: AbortSignal.timeout(15000) }), skew = (Date.parse(h.headers.get("date")) || Date.now()) - Date.now();
  const want = async what => { const q = ask(key, Date.now() + skew, undefined, what), r = await fetch(`${web}/hai-ben/api/public/offsite/files`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(q), signal: AbortSignal.timeout(120000) }); return r.ok ? { status: 200, body: unseal(key, q.nonce, Buffer.from(await r.arrayBuffer())) } : { status: r.status }; };
  const ds = await want("ds"); if (ds.status === 404) return null; if (ds.status !== 200) throw new Error(`web thật trả lỗi ${ds.status}`);
  const root = twoDir(dataDir), index = path.join(root, FILES_INDEX), list = JSON.parse(ds.body.toString("utf8")).files.filter(([side, id, kind]) => STORES[side] && Number.isSafeInteger(id) && /^[a-z]{2,5}$/.test(kind));
  let have = {}; try { have = JSON.parse(fs.readFileSync(index, "utf8")); } catch { /* chưa chép lần nào */ } have = { files: have.files || {}, hold: have.hold || 0 };
  const save = () => { const tmp = `${index}.tmp`; fs.writeFileSync(tmp, JSON.stringify(have)); fs.renameSync(tmp, index); }, at = rel => path.join(root, ...rel.split("/")); fs.mkdirSync(root, { recursive: true });
  const live = new Map(list.map(([side, id, kind, size, sha]) => [`${STORES[side].dir}/${id}.${kind}`, { side, id, size, sha }])), gone = Object.keys(have.files).filter(rel => !live.has(rel)), many = gone.length > 20 && gone.length > Object.keys(have.files).length / 2;
  if (many && !have.hold) have.hold = now(); if (!many) have.hold = 0;
  if (!many || now() - have.hold > HOLD) { for (const rel of gone) { fs.rmSync(at(rel), { force: true }); delete have.files[rel]; } have.hold = 0; } save();
  let n = 0, size = 0, left = 0;
  for (const [rel, f] of live) {
    if (have.files[rel] === f.sha && fs.existsSync(at(rel))) continue; if (n >= max || size >= bytes) { left++; continue; }
    const r = await want(`tep:${f.side}:${f.id}`); if (r.status === 429) { left++; max = 0; continue; } if (r.status === 404 || r.status === 410) continue; if (r.status !== 200) throw new Error(`web thật trả lỗi ${r.status}`);
    if (crypto.createHash("sha256").update(r.body).digest("hex") !== f.sha) throw new Error("tệp chép về không khớp"); fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(`${at(rel)}.tmp`, r.body, { mode: 0o600 }); fs.renameSync(`${at(rel)}.tmp`, at(rel)); have.files[rel] = f.sha; n++; size += r.body.length; if (n % 20 === 0) save(); await wait(gap);
  }
  save(); const total = Object.keys(have.files).length; if (n || left || gone.length) await want(`xong:${total}:${left}`); return { n, left, total, size, kept: have.hold ? gone.length : 0 };
}
/** 6 giờ xem một lần có tệp mới không, đang chép dở thì 20 phút sau chép tiếp. Lỗi ở đây không đụng tới phần chép dữ liệu. */
class FileCopy {
  constructor({ dataDir, now = Date.now, copy = copyFiles, note }) { Object.assign(this, { dataDir, now, copy, note }); this.next = 0; this.bad = ""; }
  async step() {
    if (this.now() < this.next) return null;
    try { const r = await this.copy({ dataDir: this.dataDir, secretKey: process.env.SECRET_KEY || "" }); this.next = this.now() + (r && r.left ? 20 * MIN : r ? 6 * HOUR : HOUR); if (r && r.n) this.note(`Đã chép ${r.n} ảnh, tệp gốc của đơn về máy này, tổng ${r.total}${r.left ? `, còn ${r.left} tệp chép tiếp sau` : ""}.`); this.bad = ""; return r; }
    catch (e) { this.next = this.now() + HOUR; if (e.message !== this.bad) this.note(`Chưa chép được ảnh, tệp gốc: ${this.bad = e.message}`); return null; }
  }
}

const hash = () => crypto.createHash("sha1").update(["tu-dong-bo.js", "dong-bo.js"].map(f => { try { return fs.readFileSync(path.join(__dirname, f), "utf8"); } catch { return ""; } }).join()).digest("hex");
const running = () => new Promise(ok => { const s = net.connect(PORT, "127.0.0.1"); s.once("connect", () => { s.destroy(); ok(true); }); s.once("error", () => ok(false)); });
/** Hộp báo trên màn hình, chỉ dùng khi thật sự cần người: lộ số điện thoại hay khóa, GitHub đòi đăng nhập. */
function popup(text) { if (process.platform === "win32") spawn("powershell", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", "(New-Object -ComObject WScript.Shell).Popup($env:TW_BAO, 0, 'TaiwanWork', 48)"], { env: { ...process.env, TW_BAO: text }, windowsHide: true, stdio: "ignore", detached: true }).unref(); }
const launch = () => spawn(process.execPath, ["--disable-warning=ExperimentalWarning", __filename, "canh"], { cwd: ROOT, detached: true, windowsHide: true, stdio: "ignore" }).unref();

async function watch() {
  const { dataDir } = loadConfig(), log = path.join(dataDir, LOG), mine = hash(); let stop = false, state = "vừa bật";
  const note = t => { try { if (fs.existsSync(log) && fs.statSync(log).size > 1e6) fs.renameSync(log, `${log}.cu`); fs.appendFileSync(log, `${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} ${t}\n`); } catch { /* ổ đĩa đầy thì vẫn chạy tiếp */ } };
  // Cổng nội bộ vừa giữ cho chỉ một bản chạy, vừa nhận lệnh tắt. Máy tắt đột ngột thì cổng tự nhả.
  const server = net.createServer(s => { s.on("error", () => {}); s.on("data", d => { if (String(d) === "tat\n") stop = true; }); s.end(`${state}\n`); });
  const taken = await new Promise(r => { let n = 0; server.on("error", e => (e.code === "EADDRINUSE" && ++n < 10 ? setTimeout(() => server.listen(PORT, "127.0.0.1"), 1000) : r(true))); server.listen(PORT, "127.0.0.1", () => r(false)); }); if (taken) return;
  note("Bắt đầu tự đồng bộ.");
  const alert = t => { note(`CẦN NGƯỜI XEM: ${t}`); popup(t); }, code = new AutoSync({ root: ROOT, branch: sync.BRANCH, dataDir, note, alert });
  const version = async () => { try { return (await (await fetch(`${sync.WEB}/api/health`, { signal: AbortSignal.timeout(12000) })).json()).version || ""; } catch { return ""; } }, data = new DataCopy({ dataDir, version, note }), files = new FileCopy({ dataDir, note });
  code.pull = o => sync.withLock(ROOT, () => sync.pull(o), { waitMs: 2000 });
  code.deploy = o => sync.withLock(ROOT, release => sync.deploy({ ...o, release })); let bad = "";
  while (!stop && !fs.existsSync(path.join(dataDir, OFF)) && fs.existsSync(path.join(dataDir, MOVED))) {
    try { state = await code.step(); await data.step(); await files.step(); bad = ""; } catch (e) { if (e.message !== bad) note(`Lỗi: ${bad = e.message}`); }
    if (hash() !== mine) { note("Phần tự đồng bộ có bản mới, mở lại."); server.close(); launch(); return; }
    for (const end = Date.now() + TICK; Date.now() < end && !stop;) await wait(500);
  }
  note("Đã dừng tự đồng bộ."); server.close();
}

const startFile = () => { const f = startupFile(); return f ? path.join(path.dirname(f), "TaiwanWork-dong-bo.bat") : ""; };
/** Bật nếu máy này đúng là máy Windows đã nhường web và chủ dự án chưa tắt. Gọi bao nhiêu lần cũng chỉ có một bản chạy. */
async function ensure({ force = false } = {}) {
  const { dataDir } = loadConfig(), off = path.join(dataDir, OFF);
  if (process.platform !== "win32" || process.env.CI || !fs.existsSync(path.join(dataDir, MOVED))) return "";
  if (force) fs.rmSync(off, { force: true }); if (fs.existsSync(off)) return "Tự đồng bộ đang tắt. Bật lại: node scripts/tu-dong-bo.js bat";
  const f = startFile(); if (f && fs.existsSync(path.dirname(f))) fs.writeFileSync(f, `@echo off\r\nchcp 65001 >nul\r\n"${process.execPath}" --disable-warning=ExperimentalWarning "${__filename}" nen\r\n`);
  if (await running()) return "Tự đồng bộ đang chạy ngầm.";
  launch(); return "Đã bật tự đồng bộ chạy ngầm.";
}
async function off() {
  const { dataDir } = loadConfig(), f = startFile(); fs.writeFileSync(path.join(dataDir, OFF), "Xóa tệp này hoặc chạy: node scripts/tu-dong-bo.js bat\n"); if (f) fs.rmSync(f, { force: true });
  if (await running()) await new Promise(r => { const s = net.connect(PORT, "127.0.0.1", () => s.end("tat\n")); s.on("data", () => {}); s.once("close", r); s.once("error", r); });
  return "Đã tắt tự đồng bộ. Nếu đang kiểm thử dở thì sẽ dừng sau khi xong lượt đó.";
}
async function status() { const { dataDir } = loadConfig(); let log = ""; try { log = fs.readFileSync(path.join(dataDir, LOG), "utf8").trim().split("\n").slice(-15).join("\n"); } catch { /* chưa có nhật ký */ } return `${(await running()) ? "Tự đồng bộ đang chạy." : "Tự đồng bộ đang không chạy."}\n${log}`; }

if (require.main === module) {
  const cmd = process.argv[2], jobs = { canh: watch, nen: () => ensure(), bat: () => ensure({ force: true }), tat: off, "tinh-trang": status };
  (jobs[cmd] || (async () => "Lệnh có: bat | tat | tinh-trang"))().then(t => t && console.log(t), e => { console.error(e.message); process.exitCode = 1; });
}
module.exports = { AutoSync, DataCopy, FileCopy, copyData, copyFiles, signature, ensure, watch, running, PORT, PAUSE, OFF };
