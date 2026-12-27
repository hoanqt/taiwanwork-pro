/**
 * Quy trình đóng phí bên Châu Âu, chỉ nội bộ. Số tiền do công ty nhập; đợt nào chưa nhập thì hiện "Chưa nhập", web không tự điền.
 * Trợ lý không đọc phần này khi trả lời khách hay cộng tác viên.
 */
const { AppError } = require("../errors");
const { can } = require("../permissions");
const { countryName } = require("./constants");
const SIDE = "chau_au", STEP = { name: 100, when: 200, amount: 120, how: 200, refund: 300 };
const line = (v, max) => String(v ?? "").replace(/[ \t]+/g, " ").trim().slice(0, max);

class EuFeeService {
  constructor({ db, audit, users }) { Object.assign(this, { db, audit, users }); }
  _need(id) { const p = this.db.get("SELECT * FROM eu_fee_plans WHERE id=? AND archived=0", Number(id) || 0); if (!p) throw new AppError(404, "Không tìm thấy quy trình đóng phí."); return p; }

  _staff() { return this.users.listFor([SIDE]).filter(u => u.status === "active" && u.market === SIDE); }
  _view(p, actor, staff) {
    const reads = new Map(this.db.all("SELECT * FROM eu_fee_reads WHERE plan_id=?", p.id).map(r => [r.user_id, r])), done = id => (reads.get(id) || {}).version === p.version;
    const { steps_json, archived, ...rest } = p;
    return { ...rest, steps: JSON.parse(steps_json), read: done(actor.id), orders: this.db.get("SELECT COUNT(*) AS n FROM eu_orders WHERE fee_plan_id=? AND status IN ('published','pending')", p.id).n, ...(can(actor.role, "fees.manage") ? { readers: staff.map(u => ({ name: u.name, read: done(u.id) })) } : {}) };
  }
  list(actor) { const staff = this._staff(); return this.db.all("SELECT * FROM eu_fee_plans WHERE archived=0 ORDER BY updated_at DESC, id DESC").map(p => this._view(p, actor, staff)); }
  get(actor, id) { return this._view(this._need(id), actor, this._staff()); }
  unread(actor) { return this.db.get("SELECT COUNT(*) AS n FROM eu_fee_plans p WHERE p.archived=0 AND NOT EXISTS (SELECT 1 FROM eu_fee_reads r WHERE r.plan_id=p.id AND r.user_id=? AND r.version=p.version)", actor.id).n; }

  /** Lưu là một bản mới: mọi người phải bấm Đã đọc lại. */
  save(actor, id, data) {
    const cur = id ? this._need(id) : null, now = new Date().toISOString();
    if (cur && data.version !== undefined && Number(data.version) !== cur.version) throw new AppError(409, "Quy trình này vừa được người khác sửa. Hãy mở lại để xem bản mới nhất.", "STALE");
    const name = line(data.name, 120); if (name.length < 2) throw new AppError(400, "Hãy đặt tên cho quy trình, ví dụ: Hy Lạp, nông nghiệp.");
    const country = countryName(data.country); if (data.country && !country) throw new AppError(400, "Nước không hợp lệ.");
    const steps = (Array.isArray(data.steps) ? data.steps : []).slice(0, 12).map(s => Object.fromEntries(Object.entries(STEP).map(([k, max]) => [k, line(s && s[k], max)]))).filter(s => Object.values(s).some(Boolean));
    if (!steps.length) throw new AppError(400, "Quy trình cần ít nhất một đợt."); const bad = steps.findIndex(s => !s.name); if (bad >= 0) throw new AppError(400, `Đợt ${bad + 1} chưa có tên.`);
    const row = { name, country: country || null, notice: String(data.notice || "").trim().slice(0, 1500), steps_json: JSON.stringify(steps), updated_by: actor.name, updated_at: now };
    return this.db.tx(() => {
      let pid = cur && cur.id;
      if (cur) this.db.update("eu_fee_plans", { ...row, version: cur.version + 1 }, "id=?", cur.id); else pid = this.db.insert("eu_fee_plans", { ...row, created_at: now });
      this.audit.write(actor, cur ? "Sửa quy trình đóng phí" : "Thêm quy trình đóng phí", name, cur ? { steps: JSON.parse(cur.steps_json), notice: cur.notice } : null, { steps, notice: row.notice }, SIDE);
      this._read(actor, pid); return this.get(actor, pid);
    });
  }
  _read(actor, id) { const p = this._need(id); this.db.run("INSERT INTO eu_fee_reads (plan_id,user_id,version,at) VALUES (?,?,?,?) ON CONFLICT(plan_id,user_id) DO UPDATE SET version=excluded.version, at=excluded.at", p.id, actor.id, p.version, new Date().toISOString()); }
  markRead(actor, id) { this._read(actor, id); return this.get(actor, id); }
  archive(actor, id) {
    return this.db.tx(() => { const p = this._need(id); this.db.update("eu_fee_plans", { archived: 1, updated_at: new Date().toISOString() }, "id=?", p.id); this.db.run("UPDATE eu_orders SET fee_plan_id=NULL WHERE fee_plan_id=?", p.id); this.audit.write(actor, "Cất quy trình đóng phí", p.name, null, null, SIDE); return { ok: true }; });
  }
}
module.exports = { EuFeeService };
