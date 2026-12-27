const { AppError } = require("./errors");
const { SUPPLIERS } = require("./constants");
const { normalizeVi } = require("./parser");

/** Mỗi bên giữ nhóm, tin và đơn ở bảng riêng. Tên bảng chỉ lấy từ đây, không bao giờ từ bên ngoài. */
const TABLES = {
  dai_loan: { groups: "zalo_groups", messages: "zalo_messages", orders: "orders" },
  chau_au: { groups: "eu_groups", messages: "eu_messages", orders: "eu_orders" }
};

const bare = id => String(id || "").replace(/^g/, ""), nameKey = s => normalizeVi(s).replace(/\s+/g, " ").trim();
/** Mã Zalo của nhóm, theo tài khoản đang nối. */
const zaloIdOf = g => g.zalo_id || g.id;

/**
 * id của nhóm là mã nội bộ, giữ nguyên suốt đời để đơn, tin, lịch sử không đổi. Cùng một nhóm mà tài khoản Zalo khác nối vào có thể thấy mã khác,
 * nên mã đang dùng để hỏi Zalo nằm riêng ở zalo_id. Đổi tài khoản thì relink() tự nối lại, không phải thêm nhóm lại từ đầu.
 */
class GroupService {
  /** other: nhóm của bên kia. Một nhóm Zalo chỉ thuộc một bên, để đơn không vào cả hai nơi. */
  constructor({ db, audit, orders, users, side = "dai_loan" }) { Object.assign(this, { db, audit, orders, users, side, T: TABLES[side] }); this.zalo = null; this.other = null; }

  isActive(id) { return !!this.db.get(`SELECT 1 AS x FROM ${this.T.groups} WHERE id=? AND status='active'`, String(id)); }
  byId(id) { return this.db.get(`SELECT * FROM ${this.T.groups} WHERE id=?`, String(id)); }
  active() { return this.db.all(`SELECT * FROM ${this.T.groups} WHERE status='active' ORDER BY name`); }
  /** Nhóm ứng với một mã Zalo. */
  byZalo(id) { return this.db.get(`SELECT * FROM ${this.T.groups} WHERE status<>'removed' AND (zalo_id IN (?,?) OR (zalo_id='' AND id IN (?,?)))`, String(id), bare(id), String(id), bare(id)); }
  /** Bên kia đang giữ nhóm này (đang dùng hoặc tạm dừng). */
  _taken(zaloId) { return !!(this.other && this.other.byZalo(zaloId)); }

  /** Khớp các nhóm đang có với danh sách nhóm của tài khoản Zalo vừa nối: theo mã, rồi theo mã chung. Chỉ trùng tên thì không tự nối, xem lost(). */
  relink(joined) {
    const by = new Map(joined.map(j => [bare(j.id), j])), all = this.db.all(`SELECT * FROM ${this.T.groups} WHERE status<>'removed'`), used = new Set(), left = []; let moved = 0;
    const save = (g, j, zalo_id) => { used.add(bare(j.id)); const row = { zalo_id, global_id: j.global_id || g.global_id }; if (row.zalo_id !== g.zalo_id) moved++; if (row.zalo_id !== g.zalo_id || row.global_id !== g.global_id) this.db.update(this.T.groups, row, "id=?", g.id); };
    for (const g of all) { const own = by.get(bare(g.id)), now = g.zalo_id && by.get(bare(g.zalo_id)); if (own) save(g, own, ""); else if (now) save(g, now, g.zalo_id); else if (g.global_id) left.push(g); }
    for (const g of left) { const j = joined.find(x => x.global_id === g.global_id && !used.has(bare(x.id)) && !this._taken(x.id)); if (j) save(g, j, String(j.id)); }
    return moved;
  }
  /** Nhóm mà tài khoản đang nối không thấy, kèm nhóm trùng tên duy nhất nếu có. Người quản lý bấm nối lại thì web mới đọc nhóm đó. */
  lost(joined) {
    const ids = new Set(joined.map(j => bare(j.id))), mine = this.db.all(`SELECT * FROM ${this.T.groups} WHERE status<>'removed' ORDER BY name`), free = joined.filter(j => !this.byZalo(j.id) && !this._taken(j.id)), gone = mine.filter(g => !ids.has(bare(zaloIdOf(g))));
    const only = (list, name) => { const hit = list.filter(x => nameKey(x.name) === name); return hit.length === 1 ? hit[0] : null; };
    return gone.map(g => { const k = nameKey(g.name), j = only(gone, k) && only(free, k); return { id: g.id, name: g.name, status: g.status, match: j ? { id: String(j.id), member_count: j.member_count } : null }; });
  }
  /** Người quản lý xác nhận các nhóm trùng tên đúng là nhóm cũ. */
  async reattach(actor, ids) {
    const joined = await this.zalo.listJoinedGroups(), want = new Set((Array.isArray(ids) ? ids : []).map(String)), pick = this.lost(joined).filter(x => x.match && (!want.size || want.has(x.id)));
    if (!pick.length) throw new AppError(409, "Không còn nhóm nào cần nối lại. Hãy tải lại trang.");
    return this.db.tx(() => { for (const x of pick) this._attach(actor, x.id, joined.find(j => String(j.id) === x.match.id)); return { linked: pick.length }; });
  }
  _attach(actor, id, j) { this.db.update(this.T.groups, { zalo_id: bare(j.id) === bare(id) ? "" : String(j.id), global_id: j.global_id || "", member_count: j.member_count, last_error: "", updated_at: new Date().toISOString() }, "id=?", id); this._log(actor, "Nối lại nhóm Zalo", j.name); }

  list() {
    const z = this.zalo ? this.zalo.reach(this.side) : { connected: false, out: null, auto: false }, twins = new Map(); for (const id of this.twins()) twins.set(id, (twins.get(id) || 0) + 1);
    return this._rows().map(g => ({ ...g, twin_count: twins.get(g.id) || 0, ...this._state(g, z) }));
  }
  /** Lỗi ở lần lấy tin gần nhất của một nhóm; chuỗi rỗng là lấy được. */
  setError(id, text = "") { this.db.run(`UPDATE ${this.T.groups} SET last_error=? WHERE id=? AND last_error<>?`, text, id, text); }
  /** Nối tài khoản Zalo khác thì lỗi của tài khoản trước không còn đúng. */
  clearErrors() { this.db.run(`UPDATE ${this.T.groups} SET last_error='' WHERE last_error<>''`); }
  /** Nhóm của từng đơn trùng đang chờ so. Ghép thêm phần của lần quét ở system.js. */
  twins() { return this.orders.waitingTwins().map(o => o.group_id); }
  /** Nhóm đang thế nào, nói bằng một câu và một việc cần làm. Trang quản trị chỉ việc hiện ra. */
  _state(g, z) {
    if (g.status === "paused") return { state: "paused", state_text: "Đang tạm dừng, không lấy tin." };
    if (!z.connected) return { state: "zalo", state_text: "Chưa nối Zalo nên không có tin mới." };
    if (z.out && z.out.has(g.id)) return { state: "out", state_text: "Zalo đang nối không có trong nhóm này." };
    if (g.last_error) return { state: "error", state_text: g.last_error };
    if (!g.last_msg_ts) return { state: "quiet", state_text: "Chưa có tin nào từ lúc nối Zalo." };
    return { state: "ok", state_text: z.auto ? "Đang tự lấy đơn." : "Đang nghe tin, chờ bấm Lấy đơn ngay." };
  }
  _rows() {
    return this.db.all(`SELECT g.*, u.name AS officer_name,
      (SELECT COUNT(*) FROM ${this.T.orders} o WHERE o.group_id=g.id AND o.source='zalo' AND o.status<>'archived') AS order_count,
      (SELECT COUNT(*) FROM ${this.T.orders} o WHERE o.group_id=g.id AND o.source='zalo' AND o.status='published') AS published_count,
      (SELECT COUNT(*) FROM ${this.T.orders} o WHERE o.group_id=g.id AND o.source='zalo' AND o.status='pending') AS pending_count,
      (SELECT MAX(ts) FROM ${this.T.messages} m WHERE m.group_id=g.id) AS last_msg_ts,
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
    const joined = await this.zalo.listJoinedGroups({ refresh });
    return joined.filter(g => !this._taken(g.id)).map(({ global_id, ...g }) => ({ ...g, added: !!this.byZalo(g.id) })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }

  /** Chỉ thêm được nhóm mà tài khoản Zalo đang kết nối thật sự tham gia. */
  async add(actor, ids, officerId) {
    if (!Array.isArray(ids) || !ids.length) throw new AppError(400, "Hãy chọn ít nhất một nhóm.");
    const officer = this._officer(officerId);
    const joined = new Map((await this.zalo.listJoinedGroups()).map(g => [g.id, g]));
    const picked = [...new Set(ids.map(String))].map(id => { const g = joined.get(id); if (!g) throw new AppError(400, "Có nhóm không nằm trong tài khoản Zalo đang kết nối. Hãy tải lại danh sách nhóm."); if (this._taken(id)) throw new AppError(409, `Nhóm ${g.name} đang do bên khác dùng nên không thêm được. Nhờ Super Admin xem lại.`, "OTHER_SIDE"); return g; });
    const now = new Date().toISOString(), lost = this.lost([...joined.values()]);
    return this.db.tx(() => {
      let added = 0;
      for (const g of picked) {
        // Nhóm cũ trùng tên mà tài khoản trước nối: dùng tiếp nhóm đó để đơn và lịch sử không bị tách làm hai.
        const old = lost.find(x => x.match && x.match.id === String(g.id)); if (old) this._attach(actor, old.id, g);
        const cur = this.byZalo(g.id) || this.byId(g.id);
        if (cur && cur.status === "active") { if (old) added++; continue; }
        if (cur) this.db.update(this.T.groups, { name: g.name, member_count: g.member_count, status: "active", officer_id: officer || cur.officer_id, zalo_id: bare(g.id) === bare(cur.id) ? "" : String(g.id), global_id: g.global_id || cur.global_id, last_error: "", updated_at: now }, "id=?", cur.id);
        else this.db.insert(this.T.groups, { id: g.id, name: g.name, status: "active", officer_id: officer, member_count: g.member_count, global_id: g.global_id || "", added_by: actor.name, added_at: now, updated_at: now });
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

module.exports = { GroupService, zaloIdOf, bare };
