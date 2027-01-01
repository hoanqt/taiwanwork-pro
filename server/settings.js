const { AppError } = require("./errors");
const { companyTopics } = require("./agent/knowledge");

const REQUIRED_CHOICES = {
  industry: "Ngành nghề", region: "Khu vực", total_slots: "Số lượng", base_salary_ntd: "Lương cơ bản",
  company_name: "Nhà máy / chủ sử dụng", gender: "Giới tính", age_max: "Độ tuổi", fee_text: "Chi phí",
  deadline: "Hạn nộp hồ sơ", approval_no: "Số phiếu chấp thuận"
};

const DEFAULTS = {
  site_name: "TaiwanWork",
  // Đơn vị đứng tên web. Chủ dự án xác nhận tên và giấy phép ngày 26/12/2026. Ô nào để trống thì khách không thấy.
  company_name: "CÔNG TY CỔ PHẦN ĐÀO TẠO NHÂN LỰC QUỐC TẾ T&G",
  company_short: "T&G",
  license_no: "52/LĐTBXH-GP",
  company_address: "",
  company_rep: "",
  company_hours: "",
  company_website: "",
  hotline_phone: "",
  hotline_phone_2: "",
  hotline_name: "",
  auto_publish: false,
  /** Tự lấy đơn: có tin mới trong nhóm đang dùng thì tự đọc sau ít giây, không chờ ai bấm. Tắt thì chỉ lấy khi cán bộ bấm Lấy đơn ngay. */
  zalo_auto: true,
  /** Bao lâu hỏi lại Zalo cả nhóm một lần để vét tin lọt lúc rớt mạng. 0 là theo mức mặc định của server/zalo/auto.js. */
  auto_scan_minutes: 0,
  first_scan_days: 3,
  near_duplicate_percent: 85,
  required_fields: ["industry", "region", "total_slots", "base_salary_ntd"],
  /** Chủ dự án quyết ngày 26/12/2026: tin không ghi lương cơ bản thì lấy mức này. 0 là không tự điền. */
  default_salary_ntd: 30900,
  /** Chủ dự án quyết ngày 26/12/2026: đơn đăng quá số ngày này tự chuyển sang Hết hạn. 0 là không tự chuyển. */
  expire_days: 15,
  ntd_to_vnd: 800,
  /** Bản web hai tab Đài Loan, Châu Âu ở link riêng /hai-ben. Tắt thì khách mở link đó sẽ về trang chính, cán bộ vẫn nhập đơn được. */
  eu_enabled: true,
  staff_auto_publish: true, // chỉ web hai tab: nhóm Zalo của nhân viên tuyển dụng có đơn chữ đủ thông tin, không trùng thì tự lên web, xem autoPost ở groups.js
  source_lock: false, // chỉ web hai tab: mỗi cán bộ chỉ xem nguồn đơn của mình, xem source-lock.js
  /** Tỷ giá để ghi thêm tiền Việt cạnh lương euro. 0 là chưa nhập, web chỉ ghi euro. */
  eur_to_vnd: 0,
  /** Nút Tư Vấn Miễn Phí. Chủ dự án duyệt nội dung xin đồng ý (server/leads.js) và quyết ngày 26/12/2026: 1 tháng không liên hệ thì xóa hẳn thông tin khách. */
  lead_form_enabled: true,
  lead_call_minutes: 120,
  lead_keep_months: 1,
  /** Chỉ web hai tab, chỉ bật khi chủ dự án đã duyệt đúng câu chữ (applyOwnerOk ở care-routes.js): khách gửi phản ánh trên web (tickets.js), nút mở thẳng camera để chụp tờ rơi (dan-don.js). */
  complaint_form: false,
  flyer_camera: false,
  /** Chỉ web hai tab, cũng chỉ bật khi đã duyệt câu chữ: đăng ký tư vấn bản ngắn và cán bộ nhập khách thay (leads.js). Bật ở Cài đặt → Phần chờ duyệt câu chữ. */
  lead_v2: false,
  /** Chỉ web hai tab, tắt tới khi chủ dự án duyệt câu xin đồng ý: lập hồ sơ người lao động giữ 5 năm (workers.js). worker_refer: cho người giới thiệu xem đang ở bước nào, còn chờ luật sư trả lời. */
  worker_files: false,
  worker_refer: false,
  agent_enabled: true,
  /** Lưu câu hỏi đã che thông tin riêng để thống kê, và cho Claude chạy theo lịch đọc báo cáo ẩn danh (server/insight.js). Tắt thì câu trong chính sách trên web tự đổi theo. */
  save_questions: true,
  claude_report: true,
  agent_topics: {}
};

const VALIDATORS = {
  site_name: v => String(v).trim().slice(0, 60) || DEFAULTS.site_name,
  company_name: text(120), company_short: text(30), license_no: text(60), company_address: text(200), company_rep: text(80), company_hours: text(80),
  company_website: v => {
    const s = String(v || "").trim(); if (!s) return "";
    try { const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); if (u.protocol !== "https:" || !u.hostname.includes(".")) throw new Error(); return u.toString().slice(0, 200); }
    catch { throw new AppError(400, "Trang web công ty không hợp lệ (ví dụ https://tencongty.vn)."); }
  },
  hotline_phone: phone,
  hotline_phone_2: phone,
  hotline_name: v => String(v || "").trim().slice(0, 60),
  auto_publish: v => v === true,
  zalo_auto: v => v === true,
  auto_scan_minutes: v => int(v, 0, 1440, "Chu kỳ tự quét", [0, 15, 30, 60, 120, 240]),
  first_scan_days: v => int(v, 1, 30, "Số ngày quét lần đầu"),
  near_duplicate_percent: v => int(v, 60, 99, "Ngưỡng nghi trùng"),
  required_fields: v => {
    if (!Array.isArray(v) || !v.length || v.some(k => !REQUIRED_CHOICES[k])) throw new AppError(400, "Danh sách trường bắt buộc không hợp lệ.");
    return [...new Set(v)];
  },
  default_salary_ntd: v => (Number(v) === 0 ? 0 : int(v, 10000, 150000, "Lương mặc định")),
  expire_days: v => int(v, 0, 90, "Số ngày đơn hết hạn"),
  ntd_to_vnd: v => int(v, 500, 1500, "Tỷ giá Đài tệ"),
  eu_enabled: v => v === true,
  staff_auto_publish: v => v === true,
  source_lock: v => v === true,
  eur_to_vnd: v => (Number(v) === 0 ? 0 : int(v, 15000, 60000, "Tỷ giá euro")),
  lead_form_enabled: v => v === true,
  lead_call_minutes: v => int(v, 15, 780, "Thời gian phải gọi lại"),
  lead_keep_months: v => int(v, 1, 60, "Số tháng giữ thông tin khách"),
  complaint_form: v => v === true,
  flyer_camera: v => v === true,
  lead_v2: v => v === true,
  worker_files: v => v === true,
  worker_refer: v => v === true,
  agent_enabled: v => v === true,
  save_questions: v => v === true,
  claude_report: v => v === true,
  /** Câu trả lời công ty đã duyệt cho trợ lý. Để trống một mục là trợ lý lại chuyển câu đó cho cán bộ. */
  agent_topics: v => {
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new AppError(400, "Nội dung trợ lý không hợp lệ.");
    const out = {};
    for (const { id, title } of companyTopics()) {
      const text = String(v[id] ?? "").replace(/\r/g, "").trim();
      if (text.length > 1500) throw new AppError(400, `Câu trả lời "${title}" dài quá 1.500 ký tự.`);
      if (text) out[id] = text;
    }
    return out;
  }
};

function text(max) { return v => String(v || "").replace(/\s+/g, " ").trim().slice(0, max); }

/** Thông tin công ty đưa ra cho khách: chỉ gồm ô đã nhập. */
const COMPANY = { name: "company_name", short: "company_short", license_no: "license_no", address: "company_address", representative: "company_rep", hours: "company_hours", website: "company_website" };
const companyInfo = c => Object.fromEntries(Object.entries(COMPANY).filter(([, k]) => c[k]).map(([out, k]) => [out, c[k]]));

function phone(v) {
  const d = String(v || "").replace(/\D/g, "");
  if (d && !/^0\d{8,10}$/.test(d)) throw new AppError(400, "Số hotline không hợp lệ (ví dụ 0900000009).");
  return d;
}

/** Các số hotline của công ty đang dùng, số 1 đứng trước. */
const hotlines = c => [...new Set([c.hotline_phone, c.hotline_phone_2].filter(Boolean))];

function int(v, min, max, label, choices = null) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max || (choices && !choices.includes(n))) {
    throw new AppError(400, `${label} không hợp lệ.`);
  }
  return n;
}

class Settings {
  constructor(db) { this.db = db; }
  all() {
    const out = { ...DEFAULTS };
    for (const r of this.db.all("SELECT key, value FROM settings")) {
      if (r.key in DEFAULTS) out[r.key] = JSON.parse(r.value);
    }
    return out;
  }
  get(key) { return this.all()[key]; }
  update(patch) {
    const clean = {};
    for (const [k, v] of Object.entries(patch || {})) {
      if (!VALIDATORS[k]) throw new AppError(400, `Không có cài đặt "${k}".`);
      clean[k] = VALIDATORS[k](v);
    }
    this.db.tx(() => {
      for (const [k, v] of Object.entries(clean)) this.setRaw(k, v);
    });
    return this.all();
  }
  setRaw(key, value) {
    this.db.run(
      "INSERT INTO settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
      key, JSON.stringify(value), new Date().toISOString()
    );
  }
  getRaw(key) {
    const r = this.db.get("SELECT value FROM settings WHERE key=?", key);
    return r ? JSON.parse(r.value) : null;
  }
  removeRaw(key) { this.db.run("DELETE FROM settings WHERE key=?", key); }
}

module.exports = { Settings, DEFAULTS, REQUIRED_CHOICES, hotlines, companyInfo };
