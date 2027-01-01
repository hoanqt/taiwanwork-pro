const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const express = require("express");
const { AppError } = require("./errors");
const { PERMISSIONS, MARKETS, can, canIn, seesAll, inMarket, visits: goesTo, serves } = require("./permissions");
const { WEBS } = require("./config");
const { resting } = require("./webs");
const { REGIONS, INDUSTRIES, GENDERS } = require("./constants");
const { REQUIRED_CHOICES, hotlines, companyInfo } = require("./settings");
const { approvedTopics } = require("./agent/knowledge");
const { RateLimiter } = require("./security");
const { eachOrder, bulkEdit } = require("./order-list");
const { SAME, DuplicateService, duplicateRoutes } = require("./duplicates");
const { requestRoutes } = require("./requests");
const { careRoutes } = require("./care-routes");
const { workerRoutes } = require("./worker-routes");
const { improveRoutes } = require("./improve-routes");
const { guidePage } = require("./prep-guide");
const { postRoutes } = require("./posts");
const { feeRateRoutes } = require("./fee-rates");
const { proofRoutes } = require("./clashes");
const { finderRoutes } = require("./finder");
const { adviseRoutes } = require("./advise");
const { machineName } = require("./sign-in");
const { INFO_GAPS } = require("./order-standard");
const { WINDOWS } = require("./scanner");
const { scansToXlsx, leadsToXlsx } = require("./export");
const { compress, compressedFiles } = require("./compress");
const { orderPage } = require("./order-page");
const { sitemap, listPage } = require("./all-orders");
const { euPage, HAI_BEN } = require("./europe/page");
const { payText, ageText, placeText } = require("./europe/orders");
const EU = require("./europe/constants");
const { missingTopics, companyTopics } = require("./agent");
const { machineInfo, supportLog } = require("./machine");
const { template: staffTemplate } = require("./staff-import");

const page = (v, max = 100000) => Math.min(max, Math.max(1, parseInt(v, 10) || 1));
/** Dòng tóm tắt khi gửi đường dẫn đơn châu Âu qua Zalo, Facebook. */
const euLine = o => `${[o.status === "closed" ? o.closed_as : "", payText(o) && `Lương ${payText(o)}`, o.total_slots && `tuyển ${o.total_slots} người`, ageText(o), `làm tại ${placeText(o) || "châu Âu"}`].filter(Boolean).join(", ")}.`;
const str = v => (typeof v === "string" ? v : "");

/**
 * Mỗi đường dẫn BẮT BUỘC khai báo quyền: "public", "auth" (đã đăng nhập) hoặc tên quyền trong permissions.js.
 * Đường dẫn /admin/ còn thuộc một bên: mặc định là bên Đài Loan, /admin/eu/ là bên Châu Âu, cán bộ bên kia gọi vào thì bị từ chối.
 * Phần dùng chung khai báo side: "both" và phải tự lọc theo sidesOf(người dùng).
 * Thiếu hoặc sai khai báo thì máy chủ không khởi động.
 *
 * Một chương trình phục vụ một web (config.web, xem webs.js). Web chính không có bên Châu Âu nên đường dẫn của bên đó không tồn tại ở đây.
 * other: web hai tab đang chạy riêng ({ handle, running }), web chính chỉ chuyển yêu cầu /hai-ben sang đó. wire: đường nối nội bộ với web kia, xem wire.js.
 */
function createApp(s, { other = null, wire = null } = {}) {
  const { config, users, signIn, passkeys, staffImport, orders, euOrders, euFees, euAgent, euGroups, euIntake, intake, leads, tickets, care, workers, guide, push, numbers, sourceAsks, searchAll, visits, posts, lock, bothSides: across, sideMove, asks, feeRates, history, clashes, finder, advise, groups, zalo, nickOwners, auto, scanner, settings, audit, backup, agent, insight, move, offsite, offsiteFiles, setup } = s;
  const web = config.web, two = web.markets.length > 1, sidesOf = u => users.sidesOf(u);
  const newApp = () => { const a = express(); a.disable("x-powered-by"); a.set("trust proxy", "loopback, linklocal, uniquelocal"); return a; }, app = newApp();
  const routes = [];
  app.locals.routes = routes;
  if (!web.base) app.use((req, res, next) => (new RegExp(`^${WEBS["hai-ben"].base}(?=[/?]|$)`, "i").test(req.url) ? (other ? other.handle : resting)(req, res) : next()));

  // Tính theo địa chỉ mạng: cả văn phòng, hay nhiều khách dùng 4G, có thể chung một địa chỉ nên không đặt quá thấp.
  const limits = {
    chat: new RateLimiter({ max: 150, windowMs: 60e3 }), staffChat: new RateLimiter({ max: 60, windowMs: 60e3 }), files: new RateLimiter({ max: 120, windowMs: 10 * 60e3 }), contact: new RateLimiter({ max: 150, windowMs: 10 * 60e3 }),
    lead: new RateLimiter({ max: 40, windowMs: 60 * 60e3 }), leadPhone: new RateLimiter({ max: 6, windowMs: 24 * 60 * 60e3 }), leadAll: new RateLimiter({ max: 400, windowMs: 60 * 60e3 }),
    apply: new RateLimiter({ max: 20, windowMs: 60 * 60e3 }), setup: new RateLimiter({ max: 10, windowMs: 15 * 60e3 }), move: new RateLimiter({ max: 20, windowMs: 15 * 60e3 }), screen: new RateLimiter({ max: 12, windowMs: 15 * 60e3 }), pasted: new RateLimiter({ max: 10, windowMs: 15 * 60e3 }), claude: new RateLimiter({ max: 20, windowMs: 15 * 60e3 }), activate: new RateLimiter({ max: 30, windowMs: 15 * 60e3 }), passkey: new RateLimiter({ max: 60, windowMs: 15 * 60e3 }), staffFile: new RateLimiter({ max: 30, windowMs: 15 * 60e3 }),
    // Khách dán chữ, dán ảnh để tìm đơn: đọc một ảnh tốn sức máy giữ web nên giới hạn theo người và theo cả web.
    find: new RateLimiter({ max: 60, windowMs: 10 * 60e3 }), offsiteFiles: new RateLimiter({ max: 900, windowMs: 15 * 60e3 }), fileOpen: new RateLimiter({ max: 30, windowMs: 15 * 60e3 }), exam: new RateLimiter({ max: 6, windowMs: 60 * 60e3 }), findAll: new RateLimiter({ max: 90, windowMs: 60e3 }), file: new RateLimiter({ max: 200, windowMs: 10 * 60e3 }), fileAsk: new RateLimiter({ max: 10, windowMs: 60 * 60e3 }), pushTest: new RateLimiter({ max: 10, windowMs: 10 * 60e3 }), counts: new RateLimiter({ max: 240, windowMs: 10 * 60e3 }), complaint: new RateLimiter({ max: 6, windowMs: 60 * 60e3 }), complaintAll: new RateLimiter({ max: 60, windowMs: 60 * 60e3 }), findPic: new RateLimiter({ max: 8, windowMs: 10 * 60e3 }), findPicAll: new RateLimiter({ max: 60, windowMs: 60 * 60e3 }), staffFind: new RateLimiter({ max: 200, windowMs: 10 * 60e3 })
  };
  const limit = (name, key) => { const l = limits[name]; if (l.blocked(key)) throw new AppError(429, "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.", "RATE_LIMIT"); l.hit(key); };

  app.use((req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin", "Permissions-Policy": "camera=(), geolocation=(), microphone=(self)" });
    if (req.secure) res.set("Strict-Transport-Security", "max-age=15552000");
    next();
  });

  /** Đếm theo từng đơn, chỉ web hai tab (visits.js). Con số chỉ gắn với đơn đang hiện với khách, không ghi ai. */
  const tally = (side, key, id) => { if (two) try { const n = Number(id) || 0; visits.add(side, n && visits._shown(side, n) ? `${key}:${n}` : key); } catch (err) { s.log("Bộ đếm lỗi:", err.message); } };
  /** Đếm số lượt theo ngày. Đếm hỏng thì thôi, không được làm hỏng việc của khách. */
  const hit = name => { try { insight.hit(name); } catch (err) { s.log("Bộ đếm lỗi:", err.message); } };
  const ROBOT = /bot|crawl|spider|preview|curl|wget|headless|facebookexternalhit|node|python/i;
  const opened = req => { const ua = String(req.headers["user-agent"] || ""); if (ua && !ROBOT.test(ua)) hit("visit"); };

  app.use(compress);

  const api = express.Router();
  app.use("/api", (req, res, next) => {
    const origin = req.headers.origin;
    res.set("Cache-Control", "no-store"); res.vary("Origin");
    if (origin && config.allowedOrigins.includes(origin)) {
      res.set({ "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE", "Access-Control-Max-Age": "600", "Access-Control-Expose-Headers": "Content-Disposition" });
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  }, express.json({ limit: "300kb" }), api);

  const readUser = req => {
    const h = req.headers.authorization || "";
    req.token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
    const u = req.token ? users.authenticate(req.token) : null;
    return u ? { ...u, ip: req.ip } : null;
  };

  function route(method, url, access, handler, { beforePasswordChange = false, body = null, side = url.startsWith("/admin/eu/") ? "chau_au" : url.startsWith("/admin/") ? "dai_loan" : "both" } = {}) {
    // access là một danh sách thì có một trong các quyền đó là được. Phần xử lý phải tự hỏi lại người này làm được tới đâu.
    const also = Array.isArray(access) ? access.slice(1) : []; if (Array.isArray(access)) [access] = access;
    if ((access !== "public" && access !== "auth" && !PERMISSIONS[access]) || also.some(p => !PERMISSIONS[p])) throw new Error(`Đường dẫn ${method} ${url} chưa khai báo quyền hợp lệ`);
    if (side !== "both" && !MARKETS[side]) throw new Error(`Đường dẫn ${method} ${url} khai báo sai bên`);
    if (side !== "both" && !web.markets.includes(side)) return;
    routes.push({ method, url: "/api" + url, access, side, ...(also.length ? { also } : {}) });
    const path = side === "both" ? "" : url.slice(side === "chau_au" ? "/admin/eu".length : "/admin".length), open = !!path && !!across && across.opens(method, path);
    const guard = (req, _res, next) => {
      req.user = readUser(req);
      if (access === "public") return next();
      if (!req.user) return next(new AppError(401, "Bạn chưa đăng nhập hoặc phiên đã hết hạn.", "UNAUTHENTICATED"));
      if (req.user.must_change_password && !beforePasswordChange) return next(new AppError(403, "Bạn cần đổi mật khẩu trước khi tiếp tục.", "MUST_CHANGE_PASSWORD"));
      if (access !== "auth" && ![access, ...also].some(p => canIn(two, req.user, p))) return next(new AppError(403, two ? "Tài khoản của bạn không có quyền này." : "Vai trò của bạn không có quyền này.", "FORBIDDEN"));
      if (side !== "both" && !inMarket(req.user, side)) {
        // Cán bộ bên kia sang đăng đơn của mình: chỉ các đường dẫn trong both-sides.js, chỉ với đơn của chính mình, và hỏi lại quyền theo phần việc ở bên này.
        if (!open || !goesTo(req.user, side)) return next(new AppError(403, `Phần này của bên ${MARKETS[side]}, tài khoản của bạn không xem được.`, "OTHER_SIDE"));
        req.user = { ...req.user, visiting: true };
        if (![access, ...also].some(p => can(req.user, p))) return next(new AppError(403, `Việc này ở bên ${MARKETS[side]} do cán bộ bên đó làm.`, "OTHER_SIDE"));
        try { across.check(req.user, side, method, path, req); } catch (err) { return next(err); }
      }
      next();
    };
    // Mọi việc của một yêu cầu chạy thay mặt đúng người đang đăng nhập, để phần khóa nguồn đơn biết che gì. Bị khóa nguồn từ chối thì ghi nhật ký.
    const run = async (req, res, next) => {
      try { const out = await lock.as(req.user, () => handler(req, res)); if (out !== undefined && !res.headersSent) res.json(out); }
      catch (err) { if (err.denied) lock.tell(req.user, err.code === "SOURCE_LOCKED" ? "Bị từ chối xem nguồn đơn" : "Bị từ chối sửa đơn của người khác", err.denied.target, err.denied.side); next(err); }
    };
    api[method.toLowerCase()](url, guard, ...(body ? [body] : []), run);
  }

  // ===== Trang công khai =====
  // Để kiểm tra từ xa không cần đăng nhập: bản nào đang chạy, Zalo có đang nối không. Không thêm thông tin tài khoản hay dữ liệu vào đây.
  route("GET", "/health", "public", () => ({ ok: true, version: config.version, zalo: zalo.connected, ...(other ? { hai_ben: other.running } : {}) }));
  // Dấu của giao diện đang chạy. App đã cài so với dấu ghi sẵn trong trang (data-web) để biết khi nào cần tải lại, xem public/install.js.
  route("GET", "/public/app", "public", () => ({ web: webStamp() }));
  /** Chỉ web hai tab: khung gửi phản ánh và nút mở camera, đang tắt thì khách không thấy. */
  const guestExtras = c => (two ? { complaint: tickets.formInfo(), camera: c.flyer_camera === true } : {});
  const publicMeta = () => { const c = settings.all(); return { site_name: c.site_name, regions: REGIONS, industries: INDUSTRIES, ntd_to_vnd: c.ntd_to_vnd, hotlines: hotlines(c), has_hotline: hotlines(c).length > 0, hotline_name: c.hotline_name, agent_enabled: c.agent_enabled, save_questions: c.save_questions, company: companyInfo(c), lead_form: leads.formInfo(), ...guestExtras(c) }; };
  route("GET", "/public/meta", "public", publicMeta);
  // Mã đơn chỉ dành cho admin và cán bộ đã đăng nhập. Người lao động, cộng tác viên xem web thì không nhận được mã, kể cả trong dữ liệu.
  // Mã chỉ hiện với cán bộ của đúng bên đó: cán bộ Châu Âu xem đơn Đài Loan thì như khách, và ngược lại.
  const isStaff = (req, side = "dai_loan") => !!req.user && !req.user.must_change_password && inMarket(req.user, side);
  const staffOf = (req, side) => (isStaff(req, side) ? req.user : null), sideOf = v => (two && v === "chau_au" ? "chau_au" : "dai_loan");
  /** Danh sách dài thì trang khách lấy tiếp từ đơn thứ offset, xem loadRest trong public-hai-ben/tim-hop.js. Web chính giữ 600 đơn đầu. */
  const startAt = q => (two && /^\d{1,6}$/.test(str(q.offset)) ? Number(q.offset) : 0);
  const publicOrders = (query, staff) => { const list = orders.queryPublic(query, { withCode: staff }), from = startAt(query), page = list.slice(from, from + 600); return { count: list.length, staff, orders: staff ? page : page.map(o => orders.guestView(o)) }; };
  route("GET", "/public/orders", "public", req => publicOrders(req.query, isStaff(req)));
  // Ảnh, trang PDF của đơn. Chỉ có khi đơn đang hiện với khách và tệp được phép xem; không để máy trung gian giữ lại, để ẩn tệp là khách hết xem được.
  const sendPic = (res, { data, mime }) => { res.set({ "Content-Type": mime, "Cache-Control": "private, max-age=86400", "Content-Security-Policy": "sandbox; default-src 'none'" }); res.send(data); };
  const picRoute = (url, service, files, opt) => route("GET", `${url}/:id/tep/:file/:n`, "public", (req, res) => { if (opt) needEu(); const id = Number(req.params.id) || 0; if (!service.publicById(id)) throw new AppError(404, "Đơn hàng không còn hiển thị hoặc đã đóng.", "NOT_FOUND"); sendPic(res, files.guest.image(req.params.file, req.params.n, id)); }, opt);
  picRoute("/public/orders", orders, intake);
  route("GET", "/public/orders/:id", "public", req => { const o = orders.publicById(req.params.id); if (!o) throw new AppError(404, "Đơn hàng không còn hiển thị hoặc đã đóng.", "NOT_FOUND"); return { order: isStaff(req) ? o : orders.guestView(o) }; });
  route("GET", "/public/officers", "public", req => { const eu = sideOf(req.query.side) === "chau_au", open = eu ? euOrders.queryPublic().filter(o => o.status !== "closed") : orders.queryPublic({ status: "recruiting" }); return { officers: users.listPublic(eu ? "chau_au" : "dai_loan", id => open.some(o => o.officer && o.officer.id === id)).map(u => ({ ...u, open_orders: open.filter(o => o.officer && o.officer.id === u.id).length })) }; });
  route("POST", "/public/contact", "public", req => {
    limit("contact", req.ip);
    const { order_id, officer_id } = req.body || {};
    const own = !officer_id && order_id ? ((sideOf(req.body.market) === "chau_au" ? euOrders : orders).publicById(order_id) || {}).officer : null, id = officer_id || (own && own.id);
    const u = id ? users.byId(str(id)) : null, c = settings.all();
    if ((u && u.status === "active" && (own || u.show_public)) || hotlines(c).length) { hit("contact"); if (req.body.zalo !== true) tally(sideOf(req.body.market), "lien_he", own ? order_id : 0); } // bấm Nhắn Zalo đã đếm riêng
    if (u && u.status === "active" && (own || u.show_public)) return { name: u.name, phone: u.phone, zalo_url: `https://zalo.me/${u.phone}` };
    const [phone, ...more] = hotlines(c);
    if (phone) return { name: c.hotline_name || c.site_name, phone, zalo_url: `https://zalo.me/${phone}`, more: more.map(p => ({ phone: p, zalo_url: `https://zalo.me/${p}` })) };
    throw new AppError(503, "Công ty chưa cài số liên hệ trên web. Vui lòng quay lại sau.", "NO_CONTACT");
  });
  // Khách để lại số. Ô "website" là bẫy cho máy gửi rác: người thật không thấy ô này.
  route("POST", "/public/leads", "public", req => {
    const b = { ...req.body, market: sideOf(req.body?.market) }; limit("lead", req.ip);
    if (!str(b.website)) { const { phone } = leads.check(b); limit("leadPhone", phone); limit("leadAll", "all"); const done = leads.create(b), message = "Đã nhận thông tin. Cán bộ sẽ gọi lại theo giờ anh/chị chọn."; hit("lead"); tally(b.market, "form_gui", b.order_id); return { message, ...(two ? leads.welcome(done, b.order_id ? (b.market === "chau_au" ? euOrders : orders).publicById(b.order_id) && (b.market === "chau_au" ? euOrders : orders).byId(b.order_id) : null) : {}) }; }
    return { message: "Đã nhận thông tin. Cán bộ sẽ gọi lại theo giờ anh/chị chọn.", ...(two ? { officer: "", pass: "" } : {}) };
  });
  // ===== Bên Châu Âu, chỉ có ở web hai tab. eu_enabled tắt thì khách mở link /hai-ben được đưa về web chính =====
  const euOn = () => settings.get("eu_enabled") === true;
  const euMeta = () => { const c = settings.all(); return { site_name: c.site_name, countries: EU.EUROPE, money: EU.MONEY_NAMES, industries: EU.INDUSTRIES, eur_to_vnd: c.eur_to_vnd, hotlines: hotlines(c), agent_enabled: c.agent_enabled, company: companyInfo(c), lead_form: leads.formInfo(), ...guestExtras(c) }; };
  const euList = (staff, from = 0) => { const list = euOrders.queryPublic({ staff }); return { count: list.length, staff, orders: list.slice(from, from + 600) }; };
  const needEu = () => { if (!euOn()) throw new AppError(404, "Mục châu Âu chưa mở.", "NOT_FOUND"); };
  route("GET", "/public/eu/meta", "public", () => { needEu(); return euMeta(); }, { side: "chau_au" });
  route("GET", "/public/eu/orders", "public", req => { needEu(); return euList(isStaff(req, "chau_au"), startAt(req.query)); }, { side: "chau_au" });
  picRoute("/public/eu/orders", euOrders, euIntake, { side: "chau_au" });
  route("GET", "/public/eu/orders/:id", "public", req => { needEu(); const o = euOrders.publicById(req.params.id, isStaff(req, "chau_au")); if (!o) throw new AppError(404, "Đơn hàng không còn hiển thị hoặc đã đóng.", "NOT_FOUND"); return { order: o }; }, { side: "chau_au" });

  route("POST", "/public/applications", "public", async req => { limit("apply", req.ip); await users.apply(req.body || {}); return { message: "Đã nhận hồ sơ. Quản trị viên sẽ liên hệ sau khi xem xét." }; });

  // ===== AI agent: vai trò lấy từ phiên đăng nhập =====
  route("GET", "/agent/hello", "public", req => { const side = sideOf(req.query.market); return (side === "chau_au" ? euAgent : agent).hello(staffOf(req, side), str(req.query.persona)); });
  route("POST", "/agent", "public", async req => {
    const b = req.body || {}, side = sideOf(b.market), user = staffOf(req, side);
    if (user) limit("staffChat", user.id); else limit("chat", req.ip);
    // Dán cả tin tuyển dụng hay link đơn vào trợ lý: tìm đúng đơn đó, xem finder.js. Không phải tin tuyển dụng thì trợ lý trả lời như thường.
    const found = finder && settings.get("agent_enabled") ? finder.chat({ user, side, may: user ? sidesOf(user) : null, message: str(b.message).slice(0, 20000), persona: str(b.persona) }) : null; if (found) return found;
    if (side === "chau_au") return euAgent.reply({ user, persona: str(b.persona), message: str(b.message), context: b.context, origin: `${req.secure ? "https" : req.protocol}://${req.get("host")}` });
    return agent.reply({ user, persona: str(b.persona), message: str(b.message), history: b.history, context: b.context });
  });

  if (two) {
    // Trang khách gom lượt xem, lượt bấm rồi gửi một lần. Chỉ cộng con số, không ghi ai; cán bộ đang đăng nhập thì không tính.
    route("POST", "/public/dem", "public", req => { limit("counts", req.ip); if (!req.user && !ROBOT.test(String(req.headers["user-agent"] || ""))) visits.take(sideOf(req.body?.market), req.body?.n); return { ok: true }; });
    // Khách gửi phản ánh, khiếu nại. Ô "website" là bẫy cho máy gửi rác.
    route("POST", "/public/phan-anh", "public", req => {
      const b = req.body || {}; if (str(b.website)) return { code: "" };
      tickets.check(b); limit("complaint", req.ip); limit("complaintAll", "all"); return tickets.fromGuest(sideOf(b.market), b);
    });
    careRoutes(route, { leads, tickets, care, push, settings, audit, limit, sideOf });
    workerRoutes(route, { workers, guide, limit, sideOf });
    improveRoutes(route, { insight, numbers, sourceAsks, searchAll, limit });
    postRoutes(route, posts, req => siteOf(req).origin);
    route("GET", "/admin/visits", "insight.view", req => visits.report(sidesOf(req.user), Number(req.query.days) || 7), { side: "both" });
  }
  if (finder) finderRoutes(route, finder, { limit, hit, raw: size => express.raw({ type: "application/octet-stream", limit: size }), sideOf, users });
  if (advise) adviseRoutes(route, advise, { limit, originOf: req => siteOf(req).origin });

  // Máy tính chép ảnh, tệp gốc của đơn, từng tệp một. Chỉ web hai tab có đường này.
  if (offsiteFiles) route("POST", "/public/offsite/files", "public", (req, res) => { limit("offsiteFiles", req.ip); res.type("application/octet-stream").send(offsiteFiles.give(req.body, req.ip)); });

  // ===== Đăng nhập =====
  route("GET", "/auth/state", "public", () => ({ needs_setup: !users.hasAnyAdmin() }));
  route("POST", "/auth/setup", "public", async req => {
    limit("setup", req.ip);
    if (users.hasAnyAdmin()) throw new AppError(409, "Hệ thống đã được thiết lập.");
    const { code, ...data } = req.body || {};
    if (!setup.check(str(code).trim())) throw new AppError(403, "Mã thiết lập không đúng. Xem mã trong cửa sổ máy chủ hoặc tệp MA-THIET-LAP.txt.");
    await users.create(null, { ...data, role: "super_admin" }, { firstAdmin: true });
    setup.done();
    return users.login({ phone: data.phone, password: data.password, ip: req.ip, userAgent: req.headers["user-agent"] });
  });
  route("POST", "/auth/login", "public", req => users.login({ phone: str(req.body?.phone), password: str(req.body?.password), remember: req.body?.remember === true, code: str(req.body?.code), may: str(req.body?.may), ip: req.ip, userAgent: req.headers["user-agent"] }));
  route("POST", "/auth/logout", "auth", req => { users.logout(req.token, req.user); return { ok: true }; }, { beforePasswordChange: true });
  route("GET", "/auth/me", "auth", req => ({ user: users.meView(users.byId(req.user.id)) }), { beforePasswordChange: true });
  route("POST", "/auth/password", "auth", async req => { await users.changePassword(req.user, { current: str(req.body?.current), next: str(req.body?.next) }, req.token); return { ok: true }; }, { beforePasswordChange: true });
  route("PATCH", "/auth/me", "auth", req => ({ user: users.updateOwnProfile(req.user, req.body || {}) }));

  // Link đặt mật khẩu, máy đang dùng, mã 6 số: chỉ có ở web hai tab, xem sign-in.js. Mã của link gửi trong phần thân, không nằm trong địa chỉ nên không vào nhật ký máy.
  if (two) {
    route("POST", "/auth/activate/check", "public", req => { limit("activate", req.ip); return signIn.checkLink(str(req.body?.token)); });
    route("POST", "/auth/activate", "public", req => { limit("activate", req.ip); return signIn.useLink(str(req.body?.token), str(req.body?.password), req.ip); });
    route("POST", "/auth/device", "auth", req => { signIn.meet(req.user, req.token, { may: str(req.body?.may), ip: req.ip, userAgent: req.headers["user-agent"] }); return { ok: true }; }, { beforePasswordChange: true });
    // Đăng nhập bằng vân tay, khuôn mặt của máy: passkey.js. Địa chỉ web nằm trong câu trả lời đã ký nên trang giả mạo không dùng lại được.
    const at = req => `${req.secure ? "https" : req.protocol}://${req.get("host")}`;
    route("POST", "/auth/key/start", "public", req => { limit("passkey", req.ip); return passkeys.start(at(req)); });
    route("POST", "/auth/key", "public", req => { limit("passkey", req.ip); return passkeys.login(req.body || {}, { origin: at(req), ip: req.ip, userAgent: req.headers["user-agent"] }); });
    route("GET", "/auth/keys", "auth", req => ({ keys: passkeys.list(req.user) }));
    route("POST", "/auth/keys/start", "auth", req => passkeys.addStart(req.user, str(req.body?.password), at(req)));
    route("POST", "/auth/keys", "auth", req => passkeys.add(req.user, req.body || {}, { origin: at(req), label: machineName(req.headers["user-agent"]), token: req.token }));
    route("DELETE", "/auth/keys/:key", "auth", req => passkeys.remove(req.user, req.params.key));
    route("GET", "/auth/code", "users.manage", req => signIn.codeView(req.user));
    route("POST", "/auth/code/start", "users.manage", req => signIn.codeStart(req.user, str(req.body?.password)));
    route("POST", "/auth/code/confirm", "users.manage", req => signIn.codeConfirm(req.user, str(req.body?.code), req.token));
    route("POST", "/auth/code/stop", "users.manage", req => signIn.codeStop(req.user, str(req.body?.password), str(req.body?.code)));
  }

  // ===== Tổng quan =====
  /** Số liệu hai bên đặt cạnh nhau, chỉ cho người thấy cả hai bên. */
  const bothSides = u => (two && seesAll(u) ? [["dai_loan", orders], ["chau_au", euOrders]].map(([id, s]) => { const l = leads.summary(u, id); return { id, name: MARKETS[id], orders: s.counts(), leads_todo: l ? l.todo : null, leads_late: l ? l.late : null, staff: users.listFor([id]).filter(x => x.status === "active" && x.market === id).length }; }) : null);
  /** Nick đang chờ người xử lý trong khi các nick khác vẫn chạy: bị Zalo đăng xuất, hoặc mở trùng ở nơi khác. */
  /** Đơn mà chữ và ảnh ghi khác nhau, chờ người phụ trách chọn. */
  const clashNote = (side, page) => { const l = clashes ? clashes.waiting(side) : []; return l.length ? [{ text: `${l.length} đơn có số liệu trong ảnh khác với chữ: ${l.slice(0, 5).map(o => o.code).join(", ")}${l.length > 5 ? "..." : ""}. Mở đơn, xem mục Căn cứ từng ô để chọn.`, page, bad: l.some(o => o.status === "published") }] : []; };
  const strangers = u => { const n = signIn && can(u, "users.manage") ? signIn.waiting() : 0; return n ? [{ text: `${n} lần đăng nhập từ máy lạ, chờ anh/chị xem có đúng người không.`, page: "users", bad: true }] : []; };
  /** Phiếu hỗ trợ quá hạn, chưa giao ai. Chỉ web hai tab. */
  const ticketNote = (u, side) => { if (!two || !can(u, "leads.own")) return []; const n = tickets.summary(u, side); return [n.late && { text: `${n.late} phiếu hỗ trợ đã quá hạn xử lý.`, page: "phieu", bad: true }, n.unassigned && { text: `${n.unassigned} phiếu hỗ trợ chưa có người xử lý.`, page: "phieu", bad: true }].filter(Boolean); };
  const nickTrouble = () => zalo.status().nicks.filter(n => n.stuck).map(n => ({ text: `Nick Zalo ${n.name}: ${n.message}`, page: "zalo" }));
  /** Đơn đủ thông tin tới đâu. So các cán bộ với nhau thì chỉ quản lý được xem nguồn mới thấy. */
  const infoFor = (user, service, side) => service.infoStats(can(user, "groups.manage") && lock.all() ? new Map(users.listFor([side]).map(u => [u.id, u.name])) : null);
  route("GET", "/admin/overview", "orders.view", req => {
    const c = settings.all(), last = scanner.list({ size: 1 }).scans[0] || null, warnings = [];
    if (!hotlines(c).length) warnings.push({ text: "Chưa cài số hotline. Đơn không có cán bộ phụ trách sẽ không có người nhận liên hệ.", page: "settings" });
    if (!zalo.connected) warnings.push({ text: zalo.message || "Chưa nối nick Zalo nào nên không nhận được tin mới.", page: "zalo" }); else warnings.push(...nickTrouble());
    if (!groups.active().length) warnings.push({ text: "Chưa có nhóm Zalo nào đang dùng.", page: "zalo" });
    const out = zalo.connected ? zalo.status().groups_missing || [] : []; if (out.length) warnings.push({ text: `Chưa có nick Zalo nào ở trong ${out.length} nhóm đang dùng nên các nhóm đó không có tin mới.`, page: "zalo" });
    if (groups.unconfirmed()) warnings.push({ text: `${groups.unconfirmed()} nhóm Zalo chưa chọn là nhóm của công ty hay của đơn vị khác. Đơn của các nhóm này đang hiện với khách là "Đơn vị tuyển: đang cập nhật".`, page: "groups" });
    if (can(req.user, "backup.manage") && !backup.list().length) warnings.push({ text: "Chưa có bản sao lưu nào.", page: "settings" });
    const guests = leads.summary(req.user, two ? "dai_loan" : "");
    if (guests && guests.late) warnings.unshift({ text: `${guests.late} khách đã quá giờ hẹn gọi lại.`, page: "leads", bad: true });
    if (guests && guests.expiring) warnings.push({ text: `${guests.expiring} khách sẽ bị xóa thông tin trong 7 ngày tới vì chưa ghi nhận lần liên hệ mới.`, page: "leads" });
    if (guests && guests.unassigned) warnings.push({ text: `${guests.unassigned} khách chưa có cán bộ chăm sóc, hoặc cán bộ đã bị khóa.`, page: "leads" });
    warnings.unshift(...ticketNote(req.user, "dai_loan"));
    const ideas = can(req.user, "insight.decide") ? insight.waiting() : 0;
    if (ideas) warnings.push({ text: `${ideas} đề xuất cải thiện web đang chờ anh/chị duyệt.`, page: "insight" });
    warnings.unshift(...strangers(req.user), ...clashNote("dai_loan", "orders"));
    return { leads: guests, sides: bothSides(req.user), orders: orders.counts(), ...(two ? { info: infoFor(req.user, orders, "dai_loan") } : {}), groups: groups.active().length, zalo: zalo.status(), last_scan: last, applications: can(req.user, "users.manage") ? users.pendingApplications() : null, auto_publish: c.auto_publish, zalo_auto: c.zalo_auto, warnings, agent_ai: !!agent.model };
  });
  // Số điện thoại đồng nghiệp chỉ trả cho người quản lý nhóm hoặc tài khoản; vai trò khác thấy tên và 3 số cuối để khỏi chọn nhầm người trùng tên.
  route("GET", "/admin/meta", "auth", req => ({ markets: two ? MARKETS : null, eu: two && serves(req.user, "chau_au") ? { ...EU, COUNTRY_KEYS: undefined, CITY_KEYS: undefined, INDUSTRY_KEYS: undefined, enabled: euOn() } : null, roles: users.roles, regions: REGIONS, industries: INDUSTRIES, genders: GENDERS, required_choices: REQUIRED_CHOICES, windows: WINDOWS, officers: users.listFor(sidesOf(req.user)).filter(u => u.status === "active").map(u => ({ id: u.id, name: u.name, market: u.market, care: can(u, "leads.own"), phone: can(req.user, "groups.manage") ? u.phone : `...${u.phone.slice(-3)}` })), order_sources: inMarket(req.user, "dai_loan") ? orders.sources.hints() : null, eu_order_sources: two && inMarket(req.user, "chau_au") ? euOrders.sources.hints() : null, ...(two ? { lock: { on: lock.active, open: lock.all() }, info_gaps: INFO_GAPS } : {}) }), { side: "both" });

  // ===== Đơn hàng =====
  /** Ghi thêm mỗi đơn trong danh sách có mấy ảnh, tệp đính kèm. */
  const withFiles = (r, files) => { const ids = r.orders.map(o => o.id), n = files.countOf(ids), held = files.guest.heldOf(ids), off = clashes ? clashes.countOf(files.side, ids) : null; return { ...r, orders: r.orders.map(o => ({ ...o, n_files: o.source_hidden ? 0 : n.get(o.id) || 0, n_held: o.source_hidden ? 0 : held.get(o.id) || 0, ...(off ? { n_clash: o.source_hidden ? 0 : off.get(o.id) || 0 } : {}) })) }; };
  const listQuery = q => ({ status: str(q.status) || "all", q: str(q.q), source: str(q.source), poster: str(q.poster), importer: str(q.importer), officer: str(q.officer), gap: str(q.gap), page: page(q.page), size: page(q.size || 20, 100) });
  /**
   * Hai bên cùng một cách làm việc, mỗi bên một kho đơn và một kho tệp: sửa nhiều đơn một lúc, nạp đơn từ tệp và tin dán.
   * Bên nào là do địa chỉ (base) quyết định, xem route(). Đọc tệp chạy nền, trình duyệt hỏi lại kết quả qua ids.
   */
  const POSTS = ["orders.publish", "orders.publish_own"]; // orders.publish_own: chỉ đơn mình phụ trách, assertMayPost ở từng kho đơn kiểm
  const workRoutes = (base, service, files, { fill = false } = {}) => {
    // fill: có thao tác "Đã tuyển xong" (close). Từng đơn còn kiểm lại quyền theo người phụ trách trong setStatus.
    route("POST", `${base}/orders/bulk`, [fill ? "orders.fill" : "orders.publish", ...POSTS], req => {
      const { ids, action } = req.body || {}; if (!["publish", "archive", ...(fill ? ["close"] : [])].includes(action)) throw new AppError(400, "Thao tác không hợp lệ.");
      if (action === "publish" && !POSTS.some(p => canIn(two, req.user, p))) throw new AppError(403, "Vai trò của bạn không được đăng đơn.", "FORBIDDEN");
      if (action === "close" && !can(req.user, "orders.fill")) throw new AppError(403, "Tài khoản của bạn không có quyền này.", "FORBIDDEN");
      if (action === "archive" && !can(req.user, "orders.archive")) throw new AppError(403, "Vai trò của bạn không được lưu trữ đơn.", "FORBIDDEN");
      return eachOrder(service, ids, id => service.setStatus(req.user, id, action));
    });
    route("POST", `${base}/orders/bulk-edit`, "orders.edit_unpublished", req => bulkEdit(service, req.user, req.body?.ids, req.body?.patch));
    // Nguồn và người phụ trách chọn lúc nạp, áp cho mọi đơn đọc ra từ lần nạp đó. officer để trống là không giao cho ai.
    const chosen = q => ({ source_name: str(q.source_name), source_officer: str(q.source_officer), ...(typeof q.officer_id === "string" ? { officer_id: q.officer_id } : {}) });
    route("POST", `${base}/files`, "orders.create", (req, res) => { limit("files", req.user.id); const r = files.upload(req.user, req.body, str(req.query.name), { hold: req.query.hold === "1", ...chosen(req.query) }); res.status(r.again ? 200 : 202); return r; }, { body: express.raw({ type: "application/octet-stream", limit: "20mb" }) });
    route("POST", `${base}/files/read`, "orders.create", (req, res) => { const r = files.start(req.body?.ids); res.status(202); return r; });
    route("GET", `${base}/files`, "orders.view", req => files.files({ ids: str(req.query.ids), page: page(req.query.page), size: page(req.query.size || 20, 100) }));
    // Tệp gốc luôn được tải về hoặc hiện như ảnh, không bao giờ mở như một trang của web này.
    route("GET", `${base}/files/:id/content`, "orders.view", (req, res) => { const { file, data } = files.content(req.params.id); lock.sawFile(req.user, files.side, file, { down: req.query.xem !== "1" }); res.set({ "Content-Type": file.mime, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, "Content-Security-Policy": "sandbox; default-src 'none'" }); res.send(data); });
    route("GET", `${base}/files/:id/view`, "orders.view", async req => { const v = await files.view(req.params.id); lock.sawFile(req.user, files.side, files._file(req.params.id)); return v; });
    route("GET", `${base}/files/:id/page/:n`, "orders.view", async (req, res) => { const png = await files.page(req.params.id, req.params.n); res.set({ "Content-Type": "image/png", "Content-Security-Policy": "sandbox; default-src 'none'" }); res.send(png); });
    // Đọc lại đơn từ tệp hay tin gốc: chỉ trả về các ô để người duyệt xem, lưu hay không là việc của họ.
    route("POST", `${base}/orders/:id/reread`, "orders.create", (req, res) => { limit("files", req.user.id); const r = files.reread(req.params.id); res.status(202); return r; });
    route("GET", `${base}/orders/:id/reread`, "orders.create", req => files.rereadView(req.params.id));
    route("DELETE", `${base}/files/:id`, "orders.archive", req => files.remove(req.user, req.params.id));
    // Ảnh, PDF đính kèm của đơn: thêm, bỏ, cho khách xem hay không. Bản ảnh khách sẽ thấy lấy ở khach/:n.
    route("GET", `${base}/files/:id/khach/:n`, "orders.view", (req, res) => lock.needFile(files.side, files._file(req.params.id)) || sendPic(res, files.guest.image(req.params.id, req.params.n)));
    route("POST", `${base}/orders/:id/files`, "orders.edit_unpublished", (req, res) => { limit("files", req.user.id); res.status(201); return files.attach(req.user, req.params.id, req.body, str(req.query.name)); }, { body: express.raw({ type: "application/octet-stream", limit: "20mb" }) });
    route("GET", `${base}/orders/:id/files`, "orders.view", req => { const o = service.byId(req.params.id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); lock.need(files.side, o); return { files: files.filesOf(Number(req.params.id)) }; });
    route("POST", `${base}/orders/:id/files/:file/khach`, "orders.edit_unpublished", req => files.showFile(req.user, req.params.id, req.params.file, req.body?.show));
    route("DELETE", `${base}/orders/:id/files/:file`, "orders.edit_unpublished", req => files.detach(req.user, req.params.id, req.params.file));
    route("POST", `${base}/intake/paste`, "orders.create", (req, res) => { const r = files.paste(req.user, req.body?.text, chosen(req.body || {})); res.status(201); return r; });
  };
  /** Bảng nhóm Zalo của một bên: tình trạng từng nhóm, Zalo đang nối, web có đang tự lấy đơn không, nhóm nào cần nối lại sau khi đổi Zalo. */
  // Thêm nhóm, tạm dừng nhóm: quản lý nhóm, hoặc người tự nối nick Zalo với nhóm của chính mình (groups.js kiểm từng nhóm).
  const ADDS = ["groups.manage", "zalo.own"];
  const groupRoutes = (base, side, service, live) => {
    route("GET", `${base}/groups`, "scan.view", req => { const c = settings.all(), next = auto.next(side); return { groups: service.list(), lost: zalo.lostGroups(side), zalo: zalo.status({ side, full: can(req.user, "zalo.connect") }), auto: { on: c.zalo_auto, publish: side === "dai_loan" && c.auto_publish, next_at: next ? new Date(next).toISOString() : null, live: live() || null } }; });
    route("POST", `${base}/groups/relink`, "groups.manage", req => service.reattach(req.user, req.body?.ids));
  };
  workRoutes("/admin", orders, intake); duplicateRoutes(route, "/admin", new DuplicateService({ orders, scanner, files: intake })); if (asks) requestRoutes(route, "/admin", "dai_loan", asks); if (feeRates) feeRateRoutes(route, "/admin", "dai_loan", feeRates); if (clashes) proofRoutes(route, "/admin", "dai_loan", { clashes, history });
  route("GET", "/admin/orders", "orders.view", req => ({ ...withFiles(orders.listStaff({ ...listQuery(req.query), group: str(req.query.group) }), intake), counts: orders.counts() }));
  // Nguồn đơn: chỉ cán bộ đã đăng nhập. Khách không bao giờ thấy tên nhóm, người đăng hay người lấy về.
  route("GET", "/admin/sources", "orders.view", req => orders.sources.list({ by: str(req.query.by), q: str(req.query.q) }));
  route("GET", "/admin/orders/:id", "orders.view", req => { const o = orders.byId(req.params.id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); lock.sawOrder(req.user, "dai_loan", o); return { order: { ...orders.staffView(o), files: intake.filesOf(o.id) } }; });
  // Xem như khách trước khi đăng: chỉ trả về bản khách sẽ thấy, không lưu.
  route("POST", "/admin/orders/preview", "orders.view", req => ({ order: orders.asGuest(req.body || {}) }));
  route("POST", "/admin/orders", "orders.create", (req, res) => { res.status(201); return { order: orders.createManual(req.user, req.body || {}) }; });
  if (sideMove) route("POST", "/admin/orders/move", "orders.edit_unpublished", req => sideMove.move(req.user, req.body?.ids));
  route("PATCH", "/admin/orders/:id", "orders.edit_unpublished", req => ({ order: orders.update(req.user, req.params.id, req.body || {}) }));
  route("POST", "/admin/orders/:id/publish", POSTS, req => ({ order: orders.setStatus(req.user, req.params.id, "publish", { compared: req.body?.compared === true }) }));
  route("POST", "/admin/orders/:id/close", "orders.publish", req => ({ order: orders.setStatus(req.user, req.params.id, "close") }));
  route("POST", "/admin/orders/:id/archive", "orders.archive", req => ({ order: orders.setStatus(req.user, req.params.id, "archive") }));
  route("POST", "/admin/orders/:id/restore", "orders.archive", req => ({ order: orders.setStatus(req.user, req.params.id, "restore") }));

  // ===== Bên Châu Âu: cán bộ Đài Loan gọi vào là bị từ chối (side ở route) =====
  route("GET", "/admin/eu/overview", "orders.view", req => {
    const guests = leads.summary(req.user, "chau_au"), all = euOrders.list({ status: "published", size: 1000 }).orders, unread = can(req.user, "fees.view") ? euFees.unread(req.user) : 0, warnings = [];
    if (guests && guests.late) warnings.push({ text: `${guests.late} khách đã quá giờ hẹn gọi lại.`, page: "leads", bad: true });
    warnings.push(...ticketNote(req.user, "chau_au"));
    if (unread) warnings.push({ text: `${unread} quy trình đóng phí mới cập nhật, anh/chị chưa đọc.`, page: "eufees", bad: true });
    if (guests && guests.unassigned) warnings.push({ text: `${guests.unassigned} khách chưa có cán bộ chăm sóc.`, page: "leads" });
    const bare = all.filter(o => !o.ctv_note).length; if (bare) warnings.push({ text: `${bare} đơn đang đăng chưa có ghi chú gửi cộng tác viên, trợ lý chưa trả lời kỹ được.`, page: "euorders" });
    if (euGroups.active().length) warnings.push(...(zalo.connected ? nickTrouble().map(w => ({ ...w, page: "euintake" })) : [{ text: "Chưa nối nick Zalo nào nên nhóm châu Âu không có tin mới.", page: "euintake" }]));
    if (euGroups.unconfirmed()) warnings.push({ text: `${euGroups.unconfirmed()} nhóm Zalo châu Âu chưa chọn là nhóm của công ty hay của đơn vị khác.`, page: "eugroups" });
    if (!euOn()) warnings.push({ text: "Link web hai tab đang tắt, khách chưa thấy đơn châu Âu. Super Admin bật ở Cài đặt.", page: can(req.user, "settings.manage") ? "settings" : "euorders" });
    warnings.unshift(...strangers(req.user), ...clashNote("chau_au", "euorders"));
    return { sides: bothSides(req.user), orders: euOrders.counts(), info: infoFor(req.user, euOrders, "chau_au"), leads: guests, fees_unread: unread, warnings };
  });
  workRoutes("/admin/eu", euOrders, euIntake, { fill: true }); duplicateRoutes(route, "/admin/eu", new DuplicateService({ orders: euOrders, files: euIntake, side: "chau_au" })); if (asks) requestRoutes(route, "/admin/eu", "chau_au", asks); if (feeRates) feeRateRoutes(route, "/admin/eu", "chau_au", feeRates); if (clashes) proofRoutes(route, "/admin/eu", "chau_au", { clashes, history });
  route("GET", "/admin/eu/orders", "orders.view", req => ({ ...withFiles(euOrders.list({ ...listQuery(req.query), country: str(req.query.country) }), euIntake), counts: euOrders.counts() }));
  route("GET", "/admin/eu/sources", "orders.view", req => euOrders.sources.list({ by: str(req.query.by), q: str(req.query.q) }));
  route("GET", "/admin/eu/orders/:id", "orders.view", req => { const o = euOrders.byId(req.params.id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); lock.sawOrder(req.user, "chau_au", o); const g = o.group_id && lock.sees("chau_au", o) ? euGroups.byId(o.group_id) : null; return { order: { ...euOrders.detail(o), group_name: g ? g.name : "", files: euIntake.filesOf(o.id) }, fee_plan: o.fee_plan_id && can(req.user, "fees.view") ? euFees.list(req.user).find(p => p.id === o.fee_plan_id) || null : null }; });
  route("GET", "/admin/eu/orders/:id/ctv", "orders.view", req => { const o = euOrders.byId(req.params.id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); return { text: euOrders.ctvMessage(o, { link: o.status === "published" && euOn() ? `${req.secure ? "https" : req.protocol}://${req.get("host")}${HAI_BEN}/chau-au/don/${o.id}` : "", sender: `${req.user.name}, ${req.user.phone}` }) }; });
  route("POST", "/admin/eu/orders/preview", "orders.view", req => ({ order: euOrders.asGuest(req.body || {}) }));
  route("POST", "/admin/eu/orders", "orders.create", (req, res) => { res.status(201); return { order: euOrders.create(req.user, req.body || {}) }; });
  route("PATCH", "/admin/eu/orders/:id", "orders.edit_unpublished", req => ({ order: euOrders.update(req.user, req.params.id, req.body || {}) }));
  route("POST", "/admin/eu/orders/:id/publish", POSTS, req => ({ order: euOrders.setStatus(req.user, req.params.id, "publish", { compared: req.body?.compared === true }) }));
  route("POST", "/admin/eu/orders/:id/close", "orders.fill", req => ({ order: euOrders.setStatus(req.user, req.params.id, "close") }));
  route("POST", "/admin/eu/orders/:id/archive", "orders.archive", req => ({ order: euOrders.setStatus(req.user, req.params.id, "archive") }));
  route("POST", "/admin/eu/orders/:id/restore", "orders.archive", req => ({ order: euOrders.setStatus(req.user, req.params.id, "restore") }));
  // Nhóm Zalo và quét của bên Châu Âu. Kết nối Zalo dùng chung với bên Đài Loan, Super Admin nối.
  groupRoutes("/admin/eu", "chau_au", euGroups, () => euIntake.live && euIntake.live.id);
  route("GET", "/admin/eu/groups/available", ADDS, async req => ({ groups: await euGroups.available({ refresh: req.query.refresh === "1", user: req.user }) }));
  route("POST", "/admin/eu/groups", ADDS, req => euGroups.add(req.user, req.body?.ids, req.body?.officer_id));
  route("PATCH", "/admin/eu/groups/:id", ADDS, req => ({ group: euGroups.update(req.user, req.params.id, req.body || {}) }));
  route("DELETE", "/admin/eu/groups/:id", "groups.manage", req => euGroups.remove(req.user, req.params.id, { archive_orders: req.query.archive !== "0" }));
  route("GET", "/admin/eu/zalo", "scan.view", req => zalo.view({ full: can(req.user, "zalo.connect"), side: "chau_au" }));
  route("GET", "/admin/eu/zalo/phone-sync", "scan.view", () => zalo.phoneStatus("chau_au"));
  route("POST", "/admin/eu/zalo/phone-sync", "groups.manage", (req, res) => { zalo.syncPhone(req.user, req.body?.days, ["chau_au"], str(req.body?.nick)); res.status(202); return zalo.phoneStatus("chau_au"); });
  route("POST", "/admin/eu/zalo/phone-sync/again", "groups.manage", req => zalo.callAgain("chau_au", { opening: req.body?.opening === true }));
  route("GET", "/admin/eu/scans", "scan.view", () => ({ live: euIntake.live ? euIntake.live.id : null, scans: euIntake.scans(), pending: euOrders.counts().pending }));
  route("POST", "/admin/eu/scans", "scan.run", (req, res) => { const v = euIntake.scan(req.user, req.body || {}); res.status(202); return v; });
  route("GET", "/admin/eu/scans/:id", "scan.view", req => euIntake.scanView(req.params.id));
  route("POST", "/admin/eu/scans/:id/cancel", "scan.run", req => euIntake.cancel(req.user, req.params.id));
  route("GET", "/admin/eu/fees", "fees.view", req => ({ plans: euFees.list(req.user) }));
  route("POST", "/admin/eu/fees", "fees.manage", (req, res) => { res.status(201); return { plan: euFees.save(req.user, null, req.body || {}) }; });
  route("PATCH", "/admin/eu/fees/:id", "fees.manage", req => ({ plan: euFees.save(req.user, req.params.id, req.body || {}) }));
  route("DELETE", "/admin/eu/fees/:id", "fees.manage", req => euFees.archive(req.user, req.params.id));
  route("POST", "/admin/eu/fees/:id/read", "fees.view", req => ({ plan: euFees.markRead(req.user, req.params.id) }));

  // ===== Khách hàng: cán bộ chỉ thấy khách của mình, server/leads.js kiểm tra lại từng khách =====
  // Web chính không chia bên: khách hỏi đơn châu Âu trước ngày tách web vẫn nằm ở đây, Super Admin phải thấy.
  const leadSide = v => (two ? str(v) : "");
  route("GET", "/admin/leads", "leads.own", req => leads.list(req.user, { status: str(req.query.status) || "todo", officer: str(req.query.officer), q: str(req.query.q), page: page(req.query.page), size: page(req.query.size || 20, 100), market: leadSide(req.query.market) }), { side: "both" });
  route("GET", "/admin/leads/count", "leads.own", req => leads.summary(req.user, leadSide(req.query.market)), { side: "both" });
  route("GET", "/admin/leads/export.xlsx", "leads.export", async (req, res) => { const buf = await leadsToXlsx(leads.exportRows(req.user, leadSide(req.query.market))); res.set({ "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="khach-hang.xlsx"' }); res.send(buf); }, { side: "both" });
  route("GET", "/admin/leads/:id", "leads.own", req => ({ lead: leads.get(req.user, req.params.id) }), { side: "both" });
  route("PATCH", "/admin/leads/:id", "leads.own", req => ({ lead: leads.update(req.user, req.params.id, req.body || {}) }), { side: "both" });
  route("DELETE", "/admin/leads/:id", "leads.all", req => leads.erase(req.user, req.params.id), { side: "both" });

  // ===== Khách hỏi gì và đề xuất =====
  route("GET", "/admin/insight", "insight.view", req => ({ ...insight.report(Number(req.query.days) || 7), suggestions: insight.list(), can_decide: can(req.user, "insight.decide"), claude: settings.get("claude_report") }));
  route("PATCH", "/admin/suggestions/:id", "insight.decide", req => ({ suggestion: insight.decide(req.user, req.params.id, req.body || {}) }));
  // Claude chạy theo lịch: chứng minh bằng chữ ký, chỉ đọc được báo cáo ẩn danh và gửi đề xuất chờ duyệt. Xem server/insight.js.
  route("POST", "/public/claude/report", "public", req => { limit("claude", req.ip); return insight.claudeReport(req.body || {}, req.ip); });
  route("POST", "/public/claude/suggestions", "public", req => { limit("claude", req.ip); return insight.claudeSuggest(req.body || {}, req.ip); });

  // ===== Nhóm Zalo =====
  groupRoutes("/admin", "dai_loan", groups, () => scanner.live && scanner.live.id);
  route("GET", "/admin/groups/available", ADDS, async req => ({ groups: await groups.available({ refresh: req.query.refresh === "1", user: req.user }) }));
  route("POST", "/admin/groups", ADDS, req => groups.add(req.user, req.body?.ids, req.body?.officer_id));
  route("PATCH", "/admin/groups/:id", ADDS, req => ({ group: groups.update(req.user, req.params.id, req.body || {}) }));
  route("DELETE", "/admin/groups/:id", "groups.manage", req => groups.remove(req.user, req.params.id, { archive_orders: req.query.archive !== "0" }));

  // ===== Tài khoản (nick) Zalo: một danh sách chung cho hai web, nhiều nick chạy cùng lúc, xem zalo/nicks.js =====
  route("GET", "/admin/zalo", "scan.view", req => zalo.view({ full: can(req.user, "zalo.connect") }));
  // zalo.own: Super Admin làm với mọi nick; cán bộ được cấp riêng quyền Tự nối nick Zalo (web hai tab) chỉ làm với nick của mình, zalo/owners.js kiểm từng việc.
  const nickRoute = (method, url, what, args = () => ({})) => route(method, url, "zalo.own", req => zalo.manage(req.user, what, args(req), { side: inMarket(req.user, "dai_loan") ? "dai_loan" : "chau_au" }), { side: "both" });
  nickRoute("POST", "/admin/zalo/qr", "qr"); nickRoute("POST", "/admin/zalo/qr/cancel", "cancel");
  // Máy thứ hai hiện mã QR (trang /ma): nhập số do Super Admin lấy thì được xem mã của đúng lượt nối đó, không xem được gì khác.
  nickRoute("POST", "/admin/zalo/screen", "screen");
  route("POST", "/public/zalo-screen", "public", async req => { limit("screen", req.ip); return { key: await zalo.enterScreen(str(req.body?.code)) }; });
  route("POST", "/public/zalo-screen/view", "public", req => zalo.lookScreen(str(req.body?.key)));
  route("POST", "/admin/zalo/pasted", "zalo.connect", req => { limit("pasted", req.user.id); return zalo.manage(req.user, "pasted", { session: str(req.body?.session) }); });
  // Khóa: ngắt nick nhưng web còn nhớ, mở lại không phải quét mã. Loại bỏ: web xóa hẳn phiên của nick. Đơn và nhóm giữ nguyên trong mọi trường hợp.
  for (const what of ["lock", "unlock", "reconnect"]) nickRoute("POST", `/admin/zalo/nick/:id/${what}`, what, req => ({ id: req.params.id }));
  nickRoute("DELETE", "/admin/zalo/nick/:id", "remove", req => ({ id: req.params.id }));
  if (two) route("PATCH", "/admin/zalo/nick/:id", "zalo.connect", req => nickOwners.give(req.user, req.params.id, str(req.body?.officer_id)), { side: "both" });
  route("GET", "/admin/zalo/phone-sync", "scan.view", () => zalo.phoneStatus());
  route("POST", "/admin/zalo/phone-sync", "groups.manage", (req, res) => { const r = zalo.syncPhone(req.user, req.body?.days, ["dai_loan"], str(req.body?.nick)); res.status(202); return r; });
  route("POST", "/admin/zalo/phone-sync/again", "groups.manage", req => zalo.callAgain("dai_loan", { opening: req.body?.opening === true }));

  // ===== Quét đơn =====
  route("POST", "/admin/scans/estimate", "scan.run", req => scanner.estimate(req.body?.group_ids));
  route("POST", "/admin/scans", "scan.run", (req, res) => { const v = scanner.start(req.user, req.body || {}); res.status(202); return v; });
  route("GET", "/admin/scans/current", "scan.view", () => ({ scan: scanner.current() }));
  route("GET", "/admin/scans", "scan.view", req => scanner.list({ page: page(req.query.page), size: page(req.query.size || 10, 50) }));
  route("GET", "/admin/scans/export.xlsx", "scan.view", async (req, res) => { const { scans, total } = scanner.list({ size: 200 }), buf = await scansToXlsx(scans); if (lock.on) audit.write(req.user, "Xuất lịch sử quét ra Excel", `${Math.min(total, 200)} lần quét`, null, null, "dai_loan"); res.set({ "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="lich-su-quet.xlsx"' }); res.send(buf); });
  route("GET", "/admin/scans/:id", "scan.view", req => scanner.view(req.params.id));
  route("GET", "/admin/scans/:id/items", "scan.view", req => scanner.items(req.params.id, { group: str(req.query.group), result: str(req.query.result), page: page(req.query.page), size: page(req.query.size || 50, 100) }));
  route("POST", "/admin/scans/:id/cancel", "scan.run", req => scanner.cancel(req.user, req.params.id));

  // ===== Tài khoản =====
  const staffList = () => { const list = users.list(); if (!two) return list; const links = signIn.links(), codes = signIn.codesOn(); return list.map(u => ({ ...u, link_until: links.get(u.id) || null, code_on: codes.has(u.id) })); };
  route("GET", "/admin/users", "users.manage", req => ({ users: staffList(), applications: users.listApplications(), ...(two ? { rights: users.catalog(), alerts: signIn.alerts(req.user, req.token) } : {}) }));
  if (two) {
    // Xem trước tính bằng đúng phần dùng để lưu và để chặn, không ghi gì.
    route("POST", "/admin/users/preview", "users.manage", req => ({ preview: users.preview(req.user, req.body || {}, lock.active) }));
    route("POST", "/admin/users/:id/link", "users.manage", req => ({ link: signIn.makeLink(req.user, req.params.id) }));
    route("POST", "/admin/users/:id/code-off", "users.manage", req => { signIn.codeClear(req.user, req.params.id); return { ok: true }; });
    route("POST", "/admin/login-alerts/:id", "users.manage", req => { if (typeof req.body?.good !== "boolean") throw new AppError(400, "Hãy chọn đúng người hay không."); const r = signIn.answer(req.user, req.params.id, req.body.good, req.token); nickOwners.follow(req.user); return r; });
    // Trước khi khóa một tài khoản: người này đang giữ bao nhiêu nick, nhóm, đơn.
    route("GET", "/admin/users/:id/holdings", "users.manage", req => nickOwners.holdings(req.params.id));
    route("GET", "/admin/staff-file/mau.xlsx", "users.manage", async (_req, res) => { res.set({ "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="mau-danh-sach-can-bo.xlsx"' }); res.send(await staffTemplate()); });
    route("POST", "/admin/staff-file", "users.manage", req => { limit("staffFile", req.user.id); return staffImport.read(req.body); }, { body: express.raw({ type: "application/octet-stream", limit: "2mb" }) });
    route("POST", "/admin/staff-file/create", "users.manage", (req, res) => { const r = staffImport.create(req.user, req.body?.rows); res.status(201); return r; });
  }
  // Super Admin quản lý cả hai web: sang quản trị web kia khỏi đăng nhập lại. Web kia tự kiểm tài khoản trong kho của nó, xem users.serve.
  route("POST", "/admin/other-web", "users.manage", req => { if (!wire) throw new AppError(404, "Máy này không chạy web kia."); return users.openOther(wire, req.user, { token: req.token, ip: req.ip, userAgent: req.headers["user-agent"] || "" }); }, { side: "both" });
  route("POST", "/admin/users", "users.manage", async (req, res) => { const u = await users.create(req.user, req.body || {}); res.status(201); return { user: u, ...(two && req.body?.link === true ? { link: signIn.makeLink(req.user, u.id) } : {}) }; });
  route("PATCH", "/admin/users/:id", "users.manage", async req => { const user = users.update(req.user, req.params.id, req.body || {}); if (two && req.body?.status !== undefined) await nickOwners.follow(req.user); return { user }; });
  route("POST", "/admin/users/:id/reset-password", "users.manage", async req => { await users.resetPassword(req.user, req.params.id, str(req.body?.password)); return { ok: true }; });
  route("POST", "/admin/applications/:id/approve", "users.manage", async req => ({ user: await users.approveApplication(req.user, req.params.id, str(req.body?.role) || "recruiter", str(req.body?.market) || undefined) }));
  route("POST", "/admin/applications/:id/reject", "users.manage", req => { users.rejectApplication(req.user, req.params.id, str(req.body?.reason)); return { ok: true }; });

  // ===== Cài đặt, nhật ký, sao lưu =====
  route("GET", "/admin/settings", "settings.manage", () => { const { complaint_form, flyer_camera, lead_v2, worker_files, worker_refer, ...all } = settings.all(), { eu_enabled, eur_to_vnd, source_lock, staff_auto_publish, ...own } = all; if (two) all.near_duplicate_percent = Math.min(all.near_duplicate_percent, SAME); return { settings: two ? all : own, agent: { ai: !!agent.model, enabled: agent.enabled, missing_topics: missingTopics(approvedTopics(all)), topics: companyTopics(all.agent_topics).map(t => ({ ...t, auto: approvedTopics({ ...all, agent_topics: {} })[t.id] || "" })) } }; }, { side: "both" });
  route("PATCH", "/admin/settings", "settings.manage", req => {
    if (!two && req.body) { delete req.body.source_lock; delete req.body.staff_auto_publish; } // khóa nguồn đơn, cán bộ tự đăng đơn chỉ có ở web hai tab
    if (req.body) for (const k of ["complaint_form", "flyer_camera", "lead_v2", "worker_files", "worker_refer"]) delete req.body[k]; // phải đọc câu chữ rồi mới bật, xem GUEST_PARTS ở care-routes.js
    if (req.body && "source_lock" in req.body && !can(req.user, "lock.manage")) { if (req.body.source_lock !== settings.get("source_lock")) throw new AppError(403, "Chỉ Super Admin bật, tắt được khóa nguồn đơn.", "FORBIDDEN"); delete req.body.source_lock; }
    if (two && Number(req.body?.near_duplicate_percent) > SAME) throw new AppError(400, `Tỷ lệ giống nhau chỉ đặt được từ 60 đến ${SAME}. Giống từ ${SAME}% trở lên thì web luôn bắt so hai đơn trước khi đăng.`);
    const before = settings.all(), after = settings.update(req.body || {}), changed = Object.keys(req.body || {}).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    if (changed.length) audit.write(req.user, "Đổi cài đặt", changed.join(", "), Object.fromEntries(changed.map(k => [k, before[k]])), Object.fromEntries(changed.map(k => [k, after[k]])));
    if (changed.includes("zalo_auto") && after.zalo_auto) auto.live(true); // vừa bật lại thì lấy luôn, không chờ tới giờ
    if (changed.includes("default_salary_ntd")) orders.refreshAssumed(after.default_salary_ntd);
    if (changed.includes("expire_days")) orders.closeExpired();
    const twins = two && changed.includes("near_duplicate_percent") ? orders.retwin() + euOrders.retwin() : null; // mức mới áp dụng luôn cho các đơn đang chờ duyệt
    agent.enabled = euAgent.enabled = after.agent_enabled;
    if (changed.includes("save_questions")) insight.purge();
    if (!two) { delete after.source_lock; delete after.staff_auto_publish; } return { settings: after, ...(twins === null ? {} : { twins }) };
  }, { side: "both" });
  route("GET", "/admin/audit", "audit.view", req => { const r = audit.list({ q: str(req.query.q), page: page(req.query.page), size: 50, markets: sidesOf(req.user).filter(m => !MARKETS[req.query.market] || m === req.query.market), open: lock.all() }); return { ...r, rows: lock.logRows(r.rows) }; }, { side: "both" });
  // Đơn, nhóm chưa có chủ, cho Super Admin giao một lượt trước khi bật khóa nguồn đơn. Chỉ có ở web hai tab.
  if (two) {
    route("GET", "/admin/orphans", "lock.manage", () => ({ on: lock.active, ...lock.people(), sides: ["dai_loan", "chau_au"].map(m => ({ name: MARKETS[m], ...lock.orphans(m) })) }), { side: "both" });
    route("POST", "/admin/orphans", "lock.manage", req => {
      const { side, officer_id, groups: gs = [], orders: os = [] } = req.body || {}; if (!MARKETS[side]) throw new AppError(400, "Hãy chọn bên Đài Loan hoặc Châu Âu."); if (!officer_id) throw new AppError(400, "Hãy chọn người phụ trách.");
      if (!Array.isArray(gs) || !Array.isArray(os) || !(gs.length + os.length) || gs.length > 100 || os.length > 500) throw new AppError(400, "Hãy chọn nhóm hoặc đơn cần giao."); users.assertOfficer(str(officer_id), side);
      const eu = side === "chau_au", service = eu ? euOrders : orders, groupsOf = eu ? euGroups : groups, bad = []; let done = 0;
      for (const id of new Set(gs)) try { groupsOf.update(req.user, str(id), { officer_id }); done++; for (const o of lock.leftIn(side, str(id))) service.assign(req.user, o, officer_id); } catch (err) { if (!err.status) throw err; bad.push(err.message); }
      for (const id of new Set(os)) try { service.assign(req.user, id, officer_id); done++; } catch (err) { if (!err.status) throw err; bad.push(err.message); }
      return { done, failed: bad.length, errors: [...new Set(bad)].slice(0, 5), side: { name: MARKETS[side], ...lock.orphans(side) } };
    }, { side: "both" });
  }
  route("GET", "/admin/backups", "backup.manage", () => ({ backups: backup.list() }));
  route("POST", "/admin/backups", "backup.manage", req => { const b = backup.create(); audit.write(req.user, "Tạo bản sao lưu", b.name); return b; });
  route("GET", "/admin/backups/:name", "backup.manage", (req, res) => new Promise((ok, fail) => { const f = backup.path(req.params.name); audit.write(req.user, "Tải bản sao lưu", req.params.name); res.download(f, req.params.name, err => (err && !res.headersSent ? fail(err) : ok())); }));

  // ===== Máy đang chạy web, chuyển sang máy khác. Chuyển máy và chép về máy tính làm ở web chính, một lần cho cả hai web =====
  route("GET", "/admin/system", "system.manage", () => ({ ...machineInfo(config), can_move: !web.base && !!move.domain }));
  route("GET", "/admin/system/log", "system.manage", () => ({ text: supportLog(config, zalo.status()) }));
  if (!web.base) {
  route("POST", "/admin/move", "system.manage", async req => { await users.confirmPassword(req.user, str(req.body?.password)); return { ...move.create(req.user), origin: move.domain ? `https://${move.domain}` : "" }; });
  route("DELETE", "/admin/move", "system.manage", req => { move.cancel(req.user); return { ok: true }; });
  // Máy mới không đăng nhập mà chứng minh bằng mã dùng một lần. Gói trả về đã mã hóa bằng chính mã đó.
  route("POST", "/public/move/package", "public", (req, res) => { limit("move", req.ip); res.type("application/octet-stream").send(move.package(str(req.body?.proof), req.ip)); });
  route("POST", "/public/move/done", "public", req => { limit("move", req.ip); return move.done(str(req.body?.proof), req.ip); });
  // Máy tính của chủ dự án tự lấy bản sao mỗi ngày, chứng minh bằng khóa bí mật chứ không đăng nhập. Xem server/offsite.js.
  route("POST", "/public/offsite", "public", (req, res) => { limit("move", req.ip); res.type("application/octet-stream").send(offsite.give(req.body, req.ip)); });
  }

  api.use((_req, _res, next) => next(new AppError(404, "Không có chức năng này.", "NOT_FOUND")));

  // ===== Giao diện =====
  // Mỗi web một thư mục giao diện: public/ là web chính, public-hai-ben/ là web hai tab. Sửa web này không đụng web kia.
  const site = { dir: path.join(config.root, web.dir), base: web.base, stamps: new Map(), at: 0, web: "" };
  const KEEP_FILE = "public, max-age=31536000, immutable";
  /**
   * Cloudflare cho trình duyệt giữ tệp .js, .css nhiều giờ dù máy chủ báo no-cache, nên khách thấy giao diện cũ sau khi cập nhật.
   * Gắn dấu phiên bản theo nội dung vào địa chỉ tệp: tệp đổi thì địa chỉ đổi, trình duyệt phải tải bản mới.
   */
  const stamp = f => {
    try {
      const p = path.join(site.dir, f), { mtimeMs, size } = fs.statSync(p), at = `${mtimeMs} ${size}`; let k = site.stamps.get(f);
      if (!k || k.at !== at) site.stamps.set(f, k = { at, v: crypto.createHash("sha1").update(fs.readFileSync(p)).digest("hex").slice(0, 10) });
      return k.v;
    } catch { return ""; }
  };
  /** Dấu của cả giao diện, đổi là app đã cài biết phải tải lại. */
  function webStamp() {
    if (Date.now() - site.at > 60e3) { const h = crypto.createHash("sha1"); for (const f of fs.readdirSync(site.dir).filter(f => /\.(html|js|css)$/.test(f) && f !== "sw.js").sort()) h.update(f).update(fs.readFileSync(path.join(site.dir, f))); Object.assign(site, { at: Date.now(), web: h.digest("hex").slice(0, 10) }); }
    return site.web;
  }
  // Trang khách cho phép bộ đếm lượt xem của Cloudflare (Cloudflare tự chèn khi bật). Trang quản trị thì không.
  const csp = (open, frame = "'none'") => `default-src 'self'; script-src 'self'${open ? " 'unsafe-inline' https://static.cloudflareinsights.com" : ""}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'${open ? " https://cloudflareinsights.com" : ""}; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors ${frame}`;
  const siteOf = req => ({ origin: `${req.secure ? "https" : req.protocol}://${req.get("host")}`, company: companyInfo(settings.all()) });
  const pageFile = f => fs.readFileSync(path.join(site.dir, f), "utf8").replace('<html lang="vi">', () => `<html lang="vi" data-web="${webStamp()}">`);
  /** Đổi ./tệp thành địa chỉ đầy đủ, để trang nằm sâu như /don/12 vẫn tìm thấy tệp. */
  const linked = html => html.replace(/((?:src|href)=")\.\/([\w-]+\.(?:js|css))"/g, (_all, head, f) => `${head}${site.base}/${f}?v=${stamp(f)}"`).replace(/((?:src|href)=")\.\//g, (_all, head) => `${head}${site.base}/`);
  /**
   * Trang quản trị web hai tab có hơn hai mươi tệp .js: gộp thành một khi gửi đi, điện thoại đỡ hai mươi lượt hỏi. Trong thư mục vẫn là từng tệp riêng, thứ tự lấy đúng như ghi trong admin.html.
   * Mỗi tệp cách nhau một dấu chấm phẩy và có ghi tên, để dòng báo lỗi của trình duyệt còn tìm được tệp nào.
   */
  const ALL_JS = "gop-quan-tri.js", TAGS = /(?:\s*<script src="\.\/[\w-]+\.js"><\/script>)+(?=\s*<\/body>)/, staffFiles = () => [...(TAGS.exec(fs.readFileSync(path.join(site.dir, "admin.html"), "utf8")) || [""])[0].matchAll(/src="\.\/([\w-]+\.js)"/g)].map(m => m[1]);
  const allStamp = files => crypto.createHash("sha1").update(files.map(f => f + stamp(f)).join()).digest("hex").slice(0, 10);
  const staffPage = () => { const html = pageFile("admin.html"); return linked(two ? html.replace(TAGS, () => `\n  <script src="${site.base}/${ALL_JS}?v=${allStamp(staffFiles())}"></script>`) : html); };
  const sendPage = (res, html) => res.set({ "Cache-Control": "no-cache", "Content-Security-Policy": csp(true) }).type("html").send(html);
  /** Hai tab ở đầu trang, máy chủ chèn sẵn nên trang không bị giật. Tab châu Âu đang có đơn nước khác thì ghi thêm vào tên tab cho khách biết. */
  const withTabs = (html, eu) => { const more = euOrders.wider(); html = html.replace("<!-- huong-dan -->", () => (guide.public(eu ? "chau_au" : "dai_loan").length ? `<a href="${HAI_BEN}${eu ? "/chau-au" : ""}/chuan-bi" class="login-link">Hướng dẫn chuẩn bị đi</a> ` : "")); return (eu && more ? html.replace('<small id="brand-sub">Đơn hàng đi châu Âu</small>', '<small id="brand-sub">Đơn hàng đi châu Âu, nước khác</small>') : html).replace("<!-- hai-ben -->", () => `<nav class="hai-ben" aria-label="Chọn nơi đi làm"><a href="${HAI_BEN}"${eu ? "" : ' aria-current="page"'}>Đài Loan</a><a href="${HAI_BEN}/chau-au"${eu ? ' aria-current="page"' : ""}>${more ? "Châu Âu, nước khác" : "Châu Âu"}</a></nav>`); };
  /**
   * Trang khách mang sẵn danh sách đơn, máy khách đỡ một lượt hỏi máy chủ nên thấy đơn sớm hơn. Luôn là bản dành cho khách, không có mã đơn;
   * cán bộ đã đăng nhập thì khach.js tự lấy lại kèm mã. Dấu < viết thành \u003c để chữ trong tin không thể thành thẻ HTML.
   */
  const withData = (html, eu = false, list = null) => html.replace("<!-- du-lieu -->", mark => {
    try { return `<script type="application/json" id="du-lieu">${JSON.stringify({ at: Date.now(), ...(eu ? { meta: euMeta(), list: list || euList(false) } : { meta: publicMeta(), list: list || publicOrders({}, false) }) }).replace(/</g, "\\u003c")}</script>`; }
    catch (err) { s.log("[LỖI] Không gửi kèm được danh sách đơn, trang tự hỏi lại:", err); return mark; }
  });
  const guestOrder = id => { const o = /^\d{1,9}$/.test(id) ? orders.publicById(id) : null; return o ? orders.guestView(o) : null; };

  /**
   * Khung "Xem như khách" trong trang quản trị: đúng trang khách, nhưng danh sách trống và có xem-thu.js nạp trước để khung không ghi nhớ, không gọi máy chủ.
   * Trang quản trị đưa đơn đang sửa vào khung. Chỉ trang này được nằm trong khung, và chỉ trong trang của chính web.
   */
  const tryPage = eu => (_req, res) => {
    let html = fs.readFileSync(path.join(site.dir, "index.html"), "utf8").replace('<script src="./config.js"></script>', all => `<script src="./xem-thu.js"></script>\n  ${all}`); if (eu) html = euPage(html);
    res.set({ "Cache-Control": "private, max-age=300", "Content-Security-Policy": csp(true, "'self'"), "X-Frame-Options": "SAMEORIGIN", "X-Robots-Tag": "noindex" }).type("html").send(withData(linked(html), eu, { staff: false, orders: [] }));
  };
  app.get("/xem-thu", tryPage(false)); if (two) app.get("/chau-au/xem-thu", tryPage(true));

  if (!web.base) app.get("/moi.html", (_req, res) => res.redirect(302, "/")); // trang xem thử trước ngày 26/12/2026, nay là trang chính
  // Tin, ảnh chia sẻ từ app khác do sw.js nhận ngay trên điện thoại. Lỡ tới đây thì chỉ mở trang nhận, máy chủ không đọc nội dung.
  app.post("/admin.html", (_req, res) => res.redirect(303, `${web.base}/admin.html#chia-se`));
  app.get("/admin.html", (_req, res) => res.set({ "Cache-Control": "no-cache", "Content-Security-Policy": csp(false) }).type("html").send(staffPage()));
  app.get("/ma", (_req, res) => res.set({ "Cache-Control": "no-cache", "Content-Security-Policy": csp(false), "X-Robots-Tag": "noindex" }).type("html").send(linked(pageFile("ma.html"))));
  app.get("/quan-tri", (_req, res) => res.redirect(`${web.base}/admin.html`));
  // Web hai tab đang tắt với khách thì về web chính. Cán bộ vẫn vào trang quản trị được.
  if (two) app.get(["/", "/index.html", "/don/:id", "/chau-au", "/chau-au/don/:id"], (_req, res, next) => (euOn() ? next() : res.redirect(302, "/")));
  // Trang khách, và đường dẫn riêng của từng đơn để gửi Zalo, Facebook có sẵn tên đơn và lương. Đơn đã gỡ thì về trang danh sách.
  app.get(["/", "/index.html", "/don/:id"], (req, res) => {
    const id = req.params.id, o = id ? guestOrder(id) : null; if (id && !o) return res.redirect(302, web.base || "/");
    opened(req); let html = pageFile("index.html"); if (o) html = orderPage(html, o, { ...siteOf(req), path: `${web.base}/don/` });
    html = linked(html); sendPage(res, withData(two ? withTabs(html, false) : html));
  });
  if (two) app.get(["/chau-au", "/chau-au/don/:id"], (req, res) => {
    const id = req.params.id, o = id && /^\d{1,9}$/.test(id) ? euOrders.publicById(id) : null; if (id && !o) return res.redirect(302, `${web.base}/chau-au${/^\d{1,9}$/.test(id) && euOrders.filledById(id) ? "?tuyen-xong=1" : ""}`);
    opened(req); let html = euPage(pageFile("index.html")); if (o) html = orderPage(html, o, { ...siteOf(req), path: `${web.base}/chau-au/don/`, line: euLine(o) });
    sendPage(res, withData(withTabs(linked(html), true), true));
  });
  if (two) {
    // Cho Google: bản đồ trang và trang danh sách toàn chữ của từng bên, chỉ đơn đang tuyển mà khách đang thấy.
    const sidePages = req => [{ path: web.base, list: orders.queryPublic({}, { withCode: false }).map(o => orders.guestView(o)) }, ...(euOn() ? [{ path: `${web.base}/chau-au`, list: euOrders.queryPublic() }] : [])], origin = req => siteOf(req).origin;
    app.get("/sitemap.xml", (req, res) => res.set("Cache-Control", "public, max-age=3600").type("application/xml").send(sitemap(origin(req), sidePages(req))));
    // Trang hướng dẫn chuẩn bị đi: chỉ có mục đã duyệt. Trang riêng của người lao động: máy chủ không biết ai đang mở, dữ liệu chỉ tới khi máy họ đưa đúng mã phiên.
    app.get(["/chuan-bi", "/chau-au/chuan-bi"], (req, res) => {
      const eu = req.path.startsWith("/chau-au"), side = eu ? "chau_au" : "dai_loan", home = `${web.base}${eu ? "/chau-au" : ""}`, sections = guide.public(side); if (!euOn() || !sections.length) return res.redirect(302, euOn() ? home : "/");
      const more = guide.public(eu ? "dai_loan" : "chau_au").length ? [`${web.base}${eu ? "" : "/chau-au"}/chuan-bi`, `Chuẩn bị đi ${eu ? "Đài Loan" : "châu Âu"}`] : null; opened(req); sendPage(res, guidePage({ ...siteOf(req), home, side, sections, other: more, css: `${site.base}/ho-so.css?v=${stamp("ho-so.css")}` }));
    });
    app.get("/ho-so", (_req, res) => res.set({ "Cache-Control": "no-cache", "Content-Security-Policy": csp(false), "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" }).type("html").send(linked(pageFile("ho-so.html"))));
    const css = () => `${site.base}/danh-sach.css?v=${stamp("danh-sach.css")}`;
    app.get(["/danh-sach", "/chau-au/danh-sach"], (req, res) => {
      if (!euOn()) return res.redirect(302, "/"); const eu = req.path.startsWith("/chau-au"), [tw, au] = sidePages(req), more = euOrders.wider(), abroad = more ? "châu Âu và nước khác" : "châu Âu";
      const own = eu ? { ...au, title: `Tất cả đơn hàng đi làm việc tại ${abroad}`, intro: "Lương ghi đúng theo tin tuyển dụng.", group: o => o.country, line: euLine, other: [`${web.base}/danh-sach`, "Xem đơn đi Đài Loan"] } : { ...tw, title: "Tất cả đơn hàng đi làm việc tại Đài Loan", intro: "Lương ghi đúng theo tin tuyển dụng.", group: o => o.county || o.region, other: [`${web.base}/chau-au/danh-sach`, `Xem đơn đi ${abroad}`] };
      opened(req); sendPage(res, listPage({ ...siteOf(req), ...own, css: css() }));
    });
  }
  if (two) app.get(`/${ALL_JS}`, (req, res) => {
    const files = staffFiles(), v = allStamp(files); if (!site.all || site.all.v !== v) { const body = Buffer.from(files.map(f => `/* ${f} */\n${fs.readFileSync(path.join(site.dir, f), "utf8")}`).join("\n;\n")); site.all = { v, body, gz: zlib.gzipSync(body, { level: 9 }) }; }
    const gz = /\bgzip\b/.test(String(req.headers["accept-encoding"] || "")); res.vary("Accept-Encoding"); res.set("Cache-Control", req.query.v === v ? KEEP_FILE : "no-cache"); if (gz) res.set("Content-Encoding", "gzip"); res.type("js").send(gz ? site.all.gz : site.all.body);
  });
  // Địa chỉ có đúng dấu phiên bản thì nội dung không bao giờ đổi: máy khách giữ luôn, lần sau mở web không phải hỏi lại máy chủ. Dấu cũ hay không có dấu thì vẫn phải hỏi.
  app.use((req, res, next) => { const m = /^\/([\w-]+\.(?:js|css))$/.exec(req.path); if (m && req.query.v && req.query.v === stamp(m[1])) res.locals.keep = KEEP_FILE;
    if (web.base && req.path === "/sw.js") res.set("Service-Worker-Allowed", web.base); // cho phần chạy nền lo cả địa chỉ /hai-ben không có dấu / ở cuối
    next(); }, compressedFiles(site.dir),
    express.static(site.dir, { index: false, redirect: false, setHeaders: (res, f) => { res.set("Cache-Control", f.endsWith(".woff2") ? KEEP_FILE : res.locals.keep || "no-cache"); // tệp chữ không đổi nội dung, đổi thì đặt tên khác
      if (f.endsWith(".html")) res.set("Content-Security-Policy", csp(!f.endsWith("admin.html"))); } }));
  app.use((_req, res) => res.status(404).type("text/plain; charset=utf-8").send("Không tìm thấy trang."));

  app.use((err, req, res, _next) => {
    if (err instanceof AppError) return res.status(err.status).json({ error: err.message, code: err.code || undefined, ...(err.extra || {}) });
    if (err.type === "entity.too.large") return res.status(413).json({ error: "Nội dung gửi lên quá lớn." });
    if (err.type === "entity.parse.failed" || err.status === 400) return res.status(400).json({ error: "Dữ liệu gửi lên không đúng định dạng." });
    const ref = crypto.randomBytes(3).toString("hex");
    s.log(`[LỖI ${ref}] ${req.method} ${req.path}:`, err);
    res.status(500).json({ error: `Máy chủ gặp lỗi (mã ${ref}). Vui lòng thử lại hoặc báo quản trị viên.` });
  });
  if (!web.base) return app;
  // Web hai tab nằm trọn dưới /hai-ben. Mở thẳng cổng của nó (khi thử trên máy) thì đưa vào đúng chỗ.
  const outer = newApp(); outer.locals.routes = routes; outer.use(web.base, app); outer.use((_req, res) => res.redirect(302, web.base)); return outer;
}

module.exports = { createApp };
