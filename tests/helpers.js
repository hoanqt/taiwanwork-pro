const { Database } = require("../server/db");
const { AuditLog } = require("../server/audit");
const { Settings } = require("../server/settings");
const { UserService } = require("../server/users");
const { OrderService } = require("../server/orders");

const NOW = Date.UTC(2026, 11, 25, 4, 0);

/** Dữ liệu dưới đây chỉ dùng để kiểm thử, không bao giờ được nạp vào hệ thống thật. */
async function makeWorld({ now = () => NOW } = {}) {
  const db = new Database(":memory:");
  const audit = new AuditLog(db), settings = new Settings(db);
  const users = new UserService({ db, audit, now });
  const orders = new OrderService({ db, audit, settings, users, now });
  const mk = async (name, phone, role, extra = {}) => { const v = await users.create(null, { name, phone, role, password: "thu-nghiem-2468", ...extra }); return users.byId(v.id); };
  const admin = await mk("Admin Thử", "0900000001", "super_admin");
  const recruiter = await mk("Cán Bộ Thử", "0900000002", "recruiter", { show_public: true, title: "Cán bộ tư vấn" });
  const viewer = await mk("Chỉ Xem Thử", "0900000003", "viewer");
  const base = { publish: true };
  const add = o => orders.createManual(admin, { ...base, ...o });
  add({ code: "MS 9001", title: "Xưởng thử nghiệm A – đóng gói thực phẩm", company_name: "XƯỞNG THỬ A", region: "Đài Nam", county: "TP. Đài Nam", industry: "Công xưởng", gender: "Nam / Nữ", total_slots: 10, age_min: 20, age_max: 40, height_female: 150, height_male: 160, base_salary_ntd: 31000, housing_text: "Trừ 2.500 NT$/tháng", overtime_text: "2 – 3 giờ/ngày", experience_required: false, officer_id: recruiter.id });
  add({ code: "MS 9002", title: "Xưởng thử nghiệm B – CNC", company_name: "XƯỞNG THỬ B", region: "Đài Trung", county: "TP. Đài Trung", industry: "CNC", gender: "Nam", total_slots: 5, age_min: 20, age_max: 35, height_male: 162, base_salary_ntd: 29500, fee_text: "Phí thấp, hỏi cán bộ", accepts_tattoo: false, deadline: "2026-12-27" });
  add({ code: "MS 9003", title: "Xưởng thử nghiệm C – dệt", company_name: "XƯỞNG THỬ C", region: "Đài Trung", county: "Chương Hóa", industry: "Dệt may", gender: "Nam / Nữ", total_slots: 8, age_min: 18, age_max: 45, base_salary_ntd: 28590, accepts_tattoo: true, couple_friendly: true, experience_required: false });
  add({ code: "MS 9004", title: "Giúp việc gia đình thử nghiệm", region: "Đài Bắc", county: "Tân Bắc", industry: "Giúp việc gia đình", gender: "Nữ", total_slots: 2, age_min: 25, age_max: 50, base_salary_ntd: 20000, summary: "Chăm một cụ bà và việc nhà", housing_text: "Bao ăn ở" });
  orders.insert({ code: "MS 9005", title: "Đơn bí mật chờ duyệt", region: "Đài Nam", industry: "Điện tử", total_slots: null, base_salary_ntd: 31000, company_name: "", summary: "Đơn từ nhóm kín", source: "zalo", group_id: "g1", group_name: "NHÓM KÍN SỐ 1", msg_id: "m1", item_index: 0, sender_name: "Người Đăng Kín", status: "pending", raw_text: "0911222333" });
  return { db, audit, settings, users, orders, admin, recruiter, viewer, now, NOW };
}

/** Mô hình giả: trả lần lượt các phản hồi định sẵn, dùng để thử vòng lặp công cụ và cổng kiểm tra. */
class ScriptedModel {
  constructor(steps) { this.steps = [...steps]; this.requests = []; this.timeoutMs = 5000; }
  async create(req) { this.requests.push(JSON.parse(JSON.stringify({ system: req.system, messages: req.messages, tools: req.tools }))); const s = this.steps.shift(); if (s instanceof Error) throw s; return s; }
}
const say = text => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
const use = (name, input, id = "t1") => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });

module.exports = { makeWorld, ScriptedModel, say, use, NOW };
