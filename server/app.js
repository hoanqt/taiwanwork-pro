const path = require("path");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const db = require("./db");
const {
  verifyPassword,
  signToken,
  optionalAuth,
  requireAuth,
  requireAdmin,
  requireAgentOrAuth,
  maskPhone
} = require("./auth");
const { parseOrderSmart } = require("../agents/parser");
const { handleChatMessage } = require("./ai-chat");
const {
  ingestWithAIDedup,
  scanWatchSources,
  scanZaloGroupHistory,
  scanMultipleZaloGroupsHistory,
  getScannerStatus
} = require("./scanner");

function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "15mb" }));

  // Ephemeral in-memory stores for Zalo QR login sessions, Zalo OTP & Phone-Zalo Login OTP
  const zaloQrSessions = new Map();
  const zaloOtpChallenges = new Map();
  const phoneLoginOtps = new Map();

  function requireZaloSetupForOfficer(req, res, next) {
    if (req.isAgent || !req.user || req.user.role === "admin") return next();
    const setup = db.getZaloSetupStatus(req.user);
    if (!setup || !setup.ready) {
      return res.status(428).json({
        error: !setup?.connected
          ? "Cán bộ tuyển dụng bắt buộc đăng nhập nick Zalo và chọn ít nhất 1 nhóm Zalo trước khi thao tác."
          : "Cán bộ tuyển dụng bắt buộc chọn ít nhất 1 nhóm Zalo theo dõi trước khi thao tác.",
        code: "ZALO_SETUP_REQUIRED",
        zalo_setup: setup
      });
    }
    next();
  }

  function syncOfficerSelectedIds(userId) {
    const conn = db.getZaloConnection(userId);
    if (!conn.connected) return;
    const enabledZaloTargets = db.listWatchSources(userId)
      .filter(s => s.source_type === "zalo" && s.enabled)
      .map(s => s.target);
    db.saveZaloConnection(userId, { selected_group_ids: enabledZaloTargets });
  }

  // Ensure SQLite DB is initialized before handling API routes
  app.use("/api", async (_req, _res, next) => {
    try {
      await db.initDb();
      next();
    } catch (err) {
      next(err);
    }
  });

  // Health & metadata
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      service: "TaiwanWork Pro",
      regions: db.TAIWAN_REGIONS,
      industries: db.INDUSTRIES,
      llmEnabled: Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY)
    });
  });

  // =========================================================================
  // AUTH & OFFICERS (MODULE 1 — PHONE-ZALO LOGIN & OFFICER APPLICATIONS)
  // =========================================================================
  app.post("/api/auth/login", (req, res) => {
    const { identifier, phone, email, password } = req.body || {};
    const loginKey = String(identifier || phone || email || "").trim();
    if (!loginKey || !password) {
      return res.status(400).json({ error: "Vui lòng nhập đầy đủ số điện thoại Zalo (hoặc email) và mật khẩu." });
    }
    const user = db.getUserByIdentifier(loginKey);
    if (!user) {
      const digits = db.normalizePhone(loginKey);
      if (digits.length >= 9 && digits.length <= 11) {
        const appRow = db.getLatestApplicationByPhone(digits);
        if (appRow && appRow.status === "pending") {
          return res.status(403).json({
            error: `Số điện thoại Zalo ${digits} đã gửi yêu cầu đăng ký làm Cán bộ tuyển dụng và đang chờ Admin duyệt.`,
            code: "APPLICATION_PENDING",
            application: appRow
          });
        }
        if (appRow && appRow.status === "rejected") {
          return res.status(403).json({
            error: `Yêu cầu đăng ký của SĐT Zalo ${digits} chưa được duyệt${appRow.reject_reason ? `: ${appRow.reject_reason}` : "."}`,
            code: "APPLICATION_REJECTED",
            application: appRow
          });
        }
      }
      return res.status(401).json({ error: "Số điện thoại Zalo / Email hoặc mật khẩu không đúng." });
    }
    if (!verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Số điện thoại Zalo / Email hoặc mật khẩu không đúng." });
    }
    const token = signToken({ id: user.id, email: user.email, role: user.role, name: user.name, phone: user.phone });
    res.json({
      token,
      user: db.formatUserPublic(user, true),
      zalo_setup: db.getZaloSetupStatus(user)
    });
  });

  app.post("/api/auth/phone-zalo/request-otp", (req, res) => {
    const digits = db.normalizePhone(req.body?.phone || "");
    if (digits.length < 9 || digits.length > 11 || !digits.startsWith("0")) {
      return res.status(400).json({ error: "Vui lòng nhập số điện thoại Việt Nam có đăng ký Zalo (VD: 09xxxxxxxx)." });
    }
    const user = db.getUserByPhone(digits);
    if (!user) {
      const appRow = db.getLatestApplicationByPhone(digits);
      if (appRow && appRow.status === "pending") {
        return res.status(403).json({
          error: `Hồ sơ đăng ký Cán bộ của SĐT Zalo ${digits} (${appRow.name}) đang chờ Quản trị viên (Admin) duyệt.`,
          code: "APPLICATION_PENDING",
          application: appRow
        });
      }
      if (appRow && appRow.status === "rejected") {
        return res.status(403).json({
          error: `Yêu cầu đăng ký Cán bộ của SĐT ${digits} đã bị từ chối${appRow.reject_reason ? `: ${appRow.reject_reason}` : "."} Bạn có thể gửi lại hồ sơ mới.`,
          code: "APPLICATION_REJECTED",
          application: appRow
        });
      }
      return res.status(404).json({
        error: `Số điện thoại Zalo ${digits} chưa được đăng ký làm Cán bộ tuyển dụng. Hãy chọn tab "Đăng ký làm Cán bộ" để gửi yêu cầu cho Admin duyệt.`,
        code: "PHONE_NOT_REGISTERED"
      });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = Date.now() + 180 * 1000;
    phoneLoginOtps.set(digits, { phone: digits, userId: user.id, code, expiresAt });
    res.json({
      ok: true,
      phone: digits,
      phone_masked: maskPhone(digits),
      user_name: user.name,
      role: user.role,
      zalo_url: user.zalo_url || `https://zalo.me/${digits}`,
      expires_in: 180,
      demo_otp: process.env.ZALO_SMS_PROD === "true" ? undefined : code
    });
  });

  app.post("/api/auth/phone-zalo/verify-otp", (req, res) => {
    const digits = db.normalizePhone(req.body?.phone || "");
    const otp = String(req.body?.otp || "").trim();
    const ch = phoneLoginOtps.get(digits);
    if (!ch) {
      return res.status(400).json({ error: "Chưa có mã OTP Zalo nào được gửi cho số điện thoại này. Vui lòng bấm Nhận mã OTP Zalo." });
    }
    if (Date.now() > ch.expiresAt) {
      phoneLoginOtps.delete(digits);
      return res.status(410).json({ error: "Mã OTP Zalo đã hết hạn. Vui lòng gửi lại mã mới." });
    }
    if (otp !== ch.code) {
      return res.status(401).json({ error: "Mã OTP Zalo không đúng. Vui lòng kiểm tra lại." });
    }
    phoneLoginOtps.delete(digits);
    const user = db.getUserById(ch.userId) || db.getUserByPhone(digits);
    if (!user) return res.status(404).json({ error: "Tài khoản không còn tồn tại." });
    const token = signToken({ id: user.id, email: user.email, role: user.role, name: user.name, phone: user.phone });
    res.json({
      token,
      user: db.formatUserPublic(user, true),
      zalo_setup: db.getZaloSetupStatus(user)
    });
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    const user = db.getUserById(req.user.id);
    if (!user) return res.status(404).json({ error: "Tài khoản không tồn tại." });
    res.json({
      user: db.formatUserPublic(user, true),
      zalo_setup: db.getZaloSetupStatus(user)
    });
  });

  // Public: Gửi yêu cầu đăng ký làm Cán bộ tuyển dụng (chờ Admin duyệt)
  app.post("/api/officer-applications", (req, res) => {
    try {
      const created = db.createOfficerApplication(req.body || {});
      res.status(201).json({
        ok: true,
        application: created,
        message: "Đã gửi yêu cầu đăng ký làm Cán bộ tuyển dụng! Hồ sơ của bạn đang chờ Admin xét duyệt."
      });
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  // Public: Tra cứu trạng thái duyệt hồ sơ theo SĐT Zalo
  app.get("/api/officer-applications/check", (req, res) => {
    const digits = db.normalizePhone(req.query.phone || "");
    if (digits.length < 9 || digits.length > 11) {
      return res.status(400).json({ error: "Vui lòng nhập số điện thoại Zalo hợp lệ để tra cứu." });
    }
    const existingUser = db.getUserByPhone(digits);
    const latestApp = db.getLatestApplicationByPhone(digits);
    if (existingUser) {
      return res.json({
        status: "approved",
        message: `Tài khoản Cán bộ "${existingUser.name}" (${digits}) đã được duyệt và sẵn sàng đăng nhập bằng SĐT Zalo!`,
        officer_name: existingUser.name,
        application: latestApp
      });
    }
    if (!latestApp) {
      return res.json({
        status: "not_found",
        message: `Chưa tìm thấy hồ sơ đăng ký nào với SĐT Zalo ${digits}.`
      });
    }
    const msgMap = {
      pending: `Hồ sơ của ${latestApp.name} (${digits}) đang CHỜ ADMIN DUYỆT.`,
      approved: `Hồ sơ của ${latestApp.name} đã ĐƯỢC DUYỆT! Bạn có thể đăng nhập ngay bằng SĐT Zalo.`,
      rejected: `Hồ sơ của ${latestApp.name} chưa được duyệt${latestApp.reject_reason ? `: ${latestApp.reject_reason}` : "."}`
    };
    res.json({
      status: latestApp.status,
      message: msgMap[latestApp.status] || "Đã ghi nhận hồ sơ.",
      application: latestApp
    });
  });

  // Admin: Danh sách yêu cầu đăng ký Cán bộ tuyển dụng
  app.get("/api/officer-applications", requireAuth, requireAdmin, (req, res) => {
    const all = db.listOfficerApplications({ status: "all" });
    const status = req.query.status || "all";
    const applications = status === "all" ? all : all.filter(a => a.status === status);
    const pendingCount = all.filter(a => a.status === "pending").length;
    res.json({ count: applications.length, pending_count: pendingCount, applications });
  });

  // Admin: Duyệt yêu cầu đăng ký làm Cán bộ tuyển dụng
  app.post("/api/officer-applications/:id/approve", requireAuth, requireAdmin, (req, res) => {
    try {
      const result = db.approveOfficerApplication(req.params.id, req.user);
      res.json({
        ok: true,
        ...result,
        message: `Đã duyệt ${result.officer.name} (${result.application.phone}) trở thành Cán bộ tuyển dụng!`
      });
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  // Admin: Từ chối yêu cầu đăng ký làm Cán bộ tuyển dụng
  app.post("/api/officer-applications/:id/reject", requireAuth, requireAdmin, (req, res) => {
    try {
      const updated = db.rejectOfficerApplication(req.params.id, req.user, req.body?.reason || "");
      res.json({
        ok: true,
        application: updated,
        message: `Đã từ chối yêu cầu đăng ký của ${updated.name}.`
      });
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  app.post("/api/auth/register", requireAuth, requireAdmin, (req, res) => {
    const { email, password, name, phone, role, title, facebook_url, regions, bio, working_hours } = req.body || {};
    const digits = db.normalizePhone(phone || "");
    if (!name || digits.length < 9 || digits.length > 11) {
      return res.status(400).json({ error: "Cần nhập họ tên và số điện thoại Zalo hợp lệ (9–11 chữ số)." });
    }
    if (db.getUserByPhone(digits)) {
      return res.status(409).json({ error: "Số điện thoại này đã tồn tại trong hệ thống." });
    }
    const finalEmail = String(email || "").trim().toLowerCase() || `cb.${digits}@taiwanwork.vn`;
    if (db.getUserByEmail(finalEmail)) {
      return res.status(409).json({ error: "Email này đã tồn tại trong hệ thống." });
    }
    const created = db.createOfficer({
      email: finalEmail,
      password: password || "Canbo@123",
      name,
      phone: digits,
      role,
      title,
      facebook_url,
      regions,
      bio,
      working_hours
    });
    res.status(201).json({ officer: created });
  });

  app.get("/api/officers", optionalAuth, (req, res) => {
    const includePrivate = Boolean(req.user);
    const officers = db.listOfficers(includePrivate);
    const allOrders = db.queryOrders({ includePending: includePrivate });
    const enriched = officers.map(off => {
      const mine = allOrders.filter(o => o.officer_id === off.id);
      return {
        ...off,
        total_orders: mine.length,
        open_orders: mine.filter(o => o.status === "open" || o.status === "urgent").length
      };
    });
    res.json({ officers: enriched });
  });

  app.patch("/api/officers/:id", requireAuth, (req, res) => {
    const targetId = req.params.id;
    if (req.user.role !== "admin" && req.user.id !== targetId) {
      return res.status(403).json({ error: "Bạn chỉ có thể cập nhật hồ sơ của chính mình." });
    }
    const updated = db.updateOfficer(targetId, req.body || {});
    if (!updated) return res.status(404).json({ error: "Không tìm thấy cán bộ." });
    res.json({ officer: updated });
  });

  // =========================================================================
  // ORDERS CRUD & FILTERING (MODULE 1)
  // =========================================================================
  app.get("/api/orders", optionalAuth, (req, res) => {
    const canSeePending = Boolean(req.user) && (req.query.includePending === "true" || req.query.status === "pending");
    const orders = db.queryOrders({
      q: req.query.q,
      region: req.query.region,
      county: req.query.county,
      industry: req.query.industry,
      status: req.query.status,
      gender: req.query.gender,
      age: req.query.age,
      height: req.query.height,
      weight: req.query.weight,
      minBaseSalary: req.query.minBaseSalary,
      minTotalIncome: req.query.minTotalIncome,
      tattoo: req.query.tattoo,
      short: req.query.short,
      couple: req.query.couple,
      returnee: req.query.returnee,
      noExp: req.query.noExp,
      lowFee: req.query.lowFee,
      fastFlight: req.query.fastFlight,
      officerId: req.query.officerId,
      sort: req.query.sort,
      includePending: canSeePending
    });
    const safeOrders = req.user
      ? orders
      : orders.map(({ source_group_name, source_group_id, source_sender_name, source_sender_zalo, ...pub }) => pub);
    res.json({ count: safeOrders.length, orders: safeOrders });
  });

  app.get("/api/orders/:id", optionalAuth, (req, res) => {
    const order = db.getOrderById(req.params.id);
    if (!order) return res.status(404).json({ error: "Không tìm thấy đơn hàng." });
    if (order.status === "pending" && !req.user) {
      return res.status(403).json({ error: "Đơn hàng đang chờ kiểm duyệt." });
    }
    if (!req.user) {
      const { source_group_name, source_group_id, source_sender_name, source_sender_zalo, ...pub } = order;
      return res.json({ order: pub });
    }
    res.json({ order });
  });

  app.post("/api/orders", requireAuth, requireZaloSetupForOfficer, (req, res) => {
    const payload = { ...(req.body || {}) };
    if (!payload.title) {
      return res.status(400).json({ error: "Thiếu tên đơn hàng." });
    }
    if (req.user.role !== "admin") {
      payload.officer_id = req.user.id;
    } else if (!payload.officer_id) {
      payload.officer_id = req.user.id;
    }
    payload.source = payload.source || "web";
    const order = db.createOrder(payload);
    res.status(201).json({ order });
  });

  app.patch("/api/orders/:id", requireAuth, (req, res) => {
    const existing = db.getOrderById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Không tìm thấy đơn hàng." });
    if (req.user.role !== "admin" && existing.officer_id !== req.user.id) {
      return res.status(403).json({ error: "Bạn không có quyền sửa đơn của cán bộ khác." });
    }
    const updated = db.updateOrder(req.params.id, req.body || {});
    res.json({ order: updated });
  });

  app.delete("/api/orders/:id", requireAuth, (req, res) => {
    const existing = db.getOrderById(req.params.id);
    if (!existing) return res.status(404).json({ error: "Không tìm thấy đơn hàng." });
    if (req.user.role !== "admin" && existing.officer_id !== req.user.id) {
      return res.status(403).json({ error: "Bạn không có quyền xóa đơn này." });
    }
    db.deleteOrder(req.params.id);
    res.json({ deleted: true, id: req.params.id });
  });

  // =========================================================================
  // AGENT INGESTION & ZALO WEBHOOK (MODULE 2)
  // =========================================================================
  app.post("/api/orders/parse-preview", requireAuth, async (req, res) => {
    const { rawText, defaultStatus, officerId } = req.body || {};
    if (!rawText || !String(rawText).trim()) {
      return res.status(400).json({ error: "Vui lòng dán nội dung đơn hàng." });
    }
    const chunks = String(rawText).split(/\n\s*(?:---|===)\s*\n/).map(c => c.trim()).filter(c => c.length > 12);
    const parsed = [];
    for (const chunk of chunks) {
      parsed.push(await parseOrderSmart(chunk, { defaultStatus: defaultStatus || "open", officerId: officerId || req.user.id }));
    }
    res.json({ count: parsed.length, parsed });
  });

  app.post("/api/orders/ingest", requireAgentOrAuth, requireZaloSetupForOfficer, async (req, res) => {
    try {
      const body = req.body || {};
      const source = body.source || "agent_local";
      const sourceRef = body.source_ref || "";
      const officerId = body.officer_id || (req.user ? req.user.id : undefined);
      const defaultStatus = body.status || (source === "agent_zalo" ? "pending" : "open");

      const result = await ingestWithAIDedup({
        rawText: body.raw_text || "",
        structuredBody: body.title ? body : null,
        source,
        sourceRef,
        sourceGroupName: body.source_group_name || "",
        sourceGroupId: body.source_group_id || "",
        sourceSenderName: body.source_sender_name || (req.user ? req.user.name : ""),
        sourceSenderZalo: body.source_sender_zalo || "",
        officerId,
        defaultStatus,
        imageBase64: body.image_base64,
        imageMimeType: body.image_mime_type,
        skipDedup: Boolean(body.force_publish)
      });

      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (err) {
      db.logIngest({
        agent_type: req.body?.source || "agent",
        source_ref: req.body?.source_ref || "",
        order_id: "",
        status: "error",
        message: err.message
      });
      res.status(500).json({ error: "Lỗi xử lý đơn hàng từ Agent: " + err.message });
    }
  });

  // Zalo Webhook Receiver (cho Extension / Zalo Bot / Agent B forward trực tiếp, có AI chống trùng)
  app.post("/api/webhooks/zalo", requireAgentOrAuth, async (req, res) => {
    try {
      const { group_id, group_name, sender_name, sender_zalo, text, officer_id, auto_publish } = req.body || {};
      if (!text || String(text).trim().length < 20) {
        return res.json({ ignored: true, reason: "Tin nhắn quá ngắn, không phải đơn hàng." });
      }
      const keywords = ["tuyen", "luong", "dai bac", "dai trung", "dai nam", "tang ca", "dai te", "cong ty", "ms ", "dao vien", "cao hung"];
      const norm = String(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
      const hitCount = keywords.filter(k => norm.includes(k)).length;
      if (hitCount < 2) {
        return res.json({ ignored: true, reason: "Không đủ từ khóa đơn hàng tuyển dụng." });
      }

      const defaultStatus = auto_publish ? "open" : "pending";
      const result = await ingestWithAIDedup({
        rawText: text,
        source: "agent_zalo",
        sourceRef: `Zalo:${group_name || group_id || "unknown"} (${sender_name || "CTV"})`,
        sourceGroupName: group_name || group_id || "Nhóm Zalo",
        sourceGroupId: group_id || "",
        sourceSenderName: sender_name || "Thành viên nhóm Zalo",
        sourceSenderZalo: sender_zalo || "",
        officerId: officer_id,
        defaultStatus
      });

      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (err) {
      res.status(500).json({ error: "Lỗi xử lý tin Zalo: " + err.message });
    }
  });

  // =========================================================================
  // ZALO ACCOUNT LOGIN, GROUP SELECTION & POSTING HISTORY
  // =========================================================================
  app.get("/api/zalo-auth/status", requireAuth, (req, res) => {
    const user = db.getUserById(req.user.id) || req.user;
    res.json({ zalo_setup: db.getZaloSetupStatus(user) });
  });

  app.post("/api/zalo-auth/qr/start", requireAuth, (req, res) => {
    const sessionId = "zqr-" + crypto.randomBytes(8).toString("hex");
    const expiresAt = Date.now() + 120 * 1000;
    const qrPayload = `zalo://login/taiwanwork?sid=${sessionId}&uid=${encodeURIComponent(req.user.id)}&exp=${expiresAt}`;
    zaloQrSessions.set(sessionId, {
      sessionId,
      officerId: req.user.id,
      qrPayload,
      expiresAt,
      status: "waiting"
    });
    res.json({
      ok: true,
      session_id: sessionId,
      qr_payload: qrPayload,
      expires_in: 120,
      expires_at: new Date(expiresAt).toISOString()
    });
  });

  app.post("/api/zalo-auth/qr/confirm", requireAuth, (req, res) => {
    const { session_id, zalo_name, zalo_phone } = req.body || {};
    const sess = session_id ? zaloQrSessions.get(session_id) : null;
    if (!sess || sess.officerId !== req.user.id) {
      return res.status(400).json({ error: "Phiên mã QR Zalo không tồn tại hoặc đã hết hạn. Vui lòng tạo mã QR mới." });
    }
    if (Date.now() > sess.expiresAt) {
      zaloQrSessions.delete(session_id);
      return res.status(410).json({ error: "Mã QR Zalo đã hết hạn. Vui lòng tạo mã QR mới." });
    }
    const officer = db.getUserById(req.user.id);
    const digits = String(zalo_phone || officer?.phone || "").replace(/\D/g, "");
    const cleanName = String(zalo_name || officer?.name || req.user.name).trim();
    const uid = "zalo_" + crypto.createHash("sha1").update(`${req.user.id}:${digits || cleanName}`).digest("hex").slice(0, 10);
    const sessionToken = "zsess_" + crypto.randomBytes(16).toString("hex");
    zaloQrSessions.delete(session_id);

    const conn = db.saveZaloConnection(req.user.id, {
      zalo_name: cleanName,
      zalo_phone: digits,
      zalo_uid: uid,
      login_method: "qr",
      session_token: sessionToken,
      logged_in_at: new Date().toISOString(),
      mode: "zalo_qr_session",
      connected: true
    });
    const groups = db.listDiscoveredZaloGroups(req.user.id);
    res.json({
      ok: true,
      connection: conn,
      groups,
      zalo_setup: db.getZaloSetupStatus(officer || req.user)
    });
  });

  app.post("/api/zalo-auth/otp/request", requireAuth, (req, res) => {
    const { zalo_phone, zalo_name } = req.body || {};
    const digits = String(zalo_phone || "").replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 11) {
      return res.status(400).json({ error: "Vui lòng nhập số điện thoại nick Zalo hợp lệ (9–11 chữ số)." });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = Date.now() + 180 * 1000;
    zaloOtpChallenges.set(req.user.id, {
      phone: digits,
      zalo_name: String(zalo_name || "").trim(),
      code,
      expiresAt
    });
    res.json({
      ok: true,
      phone_masked: maskPhone(digits),
      expires_in: 180,
      demo_otp: process.env.ZALO_SMS_PROD === "true" ? undefined : code
    });
  });

  app.post("/api/zalo-auth/otp/verify", requireAuth, (req, res) => {
    const { zalo_phone, otp, zalo_name } = req.body || {};
    const ch = zaloOtpChallenges.get(req.user.id);
    if (!ch) {
      return res.status(400).json({ error: "Chưa có mã OTP nào được gửi. Vui lòng bấm Nhận mã xác thực Zalo." });
    }
    if (Date.now() > ch.expiresAt) {
      zaloOtpChallenges.delete(req.user.id);
      return res.status(410).json({ error: "Mã OTP Zalo đã hết hạn. Vui lòng yêu cầu mã mới." });
    }
    const digits = String(zalo_phone || ch.phone).replace(/\D/g, "");
    if (digits !== ch.phone || String(otp || "").trim() !== ch.code) {
      return res.status(401).json({ error: "Mã OTP Zalo không đúng. Vui lòng kiểm tra lại." });
    }
    zaloOtpChallenges.delete(req.user.id);
    const officer = db.getUserById(req.user.id);
    const cleanName = String(zalo_name || ch.zalo_name || officer?.name || req.user.name).trim();
    const uid = "zalo_" + crypto.createHash("sha1").update(`${req.user.id}:${digits}`).digest("hex").slice(0, 10);
    const sessionToken = "zsess_" + crypto.randomBytes(16).toString("hex");

    const conn = db.saveZaloConnection(req.user.id, {
      zalo_name: cleanName,
      zalo_phone: digits,
      zalo_uid: uid,
      login_method: "otp",
      session_token: sessionToken,
      logged_in_at: new Date().toISOString(),
      mode: "zalo_otp_session",
      connected: true
    });
    const groups = db.listDiscoveredZaloGroups(req.user.id);
    res.json({
      ok: true,
      connection: conn,
      groups,
      zalo_setup: db.getZaloSetupStatus(officer || req.user)
    });
  });

  app.post("/api/zalo-auth/cookie", requireAuth, (req, res) => {
    const { zalo_name, zalo_phone, imei, cookie } = req.body || {};
    if (!cookie || String(cookie).trim().length < 10) {
      return res.status(400).json({ error: "Vui lòng dán Cookie phiên Zalo Web hợp lệ (tối thiểu 10 ký tự)." });
    }
    const officer = db.getUserById(req.user.id);
    const digits = String(zalo_phone || officer?.phone || "").replace(/\D/g, "");
    const cleanName = String(zalo_name || officer?.name || req.user.name).trim();
    const uid = "zalo_" + crypto.createHash("sha1").update(`${req.user.id}:${imei || digits || cleanName}`).digest("hex").slice(0, 10);
    const sessionToken = "zca_" + crypto.createHash("sha256").update(String(cookie)).digest("hex").slice(0, 24);

    const conn = db.saveZaloConnection(req.user.id, {
      zalo_name: cleanName,
      zalo_phone: digits,
      zalo_uid: uid,
      login_method: "cookie",
      session_token: sessionToken,
      logged_in_at: new Date().toISOString(),
      mode: "zca_unofficial",
      connected: true
    });
    const groups = db.listDiscoveredZaloGroups(req.user.id);
    res.json({
      ok: true,
      connection: conn,
      groups,
      zalo_setup: db.getZaloSetupStatus(officer || req.user)
    });
  });

  app.post("/api/zalo-auth/logout", requireAuth, (req, res) => {
    const officer = db.getUserById(req.user.id) || req.user;
    const conn = db.disconnectZaloConnection(req.user.id);
    res.json({
      ok: true,
      connection: conn,
      zalo_setup: db.getZaloSetupStatus(officer)
    });
  });

  app.get("/api/zalo-auth/groups", requireAuth, (req, res) => {
    const conn = db.getZaloConnection(req.user.id);
    if (!conn.connected) {
      return res.status(400).json({
        error: "Vui lòng đăng nhập nick Zalo trước để tải danh sách nhóm Zalo.",
        code: "ZALO_NOT_LOGGED_IN"
      });
    }
    const groups = db.listDiscoveredZaloGroups(req.user.id);
    const officer = db.getUserById(req.user.id) || req.user;
    res.json({
      ok: true,
      connection: conn,
      groups,
      zalo_setup: db.getZaloSetupStatus(officer)
    });
  });

  app.post("/api/zalo-auth/select-groups", requireAuth, async (req, res) => {
    try {
      const { groups, auto_scan_30m, ai_dedup, scan_days, rescan_history } = req.body || {};
      if (auto_scan_30m !== undefined || ai_dedup !== undefined) {
        db.saveZaloConnection(req.user.id, {
          auto_scan_30m: auto_scan_30m !== false,
          ai_dedup: ai_dedup !== false
        });
      }
      const result = db.syncSelectedZaloGroups(req.user.id, groups);
      const days = Math.max(1, Math.min(30, Number(scan_days) || 3));
      const toScan = rescan_history
        ? result.selected_groups
        : (result.newly_added_groups && result.newly_added_groups.length > 0 ? result.newly_added_groups : []);
      const history_scan = toScan.length > 0
        ? await scanMultipleZaloGroupsHistory(toScan, { days, publishDirectly: true })
        : {
            days,
            cutoffAt: new Date(Date.now() - days * 86400000).toISOString(),
            scannedGroups: 0,
            scannedMessages: 0,
            olderSkipped: 0,
            created: 0,
            updated: 0,
            duplicatesSkipped: 0,
            publishedOrders: [],
            details: []
          };
      const refreshedSelected = result.selected_groups.map(s => db.getWatchSourceById(s.id) || s);
      const officer = db.getUserById(req.user.id) || req.user;
      res.json({
        ok: true,
        connection: result.connection,
        selected_groups: refreshedSelected,
        newly_added_count: (result.newly_added_groups || []).length,
        history_scan,
        zalo_setup: db.getZaloSetupStatus(officer)
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get("/api/zalo-connection", requireAuth, (req, res) => {
    const officer = db.getUserById(req.user.id) || req.user;
    res.json({
      connection: db.getZaloConnection(req.user.id),
      zalo_setup: db.getZaloSetupStatus(officer)
    });
  });

  app.post("/api/zalo-connection", requireAuth, (req, res) => {
    const conn = db.saveZaloConnection(req.user.id, req.body || {});
    const officer = db.getUserById(req.user.id) || req.user;
    res.json({
      ok: true,
      connection: conn,
      zalo_setup: db.getZaloSetupStatus(officer)
    });
  });

  app.get("/api/posting-history", requireAuth, (req, res) => {
    const officerId = req.user.role === "admin" ? null : req.user.id;
    const history = db.queryPostingHistory({
      q: req.query.q || "",
      group: req.query.group || "",
      status: req.query.status || "all",
      officerId
    });
    res.json({ count: history.length, history });
  });

  // =========================================================================
  // WATCH SOURCES (THƯ MỤC & NHÓM ZALO TỰ QUÉT MỖI 30 PHÚT)
  // =========================================================================
  app.get("/api/watch-sources", requireAgentOrAuth, (req, res) => {
    const officerId = req.user && req.user.role !== "admin" ? req.user.id : null;
    res.json({
      sources: db.listWatchSources(officerId),
      scanner: getScannerStatus()
    });
  });

  app.post("/api/watch-sources", requireAuth, async (req, res) => {
    try {
      const { source_type, name, target, file_types, default_status, interval_minutes, ai_dedup, scan_days } = req.body || {};
      if (!target || !String(target).trim()) {
        return res.status(400).json({ error: "Vui lòng nhập đường dẫn thư mục hoặc ID/Tên nhóm Zalo." });
      }
      const isZalo = source_type === "zalo";
      const created = db.createWatchSource({
        officer_id: req.user.id,
        source_type: isZalo ? "zalo" : "folder",
        name: name || target,
        target,
        file_types: file_types || ["word", "pdf", "image", "txt"],
        default_status: default_status || "open",
        interval_minutes: Number(interval_minutes) || 30,
        ai_dedup: ai_dedup !== false
      });
      let history_scan = null;
      let latestSource = created;
      if (isZalo) {
        syncOfficerSelectedIds(req.user.id);
        const days = Math.max(1, Math.min(30, Number(scan_days) || 3));
        history_scan = await scanZaloGroupHistory({ source: created, days, publishDirectly: true });
        latestSource = db.getWatchSourceById(created.id) || created;
      }
      const officer = db.getUserById(req.user.id) || req.user;
      res.status(201).json({
        source: latestSource,
        history_scan,
        zalo_setup: db.getZaloSetupStatus(officer)
      });
    } catch (err) {
      res.status(500).json({ error: "Lỗi thêm nguồn theo dõi: " + err.message });
    }
  });

  app.patch("/api/watch-sources/:id", requireAuth, (req, res) => {
    const cur = db.getWatchSourceById(req.params.id);
    if (!cur) return res.status(404).json({ error: "Không tìm thấy nguồn theo dõi." });
    if (req.user.role !== "admin" && cur.officer_id !== req.user.id) {
      return res.status(403).json({ error: "Bạn không có quyền sửa nguồn của cán bộ khác." });
    }
    const updated = db.updateWatchSource(req.params.id, req.body || {});
    if (cur.source_type === "zalo") syncOfficerSelectedIds(cur.officer_id);
    const officer = db.getUserById(req.user.id) || req.user;
    res.json({ source: updated, zalo_setup: db.getZaloSetupStatus(officer) });
  });

  app.delete("/api/watch-sources/:id", requireAuth, (req, res) => {
    const cur = db.getWatchSourceById(req.params.id);
    if (!cur) return res.status(404).json({ error: "Không tìm thấy nguồn theo dõi." });
    if (req.user.role !== "admin" && cur.officer_id !== req.user.id) {
      return res.status(403).json({ error: "Bạn không có quyền xóa nguồn này." });
    }
    db.deleteWatchSource(req.params.id);
    if (cur.source_type === "zalo") syncOfficerSelectedIds(cur.officer_id);
    const officer = db.getUserById(req.user.id) || req.user;
    res.json({ deleted: true, id: req.params.id, zalo_setup: db.getZaloSetupStatus(officer) });
  });

  app.post("/api/watch-sources/scan", requireAuth, requireZaloSetupForOfficer, async (req, res) => {
    try {
      const officerId = req.user.role === "admin" ? null : req.user.id;
      const sourceId = req.body?.source_id || null;
      const report = await scanWatchSources({ officerId, sourceId });
      res.json({ ok: true, report, scanner: getScannerStatus() });
    } catch (err) {
      res.status(500).json({ error: "Lỗi quét nguồn tự động: " + err.message });
    }
  });

  app.get("/api/ingest-logs", requireAuth, (_req, res) => {
    res.json({ logs: db.listIngestLogs(50) });
  });

  // =========================================================================
  // AI CHATBOT & NATURAL LANGUAGE FILTERING (MODULE 4)
  // =========================================================================
  app.post("/api/chat", async (req, res) => {
    try {
      const { message, history } = req.body || {};
      const result = await handleChatMessage(message, Array.isArray(history) ? history : []);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: "Trợ lý AI đang bận, vui lòng thử lại: " + err.message });
    }
  });

  // Serve Static Frontend
  const publicDir = path.join(__dirname, "..", "public");
  app.use(express.static(publicDir));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
  });

  // Error handler
  app.use((err, _req, res, _next) => {
    console.error("[Server Error]", err);
    res.status(500).json({ error: err.message || "Internal server error" });
  });

  return app;
}

module.exports = { createApp };
