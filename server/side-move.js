/**
 * Chuyển đơn châu Âu, nước khác nằm ở tab Đài Loan sang bên Châu Âu (chủ dự án yêu cầu 19:36 ngày 01/01/2027, chỉ web hai tab). Chỉ chuyển khi có người bấm; web không tự chuyển.
 * Tin gốc được đọc lại bằng bộ đọc của bên Châu Âu; ô người đã sửa tay ở bên Đài Loan thì giữ, ô bên kia đọc ra trống thì lấy từ đơn cũ. Đơn mới vào Chờ duyệt, đơn cũ vào Lưu trữ, không xóa gì.
 * Tên nhóm Zalo, người gửi tin không mang sang, vì hai bên không thấy nhóm của nhau.
 */
const fs = require("fs");
const { AppError } = require("./errors");
const { eachOrder } = require("./order-list");
const { inMarket, serves } = require("./permissions");
const { INDUSTRIES } = require("./europe/constants");
const { citiesIn } = require("./europe/where");

const FROM = "dai_loan", TO = "chau_au";
/** Ô bên Đài Loan và ô tương ứng bên Châu Âu. Lương Đài tệ, huyện, vùng không mang sang. */
const SAME = ["title", "total_slots", "age_min", "age_max", "height_male", "height_female", "weight_male", "weight_female", "gender", "overtime_text", "housing_text", "contract_text", "interview_type", "approval_no", "requirements", "health_text", "deadline", "interview_date", "experience_required", "couple_friendly", "fee_text", "fee_internal", "supplier", "urgent"];

class SideMove {
  constructor({ db, audit, users, lock, orders, euOrders, intake, euIntake, log = () => {} }) { Object.assign(this, { db, audit, users, lock, orders, euOrders, intake, euIntake, log }); }

  /** ids: một hay nhiều đơn. Trả về { ok, failed, moved: [{ id, code, items: [{ result, order_id, code, title, reason }] }] }. */
  move(actor, ids) {
    if (!serves(actor, TO)) throw new AppError(403, "Tài khoản của anh/chị chưa đăng được đơn ở bên Châu Âu. Nhờ Super Admin bật quyền Đăng đơn ở cả hai bên.", "FORBIDDEN");
    const moved = [], r = eachOrder(this.orders, ids, id => { const m = this.one(actor, id); moved.push(m); return m; }); return { ...r, moved };
  }

  _values(o) {
    const out = Object.fromEntries(SAME.map(k => [k, o[k]])), country = this.orders.abroad(o), place = String(o.location_detail || "");
    out.employer = o.company_name; out.summary = o.summary; if (INDUSTRIES.includes(o.industry)) out.industry = o.industry;
    if (country !== "nước khác") out.country = country; out.city = citiesIn(place)[0] || (country ? place.split(/\s*[,–-]\s*/).filter(x => x && x.toLowerCase() !== country.toLowerCase()).join(", ") : place).slice(0, 120); return out;
  }
  /** Ô người đã sửa tay ở bên Đài Loan, tính theo tên ô bên Châu Âu. */
  _byHand(o) {
    const done = new Set(); for (const r of this.db.all("SELECT after_json FROM audit_logs WHERE action='Sửa đơn' AND market=? AND target LIKE ?", FROM, `%(#${o.id})`)) for (const k of Object.keys(JSON.parse(r.after_json || "{}"))) done.add({ company_name: "employer", location_detail: "city" }[k] || k); return done;
  }

  one(actor, id) {
    const o = this.orders.byId(id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); this.orders.assertCanEdit(actor, o); this.lock.need(FROM, o); this.lock.guardEdit(actor, FROM, o);
    if (!this.orders.abroad(o)) throw new AppError(409, "Đơn này là đơn Đài Loan, không chuyển sang bên Châu Âu. Nếu là đơn nước khác, hãy ghi tên nước vào ô Nơi làm việc rồi bấm lại.", "NOT_ABROAD");
    // Người phụ trách giữ nguyên. Đơn chưa có ai phụ trách thì chỉ người quản lý cả hai bên chuyển được, để chuyển bên không thành cách tự nhận đơn.
    const owner = this.users.byId(this.lock.owner(FROM, o)), officer = owner && owner.status === "active" && serves(owner, TO) ? owner.id : null;
    if (!officer && !inMarket(actor, TO)) throw new AppError(403, "Đơn này chưa có người phụ trách. Nhờ Super Admin giao người rồi mới chuyển.", "NOT_YOURS");
    return this.db.tx(() => {
      const mine = this._values(o), hand = this._byHand(o), raw = String(o.raw_text || "").trim(), from = { source: o.intake === "file" || this.intake._names(o.id).length ? "file" : "paste", officer_id: officer, supplier: o.supplier || "", posted_at: o.posted_at || null, moved: true, ...(o.source === "zalo" ? {} : { source_name: o.source_name || "", source_officer: o.source_officer || "" }) };
      let r = raw.length >= 20 ? this.euIntake.read(actor, raw, from) : { status: "none", items: [] };
      if (r.status !== "done" || !r.items.length) { const c = this.euOrders.createRead(actor, { order: { ...mine }, warnings: ["Đơn chuyển từ bên Đài Loan, hãy xem lại từng ô."] }, { ...from, raw_text: raw }); r = { items: [{ result: c.result, order_id: c.order.id, code: c.order.code, title: c.order.title, reason: c.reason }] }; }
      const fresh = r.items.filter(i => i.result === "pending"), ids = fresh.map(i => i.order_id);
      if (fresh.length === 1) this._fill(actor, ids[0], mine, hand); if (!officer) for (const i of ids) this.db.run("UPDATE eu_orders SET created_id='' WHERE id=?", i); // chưa giao ai thì vẫn là chưa giao ai
      for (const i of fresh) i.title = this.euOrders.byId(i.order_id).title; this._files(actor, o, ids, officer);
      const to = r.items.map(i => i.code).join(", "), why = `Chuyển sang bên Châu Âu, nước khác: ${to}`;
      this.db.update("orders", { status: "archived", status_before_archive: o.status, archived_reason: why, version: o.version + 1, updated_at: new Date(this.orders.now()).toISOString() }, "id=?", o.id);
      this.audit.write(actor, "Chuyển đơn sang bên Châu Âu", `${o.code} (#${o.id})`, { status: o.status }, { status: "archived", reason: why });
      for (const i of r.items) this.audit.write(actor, "Nhận đơn từ bên Đài Loan", `${i.code} (Châu Âu #${i.order_id})`, null, null, TO);
      return { id: o.id, code: o.code, items: r.items };
    });
  }
  /** Điền nốt các ô bên Châu Âu đọc ra trống, và trả lại ô người đã sửa tay. Ô nào không hợp lệ ở bên kia thì bỏ qua, không làm hỏng cả lần chuyển. */
  _fill(actor, id, mine, hand) {
    const now = this.euOrders.byId(id), blank = v => v === null || v === undefined || v === "", patch = {};
    for (const [k, v] of Object.entries(mine)) if (!blank(v) && !(k === "urgent" && !v) && now[k] !== v && (blank(now[k]) || (k === "urgent" && !now[k]) || hand.has(k))) patch[k] = v;
    if (!Object.keys(patch).length) return; try { this.euOrders.update(actor, id, patch); } catch (err) { if (!err.status) throw err; for (const [k, v] of Object.entries(patch)) try { this.euOrders.update(actor, id, { [k]: v }); } catch (e) { if (!e.status) throw e; } }
  }
  /** Tệp gốc: chép sang kho tệp bên Châu Âu. Khách xem được hay không thì bên đó soi lại từ đầu. */
  _files(actor, o, ids, officer) {
    if (ids.length) for (const f of this.intake._names(o.id).filter(f => f.on_disk)) {
      let buf = null; try { buf = fs.readFileSync(this.intake._path(f)); } catch { this.log(`Chuyển đơn #${o.id}: tệp #${f.id} không còn trên máy.`); continue; }
      const n = this.euIntake._store(buf, { name: f.name, source: "upload", status: "done", ocr: f.ocr ? 1 : 0, user_id: officer, created_by: actor.name });
      for (const id of ids) this.db.run("INSERT OR IGNORE INTO eu_order_files (file_id,order_id,result) VALUES (?,?,'pending')", n.id, id);
    }
    if (this.euIntake.guest) for (const id of ids) this.euIntake.guest.ensure(id);
  }
}

module.exports = { SideMove };
