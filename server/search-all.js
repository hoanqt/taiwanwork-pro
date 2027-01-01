/**
 * Tìm một chữ trên cả trang quản trị, và các bộ lọc mỗi người tự lưu. Chỉ web hai tab (lần 11).
 * Tìm bằng đúng các danh sách đang có, nên ai không thấy gì trong danh sách thì ở đây cũng không thấy. Không ghi chữ đã gõ vào đâu, và không đưa số điện thoại khách ra kết quả.
 */
const { AppError } = require("./errors");
const { can, marketsOf, MARKETS } = require("./permissions");
const { normalizeVi } = require("./parser");

const TOP = 6, MAX_VIEWS = 20;
/** Các ô lọc được lưu của từng trang. Ô tìm theo tên, số điện thoại khách không nằm trong này. */
const VIEW_KEYS = { orders: ["status", "gap", "officer", "source", "poster", "importer", "q"], euorders: ["status", "gap", "officer", "source", "poster", "importer", "country", "q"], solieu: ["days", "side", "officer", "group", "company", "industry", "status"] };

class SearchAll {
  constructor({ db, orders, euOrders, leads, workers, tickets, users, lock }) { Object.assign(this, { db, orders, euOrders, leads, workers, tickets, users, lock }); }
  find(actor, q) {
    const text = String(q || "").replace(/\s+/g, " ").trim().slice(0, 80), out = []; if (text.length < 2) return { q: text, groups: [] };
    const sides = marketsOf(actor), put = (id, name, total, rows) => { if (total) out.push({ id, name, total, rows: rows.slice(0, TOP) }); }, size = TOP;
    if (can(actor, "orders.view")) for (const [side, name, svc] of [["dai_loan", "Đơn Đài Loan", q2 => this.orders.listStaff(q2)], ["chau_au", "Đơn Châu Âu", q2 => this.euOrders.list(q2)]]) if (sides.includes(side)) { const r = svc({ q: text, status: "all", page: 1, size }); put(side === "chau_au" ? "euorders" : "orders", name, r.total, r.orders.map(o => ({ id: o.id, title: o.title, sub: [o.code, { published: "Đang đăng", pending: "Chờ duyệt", closed: "Hết hạn", archived: "Lưu trữ" }[o.status], this.lock.ownerName(side, side === "chau_au" ? this.euOrders.byId(o.id) : this.orders.byId(o.id)) || "Chưa giao"].filter(Boolean).join(" · ") }))); }
    if (can(actor, "leads.own")) {
      const two = sides.length > 1, l = this.leads.list(actor, { status: "all", q: text, page: 1, size }); put("leads", "Khách hàng", l.total, l.leads.map(x => ({ id: x.id, title: x.name || `Khách #${x.id}`, sub: [x.status_name, x.order_title, two ? MARKETS[x.market] : ""].filter(Boolean).join(" · ") })));
      const w = this.workers.list(actor, { status: "all", q: text, page: 1, size }); put("hoso", "Hồ sơ người lao động", w.total, w.workers.map(x => ({ id: x.id, title: x.name || `Hồ sơ #${x.id}`, sub: [x.step_name, x.order_title].filter(Boolean).join(" · ") })));
      const t = this.tickets.list(actor, { status: "all", q: text, page: 1, size }); put("phieu", "Phiếu hỗ trợ", t.total, t.tickets.map(x => ({ id: x.id, title: x.code, sub: [x.kind_name, x.status_name].filter(Boolean).join(" · ") })));
    }
    const words = normalizeVi(text).split(" ").filter(Boolean), hit = s => { const n = normalizeVi(s); return words.every(w => n.includes(w)); };
    if (can(actor, "scan.view")) { const g = sides.flatMap(side => this.db.all(`SELECT id, name, officer_id FROM ${side === "chau_au" ? "eu_groups" : "zalo_groups"} WHERE status<>'removed'`).filter(x => this.lock.seesGroup(x) && hit(x.name)).map(x => ({ id: x.id, title: x.name, sub: MARKETS[side], side }))); put("nhom", "Nhóm Zalo", g.length, g); }
    if (can(actor, "users.manage")) { const u = this.users.listFor(sides).filter(x => hit(x.name)); put("users", "Tài khoản", u.length, u.map(x => ({ id: x.id, title: x.name, sub: x.status === "active" ? "" : "Đang khóa" }))); }
    return { q: text, groups: out };
  }

  // ---------- Bộ lọc đã lưu: của riêng từng người ----------
  _clean(page, query) {
    if (!VIEW_KEYS[page]) throw new AppError(400, "Trang này chưa lưu được bộ lọc."); const out = {}; for (const k of VIEW_KEYS[page]) { const v = String((query || {})[k] ?? "").trim().slice(0, 120); if (v) out[k] = v; }
    if (((out.q || "").match(/\d/g) || []).length >= 8) throw new AppError(400, "Ô tìm có dãy số dài như số điện thoại nên không lưu."); if (!Object.keys(out).length) throw new AppError(400, "Chưa chọn bộ lọc nào để lưu."); return out;
  }
  views(actor, page) { return this.db.all("SELECT * FROM saved_views WHERE user_id=? AND page=? ORDER BY id", actor.id, String(page || "")).map(v => ({ id: v.id, name: v.name, query: JSON.parse(v.query_json) })); }
  saveView(actor, { page, name, query } = {}) {
    const title = String(name || "").replace(/\s+/g, " ").trim().slice(0, 40), clean = this._clean(page, query); if (!title) throw new AppError(400, "Hãy đặt tên cho bộ lọc."); if ((title.match(/\d/g) || []).length >= 8) throw new AppError(400, "Tên bộ lọc có dãy số dài như số điện thoại nên không lưu.");
    const old = this.db.get("SELECT id FROM saved_views WHERE user_id=? AND page=? AND name=?", actor.id, page, title); if (!old && this.db.get("SELECT COUNT(*) AS n FROM saved_views WHERE user_id=?", actor.id).n >= MAX_VIEWS) throw new AppError(400, `Mỗi người lưu tối đa ${MAX_VIEWS} bộ lọc. Xóa bớt rồi lưu lại.`);
    if (old) this.db.run("UPDATE saved_views SET query_json=? WHERE id=?", JSON.stringify(clean), old.id); else this.db.insert("saved_views", { user_id: actor.id, page, name: title, query_json: JSON.stringify(clean), created_at: new Date().toISOString() }); return this.views(actor, page);
  }
  dropView(actor, id) { const v = this.db.get("SELECT * FROM saved_views WHERE id=? AND user_id=?", Number(id) || 0, actor.id); if (!v) throw new AppError(404, "Không tìm thấy bộ lọc này."); this.db.run("DELETE FROM saved_views WHERE id=?", v.id); return this.views(actor, v.page); }
}
module.exports = { SearchAll, VIEW_KEYS };
