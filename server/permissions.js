const ROLES = {
  super_admin: "Super Admin",
  manager: "Quản lý",
  recruiter: "Nhân viên tuyển dụng",
  editor: "Biên tập",
  viewer: "Chỉ xem"
};

/**
 * Hai vai trò thêm ở web hai tab (nâng cấp lần 2, duyệt ngày 31/12/2026). Cột users.role giữ vai trò cũ ít quyền nhất, vai trò mới ghi ở users.duty,
 * nên lỡ phải quay về bản cũ thì người đó chỉ còn quyền xem chứ không thừa quyền.
 */
const DUTIES = { web_admin: "Quản trị web", care: "Cán bộ chăm sóc" }, DUTY_BASE = "viewer";
const ROLES_TWO = { super_admin: ROLES.super_admin, manager: ROLES.manager, web_admin: DUTIES.web_admin, recruiter: ROLES.recruiter, care: DUTIES.care, editor: ROLES.editor, viewer: ROLES.viewer };

/** Quyền -> vai trò được phép. Vai trò không có tên ở đây thì bị từ chối. */
const PERMISSIONS = {
  "users.manage": ["super_admin"],
  "zalo.connect": ["super_admin"],
  /**
   * Tự nối một nick Zalo của mình và tự thêm nhóm mà nick đó đang ở trong, xem zalo/owners.js. Super Admin đã có zalo.connect.
   * Nhân viên tuyển dụng có sẵn quyền này từ 01/01/2027 (chủ dự án yêu cầu lúc 16:36), chỉ ở web hai tab, xem TWO_ONLY. Người khác thì cấp riêng.
   */
  "zalo.own": ["super_admin", "recruiter"],
  "settings.manage": ["super_admin", "web_admin"],
  /** Bật tắt khóa nguồn đơn, giao người cho đơn chưa có chủ. */
  "lock.manage": ["super_admin"],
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
  /** Đăng đơn mình phụ trách, không cần ai duyệt (chủ dự án yêu cầu 16:36 ngày 01/01/2027, chỉ web hai tab). Từng đơn do mayPost ở hai kho đơn kiểm. */
  "orders.publish_own": ["recruiter"],
  /** Đánh dấu "Đã tuyển xong" để gỡ đơn khỏi web khách, chỉ có ở bên Châu Âu. Nhân viên tuyển dụng chỉ làm được với đơn mình phụ trách, xem canFill ở server/europe/orders.js. */
  "orders.fill": ["super_admin", "manager", "recruiter", "editor"],
  "orders.archive": ["super_admin", "manager"],
  /**
   * Cán bộ bên nào cũng đăng nhập một lần là đăng được đơn ở cả hai bên (chủ dự án yêu cầu 19:36 và 19:57 ngày 01/01/2027, chỉ web hai tab). Sang bên kia thì chỉ với đơn mình phụ trách:
   * không thấy đơn, nguồn đơn, khách, nhóm Zalo, quy trình phí của người khác ở bên đó; muốn xử lý đơn của người khác thì gửi yêu cầu phối hợp.
   * Ai tự nối nick Zalo được thì thêm nhóm của mình ở cả hai bên (yêu cầu 19:58 cùng ngày). Xem visits và VISITING ở dưới, đường dẫn được vào ở both-sides.js.
   */
  "orders.both": ["super_admin", "manager", "recruiter", "editor"],
  /** Sửa đơn đang đăng mà mình phụ trách. Đổi người phụ trách, đăng, lưu trữ vẫn là việc của quản lý và biên tập. */
  "orders.edit_own": ["recruiter"],
  /** leads.own: thấy và chăm sóc khách của mình. leads.all: thấy mọi khách, chia khách, xóa theo yêu cầu. leads.export: tải danh sách khách ra Excel. */
  "leads.own": ["super_admin", "manager", "recruiter", "care"],
  "leads.all": ["super_admin", "manager"],
  "leads.export": ["super_admin", "manager"],
  /** insight.view: xem khách hỏi gì, số liệu ngày. insight.decide: duyệt hay bỏ đề xuất, vì duyệt là đổi lời trợ lý nói thay công ty. */
  "insight.view": ["super_admin", "manager", "web_admin"],
  "insight.decide": ["super_admin"],
  /** Tải báo cáo ở trang Số liệu, báo cáo ra Excel, CSV (chỉ web hai tab). Trong báo cáo không có tên, số điện thoại khách hay nguồn đơn. */
  "reports.export": ["super_admin", "manager"],
  /** Quy trình đóng phí bên Châu Âu, chỉ nội bộ: mọi cán bộ bên Châu Âu đọc được, quản lý sửa. */
  "fees.view": ["super_admin", "manager", "recruiter", "editor", "viewer"],
  "fees.manage": ["super_admin", "manager"],
  "audit.view": ["super_admin", "manager"]
};

/** Quyền mà các vai trò này chỉ có sẵn ở web hai tab. Ở web chính coi như không có, nên mọi chỗ hỏi quyền thay cho người dùng phải đi qua canIn. */
const TWO_ONLY = { "zalo.own": ["recruiter"], "orders.publish_own": ["recruiter"], "orders.both": ["super_admin", "manager", "recruiter", "editor"] };

/** Hai bên làm việc riêng: cán bộ bên nào chỉ thấy đơn, khách, nhật ký và tên cán bộ của bên đó. Vai trò nói được làm gì, bên (users.market) nói được thấy bên nào. */
const MARKETS = { dai_loan: "Đài Loan", chau_au: "Châu Âu" };
/** Super Admin và Quản lý web (một quản lý có market = "all") thấy cả hai bên. */
const seesAll = u => !!u && (u.role === "super_admin" || u.market === "all");
const inMarket = (u, market) => !!u && !!MARKETS[market] && (seesAll(u) || u.market === market);
const marketsOf = u => Object.keys(MARKETS).filter(m => inMarket(u, m));
/** Cán bộ bên này sang bên kia làm đơn của mình. Không phải người của bên đó, nên mọi chỗ hỏi inMarket vẫn trả lời không. */
const visits = (u, market) => !!u && !!MARKETS[market] && !!MARKETS[u.market] && !inMarket(u, market) && can(u, "orders.both");
/** Phụ trách được đơn, khách của bên này: người của bên đó, hoặc người sang đăng đơn của mình. */
const serves = (u, market) => inMarket(u, market) || visits(u, market), visitsOf = u => Object.keys(MARKETS).filter(m => visits(u, m));
/** Những bên có thể có khách, phiếu, việc của người này. Đang xem bên mình thì kèm cả bên kia, vì ở đó chỉ có việc của chính họ. Nơi gọi phải tự lọc phần bên kia theo người phụ trách. */
const reachOf = (u, side = "") => [...marketsOf(u).filter(m => !side || m === side), ...visitsOf(u)];
/** Khi đang làm ở tab bên kia (who.visiting, do route() ở app.js đặt) thì chỉ còn các việc này, và chỉ với đơn của mình. Quyền bên trái có khi người đó có một trong các quyền bên phải. */
const VISITING = {
  "orders.both": ["orders.both"], "orders.view": ["orders.view"], "orders.create": ["orders.create"], "orders.edit_unpublished": ["orders.edit_unpublished"], "orders.edit_own": ["orders.edit_own", "orders.edit_published"],
  "orders.publish_own": ["orders.publish_own", "orders.publish"], "orders.fill": ["orders.fill"], "orders.archive": ["orders.archive"], "leads.own": ["leads.own"],
  "scan.view": ["scan.view"], "scan.run": ["scan.run"], "zalo.own": ["zalo.own"]
};

/**
 * Quyền Super Admin bật tắt được cho từng người ở web hai tab. needs: phải có quyền đó trước. see: quyền xem, còn lại là việc làm được. only: chỉ có ở một bên.
 * Quyền không có trong bảng này chỉ thuộc Super Admin và không cấp cho ai được: tài khoản, khóa nguồn đơn, nick Zalo của mọi người, sao lưu, máy chủ, duyệt đề xuất.
 */
const GRANTS = {
  "orders.view": { group: "Đơn hàng", label: "Xem danh sách đơn trong trang quản trị", see: true },
  "orders.create": { group: "Đơn hàng", label: "Nhập đơn mới", note: "gõ tay, dán tin, tải ảnh và tệp", needs: "orders.view" },
  "orders.edit_unpublished": { group: "Đơn hàng", label: "Sửa đơn chờ duyệt", needs: "orders.view" },
  "orders.edit_own": { group: "Đơn hàng", label: "Sửa đơn đang đăng do mình phụ trách", needs: "orders.edit_unpublished" },
  "orders.edit_published": { group: "Đơn hàng", label: "Sửa đơn của mọi cán bộ", note: "kể cả đơn đang đăng", needs: "orders.edit_unpublished" },
  "orders.publish": { group: "Đơn hàng", label: "Duyệt và đăng đơn", note: "muốn đăng đơn của người khác thì bật thêm Sửa đơn của mọi cán bộ", needs: "orders.edit_unpublished" },
  "orders.publish_own": { group: "Đơn hàng", label: "Tự đăng đơn mình phụ trách", note: "không cần ai duyệt, khi đơn đủ các trường bắt buộc trong Cài đặt; đơn từ nhóm Zalo của người này cũng tự lên web", needs: "orders.edit_unpublished" },
  "orders.both": { group: "Đơn hàng", label: "Đăng đơn ở cả hai bên Đài Loan, Châu Âu", note: "sang bên kia chỉ thấy và làm đơn, nhóm Zalo của chính mình; không thấy đơn, nguồn đơn, khách của bên đó", needs: "orders.create" },
  "orders.fill": { group: "Đơn hàng", label: "Đánh dấu Đã tuyển xong", note: "đơn mình phụ trách", needs: "orders.view", only: "chau_au" },
  "orders.archive": { group: "Đơn hàng", label: "Lưu trữ và khôi phục đơn", note: "đơn của người khác thì bật thêm Sửa đơn của mọi cán bộ", needs: "orders.view" },
  "scan.view": { group: "Nhóm Zalo", label: "Xem nhóm Zalo và kết quả lấy đơn", see: true },
  "scan.run": { group: "Nhóm Zalo", label: "Bấm lấy đơn từ nhóm Zalo", needs: "scan.view" },
  "groups.manage": { group: "Nhóm Zalo", label: "Thêm, gỡ nhóm Zalo và giao người phụ trách", needs: "scan.view" },
  "zalo.own": { group: "Nhóm Zalo", label: "Tự nối nick Zalo", note: "một nick của mình, tự thêm nhóm mà nick đó đang ở trong", needs: "scan.view" },
  "leads.own": { group: "Khách hàng", label: "Chăm sóc khách được giao" },
  "leads.all": { group: "Khách hàng", label: "Quản lý mọi khách", note: "xem danh sách, chia khách, xóa theo yêu cầu của khách", needs: "leads.own" },
  "leads.export": { group: "Khách hàng", label: "Tải danh sách khách ra Excel", needs: "leads.all" },
  "insight.view": { group: "Báo cáo", label: "Xem Khách hỏi gì và số liệu", see: true },
  "reports.export": { group: "Báo cáo", label: "Tải báo cáo ra Excel, CSV", note: "báo cáo đơn, cán bộ, người lao động; không có tên, số điện thoại khách" },
  "audit.view": { group: "Báo cáo", label: "Xem nhật ký hoạt động", note: "trong đó có tên, số điện thoại cán bộ cùng bên", see: true },
  "fees.view": { group: "Quy trình đóng phí", label: "Đọc quy trình đóng phí", see: true, only: "chau_au" },
  "fees.manage": { group: "Quy trình đóng phí", label: "Sửa quy trình đóng phí", needs: "fees.view", only: "chau_au" },
  "settings.manage": { group: "Cài đặt", label: "Đổi cài đặt web", note: "liên hệ, thông tin công ty, tự đăng đơn, trợ lý; không gồm tài khoản, khóa nguồn đơn, sao lưu" }
};
/** Việc chỉ Super Admin làm được, để nói rõ trong phần xem trước. */
const ADMIN_ONLY = "Tài khoản và quyền, khóa nguồn đơn, nick Zalo của mọi người, sao lưu, máy chạy web, duyệt đề xuất";

/** Vai trò đang dùng: vai trò mới (duty) nếu có, không thì vai trò cũ. */
const roleOf = u => (u.duty && DUTIES[u.duty] ? u.duty : u.role);
/** Các quyền bật, tắt riêng cho người này, khác với mặc định của vai trò. Super Admin luôn đủ quyền nên không có phần này. */
function ownGrants(u) {
  if (!u || !u.perms_json || u.role === "super_admin") return {};
  try { return Object.fromEntries(Object.entries(JSON.parse(u.perms_json)).filter(([k, v]) => GRANTS[k] && typeof v === "boolean")); } catch { return {}; }
}

/** who: một dòng trong bảng users, hay tên vai trò khi chỉ hỏi mặc định của vai trò. */
function can(who, permission) {
  const allowed = PERMISSIONS[permission]; if (!who || !Array.isArray(allowed)) return false;
  if (typeof who === "string") return allowed.includes(who);
  if (who.visiting) { const { visiting, ...home } = who; return (VISITING[permission] || []).some(p => can(home, p)); }
  const own = GRANTS[permission] ? ownGrants(who)[permission] : undefined; if (own !== undefined) return own;
  // Người đã bị tắt riêng quyền nền thì quyền mới thêm cho vai trò không tự bật lại cho họ.
  return allowed.includes(roleOf(who)) && (!TWO_ONLY[permission] || roleOf(who) === "super_admin" || can(who, GRANTS[permission].needs));
}
/** Như can, nhưng biết đang hỏi ở web nào. two: web hai tab. */
const canIn = (two, who, permission) => can(who, permission) && (two || !(TWO_ONLY[permission] || []).includes(typeof who === "string" ? who : roleOf(who)));

function permissionsOf(who, two = true) {
  return Object.keys(PERMISSIONS).filter(p => canIn(two, who, p));
}

module.exports = { ROLES, ROLES_TWO, DUTIES, DUTY_BASE, PERMISSIONS, GRANTS, TWO_ONLY, ADMIN_ONLY, MARKETS, can, canIn, roleOf, ownGrants, permissionsOf, seesAll, inMarket, marketsOf, visits, serves, visitsOf, reachOf };
