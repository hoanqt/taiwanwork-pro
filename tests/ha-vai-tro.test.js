/** Hạ vai trò theo yêu cầu, làm một lần (server/role-request.js). Tên, số tự đặt. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { moWeb } = require("./mo-web");
const { roleRequest } = require("../server/role-request");

const PASS = "mat-ma-thu-8642", LOGINS = ["2026-12-28T04:28", "2026-12-28T09:31"];
/** Bốn Super Admin: hai người cần hạ (H1, H2), một người từng đăng nhập (G1), một người chưa đăng nhập lần nào (G2). */
async function boot(t) {
  const w = await moWeb(t), { db, users } = w.sys; db.run("UPDATE users SET role='recruiter', market='dai_loan' WHERE id=(SELECT id FROM users WHERE name='Giám Đốc Thử')");
  const at = { H1: "2026-12-28T04:28:11.000Z", H2: "2026-12-28T09:31:45.000Z", G1: "2026-12-27T08:41:02.000Z", G2: null }, id = {};
  for (const [i, k] of Object.keys(at).entries()) { const u = await users.create({ id: "", name: "Thử" }, { name: `Người ${k}`, phone: `090000070${i}`, role: "super_admin", market: "all", password: PASS }, { mustChange: false }); id[k] = u.id; db.run("UPDATE users SET last_login_at=? WHERE id=?", at[k], u.id); }
  return { w, db, users, id, tick: roleRequest({ db, users, logins: LOGINS }), role: k => { const u = users.byId(id[k]); return `${u.role} ${u.market}`; } };
}
const LOW = "recruiter dai_loan", TOP = "super_admin all";

test("Hạ đúng hai tài khoản; tài khoản thứ hai chờ tới khi một Super Admin khác đăng nhập được", async t => {
  const { w, db, users, id, tick, role } = await boot(t); tick(); tick();
  assert.deepEqual(["H1", "H2", "G1", "G2"].map(role), [LOW, TOP, TOP, TOP]);
  // Chính người đang chờ hạ đăng nhập lại thì chưa tính là có người giữ quyền.
  await w.call("POST", "/auth/login", { body: { phone: "0900000701", password: PASS } }); tick(); assert.equal(role("H2"), TOP);
  const s = await w.call("POST", "/auth/login", { body: { phone: "0900000703", password: PASS } }); assert.equal(s.status, 200); tick(); assert.deepEqual(["H1", "H2", "G1", "G2"].map(role), [LOW, LOW, TOP, TOP]);
  assert.equal(db.all("SELECT * FROM audit_logs WHERE action='Đổi vai trò' AND user_name='Theo yêu cầu của chủ dự án'").length, 2, "nhật ký ghi đủ hai lần đổi");
  // Super Admin nâng lại thì web không hạ thêm lần nữa, kể cả khi mở lại máy.
  users.update({ id: id.G1, name: "G1" }, id.H1, { role: "super_admin", market: "all" }); db.run("UPDATE users SET last_login_at='2026-12-28T04:28:30.000Z' WHERE id=?", id.H1); tick(); roleRequest({ db, users, logins: LOGINS })(); assert.equal(role("H1"), TOP);
});

test("Không nhận ra đúng hai tài khoản, hoặc quá hạn chờ, thì không đổi gì", async t => {
  const a = await boot(t); a.db.run("UPDATE users SET last_login_at='2026-12-29T01:00:00.000Z' WHERE id=?", a.id.H2); a.tick(); assert.deepEqual(["H1", "H2"].map(a.role), [TOP, TOP]); a.db.run("UPDATE users SET last_login_at='2026-12-28T09:31:00.000Z' WHERE id=?", a.id.H2); a.tick(); assert.deepEqual(["H1", "H2"].map(a.role), [TOP, TOP], "chỉ xét một lần");
  const b = await boot(t); b.tick(); const late = roleRequest({ db: b.db, users: b.users, logins: LOGINS, now: () => Date.now() + 15 * 86400e3 }); late(); b.db.run("UPDATE users SET last_login_at=? WHERE id=?", new Date(Date.now() + 16 * 86400e3).toISOString(), b.id.G2); late(); assert.equal(b.role("H2"), TOP);
});
