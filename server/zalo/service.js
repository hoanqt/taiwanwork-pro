const { AppError } = require("../errors");
const { bare } = require("../groups");
const { NickHub, MAX_NICKS } = require("./nicks");
const { FarHub } = require("./shared");

const PHONE_STEPS = {
  calling: who => `Đang gọi tới ${who}. Mở Zalo này trên điện thoại đang đăng nhập nó.`,
  silent: who => `Chưa thấy ${who} trả lời. Mở đúng Zalo này trên điện thoại và để màn hình sáng, web đang tự gọi lại.`,
  sleeping: who => `Đã thấy điện thoại của ${who}, nhưng Zalo đang chạy ngầm. Mở Zalo lên màn hình để hộp hỏi hiện ra.`,
  confirm: who => `Điện thoại của ${who} đang hỏi. Trong Zalo hiện hộp "Đồng bộ tin nhắn" thì bấm Đồng bộ ngay. Có 3 phút để bấm.`,
  relink: () => "Đường truyền tới Zalo bị kẹt, web đang nối lại rồi tự gọi tiếp. Không cần bấm lại.",
  receiving: () => "Điện thoại đã đồng ý, đang nhận tin..."
};
/** Còn gọi lại được: điện thoại chưa hiện hộp hỏi. */
const UNANSWERED = ["calling", "silent", "sleeping"], OTHER_WEB = "Web kia đang lấy tin cũ từ điện thoại này. Chờ vài phút rồi thử lại.";
/** Loại lỗi mà lỗi nằm ở phía điện thoại: trang quản trị hiện thêm cách kiểm tra đúng tài khoản. */
const PHONE_SIDE = /did not answer|did not come back|logged out/;
const PHONE_ERRORS = [
  [/rejected/, "Yêu cầu đã bị từ chối trên điện thoại. Bấm thử lại và chọn đồng ý."], [/cancelled/, "Việc đồng bộ đã bị hủy trên điện thoại."],
  [/other web/, OTHER_WEB], [/busy/, "Điện thoại đang đồng bộ với một máy khác. Chờ vài phút rồi thử lại."], [/storage/, "Điện thoại sắp hết bộ nhớ nên không đồng bộ được."], [/logged out/, "Zalo trên điện thoại đã đăng xuất. Mở Zalo, đăng nhập lại rồi bấm quét."],
  [/Request timed out/, "Đường truyền tới Zalo bị kẹt, web nối lại chưa được. Chờ khoảng 1 phút rồi bấm lại."],
  [/not confirmed/, "Hết 3 phút mà trên điện thoại chưa bấm Đồng bộ ngay. Mở sẵn Zalo trên điện thoại rồi bấm gọi lại, hộp hỏi sẽ hiện trong Zalo."],
  [/did not answer|did not come back/, who => `Đã gọi nhiều lần nhưng ${who} không trả lời.`],
  [/stopped sending/, "Điện thoại ngừng gửi giữa chừng. Giữ Zalo mở trên màn hình và thử lại, có thể chọn ít ngày hơn."],
  [/not connected|closed|không kết nối/i, "Mất kết nối tới Zalo. Xem khung Tài khoản Zalo ở trang Lấy đơn rồi thử lại."], [/not compatible|libzproto/, "Zalo vừa đổi phiên bản web nên cách lấy tin cũ tạm chưa dùng được. Tin mới vẫn đọc bình thường."]
];
/** Việc quản lý nick ghi vào nhật ký của cả hai web. */
const ACTED = { add: "Thêm nick Zalo", again: "Nối lại nick Zalo bằng mã QR", lock: "Khóa nick Zalo", unlock: "Mở lại nick Zalo", remove: "Loại bỏ nick Zalo" };
/** Hai nick cùng thấy một tin thì giờ gửi có thể lệch chút ít. Cùng nhóm, cùng chữ trong khoảng này là một tin. */
const SAME_MS = 2000, LIST_MS = 5 * 60e3, FRESH_MS = 60 * 60e3;

/**
 * Phần Zalo của một web: nhóm nào do nick nào đọc, lưu tin của nhóm đang dùng, lấy tin cũ. Kết nối nằm ở hub (nicks.js), có thể nhiều nick cùng lúc.
 * Chỉ lưu tin của nhóm đang được chọn, tin của nhóm bên nào vào bảng của bên đó.
 *
 * Mỗi nhóm chỉ MỘT nick đọc: nick đầu danh sách đang nối và có trong nhóm. Nick khác cũng ở nhóm đó thì bỏ qua tin của nó, nên một tin không thành hai đơn.
 * Nick đang đọc rớt, bị khóa hay bị loại bỏ thì nick kế tiếp có trong nhóm đọc thay ngay.
 */
class ZaloService {
  constructor({ db, settings, audit, groups, euGroups = null, adapter, secretKey, webName = "", sleep = ms => new Promise(r => setTimeout(r, ms)), pageDelayMs = 1200, maxPages = 20, retryMs, gapMs, onLog = () => {}, onInfo = () => {}, oldExcel = false }) {
    this.sides = [groups, euGroups].filter(Boolean);
    Object.assign(this, { db, settings, audit, groups, webName, sleep, pageDelayMs, maxPages, onLog, onInfo, oldExcel });
    // onKept: vừa lưu một tin mới của nhóm bên nào. onLive: vừa nối hoặc nối lại được một nick (true là nick mới). Phần tự lấy đơn (auto.js) dùng hai chỗ này.
    this.onKept = () => {}; this.onLive = () => {}; this.onPhoneDone = null; this.phone = { state: "idle" };
    /** Từng nick đang nối: có trong nhóm nào, nghe được bao nhiêu tin. */
    this.seen = new Map(); this.checking = Promise.resolve();
    /** Nick nào của cán bộ nào, chỉ có ở web hai tab (owners.js). Web chính để trống: mọi thứ như khi chưa có phần này. */
    this.owners = null;
    this.own = new NickHub({ settings, adapter, secretKey, sleep, retryMs, gapMs, onLog, onInfo }); this._use(this.own);
  }

  _use(hub) {
    this.hub = hub; const mine = () => this.hub === hub;
    hub.listen({
      change: () => { if (mine()) this._look(); }, heard: (nick, m) => { if (mine()) this._heard(nick, m); }, acted: a => { if (mine()) this._acted(a); },
      // Đã tích đồng bộ ngay lúc quét QR: lấy luôn tin 3 ngày của các nhóm đang dùng, khỏi hỏi điện thoại lần nữa.
      offer: (nick, by) => { const sides = this.sides.filter(g => g.active().length).map(g => g.side); if (mine() && this.phone.state !== "running" && sides.length) this._soon(nick).then(() => this.syncPhone(by && by.web === this.webName ? by : null, 3, sides, nick)).catch(err => this.onLog("Tự lấy tin cũ lỗi:", err.message)); }
    });
  }
  /** Web này dùng danh sách nick của web chính. Nick từng nối riêng ở đây thì giao web chính giữ, web chính nhận rồi mới xóa. */
  share(wire, options) {
    this._use(new FarHub(wire, options)); const rows = this.own.hand();
    if (rows.length) wire.ask("zalo.take", rows, { timeout: 30e3 }).then(() => this.own.forgetAll()).catch(err => this.onLog("Chưa giao được nick Zalo cho web chính:", err.message));
    return this.start();
  }
  start() { return this.hub.start(); }
  shutdown() { this.closed = true; this.hub.stop(); if (this.hub !== this.own) this.own.closed = true; }

  // ---------- Tình trạng ----------
  _on() { return this.hub.nicks().filter(n => n.state === "connected"); }
  get connected() { return this._on().length > 0; }
  /** Tình trạng chung: còn một nick chạy là còn nhận được tin. */
  get state() { return this._sum()[0]; }
  get message() { return this._sum()[1]; }
  /** Người đang xem trang quản trị. Trống là việc chạy nền. */
  get _viewer() { const c = this.groups.lock._ctx; return c ? c.user : null; }
  /** Người đang xem có được biết tên nick này không. */
  _shows(id) { return !this.owners || this.owners.shows(this._viewer, id); }
  get account() { const a = this._on().find(n => this._shows(n.id)); return a ? { name: a.name, phone_tail: a.phone_tail } : null; }
  _sum() {
    const l = this.hub.nicks(), has = s => l.find(n => n.state === s); if (has("connected")) return ["connected", ""];
    if (!this.hub.ready) return ["disconnected", "Đang hỏi web chính về các nick Zalo..."]; if (has("connecting")) return ["connecting", "Đang nối lại Zalo..."];
    const bad = has("error") || has("expired"); if (bad) return ["error", this._shows(bad.id) ? `Zalo ${bad.name}: ${bad.message}` : "Các nick Zalo của web đang mất kết nối nên chưa có tin mới."]; return ["disconnected", l.length ? "Các nick Zalo đang khóa nên không có tin mới. Mở lại một nick." : ""];
  }
  /** Nhóm của bên nào. Không nói rõ thì là bên Đài Loan. */
  _side(side = "dai_loan") { return this.sides.find(g => g.side === side) || this.groups; }
  hasSavedSession() { return this.hub.usable; }

  /** full: cho người quản lý nick. Cán bộ khác không thấy nick đang khóa và ai đã thêm nick. */
  status({ side, full = false } = {}) {
    const g = this._side(side), of = this.reach(side).of, reads = new Map(); for (const x of g.active()) { const r = of.get(x.id); if (r && r.state === "on") reads.set(r.nick, (reads.get(r.nick) || 0) + 1); }
    const O = this.owners, me = this._viewer, mine = O && me ? O.of(me.id) : [], known = this.hub.nicks(), seen = known.filter(n => (full || n.state !== "locked" || mine.includes(n.id)) && this._shows(n.id));
    const nicks = seen.map(({ run, added_by, added_at, ...n }) => { const v = this.seen.get(n.id), own = mine.includes(n.id); return { ...n, ...(full ? { added_by, added_at, ...(O ? { owner: O.ownerOf(n.id) } : {}) } : {}), ...(own ? { mine: true, held: !full && O.held(me, n) } : {}), groups: reads.get(n.id) || 0, last_at: v ? v.last_at : null }; }), live = [...this.seen.values()], [state, message] = this._sum();
    const heard = live.length ? { group: live.reduce((n, v) => n + v.heard, 0), kept: live.reduce((n, v) => n + v.kept, 0), last_at: Math.max(0, ...live.map(v => v.last_at || 0)) || null } : null;
    return { state, message, account: this.account, nicks, ...(O ? { others: known.filter(n => n.state === "connected" && !seen.includes(n)).length } : {}), max: MAX_NICKS, shared: this.hub !== this.own, heard, phone_reader: live.some(v => v.reader === "error") && !live.some(v => v.reader === "ok") ? "error" : live.some(v => v.reader === "ok") ? "ok" : "unknown", groups_missing: this._missing(side), adding: null, screen: null };
  }
  /** Như status, thêm lượt thêm nick đang dở và số hiện mã cho người quản lý nick. */
  async view({ full = false, side } = {}) { const me = this._viewer, more = full || (this.owners && this.owners.self(me)) ? await Promise.resolve().then(() => this.hub.view()).catch(() => null) : null; return { ...this.status({ side, full }), ...(more ? this._turn(more, me, full) : {}) }; }
  /** Lượt thêm nick của ai thì người đó thấy mã. Super Admin ở hai web làm chung một lượt được; cán bộ tự nối nick thì không ai khác thấy mã của họ, vì người quét sẽ thành nick của họ. */
  _turn({ adding, screen }, me, full) {
    if (!adding) return { adding, screen }; const { by, ...a } = adding, starter = !!by && !!me && by.web === this.webName && by.id === me.id; if (starter || (full && !(by && by.only))) return { adding: a, screen };
    return { adding: ["connecting", "waiting_qr", "scanned"].includes(a.state) ? { state: "other", message: "Đang có người khác nối nick Zalo. Chờ tối đa 3 phút rồi bấm lại.", qr: null, nick: null } : null, screen: null };
  }

  /** Từng nhóm đang được đọc qua nick nào, hay vướng gì. out: không nick nào của web có trong nhóm; unknown: chưa hỏi xong Zalo. */
  reach(side) {
    const s = this._side(side), all = this.hub.nicks(), on = all.filter(n => n.state === "connected"), links = s.links(), of = new Map(), asking = on.some(n => !this._ids(n.id));
    const wait = g => { const l = all.filter(n => n.state !== "connected" && links.get(g.id)?.has(n.id)); for (const st of [["connecting", "off", "error"], ["expired"], ["locked"]]) { const n = l.find(x => st.includes(x.state)); if (n) return { state: n.state, nick: n.id, name: this._shows(n.id) ? n.name : "" }; } return null; };
    for (const g of s.kept()) { const r = this._reader(s, g, links, on); of.set(g.id, r ? { state: "on", nick: r.id, name: this._shows(r.id) ? r.name : "" } : asking ? { state: "unknown" } : wait(g) || { state: "out" }); }
    return { connected: on.length > 0, many: all.length > 1, auto: this.settings.get("zalo_auto"), of };
  }
  /** Tên nhóm đang dùng mà không nick nào của web tham gia: không bao giờ có tin. null = chưa biết. */
  _missing(side) { const r = this.reach(side); if (!r.connected || [...r.of.values()].some(x => x.state === "unknown")) return null; const s = this._side(side); return s.active().filter(g => s.lock.seesGroup(g) && r.of.get(g.id)?.state === "out").map(g => g.name); }

  _ids(nick) { const v = this.seen.get(nick); return v ? v.joined : null; }
  /** Nick đọc một nhóm: nick đang nối đầu tiên có trong nhóm. */
  _reader(s, g, links = s.links(g.id), on = this._on()) { return on.find(n => { const ids = this._ids(n.id); return ids && s.codes(g, n.id, links).some(c => ids.has(bare(c))); }) || null; }

  // ---------- Nối, rớt ----------
  /** Danh sách nick vừa đổi: nick vừa nối thì hỏi có trong nhóm nào; nick vừa rớt mà còn nick khác thì vét một lượt để nick khác đọc thay. */
  _look() {
    if (this.closed) return; const now = new Map(this._on().map(n => [n.id, n])); let lost = false;
    for (const [id, v] of this.seen) if (!now.has(id)) { this.seen.delete(id); this.met.set(id, v); lost = true; }
    for (const [id, n] of now) { const v = this.seen.get(id); if (!v || v.run !== n.run) this.checking = Promise.all([this.checking, this._meet(id, n.run, v || this.met.get(id))]); }
    if (lost && now.size) this.onLive(false);
  }
  /** Đọc lần đầu khi cần: các nick đã từng nối từ lúc mở web, để biết nick vừa vào là mới hay chỉ nối lại sau khi rớt mạng. */
  get met() { return (this._met ||= new Map()); }
  async _meet(id, run, before) {
    const v = { run, joined: null, list: null, at: 0, heard: 0, kept: 0, last_at: null, reader: "unknown" }, mine = () => this.seen.get(id) === v && !this.closed; this.seen.set(id, v); if (!before) { for (const g of this.sides) g.clearErrors(); if (this.phone.state === "error") this.phone = { state: "idle" }; }
    this._checkReader(id, v, mine);
    try {
      // Nối lại sau khi rớt mạng mà vẫn đúng các nhóm cũ thì khỏi hỏi lại tên từng nhóm.
      if (before && before.list) { const ids = (await this.hub.call(id, "joinedIds")).map(bare), old = new Set(before.list.map(g => bare(g.id))); if (!mine()) return; if (ids.length === old.size && ids.every(x => old.has(x))) { v.list = before.list; v.at = before.at; v.joined = old; } }
      if (!v.joined) await this._list(id, v);
    } catch (err) { this.onLog("Xem nhóm của nick Zalo lỗi:", err.message); }
    if (!mine()) return; const none = this.sides.flatMap(g => this._missing(g.side) || []); if (none.length) this.onInfo(`Các nick Zalo đang nối không có trong ${none.length} nhóm đang dùng`); this.onLive(!before);
  }
  /** Nick có thể rời nhóm hay bị mời ra. Mỗi giờ hỏi lại một lần xem từng nick còn ở những nhóm nào, để nick khác đọc thay. */
  async _fresh() {
    for (const n of this._on()) {
      const v = this.seen.get(n.id); if (!v || !v.list || Date.now() - v.at < FRESH_MS) continue; v.at = Date.now();
      try { const ids = (await this.hub.call(n.id, "joinedIds")).map(bare); if (ids.length !== v.list.length || !v.list.every(g => ids.includes(bare(g.id)))) await this._list(n.id, v, true); } catch (err) { this.onLog("Xem lại nhóm của nick Zalo lỗi:", err.message); }
    }
  }
  /** Chờ hỏi xong nick này có trong nhóm nào, tối đa chừng nửa phút. */
  async _soon(nick) { for (let i = 0; i < 60 && !this._ids(nick); i++) await new Promise(r => setTimeout(r, 500).unref()); }
  /** Thử bộ giải mã tin cũ ngay khi kết nối. Kết quả ghi vào nhật ký và hiện ở trang Lấy đơn. */
  async _checkReader(id, v, mine) {
    try { const name = await this.hub.call(id, "checkPhoneSync"); if (mine()) { v.reader = "ok"; this.onInfo("Bộ giải mã tin cũ: dùng được", name); } }
    catch (err) { if (mine() && !err.status) { v.reader = "error"; this.onLog("Bộ giải mã tin cũ: hỏng,", err.message); } }
  }
  _need() { if (!this.connected) throw new AppError(409, "Chưa nối Zalo. Super Admin vào trang Lấy đơn, khung Tài khoản Zalo để thêm nick.", "ZALO_NOT_CONNECTED"); }

  /** Hỏi cả danh sách nhóm của một nick, rồi nối các nhóm đang có của web vào đúng mã nhóm mà nick này thấy. */
  async _list(id, v, refresh = false) {
    if (!v.list || refresh || Date.now() - v.at > LIST_MS) { v.list = await this.hub.call(id, "listGroups"); v.at = Date.now(); }
    v.joined = new Set(v.list.map(g => bare(g.id))); for (const g of this.sides) g.relink(id, v.list); return v.list;
  }
  /** Nhóm của mọi nick đang nối: [{ nick, name, list }]. Một nick hỏi không được thì vẫn có nhóm của các nick khác. */
  async joinedGroups({ refresh = false, only = null } = {}) {
    this._need(); const out = []; let bad = null; const on = this._on().filter(n => !only || only.includes(n.id)); if (only && !on.length) throw new AppError(409, "Nick Zalo của anh/chị đang không kết nối. Xem khung Tài khoản Zalo rồi thử lại.", "ZALO_NOT_CONNECTED");
    for (const n of on) { const v = this.seen.get(n.id); if (!v) continue; try { out.push({ nick: n.id, name: n.name, list: await this._list(n.id, v, refresh) }); } catch (err) { bad = err; this.onLog("Hỏi danh sách nhóm lỗi:", err.message); } }
    if (!out.length) throw bad && bad.status ? bad : new AppError(502, "Zalo chưa trả danh sách nhóm. Chờ ít giây rồi thử lại.", "ZALO_SILENT"); return out;
  }
  /** Nhóm mà không nick đang nối nào thấy, kèm nhóm trùng tên để nối lại. Chỉ biết sau khi đã hỏi Zalo đủ các nick. */
  lostGroups(side) {
    const on = this._on(), known = on.map(n => ({ nick: n.id, name: n.name, list: this.seen.get(n.id)?.list })).filter(x => x.list); if (!known.length || known.length < on.length) return [];
    // Nick của nhóm chỉ đang rớt mạng thì chờ nó, chưa mời nối nhóm sang nick khác.
    const of = this.reach(side).of, s = this._side(side); return s.lost(known).filter(x => s.lock.seesGroup(s.byId(x.id))).filter(x => !["connecting", "off", "error"].includes(of.get(x.id)?.state));
  }

  // ---------- Tin nhóm ----------
  _heard(nick, m) {
    const v = this.seen.get(nick); if (v) { v.heard++; v.last_at = Date.now(); if (v.joined) v.joined.add(bare(m.group_id)); }
    const side = this.receive(m, nick, { live: true }); if (side) { if (v) v.kept++; this.onKept(side); }
  }
  /** Lưu tin nếu và chỉ nếu nhóm đang được dùng. Tin nhóm khác bị bỏ ngay, không ghi lại gì. Trả về bên vừa có tin mới, chuỗi rỗng là không lưu gì. */
  receive(m, nick, { live = false } = {}) {
    let own = null; const s = this.sides.find(x => (own = x.byZalo(m.group_id, nick)) && own.status === "active"); if (!s) return "";
    if (live) { const r = this._reader(s, own); if (r && r.id !== nick) return ""; }
    if (this._twice(s.T.messages, own.id, m, nick)) return "";
    if (m.file && !this.oldExcel && /\.xls$/i.test(m.file.name)) m = { ...m, file: null }; // web chính không đọc tệp Excel đời cũ
    const f = { file_url: m.file ? m.file.url : "", file_name: m.file ? m.file.name : "", file_size: m.file ? m.file.size : null };
    const row = { group_id: own.id, msg_id: m.msg_id, ts: m.ts, sender_uid: m.sender_uid, sender_name: m.sender_name, kind: m.kind, text: m.text, received_at: new Date().toISOString(), nick, ...f }, cols = Object.keys(row);
    return this.db.run(`INSERT OR IGNORE INTO ${s.T.messages} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, ...Object.values(row)).changes > 0 ? s.side : "";
  }
  /** Nick khác của web đã lưu đúng tin này rồi. Zalo có thể ghi mã tin khác nhau cho từng nick, nên so bằng nội dung và giờ gửi. */
  _twice(table, group, m, nick) {
    const f = m.file || {}; if (m.text) return !!this.db.get(`SELECT 1 AS x FROM ${table} WHERE group_id=? AND ts BETWEEN ? AND ? AND nick<>? AND msg_id<>? AND kind=? AND text=?`, group, m.ts - SAME_MS, m.ts + SAME_MS, nick, m.msg_id, m.kind, m.text);
    return !!this.db.get(`SELECT 1 AS x FROM ${table} WHERE group_id=? AND ts BETWEEN ? AND ? AND nick NOT IN (?,'') AND msg_id<>? AND kind=? AND ((file_url<>'' AND file_url=?) OR (ts=? AND file_name=? AND file_size IS ?))`, group, m.ts - SAME_MS, m.ts + SAME_MS, nick, m.msg_id, m.kind, f.url || "", m.ts, f.name || "", f.size ?? null);
  }

  /** Tin thiếu tên người đăng thì hỏi lại Zalo, qua đúng nick đã nghe tin đó, để mục Nguồn lấy đơn có tên cán bộ. Lỗi thì bỏ qua, không làm hỏng lần quét. */
  async fillNames(groupId, side) {
    const table = this._side(side).T.messages, by = new Map(), on = this._on(); if (!on.length) return;
    for (const r of this.db.all(`SELECT DISTINCT sender_uid, nick FROM ${table} WHERE group_id=? AND sender_name='' AND sender_uid<>'' AND processed_at IS NULL LIMIT 500`, groupId)) { const id = on.some(n => n.id === r.nick) ? r.nick : on[0].id; by.set(id, [...(by.get(id) || []), r.sender_uid]); }
    for (const [id, uids] of by) try { for (const [uid, name] of await this.hub.call(id, "memberNames", [[...new Set(uids)]])) if (name) this.db.run(`UPDATE ${table} SET sender_name=? WHERE group_id=? AND sender_uid=? AND sender_name=''`, name, groupId, uid); }
    catch (err) { this.onLog("Hỏi tên người đăng lỗi:", err.message); }
  }
  /** Tải tệp trong tin nhóm. */
  download(url, max) { return this.hub.download(url, max); }

  /** Đọc lùi tin cũ của một nhóm tới mốc sinceTs, qua nick đọc nhóm đó; nick này không lấy được thì thử nick kế tiếp có trong nhóm. Trả về số tin mới lưu và lý do dừng. */
  async fetchHistory(g, sinceTs, { side, onPage = () => {}, cancelled = () => false } = {}) {
    this._need(); await this._fresh(); const s = this._side(side), links = s.links(g.id), on = this._on(), inside = on.filter(n => !this._ids(n.id) || s.codes(g, n.id, links).some(c => this._ids(n.id).has(bare(c)))); let bad = null;
    for (const n of inside) {
      const codes = s.codes(g, n.id, links), ids = this._ids(n.id), code = (ids && codes.find(c => ids.has(bare(c)))) || codes[0];
      try { return await this._pages(n.id, code, sinceTs, onPage, cancelled); } catch (err) { bad = err; const v = this.seen.get(n.id); if (v && v.list) v.at = Math.min(v.at, Date.now() - FRESH_MS); if (inside.length > 1) this.onLog("Một nick không lấy được tin nhóm, thử nick khác:", err.message); }
    }
    throw bad || new AppError(409, "Chưa có nick Zalo nào đang nối ở trong nhóm này.", "NO_NICK");
  }
  async _pages(nick, code, sinceTs, onPage, cancelled) {
    let cursor = null, read = 0, saved = 0, oldest = null, raw = 0;
    for (let page = 0; page < this.maxPages; page++) {
      if (cancelled()) return { read, saved, raw, stop: "cancelled", oldest };
      const r = await this.hub.call(nick, "fetchPage", [code, cursor]); let reached = false; raw += r.raw ?? r.messages.length;
      for (const m of r.messages) { if (m.ts < sinceTs) { reached = true; continue; } read++; oldest = oldest === null ? m.ts : Math.min(oldest, m.ts); if (this.receive(m, nick)) saved++; }
      onPage(read); if (reached || !r.next) return { read, saved, raw, stop: "done", oldest };
      cursor = r.next; await this.sleep(this.pageDelayMs);
    }
    return { read, saved, raw, stop: "limit", oldest };
  }

  // ---------- Quản lý nick ----------
  /** what: qr, cancel, screen, pasted, lock, unlock, reconnect, remove. Quyền đã kiểm ở đường dẫn. Trả về bảng nick mới nhất. */
  async manage(actor, what, args = {}, { side } = {}) {
    const self = !!this.owners && this.owners.self(actor), by = this._by(actor); await this.hub.manage(what, args, self ? { ...by, ...this.owners.limit(actor, what, args) } : by); return this.view({ full: !self, side });
  }
  _by(actor) { return { id: actor.id, name: actor.name, ip: actor.ip || "", web: this.webName }; }
  /** Khóa một nick vì tài khoản của người giữ nick vừa bị khóa (owners.js). */
  lockNick(actor, id) { return this.hub.manage("lock", { id }, actor ? this._by(actor) : null); }
  /** Danh sách nick chung cho hai web nên việc làm ở web này cũng ghi vào nhật ký web kia, kèm tên web đã làm. */
  _acted(a) {
    const { what, name, by } = a, here = !!by && by.web === this.webName; if (this.owners) this.owners.acted(a, here);
    // Cán bộ tự nối nick có thể thuộc bên Châu Âu, web chính không được biết tên người bên đó.
    this.audit.write(here ? by : { name: by ? `${by.only ? "Cán bộ" : by.name} (${by.web})` : "Hệ thống" }, ACTED[what] || what, name);
  }
  enterScreen(code) { return this.hub.enter(code); }
  lookScreen(key) { return this.hub.look(key); }

  // ---------- Tin cũ từ điện thoại ----------
  _who(n) { return `Zalo "${n.name}"${n.phone_tail ? ` (số cuối ${n.phone_tail})` : ""}`; }
  /** Bên không tham gia lần này chỉ biết điện thoại đang bận, không thấy tên nhóm hay kết quả của bên kia. */
  phoneStatus(side = "dai_loan") {
    const { sides = [side], results = {}, nick, by, ...p } = this.phone, me = this._viewer;
    if (!sides.includes(side)) return p.state === "running" ? { state: "running", other_side: true, text: "Điện thoại đang gửi tin cũ cho phần việc khác. Chờ vài phút rồi thử lại." } : { state: "idle", text: "" };
    if (nick && !(me && by === me.id) && !this._shows(nick.id)) return p.state === "running" ? { state: "running", other_side: true, text: "Đang lấy tin cũ từ điện thoại của một nick khác. Chờ vài phút rồi thử lại." } : { state: "idle", text: "" };
    // Câu báo có tên nhóm: người không được xem nguồn thì chỉ thấy số.
    const mine = results[side] || {}, open = this._side(side).lock.all(), say = t => (open ? t : String(t).replace(/ Trong \d+ ngày qua điện thoại không có tin của:.*$/su, "")); return { ...p, ...(nick ? { nick } : {}), ...mine, ...(mine.message ? { message: say(mine.message) } : {}), text: p.step ? PHONE_STEPS[p.step](this._who(nick)) : say(mine.message || p.message || "") };
  }
  /** Người dùng vừa mở Zalo trên điện thoại: gọi lại ngay. opening: vừa bấm nút mở Zalo ngay trên máy này, chờ Zalo hiện lên rồi mới gọi. */
  callAgain(side = "dai_loan", { opening = false } = {}) {
    const job = this.phone, kick = () => { if (this.phone === job && job.state === "running" && UNANSWERED.includes(job.step)) this.hub.call(job.nick.id, "recall").catch(() => {}); };
    if (job.state === "running" && (job.sides || []).includes(side)) { if (opening) setTimeout(kick, 2000).unref(); else kick(); }
    return this.phoneStatus(side);
  }

  /**
   * Zalo chỉ trả tin nhóm kể từ lúc nick đăng nhập vào web. Tin cũ hơn chỉ còn trên điện thoại của nick đó, nên phải xin điện thoại gửi sang.
   * nickId để trống là nick đang đọc nhiều nhóm nhất. Trả về ngay, việc nhận chạy nền; xong thì gọi onPhoneDone để quét luôn.
   */
  syncPhone(actor, days, sides = ["dai_loan"], nickId = "") {
    const n = Number(days); if (!Number.isInteger(n) || n < 1 || n > 14) throw new AppError(400, "Số ngày lấy tin cũ phải từ 1 đến 14.");
    if (this.phone.state === "running") throw new AppError(409, "Đang lấy tin cũ từ điện thoại rồi.");
    this._need(); const mine = sides.map(x => this._side(x)), active = mine.flatMap(s => s.active().map(g => ({ s, g })));
    if (!active.length) throw new AppError(409, "Chưa có nhóm Zalo nào đang dùng. Hãy thêm nhóm trước.", "NO_GROUPS");
    const inside = id => { const ids = this._ids(id); return active.map(({ s, g }) => { const codes = s.codes(g, id); return { s, g, code: ids ? codes.find(c => ids.has(bare(c))) : codes[0] }; }).filter(x => x.code); };
    const on = this._on(), pick = nickId ? on.find(x => x.id === nickId) : [...on].sort((a, b) => inside(b.id).length - inside(a.id).length)[0]; if (!pick) throw new AppError(409, "Nick này đang không kết nối. Chọn nick khác.");
    if (this.hub.phoneBusy(pick.id)) throw new AppError(409, OTHER_WEB);
    const want = inside(pick.id); if (!want.length) throw new AppError(409, `${this._who(pick)} không ở trong nhóm nào đang dùng.`, "NO_GROUPS");
    const from = Date.now() - n * 86400e3, who = this._who(pick), job = this.phone = { state: "running", step: "calling", days: n, sides, nick: { id: pick.id, name: pick.name, phone_tail: pick.phone_tail }, results: {}, by: actor ? actor.id : null, started_at: new Date().toISOString() };
    if (actor) for (const s of mine) this.audit.write(actor, "Lấy tin cũ từ điện thoại", `${n} ngày, ${want.filter(x => x.s === s).length} nhóm`, null, null, s.side);
    this.phonePromise = this.hub.call(pick.id, "phoneHistory", [want.map(x => x.code), from], step => { if (this.phone === job) job.step = step; }).then(r => {
      this.onInfo("Lấy tin cũ từ điện thoại xong:", r.info || `${r.messages.length} tin`);
      for (const s of mine) {
        const own = want.filter(x => x.s === s), groups = new Set(); let saved = 0;
        for (const m of r.messages) if (m.ts >= from && own.some(x => bare(x.code) === bare(m.group_id))) { groups.add(m.group_id); if (this.receive(m, pick.id)) saved++; }
        const lost = own.filter(x => !r.groups_found.includes(x.code)).map(x => x.g.name);
        job.results[s.side] = { saved, groups: groups.size, message: `Đã lấy ${saved} tin mới từ ${groups.size} nhóm.${lost.length ? ` Trong ${n} ngày qua điện thoại không có tin của: ${lost.join(", ")}.` : ""}` };
      }
      Object.assign(job, { state: "done", step: null });
      for (const s of mine) if (job.results[s.side].saved && this.onPhoneDone) this.onPhoneDone(actor, job.results[s.side], s.side);
    }).catch(err => {
      this.onLog("Lấy tin cũ từ điện thoại lỗi:", err.message, err.trace ? `(${err.trace})` : "");
      const known = PHONE_ERRORS.find(([re]) => re.test(err.message));
      Object.assign(job, { state: "error", step: null, phone_side: PHONE_SIDE.test(err.message), message: known ? (typeof known[1] === "function" ? known[1](who) : known[1]) : "Chưa lấy được tin cũ từ điện thoại. Thử lại sau ít phút." });
    });
    return this.phoneStatus(sides[0]);
  }
}

module.exports = { ZaloService };
