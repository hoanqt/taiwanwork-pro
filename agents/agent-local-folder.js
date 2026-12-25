#!/usr/bin/env node
/**
 * MODULE 2 — AGENT A: QUÉT THƯ MỤC MÁY TÍNH TỰ ĐỘNG
 * - Quét thư mục cấu hình trong agents/config.json (hỗ trợ .txt, .md, .docx, .pdf, ảnh)
 * - Chu kỳ cố định (mặc định 15 phút/lần), hỗ trợ cờ --once để chạy 1 lượt test ngay
 * - Chống trùng lặp bằng SHA-256 hash lưu tại agents/state/local-synced.json
 * - Dùng LLM API (Gemini/OpenAI) hoặc Offline NLP Parser bóc tách JSON chuẩn rồi POST lên Web API
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mammoth = require("mammoth");
const { parseOrderSmart } = require("./parser");

const ROOT_DIR = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(__dirname, "config.json");
const STATE_PATH = path.join(__dirname, "state", "local-synced.json");

function loadConfig() {
  const raw = fs.readFileSync(CONFIG_PATH, "utf8");
  return JSON.parse(raw);
}

function loadState() {
  try {
    if (fs.existsSync(STATE_PATH)) {
      return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    }
  } catch {}
  return { syncedHashes: {} };
}

function saveState(state) {
  const dir = path.dirname(STATE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), "utf8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

async function extractFileContent(filePath) {
  const ext = path.extname(filePath).toLowerCase();

  if (ext === ".txt" || ext === ".md") {
    return { text: fs.readFileSync(filePath, "utf8") };
  }

  if (ext === ".docx") {
    const result = await mammoth.extractRawText({ path: filePath });
    return { text: result.value || "" };
  }

  if (ext === ".pdf") {
    // Try optional pdf-parse if installed; otherwise pass base64 to Gemini Multimodal or extract readable text
    const buf = fs.readFileSync(filePath);
    try {
      const pdfParse = require("pdf-parse");
      const parsed = await pdfParse(buf);
      if (parsed?.text?.trim()) return { text: parsed.text };
    } catch {}
    const ascii = buf.toString("utf8").replace(/[^\x20-\x7E\u00C0-\u1EF9\n\r]/g, " ").replace(/\s+/g, " ").trim();
    return {
      text: ascii.length > 60 ? ascii : `Tệp PDF đơn hàng: ${path.basename(filePath)}`,
      imageBase64: buf.toString("base64"),
      imageMimeType: "application/pdf"
    };
  }

  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) {
    const buf = fs.readFileSync(filePath);
    const mime = ext === ".png" ? "image/png" : (ext === ".webp" ? "image/webp" : "image/jpeg");
    return {
      text: `Ảnh đơn hàng: ${path.basename(filePath)} (Cần cấu hình geminiApiKey để đọc chữ OCR từ ảnh)`,
      imageBase64: buf.toString("base64"),
      imageMimeType: mime
    };
  }

  return null;
}

async function scanOnce() {
  const config = loadConfig();
  const state = loadState();
  const cfgA = config.agentA || {};
  const watchDir = path.isAbsolute(cfgA.watchFolder || "")
    ? cfgA.watchFolder
    : path.resolve(ROOT_DIR, cfgA.watchFolder || "./agents/sample-inbox");

  if (!fs.existsSync(watchDir)) {
    fs.mkdirSync(watchDir, { recursive: true });
    console.log(`[Agent A] Đã tạo thư mục theo dõi mới: ${watchDir}`);
  }

  const allowedExt = new Set((cfgA.supportedExtensions || [".txt", ".md", ".docx", ".pdf", ".png", ".jpg", ".jpeg"]).map(e => e.toLowerCase()));
  const entries = fs.readdirSync(watchDir, { withFileTypes: true }).filter(e => e.isFile());
  const candidates = entries.filter(e => allowedExt.has(path.extname(e.name).toLowerCase()));

  console.log(`[Agent A] Quét thư mục: ${watchDir} — Tìm thấy ${candidates.length} file hợp lệ.`);

  let syncedCount = 0;
  for (const entry of candidates) {
    const fullPath = path.join(watchDir, entry.name);
    const hash = sha256File(fullPath);

    if (state.syncedHashes[hash]) {
      console.log(`  • Bỏ qua (đã đồng bộ trước đó): ${entry.name} → ${state.syncedHashes[hash].orderId}`);
      continue;
    }

    try {
      const extracted = await extractFileContent(fullPath);
      if (!extracted) continue;

      const parsed = await parseOrderSmart(extracted.text, {
        defaultStatus: cfgA.defaultStatus || "open",
        officerId: cfgA.officerId || "off-hung",
        geminiApiKey: config.llm?.geminiApiKey,
        geminiModel: config.llm?.geminiModel,
        openaiApiKey: config.llm?.openaiApiKey,
        openaiModel: config.llm?.openaiModel,
        imageBase64: extracted.imageBase64,
        imageMimeType: extracted.imageMimeType
      });

      const res = await fetch(`${config.webApiUrl}/api/orders/ingest`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-agent-key": config.agentApiKey
        },
        body: JSON.stringify({
          ...parsed,
          source: "agent_local",
          source_ref: entry.name,
          officer_id: cfgA.officerId || parsed.officer_id
        })
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      state.syncedHashes[hash] = {
        fileName: entry.name,
        orderId: json.order.id,
        syncedAt: new Date().toISOString()
      };
      saveState(state);
      syncedCount++;
      console.log(`  ✓ Đã đồng bộ [${entry.name}] → Đơn ${json.order.id} (${json.order.county} | ${json.order.status} | parser=${parsed._parser})`);
    } catch (err) {
      console.error(`  ✗ Lỗi xử lý file ${entry.name}:`, err.message);
    }
  }

  console.log(`[Agent A] Hoàn tất lượt quét. Đồng bộ mới: ${syncedCount} đơn.\n`);
  return syncedCount;
}

async function main() {
  const once = process.argv.includes("--once");
  await scanOnce();
  if (once) return;

  const config = loadConfig();
  const minutes = Math.max(1, Number(config.agentA?.intervalMinutes) || 15);
  console.log(`[Agent A] Đang chạy nền — tự động quét lại mỗi ${minutes} phút. Nhấn Ctrl+C để dừng.`);
  setInterval(() => {
    scanOnce().catch(err => console.error("[Agent A] Lỗi chu kỳ quét:", err.message));
  }, minutes * 60 * 1000);
}

main().catch(err => {
  console.error("[Agent A Fatal]", err);
  process.exit(1);
});
