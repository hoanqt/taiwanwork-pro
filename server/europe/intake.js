/**
 * Nạp đơn châu Âu từ tệp (ảnh, PDF, Word, Excel), từ tin dán vào và từ nhóm Zalo của bên Châu Âu. Phần nhận tệp dùng chung ở server/file-intake.js.
 * Mọi đường đều đi qua read(): tách từng đơn, xếp vào ô, tạo đơn Chờ duyệt. Người duyệt xem lại rồi mới đăng.
 * Ảnh trong nhóm hay có hộ chiếu, căn cước của người lao động: không phải thông báo tuyển dụng thì xóa ngay, không giữ chữ.
 */
const { AppError } = require("../errors");
const { SIDE, FIELDS, INTS, vnToday } = require("./orders");
const { FileIntake, NOT_JOB, PAPER, nothing, known, KEEP_DAYS, DAY } = require("../file-intake");
const { albums, nearMessages, HOLD_MS, MAX_SCAN_FILES, MAX_TRIES } = require("../group-files");
const { healthOf } = require("../health");
const { splitEu, parseEu, isTaiwan, personalPaper } = require("./parser");

const WINDOWS = { new: "Từ lần quét trước", "24h": "24 giờ qua", "7d": "7 ngày qua", "30d": "30 ngày qua" }, DAYS = { "24h": 1, "7d": 7, "30d": 30 };
const MAX_ORDERS = 40, AUTO_NAME = "Tự động", NO_HISTORY = "Zalo không trả tin cũ của nhóm này. Chỉ đọc được tin nhận trực tiếp từ lúc kết nối.";
const NOT_EU = "Đây là đơn Đài Loan nên không lấy vào bên Châu Âu, nước khác. Hãy lấy ở bên Đài Loan.";
const empty = () => ({ messages: 0, texts: 0, files: 0, orders: 0, duplicate: 0, ignored: 0, error: 0 });

class EuIntake extends FileIntake {
  constructor({ groups, zalo, ...deps }) {
    super({ ...deps, side: SIDE }); Object.assign(this, { groups, zalo }); this.live = null; this.promise = null;
    this.db.run("UPDATE eu_scans SET status='interrupted', finished_at=?, message='Web khởi động lại khi đang quét. Tin chưa đọc sẽ được đọc ở lần quét sau.' WHERE status='running'", this._iso());
  }

  _groupName(f) { const g = f.group_id ? this.groups.byId(f.group_id) : null; return g ? g.name : ""; }

  parts(text, { ocr = false, refTs }) { const { orders, common } = splitEu(String(text || "").slice(0, 200000)); return orders.map(part => ({ raw: common ? `${common}\n\n${part}` : part, values: known({ ...parseEu(part, { refTs, common, ocr }).order, health_text: healthOf(common ? `${common}\n${part}` : part) }, FIELDS, INTS) })); }
  /** from: xem EuOrderService.createRead. */
  read(actor, text, from, { ocr = false } = {}) {
    const stop = note => ({ ...nothing(note), final: true }), raw = String(text || "").slice(0, 200000); if (personalPaper(raw)) return stop(PAPER);
    const { orders, common } = splitEu(raw); if (!orders.length) return nothing(NOT_JOB); if (isTaiwan(raw)) return { ...stop(NOT_EU), code: "HOME" };
    const items = [], together = [], refTs = from.posted_at ? Date.parse(from.posted_at) : this.now();
    for (const part of orders.slice(0, MAX_ORDERS)) {
      const parsed = parseEu(part, { refTs, common, ocr });
      const r = this.orders.createRead(actor, parsed, { ...from, raw_text: common ? `${common}\n\n${part}` : part, together }); if (r.result === "pending") together.push(r.order.id);
      items.push({ result: r.result, order_id: r.order.id, code: r.order.code, title: r.order.title, reason: r.reason });
    }
    return { status: "done", note: orders.length > MAX_ORDERS ? `Có ${orders.length} đơn, mới tạo ${MAX_ORDERS} đơn đầu. Hãy tách tệp ra để nạp phần còn lại.` : "", items };
  }
  purge() {
    const n = super.purge(); this.db.run("DELETE FROM eu_messages WHERE processed_at IS NOT NULL AND ts < ?", this.now() - KEEP_DAYS * DAY); this.db.run("DELETE FROM eu_scans WHERE status<>'running' AND started_at < ?", this._iso(this.now() - 180 * DAY)); return n;
  }

  // ---------- Lấy đơn từ nhóm Zalo ----------
  /** trigger "auto": web tự lấy, mỗi ngày gom vào một dòng lịch sử. fetch false: chỉ đọc các tin đã nghe được, không hỏi Zalo. */
  scan(actor, { window = "new", group_ids, trigger = "manual", fetch = true } = {}) {
    if (!WINDOWS[window]) throw new AppError(400, "Khoảng thời gian quét không hợp lệ."); if (this.live) throw new AppError(409, "Web đang lấy đơn rồi. Chờ xong lần này.", "SCAN_RUNNING");
    const every = this.groups.active(); let groups = every.filter(g => this.lock.seesGroup(g)); if (every.length && !groups.length) throw new AppError(403, "Anh/chị chưa phụ trách nhóm Zalo nào đang dùng. Nhờ Super Admin giao nhóm.", "NO_GROUPS"); if (Array.isArray(group_ids) && group_ids.length) { const want = new Set(group_ids.map(String)); groups = groups.filter(g => want.has(g.id)); }
    if (!groups.length) throw new AppError(409, "Chưa có nhóm Zalo nào đang dùng. Hãy thêm nhóm trước.", "NO_GROUPS");
    if (fetch && !this.zalo.connected) throw new AppError(409, "Chưa kết nối Zalo nên không lấy được đơn. Nhờ Super Admin nối Zalo.", "ZALO_NOT_CONNECTED");
    const auto = trigger === "auto", old = auto ? this.db.get("SELECT * FROM eu_scans WHERE user_name=? AND status<>'running' ORDER BY id DESC LIMIT 1", AUTO_NAME) : null, today = old && vnToday(Date.parse(old.started_at)) === vnToday(this.now()) ? old : null, past = today ? JSON.parse(today.report_json || "{}") : {};
    const id = today ? today.id : this.db.insert("eu_scans", { status: "running", window, user_name: actor ? actor.name : AUTO_NAME, started_at: this._iso() }); if (today) this.db.update("eu_scans", { status: "running", message: "" }, "id=?", id);
    if (actor) this.audit.write(actor, "Bắt đầu quét đơn", `Lần quét châu Âu #${id}`, null, { nhom: groups.map(g => g.name), khoang: WINDOWS[window] }, SIDE);
    const list = past.groups || []; for (const g of groups) if (!list.some(x => x.id === g.id)) list.push({ id: g.id, name: g.name, note: "", ...empty() });
    const L = this.live = { id, auto, fetch, phase: "fetch", index: 0, total: groups.length, group: groups[0].name, done: 0, todo: 0, cancel: false, later: null, groups: list, items: past.items || [] };
    this.promise = this.lock.system(() => this._scan(actor, L, groups, window)).then(() => this._finish(L, L.cancel ? "cancelled" : "done"), err => { this.log("Quét nhóm châu Âu lỗi:", err.message); if (!this.closed) this._finish(L, "error", "Lỗi hệ thống khi quét. Đơn đã tạo vẫn giữ."); }).finally(() => { this.live = null; }).then(() => ({ later: L.later }));
    return this.scanView(id);
  }
  _finish(L, status, message = "") {
    if (L.auto && !L.items.length && !L.groups.some(g => g.messages || g.error)) return this.db.run("DELETE FROM eu_scans WHERE id=?", L.id); // web tự lấy mà không có gì mới thì không ghi lịch sử
    this.db.update("eu_scans", { status, message: message || L.message || "", finished_at: this._iso(), report_json: JSON.stringify({ groups: L.groups, items: L.items.slice(-200) }) }, "id=?", L.id);
  }
  cancel(actor, id) { if (!this.live || this.live.id !== Number(id)) throw new AppError(409, "Lần quét này không còn chạy."); this.live.cancel = true; this.audit.write(actor, "Hủy quét đơn", `Lần quét châu Âu #${id}`, null, null, SIDE); return this.scanView(id); }

  async _scan(actor, L, groups, window) {
    const now = this.now(), ready = [];
    for (const [i, g] of groups.entries()) {
      if (L.cancel) return; Object.assign(L, { index: i, group: g.name }); const c = L.groups.find(x => x.id === g.id); c.note = "";
      const since = window === "new" ? (g.last_scan_at ? Date.parse(g.last_scan_at) - 3600e3 : now - this.settings.get("first_scan_days") * DAY) : now - DAYS[window] * DAY;
      let failed = false; if (L.fetch) try { const r = await this.zalo.fetchHistory(g, since, { side: SIDE, cancelled: () => L.cancel || this.closed }); if (r.stop === "limit") c.note = "Nhóm có nhiều tin, chỉ đọc được phần mới nhất. Hãy lấy đơn thường xuyên hơn."; if (!this.closed) this.groups.setError(g.id); }
      catch (err) { if (this.closed) return; const out = err.code === "NO_NICK"; if (!out) this.log(`Tải tin nhóm ${g.name} lỗi:`, err.message); failed = true; if (!L.auto) c.error++; c.note = err.status ? err.message : NO_HISTORY; if (!out) this.groups.setError(g.id, c.note); }
      if (this.closed) return; await this.zalo.fillNames(g.id, SIDE); if (this.closed) return;
      // Tin chữ đọc trước, để ảnh gửi kèm tìm thấy đơn của mình.
      const units = albums(this.db.all("SELECT * FROM eu_messages WHERE group_id=? AND processed_at IS NULL ORDER BY ts, msg_id", g.id)), pic = u => Number(u.some(m => m.file_url)); ready.push({ g, c, failed, units: units.sort((x, y) => pic(x) - pic(y)) });
    }
    Object.assign(L, { phase: "read", todo: ready.reduce((n, r) => n + r.units.length, 0) }); let files = 0;
    for (const [i, { g, c, failed, units }] of ready.entries()) {
      Object.assign(L, { index: i, group: g.name }); let left = false;
      for (const unit of units) {
        if (L.cancel || this.closed) return; if (!this.groups.isActive(g.id)) { c.note = "Nhóm vừa bị tạm dừng hoặc gỡ."; left = true; break; }
        const n = unit.filter(m => m.file_url).length; if (n && files + n > MAX_SCAN_FILES) { L.message = `Mỗi lần đọc tối đa ${MAX_SCAN_FILES} tệp, còn tệp chưa đọc. Lần lấy đơn sau web đọc tiếp.`; L.later = 60e3; left = true; L.done++; continue; } files += n;
        await this._unit(actor, L, g, c, unit); if (this.closed) return; L.done++; await new Promise(r => setImmediate(r));
      }
      if (!L.auto && !c.messages && !c.note && !failed) c.note = "Không có tin mới. Zalo chỉ cho đọc tin từ lúc web kết nối trở đi.";
      if (L.fetch && !failed && !left) this.db.update("eu_groups", { last_scan_at: this._iso(now) }, "id=?", g.id);
    }
  }

  /** Đơn mà người này vừa gửi bằng chữ, sát bộ ảnh. Một tin có nhiều đơn thì không biết ảnh của đơn nào nên thôi. */
  _nearOrder(unit) {
    for (const m of nearMessages(this.db, "eu_messages", unit)) { const hit = this.db.all("SELECT id FROM eu_orders WHERE group_id=? AND source='zalo' AND sender_name=? AND posted_at=? AND status<>'archived'", m.group_id, m.sender_name, this._iso(m.ts)); if (hit.length) return hit.length === 1 ? hit[0].id : null; } return null;
  }

  /** Nhóm của cán bộ tự đăng được đơn: đơn chữ đủ thông tin thì lên web luôn, đơn giống đơn đang có thì chờ người đó chọn và báo về điện thoại. Xem autoPost ở groups.js. */
  _post(g, r) {
    if (!this.groups.autoPost(g)) return;
    const told = this.live ? this.live.told || (this.live.told = new Set()) : new Set(); // mỗi lần lấy đơn báo một lần cho mỗi người
    for (const i of r.items) if (i.result === "pending") {
      if (this.orders.autoPost(i.order_id)) i.result = "published";
      else if (this.tell && !told.has(g.officer_id) && this.orders.twinOf(this.orders.byId(i.order_id))) { told.add(g.officer_id); this.tell([g.officer_id], "twin_new", SIDE); }
    }
  }

  /** Một tin, hoặc mấy ảnh cùng người gửi liền nhau (các trang của một thông báo). */
  async _unit(actor, L, g, c, unit) {
    const m = unit[0], text = unit.map(x => x.text).filter(Boolean).join("\n"), done = () => { for (const x of unit) this.db.run("UPDATE eu_messages SET processed_at=? WHERE group_id=? AND msg_id=?", this._iso(), x.group_id, x.msg_id); };
    const from = { source: "zalo", group_id: g.id, sender_name: m.sender_name, posted_at: this._iso(m.ts), officer_id: g.officer_id && this.users.officersForOrders(SIDE).has(g.officer_id) ? g.officer_id : null, supplier: g.supplier };
    const item = (r, extra = {}) => { L.items.push({ group: g.name, sender: m.sender_name, at: from.posted_at, kind: extra.kind || "text", ...r }); if (L.items.length > 200) L.items.shift(); };
    const links = unit.filter(x => x.file_url), kind = links.length ? (m.kind === "image" ? "image" : "file") : "text", name = links.map(x => x.file_name).filter(Boolean)[0] || ""; let r;
    if (links.length) {
      if (text.length < 40) { from.near = this._nearOrder(unit); const wait = HOLD_MS - (this.now() - unit[unit.length - 1].ts); if (!from.near && wait > 0) { L.later = Math.min(L.later || wait, wait); return; } }
      c.messages += unit.length; c.files += links.length; const got = await this.pull(this.zalo, g, links); if (!got) return;
      if (got.files.length) r = await this._files(actor, got.files, from, text); else { r = text ? this.read(actor, text, from) : { status: "none", note: "", items: [] }; if (r.status === "none") r = { status: "error", note: got.fail[0], items: [] }; }
      if (!r) return; // web đang tắt, lần sau đọc lại
      // Mạng chập chờn thì để lần sau thử lại, quá số lần thì thôi.
      if (r.status === "error" && got.lost.length) { const tries = m.tries + 1; for (const x of unit) this.db.run("UPDATE eu_messages SET tries=? WHERE group_id=? AND msg_id=?", tries, x.group_id, x.msg_id); if (tries < MAX_TRIES) { c.error++; item({ result: "error", title: name, reason: `${r.note} Lần sau web thử lại.` }, { kind }); return; } }
    } else { c.messages++; c.texts++; try { r = this.read(actor, text, from); this._post(g, r); } catch (err) { this.log("Đọc tin nhóm châu Âu lỗi:", err.message); r = { status: "error", note: "Không đọc được tin này.", items: [] }; } }
    done(); if (r.joined) return; for (const i of r.items) { if (["pending", "published"].includes(i.result)) c.orders++; else c.duplicate++; item({ result: i.result, title: i.title, code: i.code, order_id: i.order_id, reason: i.reason }, { kind }); }
    if (r.status === "error") { c.error++; item({ result: "error", title: name, reason: r.note }, { kind }); } else if (r.status === "none") { c.ignored++; if (kind === "file") item({ result: "none", title: name, reason: r.note }, { kind }); }
  }

  /** Nguồn đơn đang khóa: chỉ thấy phần của các nhóm mình phụ trách, số tổng cũng chỉ tính các nhóm đó. */
  scanView(id) { const v = this._scanView(id); if (!v.open) throw this.lock._no("Lần quét này không có nhóm nào anh/chị phụ trách.", SIDE, `Lần quét châu Âu #${v.id}`); delete v.open; return v; }
  _scanView(id) {
    const s = this.db.get("SELECT * FROM eu_scans WHERE id=?", Number(id) || 0); if (!s) throw new AppError(404, "Không tìm thấy lần quét."); const L = this.live && this.live.id === s.id ? this.live : null;
    let { groups = [], items = [] } = L || JSON.parse(s.report_json || "{}"); const total = empty(), k = this.lock, all = k.all(), me = !all && !!k._ctx.user && k._ctx.user.name === s.user_name;
    if (!all) { const shut = groups.filter(g => !k.seesGroup(this.groups.byId(g.id))); groups = groups.filter(g => !shut.includes(g)); const open = new Set(groups.map(g => g.name).filter(n => !shut.some(x => x.name === n))); items = items.filter(i => open.has(i.group) || (i.order_id && ["pending", "published"].includes(i.result) && k.sees(SIDE, this.orders.byId(i.order_id)))); }
    for (const g of groups) for (const k of Object.keys(total)) total[k] += g[k];
    return { id: s.id, status: s.status, auto: s.user_name === AUTO_NAME, window_name: WINDOWS[s.window] || "", user_name: all || me || s.user_name === AUTO_NAME ? s.user_name : "Cán bộ khác", open: all || groups.length > 0 || items.length > 0, message: s.message, started_at: s.started_at, finished_at: s.finished_at, total, groups, items,
      progress: L ? { phase: L.phase, group: all || groups.some(g => g.name === L.group) ? L.group : "", done: L.done, todo: L.todo, percent: L.phase === "fetch" ? Math.round(30 * L.index / L.total) : 30 + Math.round(70 * L.done / Math.max(1, L.todo)) } : null };
  }
  scans({ size = 10 } = {}) { return this.db.all("SELECT id FROM eu_scans ORDER BY id DESC LIMIT ?", this.lock.all() ? size : 200).map(s => { const { items, ...v } = this._scanView(s.id); return v; }).filter(v => v.open).slice(0, size).map(({ open, ...v }) => v); }

  async stop() { if (this.live) this.live.cancel = true; await super.stop(); await Promise.allSettled([this.promise].filter(Boolean)); }
}

module.exports = { EuIntake, WINDOWS };
