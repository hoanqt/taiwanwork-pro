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

async function getConfiguredFolders(config) {
  const cfgA = config.agentA || {};
  const list = [];
  if (Array.isArray(cfgA.watchFolders) && cfgA.watchFolders.length > 0) {
    cfgA.watchFolders.forEach(f => list.push({
      name: f.name || f.path,
      path: f.path,
      officerId: f.officerId || cfgA.officerId || "off-hung",
      defaultStatus: f.defaultStatus || cfgA.defaultStatus || "open"
    }));
  } else if (cfgA.watchFolder) {
    list.push({
      name: "Thư mục mặc định",
      path: cfgA.watchFolder,
      officerId: cfgA.officerId || "off-hung",
      defaultStatus: cfgA.defaultStatus || "open"
    });
  }

  // Also pull folders configured by officers directly on the Website!
  try {
    const res = await fetch(`${config.webApiUrl}/api/watch-sources`, {
      headers: { "x-agent-key": config.agentApiKey }
    });
    if (res.ok) {
      const data = await res.json();
      (data.sources || []).filter(s => s.source_type === "folder" && s.enabled && s.target).forEach(s => {
        if (!list.some(x => x.path === s.target)) {
          list.push({
            name: s.name,
            path: s.target,
            officerId: s.officer_id || cfgA.officerId || "off-hung",
            defaultStatus: s.default_status || cfgA.defaultStatus || "open"
          });
        }
      });
    }
  } catch {}
  return list;
}

async function scanOnce() {
  const config = loadConfig();
  const state = loadState();
  const cfgA = config.agentA || {};
  const allowedExt = new Set((cfgA.supportedExtensions || [".txt", ".md", ".docx", ".pdf", ".png", ".jpg", ".jpeg", ".webp"]).map(e => e.toLowerCase()));
  const folders = await getConfiguredFolders(config);

  let syncedCount = 0;
  let duplicateCount = 0;

  for (const folder of folders) {
    const watchDir = path.isAbsolute(folder.path || "")
      ? folder.path
      : path.resolve(ROOT_DIR, folder.path || "./agents/sample-inbox");

    if (!fs.existsSync(watchDir)) {
      fs.mkdirSync(watchDir, { recursive: true });
      console.log(`[Agent A] Đã tạo thư mục theo dõi mới: ${watchDir}`);
    }

    const entries = fs.readdirSync(watchDir, { withFileTypes: true }).filter(e => e.isFile());
    const candidates = entries.filter(e => allowedExt.has(path.extname(e.name).toLowerCase()));

    console.log(`[Agent A] Quét thư mục "${folder.name}" (${watchDir}) — ${candidates.length} file (Word/PDF/Ảnh/Text).`);

    for (const entry of candidates) {
      const fullPath = path.join(watchDir, entry.name);
      const hash = sha256File(fullPath);

      if (state.syncedHashes[hash]) {
        duplicateCount++;
        console.log(`  • Bỏ qua file cũ (hash đã đồng bộ): ${entry.name} → ${state.syncedHashes[hash].orderId}`);
        continue;
      }

      try {
        const extracted = await extractFileContent(fullPath);
        if (!extracted) continue;

        const parsed = await parseOrderSmart(extracted.text, {
          defaultStatus: folder.defaultStatus || "open",
          officerId: folder.officerId || "off-hung",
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
            raw_text: extracted.text,
            source: "agent_local",
            source_ref: `${folder.name}/${entry.name}`,
            officer_id: folder.officerId || parsed.officer_id
          })
        });

        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }

        if (json.duplicate) {
          duplicateCount++;
          state.syncedHashes[hash] = {
            fileName: entry.name,
            orderId: json.matched_order_id || "duplicate",
            skippedDuplicate: true,
            syncedAt: new Date().toISOString()
          };
          saveState(state);
          console.log(`  🛡️ AI chặn đơn trùng [${entry.name}]: ${json.reason}`);
          continue;
        }

        state.syncedHashes[hash] = {
          fileName: entry.name,
          orderId: json.order.id,
          syncedAt: new Date().toISOString()
        };
        saveState(state);
        syncedCount++;
        console.log(`  ✓ Đã đăng đơn mới [${entry.name}] → ${json.order.id} (${json.order.county} | ${json.order.status})`);
      } catch (err) {
        console.error(`  ✗ Lỗi xử lý file ${entry.name}:`, err.message);
      }
    }
  }

  console.log(`[Agent A] Hoàn tất lượt quét. Đăng mới: ${syncedCount} | AI chặn trùng: ${duplicateCount}.\n`);
  return { syncedCount, duplicateCount };
}

async function main() {
  const once = process.argv.includes("--once");
  await scanOnce();
  if (once) return;

  const config = loadConfig();
  const minutes = Math.max(1, Number(config.agentA?.intervalMinutes) || 30);
  console.log(`[Agent A] Đang chạy nền — tự động quét lại mỗi ${minutes} phút (Word/PDF/Ảnh). Nhấn Ctrl+C để dừng.`);
  setInterval(() => {
    scanOnce().catch(err => console.error("[Agent A] Lỗi chu kỳ quét:", err.message));
  }, minutes * 60 * 1000);
}

main().catch(err => {
  console.error("[Agent A Fatal]", err);
  process.exit(1);
});
