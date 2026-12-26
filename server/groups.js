const { AppError } = require("./errors");
const { SUPPLIERS } = require("./constants");

/** Mỗi bên giữ nhóm, tin và đơn ở bảng riêng. Tên bảng chỉ lấy từ đây, không bao giờ từ bên ngoài. */
const TABLES = {
  dai_loan: { groups: "zalo_groups", messages: "zalo_messages", orders: "orders" },
  chau_au: { groups: "eu_groups", messages: "eu_messages", orders: "eu_orders" }
};

class GroupService {
  /** other: nhóm của bên kia. Một nhóm Zalo chỉ thuộc một bên, để đơn không vào cả hai nơi. */
  constructor({ db, audit, orders, users, side = "dai_loan" }) { Object.assign(this, { db, audit, orders, users, side, T: TABLES[side] }); this.zalo = null; this.other = null; }

  isActive(id) { return !!this.db.get(`SELECT 1 AS x FROM ${this.T.groups} WHERE id=? AND status='active'`, String(id)); }
  byId(id) { return this.db.get(`SELECT * FROM ${this.T.groups} WHERE id=?`, String(id)); }
  active() { return this.db.all(`SELECT * FROM ${this.T.groups} WHERE status='active' ORDER BY name`); }
  /** Bên kia đang giữ nhóm này (đang dùng hoặc tạm dừng). */
  _taken(id) { const g = this.other && this.other.byId(id); return !!g && g.status !== "removed"; }

  list() {
    return this.db.all(`SELECT g.*, u.name AS officer_name,
      (SELECT COUNT(*) FROM ${this.T.orders} o WHERE o.group_id=g.id AND o.source='zalo' AND o.status<>'archived') AS order_count,
      (SELECT COUNT(*) FROM ${this.T.orders} o WHERE o.group_id=g.id AND o.source='zalo' AND o.status='published') AS published_count,
      (SELECT MIN(ts) FROM ${this.T.messages} m WHERE m.group_id=g.id) AS data_from,
      (SELECT COUNT(*) FROM ${this.T.messages} m WHERE m.group_id=g.id AND m.processed_at IS NULL) AS waiting_messages
      FROM ${this.T.groups} g LEFT JOIN users u ON u.id=g.officer_id WHERE g.status<>'removed' ORDER BY g.status, g.name`);
  }

  _log(actor, action, name, before = null, after = null) { this.audit.write(actor, action, name, before, after, this.side); }

  _officer(id) {
    if (!id) return null;
    this.users.assertOfficer(id, this.side);
    return id;
  }

  /** Nhóm mà Zalo đang nối tham gia. Nhóm của bên kia không hiện ra, vì hai bên không xem việc của nhau. */
  async available({ refresh = false } = {}) {
    const used = new Set(this.list().map(g => g.id)), joined = await this.zalo.listJoinedGroups({ refresh });
    return joined.filter(g => !this._taken(g.id)).map(g => ({ ...g, added: used.has(g.id) })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }

  /** Chỉ thêm được nhóm mà tài khoản Zalo đang kết nối thật sự tham gia. */
  async add(actor, ids, officerId) {
    if (!Array.isArray(ids) || !ids.length) throw new AppError(400, "Hãy chọn ít nhất một nhóm.");
    const officer = this._officer(officerId);
    const joined = new Map((await this.zalo.listJoinedGroups()).map(g => [g.id, g]));
    const picked = [...new Set(ids.map(String))].map(id => { const g = joined.get(id); if (!g) throw new AppError(400, "Có nhóm không nằm trong tài khoản Zalo đang kết nối. Hãy tải lại danh sách nhóm."); if (this._taken(id)) throw new AppError(409, `Nhóm ${g.name} đang do bên khác dùng nên không thêm được. Nhờ Super Admin xem lại.`, "OTHER_SIDE"); return g; });
    const now = new Date().toISOString();
    return this.db.tx(() => {
      let added = 0;
      for (const g of picked) {
        const cur = this.byId(g.id);
        if (cur && cur.status === "active") continue;
        if (cur) this.db.update(this.T.groups, { name: g.name, member_count: g.member_count, status: "active", officer_id: officer || cur.officer_id, updated_at: now }, "id=?", g.id);
        else this.db.insert(this.T.groups, { id: g.id, name: g.name, status: "active", officer_id: officer, member_count: g.member_count, added_by: actor.name, added_at: now, updated_at: now });
        this._log(actor, "Thêm nhóm Zalo", g.name); added++;
      }
      return { added };
    });
  }

  /** Số nhóm đang dùng mà chưa ai chọn là nhóm của công ty hay của đơn vị khác. */
  unconfirmed() { return this.db.get(`SELECT COUNT(*) AS n FROM ${this.T.groups} WHERE status='active' AND supplier=''`).n; }

  update(actor, id, { status, officer_id, supplier }) {
    return this.db.tx(() => {
      const g = this.byId(id);
      if (!g || g.status === "removed") throw new AppError(404, "Không tìm thấy nhóm.");
      const next = {};
      if (officer_id !== undefined) next.officer_id = this._officer(officer_id);
      if (status !== undefined) { if (!["active", "paused"].includes(status)) throw new AppError(400, "Trạng thái nhóm không hợp lệ."); next.status = status; }
      if (supplier !== undefined) { if (supplier !== "" && !SUPPLIERS.includes(supplier)) throw new AppError(400, "Lựa chọn đơn vị tuyển không hợp lệ."); next.supplier = supplier; }
      this.db.update(this.T.groups, { ...next, updated_at: new Date().toISOString() }, "id=?", id);
      this._log(actor, status === "paused" ? "Tạm dừng nhóm Zalo" : status === "active" ? "Dùng lại nhóm Zalo" : "Sửa nhóm Zalo", g.name, { status: g.status, officer_id: g.officer_id, supplier: g.supplier }, next);
      return this.byId(id);
    });
  }

  /** Gỡ nhóm: xóa tin đã lưu của nhóm và (nếu chọn) đưa đơn của nhóm vào Lưu trữ. */
  remove(actor, id, { archive_orders = true } = {}) {
    return this.db.tx(() => {
      const g = this.byId(id);
      if (!g || g.status === "removed") throw new AppError(404, "Không tìm thấy nhóm.");
      const archived = archive_orders ? Number(this.orders.archiveGroup(g.id, g.name)) : 0;
      this.db.run(`DELETE FROM ${this.T.messages} WHERE group_id=?`, g.id);
      this.db.update(this.T.groups, { status: "removed", updated_at: new Date().toISOString() }, "id=?", g.id);
      this._log(actor, "Gỡ nhóm Zalo", g.name, null, { don_luu_tru: archived });
      return { archived };
    });
  }
}

module.exports = { GroupService };
