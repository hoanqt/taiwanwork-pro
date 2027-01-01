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
const { NickOwners } = require("./zalo/owners");
const { BothSides } = require("./both-sides");
const { SideMove } = require("./side-move");
const { AutoPull } = require("./zalo/auto");
const { ScanService } = require("./scanner");
const { BackupService } = require("./backup");
const { MoveService } = require("./move");
const { OffsiteCopy, OffsiteFiles } = require("./offsite");
const { LeadService } = require("./leads");
const { InsightService } = require("./insight");
const { InsightTwo } = require("./insight-two");
const { NumbersService } = require("./numbers");
const { SourceAsks } = require("./source-asks");
const { SearchAll } = require("./search-all");
const { EuOrderService } = require("./europe/orders");
const { EuFeeService } = require("./europe/fees");
const { EuAgent } = require("./europe/agent");
const { EuIntake } = require("./europe/intake");
const { OrderIntake } = require("./order-intake");
const { TextPics } = require("./text-pic");
const { FileReader } = require("./europe/reader");
const { Agent } = require("./agent");
const { Explain } = require("./agent/giai-thich");
const { modelFromEnv } = require("./agent/llm");
const { loadSecretKey } = require("./security");
const { lendHub } = require("./zalo/shared");
const { SourceLock } = require("./source-lock");
const { roleRequest } = require("./role-request");
const { SignIn } = require("./sign-in");
const { Passkeys } = require("./passkey");
const { StaffImport } = require("./staff-import");
const { RequestService } = require("./requests");
const { FeeRates } = require("./fee-rates");
const { splitFast } = require("./fast-flight");
const { applyOwnerOk } = require("./care-routes");
const { TicketService } = require("./tickets");
const { CareService } = require("./care");
const { WorkerService } = require("./workers");
const { GuideService } = require("./prep-guide");
const { PushService } = require("./push");
const { VisitCounter } = require("./visits");
const { fillHealth } = require("./health");
const { OrderHistory } = require("./order-history");
const { TwinLog } = require("./twin-kinds");
const { Clashes } = require("./clashes");
const { PostService } = require("./posts");
const { Finder } = require("./finder");
const { Advise } = require("./advise");
const { PicPrints } = require("./pic-print");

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
function createSystem(config, { adapter, model, ocr = null, log = console.error, info = log === console.error ? console.log : () => {}, env = process.env, zaloOptions = {}, pushSend } = {}) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const db = new Database(path.join(config.dataDir, "taiwanwork.sqlite"));
  const secretKey = loadSecretKey(config);
  const audit = new AuditLog(db), settings = new Settings(db);
  applyPending(path.join(config.dataDir, "cai-dat-cho.json"), settings, audit, log);
  const web = config.web, two = web.markets.includes("chau_au"), users = new UserService({ db, audit, markets: web.markets });
  const signIn = two ? new SignIn({ db, audit, users, secretKey }) : null, passkeys = two ? new Passkeys({ db, audit, users, signIn }) : null, staffImport = two ? new StaffImport({ db, audit, users, signIn }) : null; // chỉ có ở web hai tab
  const lock = new SourceLock({ db, settings, audit, on: two }), orders = new OrderService({ db, audit, settings, users, lock, more: two });
  const backup = new BackupService({ db, dir: path.join(config.dataDir, "sao-luu") });
  const euOrders = new EuOrderService({ db, audit, settings, users, lock }), euFees = new EuFeeService({ db, audit, users });
  if (two) fillHealth({ db, settings, audit });
  const history = two ? new OrderHistory({ db, audit, settings, lock, services: { dai_loan: orders, chau_au: euOrders } }) : null, twinLog = two ? new TwinLog({ db, lock, services: { dai_loan: orders, chau_au: euOrders } }) : null; // lịch sử từng đơn, kết quả xử lý đơn trùng, chỉ có ở web hai tab
  if (history) { history.rebuild(); splitFast({ db, settings, audit, history }); applyOwnerOk({ db, settings, audit, log: info }); }
  const asks = two ? new RequestService({ db, audit, users, lock, orders: { dai_loan: orders, chau_au: euOrders }, secretKey }) : null; // yêu cầu phối hợp, chỉ có ở web hai tab
  const feeRates = two ? new FeeRates({ db, audit, services: { dai_loan: orders, chau_au: euOrders } }) : null; // bảng phí báo cho khách, chỉ có ở web hai tab
  const leads = new LeadService({ db, audit, settings, orders, euOrders, users, secretKey, backup, lock, two });
  const tickets = two ? new TicketService({ db, audit, settings, orders: { dai_loan: orders, chau_au: euOrders }, users, secretKey, backup, lock, leads }) : null, visits = two ? new VisitCounter({ db, services: { dai_loan: orders, chau_au: euOrders } }) : null; // phiếu hỗ trợ, phản ánh; đếm lượt xem không ghi ai
  const care = two ? new CareService({ db, audit, settings, users, leads, tickets, asks, secretKey, backup }) : null, push = two ? new PushService({ db, settings, users, secretKey, log, ...(pushSend ? { send: pushSend } : {}) }) : null; // việc hôm nay, báo về điện thoại
  const workers = two ? new WorkerService({ db, audit, settings, orders: { dai_loan: orders, chau_au: euOrders }, users, leads, tickets, secretKey, backup, lock }) : null, guide = two ? new GuideService({ settings, audit }) : null; // hồ sơ người lao động, trang hướng dẫn chuẩn bị đi
  const numbers = two ? new NumbersService({ db, audit, users, lock, services: { dai_loan: orders, chau_au: euOrders }, leads, tickets, workers }) : null, sourceAsks = two ? new SourceAsks({ db, audit, lock, secretKey }) : null, searchAll = two ? new SearchAll({ db, orders, euOrders, leads, workers, tickets, users, lock }) : null; // số liệu, hỏi lại nơi gửi đơn, tìm tất cả
  if (two) { leads.linked = [care, tickets, workers]; leads.files = care.workers = tickets.workers = workers; workers.care = care; workers.push = push; for (const x of [leads, tickets, asks, care, workers]) x.tell = (...a) => push.tell(...a); }
  const groups = new GroupService({ db, audit, orders, users }), euGroups = new GroupService({ db, audit, orders: euOrders, users, side: "chau_au" });
  if (two) { groups.other = euGroups; euGroups.other = groups; }
  if (!adapter) { const { ZcaAdapter } = require("./zalo/zca-adapter"); adapter = new ZcaAdapter(); }
  fs.rmSync(path.join(config.dataDir, "zalo-dang-noi.txt"), { force: true }); // dấu của bản mỗi web nối một Zalo riêng, nay không dùng
  const zalo = new ZaloService({ db, settings, audit, groups, euGroups: two ? euGroups : null, adapter, secretKey, webName: web.name.toLowerCase(), oldExcel: two, onLog: log, onInfo: info, ...zaloOptions });
  groups.zalo = euGroups.zalo = zalo;
  const nickOwners = two ? new NickOwners({ db, audit, users, lock, groups: { dai_loan: groups, chau_au: euGroups }, zalo, log }) : null; zalo.owners = groups.owners = euGroups.owners = nickOwners; // nick của cán bộ nào, chỉ có ở web hai tab
  // Hai bên dùng chung một bộ đọc tệp: máy giữ web là điện thoại, đọc hai ảnh cùng lúc thì hết bộ nhớ.
  const reader = new FileReader({ ocr, log, more: two }), intake = new OrderIntake({ db, audit, settings, users, orders, reader, dir: path.join(config.dataDir, "tep-dai-loan"), log });
  const textPics = two ? new TextPics({ db, orders, files: intake, log }) : null; // ảnh chụp tin chữ của đơn Đài Loan, chỉ có ở web hai tab
  const scanner = new ScanService({ db, audit, settings, orders, groups, zalo, intake, onLog: log, onInfo: info });
  scanner.rereadOrders(); groups.twins = () => [...orders.waitingTwins(), ...scanner.waitingTwins()].map(x => x.group_id);
  const euIntake = new EuIntake({ db, audit, settings, users, orders: euOrders, groups: euGroups, zalo, reader, dir: path.join(config.dataDir, "tep-chau-au"), log });
  if (two) scanner.tell = euIntake.tell = (...a) => push.tell(...a); // có đơn giống đơn đang đăng: báo người phụ trách nhóm vào chọn
  const clashes = two ? new Clashes({ db, audit, lock, history, services: { dai_loan: orders, chau_au: euOrders } }) : null; if (clashes) { clashes.join("dai_loan", intake); clashes.join("chau_au", euIntake); } // căn cứ từng ô, chỗ lệch giữa chữ và ảnh
  const bothSides = two ? new BothSides({ lock, orders: { dai_loan: orders, chau_au: euOrders }, files: { dai_loan: intake, chau_au: euIntake }, twinItems: { dai_loan: () => scanner.waitingTwins() } }) : null; // cán bộ bên này sang bên kia đăng đơn của mình
  const sideMove = two ? new SideMove({ db, audit, users, lock, orders, euOrders, intake, euIntake, log }) : null; // chuyển đơn nước khác từ tab Đài Loan sang bên Châu Âu
  const posts = two ? new PostService({ audit, settings, lock, clashes, services: { dai_loan: orders, chau_au: euOrders } }) : null; // bài đăng, ảnh giới thiệu đơn, kho mẫu: chỉ có ở web hai tab
  const prints = two ? new PicPrints({ db, sides: { dai_loan: intake, chau_au: euIntake }, log }) : null; // nhận ra ảnh đơn đã có mà không cần đọc chữ, chỉ có ở web hai tab
  const finder = two ? new Finder({ prints, reader, lock, users, audit, sides: { dai_loan: { orders, files: intake }, chau_au: { orders: euOrders, files: euIntake } }, euOn: () => settings.get("eu_enabled") !== false, textOf: ids => textPics.textOf(ids), log }) : null; // tìm đơn bằng chữ, ảnh, tệp dán vào, chỉ có ở web hai tab
  const advise = finder ? new Advise({ finder, settings, lock, sides: { dai_loan: { orders }, chau_au: { orders: euOrders } } }) : null; // gõ điều khách nói ra đơn hợp, soạn tin gửi khách
  zalo.onPhoneDone = (actor, job, side) => { try { if (side === "chau_au") euIntake.scan(actor); else scanner.start(actor, { window: "new", trigger: "manual" }); job.message += " Đang đọc các tin này để tìm đơn."; } catch (err) { job.message += ` ${err.message} Bấm Lấy đơn ngay để đọc các tin này.`; } };
  if (model === undefined) model = modelFromEnv(env);
  const Insight = two ? InsightTwo : InsightService, insight = new Insight({ db, audit, settings, dir: path.join(config.dataDir, "cau-hoi"), secretKey, ...(two ? { history, services: { dai_loan: orders, chau_au: euOrders } } : {}) }); // web hai tab thêm bên Châu Âu, điểm tuần, lộ trình tháng
  const plain = two ? require("./agent/cau-noi") : null, explain = two ? new Explain({ guide, settings, base: web.base }) : null, say = e => { if (e.event !== "tra_loi") log("[agent]", JSON.stringify(e)); };
  const euAgent = new EuAgent({ orders: euOrders, fees: euFees, settings, plain, explain, record: two ? q => insight.record(q) : null, log: say });
  const agent = new Agent({ orders, db, settings, users, model, maxCallsPerDay: Number(env.AI_MAX_CALLS_PER_DAY) || 500, record: q => insight.record(q), plain, explain, log: say });
  // Trợ lý làm bài bộ đề hằng tuần: cùng luật, cùng đơn, nhưng không gọi AI và không ghi vào Khách hỏi gì.
  if (two) insight.agents = () => ({ dai_loan: new Agent({ orders, db, settings, users, plain, explain }), chau_au: new EuAgent({ orders: euOrders, fees: euFees, settings, plain, explain }) });
  agent.enabled = euAgent.enabled = settings.get("agent_enabled");
  const move = new MoveService({ config, audit, env }), offsite = new OffsiteCopy({ config, secretKey, audit }), offsiteFiles = two ? new OffsiteFiles({ config, db, secretKey, audit }) : null;
  const setup = new SetupCode(config.dataDir, !users.hasAnyAdmin());

  // Hai web dùng chung các nick Zalo: web hai tab vét tin lệch 3 phút để không hỏi Zalo dồn dập cùng lúc.
  const auto = new AutoPull({ settings, zalo, log, delay: web.base ? 3 * 60e3 : 0, sides: [
    { side: "dai_loan", busy: () => !!scanner.live, has: () => groups.active().length > 0, read: () => { scanner.start(null, { trigger: "auto", fetch: false }); return scanner.promise; }, sweep: () => { scanner.start(null, { trigger: "auto" }); return scanner.promise; } },
    ...(two ? [{ side: "chau_au", busy: () => !!euIntake.live, has: () => euGroups.active().length > 0, read: () => { euIntake.scan(null, { trigger: "auto", fetch: false }); return euIntake.promise; }, sweep: () => { euIntake.scan(null, { trigger: "auto" }); return euIntake.promise; } }] : [])
  ] });
  let timers = [];
  const safe = (name, fn) => { try { fn(); } catch (err) { log(`Việc định kỳ "${name}" lỗi:`, err.message); } };
  const askedRoles = roleRequest({ db, users, log: info });
  const jobs = {
    hourly: () => { safe("đóng đơn hết hạn", () => { orders.closeExpired(); euOrders.closeExpired(); }); safe("xóa khách hết hạn giữ", () => { leads.purge(); if (two) { workers.purge(); tickets.purge(); care.purge(); } for (const x of [leads, workers, tickets, care]) if (x) x.forgetCopies(); if (two) push.sweep(); }); if (visits) safe("dọn số đếm cũ", () => visits.purge()); safe("câu hỏi và đề xuất", () => { insight.purge(); insight.suggest(); }); safe("dọn phiên", () => { users.purgeSessions(); if (signIn) signIn.purge(); }); safe("dọn tin cũ", () => scanner.purgeMessages()); safe("dọn tệp đơn hàng", () => { intake.purge(); euIntake.purge(); }); safe("sao lưu", () => { if (users.hasAnyAdmin()) backup.createIfDue(); }); safe("dọn tệp dữ liệu hỏng đã cất", () => backup.dropBroken()); },
    /** Bản ảnh đơn cho khách xem, cả hai bên. Chờ web chạy ổn rồi mới làm, vì tệp cũ phải đọc chữ lại để soi phí, số điện thoại. */
    pictures: () => safe("làm ảnh đơn cho khách", () => { intake.guest.resume(); if (two) { euIntake.guest.resume(); orders.onNew = () => textPics.poke(); textPics.sweep(); prints.ready = true; prints.sweep(); } }),
    minute: () => { safe("tự lấy đơn", () => auto.tick()); if (two) { if (orders.onNew) safe("chụp tin chữ", () => textPics.sweep()); if (prints.ready) safe("vân tay ảnh", () => prints.sweep()); safe("hạ vai trò theo yêu cầu", askedRoles); nickOwners.follow(); safe("nhắc việc", () => { leads.remind(); tickets.remind(); care.remind(); workers.remind(); }); } }
  };
  return {
    config, db, audit, settings, users, signIn, passkeys, staffImport, lock, asks, feeRates, history, twinLog, clashes, finder, advise, prints, textPics, orders, euOrders, euFees, euAgent, euGroups, euIntake, intake, leads, tickets, care, workers, guide, push, numbers, sourceAsks, searchAll, visits, posts, bothSides, sideMove, groups, zalo, nickOwners, auto, scanner, backup, agent, insight, move, offsite, offsiteFiles, setup, log, jobs,
    /** Nối với web kia qua đường nội bộ. Web chính giữ mọi nick Zalo cho cả hai web dùng. */
    link(wire) { if (web.base) zalo.share(wire); else lendHub(zalo.hub, wire); users.serve(wire); },
    startJobs() { jobs.hourly(); timers = [setInterval(jobs.hourly, 3600e3), setInterval(jobs.minute, 60e3)]; auto.start(); zalo.start().catch(err => log("Nối Zalo lỗi:", err.message)); intake.resume(); euIntake.resume(); timers.push(setTimeout(jobs.pictures, 30e3), setInterval(jobs.pictures, 3600e3)); },
    // Dừng bộ đọc ảnh trước, rồi mới chờ lần lấy đơn đang chạy: đọc một ảnh có khi mất nửa phút.
    async stop() { timers.forEach(clearInterval); auto.stop(); intake.closed = euIntake.closed = true; const looking = finder && finder.stop(), marking = prints && prints.stop(), drawing = textPics && textPics.stop(); if (scanner.live) scanner.live.cancel = true; await intake.stop(); await scanner.promise; await euIntake.stop(); await looking; await drawing; await marking; zalo.shutdown(); db.close(); }
  };
}

module.exports = { createSystem };
