/**
 * Việc hôm nay của từng cán bộ, nhắc việc, giao việc và mẫu câu dùng nhanh, chỉ có ở web hai tab (lần 8, chủ dự án duyệt lúc 01:32 ngày 01/01/2027).
 * Nội dung việc được mã hóa vì trong đó có thể có tên khách; chỉ người nhận và người giao đọc được. Việc gắn với khách nào thì xóa khách là xóa theo.
 * Việc quá hạn giữ (cùng số tháng với thông tin khách) tính từ lúc xong, hoặc từ hạn nếu bỏ quên, thì xóa hẳn, cả trong bản sao lưu (wipeTask ở backup.js).
 */
const { AppError } = require("./errors");
const { MARKETS, can, inMarket, marketsOf, serves, reachOf } = require("./permissions");
const { encrypt, decrypt } = require("./security");
const { wipeTask } = require("./backup");
const { addMonths } = require("./leads");

const DAY = 86400e3, VN = 7 * 3600e3, MAX_TEXT = 500, MAX_OPEN = 200, MAX_PHRASES = 20;
const endOfDay = t => (Math.floor((t + VN) / DAY) + 1) * DAY - VN;
/** Mẫu câu có sẵn. {ten}, {don}, {can_bo}, {link} được điền trên máy cán bộ khi bấm dùng; web không tự gửi đi đâu. */
const PHRASES = [
  { title: "Chào khách mới", text: "Chào {ten}, em là {can_bo}. Em nhận được số của anh/chị để lại trên web về đơn {don}. Anh/chị tiện nghe máy lúc nào để em gọi tư vấn ạ?" },
  { title: "Gọi chưa được", text: "Chào {ten}, em là {can_bo}, vừa gọi cho anh/chị về đơn {don} mà chưa được. Anh/chị rảnh lúc nào nhắn em, em gọi lại ạ." },
  { title: "Gửi đơn cho khách xem", text: "Em gửi {ten} thông tin đơn {don}: {link}. Anh/chị xem rồi có chỗ nào chưa rõ thì hỏi em ạ." },
  { title: "Nhắc lịch hẹn", text: "Chào {ten}, em là {can_bo}. Em nhắn để nhắc lịch hẹn của mình. Có gì thay đổi anh/chị báo em ạ." }
];

class CareService {
  constructor({ db, audit, settings, users, leads, tickets, asks, secretKey, backup = null, now = Date.now }) { Object.assign(this, { db, audit, settings, users, leads, tickets, asks, key: secretKey, backup, now, workers: null, tell: () => {} }); }
  _iso(t = this.now()) { return new Date(t).toISOString(); }
  _open(t) { if (!t) return ""; try { return decrypt(this.key, t); } catch { return "(không mở được, sai khóa)"; } }

  // ---------- Việc nhắc, việc giao ----------
  _fits(u, side) { return !!u && u.status === "active" && serves(u, side) && can(u, "leads.own"); }
  _due(v) { const at = Date.parse(v || ""), t = this.now(); if (!Number.isFinite(at) || at < t - 60e3 || at > t + 365 * DAY) throw new AppError(400, "Hãy chọn ngày giờ, từ bây giờ tới 1 năm.", "NEED_TIME"); return this._iso(at); }
  _text(v) { const s = String(typeof v === "string" ? v : "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim(); if (s.length < 2) throw new AppError(400, "Hãy ghi việc cần làm.", "NEED_TEXT"); if (s.length > MAX_TEXT) throw new AppError(400, `Việc dài quá ${MAX_TEXT} chữ. Hãy viết ngắn lại.`); return s; }
  _task(actor, id) { const t = this.db.get("SELECT * FROM staff_tasks WHERE id=? AND erased_at IS NULL", Number(id) || 0); if (!t || (t.user_id !== actor.id && t.by_id !== actor.id)) throw new AppError(404, "Không tìm thấy việc này trong danh sách của bạn."); return t; }
  _view(t, actor) {
    const u = this.users.byId(t.user_id), k = t.ticket_id && this.tickets ? this.db.get("SELECT * FROM tickets WHERE id=?", t.ticket_id) : null;
    return { id: t.id, version: t.version, side: t.side, text: this._open(t.text_enc), due_at: t.due_at, late: !t.done_at && t.due_at < this._iso(), done_at: t.done_at, mine: t.user_id === actor.id, user_name: u ? u.name : "Tài khoản đã xóa", user_off: !this._fits(u, t.side), by_name: t.by_id && t.by_id !== t.user_id ? t.by_name : "", lead: this.leads.brief(actor, t.lead_id), ticket: k ? { id: k.id, code: k.code, open: this.tickets._may(actor, k) } : null };
  }
  add(actor, data) {
    const text = this._text(data.text), due_at = this._due(data.due_at), lead = data.lead_id ? this.db.get("SELECT * FROM leads WHERE id=? AND erased_at IS NULL", Number(data.lead_id) || 0) : null, ticket = data.ticket_id ? this.db.get("SELECT * FROM tickets WHERE id=? AND erased_at IS NULL", Number(data.ticket_id) || 0) : null;
    if (data.lead_id && !this.leads.sees(actor, lead)) throw new AppError(404, "Không tìm thấy khách này trong danh sách của bạn."); if (data.ticket_id && (!ticket || !this.tickets._may(actor, ticket))) throw new AppError(404, "Không tìm thấy phiếu này trong danh sách của bạn.");
    const side = lead ? lead.market : ticket ? ticket.side : MARKETS[data.side] && inMarket(actor, data.side) ? data.side : marketsOf(actor)[0], to = data.user_id && data.user_id !== actor.id ? this.users.byId(data.user_id) : actor;
    if (to.id !== actor.id) {
      if (!can(actor, "leads.all") || !inMarket(actor, side)) throw new AppError(403, "Chỉ quản lý được giao việc cho người khác.", "FORBIDDEN"); if (!this._fits(to, side) || !inMarket(to, side)) throw new AppError(400, "Người này đang bị khóa, làm ở bên khác hoặc không có quyền chăm sóc khách.");
      if (lead && !this.leads.sees(to, lead)) throw new AppError(409, "Người nhận việc chưa phụ trách khách này nên không mở được. Hãy giao khách cho họ trước.");
    }
    if (this.db.get("SELECT COUNT(*) AS n FROM staff_tasks WHERE user_id=? AND done_at IS NULL AND erased_at IS NULL", to.id).n >= MAX_OPEN) throw new AppError(409, `Đang có ${MAX_OPEN} việc chưa xong. Hãy làm xong hoặc bỏ bớt rồi thêm tiếp.`);
    const now = this._iso(), id = this.db.insert("staff_tasks", { side, user_id: to.id, by_id: actor.id, by_name: actor.name, text_enc: encrypt(this.key, text), lead_id: lead ? lead.id : null, ticket_id: ticket ? ticket.id : null, due_at, created_at: now, updated_at: now });
    if (to.id !== actor.id) { this.audit.write(actor, "Giao việc", to.name, null, null, side); this.tell([to.id], "task_new", side); } return this._view(this.db.get("SELECT * FROM staff_tasks WHERE id=?", id), actor);
  }
  /** done, reopen, move (đổi giờ), drop (bỏ hẳn, chỉ người giao). */
  act(actor, id, { action, due_at } = {}) {
    const t = this._task(actor, id), now = this._iso(), put = x => { this.db.update("staff_tasks", { ...x, version: t.version + 1, updated_at: now }, "id=?", t.id); return this._view(this.db.get("SELECT * FROM staff_tasks WHERE id=?", t.id), actor); };
    if (action === "done") return put({ done_at: t.done_at || now }); if (action === "reopen") return put({ done_at: null }); if (action === "move") return put({ due_at: this._due(due_at) });
    if (action === "drop") { if (t.by_id !== actor.id) throw new AppError(403, "Việc do quản lý giao thì chỉ người giao bỏ được. Anh/chị đánh dấu Đã xong giúp."); this.db.tx(() => this._wipe(t.id)); this.forgetCopies(); return { id: t.id, dropped: true }; }
    throw new AppError(400, "Thao tác không hợp lệ.");
  }

  // ---------- Việc hôm nay ----------
  /** Mọi việc của người này tới hết hôm nay, và lịch 7 ngày tới. Quản lý mọi khách thì có thêm bảng của từng người. */
  today(actor, side = "") {
    const t = this.now(), now = this._iso(t), tonight = this._iso(endOfDay(t)), week = this._iso(endOfDay(t) + 7 * DAY), sides = reachOf(actor, side), home = marketsOf(actor).filter(m => sides.includes(m)), names = this.leads._names();
    const leads = this.db.all("SELECT * FROM leads WHERE officer_id=? AND erased_at IS NULL AND status IN ('new','appointment') AND due_at IS NOT NULL AND market IN (SELECT value FROM json_each(?)) ORDER BY due_at", actor.id, JSON.stringify(sides)), show = l => this.leads._view(l, actor, names);
    const tasks = this.db.all("SELECT * FROM staff_tasks WHERE user_id=? AND done_at IS NULL AND erased_at IS NULL ORDER BY due_at", actor.id).filter(x => sides.includes(x.side)).map(x => this._view(x, actor)), tickets = this.tickets.list(actor, { status: "mine", side, size: 50 }).tickets, cut = (list, a) => list.slice(0, a);
    const calls = leads.filter(l => l.due_at <= tonight), ahead = [...leads.filter(l => l.due_at > tonight && l.due_at <= week).map(l => ({ at: l.due_at, lead: show(l) })), ...tasks.filter(x => x.due_at > tonight && x.due_at <= week).map(x => ({ at: x.due_at, task: x }))].sort((a, b) => a.at.localeCompare(b.at));
    const expiring = this.db.all("SELECT * FROM leads WHERE officer_id=? AND erased_at IS NULL AND market IN (SELECT value FROM json_each(?))", actor.id, JSON.stringify(sides)).filter(l => this.leads._expiring(l));
    return {
      now, calls: cut(calls.map(show), 50), calls_total: calls.length, tickets, tasks: cut(tasks.filter(x => x.due_at <= tonight), 50), ahead: cut(ahead, 50), later: tasks.filter(x => x.due_at > week).length, expiring: cut(expiring.map(show), 20),
      done: this.db.all("SELECT * FROM staff_tasks WHERE user_id=? AND done_at>=? AND erased_at IS NULL ORDER BY done_at DESC LIMIT 20", actor.id, this._iso(endOfDay(t) - DAY)).map(x => this._view(x, actor)),
      given: this.db.all("SELECT * FROM staff_tasks WHERE by_id=? AND user_id<>? AND erased_at IS NULL AND done_at IS NULL ORDER BY due_at LIMIT 50", actor.id, actor.id).filter(x => sides.includes(x.side)).map(x => this._view(x, actor)),
      ...(this.workers ? { files: this.workers.today(actor, sides) } : {}), asks: can(actor, "orders.view") ? sides.reduce((n, m) => n + this.asks.count(actor, m).waiting, 0) : 0, phrases: this.phrases(), ...(can(actor, "leads.all") ? { team: this.team(home), waiting: this._waiting(home) } : {})
    };
  }
  /** Con số cạnh mục Việc hôm nay: việc đã tới giờ. */
  count(actor, side = "") {
    const now = this._iso(), sides = reachOf(actor, side), list = JSON.stringify(sides), n = (sql, ...a) => this.db.get(sql, ...a).n;
    return { due: n("SELECT COUNT(*) AS n FROM leads WHERE officer_id=? AND erased_at IS NULL AND status IN ('new','appointment') AND due_at<=? AND market IN (SELECT value FROM json_each(?))", actor.id, now, list) + n("SELECT COUNT(*) AS n FROM staff_tasks WHERE user_id=? AND done_at IS NULL AND erased_at IS NULL AND due_at<=? AND side IN (SELECT value FROM json_each(?))", actor.id, now, list) + n("SELECT COUNT(*) AS n FROM tickets WHERE officer_id=? AND erased_at IS NULL AND status<>'done' AND due_at<=? AND side IN (SELECT value FROM json_each(?))", actor.id, now, list), tickets: this.tickets.summary(actor, side) };
  }
  /** Khách và phiếu chưa có ai lo, để quản lý chia. */
  _waiting(sides) {
    const names = this.leads._names(), leads = this.db.all("SELECT * FROM leads WHERE erased_at IS NULL AND status NOT IN ('stopped','passed') AND market IN (SELECT value FROM json_each(?))", JSON.stringify(sides)).filter(l => !this.leads._works(names.get(l.officer_id), l)).length;
    return { leads, tickets: this.db.all("SELECT * FROM tickets WHERE erased_at IS NULL AND status<>'done' AND side IN (SELECT value FROM json_each(?))", JSON.stringify(sides)).filter(t => !this._fits(t.officer_id ? this.users.byId(t.officer_id) : null, t.side)).length };
  }
  /** Mỗi người đang giữ bao nhiêu việc, trễ bao nhiêu. Chỉ là con số, không có tên khách hay nội dung việc. */
  team(sides) {
    const now = this._iso(), list = JSON.stringify(sides), by = (sql, ...a) => new Map(this.db.all(sql, ...a).map(r => [r.id, r])); const leads = by("SELECT officer_id AS id, COUNT(*) AS n, SUM(due_at<=?) AS late FROM leads WHERE erased_at IS NULL AND status IN ('new','appointment') AND market IN (SELECT value FROM json_each(?)) GROUP BY officer_id", now, list), tickets = by("SELECT officer_id AS id, COUNT(*) AS n, SUM(due_at<=?) AS late FROM tickets WHERE erased_at IS NULL AND status<>'done' AND side IN (SELECT value FROM json_each(?)) GROUP BY officer_id", now, list), tasks = by("SELECT user_id AS id, COUNT(*) AS n, SUM(due_at<=?) AS late FROM staff_tasks WHERE erased_at IS NULL AND done_at IS NULL AND side IN (SELECT value FROM json_each(?)) GROUP BY user_id", now, list), zero = { n: 0, late: 0 };
    return this.db.all("SELECT * FROM users WHERE status='active' ORDER BY name").filter(u => sides.some(m => this._fits(u, m))).map(u => { const l = leads.get(u.id) || zero, t = tickets.get(u.id) || zero, k = tasks.get(u.id) || zero; return { id: u.id, name: u.name, leads: l.n, leads_late: l.late, tickets: t.n, tickets_late: t.late, tasks: k.n, tasks_late: k.late }; }).filter(r => r.leads || r.tickets || r.tasks).sort((a, b) => b.leads_late + b.tickets_late + b.tasks_late - a.leads_late - a.tickets_late - a.tasks_late || b.leads + b.tickets - a.leads - a.tickets);
  }

  // ---------- Mẫu câu ----------
  phrases() { return this.settings.getRaw("lead_phrases") || PHRASES; }
  setPhrases(actor, list) {
    if (!Array.isArray(list) || list.length > MAX_PHRASES) throw new AppError(400, `Tối đa ${MAX_PHRASES} mẫu câu.`);
    const clean = list.map(p => ({ title: String(p?.title || "").replace(/\s+/g, " ").trim().slice(0, 60), text: String(p?.text || "").replace(/\r\n?/g, "\n").trim().slice(0, 1000) })).filter(p => p.title || p.text); if (clean.some(p => !p.title || p.text.length < 5)) throw new AppError(400, "Mỗi mẫu câu cần có tên và nội dung.");
    this.settings.setRaw("lead_phrases", clean); this.audit.write(actor, "Sửa mẫu câu chăm sóc khách", `${clean.length} mẫu`); return this.phrases();
  }

  // ---------- Chạy mỗi phút, mỗi giờ ----------
  remind() {
    const now = this._iso(), rows = this.db.all("SELECT * FROM staff_tasks WHERE done_at IS NULL AND erased_at IS NULL AND due_at<=? AND due_at>? AND told_for<>due_at", now, this._iso(this.now() - 3600e3));
    for (const t of rows) { this.db.run("UPDATE staff_tasks SET told_for=? WHERE id=?", t.due_at, t.id); this.tell([t.user_id], "task_due", t.side); } return rows.length;
  }
  _wipe(id) { wipeTask((sql, ...p) => this.db.run(sql, ...p), id, this._iso()); }
  wipeOfLead(id) { this.db.all("SELECT id FROM staff_tasks WHERE erased_at IS NULL AND (lead_id=? OR ticket_id IN (SELECT id FROM tickets WHERE lead_id=?))", id, id).forEach(t => this._wipe(t.id)); }
  wipeOfWorker(id) { this.db.all("SELECT id FROM staff_tasks WHERE erased_at IS NULL AND ticket_id IN (SELECT id FROM tickets WHERE worker_id=?)", id).forEach(t => this._wipe(t.id)); }
  purge() {
    const months = this.settings.get("lead_keep_months"), old = this.db.all("SELECT id, done_at, due_at FROM staff_tasks WHERE erased_at IS NULL").filter(t => addMonths(Date.parse(t.done_at || t.due_at), months) <= this.now());
    if (old.length) this.db.tx(() => old.forEach(t => this._wipe(t.id))); return old.length;
  }
  forgetCopies() { return this.backup ? this.backup.forget(this.db.all("SELECT id, created_at, 'task' AS kind FROM staff_tasks WHERE erased_at IS NOT NULL")) : 0; }
}

module.exports = { CareService, PHRASES };
