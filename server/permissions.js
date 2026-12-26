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
  "orders.archive": ["super_admin", "manager"],
  /** Sửa đơn đang đăng mà mình phụ trách. Đổi người phụ trách, đăng, đóng, lưu trữ vẫn là việc của quản lý và biên tập. */
  "orders.edit_own": ["recruiter"],
  /** leads.own: thấy và chăm sóc khách của mình. leads.all: thấy mọi khách, chia khách, xóa theo yêu cầu, xuất Excel. */
  "leads.own": ["super_admin", "manager", "recruiter"],
  "leads.all": ["super_admin", "manager"],
  /** insight.view: xem khách hỏi gì, số liệu ngày. insight.decide: duyệt hay bỏ đề xuất, vì duyệt là đổi lời trợ lý nói thay công ty. */
  "insight.view": ["super_admin", "manager"],
  "insight.decide": ["super_admin"],
  "audit.view": ["super_admin", "manager"]
};

function can(role, permission) {
  const allowed = PERMISSIONS[permission];
  return Array.isArray(allowed) && allowed.includes(role);
}

function permissionsOf(role) {
  return Object.keys(PERMISSIONS).filter(p => can(role, p));
}

module.exports = { ROLES, PERMISSIONS, can, permissionsOf };
