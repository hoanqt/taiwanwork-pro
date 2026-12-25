/**
 * TaiwanWork Pro — Browser Demo Backend Adapter (for GitHub Pages / Static Hosting)
 * Automatically activates when running on github.io or when no Express /api server is reachable.
 * Persists orders, officers, approvals, and agent logs in localStorage so staff can test every
 * feature (Login, Post/Approve Orders, Agent Paste Parser, Filters, AI Chatbot) on any device!
 */
(function () {
  const LS_USERS = "twpro_static_users_v2";
  const LS_ORDERS = "twpro_static_orders_v1";
  const LS_LOGS = "twpro_static_logs_v1";
  const LS_SOURCES = "twpro_static_sources_v1";
  const LS_SCAN_META = "twpro_static_scan_meta_v1";
  const LS_ZALO_CONN = "twpro_static_zalo_conn_v2";
  const LS_APPS = "twpro_static_officer_apps_v1";
  const DEMO_QR_SESSIONS = new Map();
  const DEMO_OTP_CHALLENGES = new Map();
  const DEMO_PHONE_LOGIN_OTPS = new Map();

  const DEFAULT_ZALO_GROUP_CATALOG = [
    { group_id: "zalo-group-001", name: "Nhóm Zalo Kho Đơn Đài Bắc - CTV", region: "Đài Bắc", members: 186, last_active: "2 phút trước", default_status: "open" },
    { group_id: "zalo-group-002", name: "Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", region: "Đài Trung", members: 142, last_active: "5 phút trước", default_status: "pending" },
    { group_id: "zalo-group-003", name: "Nhóm Chủ Xưởng Đài Nam - Cao Hùng", region: "Đài Nam", members: 118, last_active: "12 phút trước", default_status: "open" },
    { group_id: "zalo-group-004", name: "Nhóm Hộ Lý & Giúp Việc Đài Loan", region: "Toàn Đài Loan", members: 94, last_active: "18 phút trước", default_status: "open" },
    { group_id: "zalo-group-005", name: "Nhóm Đơn CNC & Điện Tử Đào Viên - Tân Trúc", region: "Đài Bắc", members: 164, last_active: "25 phút trước", default_status: "urgent" },
    { group_id: "zalo-group-006", name: "Nhóm Đơn Xây Dựng & Phí Thấp Bay Nhanh", region: "Đài Nam", members: 89, last_active: "40 phút trước", default_status: "open" }
  ];

  const REGIONS = {
    "Đài Bắc": ["TP. Đài Bắc", "Tân Bắc", "Đào Viên", "Tân Trúc", "Cơ Long", "Nghi Lan", "Miêu Lật"],
    "Đài Trung": ["TP. Đài Trung", "Chương Hóa", "Nam Đầu", "Vân Lâm"],
    "Đài Nam": ["TP. Đài Nam", "TP. Cao Hùng", "Gia Nghĩa", "Bình Đông"],
    "Đông Đài Loan": ["Hoa Liên", "Đài Đông", "Bành Hồ"]
  };
  const INDUSTRIES = ["Công xưởng", "Điện tử", "CNC", "Xây dựng", "Dệt may", "Nông nghiệp", "Chăn nuôi", "Nấu ăn", "Hộ lý", "Giúp việc gia đình"];

  const COUNTY_KEYWORDS = [
    { region: "Đài Bắc", county: "Đào Viên", keys: ["dao vien", "taoyuan", "quan am", "trung lich", "binh tran", "duong mai", "quy son", "桃園"] },
    { region: "Đài Bắc", county: "Tân Trúc", keys: ["tan truc", "hsinchu", "ho khau", "tan phong", "truc bac", "新竹"] },
    { region: "Đài Bắc", county: "Tân Bắc", keys: ["tan bac", "new taipei", "ban kieu", "tam trong", "trung hoa", "vinh hoa", "新北市"] },
    { region: "Đài Bắc", county: "Cơ Long", keys: ["co long", "keelung", "基隆"] },
    { region: "Đài Bắc", county: "Nghi Lan", keys: ["nghi lan", "yilan", "宜蘭"] },
    { region: "Đài Bắc", county: "Miêu Lật", keys: ["mieu lat", "miaoli", "苗栗"] },
    { region: "Đài Bắc", county: "TP. Đài Bắc", keys: ["tp dai bac", "tp. dai bac", "taipei", "台北市", "臺北市"] },
    { region: "Đài Trung", county: "Chương Hóa", keys: ["chuong hoa", "changhua", "vien lam", "loc cang", "彰化"] },
    { region: "Đài Trung", county: "Nam Đầu", keys: ["nam dau", "nantou", "pho ly", "南投"] },
    { region: "Đài Trung", county: "Vân Lâm", keys: ["van lam", "yunlin", "dau luc", "雲林"] },
    { region: "Đài Trung", county: "TP. Đài Trung", keys: ["tp dai trung", "tp. dai trung", "taichung", "dai ly", "phong nguyen", "台中", "臺中"] },
    { region: "Đài Nam", county: "TP. Cao Hùng", keys: ["cao hung", "kaohsiung", "cuong son", "phuong son", "高雄"] },
    { region: "Đài Nam", county: "Gia Nghĩa", keys: ["gia nghia", "chiayi", "嘉義"] },
    { region: "Đài Nam", county: "Bình Đông", keys: ["binh dong", "pingtung", "屏東"] },
    { region: "Đài Nam", county: "TP. Đài Nam", keys: ["tp dai nam", "tp. dai nam", "tainan", "vinh khang", "nhan duc", "台南", "臺南", "仁德"] },
    { region: "Đông Đài Loan", county: "Hoa Liên", keys: ["hoa lien", "hualien", "花蓮"] },
    { region: "Đông Đài Loan", county: "Đài Đông", keys: ["dai dong", "taitung", "台東"] },
    { region: "Đông Đài Loan", county: "Bành Hồ", keys: ["banh ho", "penghu", "澎湖"] }
  ];

  const INDUSTRY_KEYWORDS = [
    { name: "Giúp việc gia đình", keys: ["giup viec", "khan ho cong", "cham ong", "cham ba", "cham cu", "viec nha"] },
    { name: "Hộ lý", keys: ["ho ly", "duong lao", "benh vien", "vien duong", "y ta"] },
    { name: "CNC", keys: ["cnc", "may phay", "may tien", "tien phay", "co khi chinh xac"] },
    { name: "Xây dựng", keys: ["xay dung", "cop pha", "buoc sat", "do be tong", "cong trinh", "cau duong"] },
    { name: "Dệt may", keys: ["det may", "det vai", "may mac", "cuon vai", "noi soi", "may 1 kim"] },
    { name: "Chăn nuôi", keys: ["chan nuoi", "bo sua", "vat sua", "gia cam", "chuong trai"] },
    { name: "Nông nghiệp", keys: ["nong nghiep", "trong rau", "nha kinh", "hoa lan", "thu hoach", "nong trai"] },
    { name: "Nấu ăn", keys: ["nau an", "dau bep", "phu bep", "nha hang", "bep an"] },
    { name: "Điện tử", keys: ["lap rap dien tu", "phong sach", "bo mach", "ban dan", "linh kien dien tu", "quang hoc", "don dien tu"] },
    { name: "Công xưởng", keys: ["oc vit", "thao tac may", "cong xuong", "nha may", "dong goi", "thuc pham", "nhua", "kim loai", "co khi"] }
  ];

  function normVi(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  }
  function normalizePhone(raw) {
    let d = String(raw || "").replace(/\D/g, "");
    if (d.startsWith("84") && d.length === 11) d = "0" + d.slice(2);
    return d;
  }
  function maskPhone(raw) {
    const d = normalizePhone(raw);
    return (d.slice(0, 2) || "09") + "xxxxxxxx";
  }

  const SEED_USERS = [
    { id: "admin-1", email: "admin@taiwanwork.vn", password: "Dailoan@123", role: "admin", name: "Quản trị viên Hệ thống", title: "Giám đốc Điều hành & Kiểm duyệt Đơn hàng", phone_raw: "0968267813", zalo_url: "https://zalo.me/0968267813", facebook_url: "https://facebook.com/taiwanwork.vn", regions: ["Đài Bắc", "Đài Trung", "Đài Nam", "Đông Đài Loan"], avatar_url: "", avatar_color: "#072930", bio: "Điều phối tổng hệ thống đơn hàng Đài Loan, kiểm duyệt đơn từ Agent tự động và hỗ trợ đại lý/CTV.", working_hours: "07:30 – 22:00 (T2 – CN)" },
    { id: "off-hung", email: "hung@taiwanwork.vn", password: "Canbo@123", role: "officer", name: "Nguyễn Văn Hùng", title: "Trưởng nhóm Đơn Công Xưởng & CNC Đài Bắc", phone_raw: "0985412668", zalo_url: "https://zalo.me/0985412668", facebook_url: "https://facebook.com/hung.xkld.dailoan", regions: ["Đài Bắc"], avatar_url: "", avatar_color: "#0d434e", bio: "9 năm kinh nghiệm phụ trách đơn Đào Viên, Tân Bắc, Tân Trúc. Chuyên đơn CNC, điện tử, nhận xăm và đi về rồi.", working_hours: "07:30 – 22:00 (T2 – CN)" },
    { id: "off-maianh", email: "maianh@taiwanwork.vn", password: "Canbo@123", role: "officer", name: "Lê Thị Mai Anh", title: "Chuyên viên Khu vực Đài Trung & Đơn Cặp VC", phone_raw: "0973628119", zalo_url: "https://zalo.me/0973628119", facebook_url: "https://facebook.com/maianh.xkld.daitrung", regions: ["Đài Trung"], avatar_url: "", avatar_color: "#0f766e", bio: "7 năm phụ trách TP. Đài Trung, Chương Hóa, Nam Đầu, Vân Lâm. Chuyên đơn phổ thông, dệt may, nông nghiệp & cặp vợ chồng.", working_hours: "08:00 – 21:30 (T2 – CN)" },
    { id: "off-quocbao", email: "quocbao@taiwanwork.vn", password: "Canbo@123", role: "officer", name: "Trần Quốc Bảo", title: "Phụ trách Đài Nam, Cao Hùng & Đơn Xây Dựng", phone_raw: "0918745332", zalo_url: "https://zalo.me/0918745332", facebook_url: "https://facebook.com/quocbao.xkld.dainam", regions: ["Đài Nam", "Đông Đài Loan"], avatar_url: "", avatar_color: "#b45309", bio: "8 năm điều phối đơn Đài Nam, Cao Hùng, Bình Đông, Gia Nghĩa. Chuyên đơn đóng Visa luôn, cơ khí ốc vít và xây dựng.", working_hours: "08:00 – 21:30 (T2 – CN)" },
    { id: "off-thanhthao", email: "thanhthao@taiwanwork.vn", password: "Canbo@123", role: "officer", name: "Đỗ Thanh Thảo", title: "Chuyên trách Hộ Lý & Giúp Việc Gia Đình", phone_raw: "0964829551", zalo_url: "https://zalo.me/0964829551", facebook_url: "https://facebook.com/thanhthao.holy.dailoan", regions: ["Đài Bắc", "Đài Trung", "Đài Nam"], avatar_url: "", avatar_color: "#9f1239", bio: "6 năm chuyên đơn Hộ lý viện dưỡng lão & Giúp việc gia đình toàn Đài Loan, hỗ trợ đào tạo tiếng Trung cấp tốc.", working_hours: "08:00 – 22:00 (T2 – CN)" }
  ];

  const SEED_APPLICATIONS = [
    {
      id: "app-seed-1",
      name: "Phạm Minh Tuấn",
      phone: "0936889911",
      phone_masked: maskPhone("0936889911"),
      zalo_name: "Minh Tuấn XKLĐ Đài Loan",
      zalo_url: "https://zalo.me/0936889911",
      email: "tuantuyen@taiwanwork.vn",
      password: "Canbo@123",
      title: "Chuyên viên Tuyển dụng Đơn Công Xưởng & CNC",
      facebook_url: "https://facebook.com/minhtuan.xkld.dailoan",
      regions: ["Đài Bắc", "Đài Trung"],
      bio: "5 năm tuyển dụng lao động Đài Loan khu vực Đào Viên & Đài Trung, có sẵn 4 nhóm Zalo chủ xưởng & CTV.",
      status: "pending",
      reject_reason: "",
      reviewed_by: "",
      reviewed_at: "",
      created_user_id: "",
      created_at: new Date(Date.now() - 25 * 60 * 1000).toISOString()
    }
  ];

  const SEED_ORDERS = [
    { id: "MS 0053", company_name: "HẰNG DIỆU (恒耀工業股份有限公司)", title: "Công ty Hằng Diệu (恒耀工業股份有限公司) — Sản xuất ốc vít, thao tác máy & đóng gói", region: "Đài Nam", county: "TP. Đài Nam", location_detail: "Khu Nhân Đức, Đài Nam (台南市仁德區)", industry: "Công xưởng", status: "urgent", gender: "Nam", total_slots: 5, remaining_slots: 5, age_min: 20, age_max: 35, height_male: 165, height_female: null, weight_male: null, weight_female: null, weight_note: "Tương đối", accepts_tattoo: false, tattoo_note: "Không nhận xăm lộ", accepts_short: false, short_note: "Nam ≥ 165cm", couple_friendly: false, accepts_returnee: true, experience_required: false, experience_note: "Không yêu cầu kinh nghiệm, có đào tạo thao tác máy", base_salary_ntd: 30900, total_income_min_ntd: 45000, total_income_max_ntd: 52000, overtime_hours: 85, overtime_text: "Hiện tăng ca 3 – 4 giờ/ngày (~75 – 95h/tháng) • Xưởng có nhiều người Việt", exit_fee_text: "Phí công khai theo quy định, hỗ trợ hồ sơ trọn gói (đóng Visa luôn)", housing_benefit: "Phí ăn ở 2.500 Đài tệ/tháng (Cung cấp 3 bữa) • Có xe công ty đưa đón đi làm", interview_type: "Form + PV Line", fast_visa_tag: "Đầy đủ giấy tờ, đóng Visa luôn", requirements: ["Không cận thị, có thể lực tốt, chăm chỉ, chịu khó, nhanh nhẹn, phối hợp tốt", "Nam 20 – 35 tuổi, chiều cao 165 cm trở lên, cân nặng tương đối", "Đầy đủ giấy tờ, đóng Visa luôn"], summary: "Sản xuất các loại ốc vít (cung cấp cho ngành hàng không, điện tử, cơ khí): lên xuống nguyên liệu, thao tác máy, kiểm tra sản phẩm, đóng gói và các công việc khác theo sắp xếp của chủ.", officer_id: "off-quocbao", source: "agent_zalo", source_ref: "Zalo:Nhóm Chủ Xưởng Đài Nam - Cao Hùng", source_group_name: "Nhóm Chủ Xưởng Đài Nam - Cao Hùng", source_group_id: "zalo-group-003", source_sender_name: "Chị Lan (Đầu mối Đài Nam)", source_sender_zalo: "0912345678", created_at: new Date(Date.now() - 3600000).toISOString() },
    { id: "MS 0088", company_name: "QUANG VINH CNC (光榮精密機械)", title: "Công ty QUANG VINH CNC (光榮精密機械) — Vận hành máy phay tiện CNC linh kiện kim loại", region: "Đài Bắc", county: "Đào Viên", location_detail: "Khu Trung Lịch, Đào Viên, Đài Bắc (桃園市中壢區)", industry: "CNC", status: "urgent", gender: "Nam", total_slots: 8, remaining_slots: 8, age_min: 20, age_max: 38, height_male: 158, height_female: null, weight_male: 48, weight_female: null, weight_note: "", accepts_tattoo: true, tattoo_note: "Lấy hình xăm kín", accepts_short: true, short_note: "Nhận thấp bé từ 158cm", couple_friendly: false, accepts_returnee: true, experience_required: false, experience_note: "Không yêu cầu kinh nghiệm, nhận đi về rồi", base_salary_ntd: 29200, total_income_min_ntd: 43000, total_income_max_ntd: 50000, overtime_hours: 84, overtime_text: "Hiện tăng ca 3 – 4 giờ/ngày (~72 – 96h/tháng) • Xưởng nhiều người Việt", exit_fee_text: "Phí công xưởng chuẩn, hỗ trợ vay ngân hàng", housing_benefit: "Phí ăn ở: 2.500 Đài tệ/tháng (bao bữa trưa & bữa tăng ca)", interview_type: "Form + PV Line", fast_visa_tag: "Đầy đủ giấy tờ, bay nhanh", requirements: ["Không yêu cầu kinh nghiệm, chăm chỉ, chịu khó, nhận đi Đài Loan về rồi", "Lấy hình xăm kín, nhận thấp bé"], summary: "Vận hành máy phay tiện CNC linh kiện kim loại, kiểm tra sản phẩm và đóng gói tại Trung Lịch, Đào Viên.", officer_id: "off-hung", source: "agent_zalo", source_ref: "Zalo:Nhóm Zalo Kho Đơn Đài Bắc - CTV", source_group_name: "Nhóm Zalo Kho Đơn Đài Bắc - CTV", source_group_id: "zalo-group-001", source_sender_name: "Anh Tuấn (Xưởng Đào Viên)", source_sender_zalo: "0987112233", created_at: new Date(Date.now() - 5400000).toISOString() },
    { id: "MS 0099", company_name: "TÂN PHÁT DỆT MAY (新發紡織)", title: "Công ty TÂN PHÁT DỆT MAY (新發紡織) — Vận hành máy dệt vải tự động & kiểm cuộn", region: "Đài Trung", county: "Chương Hóa", location_detail: "Chương Hóa, Đài Trung (彰化縣)", industry: "Dệt may", status: "pending", gender: "Nam / Nữ", total_slots: 6, remaining_slots: 6, age_min: 20, age_max: 44, height_male: 156, height_female: 146, weight_male: 50, weight_female: 42, weight_note: "", accepts_tattoo: true, tattoo_note: "Lấy hình xăm kín", accepts_short: true, short_note: "Nhận thấp bé", couple_friendly: true, accepts_returnee: true, experience_required: false, experience_note: "Không yêu cầu kinh nghiệm", base_salary_ntd: 28590, total_income_min_ntd: 39000, total_income_max_ntd: 45000, overtime_hours: 72, overtime_text: "Hiện tăng ca 3 giờ/ngày (~72 giờ/tháng)", exit_fee_text: "Phí thấp, hỗ trợ cặp vợ chồng", housing_benefit: "Phí ăn ở: 2.500 Đài tệ/tháng (bao ăn 2 bữa)", interview_type: "Tuyển Form + PV Line", fast_visa_tag: "", requirements: ["Nhận cặp vợ chồng, lấy hình xăm kín, nhận thấp bé, không yêu cầu kinh nghiệm"], summary: "Vận hành máy dệt vải tự động, kiểm tra cuộn vải tại Chương Hóa (Đài Trung). Đồng bộ tự động từ nhóm Zalo chờ Admin duyệt.", officer_id: "off-maianh", source: "agent_zalo", source_ref: "Zalo:Nhóm Chủ Xưởng Đài Trung - Đài Nam (CTV Minh Đức)", source_group_name: "Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", source_group_id: "zalo-group-002", source_sender_name: "CTV Minh Đức", source_sender_zalo: "0977665544", created_at: new Date(Date.now() - 1800000).toISOString() },
    { id: "TW-DT-2603", company_name: "THỰC PHẨM ĐẠI PHÁT (大發食品)", title: "Công xưởng Thực phẩm Đại Phát — Đóng gói bánh kẹo & chế biến suất ăn", region: "Đài Trung", county: "TP. Đài Trung", location_detail: "Khu Đại Lý, TP. Đài Trung (台中市大里區)", industry: "Công xưởng", status: "open", gender: "Nam / Nữ", total_slots: 20, remaining_slots: 9, age_min: 19, age_max: 42, height_male: 156, height_female: 147, weight_male: 46, weight_female: 40, weight_note: "", accepts_tattoo: true, tattoo_note: "Nhận xăm kín", accepts_short: true, short_note: "Nhận thấp bé", couple_friendly: true, accepts_returnee: true, experience_required: false, experience_note: "Lao động phổ thông, KHÔNG yêu cầu kinh nghiệm", base_salary_ntd: 28590, total_income_min_ntd: 37000, total_income_max_ntd: 44000, overtime_hours: 65, overtime_text: "Tăng ca 55 – 75 giờ/tháng, mùa lễ Tết lên 90h", exit_fee_text: "Chi phí công xưởng tiêu chuẩn, minh bạch", housing_benefit: "Trừ ăn ở 2.500 NT$/tháng, bao ăn 2 bữa tại xưởng", interview_type: "Tuyển Form lấy nhanh", fast_visa_tag: "", requirements: ["Không yêu cầu kinh nghiệm, nhận Nam/Nữ 19–42 tuổi", "Nhận cặp vợ chồng, lấy hình xăm kín, nhận thấp bé"], summary: "Đóng gói bánh ngọt, mì tươi và đồ ăn siêu thị tại TP. Đài Trung. Xưởng sạch sẽ, chủ thân thiện.", officer_id: "off-maianh", source: "agent_zalo", source_ref: "Zalo:Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", source_group_name: "Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", source_group_id: "zalo-group-002", source_sender_name: "Chị Hương (Đối tác Đài Trung)", source_sender_zalo: "0963118899", created_at: new Date(Date.now() - 7200000).toISOString() },
    { id: "TW-DT-2604", company_name: "DỆT MAY KIM LONG (金龍紡織)", title: "Nhà máy Dệt May Kim Long — Đứng máy dệt tự động & đóng cuộn vải", region: "Đài Trung", county: "Chương Hóa", location_detail: "Huyện Chương Hóa, Đài Trung (彰化縣)", industry: "Dệt may", status: "open", gender: "Nam / Nữ", total_slots: 18, remaining_slots: 8, age_min: 20, age_max: 45, height_male: 155, height_female: 146, weight_male: 45, weight_female: 39, weight_note: "", accepts_tattoo: true, tattoo_note: "Lấy xăm tự do", accepts_short: true, short_note: "Nhận thấp bé thoải mái", couple_friendly: true, accepts_returnee: true, experience_required: false, experience_note: "Không yêu cầu kinh nghiệm, đào tạo từ đầu", base_salary_ntd: 28590, total_income_min_ntd: 38500, total_income_max_ntd: 45500, overtime_hours: 72, overtime_text: "Tăng ca 65 – 80 giờ/tháng + phụ cấp ca đêm", exit_fee_text: "Phí thấp, hỗ trợ hồ sơ cho cặp vợ chồng", housing_benefit: "Ký túc xá ngay trong xưởng, trừ 2.000 NT$/tháng", interview_type: "Gửi Form + Video giới thiệu", fast_visa_tag: "", requirements: ["Không yêu cầu kinh nghiệm, tuổi đến 45, lấy hình xăm, nhận thấp bé & cặp VC"], summary: "Vận hành máy dệt tự động, nối sợi, kiểm lỗi và đóng gói cuộn vải thể thao xuất khẩu tại Chương Hóa.", officer_id: "off-maianh", source: "agent_zalo", source_ref: "Zalo:Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", source_group_name: "Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", source_group_id: "zalo-group-002", source_sender_name: "CTV Minh Đức", source_sender_zalo: "0977665544", created_at: new Date(Date.now() - 9000000).toISOString() },
    { id: "TW-DT-2606", company_name: "NÔNG TRẠI XANH VÂN LÂM", title: "Nông trại Nông nghiệp Công nghệ cao — Trồng rau & hoa lan nhà kính", region: "Đài Trung", county: "Vân Lâm", location_detail: "Huyện Vân Lâm, Đài Trung (雲林縣)", industry: "Nông nghiệp", status: "open", gender: "Nam / Nữ", total_slots: 14, remaining_slots: 7, age_min: 20, age_max: 48, height_male: 155, height_female: 145, weight_male: 45, weight_female: 39, weight_note: "", accepts_tattoo: true, tattoo_note: "Nhận xăm thoải mái", accepts_short: true, short_note: "Nhận thấp bé", couple_friendly: true, accepts_returnee: true, experience_required: false, experience_note: "Không yêu cầu kinh nghiệm", base_salary_ntd: 28590, total_income_min_ntd: 36000, total_income_max_ntd: 42000, overtime_hours: 55, overtime_text: "Tăng ca 45 – 65 giờ/tháng + thưởng thu hoạch", exit_fee_text: "Chi phí nông nghiệp ưu đãi", housing_benefit: "Chủ bao chỗ ở sạch sẽ (phòng riêng cặp VC) & miễn phí rau củ", interview_type: "Phỏng vấn Line thân thiện", fast_visa_tag: "", requirements: ["Không cần kinh nghiệm, nhận cặp VC, lấy hình xăm, thấp bé, tuổi đến 48"], summary: "Hợp tác xã nông nghiệp hiện đại tại huyện Vân Lâm (Đài Trung). Nhà kính mát mẻ, chi phí sinh hoạt thấp.", officer_id: "off-maianh", source: "agent_zalo", source_ref: "Zalo:Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", source_group_name: "Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", source_group_id: "zalo-group-002", source_sender_name: "Anh Nam (Nông nghiệp Đài Trung)", source_sender_zalo: "0934556677", created_at: new Date(Date.now() - 10800000).toISOString() },
    { id: "TW-DT-2607", company_name: "TRANG TRẠI BÒ SỮA NAM ĐẦU", title: "Trang trại Chăn nuôi Bò sữa — Vắt sữa tự động & chăm sóc đàn", region: "Đài Trung", county: "Nam Đầu", location_detail: "Huyện Nam Đầu, Đài Trung (南投縣)", industry: "Chăn nuôi", status: "open", gender: "Nam / Nữ", total_slots: 10, remaining_slots: 5, age_min: 20, age_max: 46, height_male: 156, height_female: 148, weight_male: 47, weight_female: 41, weight_note: "", accepts_tattoo: true, tattoo_note: "Nhận xăm tự do", accepts_short: true, short_note: "Nhận thấp bé", couple_friendly: true, accepts_returnee: true, experience_required: false, experience_note: "Không yêu cầu kinh nghiệm", base_salary_ntd: 28590, total_income_min_ntd: 38000, total_income_max_ntd: 45000, overtime_hours: 65, overtime_text: "Tăng ca đều 60 – 75 giờ/tháng", exit_fee_text: "Chi phí thấp, bao ở miễn phí", housing_benefit: "MIỄN PHÍ 100% CHỖ Ở + trợ cấp ăn 2.500 NT$/tháng", interview_type: "Tuyển Form nhanh", fast_visa_tag: "", requirements: ["Không yêu cầu kinh nghiệm, nhận cặp VC, lấy hình xăm & thấp bé"], summary: "Trang trại bò sữa quy mô 800 con sạch đẹp tại Nam Đầu (Đài Trung). Vắt sữa máy tự động.", officer_id: "off-maianh", source: "agent_local", source_ref: "Thư mục Đơn Công Xưởng/BoSua_NamDau.docx", source_group_name: "Thư mục Đơn Công Xưởng & CNC (Word/PDF/Ảnh)", source_group_id: "src-folder-1", source_sender_name: "Lê Thị Mai Anh", source_sender_zalo: "", created_at: new Date(Date.now() - 12600000).toISOString() },
    { id: "TW-DB-2602", company_name: "ĐIỆN TỬ KHẢI MINH (啟明電子)", title: "Tập đoàn Điện tử Khải Minh — Lắp ráp & kiểm tra bo mạch phòng sạch", region: "Đài Bắc", county: "Tân Trúc", location_detail: "Khu công nghệ cao Tân Trúc (新竹科學園區)", industry: "Điện tử", status: "open", gender: "Nam / Nữ", total_slots: 25, remaining_slots: 11, age_min: 18, age_max: 36, height_male: 158, height_female: 148, weight_male: 48, weight_female: 40, weight_note: "", accepts_tattoo: false, tattoo_note: "Không xăm lộ", accepts_short: true, short_note: "Nhận thấp bé", couple_friendly: true, accepts_returnee: true, experience_required: false, experience_note: "Không yêu cầu kinh nghiệm, biết chữ cái A-Z", base_salary_ntd: 28590, total_income_min_ntd: 38000, total_income_max_ntd: 45000, overtime_hours: 65, overtime_text: "Tăng ca 55 – 75 giờ/tháng + thưởng chuyên cần 3.000 NT$", exit_fee_text: "Phí ưu đãi tập đoàn lớn", housing_benefit: "Ký túc xá điều hòa sạch đẹp, trừ 2.500 NT$/tháng", interview_type: "Tuyển Form + PV Online", fast_visa_tag: "", requirements: ["Ngồi làm phòng sạch điều hòa, nhận cặp vợ chồng & thấp bé"], summary: "Lắp ráp linh kiện điện tử, kiểm hàng QC và đóng gói tại Khu công nghệ cao Tân Trúc.", officer_id: "off-hung", source: "agent_zalo", source_ref: "Zalo:Nhóm Zalo Kho Đơn Đài Bắc - CTV", source_group_name: "Nhóm Zalo Kho Đơn Đài Bắc - CTV", source_group_id: "zalo-group-001", source_sender_name: "Chị Trang (Môi giới Tân Trúc)", source_sender_zalo: "0981223344", created_at: new Date(Date.now() - 14400000).toISOString() },
    { id: "TW-DN-2605", company_name: "XÂY DỰNG HẠ TẦNG CAO HÙNG", title: "Công trình Xây dựng Cầu đường — Cốp pha, buộc sắt, đổ bê tông", region: "Đài Nam", county: "TP. Cao Hùng", location_detail: "TP. Cao Hùng (高雄市)", industry: "Xây dựng", status: "urgent", gender: "Nam", total_slots: 20, remaining_slots: 6, age_min: 22, age_max: 46, height_male: 162, height_female: null, weight_male: 54, weight_female: null, weight_note: "", accepts_tattoo: true, tattoo_note: "Lấy xăm lớn tự do", accepts_short: false, short_note: "Nam thể lực tốt ≥162cm", couple_friendly: false, accepts_returnee: true, experience_required: true, experience_note: "Ưu tiên biết cốp pha / buộc sắt", base_salary_ntd: 31000, total_income_min_ntd: 48000, total_income_max_ntd: 58000, overtime_hours: 90, overtime_text: "Tăng ca đều + phụ cấp công trình 300 NT$/ngày", exit_fee_text: "Phí xây dựng thấp, nhanh hoàn vốn", housing_benefit: "MIỄN PHÍ 100% chỗ ở & hỗ trợ ăn 3 bữa tại công trình", interview_type: "Tuyển Form + Test thể lực", fast_visa_tag: "Lương cao", requirements: ["Nam 22 – 46 tuổi khỏe mạnh, lấy hình xăm tự do, nhận đi về rồi"], summary: "Thi công dự án hạ tầng & khu đô thị mới tại Cao Hùng. Không trừ tiền ở, thu nhập đứng top đầu Đài Loan.", officer_id: "off-quocbao", source: "agent_zalo", source_ref: "Zalo:Nhóm Chủ Xưởng Đài Nam - Cao Hùng", source_group_name: "Nhóm Chủ Xưởng Đài Nam - Cao Hùng", source_group_id: "zalo-group-003", source_sender_name: "Anh Dũng (Thầu Xây Dựng Cao Hùng)", source_sender_zalo: "0919887766", created_at: new Date(Date.now() - 16200000).toISOString() },
    { id: "TW-DB-2609", company_name: "VIỆN DƯỠNG LÃO PHÚC AN", title: "Viện Dưỡng Lão Phúc An — Hộ lý chăm sóc người cao tuổi", region: "Đài Bắc", county: "Tân Bắc", location_detail: "TP. Tân Bắc, Đài Bắc (新北市)", industry: "Hộ lý", status: "open", gender: "Nữ", total_slots: 15, remaining_slots: 7, age_min: 22, age_max: 48, height_male: null, height_female: 147, weight_male: null, weight_female: 41, weight_note: "", accepts_tattoo: false, tattoo_note: "Không xăm lộ", accepts_short: true, short_note: "Nhận Nữ thấp bé từ 147cm", couple_friendly: false, accepts_returnee: true, experience_required: false, experience_note: "Không cần bằng y tá, đào tạo miễn phí", base_salary_ntd: 28590, total_income_min_ntd: 36000, total_income_max_ntd: 42000, overtime_hours: 50, overtime_text: "Phụ cấp ca đêm + tăng ca ngày lễ 200%", exit_fee_text: "Phí hộ lý ưu đãi", housing_benefit: "Ký túc xá ngay cạnh viện, trừ 2.500 NT$ bao ăn 3 bữa", interview_type: "Phỏng vấn Line trực tiếp", fast_visa_tag: "", requirements: ["Nữ 22 – 48 tuổi, hiền lành, kiên nhẫn, nhận thấp bé"], summary: "Chăm sóc sinh hoạt người cao tuổi tại viện dưỡng lão hiện đại ở Tân Bắc, bảo hiểm đầy đủ như công xưởng.", officer_id: "off-thanhthao", source: "agent_zalo", source_ref: "Zalo:Nhóm Hộ Lý & Giúp Việc Đài Loan", source_group_name: "Nhóm Hộ Lý & Giúp Việc Đài Loan", source_group_id: "zalo-group-004", source_sender_name: "Chị Phương (Trưởng nhóm Hộ lý)", source_sender_zalo: "0966554433", created_at: new Date(Date.now() - 18000000).toISOString() },
    { id: "TW-DN-2610", company_name: "GIA ĐÌNH CHỦ NHÀ ĐÀI NAM", title: "Giúp việc gia đình (Khán hộ công) — Chăm bà cụ & việc nhà cơ bản", region: "Đài Nam", county: "TP. Đài Nam", location_detail: "TP. Đài Nam (台南市)", industry: "Giúp việc gia đình", status: "open", gender: "Nữ", total_slots: 10, remaining_slots: 6, age_min: 24, age_max: 50, height_male: null, height_female: 145, weight_male: null, weight_female: 38, weight_note: "", accepts_tattoo: true, tattoo_note: "Nhận xăm nhỏ kín", accepts_short: true, short_note: "Nhận thấp bé tự do từ 145cm", couple_friendly: false, accepts_returnee: true, experience_required: false, experience_note: "Không cần kinh nghiệm, đào tạo tiếng 1 tháng", base_salary_ntd: 20000, total_income_min_ntd: 24000, total_income_max_ntd: 27000, overtime_hours: 32, overtime_text: "Làm 4 Chủ nhật (+2.668 NT$) + thưởng lễ", exit_fee_text: "Phí siêu thấp, hỗ trợ trả góp/nợ phí", housing_benefit: "BAO ĂN Ở 100% KHÔNG TRỪ ĐỒNG NÀO (phòng riêng điều hòa)", interview_type: "Phỏng vấn Line với gia đình chủ", fast_visa_tag: "", requirements: ["Nữ 24 – 50 tuổi, nhận thấp bé, thật thà biết nấu cơm gia đình"], summary: "Chăm bà cụ 78 tuổi còn minh mẫn và nấu cơm dọn dẹp nhà cửa tại TP. Đài Nam. Bao ăn ở miễn phí 100%.", officer_id: "off-thanhthao", source: "agent_zalo", source_ref: "Zalo:Nhóm Hộ Lý & Giúp Việc Đài Loan", source_group_name: "Nhóm Hộ Lý & Giúp Việc Đài Loan", source_group_id: "zalo-group-004", source_sender_name: "Chị Phương (Trưởng nhóm Hộ lý)", source_sender_zalo: "0966554433", created_at: new Date(Date.now() - 19800000).toISOString() }
  ];

  const SEED_LOGS = [
    { id: 3, agent_type: "agent_zalo", source_ref: "Zalo:Nhóm Chủ Xưởng Đài Nam - Cao Hùng", source_group_name: "Nhóm Chủ Xưởng Đài Nam - Cao Hùng", source_sender_name: "CTV Hoàng Nam", order_id: "MS 0053", status: "skipped_duplicate", message: "🛡️ AI chặn đơn trùng (99%): Trùng mã đơn MS 0053 đã đăng trước đó (Chị Lan)", created_at: new Date(Date.now() - 180000).toISOString() },
    { id: 2, agent_type: "agent_zalo", source_ref: "Zalo:Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", source_group_name: "Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", source_sender_name: "CTV Minh Đức", order_id: "MS 0099", status: "pending", message: "✅ AI xác nhận đơn mới từ nhóm Zalo → MS 0099 (Chương Hóa) Chờ duyệt", created_at: new Date(Date.now() - 300000).toISOString() },
    { id: 1, agent_type: "agent_zalo", source_ref: "Zalo:Nhóm Zalo Kho Đơn Đài Bắc - CTV", source_group_name: "Nhóm Zalo Kho Đơn Đài Bắc - CTV", source_sender_name: "Anh Tuấn (Xưởng Đào Viên)", order_id: "MS 0088", status: "urgent", message: "✅ AI xác nhận đơn mới từ nhóm Zalo → Đơn MS 0088 (Đào Viên)", created_at: new Date(Date.now() - 900000).toISOString() }
  ];

  const SEED_SOURCES = [
    { id: "src-zalo-1", officer_id: "off-hung", source_type: "zalo", name: "Nhóm Zalo Kho Đơn Đài Bắc - CTV", target: "zalo-group-001", file_types: ["text", "image", "word", "pdf"], default_status: "open", interval_minutes: 30, enabled: true, ai_dedup: true, last_scanned_at: new Date(Date.now() - 420000).toISOString(), last_result: "Quét 6 tin nhóm → Mới: 1 | 🛡️ Chặn trùng: 2", created_at: new Date(Date.now() - 86400000).toISOString() },
    { id: "src-zalo-2", officer_id: "off-maianh", source_type: "zalo", name: "Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", target: "zalo-group-002", file_types: ["text", "image", "word", "pdf"], default_status: "pending", interval_minutes: 30, enabled: true, ai_dedup: true, last_scanned_at: new Date(Date.now() - 420000).toISOString(), last_result: "Quét 5 tin nhóm → Mới: 1 (MS 0099) | 🛡️ Chặn trùng: 1", created_at: new Date(Date.now() - 86400000).toISOString() },
    { id: "src-zalo-3", officer_id: "off-quocbao", source_type: "zalo", name: "Nhóm Chủ Xưởng Đài Nam - Cao Hùng", target: "zalo-group-003", file_types: ["text", "image", "word", "pdf"], default_status: "open", interval_minutes: 30, enabled: true, ai_dedup: true, last_scanned_at: new Date(Date.now() - 420000).toISOString(), last_result: "Quét 4 tin nhóm → Mới: 1 (MS 0053) | 🛡️ Chặn trùng: 2", created_at: new Date(Date.now() - 86400000).toISOString() },
    { id: "src-zalo-4", officer_id: "off-thanhthao", source_type: "zalo", name: "Nhóm Hộ Lý & Giúp Việc Đài Loan", target: "zalo-group-004", file_types: ["text", "image", "word", "pdf"], default_status: "open", interval_minutes: 30, enabled: false, ai_dedup: true, last_scanned_at: new Date(Date.now() - 1200000).toISOString(), last_result: "Sẵn sàng quét khi cán bộ tích chọn", created_at: new Date(Date.now() - 86400000).toISOString() },
    { id: "src-folder-1", officer_id: "off-hung", source_type: "folder", name: "Thư mục Đơn Công Xưởng & CNC (Word/PDF/Ảnh)", target: "D:\\DonHangDaiLoan\\CongXuong_Moi", file_types: ["word", "pdf", "image", "txt"], default_status: "open", interval_minutes: 30, enabled: true, ai_dedup: true, last_scanned_at: new Date(Date.now() - 420000).toISOString(), last_result: "Quét 4 file (Word/PDF/Ảnh) → Mới: 1 | 🛡️ Chặn trùng: 3", created_at: new Date(Date.now() - 86400000).toISOString() }
  ];

  function tokenizeDedup(text) {
    const stop = new Set(["cong","ty","nha","may","xuong","don","hang","dai","loan","tuyen","dung","lam","viec","tai","khu","huyen","thanh","pho","luong","co","ban","thang","tang","ca","gio","ngay","tuoi","chieu","cao","can","nang","yeu","cau","noi","cac","loai","cho","va","khong","duoc","phi","an","o","te","nt","form","pv","line","suat","nam","nu","nguoi"]);
    return new Set(normVi(text || "").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length >= 2 && !stop.has(w)));
  }
  function jaccardSim(a, b) {
    if (!a.size || !b.size) return 0;
    let inter = 0;
    for (const w of a) if (b.has(w)) inter++;
    return inter / (a.size + b.size - inter);
  }
  function cleanCompName(s) {
    return normVi(s || "").replace(/[（(][^）)]*[）)]/g, " ").replace(/\b(cong ty|nha may|cong xuong|tap doan|tnhh|co phan)\b/g, " ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  }
  function detectDuplicateBrowser(candidate, existingOrders, rawText) {
    const cRawNorm = normVi(rawText || "").replace(/[^a-z0-9]/g, "");
    let best = null;
    for (const ex of existingOrders) {
      const exNorm = normVi(`${ex.id} ${ex.company_name} ${ex.title} ${ex.summary}`).replace(/[^a-z0-9]/g, "");
      if (cRawNorm.length > 40 && exNorm === cRawNorm) {
        return { isDuplicate: true, isUpdate: false, matchedOrder: ex, similarity: 100, reason: `Nội dung giống hệt 100% đơn cũ ${ex.id}` };
      }
      const cCode = normVi(candidate.id || "").replace(/\s+/g, "");
      const eCode = normVi(ex.id || "").replace(/\s+/g, "");
      const realCode = /^(ms|tw)[a-z0-9-]+$/i.test(cCode) && !/^tw\d{4}$/.test(cCode);
      if (realCode && cCode === eCode) {
        const sameSal = Math.abs((Number(candidate.base_salary_ntd) || 0) - (Number(ex.base_salary_ntd) || 0)) <= 500;
        const sameSlots = Number(candidate.total_slots || 0) === Number(ex.total_slots || 0);
        const sameCounty = normVi(candidate.county) === normVi(ex.county);
        if (sameSal && sameSlots && sameCounty) {
          return { isDuplicate: true, isUpdate: false, matchedOrder: ex, similarity: 99, reason: `Trùng mã đơn ${ex.id} đã có trên website (không có thay đổi mới)` };
        }
        return { isDuplicate: true, isUpdate: true, matchedOrder: ex, similarity: 92, reason: `Mã đơn ${ex.id} đã tồn tại — phát hiện thông tin cập nhật mới` };
      }
      let score = 0;
      const reasons = [];
      const cComp = cleanCompName(candidate.company_name || candidate.title);
      const eComp = cleanCompName(ex.company_name || ex.title);
      let compMatch = false;
      if (cComp && eComp && cComp.length >= 4 && eComp.length >= 4) {
        if (cComp === eComp || cComp.includes(eComp) || eComp.includes(cComp)) { score += 0.44; compMatch = true; reasons.push("cùng nhà máy"); }
        else if (jaccardSim(tokenizeDedup(cComp), tokenizeDedup(eComp)) >= 0.6) { score += 0.36; compMatch = true; reasons.push("tên nhà máy tương đồng"); }
      }
      const sameCounty = normVi(candidate.county) && normVi(candidate.county) === normVi(ex.county);
      if (sameCounty) { score += 0.16; reasons.push(`cùng khu vực ${ex.county}`); }
      if (normVi(candidate.industry) === normVi(ex.industry)) score += 0.12;
      const sameSal = Math.abs((Number(candidate.base_salary_ntd) || 0) - (Number(ex.base_salary_ntd) || 0)) <= 600;
      if (sameSal) { score += 0.10; reasons.push("cùng lương CB"); }
      if (normVi(candidate.gender) === normVi(ex.gender)) score += 0.05;
      const txtSim = jaccardSim(tokenizeDedup(`${candidate.title} ${candidate.summary}`), tokenizeDedup(`${ex.title} ${ex.summary}`));
      score += Math.min(0.28, txtSim * 0.45);
      if (txtSim >= 0.45) reasons.push(`nội dung khớp ${Math.round(txtSim * 100)}%`);
      if (compMatch && sameCounty && sameSal) score = Math.max(score, 0.88);
      if (!best || score > best.score) {
        best = { score: Math.min(0.99, score), matchedOrder: ex, reason: reasons.length ? `Trùng với đơn ${ex.id} (${reasons.join(", ")})` : `Tương đồng với đơn ${ex.id}` };
      }
    }
    if (best && best.score >= 0.76) {
      const pct = Math.round(best.score * 100);
      return { isDuplicate: true, isUpdate: false, matchedOrder: best.matchedOrder, similarity: pct, reason: `${best.reason} (độ trùng ${pct}%)` };
    }
    return { isDuplicate: false, similarity: best ? Math.round(best.score * 100) : 0 };
  }

  function loadStore(key, fallback) {
    try { const r = localStorage.getItem(key); if (r) return JSON.parse(r); } catch {}
    const copy = JSON.parse(JSON.stringify(fallback));
    try { localStorage.setItem(key, JSON.stringify(copy)); } catch {}
    return copy;
  }
  function saveStore(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} }

  function formatOfficer(u) {
    const initials = u.name.split(/\s+/).filter(Boolean).slice(-2).map(w => w[0].toUpperCase()).join("") || "CB";
    return { ...u, password: undefined, initials, phone_masked: maskPhone(u.phone_raw) };
  }

  function parseRawText(raw, defaultStatus, officerId) {
    const cleanRaw = String(raw || "").trim();
    const norm = normVi(cleanRaw);
    const lines = cleanRaw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const pick = re => { for (const l of lines) { const m = l.match(re); if (m && m[1]) return m[1].trim(); } return ""; };

    const ms = cleanRaw.match(/\b(MS\s*[-:]?\s*[A-Z0-9]+)\b/i);
    const company = pick(/^(?:[-•*]\s*)?(?:công\s*ty|nhà\s*máy|công\s*xưởng)\s*[:\-]\s*(.+)$/i);
    const locLine = pick(/^(?:[-•*]\s*)?(?:địa\s*điểm|khu\s*vực)\s*[:\-]\s*(.+)$/i);
    const reqLine = pick(/^(?:[-•*]\s*)?(?:yêu\s*cầu)\s*[:\-]\s*(.+)$/i);
    const workLine = pick(/^(?:[-•*]\s*)?(?:nội\s*dung\s*công\s*việc|công\s*việc)\s*[:\-]\s*(.+)$/i);
    const houseLine = pick(/^(?:[-•*]\s*)?(?:phí\s*ăn\s*ở|ăn\s*ở)\s*[:\-]\s*(.+)$/i);
    const intLine = pick(/^(?:[-•*]\s*)?(?:hình\s*thức\s*tuyển(?:\s*dụng)?)\s*[:\-]?\s*(.+)$/i);

    let region = "Đài Bắc", county = "Đào Viên", matched = false;
    const locSrc = normVi(locLine || cleanRaw) + " " + (locLine || cleanRaw);
    for (const c of COUNTY_KEYWORDS) { if (c.keys.some(k => locSrc.includes(k))) { region = c.region; county = c.county; matched = true; break; } }
    if (!matched) {
      if (norm.includes("dai trung")) { region = "Đài Trung"; county = "TP. Đài Trung"; }
      else if (norm.includes("dai nam")) { region = "Đài Nam"; county = "TP. Đài Nam"; }
    }

    const noParens = normVi(cleanRaw.replace(/[（(][^）)]*[）)]/g, " "));
    let industry = "Công xưởng";
    for (const ind of INDUSTRY_KEYWORDS) { if (ind.keys.some(k => noParens.includes(k))) { industry = ind.name; break; } }

    const couple_friendly = /(cap vo chong|cap vc|vo chong)/.test(norm);
    const slotLine = pick(/^(?:[-•*]\s*)?(?:số\s*lượng|tuyển)\s*[:\-]\s*(.+)$/i);
    const gs = normVi(slotLine || cleanRaw);
    let gender = (couple_friendly || (/\bnam\b/.test(gs) && /\bnu\b/.test(gs))) ? "Nam / Nữ" : (/\bnu\b/.test(gs) ? "Nữ" : "Nam");
    const sm = norm.match(/(?:so luong|can|tuyen)\s*[:\-]?\s*(\d{1,3})/);
    const total_slots = sm ? Math.min(200, Math.max(1, Number(sm[1]))) : 10;

    let age_min = 20, age_max = 40;
    const am = norm.match(/(\d{2})\s*(?:-|–|den)\s*(\d{2})\s*(?:tuoi|t\b)/);
    if (am) { age_min = Number(am[1]); age_max = Number(am[2]); }

    const hm = norm.match(/(?:cao\s*)?(?:1m(\d{2})|(1[4-9]\d)\s*cm)/);
    const hVal = hm ? (hm[1] ? Number("1" + hm[1]) : Number(hm[2])) : null;
    const height_male = gender === "Nữ" ? null : (hVal || 160);
    const height_female = gender === "Nam" ? null : (hVal || 150);
    const relW = /(can nang tuong doi|nang tuong doi)/.test(norm);

    const bm = norm.match(/(?:luong co ban|luong cb)\s*[:\-]?\s*(\d{2})[.,]?(\d{3})/);
    const base_salary_ntd = bm ? Number(bm[1] + bm[2]) : (industry === "Giúp việc gia đình" ? 20000 : 28590);
    const otDay = norm.match(/(?:tang ca|lam them)[^.\n]{0,60}?(\d)\s*(?:-|–)\s*(\d)\s*(?:gio|tieng|h)/);
    const overtime_hours = otDay ? Math.round(((Number(otDay[1]) + Number(otDay[2])) / 2) * 24) : 70;
    const overtime_text = otDay ? `Hiện tăng ca ${otDay[1]} – ${otDay[2]} giờ/ngày (~${Number(otDay[1])*24} – ${Number(otDay[2])*24}h/tháng)` : "Tăng ca đều 60 – 80 giờ/tháng";
    const rate = Math.round((base_salary_ntd / 240) * 1.45);
    const total_income_min_ntd = Math.round((base_salary_ntd + Math.max(0, overtime_hours - 12) * rate) / 500) * 500;
    const total_income_max_ntd = Math.round((base_salary_ntd + (overtime_hours + 14) * rate) / 500) * 500;

    const hasFastVisa = /(dong visa luon|day du giay to)/.test(norm);
    const accepts_tattoo = !/(khong lay xam|khong xam|ko xam)/.test(norm) && /(lay xam|nhan xam|xam kin|xam tu do|lay sam)/.test(norm);
    const accepts_short = /(thap be|nhan thap)/.test(norm) || (height_male && height_male <= 158) || (height_female && height_female <= 150);

    let title = company
      ? `Công ty ${company}${workLine ? " — " + workLine.replace(/[（(][^）)]*[）)]/g, "").slice(0, 52).replace(/\s+\S*$/, "") : ""}`
      : (lines[0] || "Đơn hàng Đài Loan mới").slice(0, 96);

    return {
      id: ms ? ms[1].toUpperCase().replace(/\s+/g, " ") : `TW-${Math.floor(2620 + Math.random() * 7200)}`,
      company_name: company,
      title,
      region,
      county,
      location_detail: locLine || `${county}, ${region}`,
      industry,
      status: defaultStatus || (hasFastVisa ? "urgent" : "open"),
      gender,
      total_slots,
      remaining_slots: total_slots,
      age_min,
      age_max,
      height_male,
      height_female,
      weight_male: (gender === "Nữ" || relW) ? null : 50,
      weight_female: (gender === "Nam" || relW) ? null : 42,
      weight_note: relW ? "Tương đối" : "",
      accepts_tattoo,
      accepts_short,
      couple_friendly,
      accepts_returnee: true,
      experience_required: false,
      experience_note: "Không yêu cầu kinh nghiệm",
      base_salary_ntd,
      total_income_min_ntd,
      total_income_max_ntd,
      overtime_hours,
      overtime_text,
      exit_fee_text: "Phí xuất cảnh minh bạch theo quy định (tư vấn qua Zalo)",
      housing_benefit: (houseLine ? `Phí ăn ở: ${houseLine}` : "Trừ ăn ở 2.500 NT$/tháng") + (norm.includes("dua don") ? " • Có xe công ty đưa đón đi làm" : ""),
      interview_type: intLine || "Form + PV Line",
      fast_visa_tag: hasFastVisa ? "Đầy đủ giấy tờ, đóng Visa luôn" : "",
      requirements: [reqLine || `Tuyển ${gender} (${total_slots} suất), tuổi ${age_min}–${age_max}`],
      summary: workLine || cleanRaw.slice(0, 260),
      officer_id: officerId || (region === "Đài Trung" ? "off-maianh" : (region === "Đài Nam" ? "off-quocbao" : "off-hung"))
    };
  }

  function enrichSpecialFlags(o) {
    const feeHay = normVi(`${o.exit_fee_text || ""} ${o.housing_benefit || ""}`);
    const fastHay = normVi(`${o.fast_visa_tag || ""} ${o.interview_type || ""} ${o.exit_fee_text || ""} ${o.summary || ""}`);
    const is_low_fee = /(phi thap|phi sieu thap|chi phi thap|uu dai|no phi|tra gop|khong tru|mien phi 100|phi xay dung thap|phi ho ly uu dai)/.test(feeHay);
    const is_fast_flight = Boolean(o.fast_visa_tag && !/^luong cao$/i.test(normVi(o.fast_visa_tag)))
      || /(bay nhanh|dong visa luon|day du giay to|lay nhanh|chot nhanh|bay ngay|form nhanh)/.test(fastHay);
    return { ...o, is_low_fee, is_fast_flight };
  }

  function filterOrdersList(allOrders, users, q) {
    const offMap = Object.fromEntries(users.map(u => [u.id, formatOfficer(u)]));
    let list = allOrders.map(o => ({ ...enrichSpecialFlags(o), officer: offMap[o.officer_id] || formatOfficer(users[1]) }));
    if (q.includePending !== "true" && q.status !== "pending") list = list.filter(o => o.status !== "pending");
    if (q.status && q.status !== "all") {
      if (q.status === "recruiting") list = list.filter(o => o.status === "open" || o.status === "urgent");
      else list = list.filter(o => o.status === q.status);
    }
    if (q.region && q.region !== "all") list = list.filter(o => normVi(o.region) === normVi(q.region));
    if (q.county && q.county !== "all") list = list.filter(o => normVi(o.county) === normVi(q.county));
    if (q.industry && q.industry !== "all") list = list.filter(o => normVi(o.industry) === normVi(q.industry));
    if (q.tattoo === "true" || q.tattoo === true) list = list.filter(o => o.accepts_tattoo);
    if (q.short === "true" || q.short === true) list = list.filter(o => o.accepts_short);
    if (q.couple === "true" || q.couple === true) list = list.filter(o => o.couple_friendly);
    if (q.returnee === "true" || q.returnee === true) list = list.filter(o => o.accepts_returnee);
    if (q.noExp === "true" || q.noExp === true) list = list.filter(o => !o.experience_required);
    if (q.lowFee === "true" || q.lowFee === true) list = list.filter(o => o.is_low_fee);
    if (q.fastFlight === "true" || q.fastFlight === true) list = list.filter(o => o.is_fast_flight);
    if (q.gender && q.gender !== "all") {
      if (q.gender === "Nam") list = list.filter(o => o.gender !== "Nữ");
      else if (q.gender === "Nữ") list = list.filter(o => o.gender !== "Nam");
      else if (q.gender === "both") list = list.filter(o => o.gender === "Nam / Nữ");
    }
    if (q.age) { const a = Number(q.age); list = list.filter(o => a >= o.age_min && a <= o.age_max); }
    if (q.height) {
      const h = Number(q.height);
      list = list.filter(o => {
        if (q.gender === "Nam") return !o.height_male || h >= o.height_male;
        if (q.gender === "Nữ") return !o.height_female || h >= o.height_female;
        const m = [o.height_male, o.height_female].filter(Boolean);
        return m.length === 0 || h >= Math.min(...m);
      });
    }
    if (q.weight) {
      const w = Number(q.weight);
      list = list.filter(o => {
        const m = [o.weight_male, o.weight_female].filter(Boolean);
        return m.length === 0 || w >= Math.min(...m);
      });
    }
    if (Number(q.minBaseSalary) > 0) list = list.filter(o => o.base_salary_ntd >= Number(q.minBaseSalary));
    if (Number(q.minTotalIncome) > 0) list = list.filter(o => o.total_income_max_ntd >= Number(q.minTotalIncome));
    if (q.q && String(q.q).trim()) {
      const kw = normVi(q.q);
      list = list.filter(o => {
        const priv = q._authed ? ` ${o.source_group_name || ""} ${o.source_sender_name || ""} ${o.source_ref || ""}` : "";
        return normVi(`${o.id} ${o.company_name} ${o.title} ${o.region} ${o.county} ${o.industry} ${o.summary} ${o.officer?.name}${priv}`).includes(kw);
      });
    }
    const wMap = { pending: -1, urgent: 0, open: 1, closed: 2 };
    list.sort((a, b) => {
      if (q.sort === "total_desc") return b.total_income_max_ntd - a.total_income_max_ntd;
      if (q.sort === "base_desc") return b.base_salary_ntd - a.base_salary_ntd;
      if (q.sort === "ot_desc") return (b.overtime_hours || 0) - (a.overtime_hours || 0);
      if ((wMap[a.status] ?? 1) !== (wMap[b.status] ?? 1)) return (wMap[a.status] ?? 1) - (wMap[b.status] ?? 1);
      return b.total_income_max_ntd - a.total_income_max_ntd;
    });
    return list;
  }

  function handleStaticChat(message, allOrders, users) {
    const norm = normVi(message);
    const f = { status: "recruiting" };
    const labels = [];
    if (/(cap vo chong|vo chong|cap vc)/.test(norm)) { f.couple = true; labels.push("Cặp vợ chồng"); }
    else if (/\bnam\b/.test(norm) && !/\bnu\b/.test(norm)) { f.gender = "Nam"; labels.push("Nam"); }
    else if (/\bnu\b/.test(norm) && !/\bnam\b/.test(norm)) { f.gender = "Nữ"; labels.push("Nữ"); }

    const am = norm.match(/(\d{2})\s*(?:tuoi|t\b)/);
    if (am) { f.age = Number(am[1]); labels.push(`${f.age} tuổi`); }
    const hm = norm.match(/1m(\d{2})/) || norm.match(/cao\s*(1[4-9]\d)/);
    if (hm) { f.height = hm[1].length === 2 ? Number("1" + hm[1]) : Number(hm[1]); labels.push(`Cao ${f.height}cm`); }
    for (const c of COUNTY_KEYWORDS) { if (c.keys.some(k => norm.includes(k))) { f.region = c.region; f.county = c.county; labels.push(`${c.county} (${c.region})`); break; } }
    if (!f.region) {
      if (norm.includes("dai bac")) { f.region = "Đài Bắc"; labels.push("Đài Bắc"); }
      else if (norm.includes("dai trung")) { f.region = "Đài Trung"; labels.push("Đài Trung"); }
      else if (norm.includes("dai nam")) { f.region = "Đài Nam"; labels.push("Đài Nam"); }
    }
    for (const ind of INDUSTRY_KEYWORDS) { if (ind.keys.some(k => norm.includes(k))) { f.industry = ind.name; labels.push(ind.name); break; } }
    if (/(khong co kinh nghiem|chua co kinh nghiem|khong kinh nghiem|pho thong)/.test(norm)) { f.noExp = true; labels.push("Không cần kinh nghiệm"); }
    if (/(xam|sam)/.test(norm) && !/(khong xam|ko xam)/.test(norm)) { f.tattoo = true; labels.push("Lấy hình xăm"); }
    if (/(thap be|nguoi thap|cao thap|nho con|gay)/.test(norm)) { f.short = true; labels.push("Nhận thấp bé"); }
    if (/(phi thap|phi re|chi phi thap|no phi|tra gop|it phi)/.test(norm)) { f.lowFee = true; labels.push("Phí thấp"); }
    if (/(bay nhanh|dong visa luon|di nhanh|bay gap|lay nhanh|day du giay to)/.test(norm)) { f.fastFlight = true; labels.push("Bay nhanh / Đóng Visa luôn"); }
    if (/(tuyen gap|don gap|can gap)/.test(norm)) { f.status = "urgent"; labels.push("Tuyển gấp"); }
    const sm = norm.match(/(?:luong|thu nhap)[^0-9]{0,20}(\d{2})[.,]?(\d{3})/);
    if (sm) {
      const amt = Number(sm[1] + sm[2]);
      if (amt >= 34000) { f.minTotalIncome = amt; labels.push(`Tổng TN ≥ ${amt.toLocaleString("vi-VN")} NT$`); }
      else { f.minBaseSalary = amt; labels.push(`Lương CB ≥ ${amt.toLocaleString("vi-VN")} NT$`); }
    }

    if (labels.length > 0 || /(tim don|loc don|co don)/.test(norm)) {
      const matched = filterOrdersList(allOrders, users, f);
      return {
        reply: matched.length > 0
          ? `Tôi đã tự động trích xuất tiêu chí (**${labels.join(" • ") || "Đang tuyển"}**) và lọc ra **${matched.length} đơn hàng Đài Loan** phù hợp ngay dưới đây!`
          : `Chưa có đơn khớp hết tiêu chí (**${labels.join(" • ")}**). Bạn hãy thử nới rộng bộ lọc hoặc nhắn Zalo cán bộ phụ trách nhé!`,
        orders: matched.slice(0, 6),
        appliedFilters: f,
        mode: "browser-tool-calling"
      };
    }
    if (/(quy trinh|ho so|giay to)/.test(norm)) {
      return { reply: "📋 **Quy trình đi Đài Loan chuẩn:**\n1. Chuẩn bị Hộ chiếu, CCCD, ảnh 4x6, khám sức khỏe & Lý lịch tư pháp số 2.\n2. Chọn đơn & phỏng vấn Form / Line trực tiếp với chủ xưởng.\n3. Xin giấy phép & đóng Visa (các đơn **Đóng Visa luôn** như `MS 0053` bay rất nhanh).\n\nHãy nói/gõ tuổi, chiều cao và khu vực để tôi lọc đơn ngay!", orders: [], appliedFilters: null };
    }
    return { reply: "Xin chào! Hãy gõ hoặc bấm **Micro** để nói yêu cầu (VD: *\"Nam 28 tuổi, cao 1m65, không có kinh nghiệm muốn tìm đơn Đài Trung lương trên 28.000 đài tệ\"*) để tôi tự động lọc đơn phù hợp nhất!", orders: [], appliedFilters: null };
  }

  window.TWPRO_STATIC_API = async function (url, options = {}) {
    const users = loadStore(LS_USERS, SEED_USERS);
    const orders = loadStore(LS_ORDERS, SEED_ORDERS);
    const logs = loadStore(LS_LOGS, SEED_LOGS);

    // Backfill Zalo group & sender provenance onto older cached localStorage orders seamlessly
    let ordersPatched = false;
    const seedOrderMap = Object.fromEntries(SEED_ORDERS.map(o => [o.id, o]));
    for (const o of orders) {
      const s = seedOrderMap[o.id];
      if (s && !o.source_group_name) {
        o.source_group_name = s.source_group_name || "";
        o.source_group_id = s.source_group_id || "";
        o.source_sender_name = s.source_sender_name || "";
        o.source_sender_zalo = s.source_sender_zalo || "";
        if (!o.created_at) o.created_at = s.created_at;
        ordersPatched = true;
      }
    }
    if (ordersPatched) saveStore(LS_ORDERS, orders);

    const parsedUrl = new URL(url, window.location.origin);
    const p = parsedUrl.pathname;
    const method = (options.method || "GET").toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};
    const authHeader = (options.headers && options.headers.Authorization) || "";
    const tokenUserId = authHeader.startsWith("Bearer demo:") ? authHeader.slice(12) : null;
    const currentUser = users.find(u => u.id === tokenUserId) || null;

    const sources = loadStore(LS_SOURCES, SEED_SOURCES);
    const scanMeta = loadStore(LS_SCAN_META, { intervalMinutes: 30, lastRunAt: "", nextRunAt: new Date(Date.now() + 30 * 60 * 1000).toISOString() });
    const zaloConns = loadStore(LS_ZALO_CONN, {});
    const applications = loadStore(LS_APPS, SEED_APPLICATIONS);

    function getZaloConnDemo(userId) {
      const c = zaloConns[userId];
      if (!c) {
        return {
          officer_id: userId,
          zalo_name: "",
          zalo_phone: "",
          zalo_uid: "",
          login_method: "",
          logged_in_at: "",
          selected_group_ids: [],
          mode: "zalo_web_bridge",
          connected: false,
          auto_scan_30m: true,
          ai_dedup: true,
          updated_at: ""
        };
      }
      return {
        officer_id: userId,
        zalo_name: c.zalo_name || "",
        zalo_phone: c.zalo_phone || "",
        zalo_uid: c.zalo_uid || "",
        login_method: c.login_method || "",
        logged_in_at: c.logged_in_at || "",
        selected_group_ids: Array.isArray(c.selected_group_ids) ? c.selected_group_ids : [],
        mode: c.mode || "zalo_web_bridge",
        connected: Boolean(c.connected),
        auto_scan_30m: c.auto_scan_30m !== false,
        ai_dedup: c.ai_dedup !== false,
        updated_at: c.updated_at || ""
      };
    }

    function saveZaloConnDemo(userId, patch) {
      const cur = getZaloConnDemo(userId);
      const next = {
        ...cur,
        ...patch,
        officer_id: userId,
        updated_at: new Date().toISOString()
      };
      zaloConns[userId] = next;
      saveStore(LS_ZALO_CONN, zaloConns);
      return next;
    }

    function getZaloSetupDemo(user) {
      if (!user) return null;
      const conn = getZaloConnDemo(user.id);
      const selectedIds = new Set(conn.selected_group_ids || []);
      const myZalo = sources.filter(s => s.source_type === "zalo" && s.officer_id === user.id && s.enabled);
      const selectedGroups = conn.connected
        ? myZalo.filter(s => selectedIds.size === 0 || selectedIds.has(s.target))
        : [];
      const selectedCount = conn.connected && selectedIds.size > 0 ? selectedGroups.length : 0;
      const required = user.role === "officer";
      const ready = Boolean(conn.connected && selectedCount > 0);
      return {
        required,
        ready,
        connected: Boolean(conn.connected),
        zalo_name: conn.zalo_name,
        zalo_phone: conn.zalo_phone,
        zalo_uid: conn.zalo_uid,
        login_method: conn.login_method,
        logged_in_at: conn.logged_in_at,
        selected_count: selectedCount,
        selected_groups: selectedGroups,
        connection: conn
      };
    }

    function listDiscoveredGroupsDemo(userId) {
      const conn = getZaloConnDemo(userId);
      const selectedSet = new Set(conn.selected_group_ids || []);
      const byTarget = new Map();
      for (const cat of DEFAULT_ZALO_GROUP_CATALOG) {
        byTarget.set(cat.group_id, {
          group_id: cat.group_id,
          name: cat.name,
          region: cat.region,
          members: cat.members,
          last_active: cat.last_active,
          default_status: cat.default_status,
          selected: false,
          source_id: ""
        });
      }
      for (const s of sources.filter(x => x.source_type === "zalo" && x.officer_id === userId)) {
        const prev = byTarget.get(s.target);
        const isSelected = conn.connected && s.enabled && selectedSet.has(s.target);
        if (prev) {
          prev.name = s.name || prev.name;
          prev.default_status = s.default_status || prev.default_status;
          prev.selected = isSelected;
          prev.source_id = s.id;
        } else {
          byTarget.set(s.target, {
            group_id: s.target,
            name: s.name,
            region: "Nhóm riêng",
            members: 45,
            last_active: "Vừa thêm",
            default_status: s.default_status || "open",
            selected: isSelected,
            source_id: s.id
          });
        }
      }
      return Array.from(byTarget.values());
    }

    function syncOfficerSelectedIdsDemo(userId) {
      const conn = getZaloConnDemo(userId);
      if (!conn.connected) return;
      const enabledTargets = sources
        .filter(s => s.source_type === "zalo" && s.officer_id === userId && s.enabled)
        .map(s => s.target);
      saveZaloConnDemo(userId, { selected_group_ids: enabledTargets });
    }

    function assertOfficerZaloReadyDemo(user) {
      if (!user || user.role === "admin") return;
      const setup = getZaloSetupDemo(user);
      if (!setup || !setup.ready) {
        const err = new Error(
          !setup?.connected
            ? "Cán bộ tuyển dụng bắt buộc đăng nhập nick Zalo và chọn ít nhất 1 nhóm Zalo trước khi thao tác."
            : "Cán bộ tuyển dụng bắt buộc chọn ít nhất 1 nhóm Zalo theo dõi trước khi thao tác."
        );
        err.code = "ZALO_SETUP_REQUIRED";
        throw err;
      }
    }

    if (p === "/api/health") {
      return { ok: true, service: "TaiwanWork Pro (Public Demo Mode)", regions: REGIONS, industries: INDUSTRIES, llmEnabled: false };
    }
    function makeDemoError(msg, code, status) {
      const err = new Error(msg);
      if (code) err.code = code;
      if (status) err.status = status;
      return err;
    }

    function findUserByIdentifierDemo(identifier) {
      const raw = String(identifier || "").trim();
      if (!raw) return null;
      if (raw.includes("@")) {
        return users.find(x => String(x.email || "").toLowerCase() === raw.toLowerCase()) || null;
      }
      const digits = normalizePhone(raw);
      if (!digits) return null;
      return users.find(x => normalizePhone(x.phone_raw) === digits) || null;
    }

    function getLatestAppByPhoneDemo(phone) {
      const digits = normalizePhone(phone);
      if (!digits) return null;
      const matches = applications
        .filter(a => normalizePhone(a.phone) === digits)
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
      return matches[0] || null;
    }

    if (p === "/api/auth/login" && method === "POST") {
      const ident = String(body.phone || body.identifier || body.email || "").trim();
      const password = String(body.password || "");
      if (!ident || !password) throw makeDemoError("Vui lòng nhập số điện thoại đăng ký Zalo và mật khẩu.", "MISSING_CREDENTIALS", 400);
      const u = findUserByIdentifierDemo(ident);
      if (!u) {
        const latestApp = getLatestAppByPhoneDemo(ident);
        if (latestApp && latestApp.status === "pending") {
          throw makeDemoError("Yêu cầu đăng ký làm Cán bộ của số điện thoại này đang chờ Admin duyệt. Vui lòng quay lại sau khi được duyệt.", "APPLICATION_PENDING", 403);
        }
        if (latestApp && latestApp.status === "rejected") {
          throw makeDemoError(`Hồ sơ đăng ký Cán bộ đã bị từ chối${latestApp.reject_reason ? ": " + latestApp.reject_reason : ""}. Bạn có thể gửi lại yêu cầu mới.`, "APPLICATION_REJECTED", 403);
        }
        throw makeDemoError("Số điện thoại hoặc mật khẩu không đúng.", "INVALID_CREDENTIALS", 401);
      }
      if (u.password !== password) {
        throw makeDemoError("Số điện thoại hoặc mật khẩu không đúng.", "INVALID_CREDENTIALS", 401);
      }
      return { token: "demo:" + u.id, user: formatOfficer(u), zalo_setup: getZaloSetupDemo(u) };
    }

    if (p === "/api/auth/phone-zalo/request-otp" && method === "POST") {
      const digits = normalizePhone(body.phone || body.zalo_phone || "");
      if (digits.length < 9 || digits.length > 11) {
        throw makeDemoError("Vui lòng nhập số điện thoại có đăng ký Zalo hợp lệ (9–11 chữ số).", "INVALID_PHONE", 400);
      }
      const u = findUserByIdentifierDemo(digits);
      if (!u) {
        const latestApp = getLatestAppByPhoneDemo(digits);
        if (latestApp && latestApp.status === "pending") {
          throw makeDemoError("Hồ sơ đăng ký Cán bộ của SĐT này đang chờ Admin duyệt. Chưa thể đăng nhập.", "APPLICATION_PENDING", 403);
        }
        if (latestApp && latestApp.status === "rejected") {
          throw makeDemoError(`Hồ sơ đăng ký Cán bộ đã bị từ chối${latestApp.reject_reason ? ": " + latestApp.reject_reason : ""}.`, "APPLICATION_REJECTED", 403);
        }
        throw makeDemoError("Số điện thoại này chưa được cấp tài khoản Cán bộ. Vui lòng gửi yêu cầu Đăng ký làm Cán bộ để Admin duyệt.", "PHONE_NOT_REGISTERED", 404);
      }
      const code = String(Math.floor(100000 + Math.random() * 900000));
      DEMO_PHONE_LOGIN_OTPS.set(digits, {
        phone: digits,
        userId: u.id,
        code,
        expiresAt: Date.now() + 180 * 1000
      });
      return {
        ok: true,
        phone: digits,
        phone_masked: maskPhone(digits),
        account_name: u.name,
        expires_in: 180,
        demo_otp: code
      };
    }

    if (p === "/api/auth/phone-zalo/verify-otp" && method === "POST") {
      const digits = normalizePhone(body.phone || body.zalo_phone || "");
      const otp = String(body.otp || "").trim();
      const ch = DEMO_PHONE_LOGIN_OTPS.get(digits);
      if (!ch) throw makeDemoError("Chưa có mã OTP cho số điện thoại này. Vui lòng bấm Gửi mã OTP qua Zalo.", "OTP_NOT_FOUND", 400);
      if (Date.now() > ch.expiresAt) {
        DEMO_PHONE_LOGIN_OTPS.delete(digits);
        throw makeDemoError("Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.", "OTP_EXPIRED", 410);
      }
      if (otp !== ch.code) throw makeDemoError("Mã OTP Zalo không đúng. Vui lòng kiểm tra lại.", "OTP_INVALID", 401);
      DEMO_PHONE_LOGIN_OTPS.delete(digits);
      const u = users.find(x => x.id === ch.userId);
      if (!u) throw makeDemoError("Tài khoản không còn tồn tại.", "NOT_FOUND", 404);
      return { token: "demo:" + u.id, user: formatOfficer(u), zalo_setup: getZaloSetupDemo(u) };
    }

    if (p === "/api/auth/me") {
      if (!currentUser) throw new Error("Chưa đăng nhập");
      return { user: formatOfficer(currentUser), zalo_setup: getZaloSetupDemo(currentUser) };
    }

    // Officer Registration Applications (Public submit & check, Admin list/approve/reject)
    if (p === "/api/officer-applications" && method === "POST") {
      const name = String(body.name || "").trim();
      const digits = normalizePhone(body.phone || "");
      const password = String(body.password || "Canbo@123");
      if (name.length < 2) throw makeDemoError("Vui lòng nhập họ tên đầy đủ.", "VALIDATION", 400);
      if (digits.length < 9 || digits.length > 11) throw makeDemoError("Vui lòng nhập số điện thoại đăng ký Zalo hợp lệ (9–11 chữ số).", "VALIDATION", 400);
      if (password.length < 6) throw makeDemoError("Mật khẩu phải có ít nhất 6 ký tự.", "VALIDATION", 400);
      if (findUserByIdentifierDemo(digits)) {
        throw makeDemoError("Số điện thoại này đã có tài khoản Cán bộ. Vui lòng chuyển sang tab Đăng nhập.", "PHONE_EXISTS", 409);
      }
      const existingPending = applications.find(a => normalizePhone(a.phone) === digits && a.status === "pending");
      if (existingPending) {
        throw makeDemoError("Số điện thoại này đang có yêu cầu đăng ký chờ Admin duyệt. Vui lòng đợi Admin xác nhận.", "ALREADY_PENDING", 409);
      }
      const cleanEmail = String(body.email || "").trim().toLowerCase();
      if (cleanEmail && users.some(u => String(u.email || "").toLowerCase() === cleanEmail)) {
        throw makeDemoError("Email này đã được sử dụng bởi tài khoản khác.", "EMAIL_EXISTS", 409);
      }
      const regions = Array.isArray(body.regions) && body.regions.length
        ? body.regions
        : (typeof body.regions === "string" && body.regions.trim()
          ? body.regions.split(",").map(s => s.trim()).filter(Boolean)
          : ["Đài Bắc"]);
      const appItem = {
        id: "app-" + Date.now().toString(36) + "-" + Math.floor(100 + Math.random() * 899),
        name,
        phone: digits,
        phone_masked: maskPhone(digits),
        zalo_name: String(body.zalo_name || name).trim(),
        zalo_url: `https://zalo.me/${digits}`,
        email: cleanEmail,
        password,
        title: String(body.title || "Cán bộ tuyển dụng Đài Loan").trim(),
        facebook_url: String(body.facebook_url || "").trim(),
        regions,
        bio: String(body.bio || "").trim(),
        status: "pending",
        reject_reason: "",
        reviewed_by: "",
        reviewed_at: "",
        created_user_id: "",
        created_at: new Date().toISOString()
      };
      applications.unshift(appItem);
      saveStore(LS_APPS, applications);
      const { password: _pw, ...pubApp } = appItem;
      return {
        ok: true,
        application: pubApp,
        message: "Đã gửi yêu cầu đăng ký làm Cán bộ tuyển dụng! Vui lòng chờ Admin duyệt trước khi đăng nhập."
      };
    }

    if (p === "/api/officer-applications/check" && method === "GET") {
      const digits = normalizePhone(parsedUrl.searchParams.get("phone") || "");
      if (digits.length < 9) throw makeDemoError("Vui lòng nhập số điện thoại hợp lệ.", "VALIDATION", 400);
      const existingUser = findUserByIdentifierDemo(digits);
      if (existingUser) {
        return {
          found: true,
          status: "active",
          name: existingUser.name,
          phone_masked: maskPhone(digits),
          message: "Tài khoản Cán bộ đã được kích hoạt — bạn có thể đăng nhập bằng SĐT Zalo ngay."
        };
      }
      const appItem = getLatestAppByPhoneDemo(digits);
      if (!appItem) {
        return {
          found: false,
          status: "none",
          message: "Số điện thoại này chưa gửi yêu cầu đăng ký làm Cán bộ."
        };
      }
      return {
        found: true,
        status: appItem.status,
        name: appItem.name,
        phone_masked: maskPhone(digits),
        reject_reason: appItem.reject_reason || "",
        created_at: appItem.created_at,
        reviewed_at: appItem.reviewed_at || "",
        message: appItem.status === "pending"
          ? "Hồ sơ đang chờ Admin duyệt."
          : (appItem.status === "approved"
            ? "Hồ sơ đã được Admin duyệt — bạn có thể đăng nhập bằng SĐT Zalo."
            : `Hồ sơ bị từ chối${appItem.reject_reason ? ": " + appItem.reject_reason : "."}`)
      };
    }

    if (p === "/api/officer-applications" && method === "GET") {
      if (!currentUser || currentUser.role !== "admin") throw makeDemoError("Chỉ Admin mới có quyền xem danh sách yêu cầu đăng ký Cán bộ.", "FORBIDDEN", 403);
      const st = parsedUrl.searchParams.get("status") || "all";
      const list = applications
        .filter(a => st === "all" || a.status === st)
        .map(({ password: _pw, ...rest }) => rest);
      const pending_count = applications.filter(a => a.status === "pending").length;
      return { count: list.length, pending_count, applications: list };
    }

    if (p.startsWith("/api/officer-applications/") && p.endsWith("/approve") && method === "POST") {
      if (!currentUser || currentUser.role !== "admin") throw makeDemoError("Chỉ Admin mới có quyền duyệt yêu cầu đăng ký Cán bộ.", "FORBIDDEN", 403);
      const id = decodeURIComponent(p.slice("/api/officer-applications/".length, -"/approve".length));
      const appItem = applications.find(a => a.id === id);
      if (!appItem) throw makeDemoError("Không tìm thấy hồ sơ đăng ký.", "NOT_FOUND", 404);
      if (appItem.status !== "pending") throw makeDemoError(`Hồ sơ này đã ở trạng thái "${appItem.status}".`, "INVALID_STATE", 400);
      if (findUserByIdentifierDemo(appItem.phone)) throw makeDemoError("Số điện thoại này đã tồn tại trong danh sách cán bộ.", "PHONE_EXISTS", 409);

      const userId = "off-" + Date.now().toString(36) + "-" + Math.floor(10 + Math.random() * 89);
      const email = appItem.email || `cb.${appItem.phone}@taiwanwork.vn`;
      const newOfficer = {
        id: userId,
        email,
        password: appItem.password || "Canbo@123",
        role: "officer",
        name: appItem.name,
        title: appItem.title || "Cán bộ tuyển dụng Đài Loan",
        phone_raw: appItem.phone,
        zalo_url: `https://zalo.me/${appItem.phone}`,
        facebook_url: appItem.facebook_url || "",
        regions: Array.isArray(appItem.regions) && appItem.regions.length ? appItem.regions : ["Đài Bắc"],
        avatar_url: "",
        avatar_color: "#0c414d",
        bio: appItem.bio || "",
        working_hours: "08:00 – 21:30 (T2 – CN)"
      };
      users.push(newOfficer);
      saveStore(LS_USERS, users);

      appItem.status = "approved";
      appItem.reviewed_by = currentUser.id;
      appItem.reviewed_at = new Date().toISOString();
      appItem.created_user_id = userId;
      saveStore(LS_APPS, applications);

      const { password: _pw, ...pubApp } = appItem;
      return { ok: true, application: pubApp, officer: formatOfficer(newOfficer) };
    }

    if (p.startsWith("/api/officer-applications/") && p.endsWith("/reject") && method === "POST") {
      if (!currentUser || currentUser.role !== "admin") throw makeDemoError("Chỉ Admin mới có quyền từ chối yêu cầu đăng ký Cán bộ.", "FORBIDDEN", 403);
      const id = decodeURIComponent(p.slice("/api/officer-applications/".length, -"/reject".length));
      const appItem = applications.find(a => a.id === id);
      if (!appItem) throw makeDemoError("Không tìm thấy hồ sơ đăng ký.", "NOT_FOUND", 404);
      if (appItem.status !== "pending") throw makeDemoError(`Hồ sơ này đã ở trạng thái "${appItem.status}".`, "INVALID_STATE", 400);
      appItem.status = "rejected";
      appItem.reject_reason = String(body.reason || "Chưa đáp ứng điều kiện xét duyệt Cán bộ.").trim();
      appItem.reviewed_by = currentUser.id;
      appItem.reviewed_at = new Date().toISOString();
      saveStore(LS_APPS, applications);
      const { password: _pw, ...pubApp } = appItem;
      return { ok: true, application: pubApp };
    }

    if (p === "/api/auth/register" && method === "POST") {
      if (!currentUser || currentUser.role !== "admin") throw new Error("Chỉ Admin mới có quyền thêm cán bộ.");
      const digits = normalizePhone(body.phone || "0900000000");
      const nu = { id: "off-" + Date.now().toString(36), email: body.email || `cb.${digits}@taiwanwork.vn`, password: body.password || "Canbo@123", role: "officer", name: body.name, title: "Cán bộ tuyển dụng Đài Loan", phone_raw: digits, zalo_url: `https://zalo.me/${digits}`, facebook_url: body.facebook_url || "", regions: body.regions || ["Đài Bắc"], avatar_url: "", avatar_color: "#0c414d", bio: "", working_hours: "08:00 – 21:30 (T2 – CN)" };
      users.push(nu);
      saveStore(LS_USERS, users);
      return { officer: formatOfficer(nu) };
    }
    if (p === "/api/officers" && method === "GET") {
      const list = users.map(u => {
        const mine = orders.filter(o => o.officer_id === u.id);
        return { ...formatOfficer(u), total_orders: mine.length, open_orders: mine.filter(o => o.status === "open" || o.status === "urgent").length };
      });
      return { officers: list };
    }
    if (p.startsWith("/api/officers/") && method === "PATCH") {
      const id = decodeURIComponent(p.replace("/api/officers/", ""));
      const u = users.find(x => x.id === id);
      if (!u) throw new Error("Không tìm thấy cán bộ");
      if (body.name !== undefined) u.name = body.name;
      if (body.title !== undefined) u.title = body.title;
      if (body.phone !== undefined) { u.phone_raw = String(body.phone).replace(/\D/g, ""); u.zalo_url = `https://zalo.me/${u.phone_raw}`; }
      if (body.facebook_url !== undefined) u.facebook_url = body.facebook_url;
      if (body.regions !== undefined) u.regions = Array.isArray(body.regions) ? body.regions : String(body.regions).split(",").map(s => s.trim()).filter(Boolean);
      if (body.avatar_url !== undefined) u.avatar_url = body.avatar_url;
      if (body.bio !== undefined) u.bio = body.bio;
      saveStore(LS_USERS, users);
      return { officer: formatOfficer(u) };
    }
    if (p === "/api/orders" && method === "GET") {
      const q = Object.fromEntries(parsedUrl.searchParams.entries());
      q._authed = Boolean(currentUser);
      const rawList = filterOrdersList(orders, users, q);
      const list = currentUser
        ? rawList
        : rawList.map(({ source_group_name, source_group_id, source_sender_name, source_sender_zalo, ...pub }) => pub);
      return { count: list.length, orders: list };
    }

    function ingestOneInDemo({ rawText, source, sourceRef, sourceGroupName, sourceGroupId, sourceSenderName, sourceSenderZalo, status, officerId, skipDedup }) {
      const parsed = parseRawText(rawText || "", status, officerId || currentUser?.id);
      const grpName = sourceGroupName || "";
      const grpId = sourceGroupId || "";
      const sndName = sourceSenderName || currentUser?.name || "";
      const sndZalo = sourceSenderZalo || "";

      if (!skipDedup) {
        const dedup = detectDuplicateBrowser(parsed, orders, rawText || "");
        if (dedup.isDuplicate && !dedup.isUpdate) {
          logs.unshift({
            id: Date.now() + Math.floor(Math.random() * 999),
            agent_type: source || "ai_dedup",
            source_ref: sourceRef || "AI Auto-Scan",
            source_group_name: grpName,
            source_sender_name: sndName,
            order_id: dedup.matchedOrder?.id || "",
            status: "skipped_duplicate",
            message: `🛡️ AI chặn đơn trùng (${dedup.similarity}%): ${dedup.reason}`,
            created_at: new Date().toISOString()
          });
          saveStore(LS_LOGS, logs.slice(0, 80));
          return { ok: true, duplicate: true, updated: false, matched_order_id: dedup.matchedOrder?.id || "", similarity: dedup.similarity, reason: dedup.reason };
        }
        if (dedup.isDuplicate && dedup.isUpdate && dedup.matchedOrder) {
          Object.assign(dedup.matchedOrder, {
            ...parsed,
            id: dedup.matchedOrder.id,
            source: source || dedup.matchedOrder.source,
            source_ref: sourceRef || dedup.matchedOrder.source_ref,
            source_group_name: grpName || dedup.matchedOrder.source_group_name || "",
            source_group_id: grpId || dedup.matchedOrder.source_group_id || "",
            source_sender_name: sndName || dedup.matchedOrder.source_sender_name || "",
            source_sender_zalo: sndZalo || dedup.matchedOrder.source_sender_zalo || ""
          });
          saveStore(LS_ORDERS, orders);
          logs.unshift({
            id: Date.now() + Math.floor(Math.random() * 999),
            agent_type: source || "ai_dedup",
            source_ref: sourceRef || "AI Auto-Scan",
            source_group_name: grpName,
            source_sender_name: sndName,
            order_id: dedup.matchedOrder.id,
            status: "updated",
            message: `♻️ AI phát hiện đơn ${dedup.matchedOrder.id} có cập nhật mới → Đã cập nhật thay vì đăng trùng`,
            created_at: new Date().toISOString()
          });
          saveStore(LS_LOGS, logs.slice(0, 80));
          return { ok: true, duplicate: false, updated: true, order: dedup.matchedOrder, reason: dedup.reason };
        }
      }
      if (orders.some(o => o.id === parsed.id)) parsed.id = parsed.id + "-" + Math.floor(10 + Math.random() * 89);
      const created = {
        ...parsed,
        source: source || "web_agent_paste",
        source_ref: sourceRef || "Copy-Paste",
        source_group_name: grpName,
        source_group_id: grpId,
        source_sender_name: sndName,
        source_sender_zalo: sndZalo,
        created_at: new Date().toISOString()
      };
      orders.unshift(created);
      saveStore(LS_ORDERS, orders);
      logs.unshift({
        id: Date.now() + Math.floor(Math.random() * 999),
        agent_type: created.source,
        source_ref: created.source_ref,
        source_group_name: grpName,
        source_sender_name: sndName,
        order_id: created.id,
        status: created.status,
        message: `✅ AI xác nhận đơn mới → Đã đăng ${created.id} (${created.county})${grpName ? ` • Nhóm: ${grpName}` : ""}${sndName ? ` • Người đăng: ${sndName}` : ""}`,
        created_at: new Date().toISOString()
      });
      saveStore(LS_LOGS, logs.slice(0, 80));
      return { ok: true, duplicate: false, updated: false, order: created, parser: "browser-nlp" };
    }

    if (p === "/api/orders/ingest" && method === "POST") {
      assertOfficerZaloReadyDemo(currentUser);
      return ingestOneInDemo({
        rawText: body.raw_text || "",
        source: body.source || "web_agent_paste",
        sourceRef: body.source_ref || "Copy-Paste",
        sourceGroupName: body.source_group_name || "",
        sourceGroupId: body.source_group_id || "",
        sourceSenderName: body.source_sender_name || currentUser?.name || "",
        sourceSenderZalo: body.source_sender_zalo || "",
        status: body.status,
        officerId: body.officer_id || currentUser?.id,
        skipDedup: Boolean(body.force_publish)
      });
    }

    if (p === "/api/zalo-auth/status" && method === "GET") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      return { zalo_setup: getZaloSetupDemo(currentUser) };
    }

    if (p === "/api/zalo-auth/qr/start" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      const sessionId = "zqr-" + Math.random().toString(16).slice(2, 10) + Date.now().toString(36);
      const expiresAt = Date.now() + 120 * 1000;
      const qrPayload = `zalo://login/taiwanwork?sid=${sessionId}&uid=${encodeURIComponent(currentUser.id)}&exp=${expiresAt}`;
      DEMO_QR_SESSIONS.set(sessionId, { sessionId, officerId: currentUser.id, qrPayload, expiresAt });
      return { ok: true, session_id: sessionId, qr_payload: qrPayload, expires_in: 120, expires_at: new Date(expiresAt).toISOString() };
    }

    if (p === "/api/zalo-auth/qr/confirm" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      const sess = body.session_id ? DEMO_QR_SESSIONS.get(body.session_id) : null;
      if (!sess || sess.officerId !== currentUser.id) throw new Error("Phiên mã QR Zalo không tồn tại hoặc đã hết hạn. Vui lòng tạo mã QR mới.");
      if (Date.now() > sess.expiresAt) {
        DEMO_QR_SESSIONS.delete(body.session_id);
        throw new Error("Mã QR Zalo đã hết hạn. Vui lòng tạo mã QR mới.");
      }
      DEMO_QR_SESSIONS.delete(body.session_id);
      const digits = String(body.zalo_phone || currentUser.phone_raw || "").replace(/\D/g, "");
      const cleanName = String(body.zalo_name || currentUser.name).trim();
      const uid = "zalo_" + (digits || currentUser.id).slice(-8);
      const conn = saveZaloConnDemo(currentUser.id, {
        zalo_name: cleanName,
        zalo_phone: digits,
        zalo_uid: uid,
        login_method: "qr",
        logged_in_at: new Date().toISOString(),
        mode: "zalo_qr_session",
        connected: true
      });
      return { ok: true, connection: conn, groups: listDiscoveredGroupsDemo(currentUser.id), zalo_setup: getZaloSetupDemo(currentUser) };
    }

    if (p === "/api/zalo-auth/otp/request" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      const digits = String(body.zalo_phone || "").replace(/\D/g, "");
      if (digits.length < 9 || digits.length > 11) throw new Error("Vui lòng nhập số điện thoại nick Zalo hợp lệ (9–11 chữ số).");
      const code = String(Math.floor(100000 + Math.random() * 900000));
      DEMO_OTP_CHALLENGES.set(currentUser.id, {
        phone: digits,
        zalo_name: String(body.zalo_name || "").trim(),
        code,
        expiresAt: Date.now() + 180 * 1000
      });
      return { ok: true, phone_masked: maskPhone(digits), expires_in: 180, demo_otp: code };
    }

    if (p === "/api/zalo-auth/otp/verify" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      const ch = DEMO_OTP_CHALLENGES.get(currentUser.id);
      if (!ch) throw new Error("Chưa có mã OTP nào được gửi. Vui lòng bấm Nhận mã xác thực Zalo.");
      if (Date.now() > ch.expiresAt) {
        DEMO_OTP_CHALLENGES.delete(currentUser.id);
        throw new Error("Mã OTP Zalo đã hết hạn. Vui lòng yêu cầu mã mới.");
      }
      const digits = String(body.zalo_phone || ch.phone).replace(/\D/g, "");
      if (digits !== ch.phone || String(body.otp || "").trim() !== ch.code) {
        throw new Error("Mã OTP Zalo không đúng. Vui lòng kiểm tra lại.");
      }
      DEMO_OTP_CHALLENGES.delete(currentUser.id);
      const cleanName = String(body.zalo_name || ch.zalo_name || currentUser.name).trim();
      const uid = "zalo_" + digits.slice(-8);
      const conn = saveZaloConnDemo(currentUser.id, {
        zalo_name: cleanName,
        zalo_phone: digits,
        zalo_uid: uid,
        login_method: "otp",
        logged_in_at: new Date().toISOString(),
        mode: "zalo_otp_session",
        connected: true
      });
      return { ok: true, connection: conn, groups: listDiscoveredGroupsDemo(currentUser.id), zalo_setup: getZaloSetupDemo(currentUser) };
    }

    if (p === "/api/zalo-auth/cookie" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      if (!body.cookie || String(body.cookie).trim().length < 10) {
        throw new Error("Vui lòng dán Cookie phiên Zalo Web hợp lệ (tối thiểu 10 ký tự).");
      }
      const digits = String(body.zalo_phone || currentUser.phone_raw || "").replace(/\D/g, "");
      const cleanName = String(body.zalo_name || currentUser.name).trim();
      const uid = "zalo_" + (digits || currentUser.id).slice(-8);
      const conn = saveZaloConnDemo(currentUser.id, {
        zalo_name: cleanName,
        zalo_phone: digits,
        zalo_uid: uid,
        login_method: "cookie",
        logged_in_at: new Date().toISOString(),
        mode: "zca_unofficial",
        connected: true
      });
      return { ok: true, connection: conn, groups: listDiscoveredGroupsDemo(currentUser.id), zalo_setup: getZaloSetupDemo(currentUser) };
    }

    if (p === "/api/zalo-auth/logout" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      const conn = saveZaloConnDemo(currentUser.id, { connected: false, logged_in_at: "", selected_group_ids: [] });
      for (const s of sources) {
        if (s.officer_id === currentUser.id && s.source_type === "zalo") s.enabled = false;
      }
      saveStore(LS_SOURCES, sources);
      return { ok: true, connection: conn, zalo_setup: getZaloSetupDemo(currentUser) };
    }

    if (p === "/api/zalo-auth/groups" && method === "GET") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      const conn = getZaloConnDemo(currentUser.id);
      if (!conn.connected) throw new Error("Vui lòng đăng nhập nick Zalo trước để tải danh sách nhóm Zalo.");
      return { ok: true, connection: conn, groups: listDiscoveredGroupsDemo(currentUser.id), zalo_setup: getZaloSetupDemo(currentUser) };
    }

    const ZALO_HISTORY_DEMO_CATALOG = {
      "zalo-group-001": [
        { hoursAgo: 5, sender: "Anh Tuấn (Xưởng Đào Viên)", senderZalo: "0987112233", text: "MS 0301 – ĐƠN MỚI BAY NHANH ĐÀO VIÊN\nCÔNG TY : BẢO AN ĐIỆN TỬ (寶安電子)\nĐịa điểm: KHU TRUNG LỊCH, ĐÀO VIÊN, ĐÀI BẮC (桃園市中壢區)\nSố Lượng: 10 NAM / NỮ (nhận cặp vợ chồng)\nTuổi: 19-38 tuổi, chiều cao: 156 cm trở lên, lấy hình xăm kín, không yêu cầu kinh nghiệm\nNội dung công việc: Lắp ráp linh kiện điện tử phòng sạch điều hòa, kiểm hàng QC và đóng gói\nLương cơ bản: 29.500 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày\nPhí ăn ở: 2.500 Đài tệ/tháng (bao 2 bữa) • Đầy đủ giấy tờ, bay nhanh" },
        { hoursAgo: 31, sender: "Chị Trang (Đầu mối Tân Bắc)", senderZalo: "0981223344", text: "MS 0302 – CƠ KHÍ TÂN BẮC TĂNG CA NHIỀU\nCÔNG TY : HƯNG PHÁT CƠ KHÍ (興發機械)\nĐịa điểm: KHU THỔ THÀNH, TÂN BẮC, ĐÀI BẮC (新北市土城區)\nSố Lượng: 6 NAM\nTuổi: 20-39 tuổi, chiều cao: 162 cm trở lên, nhận đi về rồi\nNội dung công việc: Thao tác máy dập kim loại, kiểm tra sản phẩm linh kiện xe máy và đóng gói\nLương cơ bản: 30.200 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày" },
        { hoursAgo: 118, sender: "CTV Minh Khoa", senderZalo: "0988776611", text: "MS 0290 – ĐƠN CŨ 5 NGÀY\nCÔNG TY : NHỰA MINH LONG\nĐịa điểm: TÂN BẮC, ĐÀI BẮC\nLương cơ bản: 28.590 Đài tệ/ tháng" }
      ],
      "zalo-group-002": [
        { hoursAgo: 8, sender: "Chị Hạnh (Đối tác Đài Trung)", senderZalo: "0978223344", text: "MS 0303 – NHÓM ZALO ĐƠN MỚI PHÍ THẤP ĐÀI TRUNG\nCÔNG TY : PHÚC THỊNH CƠ KHÍ CNC (福盛精密)\nĐịa điểm: KHU ĐẠI LÝ, TP. ĐÀI TRUNG (台中市大里區)\nSố Lượng: 8 NAM\nTuổi: 20-40 tuổi, chiều cao: 160 cm trở lên, lấy hình xăm, không yêu cầu kinh nghiệm\nNội dung công việc: Vận hành máy phay tiện CNC linh kiện ô tô, kiểm tra sản phẩm\nLương cơ bản: 30.200 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày" },
        { hoursAgo: 44, sender: "CTV Minh Đức", senderZalo: "0977665544", text: "MS 0304 – THỰC PHẨM CHƯƠNG HÓA NHẬN CẶP VC\nCÔNG TY : AN KHANG THỰC PHẨM (安康食品)\nĐịa điểm: CHƯƠNG HÓA, ĐÀI TRUNG (彰化縣)\nSố Lượng: 12 NAM / NỮ (nhận cặp vợ chồng)\nTuổi: 19-43 tuổi, nhận thấp bé, lấy hình xăm kín, không yêu cầu kinh nghiệm\nNội dung công việc: Đóng gói bánh kẹo, kiểm tra bao bì và xếp thùng trong xưởng mát\nLương cơ bản: 28.800 Đài tệ/ tháng + TĂNG CA 3 H/ngày" },
        { hoursAgo: 102, sender: "CTV Minh Đức", senderZalo: "0977665544", text: "MS 0285 – ĐƠN CŨ 4 NGÀY\nCÔNG TY : DỆT SỢI NAM HƯNG\nĐịa điểm: CHƯƠNG HÓA, ĐÀI TRUNG\nLương cơ bản: 28.590 Đài tệ/ tháng" }
      ],
      "zalo-group-003": [
        { hoursAgo: 6, sender: "Chị Lan (Đầu mối Đài Nam)", senderZalo: "0912345678", text: "MS 0305 – ĐƠN ĐÀI NAM TĂNG CA ỔN ĐỊNH\nCÔNG TY : ĐẠI THÀNH KIM LOẠI (大成金屬)\nĐịa điểm: KHU VĨNH KHANG, TP. ĐÀI NAM (台南市永康區)\nSố Lượng: 7 NAM\nTuổi: 20-38 tuổi, chiều cao: 162 cm trở lên, nhận đi về rồi\nNội dung công việc: Sản xuất linh kiện nhôm, thao tác máy cắt CNC, đánh bóng và đóng gói\nLương cơ bản: 30.500 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày" },
        { hoursAgo: 51, sender: "Anh Dũng (Đầu mối Cao Hùng)", senderZalo: "0919887766", text: "MS 0306 – CAO HÙNG CƠ KHÍ ỐC VÍT\nCÔNG TY : VĨNH HƯNG ỐC VÍT (永興螺絲)\nĐịa điểm: KHU CƯƠNG SƠN, TP. CAO HÙNG (高雄市岡山區)\nSố Lượng: 6 NAM\nTuổi: 20-40 tuổi, lấy hình xăm kín, nhận thấp bé từ 158cm\nNội dung công việc: Đứng máy sản xuất ốc vít công nghiệp, đổ liệu và đóng thùng\nLương cơ bản: 29.800 Đài tệ/ tháng + TĂNG CA 3 H/ngày" },
        { hoursAgo: 120, sender: "Chị Lan (Đầu mối Đài Nam)", senderZalo: "0912345678", text: "MS 0280 – ĐƠN CŨ 5 NGÀY\nCÔNG TY : BAO BÌ NAM PHONG\nĐịa điểm: TP. ĐÀI NAM\nLương cơ bản: 28.590 Đài tệ/ tháng" }
      ],
      "zalo-group-004": [
        { hoursAgo: 10, sender: "Chị Phương (Trưởng nhóm Hộ lý)", senderZalo: "0966554433", text: "MS 0307 – HỘ LÝ VIỆN DƯỠNG LÃO ĐÀI BẮC\nCÔNG TY : VIỆN DƯỠNG LÃO TÂM AN (心安養護中心)\nĐịa điểm: KHU BẢN KIỀU, TÂN BẮC, ĐÀI BẮC (新北市板橋區)\nSố Lượng: 10 NỮ\nTuổi: 22-48 tuổi, chiều cao: 146 cm trở lên, nhận thấp bé\nNội dung công việc: Hộ lý chăm sóc sinh hoạt người cao tuổi tại viện dưỡng lão hiện đại\nLương cơ bản: 29.000 Đài tệ/ tháng + TĂNG CA 2-3 H/ngày" },
        { hoursAgo: 62, sender: "Chị Phương (Trưởng nhóm Hộ lý)", senderZalo: "0966554433", text: "MS 0308 – GIÚP VIỆC GIA ĐÌNH ĐÀI TRUNG BAO ĂN Ở\nCÔNG TY : GIA ĐÌNH CHỦ NHÀ TP. ĐÀI TRUNG\nĐịa điểm: TP. ĐÀI TRUNG (台中市)\nSố Lượng: 5 NỮ\nTuổi: 24-50 tuổi, nhận thấp bé\nNội dung công việc: Giúp việc gia đình, chăm sóc bà cụ khỏe mạnh và nấu ăn dọn nhà\nLương cơ bản: 20.000 Đài tệ/ tháng + Làm 4 Chủ nhật" }
      ],
      "zalo-group-005": [
        { hoursAgo: 4, sender: "Anh Quân (Kho CNC Tân Trúc)", senderZalo: "0983445566", text: "MS 0309 – ĐIỆN TỬ QUANG HỌC TÂN TRÚC\nCÔNG TY : MINH QUANG ĐIỆN TỬ (明光光電)\nĐịa điểm: HỒ KHẨU, TÂN TRÚC, ĐÀI BẮC (新竹縣湖口鄉)\nSố Lượng: 15 NAM / NỮ (nhận cặp vợ chồng)\nTuổi: 18-37 tuổi, nhận thấp bé, không yêu cầu kinh nghiệm\nNội dung công việc: Lắp ráp linh kiện điện tử quang học phòng sạch điều hòa\nLương cơ bản: 29.600 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày" },
        { hoursAgo: 38, sender: "Anh Quân (Kho CNC Tân Trúc)", senderZalo: "0983445566", text: "MS 0310 – CNC QUY SƠN ĐÀO VIÊN LƯƠNG CAO\nCÔNG TY : TÂN LỰC CNC (新力精密)\nĐịa điểm: KHU QUY SƠN, ĐÀO VIÊN, ĐÀI BẮC (桃園市龜山區)\nSố Lượng: 8 NAM\nTuổi: 20-38 tuổi, lấy hình xăm kín, nhận đi về rồi\nNội dung công việc: Vận hành máy phay tiện CNC chính xác cao\nLương cơ bản: 31.200 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày" },
        { hoursAgo: 96, sender: "Anh Quân (Kho CNC Tân Trúc)", senderZalo: "0983445566", text: "MS 0277 – ĐƠN CŨ 4 NGÀY\nCÔNG TY : LINH KIỆN TÂN ĐẠI\nĐịa điểm: TÂN TRÚC, ĐÀI BẮC\nLương cơ bản: 28.590 Đài tệ/ tháng" }
      ],
      "zalo-group-006": [
        { hoursAgo: 7, sender: "Anh Hùng (Thầu Xây Dựng Đài Nam)", senderZalo: "0917334455", text: "MS 0311 – XÂY DỰNG ĐÀI NAM PHÍ THẤP BAY NHANH\nCÔNG TY : XÂY DỰNG TÂN THÁI (新泰營造)\nĐịa điểm: TP. ĐÀI NAM (台南市)\nSố Lượng: 12 NAM\nTuổi: 22-45 tuổi, lấy hình xăm tự do, nhận đi về rồi\nNội dung công việc: Thi công công trình xây dựng dân dụng, cốp pha, buộc sắt\nLương cơ bản: 31.500 Đài tệ/ tháng + TĂNG CA 3 H/ngày" },
        { hoursAgo: 55, sender: "Anh Hùng (Thầu Xây Dựng Đài Nam)", senderZalo: "0917334455", text: "MS 0312 – CÔNG XƯỞNG BÌNH ĐÔNG PHÍ THẤP\nCÔNG TY : GIA HƯNG NHỰA CÔNG NGHIỆP (嘉興塑膠)\nĐịa điểm: BÌNH ĐÔNG, ĐÀI NAM (屏東縣)\nSố Lượng: 8 NAM / NỮ\nTuổi: 19-42 tuổi, lấy hình xăm kín, nhận thấp bé\nNội dung công việc: Thao tác máy ép nhựa gia dụng, cắt via và đóng gói\nLương cơ bản: 28.900 Đài tệ/ tháng + TĂNG CA 3 H/ngày" }
      ]
    };

    function buildCustomGroupRecentDemo(src) {
      const key = `${src.target || ""}:${src.name || ""}`;
      let hash = 0;
      for (let i = 0; i < key.length; i++) hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
      const codeBase = 400 + (Math.abs(hash) % 450);
      const low = normVi(src.name || "");
      let loc = "KHU TRUNG LỊCH, ĐÀO VIÊN, ĐÀI BẮC (桃園市中壢區)";
      if (low.includes("dai trung") || low.includes("chuong hoa")) loc = "KHU ĐẠI LÝ, TP. ĐÀI TRUNG (台中市大里區)";
      else if (low.includes("dai nam") || low.includes("cao hung")) loc = "KHU VĨNH KHANG, TP. ĐÀI NAM (台南市永康區)";
      return [
        { hoursAgo: 9, sender: `Đầu mối ${src.name || "nhóm Zalo"}`, senderZalo: "0986112299", text: `MS 0${codeBase} – ĐƠN MỚI QUÉT TỪ NHÓM ZALO\nCÔNG TY : THỊNH VƯỢNG ${codeBase} (${src.name || "XƯỞNG ĐÀI LOAN"})\nĐịa điểm: ${loc}\nSố Lượng: 8 NAM / NỮ\nTuổi: 19-40 tuổi, lấy hình xăm kín, nhận thấp bé, không yêu cầu kinh nghiệm\nNội dung công việc: Thao tác máy sản xuất linh kiện công nghiệp, kiểm hàng QC và đóng gói\nLương cơ bản: 29.500 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày` },
        { hoursAgo: 42, sender: `CTV ${src.name || "nhóm Zalo"}`, senderZalo: "0975334488", text: `MS 0${codeBase + 1} – ĐƠN CNC TĂNG CA CAO\nCÔNG TY : HOÀNG GIA CNC ${codeBase + 1}\nĐịa điểm: ${loc}\nSố Lượng: 6 NAM\nTuổi: 20-39 tuổi, nhận đi về rồi\nNội dung công việc: Vận hành máy phay tiện CNC linh kiện kim loại\nLương cơ bản: 30.400 Đài tệ/ tháng + TĂNG CA 3 H/ngày` },
        { hoursAgo: 108, sender: "CTV cũ", senderZalo: "0901223344", text: `MS 0${codeBase + 2} – ĐƠN CŨ 4.5 NGÀY\nCÔNG TY : XƯỞNG CŨ ${codeBase + 2}\nĐịa điểm: ${loc}\nLương cơ bản: 28.590 Đài tệ/ tháng` }
      ];
    }

    function scanZaloGroupsHistoryDemo(targetSources, days = 3) {
      const nowMs = Date.now();
      const cutoffMs = nowMs - days * 86400000;
      const agg = {
        days,
        cutoffAt: new Date(cutoffMs).toISOString(),
        scannedGroups: 0,
        scannedMessages: 0,
        olderSkipped: 0,
        created: 0,
        updated: 0,
        duplicatesSkipped: 0,
        publishedOrders: [],
        details: []
      };
      for (const src of targetSources || []) {
        if (!src || src.source_type !== "zalo") continue;
        agg.scannedGroups++;
        const archive = ZALO_HISTORY_DEMO_CATALOG[src.target] || buildCustomGroupRecentDemo(src);
        let sc = 0, su = 0, sd = 0, scanned = 0, older = 0;
        const targetStatus = src.default_status === "urgent" ? "urgent" : "open";
        for (const msg of archive) {
          const msgTimeMs = nowMs - (Number(msg.hoursAgo) || 1) * 3600000;
          if (msgTimeMs < cutoffMs) {
            older++;
            agg.olderSkipped++;
            continue;
          }
          scanned++;
          agg.scannedMessages++;
          const r = ingestOneInDemo({
            rawText: msg.text,
            source: "agent_zalo",
            sourceRef: `Zalo:${src.name} (Quét ${days} ngày gần nhất)`,
            sourceGroupName: src.name,
            sourceGroupId: src.target,
            sourceSenderName: msg.sender || currentUser?.name || "",
            sourceSenderZalo: msg.senderZalo || "",
            status: targetStatus,
            officerId: src.officer_id || currentUser?.id,
            skipDedup: !src.ai_dedup
          });
          if (r.duplicate) { sd++; agg.duplicatesSkipped++; }
          else if (r.updated) {
            su++;
            agg.updated++;
            if (r.order) agg.publishedOrders.push({ id: r.order.id, title: r.order.title, county: r.order.county, region: r.order.region, status: r.order.status, group_name: src.name, action: "updated" });
          } else {
            sc++;
            agg.created++;
            if (r.order) agg.publishedOrders.push({ id: r.order.id, title: r.order.title, county: r.order.county, region: r.order.region, status: r.order.status, group_name: src.name, action: "created" });
          }
        }
        const summary = `Quét ${days} ngày gần nhất: ${scanned} đơn hợp lệ${older ? ` (bỏ ${older} tin >${days} ngày)` : ""} → Đăng trực tiếp: ${sc} | Cập nhật: ${su} | 🛡️ Chặn trùng: ${sd}`;
        src.last_scanned_at = new Date().toISOString();
        src.last_result = summary;
        agg.details.push({ sourceId: src.id, name: src.name, target: src.target, scanned, olderSkipped: older, created: sc, updated: su, duplicatesSkipped: sd, summary });
      }
      saveStore(LS_SOURCES, sources);
      return agg;
    }

    if (p === "/api/zalo-auth/select-groups" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      const conn = getZaloConnDemo(currentUser.id);
      if (!conn.connected) throw new Error("Vui lòng đăng nhập nick Zalo trước khi chọn nhóm.");
      const rawGroups = Array.isArray(body.groups) ? body.groups : [];
      const seen = new Set();
      const normalized = [];
      for (const g of rawGroups) {
        const gid = String(g.group_id || g.target || "").trim();
        const gname = String(g.name || gid).trim();
        if (!gid || seen.has(gid)) continue;
        seen.add(gid);
        normalized.push({
          group_id: gid,
          name: gname,
          default_status: ["open", "pending", "urgent"].includes(g.default_status) ? g.default_status : "open"
        });
      }
      if (normalized.length === 0) throw new Error("Cán bộ tuyển dụng phải chọn ít nhất 1 nhóm Zalo theo dõi.");

      const prevSelectedSet = new Set(conn.selected_group_ids || []);
      for (const s of sources) {
        if (s.officer_id === currentUser.id && s.source_type === "zalo" && !seen.has(s.target)) {
          s.enabled = false;
        }
      }
      const selectedSources = [];
      const newlyAddedSources = [];
      for (const item of normalized) {
        let cur = sources.find(s => s.officer_id === currentUser.id && s.source_type === "zalo" && s.target === item.group_id);
        if (cur) {
          const wasActive = Boolean(cur.enabled && prevSelectedSet.has(item.group_id));
          cur.name = item.name;
          cur.default_status = item.default_status;
          cur.enabled = true;
          selectedSources.push(cur);
          if (!wasActive) newlyAddedSources.push(cur);
        } else {
          const created = {
            id: `src-zalo-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`,
            officer_id: currentUser.id,
            source_type: "zalo",
            name: item.name,
            target: item.group_id,
            file_types: ["text", "image", "word", "pdf"],
            default_status: item.default_status,
            interval_minutes: 30,
            enabled: true,
            ai_dedup: body.ai_dedup !== false,
            last_scanned_at: "",
            last_result: "Đã chọn từ nick Zalo — tự quét mỗi 30 phút",
            created_at: new Date().toISOString()
          };
          sources.unshift(created);
          selectedSources.push(created);
          newlyAddedSources.push(created);
        }
      }
      saveStore(LS_SOURCES, sources);
      const updatedConn = saveZaloConnDemo(currentUser.id, {
        connected: true,
        auto_scan_30m: body.auto_scan_30m !== false,
        ai_dedup: body.ai_dedup !== false,
        selected_group_ids: normalized.map(x => x.group_id)
      });
      const days = Math.max(1, Math.min(30, Number(body.scan_days) || 3));
      const toScan = body.rescan_history ? selectedSources : newlyAddedSources;
      const history_scan = scanZaloGroupsHistoryDemo(toScan, days);
      return {
        ok: true,
        connection: updatedConn,
        selected_groups: selectedSources,
        newly_added_count: newlyAddedSources.length,
        history_scan,
        zalo_setup: getZaloSetupDemo(currentUser)
      };
    }

    if (p === "/api/zalo-connection" && method === "GET") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      return { connection: getZaloConnDemo(currentUser.id), zalo_setup: getZaloSetupDemo(currentUser) };
    }

    if (p === "/api/zalo-connection" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      const cur = getZaloConnDemo(currentUser.id);
      const next = saveZaloConnDemo(currentUser.id, {
        zalo_name: body.zalo_name !== undefined ? String(body.zalo_name).trim() : (cur.zalo_name || currentUser.name),
        zalo_phone: body.zalo_phone !== undefined ? String(body.zalo_phone).trim() : (cur.zalo_phone || currentUser.phone_raw || ""),
        mode: body.mode || cur.mode || "zalo_web_bridge",
        connected: body.connected !== undefined ? Boolean(body.connected) : cur.connected,
        auto_scan_30m: body.auto_scan_30m !== undefined ? Boolean(body.auto_scan_30m) : true,
        ai_dedup: body.ai_dedup !== undefined ? Boolean(body.ai_dedup) : true
      });
      return { ok: true, connection: next, zalo_setup: getZaloSetupDemo(currentUser) };
    }

    if (p === "/api/posting-history" && method === "GET") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      const q = parsedUrl.searchParams.get("q") || "";
      const group = parsedUrl.searchParams.get("group") || "";
      const status = parsedUrl.searchParams.get("status") || "all";

      const offMap = Object.fromEntries(users.map(u => [u.id, formatOfficer(u)]));
      const visibleOrders = currentUser.role === "admin" ? orders : orders.filter(o => o.officer_id === currentUser.id || o.source === "agent_zalo");
      const orderMap = Object.fromEntries(orders.map(o => [o.id, o]));
      const items = [];
      const seen = new Set();

      for (const o of visibleOrders) {
        seen.add(o.id);
        const off = offMap[o.officer_id];
        items.push({
          entry_id: `ord-${o.id}`,
          order_id: o.id,
          title: o.title,
          company_name: o.company_name || "",
          region: o.region,
          county: o.county,
          base_salary_ntd: o.base_salary_ntd,
          status: o.status,
          source: o.source,
          source_group_name: o.source_group_name || (o.source === "agent_zalo" ? o.source_ref : "Đăng trực tiếp trên Web"),
          source_group_id: o.source_group_id || "",
          source_sender_name: o.source_sender_name || (off ? off.name : ""),
          source_sender_zalo: o.source_sender_zalo || "",
          source_ref: o.source_ref || "",
          officer_name: off ? off.name : "",
          message: `Đơn ${o.id} • ${o.county} (${o.region})`,
          created_at: o.created_at || new Date().toISOString()
        });
      }

      for (const l of logs) {
        if (l.status === "skipped_duplicate" || !seen.has(l.order_id)) {
          const ref = orderMap[l.order_id];
          items.push({
            entry_id: `log-${l.id}`,
            order_id: l.order_id || "",
            title: ref ? ref.title : l.message,
            company_name: ref ? ref.company_name : "",
            region: ref ? ref.region : "",
            county: ref ? ref.county : "",
            base_salary_ntd: ref ? ref.base_salary_ntd : 0,
            status: l.status,
            source: l.agent_type,
            source_group_name: l.source_group_name || l.source_ref || "",
            source_group_id: "",
            source_sender_name: l.source_sender_name || "",
            source_sender_zalo: "",
            source_ref: l.source_ref || "",
            officer_name: ref && offMap[ref.officer_id] ? offMap[ref.officer_id].name : "",
            message: l.message,
            created_at: l.created_at
          });
        }
      }

      items.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      let filtered = items;
      if (status && status !== "all") filtered = filtered.filter(it => it.status === status);
      if (group && group !== "all") {
        const ng = normVi(group);
        filtered = filtered.filter(it => normVi(`${it.source_group_name} ${it.source_group_id} ${it.source_ref}`).includes(ng));
      }
      if (q && q.trim()) {
        const nq = normVi(q.trim());
        filtered = filtered.filter(it =>
          normVi(`${it.order_id} ${it.title} ${it.company_name} ${it.county} ${it.source_group_name} ${it.source_sender_name} ${it.source_sender_zalo} ${it.source_ref} ${it.message}`).includes(nq)
        );
      }
      return { count: filtered.length, history: filtered };
    }

    if (p === "/api/watch-sources" && method === "GET") {
      const visible = currentUser && currentUser.role !== "admin"
        ? sources.filter(s => s.officer_id === currentUser.id)
        : sources;
      return { sources: visible, scanner: { intervalMinutes: 30, running: false, lastRunAt: scanMeta.lastRunAt, nextRunAt: scanMeta.nextRunAt } };
    }

    if (p === "/api/watch-sources" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      if (!body.target || !String(body.target).trim()) throw new Error("Vui lòng nhập tên thư mục hoặc nhóm Zalo.");
      const isZalo = body.source_type === "zalo";
      const created = {
        id: `src-${isZalo ? "zalo" : "folder"}-${Date.now().toString(36)}`,
        officer_id: currentUser.id,
        source_type: isZalo ? "zalo" : "folder",
        name: String(body.name || body.target).trim(),
        target: String(body.target).trim(),
        file_types: Array.isArray(body.file_types) && body.file_types.length ? body.file_types : ["word", "pdf", "image", "txt"],
        default_status: body.default_status || "open",
        interval_minutes: Math.max(5, Number(body.interval_minutes) || 30),
        enabled: true,
        ai_dedup: body.ai_dedup !== false,
        last_scanned_at: "",
        last_result: "Đã lưu — tự động quét mỗi 30 phút",
        created_at: new Date().toISOString()
      };
      sources.unshift(created);
      saveStore(LS_SOURCES, sources);
      let history_scan = null;
      if (isZalo) {
        syncOfficerSelectedIdsDemo(currentUser.id);
        const days = Math.max(1, Math.min(30, Number(body.scan_days) || 3));
        history_scan = scanZaloGroupsHistoryDemo([created], days);
      }
      return { source: created, history_scan, zalo_setup: getZaloSetupDemo(currentUser) };
    }

    if (p === "/api/watch-sources/scan" && method === "POST") {
      if (!currentUser) throw new Error("Vui lòng đăng nhập cán bộ.");
      assertOfficerZaloReadyDemo(currentUser);
      const visible = currentUser.role === "admin" ? sources : sources.filter(s => s.officer_id === currentUser.id);
      const targets = (body.source_id ? visible.filter(s => s.id === body.source_id) : visible).filter(s => s.enabled);

      const DEMO_INCOMING = [
        {
          type: "folder",
          file: "MS0053_HangDieu_DaiNam_BanCu.pdf",
          sender: "File PDF cũ trên máy",
          text: "MS 0053 – ĐẦY ĐỦ GIẤY TỜ , ĐÓNG VISA LUÔN\nCÔNG TY : HẰNG DIỆU (恒耀工業股份有限公司)\nĐịa điểm: KHU NHÂN ĐỨC , ĐÀI NAM ( 台南市仁德區)\nSố Lượng: 5 NAM\nTuổi: 20-35 tuổi , chiều cao: 165 cm trở lên\nNội dung công việc: Sản xuất các loại ốc vít, thao tác máy, đóng gói\nLương cơ bản: 30.900 Đài tệ/ tháng + TĂNG CA 3-4 H"
        },
        {
          type: "folder",
          file: "MS0126_ThienPhu_DienTu_DaoVien.docx",
          sender: "File Word mới (Đào Viên)",
          text: "MS 0126 – ĐƠN MỚI CẬP NHẬT BAY NHANH\nCÔNG TY : THIÊN PHÚ ĐIỆN TỬ (天富電子科技)\nĐịa điểm: KHU QUY SƠN, ĐÀO VIÊN, ĐÀI BẮC (桃園市龜山區)\nSố Lượng: 12 NAM / NỮ (nhận cặp vợ chồng)\nTuổi: 19-38 tuổi, chiều cao: 155 cm trở lên, nhận thấp bé, lấy hình xăm kín\nNội dung công việc: Lắp ráp linh kiện điện tử phòng sạch điều hòa, kiểm tra bo mạch và đóng gói\nLương cơ bản: 29.500 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày\nPhí ăn ở: 2.500 đài tệ/tháng (bao 2 bữa) • Phí thấp ưu đãi\nHình thức tuyển dụng: Tuyển Form + PV Line"
        },
        {
          type: "zalo",
          file: "Tin nhắn nhóm Zalo (trùng đơn cũ)",
          sender: "CTV Hoàng Nam",
          senderZalo: "0945112233",
          text: "MS 0053 – ĐẦY ĐỦ GIẤY TỜ , ĐÓNG VISA LUÔN\nCÔNG TY : HẰNG DIỆU (恒耀工業股份有限公司)\nĐịa điểm: KHU NHÂN ĐỨC , ĐÀI NAM\nSố Lượng: 5 NAM\nLương cơ bản: 30.900 Đài tệ/ tháng + TĂNG CA 3-4 H"
        },
        {
          type: "zalo",
          file: "Tin nhắn đơn mới trên nhóm Zalo",
          sender: "Chị Hạnh (Đối tác Đài Trung)",
          senderZalo: "0978223344",
          text: "MS 0128 – NHÓM ZALO ĐƠN MỚI PHÍ THẤP\nCÔNG TY : PHÚC THỊNH CƠ KHÍ CNC (福盛精密)\nĐịa điểm: KHU ĐẠI LÝ, TP. ĐÀI TRUNG (台中市大里區)\nSố Lượng: 8 NAM\nTuổi: 20-40 tuổi, chiều cao: 160 cm trở lên, lấy hình xăm, không yêu cầu kinh nghiệm\nNội dung công việc: Vận hành máy phay tiện CNC linh kiện ô tô, kiểm tra sản phẩm\nLương cơ bản: 30.200 Đài tệ/ tháng + TĂNG CA 3-4 H/ngày\nPhí ăn ở: 2.500 đài tệ/tháng • Phí thấp, bay nhanh\nHình thức tuyển dụng: Tuyển Form lấy nhanh"
        }
      ];

      const report = { startedAt: new Date().toISOString(), scannedSources: targets.length, scannedItems: 0, created: 0, updated: 0, duplicatesSkipped: 0, details: [] };

      if (Array.isArray(body.items) && body.items.length > 0) {
        const src = targets[0] || visible[0];
        for (const it of body.items) {
          report.scannedItems++;
          const r = ingestOneInDemo({
            rawText: it.text,
            source: src?.source_type === "zalo" ? "agent_zalo" : "agent_local",
            sourceRef: `${src?.name || "Thư mục máy tính"}/${it.fileName || "file"}`,
            sourceGroupName: src?.name || "Thư mục máy tính",
            sourceGroupId: src?.target || "",
            sourceSenderName: it.sender || currentUser.name,
            status: src?.default_status || "open",
            officerId: src?.officer_id || currentUser.id,
            skipDedup: src ? !src.ai_dedup : false
          });
          if (r.duplicate) report.duplicatesSkipped++;
          else if (r.updated) report.updated++;
          else report.created++;
        }
        if (src) {
          src.last_scanned_at = new Date().toISOString();
          src.last_result = `Quét ${report.scannedItems} file thật → Mới: ${report.created} | Cập nhật: ${report.updated} | 🛡️ Chặn trùng: ${report.duplicatesSkipped}`;
        }
      } else {
        for (const src of targets) {
          const matchingSamples = DEMO_INCOMING.filter(d => d.type === src.source_type);
          let sc = 0, su = 0, sd = 0;
          for (const sample of matchingSamples) {
            report.scannedItems++;
            const r = ingestOneInDemo({
              rawText: sample.text,
              source: src.source_type === "zalo" ? "agent_zalo" : "agent_local",
              sourceRef: `${src.source_type === "zalo" ? "Zalo:" : ""}${src.name}/${sample.file}`,
              sourceGroupName: src.name,
              sourceGroupId: src.target,
              sourceSenderName: sample.sender || currentUser.name,
              sourceSenderZalo: sample.senderZalo || "",
              status: src.default_status || (src.source_type === "zalo" ? "pending" : "open"),
              officerId: src.officer_id || currentUser.id,
              skipDedup: !src.ai_dedup
            });
            if (r.duplicate) { sd++; report.duplicatesSkipped++; }
            else if (r.updated) { su++; report.updated++; }
            else { sc++; report.created++; }
          }
          src.last_scanned_at = new Date().toISOString();
          src.last_result = `Quét ${matchingSamples.length} mục → Mới: ${sc} | Cập nhật: ${su} | 🛡️ Chặn trùng: ${sd}`;
          report.details.push({ sourceId: src.id, name: src.name, type: src.source_type, summary: src.last_result });
        }
      }

      saveStore(LS_SOURCES, sources);
      scanMeta.lastRunAt = new Date().toISOString();
      scanMeta.nextRunAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      saveStore(LS_SCAN_META, scanMeta);
      return { ok: true, report, scanner: { intervalMinutes: 30, running: false, lastRunAt: scanMeta.lastRunAt, nextRunAt: scanMeta.nextRunAt } };
    }

    if (p.startsWith("/api/watch-sources/") && method === "PATCH") {
      const id = decodeURIComponent(p.replace("/api/watch-sources/", ""));
      const s = sources.find(x => x.id === id);
      if (!s) throw new Error("Không tìm thấy nguồn theo dõi");
      Object.assign(s, body);
      saveStore(LS_SOURCES, sources);
      if (s.source_type === "zalo" && currentUser) syncOfficerSelectedIdsDemo(s.officer_id);
      return { source: s, zalo_setup: currentUser ? getZaloSetupDemo(currentUser) : null };
    }

    if (p.startsWith("/api/watch-sources/") && method === "DELETE") {
      const id = decodeURIComponent(p.replace("/api/watch-sources/", ""));
      const cur = sources.find(x => x.id === id);
      const next = sources.filter(x => x.id !== id);
      sources.length = 0;
      sources.push(...next);
      saveStore(LS_SOURCES, sources);
      if (cur && cur.source_type === "zalo" && currentUser) syncOfficerSelectedIdsDemo(cur.officer_id);
      return { deleted: true, id, zalo_setup: currentUser ? getZaloSetupDemo(currentUser) : null };
    }

    if (p.startsWith("/api/orders/") && method === "GET") {
      const id = decodeURIComponent(p.replace("/api/orders/", ""));
      const o = filterOrdersList(orders, users, { includePending: "true" }).find(x => x.id === id);
      if (!o) throw new Error("Không tìm thấy đơn hàng");
      if (!currentUser) {
        const { source_group_name, source_group_id, source_sender_name, source_sender_zalo, ...pub } = o;
        return { order: pub };
      }
      return { order: o };
    }
    if (p.startsWith("/api/orders/") && method === "PATCH") {
      const id = decodeURIComponent(p.replace("/api/orders/", ""));
      const o = orders.find(x => x.id === id);
      if (!o) throw new Error("Không tìm thấy đơn hàng");
      Object.assign(o, body);
      if (o.status === "closed") o.remaining_slots = 0;
      saveStore(LS_ORDERS, orders);
      return { order: o };
    }
    if (p.startsWith("/api/orders/") && method === "DELETE") {
      const id = decodeURIComponent(p.replace("/api/orders/", ""));
      const next = orders.filter(x => x.id !== id);
      saveStore(LS_ORDERS, next);
      return { deleted: true, id };
    }
    if (p === "/api/ingest-logs" && method === "GET") {
      return { logs };
    }
    if (p === "/api/chat" && method === "POST") {
      return handleStaticChat(body.message || "", orders, users);
    }
    throw new Error("Endpoint không tồn tại: " + p);
  };
})();
