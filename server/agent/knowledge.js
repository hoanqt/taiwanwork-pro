/**
 * Tri thức của agent. Quy tắc:
 *  - "verified": có nguồn chính thức, agent được nói.
 *  - "approved": công ty đã duyệt nội dung, agent được nói.
 *  - "needs_approval": agent KHÔNG được nói, chỉ chuyển cán bộ, cho đến khi công ty nhập câu trả lời trong Cài đặt → Kiến thức trợ lý (lưu ở cài đặt agent_topics).
 */
const MIN_WAGE = [
  { from: "2026-01-01", ntd: 29500 },
  { from: "2027-01-01", ntd: 30900 }
];
const MIN_WAGE_SOURCE = "https://www.mol.gov.tw/1607/1632/1633/102791/";
// Khán hộ công và giúp việc tại nhà không áp dụng lương tối thiểu chung.
const WAGE_EXEMPT = ["Giúp việc gia đình"];

const vnDate = now => new Date(now + 7 * 3600e3).toISOString().slice(0, 10);
const dmy = iso => iso.split("-").reverse().map(Number).join("/");
const nt = n => `${Number(n).toLocaleString("vi-VN")} NT$`;

function minWage(now) {
  const today = vnDate(now);
  const current = [...MIN_WAGE].reverse().find(w => w.from <= today) || null;
  const next = MIN_WAGE.find(w => w.from > today) || null;
  return { current, next };
}

/** Lương cơ bản để nói với người khác. Mức tạm ghi thì phải nói rõ là tạm ghi. */
const payText = (o, unit = "") => (o.base_salary_ntd ? `${nt(o.base_salary_ntd)}${unit}${o.salary_assumed ? " (tạm ghi, tin chưa nêu lương)" : ""}` : "");

/** Cảnh báo khi lương ghi trong đơn thấp hơn mức tối thiểu đang hoặc sắp áp dụng. */
function wageWarning(order, now, { short = false } = {}) {
  if (!order.base_salary_ntd || WAGE_EXEMPT.includes(order.industry)) return "";
  const { current, next } = minWage(now);
  if (current && order.base_salary_ntd < current.ntd) {
    if (short) return `lương thấp hơn mức tối thiểu ${nt(current.ntd)} của Đài Loan`;
    return `Lương cơ bản ${nt(order.base_salary_ntd)} thấp hơn mức tối thiểu hiện hành của Đài Loan (${nt(current.ntd)})${next ? `, từ ${dmy(next.from)} là ${nt(next.ntd)}` : ""}.`;
  }
  if (short) return next && order.base_salary_ntd < next.ntd ? `từ ${dmy(next.from)} mức tối thiểu là ${nt(next.ntd)}` : "";
  if (next && order.base_salary_ntd < next.ntd) return `Từ ${dmy(next.from)} lương tối thiểu Đài Loan là ${nt(next.ntd)}, cao hơn mức ${nt(order.base_salary_ntd)} ghi trong đơn.`;
  return "";
}

/** Câu ngắn hiện ngay trên đơn cho người lao động. */
function wageNote(order, now) {
  if (order.salary_assumed) return `Tin tuyển dụng chưa ghi lương cơ bản, web tạm ghi ${nt(order.base_salary_ntd)}. Anh/chị hỏi cán bộ mức lương thật của đơn này.`;
  if (!order.base_salary_ntd || WAGE_EXEMPT.includes(order.industry)) return "";
  const { current, next } = minWage(now);
  if (current && order.base_salary_ntd < current.ntd) return `Lương trong tin thấp hơn mức tối thiểu ${nt(current.ntd)} của Đài Loan. Hãy hỏi cán bộ trước khi nộp hồ sơ.`;
  if (next && order.base_salary_ntd < next.ntd) return `Từ ${dmy(next.from)} lương tối thiểu Đài Loan là ${nt(next.ntd)}. Hãy hỏi cán bộ mức lương mới của đơn này.`;
  return "";
}

/** Câu trả lời về công ty, ghép từ mục Thông tin công ty trong Cài đặt. Chưa có tên công ty thì trả rỗng để trợ lý chuyển cho cán bộ. */
function companyAnswer(c = {}) {
  if (!c.company_name) return "";
  return [`Web này do ${c.company_name} đứng tên${c.license_no ? `, giấy phép đưa người lao động đi làm việc ở nước ngoài số ${c.license_no}` : ""}.`, c.company_address && `Địa chỉ: ${c.company_address}.`, c.company_hours && `Giờ làm việc: ${c.company_hours}.`, c.company_website && `Trang của công ty: ${c.company_website}`,
    c.license_no && "Anh/chị nên tự đối chiếu giấy phép trên trang của Cục Quản lý lao động ngoài nước (dolab.moha.gov.vn).", "Trên web có cả đơn của đơn vị khác, nên trước khi nộp hồ sơ hãy hỏi cán bộ đơn vị nào đứng tên đơn đó."].filter(Boolean).join(" ");
}
/** Nội dung trợ lý được nói thay công ty: phần công ty tự viết, cộng câu trả lời về công ty ghép từ Cài đặt nếu công ty chưa tự viết. */
const approvedTopics = c => ({ ...(companyAnswer(c) ? { thong_tin_cong_ty: companyAnswer(c) } : {}), ...(c.agent_topics || {}) });

const TOPICS = {
  luong_toi_thieu: {
    title: "Lương tối thiểu Đài Loan", status: "verified", checked_at: "2026-12-25", source: MIN_WAGE_SOURCE,
    answer: now => {
      const { current, next } = minWage(now);
      return `Lương tối thiểu Đài Loan hiện là ${nt(current.ntd)}/tháng${next ? `, từ ${dmy(next.from)} tăng lên ${nt(next.ntd)}/tháng` : ""}. Mức này áp dụng cho nhà máy, xây dựng và các việc thuộc Luật Tiêu chuẩn lao động. Giúp việc và khán hộ công tại nhà có mức riêng, anh/chị hỏi cán bộ trước khi ký.`;
    }
  },
  duong_day_1955: {
    title: "Đường dây 1955 tại Đài Loan", status: "verified", checked_at: "2026-12-25", source: "https://english.mol.gov.tw/homeinfo/6458/6556",
    answer: () => "Nếu đang ở Đài Loan, anh/chị gọi số 1955: đường dây miễn phí của Bộ Lao động Đài Loan, trực 24/7, có người nói tiếng Việt. Trường hợp nguy hiểm ngay lúc này, gọi cảnh sát 110."
  },
  kiem_tra_don_that: {
    title: "Kiểm tra đơn thật, tránh lừa đảo", status: "verified", checked_at: "2026-12-25", source: "https://dolab.moha.gov.vn",
    answer: () => "Trước khi nộp tiền, anh/chị nên:\n1. Hỏi tên công ty phái cử và số giấy phép, rồi đối chiếu trên trang của Cục Quản lý lao động ngoài nước (dolab.moha.gov.vn).\n2. Hỏi số văn bản chấp thuận của đúng đơn đó.\n3. Đọc hợp đồng: lương cơ bản, tiền ăn ở, các khoản phải nộp.\n4. Chỉ nộp tiền cho công ty và lấy phiếu thu có dấu. Không chuyển vào tài khoản cá nhân, không đưa bản gốc giấy tờ cho người lạ giữ."
  },
  chi_phi: { title: "Chi phí đi Đài Loan", status: "needs_approval", answer: null, need: "Bảng phí chính thức theo từng loại đơn: tiền dịch vụ, học phí, khám sức khỏe, visa, vé máy bay, ký quỹ (nếu có)" },
  ho_so_giay_to: {
    title: "Hồ sơ cần chuẩn bị", status: "needs_approval", answer: null, need: "Danh sách giấy tờ chính thức của công ty, và cách xử lý khi chưa có hộ chiếu",
    draft: "Hộ chiếu còn hạn, CCCD, ảnh 4x6 nền trắng, giấy khám sức khỏe tại bệnh viện chỉ định, phiếu lý lịch tư pháp số 2 (lấy từ câu trả lời của web cũ, chưa được xác nhận)"
  },
  quy_trinh_thoi_gian: { title: "Quy trình và thời gian xuất cảnh", status: "needs_approval", answer: null, need: "Các bước và thời gian thực tế từng bước" },
  vay_von: { title: "Hỗ trợ vay vốn, trả góp phí", status: "needs_approval", answer: null, need: "Ngân hàng liên kết, điều kiện, hạn mức" },
  hoa_hong_ctv: { title: "Chính sách cộng tác viên", status: "needs_approval", answer: null, need: "Mức hoa hồng, thời điểm chi trả, điều kiện" },
  hoc_tieng: { title: "Học tiếng Trung", status: "needs_approval", answer: null, need: "Có bắt buộc học không, học bao lâu, học phí" },
  suc_khoe: { title: "Yêu cầu sức khỏe (cận thị, bệnh nền, mang thai)", status: "needs_approval", answer: null, need: "Quy định khám sức khỏe và các trường hợp không nhận" },
  thong_tin_cong_ty: { title: "Thông tin công ty", status: "needs_approval", answer: null, need: "Tên pháp nhân đứng sau web, số giấy phép, địa chỉ, giờ làm việc" },
  hinh_xam_tien_an: { title: "Hình xăm, tiền án", status: "needs_approval", answer: null, need: "Quy định nhận hồ sơ có hình xăm hoặc tiền án theo từng loại đơn" }
};

function getTopic(id, now, approved = {}) {
  const t = TOPICS[id];
  if (!t) return null;
  const own = t.status === "needs_approval" && approved && approved[id];
  if (own) return { id, title: t.title, usable: true, text: own, source: null, need: t.need };
  const usable = t.status === "verified" || t.status === "approved";
  return { id, title: t.title, usable, text: usable ? (typeof t.answer === "function" ? t.answer(now) : t.answer) : null, source: usable ? t.source || null : null, need: t.need || null };
}
/** Các chủ đề do công ty tự nhập câu trả lời. */
const companyTopics = (approved = {}) => Object.entries(TOPICS).filter(([, t]) => t.status === "needs_approval").map(([id, t]) => ({ id, title: t.title, need: t.need, draft: t.draft || null, text: approved[id] || "" }));
const missingTopics = (approved = {}) => companyTopics(approved).filter(t => !t.text);

module.exports = { TOPICS, getTopic, missingTopics, companyTopics, minWage, wageWarning, wageNote, payText, approvedTopics, nt, dmy, vnDate };
