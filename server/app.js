const path = require("path");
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
  requireAgentOrAuth
} = require("./auth");
const { parseOrderSmart } = require("../agents/parser");
const { handleChatMessage } = require("./ai-chat");
const { ingestWithAIDedup, scanWatchSources, getScannerStatus } = require("./scanner");

function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "15mb" }));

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
  // AUTH & OFFICERS (MODULE 1)
  // =========================================================================
  app.post("/api/auth/login", (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "Vui lòng nhập đầy đủ email và mật khẩu." });
    }
    const user = db.getUserByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Email hoặc mật khẩu không đúng." });
    }
    const token = signToken({ id: user.id, email: user.email, role: user.role, name: user.name });
    res.json({
      token,
      user: db.formatUserPublic(user, true)
    });
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    const user = db.getUserById(req.user.id);
    if (!user) return res.status(404).json({ error: "Tài khoản không tồn tại." });
    res.json({ user: db.formatUserPublic(user, true) });
  });

  app.post("/api/auth/register", requireAuth, requireAdmin, (req, res) => {
    const { email, password, name, phone, role, title, facebook_url, regions, bio, working_hours } = req.body || {};
    if (!email || !name || !phone) {
      return res.status(400).json({ error: "Cần nhập email, họ tên và số điện thoại/Zalo." });
    }
    if (db.getUserByEmail(email)) {
      return res.status(409).json({ error: "Email này đã tồn tại trong hệ thống." });
    }
    const created = db.createOfficer({
      email,
      password: password || "Canbo@123",
      name,
      phone,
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

  app.post("/api/orders", requireAuth, (req, res) => {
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

  app.post("/api/orders/ingest", requireAgentOrAuth, async (req, res) => {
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
  // ZALO CONNECTION & POSTING HISTORY (TRA CỨU NHÓM ZALO & NGƯỜI ĐĂNG)
  // =========================================================================
  app.get("/api/zalo-connection", requireAuth, (req, res) => {
    res.json({ connection: db.getZaloConnection(req.user.id) });
  });

  app.post("/api/zalo-connection", requireAuth, (req, res) => {
    const conn = db.saveZaloConnection(req.user.id, req.body || {});
    res.json({ ok: true, connection: conn });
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

  app.post("/api/watch-sources", requireAuth, (req, res) => {
    const { source_type, name, target, file_types, default_status, interval_minutes, ai_dedup } = req.body || {};
    if (!target || !String(target).trim()) {
      return res.status(400).json({ error: "Vui lòng nhập đường dẫn thư mục hoặc ID/Tên nhóm Zalo." });
    }
    const created = db.createWatchSource({
      officer_id: req.user.id,
      source_type: source_type === "zalo" ? "zalo" : "folder",
      name: name || target,
      target,
      file_types: file_types || ["word", "pdf", "image", "txt"],
      default_status: default_status || (source_type === "zalo" ? "pending" : "open"),
      interval_minutes: Number(interval_minutes) || 30,
      ai_dedup: ai_dedup !== false
    });
    res.status(201).json({ source: created });
  });

  app.patch("/api/watch-sources/:id", requireAuth, (req, res) => {
    const cur = db.getWatchSourceById(req.params.id);
    if (!cur) return res.status(404).json({ error: "Không tìm thấy nguồn theo dõi." });
    if (req.user.role !== "admin" && cur.officer_id !== req.user.id) {
      return res.status(403).json({ error: "Bạn không có quyền sửa nguồn của cán bộ khác." });
    }
    const updated = db.updateWatchSource(req.params.id, req.body || {});
    res.json({ source: updated });
  });

  app.delete("/api/watch-sources/:id", requireAuth, (req, res) => {
    const cur = db.getWatchSourceById(req.params.id);
    if (!cur) return res.status(404).json({ error: "Không tìm thấy nguồn theo dõi." });
    if (req.user.role !== "admin" && cur.officer_id !== req.user.id) {
      return res.status(403).json({ error: "Bạn không có quyền xóa nguồn này." });
    }
    db.deleteWatchSource(req.params.id);
    res.json({ deleted: true, id: req.params.id });
  });

  app.post("/api/watch-sources/scan", requireAuth, async (req, res) => {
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
