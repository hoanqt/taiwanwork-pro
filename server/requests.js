/**
 * Yêu cầu phối hợp giữa các cán bộ, chỉ có ở web hai tab (nâng cấp lần 3, chủ dự án chọn bản "Chỉ hỏi và trả lời" lúc 22:24 ngày 31/12/2026).
 * Khi khóa nguồn đơn đang bật, người không xem được nguồn của một đơn gửi câu hỏi ngay ở đơn đó; web tự chuyển tới đúng người phụ trách.
 * Người nhận trả lời, chuyển quản lý, hoặc từ chối kèm lý do. Tệp này không mở quyền xem nguồn cho ai: câu trả lời chỉ là chữ người nhận tự gõ.
 *
 * Người nhận tính lại mỗi lần đọc theo lock.owner, nên đơn giao sang người khác thì câu hỏi đang chờ cũng sang theo.
 * Đơn chưa có người phụ trách, hoặc người đó đã nghỉ, thì câu hỏi tới Super Admin.
 * Người hỏi thấy tên người phụ trách, kể cả phụ trách qua nhóm Zalo (chủ dự án duyệt lúc 00:38 ngày 01/01/2027); tên nhóm, người gửi, tin gốc vẫn che.
 * Câu hỏi, câu trả lời được mã hóa khi lưu. Nhật ký chỉ ghi ai hỏi, ai trả lời đơn nào, không ghi nội dung.
 */
const { AppError } = require("./errors");
const { can, inMarket, serves, visits, reachOf, MARKETS } = require("./permissions");
const { encrypt, decrypt } = require("./security");

/** MAX_OPEN: một người chờ trả lời nhiều nhất chừng này câu. RECENT: câu đã xong còn hiện ở Tổng quan bao nhiêu ngày. */
const MAX_OPEN = 30, MAX_Q = 1000, MAX_A = 2000, RECENT = 30, DAY = 86400e3;
const SAID = { answer: "Trả lời yêu cầu phối hợp", pass: "Chuyển yêu cầu phối hợp cho quản lý", refuse: "Từ chối yêu cầu phối hợp", withdraw: "Bỏ yêu cầu phối hợp" };
const boss = u => u.role === "super_admin", manages = u => boss(u) || can(u, "groups.manage");

class RequestService {
  /** orders: { dai_loan, chau_au } là kho đơn của từng bên. */
  constructor({ db, audit, users, lock, orders, secretKey, now = Date.now }) { Object.assign(this, { db, audit, users, lock, orders, key: secretKey, now, tell: () => {} }); }
  /** Báo về điện thoại những người đang phải trả lời câu này. Câu báo không có tên đơn hay tên người hỏi. */
  _ring(id) { const a = this.db.get("SELECT * FROM order_asks WHERE id=?", id), o = a && this._order(a.side, a.order_id); if (o) this.tell(this.db.all("SELECT * FROM users WHERE status='active'").filter(u => this._mine(u, a, o)).map(u => u.id), "ask_new", a.side); }
  _iso(t = this.now()) { return new Date(t).toISOString(); }
  _seal(text) { return text ? encrypt(this.key, text) : ""; }
  _open(text) { if (!text) return ""; try { return decrypt(this.key, text); } catch { return "(không mở được, sai khóa)"; } }
  _text(v, max, empty) {
    const s = (typeof v === "string" ? v : "").replace(/\r\n?/g, "\n").trim();
    if (empty && s.length < 2) throw new AppError(400, empty); if (s.length > max) throw new AppError(400, `Nội dung dài quá ${max} chữ. Hãy viết ngắn lại.`); return s;
  }

  // ---------- Câu hỏi đang nằm ở ai ----------
  /** Còn làm việc được với đơn của bên này, kể cả người bên kia sang đăng đơn của mình. Super Admin, quản lý nhận câu hỏi thì phải là người của đúng bên (_mine). */
  _works(u, side) { return !!u && u.status === "active" && serves(u, side) && can(u, "orders.view"); }
  /** Người phụ trách đơn còn làm việc ở bên này. null: không có ai, câu hỏi tới Super Admin. */
  _owner(side, o) { const id = this.lock.owner(side, o), u = id ? this.users.byId(id) : null; return this._works(u, side) ? u : null; }
  /** owner: người phụ trách đơn; admin: Super Admin vì đơn chưa có người phụ trách; manager: đã được chuyển cho quản lý; self: đơn nay thuộc chính người hỏi. */
  _at(a, o) { if (a.pool) return "manager"; const u = this._owner(a.side, o); return !u ? "admin" : u.id === a.from_id ? "self" : "owner"; }
  _mine(user, a, o) {
    if (a.status !== "open" || a.from_id === user.id || a.passed_by === user.id || !this._works(user, a.side)) return false; const at = this._at(a, o);
    if (at !== "owner" && !inMarket(user, a.side)) return false;
    return at === "owner" ? this.lock.owner(a.side, o) === user.id : at === "admin" ? boss(user) : at === "manager" && manages(user);
  }
  /** Có quản lý nào khác để chuyển câu hỏi không. Đã chuyển một lần thì quản lý phải trả lời hoặc từ chối, không chuyển vòng quanh. */
  _canPass(user, a) { return !a.pool && this.db.all("SELECT * FROM users WHERE status='active'").some(u => u.id !== user.id && u.id !== a.from_id && manages(u) && inMarket(u, a.side) && this._works(u, a.side)); }

  // ---------- Bản cho từng người xem ----------
  _order(side, id) { return this.orders[side].byId(id); }
  _name(id) { const u = id ? this.users.byId(id) : null; return u ? u.name : "Tài khoản đã xóa"; }
  _base(a, o) { return { id: a.id, order: { id: o.id, code: o.code, title: o.title }, question: this._open(a.question_enc), urgent: !!a.urgent, at: a.created_at, state: a.status, answer: this._open(a.answer_enc), done_at: a.done_at }; }
  /**
   * Bản cho người hỏi. Chỉ nói tên người phụ trách khi tên đó đã hiện sẵn trên đơn (officer_id);
   * phụ trách theo nhóm Zalo hay theo người nhập đơn thì chỉ ghi "Người phụ trách đơn", vì nói tên là nói ra nguồn.
   */
  _forAsker(a, o) {
    const at = a.status === "open" ? this._at(a, o) : a.done_as, who = id => (id ? this._name(id) : "") || "Người phụ trách đơn";
    const by = a.status === "open" ? "" : at === "owner" ? who(a.done_by) : `${this._name(a.done_by)} (${at === "admin" ? "Super Admin" : "Quản lý"})`;
    return { ...this._base(a, o), mine: true, to: a.status !== "open" || at === "self" ? "" : at === "owner" ? who(this.lock.owner(a.side, o)) : at === "admin" ? "Super Admin" : "Quản lý", passed: !!a.pool, yours: at === "self", by, unseen: a.status !== "open" && !a.seen_at };
  }
  _forOwner(user, a, o) { return { ...this._base(a, o), from: this._name(a.from_id), note: this._open(a.note_enc), passed: !!a.pool, ...(a.status === "open" ? { can_pass: this._canPass(user, a) } : { by: a.done_by === user.id ? "Anh/chị" : "" }) }; }
  _rows(sql, ...args) { return this.db.all(`SELECT * FROM order_asks WHERE ${sql}`, ...args).map(a => ({ a, o: this._order(a.side, a.order_id) })).filter(x => x.o); }
  /** Câu hỏi đang chờ người này, việc gấp và câu cũ đứng trước. */
  _waiting(user, side) { return this._rows("status='open' AND side=? AND from_id<>? ORDER BY urgent DESC, id", side, user.id).filter(({ a, o }) => this._mine(user, a, o)); }

  /** Hai danh sách ở Tổng quan. can_ask: có đơn nào đang bị che nguồn với người này không, người xem được hết thì không có gì để hỏi. other: còn câu chờ trả lời ở bên kia, chỉ người làm cả hai bên mới có. */
  list(user, side) {
    const waiting = this._waiting(user, side).map(({ a, o }) => this._forOwner(user, a, o)), since = this._iso(this.now() - RECENT * DAY);
    const mine = this._rows("from_id=? AND side=? AND (status='open' OR (status<>'withdrawn' AND seen_at IS NULL)) ORDER BY status='open', id DESC LIMIT 100", user.id, side).map(({ a, o }) => this._forAsker(a, o));
    const done = this._rows("side=? AND status IN ('answered','refused') AND done_at>=? AND ((from_id=? AND seen_at IS NOT NULL) OR done_by=?) ORDER BY done_at DESC LIMIT 20", side, since, user.id, user.id).map(({ a, o }) => (a.from_id === user.id ? this._forAsker(a, o) : this._forOwner(user, a, o)));
    const over = reachOf(user).find(s => s !== side), n = over ? this._waiting(user, over).length : 0;
    return { on: this.lock.active || this.lock.visiting, can_ask: !this.lock.all(), waiting, mine, done, other: n ? { side: over, name: MARKETS[over], n } : null };
  }
  /** Con số nhỏ cạnh mục Tổng quan. */
  count(user, side) { return { waiting: this._waiting(user, side).length, answered: this.db.get("SELECT COUNT(*) AS n FROM order_asks WHERE from_id=? AND side=? AND status IN ('answered','refused') AND seen_at IS NULL", user.id, side).n }; }
  /** Câu hỏi về một đơn mà người này đã gửi hoặc đang phải trả lời. can_ask: được gửi câu mới không. */
  ofOrder(user, side, id) {
    const o = this._need(side, id), rows = this._rows("side=? AND order_id=? AND status<>'withdrawn' ORDER BY id DESC LIMIT 50", side, o.id);
    const waiting = rows.filter(x => this._mine(user, x.a, o)).map(x => this._forOwner(user, x.a, o)), mine = rows.filter(x => x.a.from_id === user.id).slice(0, 5).map(x => this._forAsker(x.a, o));
    return { waiting, mine, can_ask: this._may(side, o) && !mine.some(x => x.state === "open") };
  }

  // ---------- Gửi, trả lời ----------
  _need(side, id) { const o = this._order(side, id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); return o; }
  /** Nguồn đơn có đang bị che không: khóa đang bật, hoặc người hỏi là cán bộ bên kia sang đăng đơn (khi đó lúc nào cũng che). */
  get _shut() { return this.lock.active || this.lock.visiting; }
  /** Chỉ hỏi khi nguồn đơn đang bị che với chính người hỏi, tức là khóa đang bật và đơn không phải của mình. */
  _may(side, o) { return this._shut && !this.lock.sees(side, o) && o.status !== "archived"; }
  _log(user, action, side, o, after = null) { this.audit.write(user, action, this.lock._ref(side, o), null, after, side); }

  ask(user, side, id, { question, urgent } = {}) {
    const o = this._need(side, id);
    if (!this._shut || this.lock.sees(side, o)) throw new AppError(409, "Anh/chị đang xem được nguồn của đơn này nên không cần gửi yêu cầu phối hợp.", "NOT_HIDDEN");
    if (o.status === "archived") throw new AppError(409, "Đơn này đã lưu trữ, không gửi yêu cầu phối hợp được.");
    const text = this._text(question, MAX_Q, "Hãy ghi câu hỏi.");
    const id_new = this.db.tx(() => {
      const open = this.db.all("SELECT side, order_id FROM order_asks WHERE from_id=? AND status='open'", user.id);
      if (open.some(a => a.side === side && a.order_id === o.id)) throw new AppError(409, "Anh/chị đã hỏi về đơn này và đang chờ trả lời.", "ASKED");
      if (open.length >= MAX_OPEN) throw new AppError(409, `Anh/chị đang có ${MAX_OPEN} câu hỏi chờ trả lời. Chờ trả lời hoặc bỏ bớt rồi gửi tiếp.`);
      const made = this.db.insert("order_asks", { side, order_id: o.id, from_id: user.id, urgent: urgent === true ? 1 : 0, question_enc: this._seal(text), created_at: this._iso() });
      this._log(user, "Gửi yêu cầu phối hợp", side, o, urgent === true ? { muc_do: "Gấp" } : null); return made;
    });
    this._ring(id_new);
    return this.ofOrder(user, side, o.id);
  }

  /** answer, refuse, pass: việc của người nhận. withdraw, seen: việc của người hỏi. Người ngoài cuộc thì coi như không có câu hỏi này. */
  act(user, side, id, { action, text } = {}) {
    const a = this.db.get("SELECT * FROM order_asks WHERE id=? AND side=?", Number(id) || 0, side), o = a && this._order(side, a.order_id), gone = () => new AppError(404, "Không tìm thấy câu hỏi này, hoặc câu hỏi đã chuyển cho người khác. Hãy tải lại trang.");
    if (!o) throw gone(); const asker = a.from_id === user.id;
    if (["withdraw", "seen"].includes(action)) {
      if (!asker) throw gone();
      if (action === "seen") { if (a.status === "open") throw new AppError(409, "Câu hỏi này chưa có trả lời."); if (!a.seen_at) this.db.update("order_asks", { seen_at: this._iso() }, "id=?", a.id); return { ok: true }; }
      if (a.status !== "open") throw new AppError(409, "Câu hỏi này đã có trả lời. Hãy tải lại trang.");
      return this._end(user, a, o, action, { status: "withdrawn", done_at: this._iso(), done_by: user.id });
    }
    if (!["answer", "refuse", "pass"].includes(action)) throw new AppError(400, "Thao tác không hợp lệ.");
    if (a.status !== "open" && !asker && (a.done_by === user.id || manages(user))) throw new AppError(409, "Câu hỏi này đã xong. Hãy tải lại trang.");
    if (!this._mine(user, a, o)) throw gone();
    if (action === "pass") {
      if (!this._canPass(user, a)) throw new AppError(409, a.pool ? "Câu hỏi này đã được chuyển cho quản lý. Hãy trả lời hoặc từ chối." : "Không có quản lý nào khác để chuyển.");
      return this._end(user, a, o, action, { pool: "manager", passed_by: user.id, note_enc: this._seal(this._text(text, MAX_Q)) });
    }
    const say = this._text(text, MAX_A, action === "refuse" ? "Hãy ghi lý do từ chối." : "Hãy ghi câu trả lời.");
    return this._end(user, a, o, action, { status: action === "refuse" ? "refused" : "answered", answer_enc: this._seal(say), done_by: user.id, done_as: this._at(a, o), done_at: this._iso() });
  }
  /** Hai người cùng bấm một lúc thì chỉ người đầu được ghi. */
  _end(user, a, o, action, patch) {
    this.db.tx(() => { if (!this.db.update("order_asks", patch, "id=? AND status='open' AND pool=?", a.id, a.pool)) throw new AppError(409, "Câu hỏi này vừa có người xử lý. Hãy tải lại trang."); this._log(user, SAID[action], a.side, o); });
    if (action === "pass") this._ring(a.id); else if (action !== "withdraw") this.tell([a.from_id], "ask_done", a.side);
    return { ok: true };
  }
}

/** Đường dẫn của một bên. Bên nào do base quyết định, cán bộ bên kia bị chặn ở route(). */
const requestRoutes = (route, base, side, asks) => {
  route("GET", `${base}/asks`, "orders.view", req => asks.list(req.user, side));
  route("GET", `${base}/asks/count`, "orders.view", req => asks.count(req.user, side));
  route("POST", `${base}/asks/:id`, "orders.view", req => asks.act(req.user, side, req.params.id, req.body || {}));
  route("GET", `${base}/orders/:id/asks`, "orders.view", req => asks.ofOrder(req.user, side, req.params.id));
  route("POST", `${base}/orders/:id/asks`, "orders.view", req => asks.ask(req.user, side, req.params.id, req.body || {}));
};

module.exports = { RequestService, requestRoutes, MAX_OPEN };
