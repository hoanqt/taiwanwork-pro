const ROLES = {
  super_admin: "Super Admin",
  manager: "Quản lý",
  recruiter: "Nhân viên tuyển dụng",
  editor: "Biên tập",
  viewer: "Chỉ xem"
};

/** Quyền -> vai trò được phép. Vai trò không có tên ở đây thì bị từ chối. */
const PERMISSIONS = {
  "users.manage": ["super_admin"],
  "zalo.connect": ["super_admin"],
  "settings.manage": ["super_admin"],
  "backup.manage": ["super_admin"],
  "system.manage": ["super_admin"],
  "groups.manage": ["super_admin", "manager"],
  "scan.run": ["super_admin", "manager", "recruiter"],
  "scan.view": ["super_admin", "manager", "recruiter", "editor", "viewer"],
  "orders.view": ["super_admin", "manager", "recruiter", "editor", "viewer"],
  "orders.create": ["super_admin", "manager", "recruiter", "editor"],
  "orders.edit_unpublished": ["super_admin", "manager", "recruiter", "editor"],
  "orders.edit_published": ["super_admin", "manager", "editor"],
  "orders.publish": ["super_admin", "manager", "editor"],
  /** Đánh dấu "Đã tuyển xong" để gỡ đơn khỏi web khách, chỉ có ở bên Châu Âu. Nhân viên tuyển dụng chỉ làm được với đơn mình phụ trách, xem canFill ở server/europe/orders.js. */
  "orders.fill": ["super_admin", "manager", "recruiter", "editor"],
  "orders.archive": ["super_admin", "manager"],
  /** Sửa đơn đang đăng mà mình phụ trách. Đổi người phụ trách, đăng, lưu trữ vẫn là việc của quản lý và biên tập. */
  "orders.edit_own": ["recruiter"],
  /** leads.own: thấy và chăm sóc khách của mình. leads.all: thấy mọi khách, chia khách, xóa theo yêu cầu, xuất Excel. */
  "leads.own": ["super_admin", "manager", "recruiter"],
  "leads.all": ["super_admin", "manager"],
  /** insight.view: xem khách hỏi gì, số liệu ngày. insight.decide: duyệt hay bỏ đề xuất, vì duyệt là đổi lời trợ lý nói thay công ty. */
  "insight.view": ["super_admin", "manager"],
  "insight.decide": ["super_admin"],
  /** Quy trình đóng phí bên Châu Âu, chỉ nội bộ: mọi cán bộ bên Châu Âu đọc được, quản lý sửa. */
  "fees.view": ["super_admin", "manager", "recruiter", "editor", "viewer"],
  "fees.manage": ["super_admin", "manager"],
  "audit.view": ["super_admin", "manager"]
};

/** Hai bên làm việc riêng: cán bộ bên nào chỉ thấy đơn, khách, nhật ký và tên cán bộ của bên đó. Vai trò nói được làm gì, bên (users.market) nói được thấy bên nào. */
const MARKETS = { dai_loan: "Đài Loan", chau_au: "Châu Âu" };
/** Super Admin và Quản lý web (một quản lý có market = "all") thấy cả hai bên. */
const seesAll = u => !!u && (u.role === "super_admin" || u.market === "all");
const inMarket = (u, market) => !!u && !!MARKETS[market] && (seesAll(u) || u.market === market);
const marketsOf = u => Object.keys(MARKETS).filter(m => inMarket(u, m));

function can(role, permission) {
  const allowed = PERMISSIONS[permission];
  return Array.isArray(allowed) && allowed.includes(role);
}

function permissionsOf(role) {
  return Object.keys(PERMISSIONS).filter(p => can(role, p));
}

module.exports = { ROLES, PERMISSIONS, MARKETS, can, permissionsOf, seesAll, inMarket, marketsOf };
