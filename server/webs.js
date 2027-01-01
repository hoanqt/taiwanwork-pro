/**
 * Hai web tách hẳn (chủ dự án chọn ngày 26/12/2026): mỗi web một thư mục giao diện, một kho dữ liệu, một tiến trình.
 *   chinh    link chính "/", thư mục public/, chỉ đơn Đài Loan, dữ liệu data/
 *   hai-ben  link "/hai-ben", thư mục public-hai-ben/, tab Đài Loan và Châu Âu, dữ liệu data/hai-ben/
 * Hai web dùng chung các nick Zalo do web chính giữ (zalo/shared.js) và nói chuyện qua một đường nối nội bộ (wire.js); nhóm đang dùng, tin và đơn vẫn của riêng từng web.
 * Web chính mở web hai tab như một chương trình con và chuyển mọi yêu cầu /hai-ben sang đó. Web hai tab hỏng, tắt hay đang khởi động lại thì web chính vẫn chạy.
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const { Database } = require("./db");
const { BackupService } = require("./backup");
const { Wire } = require("./wire");
const { AuditLog } = require("./audit");

const ACTOR = { id: null, name: "Web tự làm" };
const DB = "taiwanwork.sqlite", FILES = ["tep-dai-loan", "tep-chau-au"];
const twoDir = dataDir => path.join(dataDir, "hai-ben");

/**
 * Tạo dữ liệu cho web hai tab, chỉ làm một lần. Máy vừa thay thì lấy lại từ bản sao lưu của chính web đó; chưa từng có thì chép từ web chính
 * đơn hàng, tài khoản kèm mật khẩu, nhóm Zalo và cài đặt. Không chép khách để lại số, phiên đăng nhập, phiên Zalo, tin Zalo, câu hỏi và số lượt xem.
 */
function prepareTwo(dataDir) {
  const dir = twoDir(dataDir), file = path.join(dir, DB); if (fs.existsSync(file)) return "co-san";
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Chung một khóa bí mật để bản sao lưu của cả hai web mở được bằng khóa đang giữ trên máy tính.
  const key = path.join(dataDir, "secret.key"); if (fs.existsSync(key)) fs.copyFileSync(key, path.join(dir, "secret.key"));
  const kept = new BackupService({ db: null, dir: path.join(dir, "sao-luu") }), last = kept.list()[0];
  if (last) { fs.copyFileSync(kept.path(last.name), `${file}.moi`); fs.renameSync(`${file}.moi`, file); return "tu-ban-sao"; }
  // Bản nháp còn thông tin khách nên để ngay trong thư mục dữ liệu, và dọn cả bản nháp của lần trước bị tắt ngang.
  const tmp = path.join(dir, "dang-tach"), clean = () => fs.rmSync(tmp, { recursive: true, force: true }), copy = path.join(tmp, "a.sqlite"), q = f => f.replace(/'/g, "''");
  clean(); fs.mkdirSync(tmp, { mode: 0o700 });
  try {
    let db = new Database(path.join(dataDir, DB)); db.raw.exec(`VACUUM INTO '${q(copy)}'`); db.close();
    db = new Database(copy);
    for (const t of ["sessions", "applications", "lead_events", "leads", "agent_questions", "daily_counts", "suggestions", "zalo_messages", "eu_messages"]) db.run(`DELETE FROM ${t}`);
    db.run("DELETE FROM settings WHERE key LIKE 'zalo_%'");
    fs.rmSync(`${file}.moi`, { force: true }); db.raw.exec(`VACUUM INTO '${q(`${file}.moi`)}'`); db.close();
  } finally { clean(); }
  for (const f of FILES) if (fs.existsSync(path.join(dataDir, f))) fs.cpSync(path.join(dataDir, f), path.join(dir, f), { recursive: true });
  fs.renameSync(`${file}.moi`, file); return "tu-web-chinh";
}

/**
 * Tệp dữ liệu của web hai tab bị hỏng thì cất sang bên rồi lấy bản sao lưu mới nhất còn đọc được. Chỉ gọi khi web hai tab đã mở mà chết liên tiếp, chỉ làm khi
 * tệp hỏng thật và có bản sao lưu. Trả về tên bản đã lấy, không phải làm gì thì trả về "".
 */
function healTwo(dataDir) {
  const dir = twoDir(dataDir), file = path.join(dir, DB); if (!fs.existsSync(file) || !BackupService.broken(file)) return "";
  const kept = new BackupService({ db: null, dir: path.join(dir, "sao-luu") }), good = kept.list().find(b => { try { BackupService.verify(kept.path(b.name)); return true; } catch { return false; } }); if (!good) return "";
  fs.copyFileSync(kept.path(good.name), `${file}.moi`); const aside = BackupService.setAside(file); fs.renameSync(`${file}.moi`, file);
  const db = new Database(file); try { new AuditLog(db).write(ACTOR, "Dữ liệu bị hỏng, tự lấy lại từ bản sao lưu", `${good.name}, tệp hỏng cất ở ${aside}`); } finally { db.close(); } return good.name;
}

/** Trang báo khi web hai tab chưa trả lời. Tự thử lại nên khách không phải bấm gì. */
const RESTING = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="10"><title>Web đang mở lại</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#072830;color:#fff;font:17px/1.55 system-ui,sans-serif}main{max-width:22em}h1{font-size:24px;margin:0 0 8px}p{margin:0 0 22px;color:#c3dde1}a{display:inline-block;padding:13px 26px;border-radius:13px;background:#b45309;color:#fff;font-weight:700;text-decoration:none}</style></head><body><main><h1>Web đang mở lại</h1><p>Thường mất chưa tới một phút, trang này tự thử lại.</p><a href="/">Xem đơn đi Đài Loan</a></main></body></html>`;
function resting(req, res) {
  if (res.headersSent) return res.destroy();
  const api = /\/api\//.test(req.originalUrl || req.url); res.writeHead(503, { "Content-Type": `${api ? "application/json" : "text/html"}; charset=utf-8`, "Cache-Control": "no-store", "Retry-After": "10" });
  res.end(api ? JSON.stringify({ error: "Web đang mở lại, anh/chị thử lại sau ít phút.", code: "RESTING" }) : RESTING);
}
const HOP = ["connection", "keep-alive", "proxy-connection", "transfer-encoding", "te", "trailer", "upgrade"];
const plain = h => Object.fromEntries(Object.entries(h).filter(([k]) => !HOP.includes(k)));
/** Chuyển nguyên yêu cầu sang web kia. Địa chỉ của khách đi kèm để giới hạn số lần bấm vẫn tính theo từng người. */
function forward(port) {
  return (req, res) => {
    const far = req.headers["x-forwarded-for"], near = req.socket.remoteAddress;
    const out = http.request({ host: "127.0.0.1", port, agent: false, method: req.method, path: req.originalUrl || req.url, headers: { ...plain(req.headers), ...(req.headers["transfer-encoding"] ? { "transfer-encoding": "chunked" } : {}), "x-forwarded-for": far ? `${far}, ${near}` : near, "x-forwarded-proto": req.headers["x-forwarded-proto"] || "http" } }, r => { res.writeHead(r.statusCode, plain(r.headers)); r.pipe(res); r.on("error", () => res.destroy()); });
    out.on("error", () => resting(req, res)); res.on("close", () => out.destroy()); req.pipe(out);
  };
}

/** Web chính giữ web hai tab luôn chạy. Chết thì chờ một lát rồi mở lại, không đụng tới web chính. wire: đường nối nội bộ giữa hai web. */
class OtherWeb {
  constructor({ config, ready = () => true, log = console.error, info = console.log, waits = [2, 5, 15, 60], every = 5000 }) {
    Object.assign(this, { config, ready, log, info, waits, every }); this.child = null; this.port = 0; this.fails = 0; this.stopping = false; this.timer = null; this.pass = null;
    this.wire = new Wire(m => this.send({ wire: m }));
    this.handle = (req, res) => (this.pass ? this.pass(req, res) : resting(req, res));
  }
  get running() { return !!this.pass; }
  /** Web chính chưa có Super Admin thì chưa có gì để chép: chờ thiết lập xong. */
  start() {
    clearTimeout(this.timer); if (this.stopping || this.child) return;
    const later = ms => { this.timer = setTimeout(() => this.start(), ms); if (this.timer.unref) this.timer.unref(); };
    if (!this.ready()) return later(this.every);
    if (this.fails > 1) { try { const from = healTwo(this.config.dataDir); if (from) this.log(`Dữ liệu web hai tab bị hỏng, đã tự lấy lại từ bản sao lưu ${from}.`); } catch (err) { this.log("Chưa tự khôi phục được dữ liệu web hai tab:", err.message); } }
    try { const how = prepareTwo(this.config.dataDir); if (how !== "co-san") this.info(`Đã tạo dữ liệu riêng cho web hai tab (${how}).`); }
    catch (err) { this.log("Chưa tạo được dữ liệu cho web hai tab, sẽ thử lại:", err.message); return later(60e3); }
    const began = Date.now(), env = { ...process.env, WEB: "hai-ben", PORT: "0", HOST: "127.0.0.1", DATA_DIR: twoDir(this.config.dataDir), HOST_DATA_DIR: this.config.dataDir };
    const child = this.child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.join(__dirname, "index.js"), "hai-ben"], { cwd: this.config.root, env, windowsHide: true, stdio: ["ignore", "inherit", "inherit", "ipc"] });
    child.on("message", m => { if (m && m.port) { this.port = m.port; this.pass = forward(m.port); this.info("Web hai tab đang chạy ở /hai-ben"); } else if (m && m.wire) this.wire.handle(m.wire); });
    child.on("error", err => this.log("Không mở được web hai tab:", err.message));
    child.once("close", code => {
      this.child = this.pass = null; this.wire.drop(); if (this.stopping) return;
      this.fails = Date.now() - began > 10 * 60e3 ? 0 : this.fails; const wait = this.waits[Math.min(this.fails++, this.waits.length - 1)];
      this.log(`Web hai tab đã dừng (mã ${code}), mở lại sau ${wait} giây. Web chính vẫn chạy.`); later(wait * 1000);
    });
  }
  /** Trả về false khi web hai tab không chạy. */
  send(m) { const on = !!this.child && this.child.connected; if (on) this.child.send(m); return on; }
  async stop() {
    this.stopping = true; clearTimeout(this.timer); this.pass = null; const c = this.child; if (!c) return;
    const end = new Promise(r => c.once("close", r)); this.send("dung"); const t = setTimeout(() => c.kill("SIGKILL"), 7000); await end; clearTimeout(t);
  }
}

module.exports = { OtherWeb, prepareTwo, healTwo, twoDir, forward, resting };
