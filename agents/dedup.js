/**
 * AI AGENT CHỐNG TRÙNG LẶP ĐƠN HÀNG (AI DEDUPLICATION ENGINE)
 * Nhận diện đơn hàng cũ đã đăng trên website để tránh đăng lại trùng lặp,
 * chỉ cho phép đăng các đơn mới hoặc đơn có cập nhật thực sự.
 *
 * 4 tầng kiểm tra:
 * 1. SHA-256 fingerprint của nội dung chuẩn hóa (trùng 100% nội dung/file)
 * 2. Trùng mã đơn (VD: MS 0053) — kiểm tra xem lương/số lượng/yêu cầu có thay đổi không
 * 3. So khớp ngữ nghĩa đa chiều (Nhà máy + Huyện + Ngành + Lương + Jaccard từ khóa >= 76%)
 * 4. (Tùy chọn) Gemini 2.5 Flash xác minh vùng xám (55% - 75%) khi có GEMINI_API_KEY
 */

const crypto = require("crypto");
const { normalizeVi } = require("./parser");

function tokenize(text) {
  const stop = new Set([
    "cong", "ty", "nha", "may", "xuong", "don", "hang", "dai", "loan", "tuyen",
    "dung", "lam", "viec", "tai", "khu", "huyen", "thanh", "pho", "luong", "co",
    "ban", "thang", "tang", "ca", "gio", "ngay", "tuoi", "chieu", "cao", "can",
    "nang", "yeu", "cau", "noi", "cac", "loai", "cho", "va", "co", "khong", "duoc",
    "phi", "an", "o", "te", "nt", "form", "pv", "line", "suat", "nam", "nu", "nguoi"
  ]);
  return new Set(
    normalizeVi(text || "")
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(w => w.length >= 2 && !stop.has(w))
  );
}

function jaccardSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

function normalizeCompanyName(name) {
  return normalizeVi(name || "")
    .replace(/[（(][^）)]*[）)]/g, " ")
    .replace(/\b(cong ty|nha may|cong xuong|tap doan|tnhh|co phan|cp)\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function computeContentFingerprint(order, rawText = "") {
  const basis = rawText && rawText.trim().length > 30
    ? normalizeVi(rawText).replace(/[^a-z0-9]/g, "")
    : normalizeVi(`${order.company_name || ""}|${order.title || ""}|${order.county || ""}|${order.industry || ""}|${order.base_salary_ntd || ""}|${order.gender || ""}|${order.summary || ""}`).replace(/[^a-z0-9]/g, "");
  return crypto.createHash("sha256").update(basis).digest("hex").slice(0, 24);
}

function scorePairSimilarity(candidate, existing) {
  const cCode = normalizeVi(candidate.id || "").replace(/\s+/g, "");
  const eCode = normalizeVi(existing.id || "").replace(/\s+/g, "");
  const hasRealCandidateCode = /^(ms|tw)[a-z0-9-]+$/i.test(cCode) && !/^tw\d{4}$/.test(cCode);

  if (hasRealCandidateCode && cCode === eCode) {
    const sameSalary = Math.abs((Number(candidate.base_salary_ntd) || 0) - (Number(existing.base_salary_ntd) || 0)) <= 500;
    const sameSlots = Number(candidate.total_slots || 0) === Number(existing.total_slots || 0);
    const sameCounty = normalizeVi(candidate.county) === normalizeVi(existing.county);
    if (sameSalary && sameSlots && sameCounty) {
      return { score: 0.99, reason: `Trùng mã đơn ${existing.id} đã có trên website (không có thay đổi mới)` };
    }
    return {
      score: 0.92,
      isUpdate: true,
      reason: `Mã đơn ${existing.id} đã tồn tại — phát hiện thông tin cập nhật mới`
    };
  }

  let score = 0;
  const reasons = [];

  const cComp = normalizeCompanyName(candidate.company_name || candidate.title);
  const eComp = normalizeCompanyName(existing.company_name || existing.title);
  let companyMatch = false;
  if (cComp && eComp && cComp.length >= 4 && eComp.length >= 4) {
    if (cComp === eComp || cComp.includes(eComp) || eComp.includes(cComp)) {
      score += 0.44;
      companyMatch = true;
      reasons.push("cùng nhà máy");
    } else {
      const compSim = jaccardSimilarity(tokenize(cComp), tokenize(eComp));
      if (compSim >= 0.6) {
        score += 0.36;
        companyMatch = true;
        reasons.push("tên nhà máy tương đồng");
      }
    }
  }

  const sameCounty = normalizeVi(candidate.county) && normalizeVi(candidate.county) === normalizeVi(existing.county);
  if (sameCounty) {
    score += 0.16;
    reasons.push(`cùng khu vực ${existing.county}`);
  }

  const sameIndustry = normalizeVi(candidate.industry) && normalizeVi(candidate.industry) === normalizeVi(existing.industry);
  if (sameIndustry) {
    score += 0.12;
  }

  const sameSalary = Math.abs((Number(candidate.base_salary_ntd) || 0) - (Number(existing.base_salary_ntd) || 0)) <= 600;
  if (sameSalary) {
    score += 0.10;
    reasons.push("cùng mức lương CB");
  }

  const sameGender = normalizeVi(candidate.gender) === normalizeVi(existing.gender);
  if (sameGender) score += 0.05;

  const textSim = jaccardSimilarity(
    tokenize(`${candidate.title || ""} ${candidate.summary || ""}`),
    tokenize(`${existing.title || ""} ${existing.summary || ""}`)
  );
  score += Math.min(0.28, textSim * 0.45);
  if (textSim >= 0.45) reasons.push(`nội dung khớp ${Math.round(textSim * 100)}%`);

  // Boost when exact company + county + salary match even with shortened summary
  if (companyMatch && sameCounty && sameSalary) {
    score = Math.max(score, 0.88);
  }

  return {
    score: Math.min(0.99, Number(score.toFixed(2))),
    reason: reasons.length ? `Trùng với đơn ${existing.id} (${reasons.join(", ")})` : `Tương đồng với đơn ${existing.id}`
  };
}

async function verifyDuplicateWithGemini(candidate, existing, apiKey, model = "gemini-2.5-flash") {
  if (!apiKey) return null;
  const prompt = `So sánh 2 đơn tuyển dụng xuất khẩu lao động Đài Loan dưới đây xem có phải CÙNG 1 ĐƠN HÀNG (trùng lặp) hay là 2 đơn khác nhau.
Trả về duy nhất JSON: {"is_duplicate": true/false, "confidence": 0-100, "reason": "giải thích ngắn tiếng Việt"}.

ĐƠN ĐÃ ĐĂNG (${existing.id}):
- Nhà máy: ${existing.company_name || existing.title}
- Địa điểm: ${existing.location_detail || existing.county}
- Ngành: ${existing.industry} | Giới tính: ${existing.gender} (${existing.total_slots} suất)
- Lương CB: ${existing.base_salary_ntd} NT$
- Mô tả: ${existing.summary}

ĐƠN MỚI QUÉT ĐƯỢC:
- Mã dự kiến: ${candidate.id}
- Nhà máy: ${candidate.company_name || candidate.title}
- Địa điểm: ${candidate.location_detail || candidate.county}
- Ngành: ${candidate.industry} | Giới tính: ${candidate.gender} (${candidate.total_slots} suất)
- Lương CB: ${candidate.base_salary_ntd} NT$
- Mô tả: ${candidate.summary}`;

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, responseMimeType: "application/json" }
        })
      }
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = JSON.parse(raw.replace(/^```json\s*/i, "").replace(/```$/, "").trim());
    return {
      isDuplicate: Boolean(parsed.is_duplicate),
      confidence: Number(parsed.confidence) || 80,
      reason: parsed.reason || "AI Gemini xác nhận trùng lặp"
    };
  } catch {
    return null;
  }
}

async function detectDuplicateOrder(candidate, existingOrders, options = {}) {
  const candidateFp = computeContentFingerprint(candidate, options.rawText || "");
  let best = null;

  for (const existing of existingOrders || []) {
    const existingFp = existing.content_hash || computeContentFingerprint(existing, "");
    if (existingFp === candidateFp) {
      return {
        isDuplicate: true,
        isUpdate: false,
        matchedOrder: existing,
        similarity: 100,
        method: "fingerprint",
        reason: `Nội dung giống hệt 100% đơn cũ ${existing.id}`
      };
    }

    const res = scorePairSimilarity(candidate, existing);
    if (!best || res.score > best.score) {
      best = { ...res, matchedOrder: existing };
    }
  }

  if (!best) {
    return { isDuplicate: false, similarity: 0, method: "ai-dedup", fingerprint: candidateFp };
  }

  const pct = Math.round(best.score * 100);
  if (best.score >= 0.76) {
    return {
      isDuplicate: true,
      isUpdate: Boolean(best.isUpdate),
      matchedOrder: best.matchedOrder,
      similarity: pct,
      method: "ai-semantic",
      reason: `${best.reason} (độ trùng ${pct}%)`,
      fingerprint: candidateFp
    };
  }

  // Borderline zone (55% - 75%): verify with Gemini if API key is available
  const geminiKey = options.geminiApiKey || process.env.GEMINI_API_KEY;
  if (best.score >= 0.55 && geminiKey) {
    const llmCheck = await verifyDuplicateWithGemini(candidate, best.matchedOrder, geminiKey, options.geminiModel);
    if (llmCheck && llmCheck.isDuplicate) {
      return {
        isDuplicate: true,
        isUpdate: false,
        matchedOrder: best.matchedOrder,
        similarity: llmCheck.confidence,
        method: "gemini-ai",
        reason: `AI Gemini phát hiện trùng đơn ${best.matchedOrder.id}: ${llmCheck.reason}`,
        fingerprint: candidateFp
      };
    }
  }

  return {
    isDuplicate: false,
    matchedOrder: best.matchedOrder,
    similarity: pct,
    method: "ai-dedup",
    fingerprint: candidateFp
  };
}

module.exports = {
  computeContentFingerprint,
  detectDuplicateOrder
};
