const { AppError } = require("./errors");
const { SUPPLIERS } = require("./constants");
const { normalizeVi } = require("./parser");
const { NO_LOCK } = require("./source-lock");
const { can, inMarket, serves } = require("./permissions");

/** Mỗi bên giữ nhóm, tin và đơn ở bảng riêng. Tên bảng chỉ lấy từ đây, không bao giờ từ bên ngoài. */
const TABLES = {
  dai_loan: { groups: "zalo_groups", messages: "zalo_messages", orders: "orders" },
  chau_au: { groups: "eu_groups", messages: "eu_messages", orders: "eu_orders" }
};

const bare = id => String(id || "").replace(/^g/, ""), nameKey = s => normalizeVi(s).replace(/\s+/g, " ").trim();
/**
 * id của nhóm là mã nội bộ, giữ nguyên suốt đời để đơn, tin, lịch sử không đổi. Web nối nhiều nick Zalo, mỗi nick có thể thấy cùng một nhóm bằng mã khác,
 * nên mã để hỏi Zalo nằm ở bảng zalo_links, theo từng nick. Nối nick nào thì relink() tự ghép các nhóm đang có với nhóm của nick đó, không phải thêm nhóm lại.
 * Cột zalo_id là của bản chỉ có một nick, nay chỉ đọc.
 */
class GroupService {
  /** other: nhóm của bên kia. Một nhóm Zalo chỉ thuộc một bên, để đơn không vào cả hai nơi. */
  constructor({ db, audit, orders, users, side = "dai_loan" }) { Object.assign(this, { db, audit, orders, users, side, T: TABLES[side], lock: orders.lock || NO_LOCK }); this.zalo = null; this.other = null; /** Nick của cán bộ nào (zalo/owners.js), chỉ có ở web hai tab. */ this.owners = null; }

  /**
   * Nhóm của cán bộ tự đăng được đơn (quyền orders.publish_own): đơn chữ đủ thông tin thì tự lên web, không cần ai duyệt (chủ dự án yêu cầu 16:36 ngày 01/01/2027, chỉ web hai tab).
   * Đơn giống đơn đang có thì không bao giờ tự đăng, người phụ trách nhóm tự chọn. Tắt chung ở Cài đặt (staff_auto_publish), tắt riêng ở Quyền của từng người.
   */
  autoPost(g) {
    if (!this.owners || !g || !g.officer_id || this.orders.settings.get("staff_auto_publish") !== true) return false;
    const u = this.users.byId(g.officer_id); return !!u && u.status === "active" && serves(u, this.side) && can(u, "orders.publish_own");
  }

  isActive(id) { return !!this.db.get(`SELECT 1 AS x FROM ${this.T.groups} WHERE id=? AND status='active'`, String(id)); }
  byId(id) { return this.db.get(`SELECT * FROM ${this.T.groups} WHERE id=?`, String(id)); }
  active() { return this.db.all(`SELECT * FROM ${this.T.groups} WHERE status='active' ORDER BY name`); }
  /** Nhóm chưa gỡ, kể cả đang tạm dừng. */
  kept() { return this.db.all(`SELECT * FROM ${this.T.groups} WHERE status<>'removed' ORDER BY name`); }

  /** Mã của các nhóm theo từng nick: nhóm -> nick -> mã Zalo. */
  links(groupId = null) {
    const out = new Map(); for (const r of groupId === null ? this.db.all("SELECT * FROM zalo_links WHERE side=?", this.side) : this.db.all("SELECT * FROM zalo_links WHERE side=? AND group_id=?", this.side, groupId)) { if (!out.has(r.group_id)) out.set(r.group_id, new Map()); out.get(r.group_id).set(r.nick, r.zalo_id); }
    return out;
  }
  /** Các mã có thể dùng để hỏi Zalo về nhóm này qua một nick, mã chắc nhất đứng đầu. */
  codes(g, nick, links = this.links(g.id)) { return [...new Set([links.get(g.id)?.get(nick), g.id, g.zalo_id].filter(Boolean))]; }
  _link(id, nick, code) { this.db.run("INSERT INTO zalo_links (side,group_id,nick,zalo_id) VALUES (?,?,?,?) ON CONFLICT(side,group_id,nick) DO UPDATE SET zalo_id=excluded.zalo_id WHERE zalo_id<>excluded.zalo_id", this.side, id, nick, String(code)); }
  /** Nhóm ứng với một mã Zalo mà một nick thấy. Không nói nick nào thì tìm theo mã của mọi nick. */
  byZalo(code, nick = null) {
    const x = String(code), y = bare(code), own = nick === null ? "" : " AND l.nick=?", more = nick === null ? [] : [nick];
    return this.db.get(`SELECT g.* FROM zalo_links l JOIN ${this.T.groups} g ON g.id=l.group_id WHERE l.side=? AND l.zalo_id IN (?,?)${own} AND g.status<>'removed'`, this.side, x, y, ...more)
      || this.db.get(`SELECT * FROM ${this.T.groups} WHERE status<>'removed' AND (id IN (?,?) OR zalo_id IN (?,?))`, x, y, x, y);
  }
  _byGlobal(j) { return j.global_id ? this.db.get(`SELECT * FROM ${this.T.groups} WHERE global_id=? ORDER BY status='removed'`, j.global_id) : null; }
  /** Nhóm của web ứng với một nhóm trong danh sách của nick. */
  _own(j, nick) { const g = this.byZalo(j.id, nick) || this._byGlobal(j); return g && g.status !== "removed" ? g : null; }
  /** Bên kia đang giữ nhóm này (đang dùng hoặc tạm dừng). */
  _taken(j, nick) { return !!(this.other && this.other._own(j, nick)); }

  /** Ghép các nhóm đang có với nhóm của một nick vừa nối: theo mã, rồi theo mã chung của Zalo. Chỉ trùng tên thì không tự ghép, xem lost(). */
  relink(nick, joined) {
    const by = new Map(joined.map(j => [bare(j.id), j])), links = this.links(), used = new Set(), left = [];
    const save = (g, j) => { used.add(bare(j.id)); this._link(g.id, nick, j.id); if (j.global_id && j.global_id !== g.global_id) this.db.update(this.T.groups, { global_id: j.global_id }, "id=?", g.id); };
    this.db.tx(() => {
      for (const g of this.kept()) { const j = this.codes(g, nick, links).map(c => by.get(bare(c))).find(Boolean); if (j) save(g, j); else left.push(g); }
      for (const g of left) { const j = g.global_id && joined.find(x => x.global_id === g.global_id && !used.has(bare(x.id)) && !this._taken(x, nick)); if (j) save(g, j); else if (links.get(g.id)?.has(nick)) this.db.run("DELETE FROM zalo_links WHERE side=? AND group_id=? AND nick=?", this.side, g.id, nick); }
    });
  }
  /** Nhóm mà không nick nào trong known thấy, kèm nhóm trùng tên duy nhất nếu có. Người quản lý bấm nối lại thì web mới đọc nhóm đó. known: [{ nick, name, list }] */
  lost(known) {
    const links = this.links(), sets = known.map(k => ({ nick: k.nick, ids: new Set(k.list.map(j => bare(j.id))) })), gone = this.kept().filter(g => !sets.some(k => this.codes(g, k.nick, links).some(c => k.ids.has(bare(c)))));
    const free = gone.length ? this._merge(known).filter(m => !m.own && !m.taken) : [], only = (list, name) => { const hit = list.filter(x => nameKey(x.name) === name); return hit.length === 1 ? hit[0] : null; };
    return gone.map(g => { const k = nameKey(g.name), j = only(gone, k) && only(free, k); return { id: g.id, name: g.name, status: g.status, match: j ? { id: j.id, member_count: j.member_count } : null }; });
  }
  /** Gộp nhóm của mọi nick: hai nick cùng ở một nhóm thì chỉ là một dòng. via: các nick thấy nhóm này và mã của từng nick. */
  _merge(known) {
    const out = [], at = new Map();
    for (const { nick, name, list } of known) for (const j of list) {
      const own = this._own(j, nick), keys = [`i:${bare(j.id)}`, ...(j.global_id ? [`g:${j.global_id}`] : []), ...(own ? [`o:${own.id}`] : [])]; let m = keys.map(k => at.get(k)).find(Boolean);
      if (!m) out.push(m = { id: String(j.id), name: j.name, member_count: j.member_count, global_id: j.global_id || "", own: null, taken: false, via: [] });
      if (own) m.own = own; m.taken ||= !own && this._taken(j, nick); m.via.push({ nick, name, id: String(j.id) }); for (const k of keys) at.set(k, m);
    }
    return out;
  }
  /** Người quản lý xác nhận các nhóm trùng tên đúng là nhóm cũ. */
  async reattach(actor, ids) {
    this.lock.needAll("Nối lại nhóm Zalo cần quyền Xem nguồn. Nhờ Super Admin.", this.side);
    const all = this._merge(await this.zalo.joinedGroups()), want = new Set((Array.isArray(ids) ? ids : []).map(String)), pick = this.zalo.lostGroups(this.side).filter(x => x.match && (!want.size || want.has(x.id)));
    if (!pick.length) throw new AppError(409, "Không còn nhóm nào cần nối lại. Hãy tải lại trang.");
    return this.db.tx(() => { for (const x of pick) this._attach(actor, x.id, all.find(m => m.id === x.match.id)); return { linked: pick.length }; });
  }
  _attach(actor, id, m) { for (const v of m.via) this._link(id, v.nick, v.id); this.db.update(this.T.groups, { ...(m.global_id ? { global_id: m.global_id } : {}), member_count: m.member_count, last_error: "", updated_at: new Date().toISOString() }, "id=?", id); this._log(actor, "Nối lại nhóm Zalo", m.name); }

  list() {
    const z = this.zalo ? this.zalo.reach(this.side) : { connected: false, many: false, auto: false, of: new Map() }, twins = new Map(); for (const id of this.twins()) twins.set(id, (twins.get(id) || 0) + 1);
    const O = this.owners, me = O && this.lock._ctx ? this.lock._ctx.user : null, all = me && can(me, "zalo.connect"), links = me ? this.links() : null, nicks = me && O.self(me) ? O.of(me.id) : [];
    return this._rows().filter(g => this.lock.seesGroup(g)).map(g => ({ ...g, twin_count: twins.get(g.id) || 0, ...(this.owners ? { auto_post: this.autoPost(g) } : {}), ...(all ? { also: O.also(g, links) } : {}), ...(nicks.length ? { own: this._ownGroup(me, g, nicks, links) } : {}), ...this._state(g, z) }));
  }
  /** Lỗi ở lần lấy tin gần nhất của một nhóm; chuỗi rỗng là lấy được. */
  setError(id, text = "") { this.db.run(`UPDATE ${this.T.groups} SET last_error=? WHERE id=? AND last_error<>?`, text, id, text); }
  /** Có nick mới thì lỗi ghi từ trước không còn đúng. */
  clearErrors() { this.db.run(`UPDATE ${this.T.groups} SET last_error='' WHERE last_error<>''`); }
  /** Nhóm của từng đơn trùng đang chờ so. Ghép thêm phần của lần quét ở system.js. */
  twins() { return this.orders.waitingTwins().map(o => o.group_id); }
  /** Nhóm đang thế nào, nói bằng một câu và một việc cần làm. Trang quản trị chỉ việc hiện ra. */
  _state(g, z) {
    if (g.status === "paused") return { state: "paused", state_text: "Đang tạm dừng, không lấy tin." };
    if (!z.connected) return { state: "zalo", state_text: "Chưa nối Zalo nên không có tin mới." };
    const r = z.of.get(g.id) || { state: "unknown" }, who = r.name ? `Nick ${r.name}` : "Nick đọc nhóm này", via = z.many && r.state === "on" ? (r.name ? ` Qua nick ${r.name}.` : " Qua một nick khác của web.") : "";
    if (r.state === "out") return { state: "out", state_text: "Chưa có nick Zalo nào của web ở trong nhóm này." };
    if (r.state === "locked") return { state: "zalo", state_text: `${who} đang khóa nên nhóm này không có tin mới.` };
    if (r.state === "expired") return { state: "zalo", state_text: `${who} cần quét lại mã QR, nhóm này đang không có tin mới.` };
    if (!["on", "unknown"].includes(r.state)) return { state: "zalo", state_text: `${who} đang mất kết nối, web tự nối lại.` };
    if (g.last_error) return { state: "error", state_text: g.last_error };
    if (!g.last_msg_ts) return { state: "quiet", state_text: `Chưa có tin nào từ lúc nối Zalo.${via}` };
    return { state: "ok", state_text: `${z.auto ? "Đang tự lấy đơn." : "Đang nghe tin, chờ bấm Lấy đơn ngay."}${via}` };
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

  /** Cán bộ bên kia đang phụ trách nhóm của mình ở bên này thì vẫn giữ được, xem both-sides.js. */
  _officer(id, ...visit) {
    if (!id) return null;
    this.users.assertOfficer(id, this.side, { visit });
    return id;
  }

  /** Nhóm mà các nick đang nối tham gia, kèm nick nào ở trong đó. Nhóm của bên kia không hiện ra, vì hai bên không xem việc của nhau. */
  async available({ refresh = false, user = null } = {}) {
    if (this._selfOnly(user)) { const nicks = this._nicksOf(user), all = this._merge(await this.zalo.joinedGroups({ refresh, only: nicks })).filter(m => !m.taken || this._mineThere(user, m)); return all.map(m => { const why = m.taken ? "side" : this._claim(user, m); return { id: m.id, name: m.name, member_count: m.member_count, added: !!why, why, nicks: [] }; }).sort((a, b) => a.name.localeCompare(b.name, "vi")); }
    this.lock.needAll("Xem danh sách nhóm của các nick Zalo cần quyền Xem nguồn. Nhờ Super Admin.", this.side);
    return this._merge(await this.zalo.joinedGroups({ refresh })).filter(m => !m.taken).map(m => ({ id: m.id, name: m.name, member_count: m.member_count, added: !!m.own, nicks: [...new Set(m.via.map(v => v.name))] })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }

  /** Chỉ thêm được nhóm mà một nick đang nối thật sự tham gia. */
  async add(actor, ids, officerId) {
    if (this._selfOnly(actor)) return this._addOwn(actor, ids);
    this.lock.needAll("Thêm nhóm Zalo cần quyền Xem nguồn. Nhờ Super Admin.", this.side);
    if (!Array.isArray(ids) || !ids.length) throw new AppError(400, "Hãy chọn ít nhất một nhóm.");
    const officer = this._officer(officerId, actor.id), all = this._merge(await this.zalo.joinedGroups());
    const picked = [...new Set([...new Set(ids.map(String))].map(id => { const m = all.find(x => x.via.some(v => v.id === id)); if (!m) throw new AppError(400, "Có nhóm không nằm trong các nick Zalo đang nối. Hãy tải lại danh sách nhóm."); if (m.taken) throw new AppError(409, `Nhóm ${m.name} đang do bên khác dùng nên không thêm được. Nhờ Super Admin xem lại.`, "OTHER_SIDE"); return m; }))];
    const now = new Date().toISOString(), lost = this.zalo.lostGroups(this.side);
    return this.db.tx(() => {
      let added = 0;
      for (const m of picked) {
        // Nhóm cũ trùng tên mà nick trước nối: dùng tiếp nhóm đó để đơn và lịch sử không bị tách làm hai.
        const old = m.own ? null : lost.find(x => x.match && x.match.id === m.id); if (old) this._attach(actor, old.id, m);
        const cur = m.own || this.byId(old ? old.id : m.id) || this._byGlobal(m);
        if (cur && cur.status === "active") { if (old) added++; continue; }
        this._start(actor, m, cur, officer, now); added++;
      }
      return { added };
    });
  }

  // ---------- Cán bộ tự thêm nhóm của mình (web hai tab, zalo/owners.js) ----------
  /** Người này chỉ được thêm nhóm qua nick của chính mình. Quản lý xem được nguồn thì thêm qua mọi nick như trước. */
  _selfOnly(user) { return !!this.owners && this.owners.self(user) && !(can(user, "groups.manage") && this.lock.all()); }
  _nicksOf(user) { const l = this.owners.of(user.id); if (!l.length) throw new AppError(409, "Anh/chị chưa nối nick Zalo nào. Nối nick ở khung Tài khoản Zalo rồi mới thêm nhóm.", "NO_OWN_NICK"); return l; }
  /**
   * Vì sao người này không thêm được nhóm: "mine" đã thêm rồi; "other" cán bộ khác thêm trước, người đó phụ trách; "ask" nhóm từng có trong web hay trùng tên
   * (side: chính mình đã thêm ở bên kia) một nhóm đang có, phải để Super Admin giao, nếu không thì thêm nhóm lại thành cách tự nhận đơn cũ của người khác. Chuỗi rỗng là thêm được.
   */
  _claim(user, m) {
    const g = m.own || this.byId(m.id) || this._byGlobal(m); if (g) return g.officer_id === user.id ? (g.status === "removed" ? "" : "mine") : g.officer_id && g.status !== "removed" ? "other" : "ask";
    const k = nameKey(m.name); return this.kept().some(x => nameKey(x.name) === k) ? "ask" : "";
  }
  /** Nhóm này chính người đó đã thêm ở bên kia. Một nhóm chỉ thuộc một bên, nên nói rõ để họ khỏi tìm. Nhóm của người khác thì không nói gì. */
  _mineThere(user, m) { const g = this.other && m.via.map(v => this.other._own({ id: v.id, global_id: m.global_id }, v.nick)).find(Boolean); return !!g && g.officer_id === user.id; }
  async _addOwn(actor, ids) {
    if (!Array.isArray(ids) || !ids.length) throw new AppError(400, "Hãy chọn ít nhất một nhóm."); this._officer(actor.id, actor.id);
    const all = this._merge(await this.zalo.joinedGroups({ only: this._nicksOf(actor) })), picked = [...new Set([...new Set(ids.map(String))].map(id => { const m = all.find(x => x.via.some(v => v.id === id)); if (!m || m.taken) throw new AppError(400, "Có nhóm mà nick của anh/chị không ở trong, hoặc không thêm được. Hãy tải lại danh sách nhóm."); return m; }))];
    return this.db.tx(() => {
      let added = 0; const now = new Date().toISOString();
      for (const m of picked) {
        const why = this._claim(actor, m); if (why === "mine") continue;
        if (why) throw new AppError(409, why === "other" ? `Nhóm ${m.name} đã có cán bộ khác thêm trước, đơn của nhóm thuộc người đó.` : `Nhóm ${m.name} đã có trong web hoặc trùng tên một nhóm trong web. Nhờ Super Admin giao nhóm này cho anh/chị.`, "GROUP_TAKEN");
        this._start(actor, m, this.byId(m.id) || this._byGlobal(m), actor.id, now); added++;
      }
      return { added };
    });
  }
  /** Ghi một nhóm vào danh sách đang dùng: nhóm mới, hoặc nhóm đã gỡ, tạm dừng nay dùng lại (cur). */
  _start(actor, m, cur, officer, now) {
    const id = cur ? cur.id : m.id;
    if (cur) this.db.update(this.T.groups, { name: m.name, member_count: m.member_count, status: "active", officer_id: officer || cur.officer_id, global_id: m.global_id || cur.global_id, last_error: "", updated_at: now }, "id=?", id);
    else this.db.insert(this.T.groups, { id, name: m.name, status: "active", officer_id: officer, member_count: m.member_count, global_id: m.global_id, added_by: actor.name, added_at: now, updated_at: now });
    for (const v of m.via) this._link(id, v.nick, v.id); this._log(actor, "Thêm nhóm Zalo", m.name);
  }
  /** Nhóm mình phụ trách và nick của mình đang ở trong: tự tạm dừng, lấy trở lại được. Gỡ nhóm, đổi người phụ trách vẫn là việc của quản lý. */
  _ownGroup(user, g, nicks, links = this.links(g.id)) { const l = links.get(g.id); return g.officer_id === user.id && !!l && nicks.some(n => l.has(n)); }
  _needOwn(actor, id, patch) {
    const g = this.byId(id); if (!g || g.status === "removed" || !this._ownGroup(actor, g, this.owners.of(actor.id))) throw new AppError(404, "Không tìm thấy nhóm.");
    if (Object.keys(patch).some(k => k !== "status")) throw new AppError(403, "Đổi người phụ trách, đơn vị tuyển của nhóm là việc của quản lý.", "FORBIDDEN");
  }

  /** Số nhóm đang dùng mà chưa ai chọn là nhóm của công ty hay của đơn vị khác. */
  unconfirmed() { return this.db.get(`SELECT COUNT(*) AS n FROM ${this.T.groups} WHERE status='active' AND supplier=''`).n; }

  update(actor, id, { status, officer_id, supplier }) {
    if (this.owners && !can(actor, "groups.manage")) this._needOwn(actor, id, Object.fromEntries(Object.entries({ status, officer_id, supplier }).filter(([, v]) => v !== undefined)));
    return this.db.tx(() => {
      const g = this.byId(id);
      if (!g || g.status === "removed") throw new AppError(404, "Không tìm thấy nhóm."); this.lock.needGroup(this.side, g);
      const next = {};
      if (officer_id !== undefined) next.officer_id = this._officer(officer_id, actor.id, g.officer_id);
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
      if (!g || g.status === "removed") throw new AppError(404, "Không tìm thấy nhóm."); this.lock.needGroup(this.side, g);
      const archived = archive_orders ? Number(this.orders.archiveGroup(g.id, g.name)) : 0;
      this.db.run(`DELETE FROM ${this.T.messages} WHERE group_id=?`, g.id); this.db.run("DELETE FROM zalo_links WHERE side=? AND group_id=?", this.side, g.id);
      this.db.update(this.T.groups, { status: "removed", updated_at: new Date().toISOString() }, "id=?", g.id);
      this._log(actor, "Gỡ nhóm Zalo", g.name, null, { don_luu_tru: archived });
      return { archived };
    });
  }
}

module.exports = { GroupService, bare };
