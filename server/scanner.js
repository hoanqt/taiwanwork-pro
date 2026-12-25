/**
 * SERVER-SIDE 30-MINUTE AUTO-SCANNER & AI DEDUP INGESTION ENGINE
 * - Quét tự động mỗi 30 phút các thư mục (Word .docx, PDF .pdf, Ảnh .png/.jpg/.webp, Text .txt)
 *   và hàng đợi tin nhắn các nhóm Zalo do cán bộ cấu hình trong bảng `watch_sources`.
 * - Chạy AI Agent chống trùng lặp (agents/dedup.js) để bỏ qua đơn cũ, chỉ đăng đơn mới cập nhật.
 */

const fs = require("fs");
const path = require("path");
const mammoth = require("mammoth");
const db = require("./db");
const { parseOrderSmart, parseOrderOffline } = require("../agents/parser");
const { detectDuplicateOrder } = require("../agents/dedup");

const ROOT_DIR = path.resolve(__dirname, "..");
const SCAN_INTERVAL_MS = 30 * 60 * 1000; // 30 phút

const EXT_BY_GROUP = {
  word: [".docx", ".doc"],
  pdf: [".pdf"],
  image: [".png", ".jpg", ".jpeg", ".webp"],
  txt: [".txt", ".md"]
};

const scannerState = {
  intervalMinutes: 30,
  running: false,
  lastRunAt: "",
  nextRunAt: new Date(Date.now() + SCAN_INTERVAL_MS).toISOString(),
  lastSummary: null,
  timer: null
};

async function extractLocalFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".txt" || ext === ".md") {
    return { text: fs.readFileSync(filePath, "utf8") };
  }
  if (ext === ".docx") {
    const res = await mammoth.extractRawText({ path: filePath });
    return { text: res.value || "" };
  }
  if (ext === ".pdf") {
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
      text: `Ảnh đơn hàng: ${path.basename(filePath)}`,
      imageBase64: buf.toString("base64"),
      imageMimeType: mime
    };
  }
  return null;
}

async function ingestWithAIDedup({
  rawText,
  structuredBody,
  source,
  sourceRef,
  sourceGroupName = "",
  sourceGroupId = "",
  sourceSenderName = "",
  sourceSenderZalo = "",
  officerId,
  defaultStatus,
  imageBase64,
  imageMimeType,
  skipDedup = false
}) {
  let structured = null;
  if (rawText && (!structuredBody || !structuredBody.title)) {
    structured = await parseOrderSmart(rawText, {
      defaultStatus,
      officerId,
      imageBase64,
      imageMimeType
    });
  } else {
    const base = parseOrderOffline(rawText || structuredBody?.summary || structuredBody?.title || "", { defaultStatus, officerId });
    structured = {
      ...base,
      ...(structuredBody || {}),
      status: (structuredBody && structuredBody.status) || defaultStatus,
      officer_id: officerId || (structuredBody && structuredBody.officer_id) || base.officer_id
    };
  }

  const grpName = sourceGroupName || structuredBody?.source_group_name || "";
  const grpId = sourceGroupId || structuredBody?.source_group_id || "";
  const sndName = sourceSenderName || structuredBody?.source_sender_name || "";
  const sndZalo = sourceSenderZalo || structuredBody?.source_sender_zalo || "";

  const existingOrders = db.queryOrders({ includePending: true });
  if (!skipDedup) {
    const dedup = await detectDuplicateOrder(structured, existingOrders, { rawText: rawText || "" });
    if (dedup.isDuplicate && !dedup.isUpdate) {
      db.logIngest({
        agent_type: source,
        source_ref: sourceRef,
        source_group_name: grpName,
        source_sender_name: sndName,
        order_id: dedup.matchedOrder?.id || "",
        status: "skipped_duplicate",
        message: `🛡️ AI chặn đơn trùng (${dedup.similarity}%): ${dedup.reason}`
      });
      return {
        ok: true,
        duplicate: true,
        updated: false,
        matched_order_id: dedup.matchedOrder?.id || "",
        similarity: dedup.similarity,
        reason: dedup.reason
      };
    }

    if (dedup.isDuplicate && dedup.isUpdate && dedup.matchedOrder) {
      const updated = db.updateOrder(dedup.matchedOrder.id, {
        ...structured,
        id: dedup.matchedOrder.id
      });
      db.logIngest({
        agent_type: source,
        source_ref: sourceRef,
        source_group_name: grpName,
        source_sender_name: sndName,
        order_id: updated.id,
        status: "updated",
        message: `♻️ AI phát hiện đơn ${updated.id} có cập nhật mới → Đã cập nhật thông tin thay vì đăng trùng`
      });
      return {
        ok: true,
        duplicate: false,
        updated: true,
        order: updated,
        reason: dedup.reason
      };
    }
  }

  const created = db.createOrder({
    ...structured,
    source,
    source_ref: sourceRef,
    source_group_name: grpName,
    source_group_id: grpId,
    source_sender_name: sndName,
    source_sender_zalo: sndZalo
  });

  db.logIngest({
    agent_type: source,
    source_ref: sourceRef,
    source_group_name: grpName,
    source_sender_name: sndName,
    order_id: created.id,
    status: created.status,
    message: `✅ AI xác nhận đơn mới → Đã đăng ${created.id} (${created.county})${grpName ? ` • Nhóm: ${grpName}` : ""}${sndName ? ` • Người đăng: ${sndName}` : ""}`
  });

  return {
    ok: true,
    duplicate: false,
    updated: false,
    order: created,
    parser: structured._parser || "structured"
  };
}

async function scanWatchSources({ officerId = null, sourceId = null } = {}) {
  if (scannerState.running) {
    return { busy: true, message: "Hệ thống đang chạy lượt quét, vui lòng đợi vài giây." };
  }
  scannerState.running = true;
  const startedAt = new Date().toISOString();
  const report = {
    startedAt,
    scannedSources: 0,
    scannedItems: 0,
    created: 0,
    updated: 0,
    duplicatesSkipped: 0,
    details: []
  };

  try {
    let sources = db.listWatchSources(officerId);
    if (sourceId) sources = sources.filter(s => s.id === sourceId);
    sources = sources.filter(s => s.enabled);

    for (const src of sources) {
      report.scannedSources++;
      let srcCreated = 0;
      let srcUpdated = 0;
      let srcDup = 0;
      let srcItems = 0;

      if (src.source_type === "folder") {
        const watchDir = path.isAbsolute(src.target) ? src.target : path.resolve(ROOT_DIR, src.target);
        const allowedExts = new Set();
        (src.file_types || ["word", "pdf", "image", "txt"]).forEach(g => {
          (EXT_BY_GROUP[g] || []).forEach(e => allowedExts.add(e));
        });

        if (fs.existsSync(watchDir) && fs.statSync(watchDir).isDirectory()) {
          const files = fs.readdirSync(watchDir, { withFileTypes: true })
            .filter(e => e.isFile() && allowedExts.has(path.extname(e.name).toLowerCase()));

          for (const f of files) {
            srcItems++;
            report.scannedItems++;
            try {
              const extracted = await extractLocalFile(path.join(watchDir, f.name));
              if (!extracted) continue;
              const r = await ingestWithAIDedup({
                rawText: extracted.text,
                imageBase64: extracted.imageBase64,
                imageMimeType: extracted.imageMimeType,
                source: "agent_local",
                sourceRef: `${src.name}/${f.name}`,
                officerId: src.officer_id,
                defaultStatus: src.default_status || "open",
                skipDedup: !src.ai_dedup
              });
              if (r.duplicate) { srcDup++; report.duplicatesSkipped++; }
              else if (r.updated) { srcUpdated++; report.updated++; }
              else { srcCreated++; report.created++; }
            } catch (err) {
              db.logIngest({
                agent_type: "agent_local",
                source_ref: `${src.name}/${f.name}`,
                order_id: "",
                status: "error",
                message: `Lỗi đọc file ${f.name}: ${err.message}`
              });
            }
          }
          const summaryText = `Quét ${srcItems} file → Mới: ${srcCreated} | Cập nhật: ${srcUpdated} | Chặn trùng: ${srcDup}`;
          db.updateWatchSource(src.id, { last_scanned_at: new Date().toISOString(), last_result: summaryText });
          report.details.push({ sourceId: src.id, name: src.name, type: "folder", summary: summaryText });
        } else {
          const summaryText = `Chưa tìm thấy thư mục cục bộ (${src.target}) trên máy chủ — sẵn sàng đồng bộ từ Agent máy cán bộ`;
          db.updateWatchSource(src.id, { last_scanned_at: new Date().toISOString(), last_result: summaryText });
          report.details.push({ sourceId: src.id, name: src.name, type: "folder", summary: summaryText });
        }
      } else if (src.source_type === "zalo") {
        // Check local Zalo inbox drop folder if configured by Agent B bridge: agents/zalo-inbox/<group_id>
        const zaloDropDir = path.resolve(ROOT_DIR, "agents", "zalo-inbox", src.target.replace(/[^a-zA-Z0-9_-]/g, "_"));
        if (fs.existsSync(zaloDropDir) && fs.statSync(zaloDropDir).isDirectory()) {
          const files = fs.readdirSync(zaloDropDir, { withFileTypes: true }).filter(e => e.isFile());
          for (const f of files) {
            srcItems++;
            report.scannedItems++;
            const extracted = await extractLocalFile(path.join(zaloDropDir, f.name));
            if (!extracted) continue;
            const r = await ingestWithAIDedup({
              rawText: extracted.text,
              imageBase64: extracted.imageBase64,
              imageMimeType: extracted.imageMimeType,
              source: "agent_zalo",
              sourceRef: `Zalo:${src.name}/${f.name}`,
              officerId: src.officer_id,
              defaultStatus: src.default_status || "pending",
              skipDedup: !src.ai_dedup
            });
            if (r.duplicate) { srcDup++; report.duplicatesSkipped++; }
            else if (r.updated) { srcUpdated++; report.updated++; }
            else { srcCreated++; report.created++; }
          }
        }
        const summaryText = srcItems > 0
          ? `Quét ${srcItems} tin Zalo → Mới: ${srcCreated} | Cập nhật: ${srcUpdated} | Chặn trùng: ${srcDup}`
          : `Đã kiểm tra nhóm Zalo (${src.target}) — chưa có đơn mới trong 30 phút qua`;
        db.updateWatchSource(src.id, { last_scanned_at: new Date().toISOString(), last_result: summaryText });
        report.details.push({ sourceId: src.id, name: src.name, type: "zalo", summary: summaryText });
      }
    }

    scannerState.lastRunAt = new Date().toISOString();
    scannerState.nextRunAt = new Date(Date.now() + SCAN_INTERVAL_MS).toISOString();
    scannerState.lastSummary = report;
    return report;
  } finally {
    scannerState.running = false;
  }
}

function startAutoScanScheduler() {
  if (scannerState.timer) return;
  scannerState.nextRunAt = new Date(Date.now() + SCAN_INTERVAL_MS).toISOString();
  scannerState.timer = setInterval(() => {
    scanWatchSources().catch(err => console.error("[AutoScan 30m Error]", err.message));
  }, SCAN_INTERVAL_MS);
  if (scannerState.timer.unref) scannerState.timer.unref();
  console.log("[AI Auto-Scanner] Đã kích hoạt lịch tự động quét Thư mục & Nhóm Zalo mỗi 30 phút (có AI chống trùng).");
}

function getScannerStatus() {
  return {
    intervalMinutes: scannerState.intervalMinutes,
    running: scannerState.running,
    lastRunAt: scannerState.lastRunAt,
    nextRunAt: scannerState.nextRunAt,
    lastSummary: scannerState.lastSummary
  };
}

module.exports = {
  SCAN_INTERVAL_MS,
  ingestWithAIDedup,
  scanWatchSources,
  startAutoScanScheduler,
  getScannerStatus
};
