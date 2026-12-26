const { AppError } = require("./errors");
const { isUniqueError } = require("./db");
const { splitOrders, parseOrder, PARSER_VERSION } = require("./parser");
const { contentKey } = require("./dedup");
const { cleanInput, vnToday } = require("./orders");
const { wageWarning } = require("./agent/knowledge");
const { AUTO } = require("./sources");
const { apartKey, keepApart } = require("./duplicates");

const WINDOWS = { new: "Từ lần quét trước", "24h": "24 giờ qua", "7d": "7 ngày qua", "30d": "30 ngày qua" };
const DAYS = { "24h": 1, "7d": 7, "30d": 30 };
const RESULTS = ["published", "duplicate", "pending", "expired", "error"];
const NO_MESSAGES = "Zalo không trả tin nào. Zalo chỉ cho đọc tin từ lúc web kết nối trở đi; tin cũ hơn thì bấm Lấy tin cũ từ điện thoại.";
const zero = () => ({ messages: 0, ignored: 0, images: 0, found: 0, published: 0, duplicate: 0, pending: 0, expired: 0, error: 0 });
const tick = () => new Promise(r => setImmediate(r));

class ScanService {
  constructor({ db, audit, settings, orders, groups, zalo, now = Date.now, onLog = () => {}, onInfo = () => {} }) {
    Object.assign(this, { db, audit, settings, orders, groups, zalo, now, onLog, onInfo });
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
    for (const o of this.db.all("SELECT * FROM orders WHERE source='zalo' AND status IN ('published','pending') AND raw_text<>''")) {
      try {
        const hand = this._handEdited(o), apart = this._splitAgain(o, hand); if (apart) Object.assign(o, apart.now);
        const row = this.orders.fill(cleanInput(parseOrder(o.raw_text, { refTs: o.msg_ts || this.now() }))), next = { ...(apart ? apart.now : {}) }, before = {};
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
    for (const o of this.db.all("SELECT * FROM orders WHERE source='zalo' AND status='archived' AND raw_text<>''")) {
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
    if (!left.length && fresh && !late && this.settings.get("auto_publish") && !wageWarning(now, this.now()) && !this.orders.findSimilar(now, o.id)) Object.assign(next, { status: "published", published_by: "Tự động đăng", published_at: new Date(this.now()).toISOString() });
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
    const s = this.db.all("SELECT s.fetch_ms, s.process_ms, (SELECT COUNT(*) FROM scan_groups g WHERE g.scan_id=s.id) AS n_groups, (SELECT COALESCE(SUM(messages),0) FROM scan_groups g WHERE g.scan_id=s.id) AS n_msg FROM scans s WHERE status='done' ORDER BY id DESC LIMIT 5");
    const sum = k => s.reduce((t, r) => t + r[k], 0);
    if (!s.length || !sum("n_groups")) return null;
    return { perGroup: sum("fetch_ms") / sum("n_groups"), perMsg: sum("n_msg") ? sum("process_ms") / sum("n_msg") : 5, msgPerGroup: sum("n_msg") / sum("n_groups") };
  }

  _pick(groupIds) {
    const active = this.groups.active();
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

  /** Trả về ngay; việc quét chạy nền nên đóng trang không làm mất tiến trình. */
  start(actor, { group_ids, window = "new", trigger = "manual" } = {}) {
    if (!WINDOWS[window]) throw new AppError(400, "Khoảng thời gian quét không hợp lệ.");
    if (this.live) throw new AppError(409, "Đang có một lần quét chạy. Bạn có thể xem tiến độ của lần quét đó.", "SCAN_RUNNING");
    const groups = this._pick(group_ids);
    if (!this.zalo.connected) throw new AppError(409, "Chưa kết nối Zalo nên không quét được. Super Admin vào mục Kết nối Zalo để quét mã QR.", "ZALO_NOT_CONNECTED");
    const est = this.estimate(groups.map(g => g.id)).estimated_ms, autoPublish = this.settings.get("auto_publish");
    let id;
    try {
      id = this.db.tx(() => {
        const sid = this.db.insert("scans", { status: "running", trigger, window, auto_publish: autoPublish, user_id: actor?.id || null, user_name: actor?.name || "Tự động", started_at: new Date(this.now()).toISOString(), estimated_ms: est });
        groups.forEach((g, i) => this.db.insert("scan_groups", { scan_id: sid, group_id: g.id, group_name: g.name, position: i }));
        if (actor) this.audit.write(actor, "Bắt đầu quét đơn", `Lần quét #${sid}`, null, { nhom: groups.map(g => g.name), khoang: WINDOWS[window] });
        return sid;
      });
    } catch (err) { if (isUniqueError(err)) throw new AppError(409, "Đang có một lần quét chạy.", "SCAN_RUNNING"); throw err; }
    this.live = { id, phase: "fetch", index: 0, groupName: groups[0].name, total: groups.length, fetched: 0, processed: 0, toProcess: 0, started: Date.now(), phaseStarted: Date.now(), cancel: false };
    this.promise = this._run(id, groups, window, autoPublish).catch(err => {
      this.onLog("Quét lỗi:", err);
      this.db.update("scans", { status: "error", finished_at: new Date().toISOString(), message: "Lỗi hệ thống khi quét. Phần đã xử lý vẫn được giữ." }, "id=?", id);
      this.db.run("UPDATE scan_groups SET status='error' WHERE scan_id=? AND status IN ('waiting','fetching','fetched','processing')", id);
    }).finally(() => { this.live = null; });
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
      try {
        const r = await this.zalo.fetchHistory(g.id, since, { onPage: n => { L.fetched = base + n; }, cancelled: () => L.cancel });
        read = r.read; seen.push(`${g.name}: Zalo trả ${r.raw} tin, đọc được ${r.read}, mới ${r.saved}`);
        if (r.raw && !r.read && !r.saved) note = `Zalo trả ${r.raw} tin nhưng không có tin nào trong khoảng thời gian đã chọn.`;
        if (r.stop === "limit") note = "Nhóm có nhiều tin, chỉ đọc được phần mới nhất. Hãy quét thường xuyên hơn.";
      } catch (err) {
        this.onLog(`Tải tin nhóm ${g.name} lỗi:`, err.message); failed = true;
        note = err.status ? err.message : "Zalo không trả tin cũ của nhóm này. Chỉ xử lý được tin nhận trực tiếp từ lúc kết nối.";
      }
      await this.zalo.fillNames(g.id);
      if (note) quiet.add(g.id);
      setG(g, { status: "fetched", note });
      ready.push({ g, since, failed, read });
    }
    const h = this.zalo.status().heard; this.onInfo(`Quét #${id}: ${seen.join("; ") || "không tải được nhóm nào"}.${h ? ` Từ lúc kết nối nghe được ${h.group} tin nhóm, ${h.kept} tin thuộc nhóm đang dùng.` : ""}`);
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
      let c = { messages: 0, ignored: 0, images: 0 }, stopped = false;
      for (const m of rows) {
        if (L.cancel) { stopped = true; break; }
        if (!this.groups.isActive(g.id)) { stopped = true; setG(g, { note: "Nhóm bị tạm dừng hoặc gỡ khi đang quét" }); break; }
        const kind = this._message(id, g, m, autoPublish);
        c.messages++; if (kind === "ignored") c.ignored++; if (kind === "image") c.images++;
        setG(g, c); L.processed++;
        await tick();
      }
      setG(g, { status: stopped ? "cancelled" : failed ? (rows.length ? "partial" : "error") : "done" });
      // Quét mà không có tin nào thì phải nói rõ vì sao, đừng để người dùng tưởng là nhóm không có đơn.
      if (!stopped && !failed && !rows.length && !read && !quiet.has(g.id)) setG(g, { note: NO_MESSAGES });
      if (!stopped && !failed) this.db.update("zalo_groups", { last_scan_at: new Date(now).toISOString() }, "id=?", g.id);
    }
    this.db.run("UPDATE scan_groups SET status='cancelled' WHERE scan_id=? AND status IN ('waiting','fetching','fetched','processing')", id);
    this.db.update("scans", { status: L.cancel ? "cancelled" : "done", process_ms: Date.now() - L.phaseStarted, finished_at: new Date(this.now()).toISOString() }, "id=?", id);
  }

  /** Xử lý một tin: "ignored" | "image" | "orders". Mỗi tin là một giao dịch. */
  _message(scanId, g, m, autoPublish) {
    const done = () => this.db.update("zalo_messages", { processed_at: new Date().toISOString() }, "group_id=? AND msg_id=?", m.group_id, m.msg_id);
    if (m.kind === "image" && m.text.trim().length < 40) { done(); return "image"; }
    let parts = [];
    try { parts = splitOrders(m.text); } catch (err) { this._item(scanId, g, m, 0, { result: "error", reason: "Không đọc được tin", title: "Tin bị lỗi" }); return "orders"; }
    if (!parts.length) { done(); return "ignored"; }
    let failed = false;
    parts.forEach((text, i) => {
      try { this.db.tx(() => this._item(scanId, g, m, i, this._decide(scanId, g, m, i, text, autoPublish), text)); }
      catch (err) {
        failed = true; this.onLog("Xử lý đơn lỗi:", err.message);
        this._item(scanId, g, m, i, { result: "error", reason: err.status ? err.message : "Lỗi khi xử lý đơn này, sẽ thử lại ở lần quét sau", title: text.split("\n")[0].slice(0, 100) }, text);
      }
    });
    if (!failed) done();
    return "orders";
  }

  /** Người bấm lần quét này, để cán bộ biết đơn do ai lấy về. */
  _importer(scanId) { const s = this.db.get("SELECT user_id, user_name FROM scans WHERE id=?", scanId); return s && s.user_id ? s.user_name : AUTO; }

  _item(scanId, g, m, i, r, text = m.text) {
    this.db.insert("scan_items", { scan_id: scanId, group_id: g.id, msg_id: m.msg_id, item_index: i, result: r.result, title: String(r.title || "").slice(0, 160), reason: r.reason || "", order_id: r.order_id || null, duplicate_of: r.duplicate_of || null, sender_name: m.sender_name, msg_ts: m.ts, excerpt: String(text).slice(0, 600), review: r.review || "" });
  }

  _decide(scanId, g, m, i, text, autoPublish) {
    const p = parseOrder(text, { refTs: m.ts });
    const row = this.orders.fill(cleanInput(p)); row.code = p.code || ""; row.urgent = p.urgent ? 1 : 0;
    const title = row.title, ref = o => `${o.code} (#${o.id})`;
    const again = this.orders.findByMessage(g.id, m.msg_id, i);
    if (again) return { result: "duplicate", title, duplicate_of: again.id, reason: `Tin này đã được xử lý ở lần quét trước, là đơn ${ref(again)}${again.status === "archived" ? ", đang lưu trữ" : ""}` };
    if (p.closed_notice) return { result: "expired", title, reason: "Tin báo đã tuyển đủ hoặc ngừng nhận" };
    if (row.deadline && row.deadline < vnToday(this.now())) return { result: "expired", title, reason: `Hạn nộp hồ sơ ${row.deadline.split("-").reverse().join("/")} đã qua` };
    const key = contentKey({ ...row, raw_text: text });
    const same = this.orders.findExact(key) || this.orders.findArchivedByHand(key);
    if (same) { const back = this.orders.repost(same, m.ts, autoPublish); return { result: "duplicate", title, duplicate_of: same.id, reason: `Trùng nội dung với đơn ${ref(same)}${same.status === "archived" ? ", đang lưu trữ" : ""}${same.group_id && same.group_id !== g.id ? ` từ nhóm ${same.group_name}` : ""}${back ? `. ${back}` : ""}`, review: this._askTwin(same, g, m) }; }
    if (this.orders.isOld(new Date(m.ts).toISOString())) return { result: "expired", title, reason: `Tin đăng đã quá ${this.settings.get("expire_days")} ngày` };

    const { reasons, sim } = this.orders.doubts(row, p);
    if (!reasons.length && !autoPublish) reasons.push("Đủ thông tin, chờ người duyệt");
    const publish = !reasons.length;
    const officer = g.officer_id && this.db.get("SELECT 1 AS x FROM users WHERE id=? AND status='active'", g.officer_id) ? g.officer_id : null;
    const o = this.orders.insert({
      ...row, content_key: key, status: publish ? "published" : "pending", source: "zalo", officer_id: officer, group_id: g.id, group_name: g.name, source_name: g.name, source_officer: m.sender_name || "", msg_id: m.msg_id, item_index: i, msg_ts: m.ts,
      sender_name: m.sender_name, raw_text: text, pending_reasons_json: JSON.stringify(reasons), similar_order_id: sim ? sim.order.id : null, similar_score: sim ? sim.score : null, created_by: "Quét Zalo", imported_by: this._importer(scanId), published_by: publish ? "Tự động đăng" : null
    });
    return { result: publish ? "published" : "pending", title: `${o.code} – ${title}`, order_id: o.id, reason: reasons.join(". ") };
  }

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
    const text = this._twinText(i), p = parseOrder(text, { refTs: i.msg_ts || this.now() }), row = this.orders.fill(cleanInput(p)), g = this.db.get("SELECT * FROM zalo_groups WHERE id=?", i.group_id); row.code = p.code || ""; row.urgent = p.urgent ? 1 : 0;
    return { p, g, row: { ...row, source: "zalo", group_id: i.group_id, group_name: g ? g.name : "", source_name: g ? g.name : "", source_officer: i.sender_name || "", sender_name: i.sender_name || "", msg_id: i.msg_id, item_index: i.item_index, msg_ts: i.msg_ts, raw_text: text } };
  }
  twinView(i) { const { row } = this._twinRow(i); return this.orders.staffView({ ...row, id: 0, status: "pending", pending_reasons_json: "[]", officer_id: null, supplier: "", fee_text: row.fee_text || "", created_at: new Date(i.msg_ts || this.now()).toISOString() }); }
  settleTwin(actor, i, note) { this.db.tx(() => { this.db.update("scan_items", { review: "keep" }, "id=?", i.id); this.audit.write(actor, "Bỏ tin trùng", String(i.title).slice(0, 120), null, { note }); }); }
  /** Người duyệt chọn giữ tin trùng thành một đơn riêng: tạo đơn ở Chờ duyệt, từ đó sửa và đăng như mọi đơn khác. */
  splitTwin(actor, i, old) {
    const { p, g, row } = this._twinRow(i), have = this.orders.findByMessage(i.group_id, i.msg_id, i.item_index); if (have) throw new AppError(409, `Tin này đã thành đơn ${have.code}.`);
    return this.db.tx(() => {
      const officer = g && g.officer_id && this.db.get("SELECT 1 AS x FROM users WHERE id=? AND status='active'", g.officer_id) ? g.officer_id : null;
      const o = this.orders.insert({ ...row, code: p.code && p.code !== old.code ? p.code : "", content_key: apartKey(contentKey({ ...row, raw_text: row.raw_text })), status: "pending", officer_id: officer, pending_reasons_json: JSON.stringify([`Người duyệt giữ riêng, dù trùng nội dung với đơn ${old.code} (#${old.id})`]), created_by: "Quét Zalo", imported_by: actor.name });
      this.db.update("scan_items", { review: "apart", order_id: o.id }, "id=?", i.id); this.audit.write(actor, "Giữ tin trùng thành đơn riêng", `${o.code} (#${o.id})`, null, { duplicate_of: old.id }); return this.orders.staffView(o);
    });
  }

  // ---------- Xem kết quả ----------
  view(id) {
    const s = this.db.get("SELECT * FROM scans WHERE id=?", Number(id) || 0);
    if (!s) throw new AppError(404, "Không tìm thấy lần quét.");
    const counts = new Map();
    for (const r of this.db.all("SELECT group_id, result, COUNT(*) AS n FROM scan_items WHERE scan_id=? GROUP BY group_id, result", s.id)) counts.set(`${r.group_id}|${r.result}`, r.n);
    const total = zero();
    const groups = this.db.all("SELECT * FROM scan_groups WHERE scan_id=? ORDER BY position", s.id).map(g => {
      const c = zero();
      for (const k of ["messages", "ignored", "images"]) c[k] = g[k];
      for (const k of RESULTS) { c[k] = counts.get(`${g.group_id}|${k}`) || 0; c.found += c[k]; }
      for (const k of Object.keys(total)) total[k] += c[k];
      return { group_id: g.group_id, name: g.group_name, status: g.status, note: g.note, ...c };
    });
    const out = { id: s.id, status: s.status, trigger: s.trigger, window: s.window, window_name: WINDOWS[s.window], auto_publish: !!s.auto_publish, user_name: s.user_name, started_at: s.started_at, finished_at: s.finished_at, message: s.message, duration_ms: s.finished_at ? Date.parse(s.finished_at) - Date.parse(s.started_at) : null, estimated_ms: s.estimated_ms, groups, total, progress: null };
    if (this.live && this.live.id === s.id) out.progress = this._progress();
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

  current() { return this.live ? this.view(this.live.id) : null; }

  list({ page = 1, size = 20 } = {}) {
    return { total: this.db.get("SELECT COUNT(*) AS n FROM scans").n, page, size, scans: this.db.all("SELECT id FROM scans ORDER BY id DESC LIMIT ? OFFSET ?", size, (page - 1) * size).map(r => this.view(r.id)) };
  }

  items(id, { group = "", result = "", page = 1, size = 50 } = {}) {
    if (result && !RESULTS.includes(result)) throw new AppError(400, "Loại kết quả không hợp lệ.");
    const w = "i.scan_id=? AND (?='' OR i.group_id=?) AND (?='' OR i.result=?)", a = [Number(id) || 0, group, group, result, result];
    return { total: this.db.get(`SELECT COUNT(*) AS n FROM scan_items i WHERE ${w}`, ...a).n, page, size,
      items: this.db.all(`SELECT i.*, g.group_name, o.code AS order_code, o.status AS order_status, d.code AS dup_code, d.title AS dup_title, d.status AS dup_status FROM scan_items i JOIN scan_groups g ON g.scan_id=i.scan_id AND g.group_id=i.group_id LEFT JOIN orders o ON o.id=i.order_id LEFT JOIN orders d ON d.id=i.duplicate_of WHERE ${w} ORDER BY i.id LIMIT ? OFFSET ?`, ...a, size, (page - 1) * size) };
  }

  /** Tin đã xử lý và quá 60 ngày thì xóa; đơn đã tạo vẫn giữ. */
  purgeMessages(days = 60) { return Number(this.db.run("DELETE FROM zalo_messages WHERE processed_at IS NOT NULL AND ts < ?", this.now() - days * 86400e3).changes); }
}

module.exports = { ScanService, WINDOWS };
