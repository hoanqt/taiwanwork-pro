const crypto = require("crypto");
const { AppError } = require("./errors");
const { can } = require("./permissions");
const { NO_LOCK } = require("./source-lock");
const { kindOf, exactly } = require("./twin-kinds");

/** Từ mức này trở lên coi là cùng một đơn: không bao giờ tự đăng, phải có người so với đơn đang có rồi mới quyết định. */
const SAME = 95;

/**
 * Mức phải so hai đơn trước khi đăng. Web hai tab theo ô "Giống từ bao nhiêu %" trong Cài đặt, có tác dụng ngay khi bấm Lưu, với cả cán bộ bấm Đăng và web tự đăng
 * (chủ dự án yêu cầu 12:02 ngày 01/01/2027); đặt cao mấy thì từ SAME vẫn phải so. Web chính giữ cách cũ: cán bộ bấm Đăng chỉ bị hỏi từ SAME.
 */
const levelOf = (settings, two) => (two ? Math.min(settings.get("near_duplicate_percent"), SAME) : SAME);

/** Khóa của đơn mà người duyệt đã chọn giữ riêng dù trùng nội dung: khóa thường, dấu § và một đuôi riêng. */
const APART = /§[0-9a-f]{10}$/, apartKey = key => `${key}§${crypto.randomBytes(5).toString("hex")}`;
/** Sửa đơn thì tính lại khóa nhưng giữ cái đuôi, để đơn đã được duyệt giữ riêng không bị báo trùng lại. */
const keepApart = (old, key) => key + (String(old || "").match(APART) || [""])[0], isApart = o => APART.test(o.content_key);

/**
 * Các đơn giống đơn đang có tới mức phải so (level) đang chờ người duyệt, dùng chung cho hai bên. Có hai loại:
 * "o12": đơn số 12 đã nằm ở Chờ duyệt và giống một đơn khác; "i345": tin trong nhóm Zalo trùng hẳn một đơn đang có, chưa thành đơn (chỉ bên Đài Loan).
 * orders phải có: byId, staffView, twinOf(đơn) trả { id, score }, waitingTwins(), setStatus, dropTwin.
 */
class DuplicateService {
  /** files: kho tệp của bên này, để đặt ảnh hai đơn cạnh nhau. */
  constructor({ orders, scanner = null, files = null, side = "dai_loan" }) { Object.assign(this, { orders, scanner, files, side, lock: orders.lock || NO_LOCK, six: !!orders.twinLog }); }
  get level() { return this.orders.level; }
  /** Thuộc loại nào trong sáu loại, chỉ web hai tab. mine: nội dung đơn mới; tin trong nhóm trùng hẳn thì chắc chắn trùng. */
  _kind(mine, old, score, sure = false) { return this.six ? { kind: kindOf(this.side, mine, old, score, { exact: sure || exactly(mine, old) }) } : {}; }

  /**
   * Nguồn đơn đang khóa thì mỗi người chỉ thấy cặp có đơn của mình. Đơn kia của người khác: chỉ báo có khả năng trùng (chủ dự án chọn ngày 31/12/2026),
   * không nói nguồn. Việc so trùng thì máy vẫn so trên mọi đơn.
   * own: người phụ trách đơn mới tự chọn liên hệ người phụ trách đơn cũ hay vẫn đăng đơn của mình, giống bao nhiêu phần trăm cũng vậy (chủ dự án yêu cầu 16:40 ngày 01/01/2027,
   * chỉ web hai tab). Đơn cũ không bị đụng tới nên không cần thấy nguồn của nó. Web không bao giờ tự đăng đơn trùng.
   */
  _open(p, user = this.lock._ctx && this.lock._ctx.user) {
    const L = this.lock, own = L.on && L.owns(user, this.side, p.raw), all = L.all(), a = all || L.sees(this.side, p.raw), b = all || L.sees(this.side, p.old), both = a && b;
    return { any: L.visiting ? own : a || b, both, own, can: can(user, "orders.publish") ? both || own : own && can(user, "orders.publish_own") };
  }
  _shut(open) { return { ...(open.both ? {} : { locked: true, ...(open.own ? { own: true } : {}) }), can: open.can }; }
  /** Ai phụ trách đơn đang có, để cán bộ liên hệ. mine: chính là người đang xem. */
  _old(v, raw) { const s = this._side(v); return this.lock.on ? { ...s, officer_name: s.officer_name || this.lock.ownerName(this.side, raw), mine: this.lock.is(this.lock.owner(this.side, raw)) } : s; }
  /** Đơn đang có, nói rõ ở nguồn nào, ai đăng, ngày nào, ai phụ trách. */
  _side(v) {
    const s = v.origin || {};
    return { id: v.id || null, code: v.code || "", title: v.title, status: v.status, source_name: s.source_name || "", poster: s.poster || "", posted_at: s.posted_at || v.posted_at || v.created_at || null, published_at: v.published_at || null, officer_name: v.officer_name || "", how: s.how || "", again: (s.again || []).slice(0, 5), ...(v.source_hidden ? { source_hidden: v.source_hidden } : {}) };
  }

  /** least: level là các đơn phải so trước khi đăng, 0 là thêm cả đơn gần giống. */
  _pairs(least = this.level) {
    const out = [];
    for (const o of this.orders.waitingTwins(least)) { const t = this.orders.twinOf(o), old = t && this.orders.byId(t.id); if (old && ["published", "pending"].includes(old.status)) out.push({ key: `o${o.id}`, score: t.score, raw: o, mine: this.orders.staffView(o), old, ...this._kind(o, old, t.score) }); }
    if (this.scanner) for (const i of this.scanner.waitingTwins()) { const old = this.orders.byId(i.duplicate_of); if (old) out.push({ key: `i${i.id}`, score: 100, raw: { group_id: i.group_id, source: "zalo" }, mine: this.scanner.twinView(i), old, ...this._kind({}, old, 100, true) }); }
    return out.map(p => ({ ...p, open: this._open(p) })).filter(p => p.open.any);
  }
  count() { return this._pairs().length; }
  /** all: kèm các đơn gần giống, đứng sau. must: tới mức phải so, total chỉ đếm các đơn này. same: từ 95%, chắc tới mức được bỏ cả loạt. */
  list({ all = false } = {}) {
    const rows = this._pairs(all ? 0 : this.level).map(p => ({ key: p.key, score: p.score, ...this._shut(p.open), must: p.score >= this.level, same: p.score >= SAME, ...(p.kind ? { kind: p.kind } : {}), mine: this._side(p.mine), old: this._old(this.orders.staffView(p.old), p.old) })), total = rows.filter(r => r.must).length;
    return { total, near: rows.length - total, same: SAME, level: this.level, items: rows.sort((a, b) => b.can - a.can || b.must - a.must || b.same - a.same || String(b.mine.posted_at).localeCompare(String(a.mine.posted_at))).slice(0, 100) };
  }

  _find(key) {
    const m = /^([oi])(\d{1,12})$/.exec(String(key)), gone = () => new AppError(404, "Đơn trùng này đã có người xử lý. Hãy tải lại trang."); if (!m) throw gone();
    if (m[1] === "o") { const o = this.orders.byId(m[2]), t = o && this.orders.twinOf(o), old = t && this.orders.byId(t.id); if (!old) throw gone(); return { kind: "o", o, raw: o, old, score: t.score, mine: this.orders.staffView(o) }; }
    const i = this.scanner && this.scanner.twinItem(m[2]), old = i && this.orders.byId(i.duplicate_of); if (!old) throw gone();
    return { kind: "i", item: i, raw: { group_id: i.group_id, source: "zalo", code: old.code, id: old.id }, old, score: 100, mine: this.scanner.twinView(i) };
  }
  /** Hai đơn đặt cạnh nhau, đủ mọi ô, để cán bộ so. */
  compare(key) { const p = this._find(key), old = this.orders.staffView(p.old), open = this._open(p); if (!open.any) { if (this.lock.visiting) throw new AppError(404, "Không tìm thấy đơn trùng này."); this.lock.need(this.side, p.old); } return { key, score: p.score, ...this._kind(p.kind === "o" ? p.o : {}, p.old, p.score, p.kind === "i"), ...this._shut(open), must: p.score >= this.level, waiting: p.kind === "o" ? p.o.status === "pending" : p.item.review === "wait", mine: { ...this._side(p.mine), order: p.mine, files: this._files(p.kind === "o" ? p.o.id : 0) }, old: { ...this._old(old, p.old), order: old, files: this._files(old.id) } }; }
  _files(id) { return this.files && id ? this.files.filesOf(id).filter(f => f.on_disk && !f.made).map(({ id: file, name, kind }) => ({ id: file, name, kind })) : []; }

  /**
   * keep: giữ đơn đang có, bỏ đơn trùng (đơn thì vào Lưu trữ, tin thì thôi không hỏi lại).
   * publish: vẫn đăng thành một đơn riêng. edit: thành đơn riêng ở Chờ duyệt để sửa trước.
   */
  decide(actor, key, action, reason = "") {
    const p = this.six && ["keep", "publish", "edit"].includes(action) ? this._find(key) : null, r = this._decide(actor, key, action); if (!p) return r;
    const a = p.kind === "o" ? p.o : { id: r.order ? r.order.id : 0, title: p.mine.title }, k = this._kind(p.kind === "o" ? p.o : {}, p.old, p.score, p.kind === "i").kind;
    this.orders.twinLog.note(actor, this.side, a, p.old, { score: p.score, kind: k ? k.kind : "", action: r.action, reason }); return r;
  }
  _decide(actor, key, action) {
    if (!["keep", "publish", "edit"].includes(action)) throw new AppError(400, "Thao tác không hợp lệ.");
    const p = this._find(key), ref = `${p.old.code} (#${p.old.id})`, open = this._open(p, actor);
    if (!open.can) { if (can(actor, "orders.publish")) this.lock.needBoth(this.side, p.raw, p.old, actor); throw new AppError(403, "Anh/chị chỉ quyết định được đơn trùng do mình phụ trách.", "FORBIDDEN"); }
    if (p.kind === "o") {
      if (p.o.status !== "pending") throw new AppError(409, "Đơn này không còn ở Chờ duyệt. Hãy tải lại trang.");
      if (action === "keep") return { action, order: this.orders.dropTwin(actor, p.o, `Trùng ${p.score}% đơn ${ref}, giữ đơn đang có`) };
      return { action, order: action === "publish" ? this.orders.setStatus(actor, p.o.id, "publish", { compared: true }) : p.mine };
    }
    if (p.item.review !== "wait" && action === "keep") return { action, order: null };
    if (action === "keep") { this.scanner.settleTwin(actor, p.item, `Giữ đơn ${ref}, không đăng tin trùng`); return { action, order: null }; }
    const made = this.scanner.splitTwin(actor, p.item, p.old); if (action === "edit") return { action, order: made };
    // Đơn thiếu thông tin thì chưa đăng được, vẫn nằm ở Chờ duyệt để bổ sung.
    try { return { action, order: this.orders.setStatus(actor, made.id, "publish", { compared: true }) }; }
    catch (err) { if (!err.status) throw err; return { action: "edit", order: made, note: err.message }; }
  }
  /** Tên, số điện thoại người phụ trách một đơn đang có, để cán bộ đang giữ đơn giống nó gọi hay nhắn hỏi. Chỉ đưa ra khi bấm Liên hệ, mỗi lần xem có ghi nhật ký. */
  contact(user, id) {
    const o = this.orders.byId(id); if (!this.six || !o) throw new AppError(404, "Không tìm thấy đơn hàng."); const who = this.lock.owner(this.side, o), u = who ? this.orders.users.byId(who) : null;
    if (!u || u.status !== "active") throw new AppError(409, `Đơn ${o.code} chưa có ai phụ trách. Anh/chị hỏi Super Admin hoặc quản lý.`, "NO_OFFICER");
    if (u.id !== user.id) this.lock.tell(user, "Xem số liên hệ người phụ trách đơn", this.lock._ref(this.side, o), this.side); return { name: u.name, phone: u.phone, me: u.id === user.id, code: o.code };
  }
  /** Giữ hết các đơn đang có, bỏ mọi đơn trùng trong danh sách. Chỉ làm với các mục người bấm đang nhìn thấy. */
  keepAll(actor, keys, reason = "") {
    if (!Array.isArray(keys) || !keys.length || keys.length > 100) throw new AppError(400, "Hãy chọn từ 1 đến 100 đơn trùng."); let ok = 0;
    for (const k of new Set(keys)) try { this.decide(actor, k, "keep", reason); ok++; } catch (err) { if (!err.status) throw err; } return { ok };
  }
}

/** Trước khi đăng một đơn Chờ duyệt: đang có đơn khác trên web giống tới mức phải so mà chưa ai so thì dừng lại hỏi. */
function assertCompared(twin, compared, level = SAME) {
  if (!twin || compared || twin.score < level) return;
  throw new AppError(409, `Đơn này giống ${twin.score}% đơn ${twin.order.code} đang đăng. Hãy mở ra so hai đơn rồi quyết định.`, "NEAR_DUPLICATE", { order_id: twin.order.id, score: twin.score });
}

const duplicateRoutes = (route, base, dup) => {
  if (dup.six) route("GET", `${base}/duplicates/done`, "orders.view", () => dup.orders.twinLog.list(dup.side)); // đứng trước /:key
  route("GET", `${base}/duplicates`, "orders.view", req => dup.list({ all: req.query.all === "1" }));
  route("GET", `${base}/duplicates/:key`, "orders.view", req => dup.compare(req.params.key));
  const DECIDES = ["orders.publish", "orders.publish_own"]; // người chỉ tự đăng đơn của mình thì _open kiểm từng cặp
  if (dup.six) route("GET", `${base}/orders/:id/contact`, DECIDES, req => dup.contact(req.user, req.params.id));
  route("POST", `${base}/duplicates/keep-all`, DECIDES, req => dup.keepAll(req.user, req.body?.keys, req.body?.reason));
  route("POST", `${base}/duplicates/:key`, DECIDES, req => dup.decide(req.user, req.params.key, req.body?.action, req.body?.reason));
};

module.exports = { SAME, levelOf, isApart, apartKey, keepApart, DuplicateService, assertCompared, duplicateRoutes };
