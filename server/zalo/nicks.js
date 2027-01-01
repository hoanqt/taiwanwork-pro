/**
 * Các tài khoản (nick) Zalo web đang giữ, nhiều nick chạy cùng lúc (chủ dự án yêu cầu ngày 27/12/2026). Mỗi nick một kết nối riêng: nick này rớt, bị khóa
 * hay bị loại bỏ thì các nick khác không bị đụng tới. Ở đây chỉ lo đăng nhập và giữ kết nối; nhóm nào do nick nào đọc là việc của service.js.
 *
 * Danh sách nằm ở một nơi duy nhất là web chính, vì một nick mở ở hai nơi thì Zalo cắt kết nối. Web hai tab xem và quản lý đúng danh sách này qua shared.js.
 * Phiên đăng nhập là chìa khóa vào nick: lưu có mã hóa, không ra khỏi tệp này trừ lúc giao cho web chính giữ hộ, không vào nhật ký hay câu báo lỗi.
 */
const crypto = require("crypto");
const { AppError } = require("../errors");
const { encrypt, decrypt } = require("../security");
const { QrScreen } = require("./screen");
const { readPasted } = require("./pasted");

/** OLD, OLD_PAST là chỗ lưu của bản chỉ có một nick. OLD vẫn được ghi (nick đang chạy đầu tiên) để quay về bản đó thì khỏi quét lại mã. */
const KEY = "zalo_nicks", OLD = "zalo_session", OLD_PAST = "zalo_past", OLD_AT = "zalo_login_at", MAX_NICKS = 10, TURN_MS = 3 * 60e3;
const RETRY_MS = [10e3, 30e3, 60e3, 300e3], GAP_MS = 3000, SHOW_DONE = 5 * 60e3;
const BUSY = ["connecting", "waiting_qr", "scanned"], NO_NAME = "Tài khoản Zalo";
/** Chỉ những lệnh đọc này được gọi từ ngoài, kể cả từ web kia. */
const CALLS = ["joinedIds", "listGroups", "fetchPage", "memberNames", "checkPhoneSync", "phoneHistory", "recall"];
const LINE_DOWN = /Request timed out|not connected|closed/i;

const REASONS = {
  duplicate: "Nick này vừa được mở trên Zalo Web ở nơi khác nên kết nối bị ngắt. Đóng nơi đó rồi bấm Nối lại.",
  kicked: "Zalo đã đăng xuất nick này khỏi web. Quét lại mã QR để dùng tiếp.",
  network: "Mất kết nối tới Zalo, web đang tự nối lại."
};
/** Mã của nick dùng trong web: luôn như nhau với cùng một tài khoản, loại bỏ rồi thêm lại vẫn nhận ra các nhóm cũ, và không lộ mã tài khoản Zalo. */
const idOf = uid => crypto.createHash("sha256").update(`taiwanwork:${uid}`).digest("hex").slice(0, 12);
const SAVED = ["id", "uid", "name", "phone_tail", "credentials", "locked", "expired", "login_at", "added_by", "added_at"];

class NickHub {
  constructor({ settings, adapter, secretKey, sleep = ms => new Promise(r => setTimeout(r, ms)), retryMs = RETRY_MS, gapMs = GAP_MS, onLog = () => {}, onInfo = () => {} }) {
    Object.assign(this, { settings, adapter, secretKey, sleep, retryMs, gapMs, onLog, onInfo, ears: [], adding: null, runs: 0, closed: false, screen: new QrScreen() });
    this.list = this._load();
  }
  /** Biết danh sách rồi. Bản dùng nhờ của web hai tab thì phải hỏi web chính trước. */
  get ready() { return true; }
  /** ear: { change(), heard(nick, tin), offer(nick), acted(việc) }, thiếu cái nào cũng được. */
  listen(ear) { this.ears.push(ear); }
  _emit(name, ...a) { for (const e of this.ears) if (e[name]) try { e[name](...a); } catch (err) { this.onLog("Báo tình trạng Zalo lỗi:", err.message); } }

  // ---------- Danh sách và chỗ lưu ----------
  _blank(row) { return { name: NO_NAME, phone_tail: null, locked: false, expired: false, login_at: null, added_by: "", added_at: null, ...row, uid: String(row.uid), id: idOf(row.uid), live: "off", message: "", session: null, epoch: 0, run: 0, attempt: 0, timer: null, phone: false }; }
  _load() {
    const read = k => { const raw = this.settings.getRaw(k); if (!raw) return null; try { return JSON.parse(decrypt(this.secretKey, raw)); } catch { return null; } };
    const saved = read(KEY), list = (Array.isArray(saved) ? saved : []).filter(n => n && n.uid && n.credentials).map(n => this._blank(n)), old = read(OLD), past = read(OLD_PAST), had = list.length; let took = false;
    // Lần đầu lên bản nhiều nick, hoặc vừa quay về bản cũ rồi lên lại: nick đang chạy và các nick đã nhớ ở bản cũ đi tiếp, không phải quét lại mã.
    const a = old && old.credentials && old.account; if (a && a.uid) { const n = list.find(x => x.uid === String(a.uid)); if (n) n.credentials = old.credentials; else { list.unshift(this._blank({ uid: a.uid, name: a.name || NO_NAME, phone_tail: a.phone_tail || null, credentials: old.credentials, login_at: this.settings.getRaw(OLD_AT) })); took = true; } }
    for (const p of Array.isArray(past) ? past : []) if (p && p.uid && p.credentials && !list.some(x => x.uid === String(p.uid))) { list.push(this._blank({ ...p, locked: true })); took = true; }
    if (took || (had && past)) setImmediate(() => { if (!this.closed) this._save(); }); return list;
  }
  _save() {
    const put = (k, v) => (v ? this.settings.setRaw(k, encrypt(this.secretKey, JSON.stringify(v))) : this.settings.removeRaw(k)), first = this.list.find(n => !n.locked && !n.expired);
    put(KEY, this.list.length ? this.list.map(n => Object.fromEntries(SAVED.map(k => [k, n[k]]))) : null);
    put(OLD, first ? { credentials: first.credentials, account: { uid: first.uid, name: first.name, phone_tail: first.phone_tail } } : null); this.settings.removeRaw(OLD_PAST);
  }
  /** Phiên Zalo tự đổi theo thời gian, phải lưu bản mới nhất thì lần sau mở web mới vào lại được. */
  _keep(n) { if (n.session) n.credentials = n.session.currentCredentials(); }
  _find(id) { const n = this.list.find(x => x.id === String(id)); if (!n) throw new AppError(404, "Không còn nick Zalo này. Hãy tải lại trang."); return n; }
  /** Tên để ghi nhật ký máy: nhật ký có thể gửi ra ngoài nên không ghi tên nick. */
  _no(n) { return `nick số ${this.list.indexOf(n) + 1}`; }
  _state(n) { return n.locked ? "locked" : n.expired ? "expired" : n.live; }

  /** Những gì trang quản trị và web kia được biết về từng nick. state: connected, connecting, error, expired (phải quét lại mã), locked, off (chưa tới lượt nối). stuck: phải có người xử lý, web không tự nối lại. */
  nicks() { return this.list.map(n => ({ id: n.id, name: n.name, phone_tail: n.phone_tail, state: this._state(n), message: n.expired && !n.locked ? REASONS.kicked : n.locked ? "" : n.message, stuck: !n.locked && (n.expired || (n.live === "error" && n.message === REASONS.duplicate)), run: n.run, login_at: n.login_at, added_by: n.added_by, added_at: n.added_at })); }
  /** Lượt thêm nick đang dở và số hiện mã. by: ai đang thêm, để service.js chỉ đưa cho đúng người, xem _turn ở đó. */
  view() {
    if (this.adding && this.adding.state === "done" && Date.now() - this.adding.at > SHOW_DONE) this.adding = null; const a = this.adding;
    return { adding: a && { state: a.state, message: a.message, qr: a.state === "waiting_qr" ? a.qr : null, nick: a.nick || null, by: a.by ? { id: a.by.id, web: a.by.web, only: !!a.by.only } : null }, screen: this.screen.info() };
  }
  get usable() { return this.list.some(n => !n.locked && !n.expired); }

  // ---------- Giữ kết nối ----------
  /** Mở web: nối lần lượt từng nick, cách nhau vài giây để Zalo không thấy nhiều nick cùng vào một lúc từ một chỗ. */
  async start() { let any = false; for (const n of [...this.list]) if (!n.locked && !n.expired && n.live === "off") { if (any) await this.sleep(this.gapMs); if (this.closed) return; any = true; await this._connect(n); } }
  stop() { this.closed = true; if (this.adding) this.adapter.cancelQr(); for (const n of this.list) { clearTimeout(n.timer); n.epoch++; if (n.session) { this._keep(n); } } if (this.list.length) this._save(); for (const n of this.list) if (n.session) { n.session.stop(); n.session = null; } }

  _set(n, live, message = "") { n.live = live; n.message = message; this._emit("change"); }
  async _connect(n) {
    if (this.closed || n.locked || !this.list.includes(n) || ["connected", "connecting"].includes(n.live)) return;
    clearTimeout(n.timer); const epoch = ++n.epoch; this._set(n, "connecting", "Đang nối lại Zalo...");
    try {
      const session = await this.adapter.restore(n.credentials); if (epoch !== n.epoch) return session.stop();
      const a = await session.account(); if (epoch !== n.epoch) return session.stop(); this._attach(n, session, a);
    } catch (err) {
      if (epoch !== n.epoch) return; this.onLog(`Kết nối lại Zalo lỗi, ${this._no(n)}:`, err.message);
      this._set(n, "error", "Chưa nối lại được, web tự thử tiếp. Nếu kéo dài thì quét lại mã QR."); this._later(n);
    }
  }
  _later(n) { clearTimeout(n.timer); n.timer = setTimeout(() => this._connect(n), this.retryMs[Math.min(n.attempt++, this.retryMs.length - 1)]); if (n.timer.unref) n.timer.unref(); }

  /** Zalo có lúc không trả tên, nên tên đã biết thì giữ lại. */
  _attach(n, session, a, by = null) {
    const epoch = ++n.epoch, mine = () => epoch === n.epoch; Object.assign(n, { session, name: a.name || n.name, phone_tail: a.phone_tail || n.phone_tail || null, run: ++this.runs, expired: false, phone: false });
    this._keep(n); this._save(); this.onInfo(`Đã nối Zalo, ${this._no(n)}, đang nghe tin nhóm`);
    session.listen({
      onConnected: () => { if (mine()) n.attempt = 0; },
      onMessage: m => { if (mine()) this._emit("heard", n.id, m); },
      onSyncOffer: () => { if (mine()) this._emit("offer", n.id, by); },
      onClosed: why => { if (mine()) this._closed(n, why); }
    });
    if (mine()) this._set(n, "connected");
  }
  _closed(n, why) {
    if (why === "manual") return; const h = n.session && n.session.heard; this.onInfo(`Zalo ngắt kết nối (${why}), ${this._no(n)}.${h ? ` Đã nghe ${h.group} tin nhóm.` : ""}`);
    this._keep(n); const old = n.session; n.epoch++; n.session = null; if (old) old.stop();
    if (why === "kicked") { n.expired = true; this._save(); return this._set(n, "off"); }
    this._set(n, "error", REASONS[why] || REASONS.network); if (why !== "duplicate") this._later(n);
  }
  _cut(n) { clearTimeout(n.timer); this._keep(n); n.epoch++; const s = n.session; Object.assign(n, { session: null, live: "off", message: "", attempt: 0 }); if (s) s.stop(); }

  // ---------- Thêm và quản lý nick ----------
  /**
   * by: { id, name, web } người đang làm. Mọi việc đều báo lại cho hai web để mỗi nơi tự ghi nhật ký. Trả về { name } của nick.
   * by.only: cán bộ tự nối nick của mình (web hai tab, xem owners.js): chỉ nối lại được các nick có mã trong only, và chỉ thêm nick mới khi by.fresh.
   */
  async manage(what, args = {}, by = null) {
    const DO = { qr: () => this._qr(by), cancel: () => { if (!by || !by.only || this._starter(by)) this._cancel(); }, screen: () => { if (this.adding && !this._clash(by)) this.screen.renew(); }, pasted: () => this._pasted(args.session, by), lock: () => this._lock(args.id), unlock: () => this._unlock(args.id), reconnect: () => this._again(args.id), remove: () => this._remove(args.id) };
    if (!Object.hasOwn(DO, what)) throw new Error(`Không có lệnh ${what}`);
    const n = DO[what](); if (["lock", "unlock", "remove"].includes(what)) this._emit("acted", { what, id: n.id, name: n.name, by }); return n ? { name: n.name } : null;
  }
  _lock(id) { const n = this._find(id); if (!n.locked) { this._cut(n); n.locked = true; this._save(); this._emit("change"); } return n; }
  _unlock(id) { const n = this._find(id); if (n.locked) { n.locked = false; this._save(); this._emit("change"); if (!n.expired) this._connect(n); } return n; }
  _again(id) { const n = this._find(id); if (n.locked) throw new AppError(409, "Nick này đang khóa. Bấm Mở lại."); n.expired = false; this._connect(n); return n; }
  _remove(id) { const n = this._find(id); this._cut(n); this.list = this.list.filter(x => x !== n); n.credentials = null; this._save(); this._emit("change"); return n; }

  _starter(by) { const b = this.adding && this.adding.by; return !!b && !!by && b.id === by.id && b.web === by.web; }
  /** Đang có lượt thêm nick dở của người khác, mà một trong hai bên là cán bộ tự nối nick của mình: không ai được thấy hay dùng nhờ mã QR của ai. */
  _clash(by) { const b = this.adding && this.adding.by; return !!this.adding && BUSY.includes(this.adding.state) && !this._starter(by) && !!((by && by.only) || (b && b.only)); }
  _alone(by) { if (this._clash(by)) throw new AppError(409, "Đang có người khác nối nick Zalo. Chờ tối đa 3 phút rồi bấm lại.", "NICK_BUSY"); }
  /** Người khác lấy mã QR rồi bỏ đó quá 3 phút không quét: nhường lượt cho người đang cần, vì mỗi lúc chỉ một người nối được và ai cũng có thể tự nối nick. Mã của người trước bị hủy, không ai xem được. */
  _yield(by) { const a = this.adding; if (a && a.state === "waiting_qr" && Date.now() - a.since > TURN_MS && this._clash(by)) this._cancel(); }

  /** Mã QR để thêm một nick, hoặc quét lại cho nick đã có. Các nick đang chạy không bị đụng tới. */
  _qr(by) {
    this._yield(by); this._alone(by); if (this.adding && BUSY.includes(this.adding.state)) return; this.screen.start();
    this._add(by, "Đang lấy mã QR từ Zalo...", set => this.adapter.loginQr({
      onQr: image => set("waiting_qr", "Mở Zalo có nick cần thêm, quét mã QR bằng camera.", image),
      onScanned: name => set("scanned", `${name || "Bạn"} đã quét mã. Hãy bấm Đăng nhập trên điện thoại.`),
      onExpired: () => set("error", "Đã chờ hơn 10 phút mà chưa có ai quét mã. Bấm Lấy mã mới để làm tiếp."),
      onSecond: () => set("error", "Zalo đòi nick này quét thêm một mã nữa để xác minh thiết bị. Web chưa làm được bước đó, tạm thời hãy thêm một nick khác."),
      onDeclined: () => set("error", "Bạn đã từ chối đăng nhập trên điện thoại.")
    }), "Không đăng nhập được Zalo. Kiểm tra mạng của máy giữ web rồi thử lại.");
  }
  /** Phiên người dùng tự chép từ chat.zalo.me, xem pasted.js. Đang chờ quét mã QR thì thôi chờ. */
  _pasted(text, by) {
    this._alone(by); const credentials = readPasted(text); if (this.adding && this.adding.state === "waiting_qr") this._cancel(); if (this.adding && BUSY.includes(this.adding.state)) return;
    this._add(by, "Đang vào Zalo bằng phiên vừa dán...", () => this.adapter.restore(credentials), "Zalo không nhận phiên vừa dán. Mở lại chat.zalo.me trong Firefox xem còn đang đăng nhập không, rồi chép và dán lại.");
  }
  _cancel() { this.adding = null; this.adapter.cancelQr(); this.screen.end(); }
  _add(by, start, begin, failed) {
    const job = this.adding = { state: "connecting", message: start, qr: null, by, since: Date.now() }, mine = () => this.adding === job && !this.closed, set = (state, message, qr = null) => { if (mine()) Object.assign(job, { state, message, qr }); };
    Promise.resolve().then(() => begin(set)).then(async session => {
      const a = mine() ? await session.account() : null; if (!mine()) return session.stop();
      const uid = String(a.uid); let n = this.list.find(x => x.uid === uid); const again = !!n, now = new Date().toISOString();
      if (by && by.only && (n ? !by.only.includes(n.id) : !by.fresh)) { session.stop(); return set("error", n ? "Nick này đã có trong web và không phải nick của anh/chị. Nhờ Super Admin xem lại." : "Mỗi người nối một nick, mà anh/chị đã có một nick khác trong web. Loại bỏ nick cũ rồi nối nick này."); }
      if (!n && this.list.length >= MAX_NICKS) { session.stop(); return set("error", `Web đã giữ đủ ${MAX_NICKS} nick. Loại bỏ một nick không dùng nữa rồi thêm lại.`); }
      if (n) this._cut(n); else this.list.push(n = this._blank({ uid, added_by: (by && by.name) || "", added_at: now }));
      n.locked = false; n.login_at = now; this._attach(n, session, a, by); Object.assign(job, { state: "done", message: again ? "Nick này đã có trong web, vừa nối lại xong." : "Đã thêm nick.", qr: null, nick: { id: n.id, name: n.name, phone_tail: n.phone_tail, again }, at: Date.now() });
      this.screen.finish(); this._emit("acted", { what: again ? "again" : "add", id: n.id, name: n.name, by });
    }).catch(err => { if (!mine()) return; this.onLog("Đăng nhập Zalo lỗi:", err.message); if (job.state !== "error") set("error", err.status ? err.message : failed); });
  }

  /** Máy thứ hai hiện mã QR (trang /ma): đổi số lấy khóa xem, rồi chỉ thấy mã và việc phải làm, không thấy tên nick hay gì khác. */
  async enter(code) { return this.screen.enter(code); }
  async look(key) { if (this.screen.check(key)) return { state: "connected" }; const a = this.adding || { state: "off" }; return { state: a.state, qr: a.state === "waiting_qr" ? a.qr : null }; }

  /** Web hai tab từng nối nick riêng thì giao lại cho web chính giữ, vì từ nay mọi nick nằm chung một danh sách. */
  hand() { return this.list.map(n => Object.fromEntries(SAVED.map(k => [k, n[k]]))); }
  forgetAll() { this.list = []; this._save(); }
  adopt(rows) { let n = 0; for (const r of rows || []) if (r && r.uid && r.credentials && !this.list.some(x => x.uid === String(r.uid)) && this.list.length < MAX_NICKS) { const x = this._blank(r); this.list.push(x); n++; } if (n) { this._save(); this._emit("change"); this.start().catch(() => {}); } return n; }

  // ---------- Hỏi Zalo qua một nick ----------
  _session(id) { const n = this.list.find(x => x.id === id); if (!n || !n.session || n.live !== "connected") throw new AppError(409, "Nick Zalo này đang không kết nối.", "ZALO_NOT_CONNECTED"); return n; }
  async call(id, name, args = [], onStep = () => {}) {
    if (!CALLS.includes(name)) throw new Error(`Không có lệnh ${name}`); const n = this._session(id); if (name !== "phoneHistory") { if (!n.session[name]) throw new Error(`Bản Zalo này không có lệnh ${name}`); return n.session[name](...args); }
    // Điện thoại chỉ gửi tin cũ cho một nơi một lúc nên hai web không cùng xin qua một nick được.
    if (n.phone) throw new Error("other web is syncing"); n.phone = true; try { return await this._phone(n, args, onStep); } finally { n.phone = false; }
  }
  phoneBusy(id) { const n = this.list.find(x => x.id === id); return !!n && n.phone; }
  /** Đường truyền kẹt đúng lúc gọi thì nối lại rồi gọi tiếp một lần, để người đang cầm điện thoại chờ khỏi phải bấm lại từ đầu. */
  async _phone(n, args, onStep) {
    const s = n.session; try { return await s.phoneHistory(...args, onStep); }
    catch (err) {
      if (!LINE_DOWN.test(err.message)) throw err; onStep("relink");
      for (let i = 0, again = false; i < 40; i++) {
        await this.sleep(1000); if (n.live === "connected" && n.session && (i > 1 || n.session !== s) && (!n.session.ready || n.session.ready())) break;
        if (!again && n.live === "error" && !n.locked && !n.expired) { again = true; this._connect(n); }
      }
      if (n.live !== "connected" || !n.session) throw err; n.phone = true; onStep("calling"); return n.session.phoneHistory(...args, onStep);
    }
  }
  /** Tệp nằm ở kho của Zalo, tải bằng nick nào cũng được. */
  async download(url, max) { const n = this.list.find(x => x.live === "connected" && x.session); if (!n) throw new AppError(409, "Chưa nối Zalo.", "ZALO_NOT_CONNECTED"); if (!n.session.download) throw new Error("Bản Zalo này chưa tải được tệp"); return n.session.download(url, max); }
}

module.exports = { NickHub, idOf, MAX_NICKS, CALLS, KEYS: [KEY, OLD, OLD_PAST] };
