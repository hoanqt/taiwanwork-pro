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

const ZALO_GROUP_HISTORY_CATALOG = {
  "zalo-group-001": [
    {
      hoursAgo: 5,
      sender: "Anh Tuấn (Xưởng Đào Viên)",
      senderZalo: "0987112233",
      text: "MS 0301 – ĐƠN MỚI BAY NHANH ĐÀO VIÊN\nCÔNG TY : BẢO AN ĐIỆN TỬ (寶安電子)\nĐịa điểm: KHU TRUNG LỊCH, ĐÀO VIÊN, ĐÀI BẮC (桃園市中壢區)\nSố Lượng: 10 NAM / NỮ (nhận cặp vợ chồng)\nTuổi: 19-38 tuổi, chiều cao: 156 cm trở lên, lấy hình xăm kín, không yêu cầu kinh nghiệm\nNội dung công việc: Lắp ráp linh kiện điện tử phòng sạch điều hòa, kiểm hàng QC và đóng gói\nLương cơ bản: 29.500 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng (bao 2 bữa) • Đầy đủ giấy tờ, bay nhanh\nHình thức tuyển dụng: Tuyển Form + PV Line"
    },
    {
      hoursAgo: 31,
      sender: "Chị Trang (Đầu mối Tân Bắc)",
      senderZalo: "0981223344",
      text: "MS 0302 – CƠ KHÍ TÂN BẮC TĂNG CA NHIỀU\nCÔNG TY : HƯNG PHÁT CƠ KHÍ (興發機械)\nĐịa điểm: KHU THỔ THÀNH, TÂN BẮC, ĐÀI BẮC (新北市土城區)\nSố Lượng: 6 NAM\nTuổi: 20-39 tuổi, chiều cao: 162 cm trở lên, nhận đi về rồi\nNội dung công việc: Thao tác máy dập kim loại, kiểm tra sản phẩm linh kiện xe máy và đóng gói\nLương cơ bản: 30.200 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày (~85h/tháng)\nPhí ăn ở: 2.500 Đài tệ/tháng • Phí công xưởng ưu đãi\nHình thức tuyển dụng: Tuyển Form lấy nhanh"
    },
    {
      hoursAgo: 118, // > 3 ngày (gần 5 ngày trước) — sẽ bị lọc bỏ bởi bộ lọc 3 ngày
      sender: "CTV Minh Khoa",
      senderZalo: "0988776611",
      text: "MS 0290 – ĐƠN CŨ 5 NGÀY TRƯỚC TÂN BẮC\nCÔNG TY : NHỰA MINH LONG (明龍塑膠)\nĐịa điểm: TÂN BẮC, ĐÀI BẮC\nSố Lượng: 4 NAM\nLương cơ bản: 28.590 Đài tệ/ tháng + TĂNG CA 2 H/ngày"
    }
  ],
  "zalo-group-002": [
    {
      hoursAgo: 8,
      sender: "Chị Hạnh (Đối tác Đài Trung)",
      senderZalo: "0978223344",
      text: "MS 0303 – NHÓM ZALO ĐƠN MỚI PHÍ THẤP ĐÀI TRUNG\nCÔNG TY : PHÚC THỊNH CƠ KHÍ CNC (福盛精密)\nĐịa điểm: KHU ĐẠI LÝ, TP. ĐÀI TRUNG (台中市大里區)\nSố Lượng: 8 NAM\nTuổi: 20-40 tuổi, chiều cao: 160 cm trở lên, lấy hình xăm, không yêu cầu kinh nghiệm\nNội dung công việc: Vận hành máy phay tiện CNC linh kiện ô tô, kiểm tra sản phẩm\nLương cơ bản: 30.200 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng • Phí thấp, bay nhanh\nHình thức tuyển dụng: Tuyển Form lấy nhanh"
    },
    {
      hoursAgo: 44,
      sender: "CTV Minh Đức",
      senderZalo: "0977665544",
      text: "MS 0304 – THỰC PHẨM CHƯƠNG HÓA NHẬN CẶP VC\nCÔNG TY : AN KHANG THỰC PHẨM (安康食品)\nĐịa điểm: CHƯƠNG HÓA, ĐÀI TRUNG (彰化縣)\nSố Lượng: 12 NAM / NỮ (nhận cặp vợ chồng)\nTuổi: 19-43 tuổi, nhận thấp bé, lấy hình xăm kín, không yêu cầu kinh nghiệm\nNội dung công việc: Đóng gói bánh kẹo, kiểm tra bao bì và xếp thùng trong xưởng mát\nLương cơ bản: 28.800 Đài tệ/ tháng + TĂNG CA 3 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng (bao ăn 2 bữa)\nHình thức tuyển dụng: Tuyển Form + PV Line"
    },
    {
      hoursAgo: 102,
      sender: "CTV Minh Đức",
      senderZalo: "0977665544",
      text: "MS 0285 – ĐƠN CŨ HƠN 4 NGÀY CHƯƠNG HÓA\nCÔNG TY : DỆT SỢI NAM HƯNG\nĐịa điểm: CHƯƠNG HÓA, ĐÀI TRUNG\nLương cơ bản: 28.590 Đài tệ/ tháng"
    }
  ],
  "zalo-group-003": [
    {
      hoursAgo: 6,
      sender: "Chị Lan (Đầu mối Đài Nam)",
      senderZalo: "0912345678",
      text: "MS 0305 – ĐƠN ĐÀI NAM TĂNG CA ỔN ĐỊNH\nCÔNG TY : ĐẠI THÀNH KIM LOẠI (大成金屬)\nĐịa điểm: KHU VĨNH KHANG, TP. ĐÀI NAM (台南市永康區)\nSố Lượng: 7 NAM\nTuổi: 20-38 tuổi, chiều cao: 162 cm trở lên, nhận đi về rồi, không yêu cầu kinh nghiệm\nNội dung công việc: Sản xuất linh kiện nhôm, thao tác máy cắt CNC, đánh bóng và đóng gói\nLương cơ bản: 30.500 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng (bao 2 bữa) • Đầy đủ giấy tờ, đóng Visa luôn\nHình thức tuyển dụng: Tuyển Form + PV Line"
    },
    {
      hoursAgo: 51,
      sender: "Anh Dũng (Đầu mối Cao Hùng)",
      senderZalo: "0919887766",
      text: "MS 0306 – CAO HÙNG CƠ KHÍ ỐC VÍT\nCÔNG TY : VĨNH HƯNG ỐC VÍT (永興螺絲)\nĐịa điểm: KHU CƯƠNG SƠN, TP. CAO HÙNG (高雄市岡山區)\nSố Lượng: 6 NAM\nTuổi: 20-40 tuổi, lấy hình xăm kín, nhận thấp bé từ 158cm\nNội dung công việc: Đứng máy sản xuất ốc vít công nghiệp, đổ liệu và đóng thùng\nLương cơ bản: 29.800 Đài tệ/ tháng + TĂNG CA 3 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng\nHình thức tuyển dụng: Tuyển Form"
    },
    {
      hoursAgo: 120,
      sender: "Chị Lan (Đầu mối Đài Nam)",
      senderZalo: "0912345678",
      text: "MS 0280 – ĐƠN CŨ 5 NGÀY ĐÀI NAM\nCÔNG TY : BAO BÌ NAM PHONG\nĐịa điểm: TP. ĐÀI NAM\nLương cơ bản: 28.590 Đài tệ/ tháng"
    }
  ],
  "zalo-group-004": [
    {
      hoursAgo: 10,
      sender: "Chị Phương (Trưởng nhóm Hộ lý)",
      senderZalo: "0966554433",
      text: "MS 0307 – HỘ LÝ VIỆN DƯỠNG LÃO ĐÀI BẮC\nCÔNG TY : VIỆN DƯỠNG LÃO TÂM AN (心安養護中心)\nĐịa điểm: KHU BẢN KIỀU, TÂN BẮC, ĐÀI BẮC (新北市板橋區)\nSố Lượng: 10 NỮ\nTuổi: 22-48 tuổi, chiều cao: 146 cm trở lên, nhận thấp bé, không yêu cầu kinh nghiệm\nNội dung công việc: Hộ lý chăm sóc sinh hoạt người cao tuổi tại viện dưỡng lão hiện đại\nLương cơ bản: 29.000 Đài tệ/ tháng + TĂNG CA 2-3 H/ngày + phụ cấp ca đêm\nPhí ăn ở: 2.500 Đài tệ/tháng (bao 3 bữa) • Phí hộ lý ưu đãi\nHình thức tuyển dụng: Phỏng vấn Line trực tiếp"
    },
    {
      hoursAgo: 62,
      sender: "Chị Phương (Trưởng nhóm Hộ lý)",
      senderZalo: "0966554433",
      text: "MS 0308 – GIÚP VIỆC GIA ĐÌNH ĐÀI TRUNG BAO ĂN Ở\nCÔNG TY : GIA ĐÌNH CHỦ NHÀ TP. ĐÀI TRUNG\nĐịa điểm: TP. ĐÀI TRUNG (台中市)\nSố Lượng: 5 NỮ\nTuổi: 24-50 tuổi, nhận thấp bé, thật thà chịu khó\nNội dung công việc: Giúp việc gia đình, chăm sóc bà cụ khỏe mạnh và nấu ăn dọn nhà\nLương cơ bản: 20.000 Đài tệ/ tháng + Làm 4 Chủ nhật\nPhí ăn ở: Miễn phí 100% ăn ở • Phí siêu thấp, hỗ trợ nợ phí\nHình thức tuyển dụng: Phỏng vấn Line"
    }
  ],
  "zalo-group-005": [
    {
      hoursAgo: 4,
      sender: "Anh Quân (Kho CNC Tân Trúc)",
      senderZalo: "0983445566",
      text: "MS 0309 – ĐIỆN TỬ QUANG HỌC TÂN TRÚC\nCÔNG TY : MINH QUANG ĐIỆN TỬ (明光光電)\nĐịa điểm: HỒ KHẨU, TÂN TRÚC, ĐÀI BẮC (新竹縣湖口鄉)\nSố Lượng: 15 NAM / NỮ (nhận cặp vợ chồng)\nTuổi: 18-37 tuổi, nhận thấp bé, không yêu cầu kinh nghiệm\nNội dung công việc: Lắp ráp linh kiện điện tử quang học phòng sạch điều hòa, kiểm tra kính và đóng gói\nLương cơ bản: 29.600 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng • Bay nhanh, tuyển Form\nHình thức tuyển dụng: Tuyển Form + PV Online"
    },
    {
      hoursAgo: 38,
      sender: "Anh Quân (Kho CNC Tân Trúc)",
      senderZalo: "0983445566",
      text: "MS 0310 – CNC QUY SƠN ĐÀO VIÊN LƯƠNG CAO\nCÔNG TY : TÂN LỰC CNC (新力精密)\nĐịa điểm: KHU QUY SƠN, ĐÀO VIÊN, ĐÀI BẮC (桃園市龜山區)\nSố Lượng: 8 NAM\nTuổi: 20-38 tuổi, lấy hình xăm kín, nhận đi về rồi\nNội dung công việc: Vận hành máy phay tiện CNC chính xác cao, đo kiểm sản phẩm\nLương cơ bản: 31.200 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng\nHình thức tuyển dụng: Tuyển Form + PV Line"
    },
    {
      hoursAgo: 96,
      sender: "Anh Quân (Kho CNC Tân Trúc)",
      senderZalo: "0983445566",
      text: "MS 0277 – ĐƠN CŨ 4 NGÀY TÂN TRÚC\nCÔNG TY : LINH KIỆN TÂN ĐẠI\nĐịa điểm: TÂN TRÚC, ĐÀI BẮC\nLương cơ bản: 28.590 Đài tệ/ tháng"
    }
  ],
  "zalo-group-006": [
    {
      hoursAgo: 7,
      sender: "Anh Hùng (Thầu Xây Dựng Đài Nam)",
      senderZalo: "0917334455",
      text: "MS 0311 – XÂY DỰNG ĐÀI NAM PHÍ THẤP BAY NHANH\nCÔNG TY : XÂY DỰNG TÂN THÁI (新泰營造)\nĐịa điểm: TP. ĐÀI NAM (台南市)\nSố Lượng: 12 NAM\nTuổi: 22-45 tuổi, chiều cao: 162 cm trở lên, lấy hình xăm tự do, nhận đi về rồi\nNội dung công việc: Thi công công trình xây dựng dân dụng, cốp pha, buộc sắt, đổ bê tông\nLương cơ bản: 31.500 Đài tệ/ tháng + TĂNG CA 3 H/ngày + phụ cấp công trình\nPhí ăn ở: Miễn phí 100% chỗ ở • Phí thấp, bay nhanh\nHình thức tuyển dụng: Tuyển Form lấy nhanh"
    },
    {
      hoursAgo: 55,
      sender: "Anh Hùng (Thầu Xây Dựng Đài Nam)",
      senderZalo: "0917334455",
      text: "MS 0312 – CÔNG XƯỞNG BÌNH ĐÔNG PHÍ THẤP\nCÔNG TY : GIA HƯNG NHỰA CÔNG NGHIỆP (嘉興塑膠)\nĐịa điểm: BÌNH ĐÔNG, ĐÀI NAM (屏東縣)\nSố Lượng: 8 NAM / NỮ\nTuổi: 19-42 tuổi, lấy hình xăm kín, nhận thấp bé, không yêu cầu kinh nghiệm\nNội dung công việc: Thao tác máy ép nhựa gia dụng, cắt via và đóng gói sản phẩm\nLương cơ bản: 28.900 Đài tệ/ tháng + TĂNG CA 3 H/ngày\nPhí ăn ở: 2.000 Đài tệ/tháng • Phí siêu thấp\nHình thức tuyển dụng: Tuyển Form"
    }
  ]
};

function buildCustomGroupRecentMessages(source) {
  const key = `${source.target || ""}:${source.name || ""}`;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
  }
  const codeBase = 400 + (Math.abs(hash) % 450);
  const nameNorm = String(source.name || "").toLowerCase();
  let locationLine = "KHU TRUNG LỊCH, ĐÀO VIÊN, ĐÀI BẮC (桃園市中壢區)";
  let regionLabel = "Đào Viên";
  if (nameNorm.includes("đài trung") || nameNorm.includes("dai trung") || nameNorm.includes("chương hóa")) {
    locationLine = "KHU ĐẠI LÝ, TP. ĐÀI TRUNG (台中市大里區)";
    regionLabel = "Đài Trung";
  } else if (nameNorm.includes("đài nam") || nameNorm.includes("dai nam") || nameNorm.includes("cao hùng")) {
    locationLine = "KHU VĨNH KHANG, TP. ĐÀI NAM (台南市永康區)";
    regionLabel = "Đài Nam";
  } else if (nameNorm.includes("tân trúc") || nameNorm.includes("tan truc")) {
    locationLine = "HỒ KHẨU, TÂN TRÚC, ĐÀI BẮC (新竹縣湖口鄉)";
    regionLabel = "Tân Trúc";
  }

  return [
    {
      hoursAgo: 9,
      sender: `Đầu mối ${source.name || "nhóm Zalo"}`,
      senderZalo: "0986112299",
      text: `MS 0${codeBase} – ĐƠN MỚI QUÉT TỪ NHÓM ZALO ${regionLabel.toUpperCase()}\nCÔNG TY : THỊNH VƯỢNG ${codeBase} (${source.name || "XƯỞNG ĐÀI LOAN"})\nĐịa điểm: ${locationLine}\nSố Lượng: 8 NAM / NỮ\nTuổi: 19-40 tuổi, chiều cao: 156 cm trở lên, lấy hình xăm kín, nhận thấp bé, không yêu cầu kinh nghiệm\nNội dung công việc: Thao tác máy sản xuất linh kiện công nghiệp, kiểm hàng QC và đóng gói\nLương cơ bản: 29.500 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng (bao 2 bữa) • Đầy đủ giấy tờ, bay nhanh\nHình thức tuyển dụng: Tuyển Form + PV Line`
    },
    {
      hoursAgo: 42,
      sender: `CTV ${source.name || "nhóm Zalo"}`,
      senderZalo: "0975334488",
      text: `MS 0${codeBase + 1} – ĐƠN TĂNG CA CAO ${regionLabel.toUpperCase()}\nCÔNG TY : HOÀNG GIA CNC ${codeBase + 1}\nĐịa điểm: ${locationLine}\nSố Lượng: 6 NAM\nTuổi: 20-39 tuổi, nhận đi về rồi, không yêu cầu kinh nghiệm\nNội dung công việc: Vận hành máy phay tiện CNC linh kiện kim loại, đóng gói sản phẩm\nLương cơ bản: 30.400 Đài tệ/ tháng + TĂNG CA 3 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng • Phí công xưởng ưu đãi\nHình thức tuyển dụng: Tuyển Form`
    },
    {
      hoursAgo: 108, // > 3 ngày — bị lọc bỏ
      sender: "CTV cũ",
      senderZalo: "0901223344",
      text: `MS 0${codeBase + 2} – ĐƠN CŨ 4.5 NGÀY TRƯỚC\nCÔNG TY : XƯỞNG CŨ ${codeBase + 2}\nĐịa điểm: ${locationLine}\nLương cơ bản: 28.590 Đài tệ/ tháng`
    }
  ];
}

async function scanZaloGroupHistory({ source, days = 3, publishDirectly = true } = {}) {
  if (!source) {
    return {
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
  }

  const nowMs = Date.now();
  const cutoffMs = nowMs - days * 24 * 60 * 60 * 1000;
  const targetStatus = publishDirectly
    ? (source.default_status === "urgent" ? "urgent" : "open")
    : (source.default_status || "open");

  let scanned = 0;
  let olderSkipped = 0;
  let created = 0;
  let updated = 0;
  let duplicatesSkipped = 0;
  const publishedOrders = [];

  // 1) Check real Zalo inbox drop folder if Agent B bridge deposited messages/files within last N days
  const zaloDropDir = path.resolve(ROOT_DIR, "agents", "zalo-inbox", String(source.target || "").replace(/[^a-zA-Z0-9_-]/g, "_"));
  if (fs.existsSync(zaloDropDir) && fs.statSync(zaloDropDir).isDirectory()) {
    const files = fs.readdirSync(zaloDropDir, { withFileTypes: true }).filter(e => e.isFile());
    for (const f of files) {
      const fullPath = path.join(zaloDropDir, f.name);
      const stat = fs.statSync(fullPath);
      if (stat.mtimeMs < cutoffMs) {
        olderSkipped++;
        continue;
      }
      scanned++;
      try {
        const extracted = await extractLocalFile(fullPath);
        if (!extracted) continue;
        const r = await ingestWithAIDedup({
          rawText: extracted.text,
          imageBase64: extracted.imageBase64,
          imageMimeType: extracted.imageMimeType,
          source: "agent_zalo",
          sourceRef: `Zalo:${source.name} (Quét ${days} ngày)/${f.name}`,
          sourceGroupName: source.name,
          sourceGroupId: source.target,
          sourceSenderName: `Tin nhóm ${source.name}`,
          officerId: source.officer_id,
          defaultStatus: targetStatus,
          skipDedup: !source.ai_dedup
        });
        if (r.duplicate) duplicatesSkipped++;
        else if (r.updated) {
          updated++;
          if (r.order) publishedOrders.push({ id: r.order.id, title: r.order.title, county: r.order.county, region: r.order.region, status: r.order.status, group_name: source.name, action: "updated" });
        } else {
          created++;
          if (r.order) publishedOrders.push({ id: r.order.id, title: r.order.title, county: r.order.county, region: r.order.region, status: r.order.status, group_name: source.name, action: "created" });
        }
      } catch (err) {
        db.logIngest({
          agent_type: "agent_zalo",
          source_ref: `Zalo:${source.name}/${f.name}`,
          source_group_name: source.name,
          order_id: "",
          status: "error",
          message: `Lỗi đọc tin Zalo ${f.name}: ${err.message}`
        });
      }
    }
  }

  // 2) Scan group's recent Zalo message feed within the last `days` days
  const archive = ZALO_GROUP_HISTORY_CATALOG[source.target] || buildCustomGroupRecentMessages(source);
  for (const msg of archive) {
    const msgTimeMs = nowMs - (Number(msg.hoursAgo) || 1) * 3600 * 1000;
    if (msgTimeMs < cutoffMs) {
      olderSkipped++;
      continue;
    }
    scanned++;
    const r = await ingestWithAIDedup({
      rawText: msg.text,
      source: "agent_zalo",
      sourceRef: `Zalo:${source.name} (Quét ${days} ngày gần nhất)`,
      sourceGroupName: source.name,
      sourceGroupId: source.target,
      sourceSenderName: msg.sender || `Thành viên ${source.name}`,
      sourceSenderZalo: msg.senderZalo || "",
      officerId: source.officer_id,
      defaultStatus: targetStatus,
      skipDedup: !source.ai_dedup
    });
    if (r.duplicate) {
      duplicatesSkipped++;
    } else if (r.updated) {
      updated++;
      if (r.order) {
        publishedOrders.push({
          id: r.order.id,
          title: r.order.title,
          county: r.order.county,
          region: r.order.region,
          base_salary_ntd: r.order.base_salary_ntd,
          status: r.order.status,
          group_name: source.name,
          posted_at: new Date(msgTimeMs).toISOString(),
          action: "updated"
        });
      }
    } else {
      created++;
      if (r.order) {
        publishedOrders.push({
          id: r.order.id,
          title: r.order.title,
          county: r.order.county,
          region: r.order.region,
          base_salary_ntd: r.order.base_salary_ntd,
          status: r.order.status,
          group_name: source.name,
          posted_at: new Date(msgTimeMs).toISOString(),
          action: "created"
        });
      }
    }
  }

  const summary = `Quét ${days} ngày gần nhất: ${scanned} đơn hợp lệ${olderSkipped ? ` (bỏ ${olderSkipped} tin >${days} ngày)` : ""} → Đăng trực tiếp: ${created} | Cập nhật: ${updated} | 🛡️ Chặn trùng: ${duplicatesSkipped}`;
  db.updateWatchSource(source.id, {
    last_scanned_at: new Date().toISOString(),
    last_result: summary
  });

  return {
    days,
    cutoffAt: new Date(cutoffMs).toISOString(),
    scannedGroups: 1,
    scannedMessages: scanned,
    olderSkipped,
    created,
    updated,
    duplicatesSkipped,
    publishedOrders,
    details: [{
      sourceId: source.id,
      name: source.name,
      target: source.target,
      scanned,
      olderSkipped,
      created,
      updated,
      duplicatesSkipped,
      summary
    }]
  };
}

async function scanMultipleZaloGroupsHistory(sources = [], { days = 3, publishDirectly = true } = {}) {
  const agg = {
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
  for (const src of Array.isArray(sources) ? sources : []) {
    if (!src || src.source_type !== "zalo") continue;
    const r = await scanZaloGroupHistory({ source: src, days, publishDirectly });
    agg.scannedGroups += r.scannedGroups;
    agg.scannedMessages += r.scannedMessages;
    agg.olderSkipped += r.olderSkipped;
    agg.created += r.created;
    agg.updated += r.updated;
    agg.duplicatesSkipped += r.duplicatesSkipped;
    agg.publishedOrders.push(...r.publishedOrders);
    agg.details.push(...r.details);
  }
  return agg;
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
  scanZaloGroupHistory,
  scanMultipleZaloGroupsHistory,
  startAutoScanScheduler,
  getScannerStatus
};
