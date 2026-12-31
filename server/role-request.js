/**
 * Việc làm một lần, chỉ ở web hai tab: chủ dự án nhờ hạ hai tài khoản Super Admin xuống Nhân viên tuyển dụng bên Đài Loan (18:43 đến 18:50 ngày 31/12/2026).
 * Kho mã công khai nên không ghi tên hay số điện thoại; hai tài khoản được nhận ra bằng phút đăng nhập gần nhất. Không khớp đúng hai tài khoản thì không làm gì.
 * Không để công ty mất đường vào quản trị: tài khoản thứ hai chỉ bị hạ sau khi một Super Admin khác vừa đăng nhập được. Quá 14 ngày chưa ai đăng nhập thì thôi.
 * Mỗi tài khoản chỉ bị hạ một lần: sau này Super Admin nâng lại thì web không đụng tới nữa. Làm xong rồi thì xóa tệp này được.
 */
const KEY = "viec_ha_vai_tro", LOGINS = ["2026-12-28T04:28", "2026-12-28T09:31"], DAYS = 14, BY = { id: "", name: "Theo yêu cầu của chủ dự án" }, TO = { role: "recruiter", market: "dai_loan" };

function roleRequest({ db, users, log = () => {}, now = Date.now, logins = LOGINS }) {
  const admins = () => db.all("SELECT id, last_login_at FROM users WHERE role='super_admin' AND status='active'");
  const read = () => { const r = db.get("SELECT value FROM settings WHERE key=?", KEY); return r ? JSON.parse(r.value) : null; };
  const save = s => db.run("INSERT INTO settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at", KEY, JSON.stringify(s), new Date(now()).toISOString());
  const lower = id => { if (admins().some(u => u.id === id)) users.update(BY, id, TO); };
  return function tick() {
    let s = read();
    if (!s) {
      const list = admins(), hit = logins.map(m => list.filter(u => String(u.last_login_at || "").startsWith(m))), fit = hit.every(x => x.length === 1) && list.length > logins.length;
      s = { at: new Date(now()).toISOString(), wait: fit ? hit[1][0].id : "" }; db.tx(() => { save(s); if (fit) lower(hit[0][0].id); }); log(fit ? "Đã hạ một tài khoản theo yêu cầu, tài khoản còn lại chờ Super Admin khác đăng nhập." : "Không nhận ra đúng các tài khoản cần hạ vai trò nên không đổi gì.");
    }
    if (!s.wait) return;
    if (now() - Date.parse(s.at) > DAYS * 86400e3) return save({ ...s, wait: "" });
    if (!admins().some(u => u.id !== s.wait && u.last_login_at > s.at)) return;
    db.tx(() => { lower(s.wait); save({ ...s, wait: "" }); }); log("Đã hạ tài khoản còn lại theo yêu cầu.");
  };
}
module.exports = { roleRequest };
