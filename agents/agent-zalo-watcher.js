#!/usr/bin/env node
/**
 * MODULE 2 — AGENT B: QUÉT NHÓM ZALO TỰ ĐỘNG (WEBHOOK BRIDGE + ZCA-JS ADAPTER)
 * - Đọc cấu hình group_id & từ khóa đơn hàng từ agents/config.json
 * - Chế độ 1 (webhook_listener): Mở cổng HTTP nội bộ (mặc định :3099/zalo-event) nhận tin nhắn
 *   từ Extension trình duyệt Zalo Web / Zalo OA Webhook / Tool lắng nghe.
 * - Chế độ 2 (zca_unofficial): Adapter sẵn sàng kết nối trực tiếp thư viện zca-js (nếu cài thêm).
 * - Lọc đúng group_id + từ khóa ("tuyển", "lương", "Đài Bắc", "tăng ca"...), bóc tách JSON
 *   và đẩy lên Web API ở trạng thái "pending" (Chờ duyệt) hoặc "open" (Đã đăng).
 * - Hỗ trợ cờ --test-sample để giả lập 1 tin nhắn nhóm Zalo và kiểm thử end-to-end ngay!
 */

const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { parseOrderSmart, normalizeVi } = require("./parser");

const CONFIG_PATH = path.join(__dirname, "config.json");
const STATE_PATH = path.join(__dirname, "state", "zalo-synced.json");

function loadConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
}

function loadState() {
  try {
    if (fs.existsSync(STATE_PATH)) return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  } catch {}
  return { messageHashes: {} };
}

function saveState(state) {
  const dir = path.dirname(STATE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), "utf8");
}

function hashMessage(groupId, text) {
  return crypto.createHash("sha256").update(`${groupId}::${String(text).trim()}`).digest("hex");
}

async function processZaloMessage({ group_id, group_name, sender_name, text }) {
  const config = loadConfig();
  const cfgB = config.agentB || {};
  const state = loadState();

  const watched = cfgB.watchedGroups || [];
  const matchedGroup = watched.length === 0
    ? { group_id: group_id || "all", group_name: group_name || "Nhóm Zalo" }
    : watched.find(g => g.group_id === group_id);

  if (!matchedGroup) {
    return { ignored: true, reason: `Nhóm ${group_id} không nằm trong danh sách watchedGroups.` };
  }

  const normText = normalizeVi(text);
  const keywords = (cfgB.keywords || ["tuyển", "lương", "đài bắc", "đài trung", "đài nam", "tăng ca"]).map(normalizeVi);
  const matchedKeywords = keywords.filter(k => normText.includes(k));
  const minHits = Number(cfgB.minKeywordMatches) || 2;

  if (matchedKeywords.length < minHits) {
    return { ignored: true, reason: `Chỉ khớp ${matchedKeywords.length}/${minHits} từ khóa đơn hàng.` };
  }

  const msgHash = hashMessage(group_id, text);
  if (state.messageHashes[msgHash]) {
    return { ignored: true, reason: `Tin nhắn đã được đồng bộ trước đó (${state.messageHashes[msgHash].orderId}).` };
  }

  const targetStatus = cfgB.autoPublish ? "open" : (cfgB.defaultStatus || "pending");
  const parsed = await parseOrderSmart(text, {
    defaultStatus: targetStatus,
    officerId: cfgB.officerId || "off-maianh",
    geminiApiKey: config.llm?.geminiApiKey,
    geminiModel: config.llm?.geminiModel,
    openaiApiKey: config.llm?.openaiApiKey,
    openaiModel: config.llm?.openaiModel
  });

  const res = await fetch(`${config.webApiUrl}/api/orders/ingest`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-agent-key": config.agentApiKey
    },
    body: JSON.stringify({
      ...parsed,
      raw_text: text,
      status: targetStatus,
      source: "agent_zalo",
      source_ref: `Zalo:${matchedGroup.group_name} (${sender_name || "Thành viên"})`,
      source_group_name: matchedGroup.group_name,
      source_group_id: matchedGroup.group_id,
      source_sender_name: sender_name || "Thành viên nhóm Zalo",
      officer_id: cfgB.officerId || parsed.officer_id
    })
  });

  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);

  if (json.duplicate) {
    state.messageHashes[msgHash] = {
      groupId: group_id,
      orderId: json.matched_order_id || "duplicate",
      skippedDuplicate: true,
      syncedAt: new Date().toISOString()
    };
    saveState(state);
    console.log(`🛡️ [Agent B - Zalo] AI chặn đơn trùng từ "${matchedGroup.group_name}": ${json.reason}`);
    return { ok: true, duplicate: true, reason: json.reason, matched_order_id: json.matched_order_id };
  }

  state.messageHashes[msgHash] = {
    groupId: group_id,
    orderId: json.order.id,
    syncedAt: new Date().toISOString()
  };
  saveState(state);

  console.log(`✓ [Agent B - Zalo] Nhóm "${matchedGroup.group_name}" → Đơn ${json.order.id} (${json.order.county}) | Trạng thái: ${json.order.status === "pending" ? "Chờ duyệt" : "Đã đăng"}`);
  return { ok: true, order: json.order, matchedKeywords };
}

function startWebhookListener() {
  const config = loadConfig();
  const port = Number(config.agentB?.listenerPort) || 3099;

  const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

    if (req.method === "POST" && req.url === "/zalo-event") {
      let body = "";
      req.on("data", chunk => { body += chunk; });
      req.on("end", async () => {
        try {
          const payload = JSON.parse(body || "{}");
          const result = await processZaloMessage(payload);
          res.writeHead(result.ok ? 201 : 200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ error: err.message }));
        }
      });
      return;
    }

    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      ok: true,
      agent: "Agent B — Zalo Group Watcher",
      endpoint: `POST http://127.0.0.1:${port}/zalo-event`,
      watchedGroups: config.agentB?.watchedGroups || []
    }));
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`[Agent B - Zalo] Đang lắng nghe sự kiện nhóm Zalo tại: http://127.0.0.1:${port}/zalo-event`);
    console.log(`[Agent B - Zalo] Theo dõi ${(config.agentB?.watchedGroups || []).length} nhóm | Chế độ duyệt: ${config.agentB?.autoPublish ? "Đăng thẳng" : "Chờ duyệt (pending)"}`);
  });
}

async function runSampleTest() {
  console.log("[Agent B - Zalo] Chạy test giả lập tin nhắn từ nhóm Zalo 'zalo-group-002'...");
  const sampleMessage = {
    group_id: "zalo-group-002",
    group_name: "Nhóm Chủ Xưởng Đài Trung - Đài Nam",
    sender_name: "CTV Minh Đức",
    text: `🔥 ĐƠN MỚI TỪ NHÓM ZALO - MS 0099
CÔNG TY : TÂN PHÁT DỆT MAY (新發紡織)
Địa điểm: CHƯƠNG HÓA , ĐÀI TRUNG (彰化縣)
Số Lượng: 6 NAM / NỮ (nhận cặp vợ chồng)
Tuổi: 20-44 tuổi , chiều cao: Nam 156cm, Nữ 146cm (nhận thấp bé, lấy hình xăm kín)
Nội dung công việc: Vận hành máy dệt vải tự động, kiểm tra cuộn vải, không yêu cầu kinh nghiệm.
Lương cơ bản: 28.590 Đài tệ/tháng
Tăng ca: Hiện tăng ca 3 h / ngày (~72 giờ/tháng)
Phí ăn ở : 2500 đài tệ / tháng (bao ăn 2 bữa)
Hình thức tuyển dụng: Tuyển Form + PV Line`
  };
  const result = await processZaloMessage(sampleMessage);
  console.log("[Agent B - Test Result]", JSON.stringify(result, null, 2));
}

async function main() {
  if (process.argv.includes("--test-sample")) {
    await runSampleTest();
    return;
  }

  const config = loadConfig();
  if (config.agentB?.mode === "zca_unofficial") {
    console.log("[Agent B] Chế độ zca_unofficial yêu cầu cài thêm 'npm i zca-js' và cấu hình cookie/QR Zalo.");
    console.log("[Agent B] Tự động chuyển về webhook_listener để sẵn sàng nhận tin ngay.");
  }
  startWebhookListener();
}

main().catch(err => {
  console.error("[Agent B Fatal]", err);
  process.exit(1);
});
