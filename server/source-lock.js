/**
 * Khóa nguồn đơn theo cán bộ, chỉ có ở web hai tab (chủ dự án yêu cầu, duyệt ngày 31/12/2026).
 * Khi bật: mỗi người chỉ xem được nguồn của đơn mình phụ trách: nhóm Zalo, người gửi, người lấy về, tin gốc, tệp gốc, phí và ghi chú nội bộ.
 * Super Admin, và người được cấp riêng quyền Xem nguồn (users.see_sources), xem được hết. Chức danh Quản lý không tự có quyền này.
 *
 * Ai đang xem được ghi vào ngữ cảnh của từng yêu cầu (as), nên mọi hàm trả dữ liệu cho cán bộ đều hỏi được mà không phải truyền tay qua từng lớp.
 * Quên khai báo ở một chỗ mới thì staffView, sources vẫn tự che. Việc chạy nền (quét nhóm, đọc tệp) nằm ngoài ngữ cảnh đó nên thấy đủ để so đơn trùng.
 */
const { AsyncLocalStorage } = require("async_hooks");
const { AppError } = require("./errors");
const { can, visits } = require("./permissions");
const { dropTradeFee, isTradeFee } = require("./parser");

/** Tên bảng chỉ lấy từ đây, không bao giờ từ bên ngoài. */
const TABLES = {
  dai_loan: { orders: "orders", groups: "zalo_groups", files: "tw_files", links: "tw_order_files" },
  chau_au: { orders: "eu_orders", groups: "eu_groups", files: "eu_files", links: "eu_order_files" }
};
/** Các ô nói ra nguồn đơn. Thêm cột mới có tên nhóm, người gửi, chữ trong tin gốc thì ghi thêm vào đây. */
const SECRET = ["raw_text", "leftover", "source_name", "source_officer", "fee_internal", "internal_note", "group_id", "group_name", "sender_name", "msg_id", "msg_ts", "item_index", "imported_by", "created_by", "created_id", "published_by", "archived_reason", "source", "source_label", "intake", "supplier_group"];
/** Ô nguồn mà người không thấy thì cũng không được ghi đè. */
const SOURCE_FIELDS = ["source_name", "source_officer", "fee_internal", "internal_note"];
const OTHERS = "Thuộc cán bộ khác", NOBODY = "Chưa giao cho ai";
const HOUR = 3600e3;

const blank = v => (Array.isArray(v) ? [] : typeof v === "string" ? "" : null);
const strip = v => { const out = { ...v }; for (const k of SECRET) if (k in out) out[k] = blank(out[k]); return out; };

class SourceLock {
  /** on: web này có phần khóa hay không. Web chính luôn là false, mọi thứ như trước. */
  constructor({ db, settings, audit, on = false, now = Date.now }) { Object.assign(this, { db, settings, audit, on, now }); this.store = new AsyncLocalStorage(); this.told = new Map(); }

  /** Chạy fn thay mặt một người. user là null khi chưa đăng nhập: không thấy nguồn nào. */
  as(user, fn) { return this.store.run({ user: user || null, open: null }, fn); }
  /** Việc chạy nền, không thay mặt ai. */
  system(fn) { return this.store.run(null, fn); }
  get _ctx() { return this.store.getStore() || null; }
  get active() { return this.on && this.settings.get("source_lock") === true; }

  /** Người này có được xem nguồn của mọi đơn không, chưa tính tới công tắc. */
  full(u) { return !!u && !u.visiting && (u.role === "super_admin" || !!u.see_sources); }
  /** Người đang xem thấy hết: khóa đang tắt, việc chạy nền, hoặc được cấp quyền. Tính một lần cho mỗi yêu cầu, yêu cầu sau tính lại nên thu quyền là mất ngay. */
  all() { const c = this._ctx; if (!c) return true; if (c.open === null) c.open = !this.visiting && (!this.active || this.full(c.user)); return c.open; }
  /** Người đang xem là cán bộ bên kia sang đăng đơn của mình: dù khóa tắt hay bật cũng chỉ thấy đơn mình phụ trách. */
  get visiting() { const c = this._ctx; return !!c && !!c.user && c.user.visiting === true; }

  /**
   * Đơn thuộc về ai, bằng mã tài khoản: người phụ trách đơn, rồi người phụ trách nhóm Zalo, rồi người nhập tay hay tải tệp.
   * Chuỗi rỗng là chưa có chủ. Không suy từ tên, vì hai tài khoản có thể trùng tên.
   */
  owner(side, o) {
    if (!o) return ""; if (o.officer_id) return o.officer_id;
    const g = o.group_id ? this.db.get(`SELECT officer_id FROM ${TABLES[side].groups} WHERE id=?`, String(o.group_id)) : null;
    return (g && g.officer_id) || (o.source !== "zalo" && o.created_id) || "";
  }
  /**
   * Tên người phụ trách đơn, kể cả phụ trách qua nhóm Zalo hay do tự nhập, để cán bộ khác biết mà liên hệ phối hợp (chủ dự án duyệt lúc 00:38 ngày 01/01/2027).
   * Chỉ có tên: nhóm nào, ai gửi, tin gốc, phí nội bộ vẫn bị che. Chuỗi rỗng: chưa có ai, hoặc người đó đã nghỉ.
   */
  ownerName(side, o) { const id = this.owner(side, o), u = id ? this.db.get("SELECT name, status FROM users WHERE id=?", id) : null; return u && u.status === "active" ? u.name : ""; }
  /** Người đang xem có phải tài khoản này không. */
  is(id) { const c = this._ctx; return !!c && !!c.user && !!id && c.user.id === id; }
  owns(user, side, o) { return !!user && this.owner(side, o) === user.id; }
  /**
   * Người này (mã tài khoản) là cán bộ bên kia sang đăng đơn, còn đơn o là của người khác. Khi đó tin trùng hẳn không được trả lời bằng chính đơn o, vì người này không mở được đơn đó:
   * "twin" là đơn o đang đăng hay chờ duyệt, tin thành đơn mới để so và chọn liên hệ hay đăng; "apart" là đơn o đã nghỉ, tin thành đơn mới và không nói gì về đơn o. Chuỗi rỗng: như thường.
   */
  far(side, id, o) {
    if (!this.on || !id || !o || this.owner(side, o) === id) return ""; const u = this.db.get("SELECT * FROM users WHERE id=?", id);
    return !visits(u, side) ? "" : ["published", "pending"].includes(o.status) ? "twin" : "apart";
  }
  sees(side, o) { return this.all() || this.owns(this._ctx.user, side, o); }
  seesGroup(g) { return this.all() || (!!g && !!g.officer_id && !!this._ctx.user && g.officer_id === this._ctx.user.id); }
  /** Tệp thuộc các đơn đọc ra từ nó. Chưa ra đơn nào thì thuộc người tải lên, hay người phụ trách nhóm. Dòng "duplicate" chỉ ghi tệp giống đơn nào, không tính. */
  ownsFile(user, side, f) {
    const T = TABLES[side]; if (!user || !f) return false;
    const list = this.db.all(`SELECT o.* FROM ${T.links} l JOIN ${T.orders} o ON o.id=l.order_id WHERE l.file_id=? AND l.result<>'duplicate'`, f.id);
    if (list.length) return list.some(o => this.owns(user, side, o));
    const g = f.group_id ? this.db.get(`SELECT officer_id FROM ${T.groups} WHERE id=?`, String(f.group_id)) : null;
    return f.group_id ? !!g && g.officer_id === user.id : f.user_id === user.id;
  }
  seesFile(side, f) { return this.all() || this.ownsFile(this._ctx.user, side, f); }

  /** Đơn đã có người khác phụ trách mà người này không có quyền sửa đơn của người khác. */
  foreign(user, side, o) { return this.on && !!user && user.visiting ? !this.owns(user, side, o) : this.on && !!user && !can(user, "orders.edit_published") && !!this.owner(side, o) && !this.owns(user, side, o); }

  /**
   * Nhân viên tuyển dụng tự đăng đơn mình phụ trách, không cần ai duyệt (chủ dự án yêu cầu 16:36 ngày 01/01/2027). Chỉ web hai tab.
   * Đơn đã tuyển xong do người đánh dấu thì đăng lại là việc của quản lý; đơn tự hết hạn thì tự đăng lại được.
   */
  postsOwn(user, side, o) { return this.on && !!user && can(user, "orders.publish_own") && this.owns(user, side, o) && !(o.status === "closed" && !o.closed_reason); }

  /** Bản của một đơn dành cho người đang xem. Đơn của người khác chỉ còn thông tin tuyển dụng như khách thấy, kèm mã đơn. not_mine: chỉ xem, không sửa được. */
  view(side, o, v) {
    const c = this._ctx; if (c && this.foreign(c.user, side, o)) v = { ...v, not_mine: true };
    if (c && !can(c.user, "orders.publish") && this.postsOwn(c.user, side, o)) v = { ...v, can_post: true };
    if (this.sees(side, o)) return v; const said = this.owner(side, o) ? OTHERS : NOBODY, out = strip(v);
    if (v.origin) out.origin = { source_key: "", source_name: said, poster_key: "", poster: "", importer_key: "", importer: "", how: "", posted_at: null, imported_at: null, group_added_by: "", group_added_at: null, again: [] };
    if (isTradeFee(v.fee_text)) out.fee_text = ""; if ("fee_hidden" in v) out.fee_hidden = false;
    for (const k of ["summary", "requirements"]) if (typeof v[k] === "string") out[k] = dropTradeFee(v[k]);
    return { ...out, source_hidden: said, owner_name: this.ownerName(side, o) };
  }
  /** Các ô của đơn giống, đặt cạnh để so. */
  fields(side, o, v) { return this.sees(side, o) ? v : strip(v); }
  /** Câu báo cáo quét có thể nói đơn trùng nằm ở nhóm nào. */
  reason(text) { return this.all() ? text : String(text || "").replace(/ từ nhóm .*?(\. Nhóm đăng lại[^.]*)?$/su, "$1"); }

  // ---------- Chặn ----------
  /** Lỗi từ chối, kèm điều cần ghi nhật ký. Việc ghi do app.js làm sau cùng, vì ghi ở đây có thể bị hủy theo giao dịch đang dở. */
  _no(message, side, target, code = "SOURCE_LOCKED") { return Object.assign(new AppError(403, message, code), { denied: { side, target } }); }
  /** Đơn dùng để ghi vào nhật ký, cùng kiểu với hai kho đơn. */
  _ref(side, o) { return side === "chau_au" ? `${o.code} (Châu Âu #${o.id})` : `${o.code} (#${o.id})`; }
  need(side, o) { if (!this.sees(side, o)) throw this._no("Nguồn của đơn này thuộc cán bộ khác. Cần xem thì nhờ Super Admin.", side, this._ref(side, o)); }
  needFile(side, f) { if (!this.seesFile(side, f)) throw this._no("Tệp gốc này thuộc cán bộ khác. Cần xem thì nhờ Super Admin.", side, `Tệp #${f.id}`); }
  needGroup(side, g) { if (!this.seesGroup(g)) throw this._no("Nhóm này do cán bộ khác phụ trách.", side, "Nhóm Zalo của cán bộ khác"); }
  needAll(message, side) { if (!this.all()) throw this._no(message, side, "Nhóm Zalo"); }

  /**
   * Trước khi sửa một đơn. Có hiệu lực ở web hai tab kể cả khi khóa đang tắt:
   * nhân viên không sửa đơn chờ duyệt đã có người khác phụ trách, và không ai tự nhận đơn về mình trừ người được giao việc chia đơn.
   */
  guardEdit(actor, side, o, patch = null) {
    if (!this.on || !actor) return; const mine = this.owns(actor, side, o), boss = can(actor, "groups.manage");
    if (this.foreign(actor, side, o)) throw this._no("Đơn này do cán bộ khác phụ trách, anh/chị không sửa được.", side, this._ref(side, o), "OTHER_OWNER");
    if (!patch) return;
    if (patch.officer_id !== undefined && (patch.officer_id || null) !== (o.officer_id || null) && !mine) {
      if (patch.officer_id === actor.id ? !boss || !this.all() : !can(actor, "orders.edit_published")) throw this._no("Không tự nhận được đơn chưa phải của mình. Nhờ Super Admin hoặc quản lý giao đơn.", side, this._ref(side, o), "NOT_YOURS");
    }
    if (!this.sees(side, o) && SOURCE_FIELDS.some(k => patch[k] !== undefined)) throw this._no("Nguồn của đơn này thuộc cán bộ khác nên không sửa được.", side, this._ref(side, o));
  }
  /** Gỡ tệp khỏi đơn: người phụ trách đơn, người đã tải tệp đó lên, hoặc quản lý xem được nguồn. */
  guardDetach(actor, side, o, f) {
    if (!this.on || this.owns(actor, side, o) || (f.user_id && f.user_id === actor.id && this.sees(side, o)) || (can(actor, "groups.manage") && this.sees(side, o))) return;
    throw this._no("Chỉ người phụ trách đơn, người đã tải tệp lên hoặc quản lý mới gỡ được tệp gốc.", side, this._ref(side, o), "OTHER_OWNER");
  }
  /** Quyết định về hai đơn trùng: phải thấy nguồn của cả hai, hoặc chính là người phụ trách đơn mới (a). Đơn cũ không bị đụng tới nên không cần thấy nguồn của nó. */
  needBoth(side, a, b, user = this._ctx && this._ctx.user) { if (this.on && this.owns(user, side, a)) return; if (!this.sees(side, a) || !this.sees(side, b)) throw this._no("Có khả năng trùng với một đơn của cán bộ khác. Nhờ Super Admin hoặc quản lý được xem nguồn so hai đơn rồi quyết định.", side, this._ref(side, this.sees(side, a) ? b : a)); }

  /** Tên, số điện thoại khách của cán bộ khác: chỉ người có quyền Xem dữ liệu cá nhân. Theo cùng một công tắc với nguồn đơn. */
  seesPeople(u) { return !this.active || (!!u && (u.role === "super_admin" || !!u.see_personal)); }

  // ---------- Nhật ký ----------
  /** Ghi một việc vào nhật ký. Cùng người, cùng việc, cùng chỗ thì mỗi 12 giờ ghi một lần, để bấm qua lại không làm đầy nhật ký. */
  tell(user, action, target, side, every = 12 * HOUR) {
    if (!this.on || !user) return; const k = `${user.id}|${action}|${side}|${target}`, now = this.now(); if (now - (this.told.get(k) ?? -Infinity) < every) return;
    if (this.told.size > 5000) for (const [x, at] of this.told) if (now - at >= 12 * HOUR) this.told.delete(x);
    this.told.set(k, now); this.audit.write(user, action, target, null, null, side);
  }
  /** Mở một đơn mà nguồn không phải của mình. Xem nguồn đơn của chính mình là việc hằng ngày, không ghi. */
  sawOrder(user, side, o) { if (this.on && user && !this.owns(user, side, o) && this.sees(side, o)) this.tell(user, "Xem nguồn đơn", this._ref(side, o), side); }
  /** Mở tệp gốc của người khác, và mọi lần tải tệp gốc về máy. */
  sawFile(user, side, f, { down = false } = {}) { if (!this.on) return; if (down) this.tell(user, "Tải tệp gốc", `Tệp #${f.id}`, side, 0); else if (!this.ownsFile(user, side, f)) this.tell(user, "Mở tệp gốc", `Tệp #${f.id}`, side); }

  /**
   * Nhật ký cho người không được xem hết nguồn: bỏ các ô nguồn trong phần trước, sau; che tên nhóm, tên tệp nằm ở phần đối tượng.
   * Chỉ giữ đối tượng có dạng đã biết là không lộ nguồn.
   */
  logRows(rows) {
    if (this.all()) return rows; const ok = /\((?:Châu Âu )?#\d+\)$|^(?:Khách|Tệp) #\d+|^\d+ đơn |^TW-|^CA-/, about = /tài khoản|mật khẩu|đăng nhập|đăng xuất|vai trò|máy lạ|mã 6 số|mã dự phòng|cài đặt|sao lưu|khách|quy trình/i;
    const pick = v => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => !SECRET.includes(k) && !["tep", "note", "reason", "summary", "requirements", "ctv_note"].includes(k))) : v);
    return rows.map(r => ({ ...r, target: ok.test(r.target) || about.test(r.action) ? r.target : r.target ? "(đã ẩn)" : "", before: pick(r.before), after: pick(r.after) }));
  }

  // ---------- Đơn, nhóm chưa có chủ ----------
  /** Tên theo mã của những tài khoản không còn làm việc. Đơn, nhóm của họ vẫn ghi tên họ cho tới khi có người giao lại, nên mở khóa tài khoản là đâu vào đấy. */
  _gone() { return new Map(this.db.all("SELECT id, name FROM users WHERE status<>'active'").map(u => [u.id, u.name])); }
  _live(side, more = "") { return this.db.all(`SELECT id, code, title, status, group_id, officer_id, source, created_id, created_by, created_at FROM ${TABLES[side].orders} WHERE status<>'archived' ${more} ORDER BY status='published' DESC, id DESC`); }
  /**
   * Các đơn còn dùng mà chưa biết của ai hoặc của tài khoản đã khóa, và các nhóm Zalo như vậy. Giao nhóm cho ai thì đơn của nhóm thành của người đó.
   * was: tên người phụ trách trước, đã khóa tài khoản.
   */
  orphans(side) {
    const T = TABLES[side], gone = this._gone(), free = id => !id || gone.has(id), groups = this.db.all(`SELECT id, name, status, officer_id FROM ${T.groups} WHERE status<>'removed' ORDER BY name`).filter(g => free(g.officer_id)), rows = this._live(side).filter(o => free(o.officer_id)).map(o => ({ ...o, own: this.owner(side, o) })).filter(o => free(o.own));
    const n = new Map(); for (const o of rows) if (o.group_id) n.set(o.group_id, (n.get(o.group_id) || 0) + 1); const known = new Set(groups.map(g => g.id));
    return { side, total: rows.length, groups: groups.map(({ officer_id, ...g }) => ({ ...g, orders: n.get(g.id) || 0, was: gone.get(officer_id) || "" })).sort((a, b) => b.orders - a.orders), orders: rows.filter(o => !known.has(o.group_id)).map(o => ({ id: o.id, code: o.code, title: o.title, status: o.status, by: o.source === "zalo" ? "Nhóm Zalo đã gỡ" : o.created_by || "", was: gone.get(o.own) || "", at: o.created_at })) };
  }
  /** Đơn của một nhóm còn ghi thẳng tên tài khoản đã khóa: giao nhóm cho người mới thì các đơn này đi theo. */
  leftIn(side, groupId) { const gone = this._gone(); return this._live(side, "AND officer_id IS NOT NULL").filter(o => o.group_id === String(groupId) && gone.has(o.officer_id)).map(o => o.id); }
  /** Một người đang phụ trách bao nhiêu nhóm, bao nhiêu đơn còn dùng. */
  holds(side, userId) { return { groups: this.db.get(`SELECT COUNT(*) AS n FROM ${TABLES[side].groups} WHERE status<>'removed' AND officer_id=?`, userId).n, orders: this._live(side).filter(o => this.owner(side, o) === userId).length }; }
  /** open: tên những người xem được mọi nguồn khi khóa bật; limited: số người còn lại, để biết bật khóa thì có tác dụng với ai. */
  people() { const all = this.db.all("SELECT * FROM users WHERE status='active' ORDER BY name").map(u => ({ name: u.name, open: this.full(u) })); return { open: all.filter(u => u.open).map(u => u.name), limited: all.filter(u => !u.open).length }; }
}

/** Dùng khi không có khóa: các bài thử dựng riêng từng phần. */
const NO_LOCK = new SourceLock({ db: null, settings: { get: () => false }, audit: null });

module.exports = { SourceLock, NO_LOCK, SECRET, OTHERS, NOBODY };
