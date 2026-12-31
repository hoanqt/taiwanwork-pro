const SECRET_FIELDS = /password|token|cookie|secret|credential/i;

function scrub(value) {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value, (k, v) => (SECRET_FIELDS.test(k) ? "[ẩn]" : v));
}

class AuditLog {
  /** also: nơi khác muốn biết từng việc vừa ghi, xem server/order-history.js. */
  constructor(db) { this.db = db; this.also = null; }

  /** market: việc thuộc bên nào, để quản lý bên này không đọc được nhật ký bên kia. Không nói rõ thì theo bên của người làm. */
  write(actor, action, target = "", before = null, after = null, market = "") {
    const at = new Date().toISOString();
    this.db.insert("audit_logs", {
      at,
      user_id: actor?.id || null,
      user_name: actor?.name || "Hệ thống",
      action,
      target: String(target || ""),
      before_json: scrub(before),
      after_json: scrub(after),
      ip: actor?.ip || "",
      market: market || (actor?.market === "chau_au" ? "chau_au" : "dai_loan")
    });
    if (this.also) this.also({ at, actor, action, target: String(target || ""), before, after });
  }

  list({ q = "", page = 1, size = 50, markets = ["dai_loan"], open = true } = {}) {
    const like = `%${String(q).trim()}%`;
    // open = false: người đọc không được xem nguồn đơn, nên tìm theo tên nhóm, tên tệp cũng không ra.
    const where = `(? = '%%' OR user_name LIKE ? OR action LIKE ? OR (target LIKE ? ${open ? "" : "AND target GLOB '*#[0-9]*)'"})) AND market IN (SELECT value FROM json_each(?))`;
    const args = [like, like, like, like, JSON.stringify(markets)];
    const total = this.db.get(`SELECT COUNT(*) AS n FROM audit_logs WHERE ${where}`, ...args).n;
    const rows = this.db.all(
      `SELECT * FROM audit_logs WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, ...args, size, (page - 1) * size
    ).map(({ before_json, after_json, ...r }) => ({
      ...r, before: before_json ? JSON.parse(before_json) : null, after: after_json ? JSON.parse(after_json) : null
    }));
    return { total, page, size, rows };
  }
}

module.exports = { AuditLog };
