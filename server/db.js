const fs = require("fs");
const path = require("path");
const os = require("os");
const initSqlJs = require("sql.js");
const { hashPassword, maskPhone } = require("./auth");

const TAIWAN_REGIONS = {
  "Đài Bắc": ["TP. Đài Bắc", "Tân Bắc", "Đào Viên", "Tân Trúc", "Cơ Long", "Nghi Lan", "Miêu Lật"],
  "Đài Trung": ["TP. Đài Trung", "Chương Hóa", "Nam Đầu", "Vân Lâm"],
  "Đài Nam": ["TP. Đài Nam", "TP. Cao Hùng", "Gia Nghĩa", "Bình Đông"],
  "Đông Đài Loan": ["Hoa Liên", "Đài Đông", "Bành Hồ"]
};

const INDUSTRIES = [
  "Công xưởng",
  "Điện tử",
  "CNC",
  "Xây dựng",
  "Dệt may",
  "Nông nghiệp",
  "Chăn nuôi",
  "Nấu ăn",
  "Hộ lý",
  "Giúp việc gia đình"
];

let dbInstance = null;
let dbFilePath = null;

function resolveDbPath() {
  if (process.env.DB_PATH) return path.resolve(process.env.DB_PATH);
  if (process.env.VERCEL) return path.join(os.tmpdir(), "taiwanwork.sqlite");
  return path.join(__dirname, "data", "taiwanwork.sqlite");
}

function normalizeVi(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function persistDb() {
  if (!dbInstance || !dbFilePath) return;
  const dir = path.dirname(dbFilePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const data = dbInstance.export();
  fs.writeFileSync(dbFilePath, Buffer.from(data));
}

function allRows(sql, params = []) {
  const stmt = dbInstance.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function oneRow(sql, params = []) {
  const rows = allRows(sql, params);
  return rows[0] || null;
}

function runSql(sql, params = []) {
  const stmt = dbInstance.prepare(sql);
  stmt.bind(params);
  stmt.step();
  stmt.free();
  persistDb();
}

async function initDb() {
  if (dbInstance) return dbInstance;
  const SQL = await initSqlJs();
  dbFilePath = resolveDbPath();

  if (fs.existsSync(dbFilePath)) {
    const fileBuf = fs.readFileSync(dbFilePath);
    dbInstance = new SQL.Database(fileBuf);
  } else {
    dbInstance = new SQL.Database();
  }

  dbInstance.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'officer',
      name TEXT NOT NULL,
      title TEXT DEFAULT 'Cán bộ tuyển dụng Đài Loan',
      phone TEXT NOT NULL,
      zalo_url TEXT NOT NULL,
      facebook_url TEXT DEFAULT '',
      regions_json TEXT DEFAULT '[]',
      avatar_url TEXT DEFAULT '',
      avatar_color TEXT DEFAULT '#0d434e',
      bio TEXT DEFAULT '',
      working_hours TEXT DEFAULT '08:00 – 21:30 (T2 – CN)',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      company_name TEXT DEFAULT '',
      title TEXT NOT NULL,
      region TEXT NOT NULL,
      county TEXT NOT NULL,
      location_detail TEXT DEFAULT '',
      industry TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      gender TEXT NOT NULL DEFAULT 'Nam / Nữ',
      total_slots INTEGER NOT NULL DEFAULT 10,
      remaining_slots INTEGER NOT NULL DEFAULT 10,
      age_min INTEGER NOT NULL DEFAULT 20,
      age_max INTEGER NOT NULL DEFAULT 40,
      height_male INTEGER,
      height_female INTEGER,
      weight_male INTEGER,
      weight_female INTEGER,
      weight_note TEXT DEFAULT '',
      accepts_tattoo INTEGER NOT NULL DEFAULT 0,
      tattoo_note TEXT DEFAULT '',
      accepts_short INTEGER NOT NULL DEFAULT 0,
      short_note TEXT DEFAULT '',
      couple_friendly INTEGER NOT NULL DEFAULT 0,
      accepts_returnee INTEGER NOT NULL DEFAULT 1,
      experience_required INTEGER NOT NULL DEFAULT 0,
      experience_note TEXT DEFAULT 'Không yêu cầu kinh nghiệm',
      base_salary_ntd INTEGER NOT NULL DEFAULT 28590,
      total_income_min_ntd INTEGER NOT NULL DEFAULT 36000,
      total_income_max_ntd INTEGER NOT NULL DEFAULT 44000,
      overtime_hours INTEGER NOT NULL DEFAULT 65,
      overtime_text TEXT DEFAULT '',
      exit_fee_text TEXT DEFAULT 'Theo quy định Bộ LĐTBXH (tư vấn minh bạch qua Zalo)',
      housing_benefit TEXT DEFAULT '',
      interview_type TEXT DEFAULT 'Form + PV Line',
      fast_visa_tag TEXT DEFAULT '',
      requirements_json TEXT DEFAULT '[]',
      summary TEXT DEFAULT '',
      officer_id TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'web',
      source_ref TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ingest_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_type TEXT NOT NULL,
      source_ref TEXT DEFAULT '',
      order_id TEXT DEFAULT '',
      status TEXT NOT NULL,
      message TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS watch_sources (
      id TEXT PRIMARY KEY,
      officer_id TEXT NOT NULL,
      source_type TEXT NOT NULL,
      name TEXT NOT NULL,
      target TEXT NOT NULL,
      file_types_json TEXT DEFAULT '["word","pdf","image","txt"]',
      default_status TEXT NOT NULL DEFAULT 'open',
      interval_minutes INTEGER NOT NULL DEFAULT 30,
      enabled INTEGER NOT NULL DEFAULT 1,
      ai_dedup INTEGER NOT NULL DEFAULT 1,
      last_scanned_at TEXT DEFAULT '',
      last_result TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS zalo_connections (
      officer_id TEXT PRIMARY KEY,
      zalo_name TEXT DEFAULT '',
      zalo_phone TEXT DEFAULT '',
      zalo_uid TEXT DEFAULT '',
      login_method TEXT DEFAULT '',
      session_token TEXT DEFAULT '',
      logged_in_at TEXT DEFAULT '',
      selected_group_ids_json TEXT DEFAULT '[]',
      mode TEXT DEFAULT 'zalo_web_bridge',
      connected INTEGER NOT NULL DEFAULT 0,
      auto_scan_30m INTEGER NOT NULL DEFAULT 1,
      ai_dedup INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS officer_applications (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      zalo_name TEXT DEFAULT '',
      email TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      title TEXT DEFAULT 'Cán bộ tuyển dụng Đài Loan',
      facebook_url TEXT DEFAULT '',
      regions_json TEXT DEFAULT '[]',
      bio TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      reject_reason TEXT DEFAULT '',
      reviewed_by TEXT DEFAULT '',
      reviewed_at TEXT DEFAULT '',
      created_user_id TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  // Safe schema migrations for existing SQLite files
  [
    "ALTER TABLE orders ADD COLUMN source_group_name TEXT DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN source_group_id TEXT DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN source_sender_name TEXT DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN source_sender_zalo TEXT DEFAULT ''",
    "ALTER TABLE ingest_logs ADD COLUMN source_group_name TEXT DEFAULT ''",
    "ALTER TABLE ingest_logs ADD COLUMN source_sender_name TEXT DEFAULT ''",
    "ALTER TABLE zalo_connections ADD COLUMN zalo_uid TEXT DEFAULT ''",
    "ALTER TABLE zalo_connections ADD COLUMN login_method TEXT DEFAULT ''",
    "ALTER TABLE zalo_connections ADD COLUMN session_token TEXT DEFAULT ''",
    "ALTER TABLE zalo_connections ADD COLUMN logged_in_at TEXT DEFAULT ''",
    "ALTER TABLE zalo_connections ADD COLUMN selected_group_ids_json TEXT DEFAULT '[]'"
  ].forEach(sql => { try { dbInstance.run(sql); } catch {} });

  const userCount = oneRow("SELECT COUNT(*) AS c FROM users");
  if (!userCount || userCount.c === 0) {
    seedInitialData();
  } else {
    // Migrate default admin account to configured phone/password if still on legacy seed
    const existingAdmin = oneRow("SELECT id, phone FROM users WHERE id = 'admin-1'");
    if (existingAdmin && existingAdmin.phone === "0988001122") {
      const adminPhone = "0968267813";
      const adminPass = process.env.DEFAULT_ADMIN_PASSWORD || "Dailoan@123";
      dbInstance.run(
        "UPDATE users SET phone = ?, zalo_url = ?, password_hash = ? WHERE id = 'admin-1'",
        [adminPhone, `https://zalo.me/${adminPhone}`, hashPassword(adminPass)]
      );
    }
  }
  const srcCount = oneRow("SELECT COUNT(*) AS c FROM watch_sources");
  if (!srcCount || srcCount.c === 0) {
    seedWatchSources();
  }
  const appCount = oneRow("SELECT COUNT(*) AS c FROM officer_applications");
  if (!appCount || appCount.c === 0) {
    seedOfficerApplications();
  }
  persistDb();
  return dbInstance;
}

function seedInitialData() {
  const now = new Date().toISOString();
  const seedUsers = [
    {
      id: "admin-1",
      email: "admin@taiwanwork.vn",
      password: process.env.DEFAULT_ADMIN_PASSWORD || "Dailoan@123",
      role: "admin",
      name: "Quản trị viên Hệ thống",
      title: "Giám đốc Điều hành & Kiểm duyệt Đơn hàng",
      phone: "0968267813",
      zalo_url: "https://zalo.me/0968267813",
      facebook_url: "https://facebook.com/taiwanwork.vn",
      regions: ["Đài Bắc", "Đài Trung", "Đài Nam", "Đông Đài Loan"],
      avatar_color: "#072930",
      bio: "Điều phối tổng hệ thống đơn hàng Đài Loan, kiểm duyệt đơn từ Agent tự động và hỗ trợ đại lý/CTV toàn quốc.",
      working_hours: "07:30 – 22:00 (T2 – CN)"
    },
    {
      id: "off-hung",
      email: "hung@taiwanwork.vn",
      password: process.env.DEFAULT_OFFICER_PASSWORD || "Canbo@123",
      role: "officer",
      name: "Nguyễn Văn Hùng",
      title: "Trưởng nhóm Đơn Công Xưởng & CNC Đài Bắc",
      phone: "0985412668",
      zalo_url: "https://zalo.me/0985412668",
      facebook_url: "https://facebook.com/hung.xkld.dailoan",
      regions: ["Đài Bắc"],
      avatar_color: "#0d434e",
      bio: "9 năm kinh nghiệm phụ trách đơn Đào Viên, Tân Bắc, Tân Trúc. Chuyên đơn CNC, điện tử, nhận xăm và đi về rồi.",
      working_hours: "07:30 – 22:00 (T2 – CN)"
    },
    {
      id: "off-maianh",
      email: "maianh@taiwanwork.vn",
      password: process.env.DEFAULT_OFFICER_PASSWORD || "Canbo@123",
      role: "officer",
      name: "Lê Thị Mai Anh",
      title: "Chuyên viên Khu vực Đài Trung & Đơn Cặp VC",
      phone: "0973628119",
      zalo_url: "https://zalo.me/0973628119",
      facebook_url: "https://facebook.com/maianh.xkld.daitrung",
      regions: ["Đài Trung"],
      avatar_color: "#0f766e",
      bio: "7 năm phụ trách TP. Đài Trung, Chương Hóa, Nam Đầu, Vân Lâm. Chuyên đơn công xưởng phổ thông, dệt may, nông nghiệp & cặp vợ chồng.",
      working_hours: "08:00 – 21:30 (T2 – CN)"
    },
    {
      id: "off-quocbao",
      email: "quocbao@taiwanwork.vn",
      password: process.env.DEFAULT_OFFICER_PASSWORD || "Canbo@123",
      role: "officer",
      name: "Trần Quốc Bảo",
      title: "Phụ trách Đài Nam, Cao Hùng & Đơn Xây Dựng",
      phone: "0918745332",
      zalo_url: "https://zalo.me/0918745332",
      facebook_url: "https://facebook.com/quocbao.xkld.dainam",
      regions: ["Đài Nam", "Đông Đài Loan"],
      avatar_color: "#b45309",
      bio: "8 năm điều phối đơn Đài Nam, Cao Hùng, Bình Đông, Gia Nghĩa. Chuyên đơn đóng Visa luôn, cơ khí ốc vít và xây dựng lương cao.",
      working_hours: "08:00 – 21:30 (T2 – CN)"
    },
    {
      id: "off-thanhthao",
      email: "thanhthao@taiwanwork.vn",
      password: process.env.DEFAULT_OFFICER_PASSWORD || "Canbo@123",
      role: "officer",
      name: "Đỗ Thanh Thảo",
      title: "Chuyên trách Hộ Lý & Giúp Việc Gia Đình",
      phone: "0964829551",
      zalo_url: "https://zalo.me/0964829551",
      facebook_url: "https://facebook.com/thanhthao.holy.dailoan",
      regions: ["Đài Bắc", "Đài Trung", "Đài Nam"],
      avatar_color: "#9f1239",
      bio: "6 năm chuyên đơn Hộ lý viện dưỡng lão & Giúp việc gia đình toàn Đài Loan, hỗ trợ đào tạo tiếng Trung cấp tốc.",
      working_hours: "08:00 – 22:00 (T2 – CN)"
    }
  ];

  for (const u of seedUsers) {
    dbInstance.run(
      `INSERT INTO users (id, email, password_hash, role, name, title, phone, zalo_url, facebook_url, regions_json, avatar_url, avatar_color, bio, working_hours, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)`,
      [
        u.id,
        u.email,
        hashPassword(u.password),
        u.role,
        u.name,
        u.title,
        u.phone,
        u.zalo_url,
        u.facebook_url,
        JSON.stringify(u.regions),
        u.avatar_color,
        u.bio,
        u.working_hours,
        now
      ]
    );
  }

  const seedOrders = [
    {
      id: "MS 0053",
      company_name: "HẰNG DIỆU (恒耀工業股份有限公司)",
      title: "Công ty Hằng Diệu (恒耀工業股份有限公司) — Sản xuất ốc vít, thao tác máy & đóng gói",
      region: "Đài Nam",
      county: "TP. Đài Nam",
      location_detail: "Khu Nhân Đức, Đài Nam (台南市仁德區)",
      industry: "Công xưởng",
      status: "urgent",
      gender: "Nam",
      total_slots: 5,
      remaining_slots: 5,
      age_min: 20,
      age_max: 35,
      height_male: 165,
      height_female: null,
      weight_male: null,
      weight_female: null,
      weight_note: "Tương đối",
      accepts_tattoo: 0,
      tattoo_note: "Không nhận hình xăm lộ",
      accepts_short: 0,
      short_note: "Nam từ 165cm trở lên, cân nặng tương đối",
      couple_friendly: 0,
      accepts_returnee: 1,
      experience_required: 0,
      experience_note: "Không yêu cầu kinh nghiệm, có đào tạo thao tác máy",
      base_salary_ntd: 30900,
      total_income_min_ntd: 45000,
      total_income_max_ntd: 52000,
      overtime_hours: 85,
      overtime_text: "Hiện tăng ca 3 – 4 giờ/ngày (~75 – 95h/tháng) • Xưởng có nhiều người Việt",
      exit_fee_text: "Phí công khai theo quy định, hỗ trợ hồ sơ trọn gói (đóng Visa luôn)",
      housing_benefit: "Phí ăn ở 2.500 Đài tệ/tháng (Cung cấp 3 bữa) • Có xe công ty đưa đón đi làm",
      interview_type: "Form + PV Line",
      fast_visa_tag: "Đầy đủ giấy tờ, đóng Visa luôn",
      requirements: [
        "Không cận thị, có thể lực tốt, chăm chỉ, chịu khó, nhanh nhẹn, phối hợp tốt",
        "Nam 20 – 35 tuổi, chiều cao 165 cm trở lên, cân nặng tương đối",
        "Đầy đủ giấy tờ, đóng Visa luôn"
      ],
      summary: "Sản xuất các loại ốc vít (cung cấp cho ngành hàng không, điện tử, cơ khí): lên xuống nguyên liệu, thao tác máy, kiểm tra sản phẩm, đóng gói và các công việc khác theo sắp xếp của chủ.",
      officer_id: "off-quocbao",
      source: "web",
      source_ref: "seed"
    },
    {
      id: "TW-DT-2603",
      company_name: "THỰC PHẨM ĐẠI PHÁT (大發食品)",
      title: "Công xưởng Thực phẩm Đại Phát — Đóng gói bánh kẹo & chế biến suất ăn",
      region: "Đài Trung",
      county: "TP. Đài Trung",
      location_detail: "Khu Đại Lý, TP. Đài Trung (台中市大里區)",
      industry: "Công xưởng",
      status: "open",
      gender: "Nam / Nữ",
      total_slots: 20,
      remaining_slots: 9,
      age_min: 19,
      age_max: 42,
      height_male: 156,
      height_female: 147,
      weight_male: 46,
      weight_female: 40,
      weight_note: "",
      accepts_tattoo: 1,
      tattoo_note: "Nhận hình xăm kín",
      accepts_short: 1,
      short_note: "Nhận thấp bé (Nam 156cm+, Nữ 147cm+)",
      couple_friendly: 1,
      accepts_returnee: 1,
      experience_required: 0,
      experience_note: "Lao động phổ thông, KHÔNG yêu cầu kinh nghiệm",
      base_salary_ntd: 28590,
      total_income_min_ntd: 37000,
      total_income_max_ntd: 44000,
      overtime_hours: 65,
      overtime_text: "Tăng ca 55 – 75 giờ/tháng, mùa lễ Tết lên 90h",
      exit_fee_text: "Chi phí công xưởng tiêu chuẩn, minh bạch không phí ẩn",
      housing_benefit: "Trừ ăn ở 2.500 NT$/tháng, bao ăn 2 bữa tại xưởng",
      interview_type: "Tuyển Form lấy nhanh",
      fast_visa_tag: "",
      requirements: [
        "Lao động phổ thông, không yêu cầu kinh nghiệm, nhận Nam/Nữ 19 – 42 tuổi",
        "Nhận cặp vợ chồng, lấy hình xăm kín, nhận thấp bé"
      ],
      summary: "Đóng gói bánh ngọt, mì tươi và đồ ăn siêu thị tại TP. Đài Trung. Xưởng sạch sẽ, chủ thân thiện, trả lương đúng hạn ngày 5 hàng tháng.",
      officer_id: "off-maianh",
      source: "web",
      source_ref: "seed"
    },
    {
      id: "TW-DT-2604",
      company_name: "DỆT MAY KIM LONG (金龍紡織)",
      title: "Nhà máy Dệt May Kim Long — Đứng máy dệt tự động & đóng cuộn vải",
      region: "Đài Trung",
      county: "Chương Hóa",
      location_detail: "Huyện Chương Hóa, Đài Trung (彰化縣)",
      industry: "Dệt may",
      status: "open",
      gender: "Nam / Nữ",
      total_slots: 18,
      remaining_slots: 8,
      age_min: 20,
      age_max: 45,
      height_male: 155,
      height_female: 146,
      weight_male: 45,
      weight_female: 39,
      weight_note: "",
      accepts_tattoo: 1,
      tattoo_note: "Lấy hình xăm tự do (không ở mặt)",
      accepts_short: 1,
      short_note: "Nhận thấp bé thoải mái",
      couple_friendly: 1,
      accepts_returnee: 1,
      experience_required: 0,
      experience_note: "Không yêu cầu kinh nghiệm, đào tạo từ đầu",
      base_salary_ntd: 28590,
      total_income_min_ntd: 38500,
      total_income_max_ntd: 45500,
      overtime_hours: 72,
      overtime_text: "Tăng ca 65 – 80 giờ/tháng + phụ cấp ca đêm",
      exit_fee_text: "Phí thấp, hỗ trợ hồ sơ cho cặp vợ chồng",
      housing_benefit: "Ký túc xá ngay trong xưởng, trừ 2.000 NT$/tháng",
      interview_type: "Gửi Form + Video giới thiệu",
      fast_visa_tag: "",
      requirements: [
        "Không yêu cầu kinh nghiệm, nhận tuổi cao đến 45",
        "Lấy hình xăm, nhận thấp bé, nhận cặp vợ chồng & đi về rồi"
      ],
      summary: "Vận hành máy dệt tự động, nối sợi, kiểm lỗi và đóng gói cuộn vải thể thao xuất khẩu tại Chương Hóa (Đài Trung).",
      officer_id: "off-maianh",
      source: "web",
      source_ref: "seed"
    },
    {
      id: "TW-DT-2606",
      company_name: "NÔNG TRẠI XANH VÂN LÂM",
      title: "Nông trại Nông nghiệp Công nghệ cao — Trồng rau & hoa lan nhà kính",
      region: "Đài Trung",
      county: "Vân Lâm",
      location_detail: "Huyện Vân Lâm, Đài Trung (雲林縣)",
      industry: "Nông nghiệp",
      status: "open",
      gender: "Nam / Nữ",
      total_slots: 14,
      remaining_slots: 7,
      age_min: 20,
      age_max: 48,
      height_male: 155,
      height_female: 145,
      weight_male: 45,
      weight_female: 39,
      weight_note: "",
      accepts_tattoo: 1,
      tattoo_note: "Nhận hình xăm thoải mái",
      accepts_short: 1,
      short_note: "Nhận thấp bé, không yêu cầu ngoại hình",
      couple_friendly: 1,
      accepts_returnee: 1,
      experience_required: 0,
      experience_note: "Không yêu cầu kinh nghiệm, ưu tiên chăm chỉ",
      base_salary_ntd: 28590,
      total_income_min_ntd: 36000,
      total_income_max_ntd: 42000,
      overtime_hours: 55,
      overtime_text: "Tăng ca 45 – 65 giờ/tháng + thưởng thu hoạch",
      exit_fee_text: "Chi phí nông nghiệp ưu đãi, bay nhanh",
      housing_benefit: "Chủ bao chỗ ở sạch sẽ (có phòng riêng cho cặp VC) & miễn phí rau củ",
      interview_type: "Phỏng vấn Line thân thiện",
      fast_visa_tag: "",
      requirements: [
        "Chăm sóc, thu hoạch rau sạch và hoa lan trong nhà kính mát mẻ",
        "Không cần kinh nghiệm, nhận cặp VC, lấy hình xăm, thấp bé, tuổi đến 48"
      ],
      summary: "Hợp tác xã nông nghiệp hiện đại tại huyện Vân Lâm (Đài Trung). Nhà kính tự động phun sương, chi phí sinh hoạt thấp.",
      officer_id: "off-maianh",
      source: "web",
      source_ref: "seed"
    },
    {
      id: "TW-DB-2601",
      company_name: "CƠ KHÍ CNC VẠN ĐẠT (萬達精密)",
      title: "Công xưởng CNC Vạn Đạt — Vận hành máy phay, tiện CNC chính xác",
      region: "Đài Bắc",
      county: "Đào Viên",
      location_detail: "KCN Quan Âm, Đào Viên, Đài Bắc (桃園市觀音區)",
      industry: "CNC",
      status: "urgent",
      gender: "Nam",
      total_slots: 12,
      remaining_slots: 4,
      age_min: 20,
      age_max: 38,
      height_male: 156,
      height_female: null,
      weight_male: 48,
      weight_female: null,
      weight_note: "",
      accepts_tattoo: 1,
      tattoo_note: "Nhận hình xăm kín & cánh tay gọn",
      accepts_short: 1,
      short_note: "Nhận Nam thấp bé từ 156cm, 48kg",
      couple_friendly: 0,
      accepts_returnee: 1,
      experience_required: 0,
      experience_note: "Không yêu cầu kinh nghiệm CNC, có kỹ sư đào tạo",
      base_salary_ntd: 28590,
      total_income_min_ntd: 42000,
      total_income_max_ntd: 50000,
      overtime_hours: 85,
      overtime_text: "Tăng ca 70 – 100 giờ/tháng cực đều",
      exit_fee_text: "Phí công xưởng chuẩn, hỗ trợ vay ngân hàng chính sách",
      housing_benefit: "Trừ ăn ở 2.500 NT$/tháng, chủ bao bữa trưa & bữa tăng ca",
      interview_type: "Phỏng vấn Line trực tiếp",
      fast_visa_tag: "Bay nhanh",
      requirements: [
        "Nam 20 – 38 tuổi, không cần kinh nghiệm, chịu khó học thao tác máy CNC",
        "Lấy hình xăm, nhận thấp bé, nhận đi Đài Loan về rồi"
      ],
      summary: "Nhà máy gia công cơ khí chính xác tại Đào Viên, điều hòa mát mẻ, đã có 35 lao động Việt Nam làm việc ổn định.",
      officer_id: "off-hung",
      source: "web",
      source_ref: "seed"
    },
    {
      id: "TW-DB-2602",
      company_name: "ĐIỆN TỬ KHẢI MINH (啟明電子)",
      title: "Tập đoàn Điện tử Khải Minh — Lắp ráp & kiểm tra bo mạch phòng sạch",
      region: "Đài Bắc",
      county: "Tân Trúc",
      location_detail: "Khu công nghệ cao Tân Trúc (新竹科學園區)",
      industry: "Điện tử",
      status: "open",
      gender: "Nam / Nữ",
      total_slots: 25,
      remaining_slots: 11,
      age_min: 18,
      age_max: 36,
      height_male: 158,
      height_female: 148,
      weight_male: 48,
      weight_female: 40,
      weight_note: "",
      accepts_tattoo: 0,
      tattoo_note: "Không nhận hình xăm lộ",
      accepts_short: 1,
      short_note: "Nhận Nữ từ 148cm, Nam từ 158cm",
      couple_friendly: 1,
      accepts_returnee: 1,
      experience_required: 0,
      experience_note: "Không yêu cầu kinh nghiệm, chỉ cần biết chữ cái A-Z",
      base_salary_ntd: 28590,
      total_income_min_ntd: 38000,
      total_income_max_ntd: 45000,
      overtime_hours: 65,
      overtime_text: "Tăng ca 55 – 75 giờ/tháng + thưởng chuyên cần 3.000 NT$",
      exit_fee_text: "Phí ưu đãi tập đoàn lớn",
      housing_benefit: "Ký túc xá điều hòa sạch đẹp, trừ 2.500 NT$/tháng",
      interview_type: "Tuyển Form + PV Online",
      fast_visa_tag: "",
      requirements: [
        "Ngồi làm trong phòng sạch điều hòa, nhận cặp vợ chồng & thấp bé",
        "Mắt tốt, biết chữ cái A-Z"
      ],
      summary: "Lắp ráp linh kiện điện tử, kiểm hàng QC và đóng gói tại Khu công nghệ cao Tân Trúc.",
      officer_id: "off-hung",
      source: "web",
      source_ref: "seed"
    },
    {
      id: "TW-DN-2605",
      company_name: "XÂY DỰNG HẠ TẦNG CAO HÙNG",
      title: "Công trình Xây dựng Cầu đường — Cốp pha, buộc sắt, đổ bê tông",
      region: "Đài Nam",
      county: "TP. Cao Hùng",
      location_detail: "TP. Cao Hùng (高雄市)",
      industry: "Xây dựng",
      status: "urgent",
      gender: "Nam",
      total_slots: 20,
      remaining_slots: 6,
      age_min: 22,
      age_max: 46,
      height_male: 162,
      height_female: null,
      weight_male: 54,
      weight_female: null,
      weight_note: "",
      accepts_tattoo: 1,
      tattoo_note: "Lấy hình xăm thoải mái kể cả xăm lớn",
      accepts_short: 0,
      short_note: "Nam thể lực tốt từ 162cm, 54kg",
      couple_friendly: 0,
      accepts_returnee: 1,
      experience_required: 1,
      experience_note: "Ưu tiên biết làm cốp pha / buộc sắt xây dựng",
      base_salary_ntd: 31000,
      total_income_min_ntd: 48000,
      total_income_max_ntd: 58000,
      overtime_hours: 90,
      overtime_text: "Tăng ca đều + phụ cấp công trình 300 NT$/ngày",
      exit_fee_text: "Phí xây dựng thấp, nhanh hoàn vốn",
      housing_benefit: "MIỄN PHÍ 100% chỗ ở & hỗ trợ ăn 3 bữa tại công trình",
      interview_type: "Tuyển Form + Test thể lực",
      fast_visa_tag: "Lương cao",
      requirements: [
        "Nam 22 – 46 tuổi khỏe mạnh, không sợ độ cao",
        "Lấy hình xăm tự do, nhận đi Đài Loan về rồi"
      ],
      summary: "Thi công dự án hạ tầng giao thông & khu đô thị tại Cao Hùng. Không trừ tiền nhà, thu nhập đứng top đầu Đài Loan.",
      officer_id: "off-quocbao",
      source: "web",
      source_ref: "seed"
    },
    {
      id: "TW-DT-2607",
      company_name: "TRANG TRẠI BÒ SỮA NAM ĐẦU",
      title: "Trang trại Chăn nuôi Bò sữa — Vắt sữa tự động & chăm sóc đàn",
      region: "Đài Trung",
      county: "Nam Đầu",
      location_detail: "Huyện Nam Đầu, Đài Trung (南投縣)",
      industry: "Chăn nuôi",
      status: "open",
      gender: "Nam / Nữ",
      total_slots: 10,
      remaining_slots: 5,
      age_min: 20,
      age_max: 46,
      height_male: 156,
      height_female: 148,
      weight_male: 47,
      weight_female: 41,
      weight_note: "",
      accepts_tattoo: 1,
      tattoo_note: "Nhận hình xăm tự do",
      accepts_short: 1,
      short_note: "Nhận thấp bé thoải mái",
      couple_friendly: 1,
      accepts_returnee: 1,
      experience_required: 0,
      experience_note: "Không yêu cầu kinh nghiệm, có máy móc hỗ trợ",
      base_salary_ntd: 28590,
      total_income_min_ntd: 38000,
      total_income_max_ntd: 45000,
      overtime_hours: 65,
      overtime_text: "Tăng ca đều 60 – 75 giờ/tháng",
      exit_fee_text: "Chi phí thấp, bao ở miễn phí",
      housing_benefit: "MIỄN PHÍ 100% CHỖ Ở + trợ cấp ăn 2.500 NT$/tháng",
      interview_type: "Tuyển Form nhanh",
      fast_visa_tag: "",
      requirements: [
        "Không yêu cầu kinh nghiệm, nhận cặp vợ chồng, lấy hình xăm & thấp bé",
        "Không dị ứng lông động vật"
      ],
      summary: "Trang trại bò sữa quy mô 800 con sạch đẹp tại Nam Đầu (Đài Trung). Vắt sữa bằng máy tự động, không trừ tiền ở.",
      officer_id: "off-maianh",
      source: "web",
      source_ref: "seed"
    },
    {
      id: "TW-DB-2609",
      company_name: "VIỆN DƯỠNG LÃO PHÚC AN",
      title: "Viện Dưỡng Lão Phúc An — Hộ lý chăm sóc người cao tuổi",
      region: "Đài Bắc",
      county: "Tân Bắc",
      location_detail: "TP. Tân Bắc, Đài Bắc (新北市)",
      industry: "Hộ lý",
      status: "open",
      gender: "Nữ",
      total_slots: 15,
      remaining_slots: 7,
      age_min: 22,
      age_max: 48,
      height_male: null,
      height_female: 147,
      weight_male: null,
      weight_female: 41,
      weight_note: "",
      accepts_tattoo: 0,
      tattoo_note: "Không nhận xăm lộ",
      accepts_short: 1,
      short_note: "Nhận Nữ thấp bé từ 147cm, 41kg",
      couple_friendly: 0,
      accepts_returnee: 1,
      experience_required: 0,
      experience_note: "Không yêu cầu bằng y tá, đào tạo miễn phí",
      base_salary_ntd: 28590,
      total_income_min_ntd: 36000,
      total_income_max_ntd: 42000,
      overtime_hours: 50,
      overtime_text: "Phụ cấp ca đêm + tăng ca ngày lễ 200%",
      exit_fee_text: "Phí hộ lý ưu đãi, hỗ trợ đào tạo tiếng Trung",
      housing_benefit: "Ký túc xá ngay cạnh viện, trừ 2.500 NT$ bao ăn 3 bữa",
      interview_type: "Phỏng vấn Line trực tiếp",
      fast_visa_tag: "",
      requirements: [
        "Nữ 22 – 48 tuổi, hiền lành, kiên nhẫn, nhận thấp bé",
        "Chế độ bảo hiểm đầy đủ như công xưởng"
      ],
      summary: "Chăm sóc sinh hoạt người cao tuổi tại viện dưỡng lão hiện đại ở Tân Bắc, có thiết bị hỗ trợ nâng đỡ.",
      officer_id: "off-thanhthao",
      source: "web",
      source_ref: "seed"
    },
    {
      id: "TW-DN-2610",
      company_name: "GIA ĐÌNH CHỦ NHÀ ĐÀI NAM",
      title: "Giúp việc gia đình (Khán hộ công) — Chăm bà cụ & việc nhà cơ bản",
      region: "Đài Nam",
      county: "TP. Đài Nam",
      location_detail: "TP. Đài Nam (台南市)",
      industry: "Giúp việc gia đình",
      status: "open",
      gender: "Nữ",
      total_slots: 10,
      remaining_slots: 6,
      age_min: 24,
      age_max: 50,
      height_male: null,
      height_female: 145,
      weight_male: null,
      weight_female: 38,
      weight_note: "",
      accepts_tattoo: 1,
      tattoo_note: "Nhận xăm nhỏ kín đáo",
      accepts_short: 1,
      short_note: "Nhận Nữ thấp bé tự do từ 145cm",
      couple_friendly: 0,
      accepts_returnee: 1,
      experience_required: 0,
      experience_note: "Không yêu cầu kinh nghiệm, đào tạo tiếng 1 tháng",
      base_salary_ntd: 20000,
      total_income_min_ntd: 24000,
      total_income_max_ntd: 27000,
      overtime_hours: 32,
      overtime_text: "Làm 4 Chủ nhật (+2.668 NT$) + thưởng lễ",
      exit_fee_text: "Phí siêu thấp, hỗ trợ trả góp/nợ phí",
      housing_benefit: "BAO ĂN Ở 100% KHÔNG TRỪ ĐỒNG NÀO (phòng riêng điều hòa)",
      interview_type: "Phỏng vấn Line với gia đình chủ",
      fast_visa_tag: "",
      requirements: [
        "Nữ 24 – 50 tuổi, nhận thấp bé, thật thà biết nấu cơm gia đình",
        "Chi phí xuất cảnh cực thấp"
      ],
      summary: "Chăm bà cụ 78 tuổi còn minh mẫn và nấu cơm dọn dẹp nhà cửa tại TP. Đài Nam. Bao ăn ở miễn phí 100%.",
      officer_id: "off-thanhthao",
      source: "web",
      source_ref: "seed"
    }
  ];

  for (const o of seedOrders) {
    dbInstance.run(
      `INSERT INTO orders (
        id, company_name, title, region, county, location_detail, industry, status, gender,
        total_slots, remaining_slots, age_min, age_max, height_male, height_female,
        weight_male, weight_female, weight_note, accepts_tattoo, tattoo_note, accepts_short, short_note,
        couple_friendly, accepts_returnee, experience_required, experience_note,
        base_salary_ntd, total_income_min_ntd, total_income_max_ntd, overtime_hours, overtime_text,
        exit_fee_text, housing_benefit, interview_type, fast_visa_tag, requirements_json, summary,
        officer_id, source, source_ref, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        o.id, o.company_name, o.title, o.region, o.county, o.location_detail, o.industry, o.status, o.gender,
        o.total_slots, o.remaining_slots, o.age_min, o.age_max, o.height_male, o.height_female,
        o.weight_male, o.weight_female, o.weight_note, o.accepts_tattoo, o.tattoo_note, o.accepts_short, o.short_note,
        o.couple_friendly, o.accepts_returnee, o.experience_required, o.experience_note,
        o.base_salary_ntd, o.total_income_min_ntd, o.total_income_max_ntd, o.overtime_hours, o.overtime_text,
        o.exit_fee_text, o.housing_benefit, o.interview_type, o.fast_visa_tag, JSON.stringify(o.requirements), o.summary,
        o.officer_id, o.source, o.source_ref, now, now
      ]
    );
  }
}

function formatUserPublic(u, includeFullPhone = false) {
  if (!u) return null;
  let regions = [];
  try { regions = JSON.parse(u.regions_json || "[]"); } catch {}
  const initials = u.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(-2)
    .map(w => w[0].toUpperCase())
    .join("") || "CB";
  return {
    id: u.id,
    email: includeFullPhone ? u.email : undefined,
    role: u.role,
    name: u.name,
    initials,
    title: u.title,
    phone_masked: maskPhone(u.phone),
    phone_raw: u.phone, // Used only for mobile tel: dial action & admin profile editing; UI renders phone_masked
    zalo_url: u.zalo_url,
    facebook_url: u.facebook_url,
    regions,
    avatar_url: u.avatar_url || "",
    avatar_color: u.avatar_color || "#0d434e",
    bio: u.bio || "",
    working_hours: u.working_hours || "08:00 – 21:30 (T2 – CN)"
  };
}

function formatOrderRow(row, officerMap) {
  let requirements = [];
  try { requirements = JSON.parse(row.requirements_json || "[]"); } catch {}
  const officer = officerMap ? officerMap[row.officer_id] : null;
  const feeHay = normalizeVi(`${row.exit_fee_text || ""} ${row.housing_benefit || ""}`);
  const fastHay = normalizeVi(`${row.fast_visa_tag || ""} ${row.interview_type || ""} ${row.exit_fee_text || ""} ${row.summary || ""}`);
  const is_low_fee = /(phi thap|phi sieu thap|chi phi thap|uu dai|no phi|tra gop|khong tru|mien phi 100|phi xay dung thap|phi ho ly uu dai)/.test(feeHay);
  const is_fast_flight = Boolean(row.fast_visa_tag && !/^luong cao$/i.test(normalizeVi(row.fast_visa_tag)))
    || /(bay nhanh|dong visa luon|day du giay to|lay nhanh|chot nhanh|bay ngay|form nhanh)/.test(fastHay);
  return {
    id: row.id,
    company_name: row.company_name,
    title: row.title,
    region: row.region,
    county: row.county,
    location_detail: row.location_detail,
    industry: row.industry,
    status: row.status,
    gender: row.gender,
    total_slots: row.total_slots,
    remaining_slots: row.remaining_slots,
    age_min: row.age_min,
    age_max: row.age_max,
    height_male: row.height_male,
    height_female: row.height_female,
    weight_male: row.weight_male,
    weight_female: row.weight_female,
    weight_note: row.weight_note,
    accepts_tattoo: Boolean(row.accepts_tattoo),
    tattoo_note: row.tattoo_note,
    accepts_short: Boolean(row.accepts_short),
    short_note: row.short_note,
    couple_friendly: Boolean(row.couple_friendly),
    accepts_returnee: Boolean(row.accepts_returnee),
    experience_required: Boolean(row.experience_required),
    experience_note: row.experience_note,
    is_low_fee,
    is_fast_flight,
    base_salary_ntd: row.base_salary_ntd,
    total_income_min_ntd: row.total_income_min_ntd,
    total_income_max_ntd: row.total_income_max_ntd,
    overtime_hours: row.overtime_hours,
    overtime_text: row.overtime_text,
    exit_fee_text: row.exit_fee_text,
    housing_benefit: row.housing_benefit,
    interview_type: row.interview_type,
    fast_visa_tag: row.fast_visa_tag,
    requirements,
    summary: row.summary,
    officer_id: row.officer_id,
    officer,
    source: row.source,
    source_ref: row.source_ref,
    source_group_name: row.source_group_name || "",
    source_group_id: row.source_group_id || "",
    source_sender_name: row.source_sender_name || "",
    source_sender_zalo: row.source_sender_zalo || "",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function listOfficers(includePrivate = false) {
  const rows = allRows("SELECT * FROM users ORDER BY CASE WHEN role='admin' THEN 1 ELSE 0 END, name ASC");
  return rows.map(r => formatUserPublic(r, includePrivate));
}

function normalizePhone(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("84") && digits.length === 11) {
    digits = "0" + digits.slice(2);
  }
  return digits;
}

function getUserByEmail(email) {
  return oneRow("SELECT * FROM users WHERE lower(email) = lower(?)", [String(email || "").trim()]);
}

function getUserByPhone(phone) {
  const digits = normalizePhone(phone);
  if (!digits) return null;
  const rows = allRows("SELECT * FROM users");
  return rows.find(r => normalizePhone(r.phone) === digits) || null;
}

function getUserByIdentifier(identifier) {
  const raw = String(identifier || "").trim();
  if (!raw) return null;
  if (raw.includes("@")) return getUserByEmail(raw);
  return getUserByPhone(raw) || getUserByEmail(raw);
}

function getUserById(id) {
  return oneRow("SELECT * FROM users WHERE id = ?", [id]);
}

function createOfficer(data) {
  const now = new Date().toISOString();
  const id = data.id || `off-${Date.now().toString(36)}`;
  const digits = String(data.phone || "0900000000").replace(/\D/g, "");
  const zalo = data.zalo_url || `https://zalo.me/${digits}`;
  runSql(
    `INSERT INTO users (id, email, password_hash, role, name, title, phone, zalo_url, facebook_url, regions_json, avatar_url, avatar_color, bio, working_hours, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      String(data.email).trim().toLowerCase(),
      hashPassword(data.password || "Canbo@123"),
      data.role === "admin" ? "admin" : "officer",
      String(data.name).trim(),
      data.title || "Cán bộ tuyển dụng Đài Loan",
      digits,
      zalo,
      data.facebook_url || "",
      JSON.stringify(Array.isArray(data.regions) ? data.regions : ["Đài Bắc"]),
      data.avatar_url || "",
      data.avatar_color || "#0d434e",
      data.bio || "",
      data.working_hours || "08:00 – 21:30 (T2 – CN)",
      now
    ]
  );
  return formatUserPublic(getUserById(id), true);
}

function updateOfficer(id, patch) {
  const existing = getUserById(id);
  if (!existing) return null;
  const digits = patch.phone ? String(patch.phone).replace(/\D/g, "") : existing.phone;
  const zalo = patch.zalo_url !== undefined ? patch.zalo_url : (patch.phone ? `https://zalo.me/${digits}` : existing.zalo_url);
  const regionsJson = patch.regions !== undefined
    ? JSON.stringify(Array.isArray(patch.regions) ? patch.regions : String(patch.regions).split(",").map(s => s.trim()).filter(Boolean))
    : existing.regions_json;

  runSql(
    `UPDATE users SET name=?, title=?, phone=?, zalo_url=?, facebook_url=?, regions_json=?, avatar_url=?, bio=?, working_hours=? WHERE id=?`,
    [
      patch.name !== undefined ? String(patch.name).trim() : existing.name,
      patch.title !== undefined ? String(patch.title).trim() : existing.title,
      digits,
      zalo,
      patch.facebook_url !== undefined ? String(patch.facebook_url).trim() : existing.facebook_url,
      regionsJson,
      patch.avatar_url !== undefined ? String(patch.avatar_url).trim() : existing.avatar_url,
      patch.bio !== undefined ? String(patch.bio).trim() : existing.bio,
      patch.working_hours !== undefined ? String(patch.working_hours).trim() : existing.working_hours,
      id
    ]
  );
  return formatUserPublic(getUserById(id), true);
}

function queryOrders(filters = {}) {
  const officers = listOfficers(false);
  const officerMap = Object.fromEntries(officers.map(o => [o.id, o]));
  const rows = allRows("SELECT * FROM orders ORDER BY updated_at DESC");
  let list = rows.map(r => formatOrderRow(r, officerMap));

  if (!filters.includePending && filters.status !== "pending") {
    list = list.filter(o => o.status !== "pending");
  }
  if (filters.status && filters.status !== "all") {
    if (filters.status === "recruiting") list = list.filter(o => o.status === "open" || o.status === "urgent");
    else list = list.filter(o => o.status === filters.status);
  }
  if (filters.region && filters.region !== "all") {
    list = list.filter(o => normalizeVi(o.region) === normalizeVi(filters.region));
  }
  if (filters.county && filters.county !== "all") {
    list = list.filter(o => normalizeVi(o.county) === normalizeVi(filters.county));
  }
  if (filters.industry && filters.industry !== "all") {
    list = list.filter(o => normalizeVi(o.industry) === normalizeVi(filters.industry));
  }
  if (filters.officerId && filters.officerId !== "all") {
    list = list.filter(o => o.officer_id === filters.officerId);
  }
  if (filters.tattoo === true || filters.tattoo === "true" || filters.tattoo === "1") {
    list = list.filter(o => o.accepts_tattoo);
  }
  if (filters.short === true || filters.short === "true" || filters.short === "1") {
    list = list.filter(o => o.accepts_short);
  }
  if (filters.couple === true || filters.couple === "true" || filters.couple === "1") {
    list = list.filter(o => o.couple_friendly);
  }
  if (filters.returnee === true || filters.returnee === "true" || filters.returnee === "1") {
    list = list.filter(o => o.accepts_returnee);
  }
  if (filters.noExp === true || filters.noExp === "true" || filters.noExp === "1") {
    list = list.filter(o => !o.experience_required);
  }
  if (filters.lowFee === true || filters.lowFee === "true" || filters.lowFee === "1") {
    list = list.filter(o => o.is_low_fee);
  }
  if (filters.fastFlight === true || filters.fastFlight === "true" || filters.fastFlight === "1") {
    list = list.filter(o => o.is_fast_flight);
  }

  const g = filters.gender;
  if (g && g !== "all") {
    if (g === "Nam") list = list.filter(o => o.gender !== "Nữ");
    else if (g === "Nữ") list = list.filter(o => o.gender !== "Nam");
    else if (g === "both") list = list.filter(o => o.gender === "Nam / Nữ");
  }

  const age = filters.age ? Number(filters.age) : null;
  if (age) list = list.filter(o => age >= o.age_min && age <= o.age_max);

  const height = filters.height ? Number(filters.height) : null;
  if (height) {
    list = list.filter(o => {
      if (g === "Nam") return !o.height_male || height >= o.height_male;
      if (g === "Nữ") return !o.height_female || height >= o.height_female;
      const mins = [o.height_male, o.height_female].filter(Boolean);
      return mins.length === 0 || height >= Math.min(...mins);
    });
  }

  const weight = filters.weight ? Number(filters.weight) : null;
  if (weight) {
    list = list.filter(o => {
      if (g === "Nam") return !o.weight_male || weight >= o.weight_male;
      if (g === "Nữ") return !o.weight_female || weight >= o.weight_female;
      const mins = [o.weight_male, o.weight_female].filter(Boolean);
      return mins.length === 0 || weight >= Math.min(...mins);
    });
  }

  const minBase = filters.minBaseSalary ? Number(filters.minBaseSalary) : 0;
  if (minBase > 0) list = list.filter(o => o.base_salary_ntd >= minBase);

  const minTotal = filters.minTotalIncome ? Number(filters.minTotalIncome) : 0;
  if (minTotal > 0) list = list.filter(o => o.total_income_max_ntd >= minTotal);

  if (filters.q && String(filters.q).trim()) {
    const q = normalizeVi(filters.q.trim());
    list = list.filter(o => {
      const priv = filters.includePending ? ` ${o.source_group_name || ""} ${o.source_sender_name || ""} ${o.source_ref || ""}` : "";
      const hay = normalizeVi(
        `${o.id} ${o.company_name} ${o.title} ${o.region} ${o.county} ${o.location_detail} ${o.industry} ${o.summary} ${o.housing_benefit} ${o.officer ? o.officer.name : ""}${priv}`
      );
      return hay.includes(q);
    });
  }

  const statusWeight = { pending: -1, urgent: 0, open: 1, closed: 2 };
  const sort = filters.sort || "priority";
  list.sort((a, b) => {
    if (sort === "total_desc") return b.total_income_max_ntd - a.total_income_max_ntd;
    if (sort === "base_desc") return b.base_salary_ntd - a.base_salary_ntd;
    if (sort === "ot_desc") return (b.overtime_hours || 0) - (a.overtime_hours || 0);
    if (sort === "slots_asc") {
      const ac = a.status === "closed" ? 1 : 0;
      const bc = b.status === "closed" ? 1 : 0;
      if (ac !== bc) return ac - bc;
      return a.remaining_slots - b.remaining_slots;
    }
    if ((statusWeight[a.status] ?? 1) !== (statusWeight[b.status] ?? 1)) {
      return (statusWeight[a.status] ?? 1) - (statusWeight[b.status] ?? 1);
    }
    return b.total_income_max_ntd - a.total_income_max_ntd;
  });

  return list;
}

function getOrderById(id) {
  const row = oneRow("SELECT * FROM orders WHERE id = ?", [id]);
  if (!row) return null;
  const officers = listOfficers(false);
  const officerMap = Object.fromEntries(officers.map(o => [o.id, o]));
  return formatOrderRow(row, officerMap);
}

function createOrder(data) {
  const now = new Date().toISOString();
  const regionCodeMap = { "Đài Bắc": "DB", "Đài Trung": "DT", "Đài Nam": "DN", "Đông Đài Loan": "DD" };
  let id = data.id ? String(data.id).trim() : `TW-${regionCodeMap[data.region] || "TW"}-${Math.floor(2620 + Math.random() * 7300)}`;
  if (oneRow("SELECT id FROM orders WHERE id = ?", [id])) {
    id = `${id}-${Math.floor(10 + Math.random() * 89)}`;
  }

  const totalSlots = Math.max(1, Number(data.total_slots) || 10);
  const status = ["open", "urgent", "closed", "pending"].includes(data.status) ? data.status : "open";
  const remainingSlots = status === "closed" ? 0 : (data.remaining_slots !== undefined ? Number(data.remaining_slots) : totalSlots);
  const officerId = data.officer_id && getUserById(data.officer_id) ? data.officer_id : "off-hung";

  runSql(
    `INSERT INTO orders (
      id, company_name, title, region, county, location_detail, industry, status, gender,
      total_slots, remaining_slots, age_min, age_max, height_male, height_female,
      weight_male, weight_female, weight_note, accepts_tattoo, tattoo_note, accepts_short, short_note,
      couple_friendly, accepts_returnee, experience_required, experience_note,
      base_salary_ntd, total_income_min_ntd, total_income_max_ntd, overtime_hours, overtime_text,
      exit_fee_text, housing_benefit, interview_type, fast_visa_tag, requirements_json, summary,
      officer_id, source, source_ref, source_group_name, source_group_id, source_sender_name, source_sender_zalo, created_at, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      data.company_name || "",
      String(data.title || "Đơn hàng Đài Loan mới").trim(),
      data.region || "Đài Bắc",
      data.county || "Đào Viên",
      data.location_detail || `${data.county || "Đào Viên"}, ${data.region || "Đài Bắc"}`,
      data.industry || "Công xưởng",
      status,
      data.gender || "Nam / Nữ",
      totalSlots,
      remainingSlots,
      Number(data.age_min) || 20,
      Number(data.age_max) || 40,
      data.height_male ? Number(data.height_male) : null,
      data.height_female ? Number(data.height_female) : null,
      data.weight_male ? Number(data.weight_male) : null,
      data.weight_female ? Number(data.weight_female) : null,
      data.weight_note || "",
      data.accepts_tattoo ? 1 : 0,
      data.tattoo_note || (data.accepts_tattoo ? "Chấp nhận hình xăm" : "Không nhận xăm lộ"),
      data.accepts_short ? 1 : 0,
      data.short_note || (data.accepts_short ? "Nhận thấp bé" : "Theo chuẩn chiều cao/cân nặng"),
      data.couple_friendly ? 1 : 0,
      data.accepts_returnee !== false ? 1 : 0,
      data.experience_required ? 1 : 0,
      data.experience_note || (data.experience_required ? "Ưu tiên có kinh nghiệm" : "Không yêu cầu kinh nghiệm"),
      Number(data.base_salary_ntd) || 28590,
      Number(data.total_income_min_ntd) || 36000,
      Number(data.total_income_max_ntd) || 44000,
      Number(data.overtime_hours) || 65,
      data.overtime_text || "Tăng ca đều 60 – 80 giờ/tháng",
      data.exit_fee_text || "Phí xuất cảnh minh bạch theo quy định (tư vấn qua Zalo)",
      data.housing_benefit || "Trừ ăn ở 2.500 NT$/tháng",
      data.interview_type || "Form + PV Line",
      data.fast_visa_tag || "",
      JSON.stringify(Array.isArray(data.requirements) ? data.requirements : []),
      data.summary || "",
      officerId,
      data.source || "web",
      data.source_ref || "",
      data.source_group_name || "",
      data.source_group_id || "",
      data.source_sender_name || "",
      data.source_sender_zalo || "",
      now,
      now
    ]
  );

  return getOrderById(id);
}

function updateOrder(id, patch) {
  const existing = oneRow("SELECT * FROM orders WHERE id = ?", [id]);
  if (!existing) return null;
  const now = new Date().toISOString();
  const status = patch.status !== undefined ? patch.status : existing.status;
  const totalSlots = patch.total_slots !== undefined ? Number(patch.total_slots) : existing.total_slots;
  const remainingSlots = status === "closed"
    ? 0
    : (patch.remaining_slots !== undefined ? Number(patch.remaining_slots) : existing.remaining_slots);

  runSql(
    `UPDATE orders SET
      company_name=?, title=?, region=?, county=?, location_detail=?, industry=?, status=?, gender=?,
      total_slots=?, remaining_slots=?, age_min=?, age_max=?,
      height_male=?, height_female=?, weight_male=?, weight_female=?, weight_note=?,
      accepts_tattoo=?, accepts_short=?, couple_friendly=?, accepts_returnee=?, experience_required=?,
      base_salary_ntd=?, total_income_min_ntd=?, total_income_max_ntd=?, overtime_text=?,
      exit_fee_text=?, housing_benefit=?, interview_type=?, summary=?, officer_id=?, updated_at=?
     WHERE id=?`,
    [
      patch.company_name !== undefined ? patch.company_name : existing.company_name,
      patch.title !== undefined ? patch.title : existing.title,
      patch.region !== undefined ? patch.region : existing.region,
      patch.county !== undefined ? patch.county : existing.county,
      patch.location_detail !== undefined ? patch.location_detail : existing.location_detail,
      patch.industry !== undefined ? patch.industry : existing.industry,
      status,
      patch.gender !== undefined ? patch.gender : existing.gender,
      totalSlots,
      remainingSlots,
      patch.age_min !== undefined ? Number(patch.age_min) : existing.age_min,
      patch.age_max !== undefined ? Number(patch.age_max) : existing.age_max,
      patch.height_male !== undefined ? (patch.height_male ? Number(patch.height_male) : null) : existing.height_male,
      patch.height_female !== undefined ? (patch.height_female ? Number(patch.height_female) : null) : existing.height_female,
      patch.weight_male !== undefined ? (patch.weight_male ? Number(patch.weight_male) : null) : existing.weight_male,
      patch.weight_female !== undefined ? (patch.weight_female ? Number(patch.weight_female) : null) : existing.weight_female,
      patch.weight_note !== undefined ? patch.weight_note : existing.weight_note,
      patch.accepts_tattoo !== undefined ? (patch.accepts_tattoo ? 1 : 0) : existing.accepts_tattoo,
      patch.accepts_short !== undefined ? (patch.accepts_short ? 1 : 0) : existing.accepts_short,
      patch.couple_friendly !== undefined ? (patch.couple_friendly ? 1 : 0) : existing.couple_friendly,
      patch.accepts_returnee !== undefined ? (patch.accepts_returnee ? 1 : 0) : existing.accepts_returnee,
      patch.experience_required !== undefined ? (patch.experience_required ? 1 : 0) : existing.experience_required,
      patch.base_salary_ntd !== undefined ? Number(patch.base_salary_ntd) : existing.base_salary_ntd,
      patch.total_income_min_ntd !== undefined ? Number(patch.total_income_min_ntd) : existing.total_income_min_ntd,
      patch.total_income_max_ntd !== undefined ? Number(patch.total_income_max_ntd) : existing.total_income_max_ntd,
      patch.overtime_text !== undefined ? patch.overtime_text : existing.overtime_text,
      patch.exit_fee_text !== undefined ? patch.exit_fee_text : existing.exit_fee_text,
      patch.housing_benefit !== undefined ? patch.housing_benefit : existing.housing_benefit,
      patch.interview_type !== undefined ? patch.interview_type : existing.interview_type,
      patch.summary !== undefined ? patch.summary : existing.summary,
      patch.officer_id !== undefined ? patch.officer_id : existing.officer_id,
      now,
      id
    ]
  );

  return getOrderById(id);
}

function deleteOrder(id) {
  const existing = oneRow("SELECT id FROM orders WHERE id = ?", [id]);
  if (!existing) return false;
  runSql("DELETE FROM orders WHERE id = ?", [id]);
  return true;
}

function seedWatchSources() {
  const now = new Date().toISOString();
  const seeds = [
    {
      id: "src-folder-1",
      officer_id: "off-hung",
      source_type: "folder",
      name: "Thư mục Đơn Công Xưởng & CNC (Word/PDF/Ảnh)",
      target: "./agents/sample-inbox",
      file_types: ["word", "pdf", "image", "txt"],
      default_status: "open",
      interval_minutes: 30,
      enabled: 1
    },
    {
      id: "src-zalo-1",
      officer_id: "off-hung",
      source_type: "zalo",
      name: "Nhóm Zalo Kho Đơn Đài Bắc - CTV",
      target: "zalo-group-001",
      file_types: ["text", "image", "word", "pdf"],
      default_status: "open",
      interval_minutes: 30,
      enabled: 1
    },
    {
      id: "src-zalo-2",
      officer_id: "off-maianh",
      source_type: "zalo",
      name: "Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam",
      target: "zalo-group-002",
      file_types: ["text", "image", "word", "pdf"],
      default_status: "pending",
      interval_minutes: 30,
      enabled: 1
    }
  ];
  for (const s of seeds) {
    runSql(
      `INSERT OR IGNORE INTO watch_sources (id, officer_id, source_type, name, target, file_types_json, default_status, interval_minutes, enabled, ai_dedup, last_scanned_at, last_result, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '', 'Sẵn sàng tự quét mỗi 30 phút', ?)`,
      [s.id, s.officer_id, s.source_type, s.name, s.target, JSON.stringify(s.file_types), s.default_status, s.interval_minutes, s.enabled, now]
    );
  }
}

function formatWatchSource(row) {
  if (!row) return null;
  let fileTypes = ["word", "pdf", "image", "txt"];
  try { fileTypes = JSON.parse(row.file_types_json || "[]"); } catch {}
  return {
    id: row.id,
    officer_id: row.officer_id,
    source_type: row.source_type,
    name: row.name,
    target: row.target,
    file_types: fileTypes,
    default_status: row.default_status || "open",
    interval_minutes: Number(row.interval_minutes) || 30,
    enabled: Boolean(row.enabled),
    ai_dedup: Boolean(row.ai_dedup),
    last_scanned_at: row.last_scanned_at || "",
    last_result: row.last_result || "",
    created_at: row.created_at
  };
}

function listWatchSources(officerId = null) {
  const rows = officerId
    ? allRows("SELECT * FROM watch_sources WHERE officer_id = ? ORDER BY created_at DESC", [officerId])
    : allRows("SELECT * FROM watch_sources ORDER BY created_at DESC");
  return rows.map(formatWatchSource);
}

function getWatchSourceById(id) {
  return formatWatchSource(oneRow("SELECT * FROM watch_sources WHERE id = ?", [id]));
}

function createWatchSource(data) {
  const id = data.id || `src-${data.source_type || "folder"}-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const fileTypes = Array.isArray(data.file_types) && data.file_types.length
    ? data.file_types
    : ["word", "pdf", "image", "txt"];
  runSql(
    `INSERT INTO watch_sources (id, officer_id, source_type, name, target, file_types_json, default_status, interval_minutes, enabled, ai_dedup, last_scanned_at, last_result, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
    [
      id,
      data.officer_id || "admin-1",
      data.source_type === "zalo" ? "zalo" : "folder",
      String(data.name || data.target || "Nguồn mới").trim(),
      String(data.target || "").trim(),
      JSON.stringify(fileTypes),
      data.default_status || "open",
      Math.max(5, Number(data.interval_minutes) || 30),
      data.enabled === false ? 0 : 1,
      data.ai_dedup === false ? 0 : 1,
      "Đã lưu — chờ lượt quét 30 phút",
      now
    ]
  );
  return getWatchSourceById(id);
}

function updateWatchSource(id, patch) {
  const cur = getWatchSourceById(id);
  if (!cur) return null;
  runSql(
    `UPDATE watch_sources SET name=?, target=?, file_types_json=?, default_status=?, interval_minutes=?, enabled=?, ai_dedup=?, last_scanned_at=?, last_result=? WHERE id=?`,
    [
      patch.name !== undefined ? patch.name : cur.name,
      patch.target !== undefined ? patch.target : cur.target,
      JSON.stringify(patch.file_types !== undefined ? patch.file_types : cur.file_types),
      patch.default_status !== undefined ? patch.default_status : cur.default_status,
      patch.interval_minutes !== undefined ? Math.max(5, Number(patch.interval_minutes) || 30) : cur.interval_minutes,
      patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : (cur.enabled ? 1 : 0),
      patch.ai_dedup !== undefined ? (patch.ai_dedup ? 1 : 0) : (cur.ai_dedup ? 1 : 0),
      patch.last_scanned_at !== undefined ? patch.last_scanned_at : cur.last_scanned_at,
      patch.last_result !== undefined ? patch.last_result : cur.last_result,
      id
    ]
  );
  return getWatchSourceById(id);
}

function deleteWatchSource(id) {
  const existing = oneRow("SELECT id FROM watch_sources WHERE id = ?", [id]);
  if (!existing) return false;
  runSql("DELETE FROM watch_sources WHERE id = ?", [id]);
  return true;
}

const DEFAULT_ZALO_GROUP_CATALOG = [
  { group_id: "zalo-group-001", name: "Nhóm Zalo Kho Đơn Đài Bắc - CTV", region: "Đài Bắc", members: 186, last_active: "2 phút trước", default_status: "open" },
  { group_id: "zalo-group-002", name: "Nhóm Zalo Chủ Xưởng Đài Trung - Đài Nam", region: "Đài Trung", members: 142, last_active: "5 phút trước", default_status: "pending" },
  { group_id: "zalo-group-003", name: "Nhóm Chủ Xưởng Đài Nam - Cao Hùng", region: "Đài Nam", members: 118, last_active: "12 phút trước", default_status: "open" },
  { group_id: "zalo-group-004", name: "Nhóm Hộ Lý & Giúp Việc Đài Loan", region: "Toàn Đài Loan", members: 94, last_active: "18 phút trước", default_status: "open" },
  { group_id: "zalo-group-005", name: "Nhóm Đơn CNC & Điện Tử Đào Viên - Tân Trúc", region: "Đài Bắc", members: 164, last_active: "25 phút trước", default_status: "urgent" },
  { group_id: "zalo-group-006", name: "Nhóm Đơn Xây Dựng & Phí Thấp Bay Nhanh", region: "Đài Nam", members: 89, last_active: "40 phút trước", default_status: "open" }
];

function getZaloConnection(officerId) {
  const row = oneRow("SELECT * FROM zalo_connections WHERE officer_id = ?", [officerId]);
  if (!row) {
    return {
      officer_id: officerId,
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
  let selectedIds = [];
  try { selectedIds = JSON.parse(row.selected_group_ids_json || "[]"); } catch {}
  return {
    officer_id: row.officer_id,
    zalo_name: row.zalo_name || "",
    zalo_phone: row.zalo_phone || "",
    zalo_uid: row.zalo_uid || "",
    login_method: row.login_method || "",
    logged_in_at: row.logged_in_at || "",
    selected_group_ids: Array.isArray(selectedIds) ? selectedIds : [],
    mode: row.mode || "zalo_web_bridge",
    connected: Boolean(row.connected),
    auto_scan_30m: Boolean(row.auto_scan_30m),
    ai_dedup: Boolean(row.ai_dedup),
    updated_at: row.updated_at || ""
  };
}

function saveZaloConnection(officerId, data = {}) {
  const cur = getZaloConnection(officerId);
  const existingRow = oneRow("SELECT session_token FROM zalo_connections WHERE officer_id = ?", [officerId]);
  const now = new Date().toISOString();
  const nextConnected = data.connected !== undefined ? (data.connected ? 1 : 0) : (cur.connected ? 1 : 0);
  const nextSelectedIds = Array.isArray(data.selected_group_ids) ? data.selected_group_ids : cur.selected_group_ids;
  const next = {
    zalo_name: data.zalo_name !== undefined ? String(data.zalo_name).trim() : cur.zalo_name,
    zalo_phone: data.zalo_phone !== undefined ? String(data.zalo_phone).trim() : cur.zalo_phone,
    zalo_uid: data.zalo_uid !== undefined ? String(data.zalo_uid).trim() : cur.zalo_uid,
    login_method: data.login_method !== undefined ? String(data.login_method).trim() : cur.login_method,
    session_token: data.session_token !== undefined ? String(data.session_token) : (existingRow?.session_token || ""),
    logged_in_at: data.logged_in_at !== undefined ? String(data.logged_in_at) : (nextConnected ? (cur.logged_in_at || now) : ""),
    selected_group_ids_json: JSON.stringify(nextSelectedIds),
    mode: data.mode !== undefined ? String(data.mode) : cur.mode,
    connected: nextConnected,
    auto_scan_30m: data.auto_scan_30m !== undefined ? (data.auto_scan_30m ? 1 : 0) : (cur.auto_scan_30m ? 1 : 0),
    ai_dedup: data.ai_dedup !== undefined ? (data.ai_dedup ? 1 : 0) : (cur.ai_dedup ? 1 : 0)
  };
  runSql(
    `INSERT OR REPLACE INTO zalo_connections (
      officer_id, zalo_name, zalo_phone, zalo_uid, login_method, session_token, logged_in_at,
      selected_group_ids_json, mode, connected, auto_scan_30m, ai_dedup, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      officerId, next.zalo_name, next.zalo_phone, next.zalo_uid, next.login_method,
      next.session_token, next.logged_in_at, next.selected_group_ids_json,
      next.mode, next.connected, next.auto_scan_30m, next.ai_dedup, now
    ]
  );
  return getZaloConnection(officerId);
}

function disconnectZaloConnection(officerId) {
  const conn = saveZaloConnection(officerId, {
    connected: false,
    session_token: "",
    logged_in_at: "",
    selected_group_ids: []
  });
  runSql("UPDATE watch_sources SET enabled = 0 WHERE officer_id = ? AND source_type = 'zalo'", [officerId]);
  return conn;
}

function listDiscoveredZaloGroups(officerId) {
  const conn = getZaloConnection(officerId);
  const existingZaloSources = listWatchSources(officerId).filter(s => s.source_type === "zalo");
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

  for (const s of existingZaloSources) {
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

function syncSelectedZaloGroups(officerId, groups = []) {
  const conn = getZaloConnection(officerId);
  if (!conn.connected) {
    throw new Error("Vui lòng đăng nhập nick Zalo trước khi chọn nhóm.");
  }
  const normalized = [];
  const seen = new Set();
  for (const g of Array.isArray(groups) ? groups : []) {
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
  if (normalized.length === 0) {
    throw new Error("Cán bộ tuyển dụng phải chọn ít nhất 1 nhóm Zalo theo dõi.");
  }

  const existingZalo = listWatchSources(officerId).filter(s => s.source_type === "zalo");
  const existingByTarget = new Map(existingZalo.map(s => [s.target, s]));

  // Disable previously enabled Zalo groups for this officer that are not in the new selection
  for (const s of existingZalo) {
    if (!seen.has(s.target) && s.enabled) {
      updateWatchSource(s.id, { enabled: false });
    }
  }

  const prevSelectedSet = new Set(conn.selected_group_ids || []);
  const selectedSources = [];
  const newlyAddedSources = [];
  for (const item of normalized) {
    const cur = existingByTarget.get(item.group_id);
    if (cur) {
      const wasActive = Boolean(cur.enabled && prevSelectedSet.has(item.group_id));
      const updated = updateWatchSource(cur.id, {
        name: item.name,
        default_status: item.default_status,
        enabled: true,
        ai_dedup: conn.ai_dedup !== false
      });
      selectedSources.push(updated);
      if (!wasActive) newlyAddedSources.push(updated);
    } else {
      const created = createWatchSource({
        officer_id: officerId,
        source_type: "zalo",
        name: item.name,
        target: item.group_id,
        file_types: ["text", "image", "word", "pdf"],
        default_status: item.default_status,
        interval_minutes: 30,
        enabled: true,
        ai_dedup: conn.ai_dedup !== false
      });
      selectedSources.push(created);
      newlyAddedSources.push(created);
    }
  }

  const updatedConn = saveZaloConnection(officerId, {
    connected: true,
    selected_group_ids: normalized.map(x => x.group_id)
  });

  return {
    connection: updatedConn,
    selected_groups: selectedSources,
    newly_added_groups: newlyAddedSources
  };
}

function getZaloSetupStatus(user) {
  if (!user) return null;
  const conn = getZaloConnection(user.id);
  const myZaloSources = listWatchSources(user.id).filter(s => s.source_type === "zalo" && s.enabled);
  const selectedIds = new Set(conn.selected_group_ids || []);
  const selectedGroups = conn.connected
    ? myZaloSources.filter(s => selectedIds.size === 0 || selectedIds.has(s.target))
    : [];
  const selectedCount = conn.connected && selectedIds.size > 0 ? selectedGroups.length : 0;
  const required = user.role === "officer";
  const ready = Boolean(conn.connected && selectedCount > 0);
  return {
    required,
    ready,
    connected: Boolean(conn.connected),
    zalo_name: conn.zalo_name || "",
    zalo_phone: conn.zalo_phone || "",
    zalo_uid: conn.zalo_uid || "",
    login_method: conn.login_method || "",
    logged_in_at: conn.logged_in_at || "",
    selected_count: selectedCount,
    selected_groups: selectedGroups,
    connection: conn
  };
}

function logIngest({ agent_type, source_ref, source_group_name, source_sender_name, order_id, status, message }) {
  runSql(
    `INSERT INTO ingest_logs (agent_type, source_ref, source_group_name, source_sender_name, order_id, status, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [agent_type || "agent", source_ref || "", source_group_name || "", source_sender_name || "", order_id || "", status || "ok", message || "", new Date().toISOString()]
  );
}

function listIngestLogs(limit = 50) {
  return allRows("SELECT * FROM ingest_logs ORDER BY id DESC LIMIT ?", [limit]);
}

function queryPostingHistory({ q = "", group = "", status = "all", officerId = null } = {}) {
  const orders = queryOrders({ includePending: true, officerId: officerId || undefined });
  const logs = listIngestLogs(80);
  const orderMap = Object.fromEntries(orders.map(o => [o.id, o]));

  const items = [];
  const seenOrderIds = new Set();

  for (const o of orders) {
    seenOrderIds.add(o.id);
    items.push({
      entry_id: `ord-${o.id}`,
      order_id: o.id,
      title: o.title,
      company_name: o.company_name,
      region: o.region,
      county: o.county,
      base_salary_ntd: o.base_salary_ntd,
      status: o.status,
      source: o.source,
      source_group_name: o.source_group_name || (o.source === "agent_zalo" ? o.source_ref : ""),
      source_group_id: o.source_group_id || "",
      source_sender_name: o.source_sender_name || (o.officer ? o.officer.name : ""),
      source_sender_zalo: o.source_sender_zalo || "",
      source_ref: o.source_ref || "",
      officer_name: o.officer ? o.officer.name : "",
      message: `Đơn ${o.id} • ${o.county} (${o.region})`,
      created_at: o.created_at
    });
  }

  for (const l of logs) {
    if (l.status === "skipped_duplicate" || !seenOrderIds.has(l.order_id)) {
      const refOrder = orderMap[l.order_id];
      items.push({
        entry_id: `log-${l.id}`,
        order_id: l.order_id || "",
        title: refOrder ? refOrder.title : l.message,
        company_name: refOrder ? refOrder.company_name : "",
        region: refOrder ? refOrder.region : "",
        county: refOrder ? refOrder.county : "",
        base_salary_ntd: refOrder ? refOrder.base_salary_ntd : 0,
        status: l.status,
        source: l.agent_type,
        source_group_name: l.source_group_name || l.source_ref || "",
        source_group_id: "",
        source_sender_name: l.source_sender_name || "",
        source_sender_zalo: "",
        source_ref: l.source_ref || "",
        officer_name: refOrder?.officer?.name || "",
        message: l.message,
        created_at: l.created_at
      });
    }
  }

  items.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  let filtered = items;
  if (status && status !== "all") {
    filtered = filtered.filter(it => it.status === status);
  }
  if (group && group !== "all") {
    const ng = normalizeVi(group);
    filtered = filtered.filter(it => normalizeVi(`${it.source_group_name} ${it.source_group_id} ${it.source_ref}`).includes(ng));
  }
  if (q && String(q).trim()) {
    const nq = normalizeVi(q.trim());
    filtered = filtered.filter(it =>
      normalizeVi(`${it.order_id} ${it.title} ${it.company_name} ${it.county} ${it.source_group_name} ${it.source_sender_name} ${it.source_sender_zalo} ${it.source_ref} ${it.message}`).includes(nq)
    );
  }
  return filtered;
}

function seedOfficerApplications() {
  const now = new Date(Date.now() - 25 * 60 * 1000).toISOString();
  runSql(
    `INSERT OR IGNORE INTO officer_applications (
      id, name, phone, zalo_name, email, password_hash, title, facebook_url, regions_json, bio,
      status, reject_reason, reviewed_by, reviewed_at, created_user_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', '', '', ?)`,
    [
      "app-seed-1",
      "Phạm Minh Tuấn",
      "0936889911",
      "Minh Tuấn XKLĐ Đài Loan",
      "tuantuyen@taiwanwork.vn",
      hashPassword("Canbo@123"),
      "Chuyên viên Tuyển dụng Đơn Công Xưởng & CNC",
      "https://facebook.com/minhtuan.xkld.dailoan",
      JSON.stringify(["Đài Bắc", "Đài Trung"]),
      "5 năm tuyển dụng lao động Đài Loan khu vực Đào Viên & Đài Trung, có sẵn 4 nhóm Zalo chủ xưởng & CTV.",
      now
    ]
  );
}

function formatOfficerApplication(row) {
  if (!row) return null;
  let regions = [];
  try { regions = JSON.parse(row.regions_json || "[]"); } catch {}
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    phone_masked: maskPhone(row.phone),
    zalo_name: row.zalo_name || row.name,
    zalo_url: `https://zalo.me/${row.phone}`,
    email: row.email || "",
    title: row.title || "Cán bộ tuyển dụng Đài Loan",
    facebook_url: row.facebook_url || "",
    regions: Array.isArray(regions) ? regions : [],
    bio: row.bio || "",
    status: row.status || "pending",
    reject_reason: row.reject_reason || "",
    reviewed_by: row.reviewed_by || "",
    reviewed_at: row.reviewed_at || "",
    created_user_id: row.created_user_id || "",
    created_at: row.created_at
  };
}

function getOfficerApplicationById(id) {
  return formatOfficerApplication(oneRow("SELECT * FROM officer_applications WHERE id = ?", [id]));
}

function getLatestApplicationByPhone(phone) {
  const digits = normalizePhone(phone);
  if (!digits) return null;
  const rows = allRows("SELECT * FROM officer_applications ORDER BY created_at DESC");
  const found = rows.find(r => normalizePhone(r.phone) === digits);
  return formatOfficerApplication(found);
}

function listOfficerApplications({ status = "all" } = {}) {
  const rows = allRows("SELECT * FROM officer_applications ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END, created_at DESC");
  let list = rows.map(formatOfficerApplication);
  if (status && status !== "all") {
    list = list.filter(a => a.status === status);
  }
  return list;
}

function createOfficerApplication(data = {}) {
  const name = String(data.name || "").trim();
  const digits = normalizePhone(data.phone || "");
  if (!name || name.length < 2) {
    const err = new Error("Vui lòng nhập họ và tên đầy đủ của cán bộ tuyển dụng.");
    err.status = 400;
    throw err;
  }
  if (digits.length < 9 || digits.length > 11 || !digits.startsWith("0")) {
    const err = new Error("Vui lòng nhập số điện thoại Việt Nam hợp lệ có đăng ký Zalo (VD: 09xxxxxxxx).");
    err.status = 400;
    throw err;
  }
  if (getUserByPhone(digits)) {
    const err = new Error("Số điện thoại Zalo này đã là tài khoản Cán bộ/Admin trong hệ thống. Vui lòng đăng nhập ngay.");
    err.status = 409;
    throw err;
  }
  const existingApp = getLatestApplicationByPhone(digits);
  if (existingApp && existingApp.status === "pending") {
    const err = new Error("Số điện thoại Zalo này đã gửi yêu cầu đăng ký và đang chờ Admin duyệt.");
    err.status = 409;
    throw err;
  }

  const email = String(data.email || "").trim().toLowerCase();
  if (email && getUserByEmail(email)) {
    const err = new Error("Email này đã tồn tại trong hệ thống. Bạn có thể bỏ trống email hoặc dùng email khác.");
    err.status = 409;
    throw err;
  }

  const regions = Array.isArray(data.regions)
    ? data.regions.filter(Boolean)
    : String(data.regions || "Đài Bắc").split(",").map(s => s.trim()).filter(Boolean);
  const id = `app-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 899)}`;
  const now = new Date().toISOString();
  const rawPass = String(data.password || "").trim() || "Canbo@123";

  runSql(
    `INSERT INTO officer_applications (
      id, name, phone, zalo_name, email, password_hash, title, facebook_url, regions_json, bio,
      status, reject_reason, reviewed_by, reviewed_at, created_user_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', '', '', ?)`,
    [
      id,
      name,
      digits,
      String(data.zalo_name || name).trim(),
      email,
      hashPassword(rawPass),
      String(data.title || "Cán bộ tuyển dụng Đài Loan").trim(),
      String(data.facebook_url || "").trim(),
      JSON.stringify(regions.length ? regions : ["Đài Bắc"]),
      String(data.bio || "").trim(),
      now
    ]
  );
  return getOfficerApplicationById(id);
}

function approveOfficerApplication(id, adminUser) {
  const row = oneRow("SELECT * FROM officer_applications WHERE id = ?", [id]);
  if (!row) {
    const err = new Error("Không tìm thấy yêu cầu đăng ký cán bộ.");
    err.status = 404;
    throw err;
  }
  if (row.status === "approved") {
    const existing = row.created_user_id ? getUserById(row.created_user_id) : getUserByPhone(row.phone);
    return {
      application: formatOfficerApplication(row),
      officer: formatUserPublic(existing, true)
    };
  }
  if (getUserByPhone(row.phone)) {
    const err = new Error("Số điện thoại Zalo này đã có tài khoản trong hệ thống.");
    err.status = 409;
    throw err;
  }

  const now = new Date().toISOString();
  const newUserId = `off-${Date.now().toString(36)}`;
  const digits = normalizePhone(row.phone);
  let userEmail = String(row.email || "").trim().toLowerCase();
  if (!userEmail || getUserByEmail(userEmail)) {
    userEmail = `cb.${digits}@taiwanwork.vn`;
    if (getUserByEmail(userEmail)) {
      userEmail = `cb.${digits}.${Date.now().toString(36)}@taiwanwork.vn`;
    }
  }
  const palette = ["#0d434e", "#0f766e", "#b45309", "#1d4ed8", "#9f1239", "#4338ca"];
  const color = palette[Math.floor(Math.random() * palette.length)];

  runSql(
    `INSERT INTO users (id, email, password_hash, role, name, title, phone, zalo_url, facebook_url, regions_json, avatar_url, avatar_color, bio, working_hours, created_at)
     VALUES (?, ?, ?, 'officer', ?, ?, ?, ?, ?, ?, '', ?, ?, '08:00 – 21:30 (T2 – CN)', ?)`,
    [
      newUserId,
      userEmail,
      row.password_hash,
      row.name,
      row.title || "Cán bộ tuyển dụng Đài Loan",
      digits,
      `https://zalo.me/${digits}`,
      row.facebook_url || "",
      row.regions_json || '["Đài Bắc"]',
      color,
      row.bio || "",
      now
    ]
  );

  runSql(
    `UPDATE officer_applications SET status='approved', reject_reason='', reviewed_by=?, reviewed_at=?, created_user_id=? WHERE id=?`,
    [adminUser?.name || "Admin", now, newUserId, id]
  );

  return {
    application: getOfficerApplicationById(id),
    officer: formatUserPublic(getUserById(newUserId), true)
  };
}

function rejectOfficerApplication(id, adminUser, reason = "") {
  const row = oneRow("SELECT * FROM officer_applications WHERE id = ?", [id]);
  if (!row) {
    const err = new Error("Không tìm thấy yêu cầu đăng ký cán bộ.");
    err.status = 404;
    throw err;
  }
  if (row.status === "approved") {
    const err = new Error("Yêu cầu này đã được duyệt thành tài khoản Cán bộ.");
    err.status = 400;
    throw err;
  }
  const now = new Date().toISOString();
  runSql(
    `UPDATE officer_applications SET status='rejected', reject_reason=?, reviewed_by=?, reviewed_at=? WHERE id=?`,
    [String(reason || "Hồ sơ chưa đạt yêu cầu xác minh.").trim(), adminUser?.name || "Admin", now, id]
  );
  return getOfficerApplicationById(id);
}

module.exports = {
  TAIWAN_REGIONS,
  INDUSTRIES,
  initDb,
  normalizePhone,
  listOfficers,
  getUserByEmail,
  getUserByPhone,
  getUserByIdentifier,
  getUserById,
  formatUserPublic,
  createOfficer,
  updateOfficer,
  queryOrders,
  getOrderById,
  createOrder,
  updateOrder,
  deleteOrder,
  listWatchSources,
  getWatchSourceById,
  createWatchSource,
  updateWatchSource,
  deleteWatchSource,
  getZaloConnection,
  saveZaloConnection,
  disconnectZaloConnection,
  listDiscoveredZaloGroups,
  syncSelectedZaloGroups,
  getZaloSetupStatus,
  createOfficerApplication,
  listOfficerApplications,
  getOfficerApplicationById,
  getLatestApplicationByPhone,
  approveOfficerApplication,
  rejectOfficerApplication,
  logIngest,
  listIngestLogs,
  queryPostingHistory
};
