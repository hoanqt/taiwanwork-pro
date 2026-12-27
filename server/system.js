const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Database } = require("./db");
const { AuditLog } = require("./audit");
const { Settings } = require("./settings");
const { UserService } = require("./users");
const { OrderService } = require("./orders");
const { GroupService } = require("./groups");
const { ZaloService } = require("./zalo/service");
const { ScanService } = require("./scanner");
const { BackupService } = require("./backup");
const { MoveService } = require("./move");
const { OffsiteCopy } = require("./offsite");
const { LeadService } = require("./leads");
const { InsightService } = require("./insight");
const { EuOrderService } = require("./europe/orders");
const { EuFeeService } = require("./europe/fees");
const { EuAgent } = require("./europe/agent");
const { EuIntake } = require("./europe/intake");
const { OrderIntake } = require("./order-intake");
const { FileReader } = require("./europe/reader");
const { Agent } = require("./agent");
const { modelFromEnv } = require("./agent/llm");
const { loadSecretKey } = require("./security");
const { zaloGuard, twoDir } = require("./webs");

/** Mã thiết lập một lần, để người lạ không tạo được Super Admin đầu tiên. */
class SetupCode {
  constructor(dir, needed) {
    this.file = path.join(dir, "MA-THIET-LAP.txt"); this.code = "";
    if (needed) { this.code = crypto.randomInt(0, 1e8).toString().padStart(8, "0"); fs.writeFileSync(this.file, `Mã thiết lập Super Admin đầu tiên: ${this.code}\nMở trang /admin.html và nhập mã này. Mã đổi mỗi lần khởi động và hết hiệu lực sau khi thiết lập.\n`, { mode: 0o600 }); }
    else fs.rmSync(this.file, { force: true });
  }
  check(v) { return !!this.code && v.length === this.code.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(this.code)); }
  done() { this.code = ""; fs.rmSync(this.file, { force: true }); }
}

/** Cài đặt chờ áp dụng: người giữ máy đặt tệp này vào thư mục dữ liệu, web đọc một lần khi khởi động rồi xóa. Đi qua đúng bước kiểm tra như trang Cài đặt. */
function applyPending(file, settings, audit, log) {
  if (!fs.existsSync(file)) return;
  try {
    const patch = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\ufeff/, "")); settings.update(patch);
    audit.write(null, "Đổi cài đặt", Object.keys(patch).join(", ") + " (từ tệp trên máy chủ)");
  } catch (err) { log("Bỏ qua tệp cài đặt chờ:", err.message); }
  fs.rmSync(file, { force: true });
}

/** Ghép các phần của hệ thống. adapter, model và ocr (đọc chữ trong ảnh) có thể thay khi kiểm thử. */
function createSystem(config, { adapter, model, ocr = null, log = console.error, info = log === console.error ? console.log : () => {}, env = process.env, zaloOptions = {} } = {}) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const db = new Database(path.join(config.dataDir, "taiwanwork.sqlite"));
  const secretKey = loadSecretKey(config);
  const audit = new AuditLog(db), settings = new Settings(db);
  applyPending(path.join(config.dataDir, "cai-dat-cho.json"), settings, audit, log);
  const web = config.web, two = web.markets.includes("chau_au"), users = new UserService({ db, audit, markets: web.markets });
  const orders = new OrderService({ db, audit, settings, users });
  const backup = new BackupService({ db, dir: path.join(config.dataDir, "sao-luu") });
  const euOrders = new EuOrderService({ db, audit, settings, users }), euFees = new EuFeeService({ db, audit, users }), euAgent = new EuAgent({ orders: euOrders, fees: euFees, settings });
  const leads = new LeadService({ db, audit, settings, orders, euOrders, users, secretKey, backup });
  const groups = new GroupService({ db, audit, orders, users }), euGroups = new GroupService({ db, audit, orders: euOrders, users, side: "chau_au" });
  if (two) { groups.other = euGroups; euGroups.other = groups; }
  if (!adapter) { const { ZcaAdapter } = require("./zalo/zca-adapter"); adapter = new ZcaAdapter(); }
  const guard = zaloGuard(config.dataDir, web.base ? config.hostDir : twoDir(config.dataDir), web.base ? "web chính" : "web hai tab");
  const zalo = new ZaloService({ db, settings, audit, groups, euGroups: two ? euGroups : null, adapter, secretKey, guard, onLog: log, onInfo: info, ...zaloOptions });
  groups.zalo = euGroups.zalo = zalo;
  const scanner = new ScanService({ db, audit, settings, orders, groups, zalo, onLog: log, onInfo: info });
  scanner.rereadOrders();
  // Hai bên dùng chung một bộ đọc tệp: máy giữ web là điện thoại, đọc hai ảnh cùng lúc thì hết bộ nhớ.
  const reader = new FileReader({ ocr, log }), intake = new OrderIntake({ db, audit, settings, users, orders, reader, dir: path.join(config.dataDir, "tep-dai-loan"), log });
  const euIntake = new EuIntake({ db, audit, settings, users, orders: euOrders, groups: euGroups, zalo, reader, dir: path.join(config.dataDir, "tep-chau-au"), log });
  zalo.onPhoneDone = (actor, job, side) => { try { if (side === "chau_au") euIntake.scan(actor); else scanner.start(actor, { window: "new", trigger: "manual" }); job.message += " Đang đọc các tin này để tìm đơn."; } catch (err) { job.message += ` ${err.message} Bấm Bắt đầu quét để đọc các tin này.`; } };
  if (model === undefined) model = modelFromEnv(env);
  const insight = new InsightService({ db, audit, settings, dir: path.join(config.dataDir, "cau-hoi"), secretKey });
  const agent = new Agent({ orders, db, settings, users, model, maxCallsPerDay: Number(env.AI_MAX_CALLS_PER_DAY) || 500, record: q => insight.record(q), log: e => { if (e.event !== "tra_loi") log("[agent]", JSON.stringify(e)); } });
  agent.enabled = euAgent.enabled = settings.get("agent_enabled");
  const move = new MoveService({ config, audit, env }), offsite = new OffsiteCopy({ config, secretKey, audit });
  const setup = new SetupCode(config.dataDir, !users.hasAnyAdmin());

  // Hai web dùng chung một tài khoản Zalo: web hai tab tự quét lệch 3 phút để không hỏi Zalo dồn dập cùng lúc.
  let timers = [], lastAuto = Date.now() + (web.base ? 3 * 60e3 : 0), lastAutoEu = lastAuto;
  const safe = (name, fn) => { try { fn(); } catch (err) { log(`Việc định kỳ "${name}" lỗi:`, err.message); } };
  const jobs = {
    hourly: () => { safe("đóng đơn hết hạn", () => { orders.closeExpired(); euOrders.closeExpired(); }); safe("xóa khách hết hạn giữ", () => { leads.purge(); leads.forgetCopies(); }); safe("câu hỏi và đề xuất", () => { insight.purge(); insight.suggest(); }); safe("dọn phiên", () => users.purgeSessions()); safe("dọn tin cũ", () => scanner.purgeMessages()); safe("dọn tệp đơn hàng", () => { intake.purge(); euIntake.purge(); }); safe("sao lưu", () => { if (users.hasAnyAdmin()) backup.createIfDue(); }); },
    /** Bản ảnh đơn châu Âu cho khách xem. Chờ web chạy ổn rồi mới làm, vì tệp cũ phải đọc chữ lại để soi phí, số điện thoại. */
    pictures: () => safe("làm ảnh đơn cho khách", () => euIntake.guest.resume()),
    minute: () => {
      const due = last => { const m = settings.get("auto_scan_minutes"); return !!m && Date.now() - last >= m * 60e3 && zalo.connected; };
      safe("tự quét", () => { if (!due(lastAuto) || scanner.live || !groups.active().length) return; lastAuto = Date.now(); scanner.start(null, { window: "new", trigger: "auto" }); });
      // Bên Châu Âu quét sau, khi bên Đài Loan đã xong, để không hỏi Zalo dồn dập cùng lúc.
      safe("tự quét châu Âu", () => { if (!two || !due(lastAutoEu) || scanner.live || euIntake.live || !euGroups.active().length) return; lastAutoEu = Date.now(); euIntake.scan(null); });
    }
  };
  return {
    config, db, audit, settings, users, orders, euOrders, euFees, euAgent, euGroups, euIntake, intake, leads, groups, zalo, scanner, backup, agent, insight, move, offsite, setup, log, jobs,
    startJobs() { jobs.hourly(); timers = [setInterval(jobs.hourly, 3600e3), setInterval(jobs.minute, 60e3)]; if (zalo.hasSavedSession()) zalo.reconnect().catch(() => {}); intake.resume(); euIntake.resume(); if (two) timers.push(setTimeout(jobs.pictures, 30e3), setInterval(jobs.pictures, 3600e3)); },
    async stop() { timers.forEach(clearInterval); if (scanner.live) { scanner.live.cancel = true; await scanner.promise; } await intake.stop(); await euIntake.stop(); zalo.shutdown(); db.close(); }
  };
}

module.exports = { createSystem };
