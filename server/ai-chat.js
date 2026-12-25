/**
 * Module 4: AI Agent Tư Vấn & Lọc Đơn Bằng Hội Thoại (Function Calling / Tool Use)
 * - Hỗ trợ Gemini Function Calling thật khi cấu hình GEMINI_API_KEY trong .env
 * - Tích hợp sẵn Offline Tool-Calling NLU Engine tiếng Việt để test & chạy thật 100% không cần API key
 */

const { queryOrders } = require("./db");
const { normalizeVi, COUNTY_KEYWORDS, INDUSTRY_KEYWORDS } = require("../agents/parser");

// Tool definition for Gemini / OpenAI Function Calling
const SEARCH_TOOL_SCHEMA = {
  name: "search_taiwan_orders",
  description: "Tìm kiếm và lọc đơn hàng xuất khẩu lao động Đài Loan từ database SQLite theo tiêu chí hồ sơ người lao động.",
  parameters: {
    type: "OBJECT",
    properties: {
      gender: { type: "STRING", enum: ["Nam", "Nữ", "both"], description: "Giới tính ứng viên" },
      age: { type: "INTEGER", description: "Tuổi của ứng viên" },
      height: { type: "INTEGER", description: "Chiều cao tính bằng cm (VD: 165)" },
      weight: { type: "INTEGER", description: "Cân nặng tính bằng kg" },
      region: { type: "STRING", enum: ["Đài Bắc", "Đài Trung", "Đài Nam", "Đông Đài Loan"], description: "Khu vực Đài Loan" },
      county: { type: "STRING", description: "Huyện/TP cụ thể (VD: Đào Viên, Chương Hóa, TP. Đài Trung, TP. Đài Nam)" },
      industry: { type: "STRING", description: "Ngành nghề (Công xưởng, Điện tử, CNC, Xây dựng, Dệt may, Nông nghiệp, Chăn nuôi, Nấu ăn, Hộ lý, Giúp việc gia đình)" },
      minBaseSalary: { type: "INTEGER", description: "Lương cơ bản tối thiểu tính theo Đài tệ (NT$), VD: 28000" },
      minTotalIncome: { type: "INTEGER", description: "Tổng thu nhập tối thiểu theo Đài tệ (NT$)" },
      tattoo: { type: "BOOLEAN", description: "Cần đơn lấy hình xăm" },
      short: { type: "BOOLEAN", description: "Cần đơn nhận thấp bé" },
      couple: { type: "BOOLEAN", description: "Cần đơn cặp vợ chồng" },
      noExp: { type: "BOOLEAN", description: "Ứng viên không có kinh nghiệm" }
    }
  }
};

function extractCriteriaFromVietnamese(message) {
  const norm = normalizeVi(message);
  const filters = { status: "recruiting" };
  const detectedLabels = [];

  // Gender
  if (/(cap vo chong|vo chong|cap vc)/.test(norm)) {
    filters.couple = true;
    detectedLabels.push("Đơn cặp vợ chồng");
  } else if (/\bnam\b/.test(norm) && !/\bnu\b/.test(norm)) {
    filters.gender = "Nam";
    detectedLabels.push("Nam");
  } else if (/\bnu\b/.test(norm) && !/\bnam\b/.test(norm)) {
    filters.gender = "Nữ";
    detectedLabels.push("Nữ");
  }

  // Age (e.g. "28 tuổi", "tuổi 28", "32t")
  const ageMatch = norm.match(/(?:tuoi\s*)?(\d{2})\s*(?:tuoi|t\b)/) || norm.match(/\btuoi\s*[:\-]?\s*(\d{2})\b/);
  if (ageMatch) {
    const a = Number(ageMatch[1]);
    if (a >= 18 && a <= 60) {
      filters.age = a;
      detectedLabels.push(`${a} tuổi`);
    }
  }

  // Height (e.g. "1m65", "cao 165", "165cm")
  const hMeter = norm.match(/1m(\d{2})/);
  const hCm = norm.match(/(?:cao\s*)?(1[4-9]\d)\s*(?:cm)?/);
  if (hMeter) {
    filters.height = Number("1" + hMeter[1]);
    detectedLabels.push(`Cao ${filters.height}cm`);
  } else if (hCm && (norm.includes("cao") || norm.includes("cm"))) {
    filters.height = Number(hCm[1]);
    detectedLabels.push(`Cao ${filters.height}cm`);
  }

  // Weight (e.g. "55kg", "nặng 50")
  const wMatch = norm.match(/(?:nang\s*)?(\d{2})\s*kg/) || norm.match(/nang\s*(\d{2})\b/);
  if (wMatch) {
    const w = Number(wMatch[1]);
    if (w >= 35 && w <= 120) {
      filters.weight = w;
      detectedLabels.push(`Nặng ${w}kg`);
    }
  }

  // Region & County
  for (const item of COUNTY_KEYWORDS) {
    if (item.keys.some(k => norm.includes(k))) {
      filters.region = item.region;
      filters.county = item.county;
      detectedLabels.push(`${item.county} (${item.region})`);
      break;
    }
  }
  if (!filters.region) {
    if (norm.includes("dai bac")) { filters.region = "Đài Bắc"; detectedLabels.push("Khu vực Đài Bắc"); }
    else if (norm.includes("dai trung")) { filters.region = "Đài Trung"; detectedLabels.push("Khu vực Đài Trung"); }
    else if (norm.includes("dai nam")) { filters.region = "Đài Nam"; detectedLabels.push("Khu vực Đài Nam"); }
    else if (norm.includes("dong dai loan")) { filters.region = "Đông Đài Loan"; detectedLabels.push("Đông Đài Loan"); }
  }

  // Industry
  for (const ind of INDUSTRY_KEYWORDS) {
    if (ind.keys.some(k => norm.includes(k))) {
      filters.industry = ind.name;
      detectedLabels.push(`Ngành ${ind.name}`);
      break;
    }
  }

  // No experience
  if (/(khong co kinh nghiem|chua co kinh nghiem|ko co kinh nghiem|khong kinh nghiem|pho thong|chua biet nghe)/.test(norm)) {
    filters.noExp = true;
    detectedLabels.push("Không yêu cầu kinh nghiệm");
  }

  // Tattoo / Short / Low-fee / Fast-flight / Urgent
  if (/(xam|hinh xam|co xam|sam)/.test(norm) && !/(khong xam|ko xam)/.test(norm)) {
    filters.tattoo = true;
    detectedLabels.push("Lấy hình xăm");
  }
  if (/(thap be|nguoi thap|cao thap|nho con|gay)/.test(norm)) {
    filters.short = true;
    detectedLabels.push("Nhận thấp bé");
  }
  if (/(phi thap|phi re|chi phi thap|no phi|tra gop|it phi)/.test(norm)) {
    filters.lowFee = true;
    detectedLabels.push("Phí thấp");
  }
  if (/(bay nhanh|dong visa luon|di nhanh|bay gap|lay nhanh|day du giay to)/.test(norm)) {
    filters.fastFlight = true;
    detectedLabels.push("Bay nhanh / Đóng Visa luôn");
  }
  if (/(tuyen gap|don gap|can gap)/.test(norm)) {
    filters.status = "urgent";
    detectedLabels.push("Tuyển gấp");
  }

  // Salary (NT$ or triệu VNĐ)
  const salNtd = norm.match(/(?:luong|thu nhap)[^0-9]{0,20}(\d{2})[.,]?(\d{3})\s*(?:dai te|nt|te|nt\$)?/);
  const salTr = norm.match(/(?:luong|thu nhap)[^0-9]{0,20}(\d{2})\s*(?:trieu|tr\b)/);
  if (salNtd) {
    const amt = Number(salNtd[1] + salNtd[2]);
    if (norm.includes("tong thu nhap") || amt >= 34000) {
      filters.minTotalIncome = amt;
      detectedLabels.push(`Tổng TN ≥ ${amt.toLocaleString("vi-VN")} NT$`);
    } else {
      filters.minBaseSalary = amt;
      detectedLabels.push(`Lương CB ≥ ${amt.toLocaleString("vi-VN")} NT$`);
    }
  } else if (salTr) {
    const tr = Number(salTr[1]);
    const ntd = Math.round((tr * 1000000) / 800);
    if (tr >= 26) {
      filters.minTotalIncome = ntd;
      detectedLabels.push(`Thu nhập ≥ ${tr} tr VNĐ`);
    } else {
      filters.minBaseSalary = ntd;
      detectedLabels.push(`Lương CB ≥ ${tr} tr VNĐ`);
    }
  }

  return { filters, detectedLabels };
}

function answerFaqIfApplicable(message) {
  const norm = normalizeVi(message);
  if (/(quy trinh|thu tuc|giay to|ho so can gi|can chuan bi gi)/.test(norm)) {
    return "📋 **Quy trình & Hồ sơ đi Đài Loan chuẩn minh bạch:**\n1. **Chuẩn bị hồ sơ:** Hộ chiếu còn hạn, CCCD, ảnh 4x6 nền trắng, giấy khám sức khỏe tại bệnh viện chỉ định và Lý lịch tư pháp số 2.\n2. **Chọn đơn & Phỏng vấn:** Gửi form hoặc phỏng vấn Line trực tiếp với chủ sử dụng.\n3. **Xin giấy phép & Đóng Visa:** Thông thường 1–3 tháng (các đơn *Đầy đủ giấy tờ, đóng Visa luôn* như `MS 0053` bay rất nhanh).\n4. **Xuất cảnh:** Ký hợp đồng rõ lương cơ bản, tăng ca, ăn ở trước khi bay.\n\nBạn có thể nói/gõ tuổi, chiều cao, khu vực muốn đi để tôi lọc ngay đơn phù hợp nhé!";
  }
  if (/(chi phi|phi xuat canh|het bao nhieu tien|phi di dai loan)/.test(norm)) {
    return "💰 **Thông tin chi phí đi Đài Loan minh bạch:**\n- **Đơn Giúp việc gia đình / Hộ lý:** Chi phí thấp nhất, nhiều đơn hỗ trợ trả góp hoặc nợ phí.\n- **Đơn Công xưởng / Nông nghiệp / Xây dựng:** Mức phí công khai theo quy định Bộ LĐTBXH, tùy từng đơn có hỗ trợ bay nhanh hay đóng Visa luôn.\n- **Thu nhập thực tế:** Lương cơ bản công xưởng từ **28.590 – 31.000 NT$/tháng**, cộng tăng ca tổng thu nhập thường đạt **36.000 – 55.000 NT$/tháng (~29 – 44 triệu VNĐ)**.\n\nHãy bấm **Zalo tư vấn** của cán bộ phụ trách từng đơn để nhận bảng kê chi phí chi tiết không phát sinh!";
  }
  return null;
}

async function handleChatMessage(message, history = []) {
  const userText = String(message || "").trim();
  if (!userText) {
    return {
      reply: "Xin chào! Bạn có thể hỏi về quy trình đi Đài Loan, chi phí hoặc mô tả hồ sơ (VD: *\"Nam 28 tuổi, cao 1m65, không có kinh nghiệm muốn tìm đơn Đài Trung lương trên 28.000 đài tệ\"*) để tôi tự động lọc đơn phù hợp nhất.",
      orders: [],
      appliedFilters: null,
      mode: "offline"
    };
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    try {
      const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
      const contents = [
        ...history.slice(-6).map(h => ({
          role: h.role === "assistant" ? "model" : "user",
          parts: [{ text: String(h.text || "") }]
        })),
        { role: "user", parts: [{ text: userText }] }
      ];

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{
                text: "Bạn là Trợ lý AI Tuyển dụng Đài Loan (TaiwanWork Pro). Khi người dùng muốn tìm hoặc lọc đơn hàng theo giới tính, tuổi, chiều cao, cân nặng, khu vực Đài Bắc/Đài Trung/Đài Nam, ngành nghề, mức lương, hình xăm, thấp bé, cặp vợ chồng hoặc không kinh nghiệm, HÃY GỌI công cụ search_taiwan_orders. Trả lời tiếng Việt ngắn gọn, minh bạch, thân thiện."
              }]
            },
            contents,
            tools: [{ functionDeclarations: [SEARCH_TOOL_SCHEMA] }]
          })
        }
      );

      if (res.ok) {
        const data = await res.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const fnCall = parts.find(p => p.functionCall)?.functionCall;

        if (fnCall && fnCall.name === "search_taiwan_orders") {
          const toolArgs = { status: "recruiting", ...(fnCall.args || {}) };
          const matched = queryOrders(toolArgs);
          const summaryReply = matched.length > 0
            ? `Tôi đã gọi công cụ lọc database và tìm thấy **${matched.length} đơn hàng Đài Loan** phù hợp với tiêu chí của bạn. Bạn xem nhanh các thẻ đơn bên dưới hoặc bấm **"Áp dụng lên màn hình chính"** nhé!`
            : "Hiện chưa có đơn nào khớp 100% tất cả điều kiện vừa nêu. Bạn có thể bấm nút bên dưới để nới rộng bộ lọc hoặc nhắn Zalo cán bộ phụ trách để nhận đơn mới về trong ngày!";
          return {
            reply: summaryReply,
            orders: matched.slice(0, 6),
            appliedFilters: toolArgs,
            toolUsed: "search_taiwan_orders",
            mode: "gemini-tool-calling"
          };
        }

        const textReply = parts.map(p => p.text).filter(Boolean).join("\n").trim();
        if (textReply) {
          return { reply: textReply, orders: [], appliedFilters: null, mode: "gemini" };
        }
      }
    } catch {
      // Fallback to built-in Vietnamese Tool-Calling NLU
    }
  }

  // Built-in Vietnamese Tool-Calling Engine (works 100% offline with zero API keys!)
  const { filters, detectedLabels } = extractCriteriaFromVietnamese(userText);
  const wantsSearch = detectedLabels.length > 0 || /(tim don|loc don|don nao|co don|tu van don|don hang)/.test(normalizeVi(userText));

  if (wantsSearch) {
    const matched = queryOrders(filters);
    const criteriaText = detectedLabels.length > 0 ? detectedLabels.join(" • ") : "Đơn đang tuyển";

    if (matched.length > 0) {
      return {
        reply: `Tôi đã tự động bóc tách tiêu chí (**${criteriaText}**) và lọc ra **${matched.length} đơn hàng Đài Loan** phù hợp ngay dưới đây. Bạn có thể bấm xem chi tiết, nhắn Zalo cán bộ phụ trách hoặc đồng bộ bộ lọc ra màn hình chính!`,
        orders: matched.slice(0, 6),
        appliedFilters: filters,
        detectedLabels,
        toolUsed: "search_taiwan_orders",
        mode: "builtin-tool-calling"
      };
    }

    // Fallback: relax salary/county slightly to suggest close alternatives
    const relaxed = { ...filters };
    delete relaxed.county;
    delete relaxed.minBaseSalary;
    delete relaxed.minTotalIncome;
    const alt = queryOrders(relaxed).slice(0, 3);

    return {
      reply: `Chưa có đơn đang tuyển nào khớp hoàn toàn tất cả tiêu chí (**${criteriaText}**).` +
        (alt.length > 0 ? ` Tuy nhiên tôi gợi ý **${alt.length} đơn gần phù hợp nhất** để bạn tham khảo, hoặc bấm Zalo cán bộ phụ trách để nhận đơn mới trong ngày:` : " Bạn hãy nhắn Zalo cán bộ phụ trách khu vực để nhận đơn mới cập nhật nhé!"),
      orders: alt,
      appliedFilters: filters,
      detectedLabels,
      toolUsed: "search_taiwan_orders",
      mode: "builtin-tool-calling"
    };
  }

  const faq = answerFaqIfApplicable(userText);
  if (faq) {
    return { reply: faq, orders: [], appliedFilters: null, mode: "builtin-faq" };
  }

  return {
    reply: "Xin chào! Tôi là **Trợ lý AI TaiwanWork Pro**. Bạn hãy gõ hoặc bấm nút **Micro để nói** nhu cầu của bạn, ví dụ:\n- *\"Nam 28 tuổi, cao 1m65, không có kinh nghiệm muốn tìm đơn Đài Trung lương trên 28.000 đài tệ\"*\n- *\"Tìm đơn Đài Bắc lấy hình xăm, nhận thấp bé\"*\n- *\"Quy trình và chi phí đi Đài Loan gồm những gì?\"*",
    orders: [],
    appliedFilters: null,
    mode: "builtin-guide"
  };
}

module.exports = {
  handleChatMessage,
  extractCriteriaFromVietnamese
};
