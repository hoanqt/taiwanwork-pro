const { AppError } = require("./errors");
const { isUniqueError } = require("./db");
const { splitOrders, parseOrder, PARSER_VERSION } = require("./parser");
const { contentKey } = require("./dedup");
const { cleanInput, vnToday } = require("./orders");
const { wageWarning } = require("./agent/knowledge");
const { AUTO } = require("./sources");
const { apartKey, keepApart } = require("./duplicates");
const { albums, nearMessages, HOLD_MS, MAX_SCAN_FILES, MAX_TRIES } = require("./group-files");

const WINDOWS = { new: "Từ lần quét trước", "24h": "24 giờ qua", "7d": "7 ngày qua", "30d": "30 ngày qua" };
const DAYS = { "24h": 1, "7d": 7, "30d": 30 };
const RESULTS = ["published", "duplicate", "pending", "expired", "error"];
const NO_MESSAGES = "Không có tin mới. Zalo chỉ cho đọc tin từ lúc web kết nối trở đi.";
const ORDER_TEXT = 40; // chữ đi kèm ảnh dài từ chừng này thì có thể là tin tuyển dụng
const PIC_ITEM = 100; // đơn đọc từ ảnh đánh số từ đây, để không lẫn với đơn trong chữ chú thích của cùng tin
const zero = () => ({ messages: 0, ignored: 0, images: 0, found: 0, published: 0, duplicate: 0, pending: 0, expired: 0, error: 0 });
const tick = () => new Promise(r => setImmediate(r));

class ScanService {
  /** intake: kho tệp và cách đọc chữ trong ảnh của bên Đài Loan, dùng cho ảnh gửi trong nhóm. */
  constructor({ db, audit, settings, orders, groups, zalo, intake = null, now = Date.now, onLog = () => {}, onInfo = () => {} }) {
    Object.assign(this, { db, audit, settings, orders, groups, zalo, intake, lock: orders.lock, now, onLog, onInfo });
    this.live = null; this.promise = null;
    // Máy chủ tắt giữa chừng: lần quét đang dở được đánh dấu lại, phần đã xử lý vẫn giữ.
    const n = db.run("UPDATE scans SET status='interrupted', finished_at=?, message='Máy chủ khởi động lại khi đang quét' WHERE status='running'", new Date().toISOString()).changes;
    if (n) db.run("UPDATE scan_groups SET status='cancelled' WHERE status IN ('waiting','fetching','fetched','processing')");
  }

  /** Các ô của đơn mà người trong công ty đã tự sửa. Hai ô đi liền nhau thì sửa một ô là giữ cả hai. */
  _handEdited(o) {
    const done = new Set();
    for (const r of this.db.all("SELECT after_json FROM audit_logs WHERE action='Sửa đơn' AND target LIKE ?", `%(#${o.id})`)) for (const k of Object.keys(JSON.parse(r.after_json || "{}"))) done.add(k);
    for (const pair of [["region", "county"], ["title", "summary"], ["age_min", "age_max"], ["total_slots", "gender"], ["total_income_min_ntd", "total_income_max_ntd"], ["overtime_text", "overtime_hours"], ["base_salary_ntd", "salary_assumed"]]) if (pair.some(k => done.has(k))) pair.forEach(k => done.add(k));
    return done;
  }

  /**
   * Cách đọc tin vừa được sửa thì đọc lại các đơn đã quét. Ô nào người trong công ty đã sửa tay thì giữ nguyên;
   * trạng thái, cán bộ phụ trách, mã đơn cũng giữ nguyên. Ô bắt buộc không bao giờ bị làm trống.
   */
  rereadOrders() {
    if (Number(this.settings.getRaw("parser_version")) === PARSER_VERSION) return 0;
    let n = 0;
    for (const o of this.db.all("SELECT * FROM orders WHERE source='zalo' AND intake='' AND status IN ('published','pending') AND raw_text<>''")) {
      try {
        const hand = this._handEdited(o), apart = this._splitAgain(o, hand); if (apart) Object.assign(o, apart.now);
        const read = parseOrder(o.raw_text, { refTs: o.msg_ts || this.now() }), row = this.orders.fill(cleanInput(read)), next = { ...(apart ? apart.now : {}) }, before = {}; if (this.orders.more) row.urgent = this.orders.urgentOf(read);
        for (const [k, v] of Object.entries(row)) { const val = typeof v === "boolean" ? Number(v) : v ?? null; if (k === "code" || !(k in o) || hand.has(k) || val === o[k]) continue; if (!apart && ["title", "region", "industry", "total_slots", "base_salary_ntd"].includes(k) && !val) continue; before[k] = o[k]; next[k] = val; }
        if (apart) {
          const missing = this.orders.missingFields({ ...o, ...next }); next.pending_reasons_json = JSON.stringify(["Tin gốc gộp nhiều đơn, web vừa tách riêng từng đơn. Hãy xem lại đơn này", ...(missing.length ? [`Thiếu: ${missing.join(", ")}`] : [])]);
          if (missing.length) next.status = "pending";
        }
        if (!apart && o.status === "pending") this._recheckPending({ ...o, ...next }, o, next);
        const key = keepApart(o.content_key, contentKey({ ...o, ...next }));
        if (!Object.keys(next).length && key === o.content_key) continue;
        const save = extra => this.db.tx(() => {
          this.db.update("orders", { ...next, ...extra, ...(Object.keys(next).length ? { updated_at: new Date(this.now()).toISOString() } : {}) }, "id=?", o.id);
          if (apart) this.db.run("UPDATE zalo_messages SET processed_at=NULL WHERE group_id=? AND msg_id=?", o.group_id, o.msg_id); // lần quét sau tạo nốt các đơn còn lại
          if (Object.keys(next).length) this.audit.write(null, "Đọc lại đơn theo cách đọc mới", `${o.code} (#${o.id})`, before, next);
        });
        // Đọc lại xong mà giống hệt đơn khác thì vẫn sửa nội dung, giữ khóa cũ để không đơn nào mất.
        try { save({ content_key: key }); } catch (err) { if (!isUniqueError(err)) throw err; if (Object.keys(next).length) save({}); }
        if (Object.keys(next).length) n++;
      } catch (err) { this.onLog(`Đọc lại đơn ${o.code} lỗi:`, err.message); }
    }
    // Đơn đã lưu trữ: chỉ tính lại khóa trùng, để tin cũ đăng lại không tự lên web lần nữa.
    for (const o of this.db.all("SELECT * FROM orders WHERE source='zalo' AND intake='' AND status='archived' AND raw_text<>''")) {
      try { const p = parseOrder(o.raw_text, { refTs: o.msg_ts || this.now() }); this.db.update("orders", { content_key: keepApart(o.content_key, contentKey({ ...this.orders.fill(cleanInput(p)), code: p.code || "", raw_text: o.raw_text })) }, "id=?", o.id); }
      catch (err) { this.onLog(`Tính lại khóa đơn ${o.code} lỗi:`, err.message); }
    }
    this.settings.setRaw("parser_version", String(PARSER_VERSION));
    if (n) this.onInfo(`Đã đọc lại ${n} đơn theo cách đọc mới`);
    return n;
  }

  /**
   * Đơn đang chờ duyệt mà lý do ghi "Thiếu: ..." nay đọc ra đủ thì bỏ lý do đó. Đơn chỉ vướng vì thiếu thông tin, tin chưa quá số ngày hết hạn
   * và công ty đang bật tự động đăng thì đăng luôn, giống hệt lúc quét. Vướng lý do khác thì vẫn chờ người duyệt.
   */
  _recheckPending(now, o, next) {
    const reasons = JSON.parse(o.pending_reasons_json || "[]"); if (!reasons.some(r => r.startsWith("Thiếu: "))) return;
    const missing = this.orders.missingFields(now), rest = reasons.filter(r => !r.startsWith("Thiếu: "));
    const left = [...(missing.length ? [`Thiếu: ${missing.join(", ")}`] : []), ...rest], fresh = this.now() - (o.msg_ts || 0) < (this.settings.get("expire_days") || 15) * 86400e3, today = vnToday(this.now());
    const late = (now.deadline && now.deadline < today) || (now.interview_date && now.interview_date < today);
    if (!left.length && fresh && !late && (this.settings.get("auto_publish") || this.groups.autoPost(this.groups.byId(o.group_id))) && !wageWarning(now, this.now()) && !this.orders.abroad({ ...now, version: -1 }) && !this.orders.findSimilar(now, o.id)) Object.assign(next, { status: "published", published_by: "Tự động đăng", published_at: new Date(this.now()).toISOString() });
    else if (!left.length) left.push("Đủ thông tin, chờ người duyệt");
    const json = JSON.stringify(left); if (json !== o.pending_reasons_json) next.pending_reasons_json = json;
  }

  /** Tin gộp nhiều đơn mà trước đây bị đọc thành một: đơn này nhận phần đầu, các phần sau chờ lần quét tới. Chỉ làm khi chưa ai sửa đơn và tin gốc còn lưu. */
  _splitAgain(o, hand) {
    if (o.item_index !== 0 || [...hand].some(k => !["officer_id", "source_name", "source_officer", "supplier", "urgent"].includes(k))) return null;
    const parts = splitOrders(o.raw_text); if (parts.length < 2) return null;
    return this.db.get("SELECT 1 AS x FROM zalo_messages WHERE group_id=? AND msg_id=?", o.group_id, o.msg_id) ? { now: { raw_text: parts[0] } } : null;
  }

  _history() {
    const s = this.db.all("SELECT s.fetch_ms, s.process_ms, (SELECT COUNT(*) FROM scan_groups g WHERE g.scan_id=s.id) AS n_groups, (SELECT COALESCE(SUM(messages),0) FROM scan_groups g WHERE g.scan_id=s.id) AS n_msg FROM scans s WHERE status='done' AND trigger<>'auto' ORDER BY id DESC LIMIT 5");
    const sum = k => s.reduce((t, r) => t + r[k], 0);
    if (!s.length || !sum("n_groups")) return null;
    return { perGroup: sum("fetch_ms") / sum("n_groups"), perMsg: sum("n_msg") ? sum("process_ms") / sum("n_msg") : 5, msgPerGroup: sum("n_msg") / sum("n_groups") };
  }

  _pick(groupIds) {
    const all = this.groups.active(), active = all.filter(g => this.lock.seesGroup(g));
    if (all.length && !active.length) throw new AppError(403, "Anh/chị chưa phụ trách nhóm Zalo nào đang dùng. Nhờ Super Admin giao nhóm.", "NO_GROUPS");
    if (!active.length) throw new AppError(409, "Chưa có nhóm Zalo nào đang dùng. Hãy thêm nhóm trước khi quét.", "NO_GROUPS");
    if (!Array.isArray(groupIds) || !groupIds.length) return active;
    const set = new Set(groupIds.map(String)); const picked = active.filter(g => set.has(g.id));
    if (picked.length !== set.size) throw new AppError(400, "Có nhóm không nằm trong danh sách đang dùng. Hãy tải lại trang.");
    return picked;
  }

  estimate(groupIds) {
    const groups = this._pick(groupIds), h = this._history();
    return { groups: groups.length, estimated_ms: h ? Math.max(1000, Math.round(groups.length * (h.perGroup + h.msgPerGroup * h.perMsg))) : null };
  }

  /**
   * Trả về ngay; việc lấy đơn chạy nền nên đóng trang không làm mất tiến trình.
   * trigger "auto": web tự lấy, mỗi ngày gom vào một dòng lịch sử. fetch false: chỉ đọc các tin đã nghe được, không hỏi Zalo.
   */
  start(actor, { group_ids, window = "new", trigger = "manual", fetch = true } = {}) {
    if (!WINDOWS[window]) throw new AppError(400, "Khoảng thời gian quét không hợp lệ.");
    if (this.live) throw new AppError(409, "Web đang lấy đơn rồi. Chờ xong lần này.", "SCAN_RUNNING"); this.told = null;
    const groups = this._pick(group_ids);
    if (fetch && !this.zalo.connected) throw new AppError(409, "Chưa kết nối Zalo nên không lấy được đơn. Nhờ Super Admin nối Zalo.", "ZALO_NOT_CONNECTED");
    const auto = trigger === "auto", est = auto ? null : this.estimate(groups.map(g => g.id)).estimated_ms, autoPublish = this.settings.get("auto_publish"), old = auto ? this.db.get("SELECT * FROM scans WHERE trigger='auto' AND status<>'running' ORDER BY id DESC LIMIT 1") : null;
    const today = old && vnToday(Date.parse(old.started_at)) === vnToday(this.now()) ? old : null; let id;
    try {
      id = this.db.tx(() => {
        if (today) this.db.update("scans", { status: "running", message: "", auto_publish: autoPublish }, "id=?", today.id);
        const sid = today ? today.id : this.db.insert("scans", { status: "running", trigger, window, auto_publish: autoPublish, user_id: actor?.id || null, user_name: actor?.name || "Tự động", started_at: new Date(this.now()).toISOString(), estimated_ms: est });
        groups.forEach((g, i) => { if (!today || !this.db.update("scan_groups", { status: "waiting", note: "" }, "scan_id=? AND group_id=?", sid, g.id)) this.db.insert("scan_groups", { scan_id: sid, group_id: g.id, group_name: g.name, position: i }); });
        if (actor) this.audit.write(actor, "Bắt đầu quét đơn", `Lần quét #${sid}`, null, { nhom: groups.map(g => g.name), khoang: WINDOWS[window] });
        return sid;
      });
    } catch (err) { if (isUniqueError(err)) throw new AppError(409, "Web đang lấy đơn rồi. Chờ xong lần này.", "SCAN_RUNNING"); throw err; }
    const L = this.live = { id, auto, fetch, by: actor ? actor.name : AUTO, later: null, files: 0, phase: "fetch", index: 0, groupName: groups[0].name, total: groups.length, fetched: 0, processed: 0, toProcess: 0, started: Date.now(), phaseStarted: Date.now(), cancel: false };
    this.promise = this.lock.system(() => this._run(id, groups, window, autoPublish)).catch(err => {
      this.onLog("Quét lỗi:", err);
      this.db.update("scans", { status: "error", finished_at: new Date().toISOString(), message: "Lỗi hệ thống khi quét. Phần đã xử lý vẫn được giữ." }, "id=?", id);
      this.db.run("UPDATE scan_groups SET status='error' WHERE scan_id=? AND status IN ('waiting','fetching','fetched','processing')", id);
    }).finally(() => { this.live = null; }).then(() => ({ later: L.later }));
    return this.view(id);
  }

  cancel(actor, id) {
    if (!this.live || this.live.id !== Number(id)) throw new AppError(409, "Lần quét này không còn chạy.");
    this.live.cancel = true;
    this.audit.write(actor, "Hủy quét đơn", `Lần quét #${id}`);
    return this.view(id);
  }

  async _run(id, groups, window, autoPublish) {
    const L = this.live, setG = (g, row) => this.db.update("scan_groups", row, "scan_id=? AND group_id=?", id, g.id);
    const now = this.now();
    // Bước 1: tải tin từ Zalo cho từng nhóm.
    const seen = [], quiet = new Set(), ready = [];
    for (const [i, g] of groups.entries()) {
      if (L.cancel) break;
      L.index = i; L.groupName = g.name;
      if (!this.groups.isActive(g.id)) { setG(g, { status: "skipped", note: "Nhóm vừa bị tạm dừng hoặc gỡ" }); continue; }
      setG(g, { status: "fetching" });
      const since = window === "new" ? (g.last_scan_at ? Date.parse(g.last_scan_at) - 3600e3 : now - this.settings.get("first_scan_days") * 86400e3) : now - DAYS[window] * 86400e3;
      const base = L.fetched; let note = "", failed = false, read = 0;
      if (L.fetch) try {
        const r = await this.zalo.fetchHistory(g, since, { onPage: n => { L.fetched = base + n; }, cancelled: () => L.cancel });
        read = r.read; seen.push(`${g.name}: Zalo trả ${r.raw} tin, đọc được ${r.read}, mới ${r.saved}`);
        if (r.raw && !r.read && !r.saved) note = `Zalo trả ${r.raw} tin nhưng không có tin nào trong khoảng thời gian đã chọn.`;
        if (r.stop === "limit") note = "Nhóm có nhiều tin, chỉ đọc được phần mới nhất. Hãy lấy đơn thường xuyên hơn.";
        this.groups.setError(g.id);
      } catch (err) {
        // Không nick nào ở trong nhóm lúc này: bảng nhóm tự nói rõ nick nào đang vướng (reach), không ghi thành lỗi của nhóm.
        const out = err.code === "NO_NICK"; if (!out) this.onLog(`Tải tin nhóm ${g.name} lỗi:`, err.message); failed = true;
        note = err.status ? err.message : "Zalo không trả tin cũ của nhóm này. Chỉ xử lý được tin nhận trực tiếp từ lúc kết nối."; if (!out) this.groups.setError(g.id, note);
      }
      await this.zalo.fillNames(g.id);
      if (note) quiet.add(g.id);
      setG(g, { status: "fetched", note });
      ready.push({ g, since, failed, read });
    }
    const h = this.zalo.status().heard; if (L.fetch) this.onInfo(`Quét #${id}: ${seen.join("; ") || "không tải được nhóm nào"}.${h ? ` Từ lúc kết nối nghe được ${h.group} tin nhóm, ${h.kept} tin thuộc nhóm đang dùng.` : ""}`);
    const fetchMs = Date.now() - L.phaseStarted;
    this.db.update("scans", { fetch_ms: fetchMs }, "id=?", id);

    // Bước 2: đọc từng tin, tách đơn, chống trùng.
    const todo = ready.map(r => ({ ...r, rows: window === "new"
      ? this.db.all("SELECT * FROM zalo_messages WHERE group_id=? AND processed_at IS NULL ORDER BY ts", r.g.id)
      : this.db.all("SELECT * FROM zalo_messages WHERE group_id=? AND ts>=? ORDER BY ts", r.g.id, r.since) }));
    Object.assign(L, { phase: "process", phaseStarted: Date.now(), toProcess: todo.reduce((t, r) => t + r.rows.length, 0) });
    for (const [i, { g, rows, failed, read }] of todo.entries()) {
      if (L.cancel) break;
      L.index = i; L.groupName = g.name; setG(g, { status: "processing" });
      const { messages, ignored, images } = this.db.get("SELECT * FROM scan_groups WHERE scan_id=? AND group_id=?", id, g.id), c = { messages, ignored, images }; let stopped = false, left = false;
      // Tin chữ đọc trước, để ảnh gửi kèm tìm thấy đơn của mình.
      const pic = u => Number(!!this.intake && u.some(m => m.file_url && !m.processed_at)), units = albums(rows).map((u, n) => [pic(u), n, u]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      for (const [isPic, , unit] of units) {
        if (L.cancel) { stopped = true; break; }
        if (!this.groups.isActive(g.id)) { stopped = true; setG(g, { note: "Nhóm bị tạm dừng hoặc gỡ khi đang quét" }); break; }
        for (const m of isPic ? [] : unit) { const kind = this._message(id, g, m, autoPublish); c.messages++; if (kind === "ignored") c.ignored++; if (kind === "image") c.images++; }
        if (isPic) { const kind = await this._pictures(id, g, unit, autoPublish); if (kind === "stop") { stopped = true; break; } if (kind === "wait") left = true; else { c.messages += unit.length; c.images += unit.length; } }
        setG(g, c); L.processed += unit.length;
        await tick();
      }
      setG(g, { status: stopped ? "cancelled" : failed ? (rows.length ? "partial" : "error") : "done" });
      // Quét mà không có tin nào thì phải nói rõ vì sao, đừng để người dùng tưởng là nhóm không có đơn.
      if (!L.auto && !stopped && !failed && !rows.length && !read && !quiet.has(g.id)) setG(g, { note: NO_MESSAGES });
      if (L.fetch && !stopped && !failed && !left) this.db.update("zalo_groups", { last_scan_at: new Date(now).toISOString() }, "id=?", g.id);
    }
    this.db.run("UPDATE scan_groups SET status='cancelled' WHERE scan_id=? AND status IN ('waiting','fetching','fetched','processing')", id);
    this.db.update("scans", { status: L.cancel ? "cancelled" : "done", process_ms: Date.now() - L.phaseStarted, finished_at: new Date(this.now()).toISOString() }, "id=?", id);
    // Web tự lấy mà không có tin nào mới thì không ghi vào lịch sử.
    if (L.auto) this.db.run("DELETE FROM scans WHERE id=? AND NOT EXISTS (SELECT 1 FROM scan_items WHERE scan_id=scans.id) AND NOT EXISTS (SELECT 1 FROM scan_groups WHERE scan_id=scans.id AND messages>0)", id);
  }

  // ---------- Ảnh, tệp trong nhóm ----------
  /** Đơn mà người này vừa gửi bằng chữ, sát bộ ảnh. Một tin có nhiều đơn thì không biết ảnh của đơn nào nên thôi. Tin đăng lại đơn cũ thì chỉ lấy ảnh khi đơn đó chưa có ảnh. */
  _nearOrder(unit) {
    for (const m of nearMessages(this.db, "zalo_messages", unit)) {
      const hit = this.db.all("SELECT DISTINCT COALESCE(order_id, duplicate_of) AS id, result FROM scan_items WHERE group_id=? AND msg_id=? AND result IN ('published','pending','duplicate')", m.group_id, m.msg_id); if (!hit.length) continue;
      const ids = [...new Set(hit.map(h => h.id))], o = ids.length === 1 && this.orders.byId(ids[0]); return o && o.status !== "archived" && (hit.some(h => h.result !== "duplicate") || !this.intake.countOf([o.id]).size) ? o.id : null;
    } return null;
  }
  /**
   * Một bộ ảnh hay một tệp: tải về, đọc chữ ngay trên máy. Có đơn riêng thì thành đơn chờ duyệt; gửi kèm một tin tuyển dụng thì đính vào đơn đó.
   * Trả về "done", "wait" (để lần sau đọc) hoặc "stop" (web đang tắt).
   */
  async _pictures(scanId, g, unit, autoPublish) {
    const L = this.live, m = unit[0], last = unit[unit.length - 1], links = unit.filter(x => x.file_url), said = unit.find(x => x.text.trim().length >= ORDER_TEXT), done = () => { for (const x of unit) this.db.update("zalo_messages", { processed_at: new Date().toISOString() }, "group_id=? AND msg_id=?", x.group_id, x.msg_id); };
    const later = ms => { L.later = Math.min(L.later || ms, ms); return "wait"; }; if (L.files + links.length > MAX_SCAN_FILES) return later(60e3);
    // Chú thích của ảnh là một tin tuyển dụng: đọc như tin chữ, rồi đính ảnh vào đơn đó.
    if (said && !this.db.get("SELECT 1 AS x FROM scan_items WHERE group_id=? AND msg_id=?", g.id, said.msg_id)) this._parts(scanId, g, said, autoPublish);
    const own = said ? this.db.all("SELECT COALESCE(order_id, duplicate_of) AS id FROM scan_items WHERE group_id=? AND msg_id=? AND result IN ('published','pending')", g.id, said.msg_id) : [], near = own.length ? (own.length === 1 ? own[0].id : null) : this._nearOrder(unit), wait = HOLD_MS - (this.now() - last.ts); if (!near && !own.length && wait > 0) return later(wait);
    L.files += links.length; const got = await this.intake.pull(this.zalo, g, links); if (!got) return "stop"; let r = { status: "error", note: got.fail[0], items: [] };
    if (got.files.length) r = await this.intake._files(null, got.files, { source: "zalo", by: L.by, near, group_id: g.id, group_name: g.name, msg_id: m.msg_id, msg_ts: m.ts, sender_name: m.sender_name || "", source_name: g.name, source_officer: m.sender_name || "", officer_id: this._officer(g) }, ""); if (!r) return "stop";
    const name = links.map(x => x.file_name).find(Boolean) || "Ảnh trong nhóm", item = (n, row) => this._item(scanId, g, m, n, row, "");
    if (r.status === "error") {
      // Mạng chập chờn thì để lần sau thử lại, quá số lần thì thôi.
      const tries = m.tries + 1, again = got.lost.length && tries < MAX_TRIES; for (const x of unit) this.db.update("zalo_messages", { tries }, "group_id=? AND msg_id=?", x.group_id, x.msg_id); if (!again) { item(PIC_ITEM, { result: "error", title: name, reason: r.note }); done(); } return again ? "wait" : "done";
    }
    if (!r.joined) r.items.forEach((x, n) => item(PIC_ITEM + n, x.result === "pending" ? { result: "pending", title: `${x.code} – ${x.title}`, order_id: x.order_id, reason: x.reason } : { result: "duplicate", title: x.title, duplicate_of: x.order_id, reason: x.reason }));
    done(); return "done";
  }

  /** Xử lý một tin: "ignored" | "image" | "orders". Mỗi tin là một giao dịch. */
  _message(scanId, g, m, autoPublish) {
    const done = () => this.db.update("zalo_messages", { processed_at: new Date().toISOString() }, "group_id=? AND msg_id=?", m.group_id, m.msg_id);
    if (m.kind === "image" && m.text.trim().length < ORDER_TEXT) { done(); return "image"; }
    const r = this._parts(scanId, g, m, autoPublish); if (r !== "failed") { done(); return r; }
    // Lỗi thì để lần sau đọc lại, quá số lần thì thôi để không báo lỗi mãi.
    if (m.tries + 1 >= MAX_TRIES) done(); this.db.update("zalo_messages", { tries: m.tries + 1 }, "group_id=? AND msg_id=?", m.group_id, m.msg_id); return "orders";
  }
  /** Tách tin chữ thành từng đơn rồi xử lý từng đơn: "ignored" | "orders" | "failed". */
  _parts(scanId, g, m, autoPublish) {
    let parts = [], failed = false;
    try { parts = splitOrders(m.text); } catch (err) { this._item(scanId, g, m, 0, { result: "error", reason: "Không đọc được tin", title: "Tin bị lỗi" }); return "failed"; }
    if (!parts.length) return "ignored";
    parts.forEach((text, i) => {
      try { this.db.tx(() => this._item(scanId, g, m, i, this._decide(scanId, g, m, i, text, autoPublish), text)); }
      catch (err) {
        failed = true; this.onLog("Xử lý đơn lỗi:", err.message);
        this._item(scanId, g, m, i, { result: "error", reason: err.status ? err.message : "Lỗi khi xử lý đơn này, sẽ thử lại ở lần quét sau", title: text.split("\n")[0].slice(0, 100) }, text);
      }
    });
    return failed ? "failed" : "orders";
  }

  /** Người bấm lần quét này, để cán bộ biết đơn do ai lấy về. */
  _officer(g) { return g.officer_id && this.db.get("SELECT 1 AS x FROM users WHERE id=? AND status='active'", g.officer_id) ? g.officer_id : null; }
  _importer(scanId) { const s = this.db.get("SELECT user_id, user_name FROM scans WHERE id=?", scanId); return s && s.user_id ? s.user_name : AUTO; }

  _item(scanId, g, m, i, r, text = m.text) {
    this.db.insert("scan_items", { scan_id: scanId, group_id: g.id, msg_id: m.msg_id, item_index: i, result: r.result, title: String(r.title || "").slice(0, 160), reason: r.reason || "", order_id: r.order_id || null, duplicate_of: r.duplicate_of || null, sender_name: m.sender_name, msg_ts: m.ts, excerpt: String(text).slice(0, 600), review: r.review || "" });
  }

  _decide(scanId, g, m, i, text, autoPublish) {
    const p = parseOrder(text, { refTs: m.ts });
    const row = this.orders.fill(cleanInput(p)); row.code = p.code || ""; row.urgent = this.orders.urgentOf(p);
    const title = row.title, ref = o => `${o.code} (#${o.id})`;
    const again = this.orders.findByMessage(g.id, m.msg_id, i);
    if (again) return { result: "duplicate", title, duplicate_of: again.id, reason: `Tin này đã được xử lý ở lần quét trước, là đơn ${ref(again)}${again.status === "archived" ? ", đang lưu trữ" : ""}` };
    if (p.closed_notice) return { result: "expired", title, reason: "Tin báo đã tuyển đủ hoặc ngừng nhận" };
    if (row.deadline && row.deadline < vnToday(this.now())) return { result: "expired", title, reason: `Hạn nộp hồ sơ ${row.deadline.split("-").reverse().join("/")} đã qua` };
    const key = contentKey({ ...row, raw_text: text });
    // Nhóm của cán bộ tự đăng được đơn: đủ thông tin thì không chờ ai duyệt. Đơn cùng nội dung của người khác đã hết hạn thì để yên, đơn này là đơn mới của người này.
    const own = this.groups.autoPost(g), auto = autoPublish || own, mine = o => this.lock.owner("dai_loan", o) === g.officer_id; let same = this.orders.findExact(key) || this.orders.findArchivedByHand(key);
    const far = same && same.status !== "published" ? this.lock.far("dai_loan", g.officer_id, same) : "", old = far || (own && same && same.status === "closed" && same.closed_reason && !mine(same)) ? same : null; if (old) same = null;
    if (same) { const back = this.orders.repost(same, m.ts, autoPublish || (own && mine(same))); if (back && this.orders.more) same = this.orders.byId(same.id); const review = this._askTwin(same, g, m); if (review) this._tellTwin(g); return { result: "duplicate", title, duplicate_of: same.id, reason: `Trùng nội dung với đơn ${ref(same)}${same.status === "archived" ? ", đang lưu trữ" : ""}${same.group_id && same.group_id !== g.id ? ` từ nhóm ${same.group_name}` : ""}${back ? `. ${back}` : ""}`, review }; }
    if (this.orders.isOld(new Date(m.ts).toISOString())) return { result: "expired", title, reason: `Tin đăng đã quá ${this.settings.get("expire_days")} ngày` };

    const { reasons, sim } = this.orders.doubts(row, p, old && far !== "twin" ? [old.id] : [], text); if (sim) this._tellTwin(g);
    if (!reasons.length && !auto) reasons.push("Đủ thông tin, chờ người duyệt");
    const publish = !reasons.length;
    const officer = this._officer(g);
    const o = this.orders.insert({
      ...row, content_key: old ? apartKey(key) : key, status: publish ? "published" : "pending", source: "zalo", officer_id: officer, group_id: g.id, group_name: g.name, source_name: g.name, source_officer: m.sender_name || "", msg_id: m.msg_id, item_index: i, msg_ts: m.ts,
      sender_name: m.sender_name, raw_text: text, pending_reasons_json: JSON.stringify(reasons), similar_order_id: sim ? sim.order.id : null, similar_score: sim ? sim.score : null, created_by: "Quét Zalo", imported_by: this._importer(scanId), published_by: publish ? "Tự động đăng" : null
    });
    return { result: publish ? "published" : "pending", title: `${o.code} – ${title}`, order_id: o.id, reason: reasons.join(". ") };
  }

  /** Đơn của nhóm giống đơn đang có: báo về điện thoại người phụ trách nhóm để vào chọn. Mỗi lần lấy đơn báo một lần cho mỗi người. */
  _tellTwin(g) { if (!this.tell || !this.groups.autoPost(g) || (this.told || (this.told = new Set())).has(g.officer_id)) return; this.told.add(g.officer_id); this.tell([g.officer_id], "twin_new", "dai_loan"); }

  // ---------- Tin trùng hẳn một đơn đang có ----------
  /**
   * Nhóm khác, hoặc người khác, đăng lại đúng đơn đang có trên web: để cán bộ so nguồn rồi quyết định, mỗi nơi chỉ hỏi một lần.
   * Cùng người đăng lại trong cùng nhóm thì chỉ là nhắc lại, không hỏi.
   */
  _askTwin(same, g, m) {
    if (!["published", "pending"].includes(same.status) || (same.group_id === g.id && String(same.sender_name || "") === String(m.sender_name || ""))) return "";
    return this.db.get("SELECT 1 AS x FROM scan_items WHERE duplicate_of=? AND group_id=? AND sender_name=? AND review<>''", same.id, g.id, m.sender_name || "") ? "" : "wait";
  }
  /** Chỉ hỏi khi đơn gốc đang đăng và tin chưa quá số ngày trong Cài đặt. */
  waitingTwins() { const old = this.orders._oldBefore(); return this.db.all("SELECT i.* FROM scan_items i JOIN orders d ON d.id=i.duplicate_of WHERE i.review='wait' AND d.status='published' AND i.msg_ts>=? ORDER BY i.id DESC LIMIT 200", old ? Date.parse(old) : 0); }
  twinItem(id) { return this.db.get("SELECT * FROM scan_items WHERE id=? AND result='duplicate' AND duplicate_of IS NOT NULL", Number(id)); }
  /** Nội dung đơn trong tin trùng, đọc lại từ tin gốc còn lưu. Tin đã xóa sau 60 ngày thì đọc từ đoạn trích. */
  _twinText(i) { const m = this.db.get("SELECT text FROM zalo_messages WHERE group_id=? AND msg_id=?", i.group_id, i.msg_id); return (m && splitOrders(m.text)[i.item_index]) || i.excerpt; }
  _twinRow(i) {
    const text = this._twinText(i), p = parseOrder(text, { refTs: i.msg_ts || this.now() }), row = this.orders.fill(cleanInput(p)), g = this.db.get("SELECT * FROM zalo_groups WHERE id=?", i.group_id); row.code = p.code || ""; row.urgent = this.orders.urgentOf(p);
    return { p, g, row: { ...row, source: "zalo", group_id: i.group_id, group_name: g ? g.name : "", source_name: g ? g.name : "", source_officer: i.sender_name || "", sender_name: i.sender_name || "", msg_id: i.msg_id, item_index: i.item_index, msg_ts: i.msg_ts, raw_text: text } };
  }
  twinView(i) { const { row } = this._twinRow(i); return this.orders.staffView({ ...row, id: 0, status: "pending", pending_reasons_json: "[]", officer_id: null, supplier: "", fee_text: row.fee_text || "", created_at: new Date(i.msg_ts || this.now()).toISOString() }); }
  settleTwin(actor, i, note) { this.db.tx(() => { this.db.update("scan_items", { review: "keep" }, "id=?", i.id); this.audit.write(actor, "Bỏ tin trùng", String(i.title).slice(0, 120), null, { note }); }); }
  /** Người duyệt chọn giữ tin trùng thành một đơn riêng: tạo đơn ở Chờ duyệt, từ đó sửa và đăng như mọi đơn khác. */
  splitTwin(actor, i, old) {
    const { p, g, row } = this._twinRow(i), have = this.orders.findByMessage(i.group_id, i.msg_id, i.item_index); if (have) throw new AppError(409, `Tin này đã thành đơn ${have.code}.`);
    return this.db.tx(() => {
      const officer = g ? this._officer(g) : null;
      const o = this.orders.insert({ ...row, code: p.code && p.code !== old.code ? p.code : "", content_key: apartKey(contentKey({ ...row, raw_text: row.raw_text })), status: "pending", officer_id: officer, pending_reasons_json: JSON.stringify([`Người duyệt giữ riêng, dù trùng nội dung với đơn ${old.code} (#${old.id})`]), created_by: "Quét Zalo", imported_by: actor.name });
      this.db.update("scan_items", { review: "apart", order_id: o.id }, "id=?", i.id); this.audit.write(actor, "Giữ tin trùng thành đơn riêng", `${o.code} (#${o.id})`, null, { duplicate_of: old.id }); return this.orders.staffView(o);
    });
  }

  // ---------- Xem kết quả ----------
  /** Nguồn đơn đang khóa: chỉ thấy phần của các nhóm mình phụ trách, số tổng cũng chỉ tính các nhóm đó. */
  view(id) { const v = this._view(id); if (!v.open) throw this.lock._no("Lần quét này không có nhóm nào anh/chị phụ trách.", "dai_loan", `Lần quét #${v.id}`); delete v.open; return v; }
  _view(id) {
    const s = this.db.get("SELECT * FROM scans WHERE id=?", Number(id) || 0);
    if (!s) throw new AppError(404, "Không tìm thấy lần quét."); const L = this.lock, all = L.all(), mine = !all && L.is(s.user_id);
    const counts = new Map();
    for (const r of this.db.all("SELECT group_id, result, COUNT(*) AS n FROM scan_items WHERE scan_id=? GROUP BY group_id, result", s.id)) counts.set(`${r.group_id}|${r.result}`, r.n);
    const total = zero();
    const groups = this.db.all("SELECT * FROM scan_groups WHERE scan_id=? ORDER BY position", s.id).filter(g => all || L.seesGroup(this.groups.byId(g.group_id))).map(g => {
      const c = zero();
      for (const k of ["messages", "ignored", "images"]) c[k] = g[k];
      for (const k of RESULTS) { c[k] = counts.get(`${g.group_id}|${k}`) || 0; c.found += c[k]; }
      for (const k of Object.keys(total)) total[k] += c[k];
      return { group_id: g.group_id, name: g.group_name, status: g.status, note: g.note, ...c };
    });
    const out = { id: s.id, status: s.status, trigger: s.trigger, window: s.window, window_name: WINDOWS[s.window], auto_publish: !!s.auto_publish, user_name: all || mine || !s.user_id ? s.user_name : "Cán bộ khác", started_at: s.started_at, finished_at: s.finished_at, message: s.message, duration_ms: s.finished_at && s.trigger !== "auto" ? Date.parse(s.finished_at) - Date.parse(s.started_at) : null, estimated_ms: s.estimated_ms, groups, total, progress: null, open: all || mine || groups.length > 0 };
    if (this.live && this.live.id === s.id) { out.progress = this._progress(); if (!groups.some(g => g.name === out.progress.group_name)) out.progress.group_name = ""; }
    return out;
  }

  _progress() {
    const L = this.live, h = this._history(), inPhase = Date.now() - L.phaseStarted;
    let eta = null, percent;
    if (L.phase === "fetch") {
      const left = L.total - L.index;
      const per = L.index >= 1 ? inPhase / L.index : h ? h.perGroup : null;
      if (per !== null) eta = Math.max(0, per * left - (L.index >= 1 ? 0 : inPhase)) + (h ? h.perMsg * h.msgPerGroup * L.total : 0);
      percent = Math.round(60 * L.index / L.total);
    } else {
      if (L.processed >= 3) eta = inPhase / L.processed * (L.toProcess - L.processed); else if (h) eta = h.perMsg * (L.toProcess - L.processed); else if (!L.toProcess) eta = 0;
      percent = L.toProcess ? 60 + Math.round(40 * L.processed / L.toProcess) : 100;
    }
    return { phase: L.phase, group_index: L.index + 1, group_total: L.total, group_name: L.groupName, fetched: L.fetched, processed: L.processed, to_process: L.toProcess, elapsed_ms: Date.now() - L.started, eta_ms: eta === null ? null : Math.round(eta), percent: Math.min(99, percent), cancelling: L.cancel };
  }

  current() { if (!this.live) return null; const { open, ...v } = this._view(this.live.id); return v; }

  list({ page = 1, size = 20 } = {}) {
    if (!this.lock.all()) { const mine = this.db.all("SELECT id FROM scans ORDER BY id DESC LIMIT 400").map(r => this._view(r.id)).filter(v => v.open).map(({ open, ...v }) => v); return { total: mine.length, page, size, scans: mine.slice((page - 1) * size, page * size) }; }
    return { total: this.db.get("SELECT COUNT(*) AS n FROM scans").n, page, size, scans: this.db.all("SELECT id FROM scans ORDER BY id DESC LIMIT ? OFFSET ?", size, (page - 1) * size).map(r => this.view(r.id)) };
  }

  items(id, { group = "", result = "", page = 1, size = 50 } = {}) {
    if (result && !RESULTS.includes(result)) throw new AppError(400, "Loại kết quả không hợp lệ.");
    const w = "i.scan_id=? AND (?='' OR i.group_id=?) AND (?='' OR i.result=?)", a = [Number(id) || 0, group, group, result, result];
    if (!this.lock.all()) {
      const L = this.lock, mine = this._items(w, a, 5000, 0).filter(i => L.seesGroup(this.groups.byId(i.group_id)) || (i.order_id && L.sees("dai_loan", this.orders.byId(i.order_id)))).map(i => ({ ...i, reason: L.reason(i.reason) }));
      return { total: mine.length, page, size, items: mine.slice((page - 1) * size, page * size) };
    }
    return { total: this.db.get(`SELECT COUNT(*) AS n FROM scan_items i WHERE ${w}`, ...a).n, page, size,
      items: this._items(w, a, size, (page - 1) * size) };
  }
  _items(w, a, size, from) { return this.db.all(`SELECT i.*, g.group_name, o.code AS order_code, o.status AS order_status, d.code AS dup_code, d.title AS dup_title, d.status AS dup_status FROM scan_items i JOIN scan_groups g ON g.scan_id=i.scan_id AND g.group_id=i.group_id LEFT JOIN orders o ON o.id=i.order_id LEFT JOIN orders d ON d.id=i.duplicate_of WHERE ${w} ORDER BY i.id LIMIT ? OFFSET ?`, ...a, size, from); }

  /** Tin đã xử lý và quá 60 ngày thì xóa; đơn đã tạo vẫn giữ. */
  purgeMessages(days = 60) { return Number(this.db.run("DELETE FROM zalo_messages WHERE processed_at IS NOT NULL AND ts < ?", this.now() - days * 86400e3).changes); }
}

module.exports = { ScanService, WINDOWS };
