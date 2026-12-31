/**
 * Nick Zalo của từng cán bộ, chỉ có ở web hai tab (nâng cấp lần 4, chủ dự án chọn bản "Làm đủ" lúc 22:53 ngày 31/12/2026).
 *   Nick có chủ   Super Admin chọn cán bộ giữ từng nick. Web chính không biết phần này: danh sách nick vẫn chung, chủ của nick chỉ ghi ở web hai tab.
 *   Tự nối nick   ai được cấp quyền zalo.own thì nối được một nick của mình, chỉ thấy và quản lý nick đó, và tự thêm nhóm mà nick đó đang ở trong (groups.js).
 *   Nghỉ việc     khóa tài khoản thì nick người đó giữ khóa theo; nhóm và đơn chờ giao lại ở mục Giao người phụ trách (source-lock.js, orphans). Không xóa gì.
 *
 * Nick do người khác khóa thì chủ nick không tự mở lại, quét lại mã hay loại bỏ được, nếu không thì Super Admin khóa cũng như không.
 */
const { AppError } = require("../errors");
const { can, inMarket } = require("../permissions");

const SELF = ["qr", "cancel", "screen", "lock", "unlock", "reconnect", "remove"], OTHER = "nguoi-khac";

class NickOwners {
  /** groups: { dai_loan, chau_au } là nhóm Zalo của từng bên; orders: kho đơn từng bên, chỉ để đếm. */
  constructor({ db, audit, users, lock, groups, zalo, log = () => {} }) { Object.assign(this, { db, audit, users, lock, groups, zalo, log, busy: false }); }

  _row(nick) { return this.db.get("SELECT * FROM nick_owners WHERE nick=?", String(nick)) || { nick: String(nick), user_id: "", locked_by: "", off_for: "" }; }
  _put(nick, patch) { const r = { ...this._row(nick), ...patch, updated_at: new Date().toISOString() }; this.db.run("INSERT INTO nick_owners (nick,user_id,locked_by,off_for,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(nick) DO UPDATE SET user_id=excluded.user_id, locked_by=excluded.locked_by, off_for=excluded.off_for, updated_at=excluded.updated_at", r.nick, r.user_id, r.locked_by, r.off_for, r.updated_at); }
  _nick(id) { const n = this.zalo.hub.nicks().find(x => x.id === String(id)); if (!n) throw new AppError(404, "Không còn nick Zalo này. Hãy tải lại trang."); return n; }

  /** Người giữ nick này: { id, name, gone }, gone là tài khoản đã bị khóa. null: chưa giao cho ai. */
  ownerOf(nick) { const id = this._row(nick).user_id, u = id ? this.users.byId(id) : null; return u ? { id: u.id, name: u.name, gone: u.status !== "active" } : null; }
  /** Mã các nick còn trong danh sách mà người này giữ. */
  of(userId) { const mine = new Set(this.db.all("SELECT nick FROM nick_owners WHERE user_id=?", String(userId || "-")).map(r => r.nick)); return this.zalo.hub.nicks().filter(n => mine.has(n.id)).map(n => n.id); }
  /** Người được tự nối nick của mình. Super Admin quản lý mọi nick nên không tính ở đây. */
  self(user) { return !!user && !can(user, "zalo.connect") && can(user, "zalo.own"); }
  held(user, n) { return n.state === "locked" && this._row(n.id).locked_by !== user.id; }

  /** Người này có được biết một nick không: nick của mình; còn nick khác thì như nguồn đơn. Người tự nối nick chỉ thấy nick của mình, trừ khi còn là quản lý nhóm hay được cấp Xem nguồn. */
  shows(user, nick) {
    if (!user || can(user, "zalo.connect") || this._row(nick).user_id === user.id) return true;
    return this.lock.all() && (!can(user, "zalo.own") || can(user, "groups.manage") || this.lock.full(user));
  }

  // ---------- Tự nối nick ----------
  /** Kiểm một việc của người tự nối nick, trả về giới hạn gửi kèm cho nicks.js. */
  limit(user, what, args = {}) {
    if (!SELF.includes(what)) throw new AppError(403, "Việc này chỉ Super Admin làm được.", "FORBIDDEN");
    const mine = this.of(user.id).map(id => this._nick(id)), held = mine.filter(n => this.held(user, n));
    if (["lock", "unlock", "reconnect", "remove"].includes(what)) { const n = mine.find(x => x.id === String(args.id)); if (!n) throw new AppError(404, "Không còn nick Zalo này. Hãy tải lại trang."); if (held.includes(n)) this._held(); }
    if (what === "qr" && mine.length && held.length === mine.length) this._held();
    return { only: mine.filter(n => !held.includes(n)).map(n => n.id), fresh: !mine.length, market: inMarket(user, "dai_loan") ? "dai_loan" : "chau_au" };
  }
  _held() { throw new AppError(403, "Nick này đang do Super Admin khóa. Muốn dùng lại thì nhờ Super Admin mở.", "NICK_HELD"); }

  /** Một việc về nick vừa làm xong, ở web này hay web kia. here: làm ở web này. */
  acted({ what, id, by }, here) {
    if (!id) return; if (what === "remove") return void this.db.run("DELETE FROM nick_owners WHERE nick=?", id);
    if (what === "add" || what === "again") return this._put(id, { locked_by: "", ...(here && by && by.only ? { user_id: by.id, off_for: "" } : {}) });
    if (what === "lock") this._put(id, { locked_by: here && by && by.id ? by.id : OTHER }); else if (what === "unlock") this._put(id, { locked_by: "" });
  }

  // ---------- Super Admin ----------
  /** Giao nick cho một cán bộ, userId trống là không của ai. Trả về các nhóm nick này đang đọc mà chưa ai phụ trách, để hỏi giao luôn. */
  give(actor, nick, userId) {
    const n = this._nick(nick), before = this.ownerOf(n.id), id = String(userId || ""), u = id ? this.users.byId(id) : null;
    if (id && (!u || u.status !== "active")) throw new AppError(400, "Cán bộ này không tồn tại hoặc đang bị khóa.");
    if ((before ? before.id : "") !== id) { this._put(n.id, { user_id: id, off_for: "" }); this.audit.write(actor, "Đổi người giữ nick Zalo", n.name, { officer_id: before ? before.id : null }, { officer_id: id || null }, u && u.market === "chau_au" ? "chau_au" : "dai_loan"); }
    return { free: u ? this.free(n.id, u) : [] };
  }
  /** Nhóm chưa có người phụ trách mà nick này đang đọc, ở những bên người đó làm việc. */
  free(nick, user) { return Object.entries(this.groups).filter(([side]) => inMarket(user, side)).map(([side, s]) => { const of = this.zalo.reach(side).of; return { side, groups: s.kept().filter(g => !g.officer_id && (of.get(g.id) || {}).nick === nick).map(g => ({ id: g.id, name: g.name })) }; }).filter(x => x.groups.length); }
  /** Những người khác cũng có nick ở trong một nhóm, để Super Admin thấy đủ hai nguồn. */
  also(g, links) { const l = links.get(g.id); if (!l) return []; return [...new Set([...l.keys()].map(k => this.ownerOf(k)).filter(o => o && o.id !== g.officer_id).map(o => o.name))]; }

  // ---------- Cán bộ nghỉ việc ----------
  /** Người này đang giữ gì, để xem trước khi khóa tài khoản. */
  holdings(id) {
    const u = this.users.byId(String(id)); if (!u) throw new AppError(404, "Không tìm thấy tài khoản."); const nicks = this.of(u.id).map(x => this._nick(x)).map(n => ({ name: n.name, locked: n.state === "locked" }));
    return { nicks, sides: Object.keys(this.groups).map(side => ({ side, ...this.lock.holds(side, u.id) })).filter(x => x.groups || x.orders) };
  }
  /** Tài khoản bị khóa thì khóa các nick người đó giữ, mỗi lần khóa tài khoản một lượt: Super Admin mở lại nick sau đó thì thôi. Web chính đang bận thì phút sau thử lại. */
  async follow(actor = null) {
    if (this.busy) return; this.busy = true;
    try {
      for (const r of this.db.all("SELECT * FROM nick_owners WHERE user_id<>''")) {
        const u = this.users.byId(r.user_id), gone = !u || u.status !== "active"; if (!gone) { if (r.off_for) this._put(r.nick, { off_for: "" }); continue; }
        const n = this.zalo.hub.nicks().find(x => x.id === r.nick); if (!n || r.off_for === r.user_id) continue;
        if (n.state !== "locked") await this.zalo.lockNick(actor, n.id); this._put(r.nick, { off_for: r.user_id, locked_by: actor ? actor.id : OTHER });
      }
    } catch (err) { this.log("Chưa khóa được nick Zalo của tài khoản đã khóa, sẽ thử lại:", err.message); } finally { this.busy = false; }
  }
}

module.exports = { NickOwners };
