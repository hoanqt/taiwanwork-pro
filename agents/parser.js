/**
 * Shared Taiwan Order Parser (LLM API + Deterministic Offline Vietnamese NLP Fallback)
 * Used by:
 *  - Web Server (/api/orders/ingest & /api/orders/parse-preview)
 *  - Agent A (Local folder watcher: .docx, .pdf, .txt, images)
 *  - Agent B (Zalo group watcher / webhook)
 */

const COUNTY_KEYWORDS = [
  { region: "Đài Bắc", county: "Đào Viên", keys: ["dao vien", "taoyuan", "quan am", "trung lich", "binh tran", "duong mai", "quy son", "dai vien", "lu truc", "桃園"] },
  { region: "Đài Bắc", county: "Tân Trúc", keys: ["tan truc", "hsinchu", "ho khau", "tan phong", "truc bac", "新竹"] },
  { region: "Đài Bắc", county: "Tân Bắc", keys: ["tan bac", "new taipei", "ban kieu", "tam trong", "trung hoa", "vinh hoa", "ngu co", "lam khau", "新北市"] },
  { region: "Đài Bắc", county: "Cơ Long", keys: ["co long", "keelung", "基隆"] },
  { region: "Đài Bắc", county: "Nghi Lan", keys: ["nghi lan", "yilan", "宜蘭"] },
  { region: "Đài Bắc", county: "Miêu Lật", keys: ["mieu lat", "miaoli", "truc nam", "dau phan", "苗栗"] },
  { region: "Đài Bắc", county: "TP. Đài Bắc", keys: ["tp dai bac", "tp. dai bac", "taipei city", "thanh pho dai bac", "台北市", "臺北市"] },

  { region: "Đài Trung", county: "Chương Hóa", keys: ["chuong hoa", "changhua", "vien lam", "loc cang", "hoa my", "khue ho", "彰化"] },
  { region: "Đài Trung", county: "Nam Đầu", keys: ["nam dau", "nantou", "pho ly", "thao don", "南投"] },
  { region: "Đài Trung", county: "Vân Lâm", keys: ["van lam", "yunlin", "dau luc", "ho vi", "雲林"] },
  { region: "Đài Trung", county: "TP. Đài Trung", keys: ["tp dai trung", "tp. dai trung", "taichung", "dai giap", "phong nguyen", "dai ly", "thanh thuy", "ngo the", "hau ly", "tan tu", "台中", "臺中"] },

  { region: "Đài Nam", county: "TP. Cao Hùng", keys: ["cao hung", "kaohsiung", "cuong son", "phuong son", "tieu cang", "dai lieu", "lam vien", "nam tu", "高雄"] },
  { region: "Đài Nam", county: "Gia Nghĩa", keys: ["gia nghia", "chiayi", "dan hung", "嘉義"] },
  { region: "Đài Nam", county: "Bình Đông", keys: ["binh dong", "pingtung", "trieu chau", "屏東"] },
  { region: "Đài Nam", county: "TP. Đài Nam", keys: ["tp dai nam", "tp. dai nam", "tainan", "vinh khang", "tan doanh", "thien hoa", "nhan duc", "台南", "臺南", "仁德"] },

  { region: "Đông Đài Loan", county: "Hoa Liên", keys: ["hoa lien", "hualien", "花蓮"] },
  { region: "Đông Đài Loan", county: "Đài Đông", keys: ["dai dong", "taitung", "台東", "臺東"] },
  { region: "Đông Đài Loan", county: "Bành Hồ", keys: ["banh ho", "penghu", "澎湖"] }
];

const INDUSTRY_KEYWORDS = [
  { name: "Giúp việc gia đình", keys: ["giup viec", "khan ho cong", "cham ong", "cham ba", "cham cu", "viec nha"] },
  { name: "Hộ lý", keys: ["ho ly", "duong lao", "benh vien", "vien duong", "y ta", "cham soc nguoi gia"] },
  { name: "CNC", keys: ["cnc", "may phay", "may tien", "tien phay", "co khi chinh xac"] },
  { name: "Xây dựng", keys: ["xay dung", "cop pha", "buoc sat", "do be tong", "cong trinh", "cau duong", "gian giao", "tho ho", "tho xay"] },
  { name: "Dệt may", keys: ["det may", "det vai", "may mac", "may cong nghiep", "cuon vai", "noi soi", "nhuom vai", "may 1 kim"] },
  { name: "Chăn nuôi", keys: ["chan nuoi", "bo sua", "vat sua", "trang trai lon", "trang trai ga", "gia cam", "chuong trai"] },
  { name: "Nông nghiệp", keys: ["nong nghiep", "trong rau", "nha kinh", "hoa lan", "thu hoach", "nong trai", "trai cay", "cay trong", "hai che"] },
  { name: "Nấu ăn", keys: ["nau an", "dau bep", "phu bep", "nha hang", "quan an", "suat an", "bep an"] },
  { name: "Điện tử", keys: ["lap rap dien tu", "phong sach", "bo mach", "ban dan", "linh kien dien tu", "quang hoc", "ban mach", "pcb", "cong xuong dien tu", "don dien tu"] },
  { name: "Công xưởng", keys: ["oc vit", "thao tac may", "cong xuong", "nha may", "dong goi", "thuc pham", "nhua", "ep nhua", "kim loai", "dot dap", "co khi", "han", "go"] }
];

function normalizeVi(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function extractLabeledLine(lines, regex) {
  for (const l of lines) {
    const m = l.match(regex);
    if (m && m[1]) return m[1].trim();
  }
  return "";
}

function parseOrderOffline(rawText, options = {}) {
  const cleanRaw = String(rawText || "").trim();
  const norm = normalizeVi(cleanRaw);
  const lines = cleanRaw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  const msMatch = cleanRaw.match(/\b(MS\s*[-:]?\s*[A-Z0-9]+)\b/i);
  const companyLine = extractLabeledLine(lines, /^(?:[-•*]\s*)?(?:công\s*ty|nhà\s*máy|công\s*xưởng|chủ\s*sử\s*dụng)\s*[:\-]\s*(.+)$/i);
  const locationLine = extractLabeledLine(lines, /^(?:[-•*]\s*)?(?:địa\s*điểm|khu\s*vực|địa\s*chỉ)\s*[:\-]\s*(.+)$/i);
  const reqLine = extractLabeledLine(lines, /^(?:[-•*]\s*)?(?:yêu\s*cầu)\s*[:\-]\s*(.+)$/i);
  const workLine = extractLabeledLine(lines, /^(?:[-•*]\s*)?(?:nội\s*dung\s*công\s*việc|công\s*việc|mô\s*tả\s*công\s*việc)\s*[:\-]\s*(.+)$/i);
  const otLine = extractLabeledLine(lines, /^(?:[-•*]\s*)?(?:tăng\s*ca|làm\s*thêm)\s*[:\-]\s*(.+)$/i);
  const housingLine = extractLabeledLine(lines, /^(?:[-•*]\s*)?(?:phí\s*ăn\s*ở|ăn\s*ở|ký\s*túc\s*xá)\s*[:\-]\s*(.+)$/i);
  const feeLine = extractLabeledLine(lines, /^(?:[-•*]\s*)?(?:phí\s*xuất\s*cảnh|chi\s*phí|phí\s*đi)\s*[:\-]\s*(.+)$/i);
  const interviewLine = extractLabeledLine(lines, /^(?:[-•*]\s*)?(?:hình\s*thức\s*tuyển(?:\s*dụng)?|tuyển\s*dụng)\s*[:\-]?\s*(.+)$/i);
  const shuttleLine = lines.find(l => normalizeVi(l).includes("xe cong ty") || normalizeVi(l).includes("dua don")) || "";

  let title = "";
  if (companyLine) {
    let shortWork = "";
    if (workLine) {
      const cleaned = workLine.replace(/[（(][^）)]*[）)]/g, "").replace(/\.{2,}/g, ", ").replace(/\s+/g, " ").trim();
      shortWork = cleaned.length > 56 ? cleaned.slice(0, 56).replace(/\s+\S*$/, "").replace(/[,\s]+$/, "") : cleaned;
    }
    title = shortWork ? `Công ty ${companyLine} — ${shortWork}` : `Công ty ${companyLine}`;
  } else {
    title = (lines[0] || "Đơn hàng Đài Loan mới")
      .replace(/^[^\p{L}\p{N}]+/u, "")
      .replace(/[^\p{L}\p{N}\)\]]+$/u, "")
      .replace(/^(tuyen gap|tuyen dung|don hang|hot|gap)\s*[:\-–]?\s*/i, "")
      .trim();
  }
  if (title.length > 110) title = title.slice(0, 110).replace(/\s+\S*$/, "") + "…";

  const locSource = normalizeVi(locationLine || cleanRaw) + " " + (locationLine || cleanRaw);
  let region = "Đài Bắc";
  let county = "Đào Viên";
  let matchedLoc = false;
  for (const item of COUNTY_KEYWORDS) {
    if (item.keys.some(k => locSource.includes(k))) {
      region = item.region;
      county = item.county;
      matchedLoc = true;
      break;
    }
  }
  if (!matchedLoc) {
    if (norm.includes("dai trung")) { region = "Đài Trung"; county = "TP. Đài Trung"; }
    else if (norm.includes("dai nam")) { region = "Đài Nam"; county = "TP. Đài Nam"; }
    else if (norm.includes("dong dai loan")) { region = "Đông Đài Loan"; county = "Hoa Liên"; }
    else if (norm.includes("dai bac")) { region = "Đài Bắc"; county = "TP. Đài Bắc"; }
  }

  const normNoParens = normalizeVi(cleanRaw.replace(/[（(][^）)]*[）)]/g, " "));
  let industry = "Công xưởng";
  for (const ind of INDUSTRY_KEYWORDS) {
    if (ind.keys.some(k => normNoParens.includes(k))) {
      industry = ind.name;
      break;
    }
  }

  const hasFastVisa = /(dong visa luon|day du giay to|co giay to san|bay ngay)/.test(norm);
  let status = options.defaultStatus || "open";
  if (/(da tuyen xong|da chot|du nguoi|het chi tieu|ngung tuyen)/.test(norm)) {
    status = "closed";
  } else if (status !== "pending" && (hasFastVisa || /(tuyen gap|bay nhanh|chot gap|can gap|hot|thi ngay)/.test(norm))) {
    status = "urgent";
  }

  const couple_friendly = /(cap vo chong|cap vc|vo chong|2 vo chong|nhan vc)/.test(norm);
  const slotLineRaw = extractLabeledLine(lines, /^(?:[-•*]\s*)?(?:số\s*lượng|cần\s*tuyển|tuyển)\s*[:\-]\s*(.+)$/i);
  const genderScope = normalizeVi(slotLineRaw || cleanRaw);
  const hasMale = /\bnam\b/.test(genderScope);
  const hasFemale = /\bnu\b/.test(genderScope);
  let gender = "Nam / Nữ";
  if (couple_friendly || (hasMale && hasFemale)) gender = "Nam / Nữ";
  else if (hasFemale && !hasMale) gender = "Nữ";
  else if (hasMale && !hasFemale) gender = "Nam";
  else if (industry === "Hộ lý" || industry === "Giúp việc gia đình") gender = "Nữ";
  else if (industry === "Xây dựng" || industry === "CNC") gender = "Nam";

  let total_slots = 10;
  const slotMatch = norm.match(/(?:so luong|can|tuyen)\s*[:\-]?\s*(\d{1,3})\s*(?:nam|nu|lao dong|nguoi|cap|ban|suat)?/);
  if (slotMatch && Number(slotMatch[1]) >= 1 && Number(slotMatch[1]) <= 200) {
    total_slots = Number(slotMatch[1]);
  }

  let age_min = 20, age_max = 40;
  const ageRange = norm.match(/(?:tuoi|do tuoi)?\s*(?:tu\s*)?(\d{2})\s*(?:-|–|~|den|toi)\s*(\d{2})\s*(?:tuoi|t\b)/)
    || norm.match(/(?:tuoi|do tuoi)\s*[:\-]?\s*(\d{2})\s*(?:-|–|~|den)\s*(\d{2})/);
  if (ageRange) {
    age_min = Math.max(18, Number(ageRange[1]));
    age_max = Math.min(58, Number(ageRange[2]));
  } else {
    const ageMaxOnly = norm.match(/(?:duoi|den|toi da)\s*(\d{2})\s*tuoi/);
    if (ageMaxOnly) { age_min = 18; age_max = Number(ageMaxOnly[1]); }
  }

  function parseCm(val) {
    if (!val) return null;
    if (val.includes("m")) {
      const m = val.match(/1m(\d{2})/);
      return m ? Number("1" + m[1]) : null;
    }
    const n = Number(val);
    return (n >= 140 && n <= 195) ? n : null;
  }

  let height_male = gender === "Nữ" ? null : 160;
  let height_female = gender === "Nam" ? null : 150;
  const hmMatch = norm.match(/\bnam\b[^,\n]{0,20}(?:cao\s*)?(1m\d{2}|1[4-9]\d)\s*(?:cm)?/);
  const hfMatch = norm.match(/\bnu\b[^,\n]{0,20}(?:cao\s*)?(1m\d{2}|1[4-9]\d)\s*(?:cm)?/);
  if (hmMatch && gender !== "Nữ") height_male = parseCm(hmMatch[1]) || height_male;
  if (hfMatch && gender !== "Nam") height_female = parseCm(hfMatch[1]) || height_female;
  if (!hmMatch && !hfMatch) {
    const genH = norm.match(/(?:chieu cao|cao)\s*[:\-]?\s*(?:tu\s*)?(1m\d{2}|1[4-9]\d)\s*(?:cm)?/);
    if (genH) {
      const parsed = parseCm(genH[1]);
      if (parsed) {
        if (gender === "Nam") height_male = parsed;
        else if (gender === "Nữ") height_female = parsed;
        else { height_male = parsed; height_female = Math.max(145, parsed - 8); }
      }
    }
  }

  const hasRelativeWeight = /(can nang tuong doi|nang tuong doi|can doi|khong yeu cau can nang)/.test(norm);
  let weight_male = (gender === "Nữ" || hasRelativeWeight) ? null : 50;
  let weight_female = (gender === "Nam" || hasRelativeWeight) ? null : 42;
  let weight_note = hasRelativeWeight ? "Tương đối" : "";
  if (!hasRelativeWeight) {
    const wmMatch = norm.match(/\bnam\b[^,\n]{0,30}(?:nang|can nang)\s*[:\-]?\s*(\d{2})\s*kg?/);
    const wfMatch = norm.match(/\bnu\b[^,\n]{0,30}(?:nang|can nang)\s*[:\-]?\s*(\d{2})\s*kg?/);
    if (wmMatch && gender !== "Nữ") weight_male = Number(wmMatch[1]);
    if (wfMatch && gender !== "Nam") weight_female = Number(wfMatch[1]);
    if (!wmMatch && !wfMatch) {
      const genW = norm.match(/(?:can nang|nang)\s*[:\-]?\s*(?:tu\s*)?(\d{2})\s*kg/);
      if (genW) {
        const w = Number(genW[1]);
        if (gender === "Nam") weight_male = w;
        else if (gender === "Nữ") weight_female = w;
        else { weight_male = w; weight_female = Math.max(38, w - 8); }
      }
    }
  }

  const rejectsTattoo = /(khong lay xam|khong nhan xam|khong xam|ko lay xam|ko xam|k lay xam|khong lay hinh xam)/.test(norm);
  const accepts_tattoo = !rejectsTattoo && /(lay xam|nhan xam|chap nhan xam|lay hinh xam|nhan hinh xam|co xam|xam kin|xam lo|xam tu do|lay sam|nhan sam)/.test(norm);

  const explicitShort = /(thap be|nhan thap|lay thap|khong yeu cau chieu cao|khong quan trong ngoai hinh)/.test(norm);
  const accepts_short = explicitShort
    || (height_male !== null && height_male <= 158)
    || (height_female !== null && height_female <= 150)
    || (weight_male !== null && weight_male <= 48)
    || (weight_female !== null && weight_female <= 42);

  const accepts_returnee = !/(chi lay di moi|khong nhan di ve roi|ko nhan dvr)/.test(norm);
  const experience_required = /(bat buoc kinh nghiem|yeu cau kinh nghiem|phai biet han|phai co tay nghe)/.test(norm)
    && !/(khong yeu cau kinh nghiem|khong can kinh nghiem|ko can kinh nghiem)/.test(norm);

  let base_salary_ntd = industry === "Giúp việc gia đình" ? 20000 : 28590;
  const baseMatch = norm.match(/(?:luong co ban|luong cb|lcb)\s*[:\-]?\s*(\d{2})[.,]?(\d{3})/);
  if (baseMatch) base_salary_ntd = Number(baseMatch[1] + baseMatch[2]);

  let overtime_hours = industry === "Giúp việc gia đình" ? 32 : 65;
  let overtime_text = "55 – 75 giờ/tháng";
  const otMonth = norm.match(/(?:tang ca|lam them)[^.\n]{0,40}?(\d{2,3})\s*(?:(?:-|–|~|den)\s*(\d{2,3}))?\s*(?:gio|tieng|h)\s*(?:\/\s*thang|thang)?/);
  const otDay = norm.match(/(?:tang ca|lam them)[^.\n]{0,60}?(?:khoang\s*)?(\d)\s*(?:-|–|~|den)\s*(\d)\s*(?:gio|tieng|h)(?:\s*\/\s*ngay)?/);
  const otDaySingle = norm.match(/(?:tang ca|lam them)[^.\n]{0,40}?(\d)\s*(?:gio|tieng|h)\s*\/\s*ngay/);

  if (otMonth && Number(otMonth[1]) >= 20) {
    const a = Number(otMonth[1]);
    const b = otMonth[2] ? Number(otMonth[2]) : a;
    overtime_hours = Math.round((a + b) / 2);
    overtime_text = otMonth[2] ? `${a} – ${b} giờ/tháng` : `~${a} giờ/tháng`;
  } else if (otDay) {
    const d1 = Number(otDay[1]), d2 = Number(otDay[2]);
    const m1 = d1 * 24, m2 = d2 * 24;
    overtime_hours = Math.round((m1 + m2) / 2);
    overtime_text = `Hiện tăng ca ${d1} – ${d2} giờ/ngày (~${m1} – ${m2}h/tháng)`;
  } else if (otDaySingle) {
    const d = Number(otDaySingle[1]);
    overtime_hours = d * 24;
    overtime_text = `Tăng ca ~${d} giờ/ngày (~${overtime_hours}h/tháng)`;
  } else if (otLine) {
    overtime_text = otLine.length > 90 ? otLine.slice(0, 90) + "…" : otLine;
  }
  if (norm.includes("nhieu nguoi viet") && !overtime_text.includes("người Việt")) {
    overtime_text += " • Xưởng nhiều người Việt";
  }

  const hourlyOt = Math.round((base_salary_ntd / 240) * 1.45);
  let total_income_min_ntd = Math.round((base_salary_ntd + Math.max(0, overtime_hours - 12) * hourlyOt) / 500) * 500;
  let total_income_max_ntd = Math.round((base_salary_ntd + (overtime_hours + 14) * hourlyOt) / 500) * 500;
  const totMatch = norm.match(/(?:tong thu nhap|thu nhap|thuc linh)\s*[:\-]?\s*(?:tu\s*)?(\d{2})[.,]?(\d{3})(?:\s*(?:-|–|~|den)\s*(\d{2})[.,]?(\d{3}))?/);
  if (totMatch) {
    total_income_min_ntd = Number(totMatch[1] + totMatch[2]);
    total_income_max_ntd = totMatch[3] ? Number(totMatch[3] + totMatch[4]) : total_income_min_ntd + 5000;
  }

  let housing_benefit = "Trừ ăn ở 2.500 NT$/tháng theo quy định Đài Loan";
  if (housingLine) {
    housing_benefit = `Phí ăn ở: ${housingLine}`;
  } else if (/(bao an o|bao cho o|cho o mien phi|mien phi.*o|khong tru an o|ko tru an o|mien phi 100)/.test(norm)) {
    housing_benefit = "Chủ bao chỗ ở miễn phí / hỗ trợ ăn ca không trừ phí";
  } else {
    const deduct = norm.match(/tru(?:\s*an o)?\s*(\d[.,]?\d{3})/);
    if (deduct) housing_benefit = `Trừ ăn ở ${deduct[1].replace(",", ".")} NT$/tháng`;
  }
  if (shuttleLine && !normalizeVi(housing_benefit).includes("dua don")) {
    housing_benefit += " • Có xe công ty đưa đón đi làm";
  }

  let interview_type = "Form + PV Line";
  if (interviewLine) interview_type = interviewLine.replace(/\s+/g, " ").trim();
  else if (norm.includes("form") && norm.includes("line")) interview_type = "Form + PV Line";
  else if (norm.includes("tuyen form") || norm.includes("gui form")) interview_type = "Tuyển Form lấy nhanh";
  else if (norm.includes("line")) interview_type = "Phỏng vấn Line trực tiếp";

  let officer_id = options.officerId || "off-hung";
  if (!options.officerId) {
    if (industry === "Hộ lý" || industry === "Giúp việc gia đình") officer_id = "off-thanhthao";
    else if (region === "Đài Trung") officer_id = "off-maianh";
    else if (region === "Đài Nam" || region === "Đông Đài Loan") officer_id = "off-quocbao";
  }

  const regionCodeMap = { "Đài Bắc": "DB", "Đài Trung": "DT", "Đài Nam": "DN", "Đông Đài Loan": "DD" };
  const id = msMatch
    ? msMatch[1].toUpperCase().replace(/\s+/g, " ").trim()
    : `TW-${regionCodeMap[region] || "TW"}-${Math.floor(2620 + Math.random() * 7200)}`;

  const requirements = [];
  if (reqLine) requirements.push(reqLine);
  requirements.push(`Tuyển ${gender} (${total_slots} suất), độ tuổi ${age_min} – ${age_max} tuổi`);
  if (hasFastVisa) requirements.push("Đầy đủ giấy tờ, đóng Visa luôn");
  if (accepts_tattoo) requirements.push("Chấp nhận hình xăm");
  if (accepts_short) requirements.push("Nhận ứng viên thấp bé");

  return {
    id,
    company_name: companyLine || "",
    title,
    region,
    county,
    location_detail: locationLine || `${county}, ${region}`,
    industry,
    status,
    gender,
    total_slots,
    remaining_slots: status === "closed" ? 0 : total_slots,
    age_min,
    age_max,
    height_male,
    height_female,
    weight_male,
    weight_female,
    weight_note,
    accepts_tattoo,
    accepts_short,
    couple_friendly,
    accepts_returnee,
    experience_required,
    experience_note: experience_required ? "Yêu cầu có kinh nghiệm" : "Không yêu cầu kinh nghiệm",
    base_salary_ntd,
    total_income_min_ntd,
    total_income_max_ntd,
    overtime_hours,
    overtime_text,
    exit_fee_text: feeLine || "Phí xuất cảnh minh bạch theo quy định (tư vấn qua Zalo)",
    housing_benefit,
    interview_type,
    fast_visa_tag: hasFastVisa ? "Đầy đủ giấy tờ, đóng Visa luôn" : "",
    requirements,
    summary: workLine || (cleanRaw.length > 280 ? cleanRaw.slice(0, 280).trim() + "…" : cleanRaw),
    officer_id
  };
}

/**
 * Optional LLM Extraction via Gemini / OpenAI API when API key is configured.
 * Automatically falls back to parseOrderOffline if no key or network error.
 */
async function parseOrderSmart(rawText, options = {}) {
  const baseline = parseOrderOffline(rawText, options);
  const geminiKey = options.geminiApiKey || process.env.GEMINI_API_KEY;
  const openaiKey = options.openaiApiKey || process.env.OPENAI_API_KEY;

  const prompt = `Trích xuất thông tin đơn hàng xuất khẩu lao động Đài Loan sau đây thành JSON đúng schema (chỉ trả về JSON hợp lệ, không markdown).
Schema:
{"id":"string","company_name":"string","title":"string","region":"Đài Bắc|Đài Trung|Đài Nam|Đông Đài Loan","county":"string","location_detail":"string","industry":"Công xưởng|Điện tử|CNC|Xây dựng|Dệt may|Nông nghiệp|Chăn nuôi|Nấu ăn|Hộ lý|Giúp việc gia đình","status":"open|urgent|closed|pending","gender":"Nam|Nữ|Nam / Nữ","total_slots":number,"age_min":number,"age_max":number,"height_male":number|null,"height_female":number|null,"weight_male":number|null,"weight_female":number|null,"weight_note":"string","accepts_tattoo":boolean,"accepts_short":boolean,"couple_friendly":boolean,"accepts_returnee":boolean,"experience_required":boolean,"base_salary_ntd":number,"total_income_min_ntd":number,"total_income_max_ntd":number,"overtime_text":"string","exit_fee_text":"string","housing_benefit":"string","interview_type":"string","fast_visa_tag":"string","summary":"string"}

Văn bản đơn hàng:
${rawText}`;

  try {
    if (geminiKey) {
      const model = options.geminiModel || process.env.GEMINI_MODEL || "gemini-2.5-flash";
      const parts = [{ text: prompt }];
      if (options.imageBase64 && options.imageMimeType) {
        parts.push({ inline_data: { mime_type: options.imageMimeType, data: options.imageBase64 } });
      }
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.1 }
          })
        }
      );
      if (res.ok) {
        const data = await res.json();
        const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (txt) {
          const parsed = JSON.parse(txt.replace(/```json|```/g, "").trim());
          return { ...baseline, ...parsed, status: options.defaultStatus === "pending" ? "pending" : (parsed.status || baseline.status), officer_id: options.officerId || baseline.officer_id, _parser: "gemini" };
        }
      }
    } else if (openaiKey) {
      const model = options.openaiModel || process.env.OPENAI_MODEL || "gpt-4o-mini";
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
          temperature: 0.1
        })
      });
      if (res.ok) {
        const data = await res.json();
        const txt = data?.choices?.[0]?.message?.content;
        if (txt) {
          const parsed = JSON.parse(txt);
          return { ...baseline, ...parsed, status: options.defaultStatus === "pending" ? "pending" : (parsed.status || baseline.status), officer_id: options.officerId || baseline.officer_id, _parser: "openai" };
        }
      }
    }
  } catch (err) {
    // Graceful fallback to offline Vietnamese NLP parser
  }

  return { ...baseline, _parser: "offline-nlp" };
}

module.exports = {
  normalizeVi,
  parseOrderOffline,
  parseOrderSmart,
  COUNTY_KEYWORDS,
  INDUSTRY_KEYWORDS
};
