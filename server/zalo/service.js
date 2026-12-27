const { AppError } = require("../errors");
const { encrypt, decrypt } = require("../security");
const { zaloIdOf, bare } = require("../groups");
const { QrScreen } = require("./screen");
const { readPasted } = require("./pasted");

const KEY = "zalo_session";
/** Các tài khoản Zalo đã nối trước đó, để đổi qua đổi lại không phải quét mã. Mã hóa như phiên đang dùng. Thoát thì nick nằm lại đây, Quên mới xóa hẳn. */
const PAST = "zalo_past", MAX_PAST = 5;
const RETRY_MS = [10e3, 30e3, 60e3, 300e3];
/** Bị đá khỏi Zalo thì giữ phiên cũ thêm chừng này, phòng khi web kia vừa quét nhầm tài khoản và trả lại. */
const GIVE_BACK = 3 * 60e3;
const BUSY = ["connecting", "waiting_qr", "scanned"];

const REASONS = {
  duplicate: "Tài khoản Zalo này vừa được mở trên Zalo Web ở nơi khác nên kết nối bị ngắt. Hãy đóng nơi đó rồi bấm Kết nối lại.",
  kicked: "Zalo đã đăng xuất phiên này. Hãy quét lại mã QR.",
  network: "Mất kết nối tới Zalo, hệ thống đang tự thử lại."
};

const LOGIN_AT = "zalo_login_at";
const NO_NAME = "Tài khoản Zalo";
const PHONE_STEPS = {
  calling: who => `Đang gọi tới ${who}. Mở Zalo này trên điện thoại đang đăng nhập nó.`,
  silent: who => `Chưa thấy ${who} trả lời. Mở đúng Zalo này trên điện thoại và để màn hình sáng, web đang tự gọi lại.`,
  sleeping: who => `Đã thấy điện thoại của ${who}, nhưng Zalo đang chạy ngầm. Mở Zalo lên màn hình để hộp hỏi hiện ra.`,
  confirm: who => `Điện thoại của ${who} đang hỏi. Trong Zalo hiện hộp "Đồng bộ tin nhắn" thì bấm Đồng bộ ngay. Có 3 phút để bấm.`,
  relink: () => "Đường truyền tới Zalo bị kẹt, web đang nối lại rồi tự gọi tiếp. Không cần bấm lại.",
  receiving: () => "Điện thoại đã đồng ý, đang nhận tin..."
};
/** Còn gọi lại được: điện thoại chưa hiện hộp hỏi. */
const UNANSWERED = ["calling", "silent", "sleeping"], LINE_DOWN = /Request timed out|not connected|closed/i;
/** Loại lỗi mà lỗi nằm ở phía điện thoại: trang quản trị hiện thêm cách kiểm tra đúng tài khoản và nút nối Zalo khác. */
const PHONE_SIDE = /did not answer|did not come back|logged out/;
const PHONE_ERRORS = [
  [/rejected/, "Yêu cầu đã bị từ chối trên điện thoại. Bấm thử lại và chọn đồng ý."], [/cancelled/, "Việc đồng bộ đã bị hủy trên điện thoại."],
  [/other web/, "Web kia đang lấy tin cũ từ điện thoại này. Chờ vài phút rồi thử lại."], [/busy/, "Điện thoại đang đồng bộ với một máy khác. Chờ vài phút rồi thử lại."], [/storage/, "Điện thoại sắp hết bộ nhớ nên không đồng bộ được."], [/logged out/, "Zalo trên điện thoại đã đăng xuất. Mở Zalo, đăng nhập lại rồi bấm quét."],
  [/Request timed out/, "Đường truyền tới Zalo bị kẹt, web nối lại chưa được. Chờ khoảng 1 phút rồi bấm lại."],
  [/not confirmed/, "Hết 3 phút mà trên điện thoại chưa bấm Đồng bộ ngay. Mở sẵn Zalo trên điện thoại rồi bấm gọi lại, hộp hỏi sẽ hiện trong Zalo."],
  [/did not answer|did not come back/, who => `Đã gọi nhiều lần nhưng ${who} không trả lời.`],
  [/stopped sending/, "Điện thoại ngừng gửi giữa chừng. Giữ Zalo mở trên màn hình và thử lại, có thể chọn ít ngày hơn."],
  [/not connected|closed/i, "Mất kết nối tới Zalo. Xem khung Zalo ở trang Lấy đơn rồi thử lại."], [/not compatible|libzproto/, "Zalo vừa đổi phiên bản web nên cách lấy tin cũ tạm chưa dùng được. Tin mới vẫn đọc bình thường."]
];

/**
 * Giữ MỘT kết nối Zalo cho cả hệ thống, dùng chung cho hai bên. Chỉ lưu tin của nhóm đang được chọn, tin của nhóm bên nào vào bảng của bên đó.
 * lender: có web kia dùng nhờ kết nối này. line: web này dùng nhờ kết nối của web kia, trừ khi nối một Zalo riêng. Xem shared.js.
 */
class ZaloService {
  constructor({ db, settings, audit, groups, euGroups = null, adapter, secretKey, sleep = ms => new Promise(r => setTimeout(r, ms)), pageDelayMs = 1200, maxPages = 20, retryMs = RETRY_MS, guard = null, onLog = () => {}, onInfo = () => {} }) {
    this.sides = [groups, euGroups].filter(Boolean);
    Object.assign(this, { db, settings, audit, groups, adapter, secretKey, sleep, pageDelayMs, maxPages, retryMs, guard, onLog, onInfo }); this.onTaken = () => {}; this.onHeard = () => {};
    // onKept: vừa lưu một tin mới của nhóm bên nào. onLive: vừa nối hoặc nối lại được Zalo. Phần tự lấy đơn (auto.js) dùng hai chỗ này.
    this.onKept = () => {}; this.onLive = () => {}; this.moved = 0;
    this.lender = null; this.line = null; this.following = false; this.lent = false;
    this.state = "disconnected"; this.message = ""; this.account = null; this.session = null; this.qr = null; this.groupCache = null; this.attempt = 0; this.timer = null; this.epoch = 0;
    this.swap = null; this.loginRun = 0; this.joined = null; this.screen = new QrScreen();
    this.phone = { state: "idle" }; this.onPhoneDone = null; this.kept = 0; this.reader = { state: "unknown" };
  }

  get connected() { return this.state === "connected" && !!this.session; }
  hasSavedSession() { return !!this.settings.getRaw(KEY); }
  get borrowed() { return !!(this.session && this.session.borrowed); }
  get loginAt() { return this.borrowed ? this.line.state.login_at : this.settings.getRaw(LOGIN_AT); }
  /** Báo cho web dùng nhờ mỗi khi tình trạng đổi. Chờ hết lượt để báo một lần với đủ thông tin mới. */
  get state() { return this._state; }
  set state(v) { this._state = v; if (!this.lender || this.telling) return; this.telling = true; setImmediate(() => { this.telling = false; this.lender.tell(); }); }
  /** on: đang dùng nhờ web kia; wait: chờ web kia nối Zalo; own: nối Zalo riêng; lend: đang cho web kia dùng nhờ; null: chỉ có một web. */
  get shared() { return this.lender ? "lend" : !this.line ? null : this.borrowed ? "on" : this.following ? "wait" : "own"; }

  /** Nhóm của bên nào. Không nói rõ thì là bên Đài Loan. */
  _side(side = "dai_loan") { return this.sides.find(g => g.side === side) || this.groups; }
  status({ withQr = false, side } = {}) {
    return { state: this.state, message: this.message, account: this.account, has_saved_session: this.hasSavedSession(), shared: this.shared, login_at: this.loginAt, qr: withQr ? this.qr : null, heard: this.connected && this.session.heard ? { ...this.session.heard, kept: this.kept } : null, has_groups: this.connected && !!this.groupCache, phone_reader: this.reader.state, groups_missing: this._missing(side), groups_moved: this.moved, past: withQr ? this._past().map(({ uid, name, phone_tail }) => ({ uid, name, phone_tail })) : [], swap: this.swap && { state: this.swap.state, message: this.swap.message, qr: withQr ? this.swap.qr : null }, screen: withQr ? this.screen.info() : null };
  }
  /** Nhóm đang dùng mà tài khoản đang nối không tham gia: không bao giờ có tin. null = chưa biết. */
  _missing(side) { return this.connected && this.joined ? this._side(side).active().filter(g => !this.joined.has(bare(zaloIdOf(g)))).map(g => g.name) : null; }
  /** Tình trạng để nói từng nhóm đang thế nào. out: các nhóm tài khoản đang nối không tham gia, null là chưa biết. */
  reach(side) { return { connected: this.connected, auto: this.settings.get("zalo_auto"), out: this.connected && this.joined ? new Set(this._side(side).active().filter(g => !this.joined.has(bare(zaloIdOf(g)))).map(g => g.id)) : null }; }
  get who() { const a = this.account || {}; return `Zalo "${a.name || NO_NAME}"${a.phone_tail ? ` (số cuối ${a.phone_tail})` : ""}`; }

  _save() { if (this.session && !this.borrowed) this.settings.setRaw(KEY, encrypt(this.secretKey, JSON.stringify({ credentials: this.session.currentCredentials(), account: this.account }))); }

  // ---------- Các tài khoản đã dùng ----------
  _past() { const raw = this.settings.getRaw(PAST); if (!raw) return []; try { return JSON.parse(decrypt(this.secretKey, raw)); } catch { return []; } }
  _setPast(list) { if (list.length) this.settings.setRaw(PAST, encrypt(this.secretKey, JSON.stringify(list.slice(0, MAX_PAST)))); else this.settings.removeRaw(PAST); }
  /** Nick đang nối, hoặc nick của phiên đã lưu khi đang mất kết nối, ở dạng cất vào danh sách. */
  _current() {
    let saved = null; if (!this.session) { try { saved = JSON.parse(decrypt(this.secretKey, this.settings.getRaw(KEY))); } catch { return null; } }
    const a = (saved && saved.account) || this.account, credentials = saved ? saved.credentials : this.session.borrowed ? null : this.session.currentCredentials();
    return a && a.uid && credentials ? { uid: String(a.uid), name: a.name, phone_tail: a.phone_tail, credentials } : null;
  }
  /** Nối lại một tài khoản đã dùng, không cần quét mã. Phiên cũ hết hạn thì báo để quét mã. */
  usePast(actor, uid) {
    const one = this._past().find(x => x.uid === String(uid)); if (!one) throw new AppError(404, "Web không còn giữ Zalo này. Hãy quét mã QR.");
    return this._login(actor, `Đang nối lại Zalo "${one.name}"...`, () => this.adapter.restore(one.credentials), `Phiên của Zalo "${one.name}" đã hết hạn hoặc mạng đang chậm. Thử lại, hoặc quét mã QR.`);
  }
  forgetPast(actor, uid) { const list = this._past(), one = list.find(x => x.uid === String(uid)); if (one) { this._setPast(list.filter(x => x !== one)); this.audit.write(actor, "Quên tài khoản Zalo", one.name); } }

  /** Nối bằng phiên đăng nhập người dùng tự chép từ chat.zalo.me, xem pasted.js. Đang chờ quét mã QR thì thôi chờ. */
  usePasted(actor, text) {
    const credentials = readPasted(text), now = this.swap || this; if (now.state === "waiting_qr") this.cancelQr();
    return this._login(actor, "Đang vào Zalo bằng phiên vừa dán...", () => this.adapter.restore(credentials), "Zalo không nhận phiên vừa dán. Mở lại chat.zalo.me trong Firefox xem còn đang đăng nhập không, rồi chép và dán lại.");
  }

  /** Lấy mã QR để nối hoặc đổi tài khoản. */
  startQr(actor) {
    this.screen.start();
    return this._login(actor, "Đang lấy mã QR từ Zalo...", set => this.adapter.loginQr({
      onQr: image => set("waiting_qr", "Mở Zalo có nick cần nối, quét mã QR bằng camera.", image),
      onScanned: name => set("scanned", `${name || "Bạn"} đã quét mã. Hãy bấm Đăng nhập trên điện thoại.`),
      onExpired: () => set("error", "Đã chờ hơn 10 phút mà chưa có ai quét mã. Bấm Lấy mã mới để làm tiếp."),
      onSecond: () => set("error", "Zalo đòi nick này quét thêm một mã nữa để xác minh thiết bị. Web chưa làm được bước đó, tạm thời hãy nối một nick khác."),
      onDeclined: () => set("error", "Bạn đã từ chối đăng nhập trên điện thoại.")
    }), "Không đăng nhập được Zalo. Kiểm tra mạng của máy chủ rồi thử lại.");
  }
  /** Đang nối sẵn một tài khoản thì giữ nguyên nó cho tới khi tài khoản mới đăng nhập xong, bỏ dở giữa chừng không mất gì. begin: trả về phiên Zalo mới. */
  _login(actor, start, begin, failed) {
    const swapping = this.connected, now = swapping ? this.swap : this;
    if (now && BUSY.includes(now.state)) return this.status({ withQr: true });
    if (!swapping) { clearTimeout(this.timer); this.epoch++; this.following = false; if (this.swap) { this.adapter.cancelQr(); this.swap = null; } }
    const run = ++this.loginRun, epoch = this.epoch, mine = () => run === this.loginRun && (swapping || epoch === this.epoch);
    const set = (state, message, qr = null) => { if (!mine()) return; if (swapping) this.swap = { state, message, qr }; else Object.assign(this, { state, message, qr }); };
    set("connecting", start);
    Promise.resolve().then(() => begin(set)).then(async session => {
      if (!mine()) { session.stop(); return; }
      // Một tài khoản Zalo chỉ mở được ở một nơi: nối thêm ở đây là web kia mất kết nối, nên trả lại ngay.
      if (this.guard && this.guard.taken((await session.account()).uid)) { session.stop(); set("error", this.line ? `Zalo này ${this.guard.name} đang nối, web này dùng chung được nên không cần quét. Vài phút nữa mà chưa thấy nối lại thì quét mã ở ${this.guard.name}.` : `Zalo này đang dùng riêng cho ${this.guard.name} nên không nối ở đây. Muốn hai web dùng chung thì vào quản trị ${this.guard.name}, trang Lấy đơn, khung Zalo, bấm Dùng chung Zalo của web chính, rồi quay lại quét.`); this.onTaken(); return; }
      if (!mine()) { session.stop(); return; }
      const old = this.session, was = this._current(); clearTimeout(this.timer); this.swap = null;
      const next = ++this.epoch; if (old) old.stop();
      if (!await this._attach(session, next, actor)) return;
      this.settings.setRaw(LOGIN_AT, new Date().toISOString());
      const me = String(this.account.uid); this._setPast([...(was && was.uid !== me ? [was] : []), ...this._past().filter(x => x.uid !== me && (!was || x.uid !== was.uid))]);
      this.screen.finish(); this.audit.write(actor, old ? "Đổi tài khoản Zalo" : "Kết nối Zalo", this.account.name);
    }).catch(err => {
      if (run !== this.loginRun) return;
      this.onLog("Đăng nhập Zalo lỗi:", err.message);
      const s = swapping ? this.swap : this; if (s && s.state !== "error") set("error", err.status ? err.message : failed);
    });
    return this.status({ withQr: true });
  }

  /** Máy thứ hai hiện mã QR: chỉ thấy mã và việc phải làm, không thấy tên nick hay gì khác. */
  screenView(key) {
    if (this.screen.check(key)) return { state: "connected" };
    const l = this.swap || this; return { state: l.state, qr: l.state === "waiting_qr" ? l.qr : null };
  }

  cancelQr() {
    this.loginRun++; this.adapter.cancelQr(); this.screen.end();
    if (this.swap || this.connected) { this.swap = null; return; }
    this.epoch++; this.state = "disconnected"; this.qr = null; this.message = ""; this.follow();
  }

  /** Web này dùng nhờ Zalo của web kia qua line. Có Zalo riêng đã lưu thì vẫn dùng Zalo riêng. */
  share(line) { this.line = line; line.onState = () => this.follow(); this.follow(); line.open(); }

  /** Không nối Zalo riêng thì đi theo web kia: web kia nối được, rớt mạng hay đổi tài khoản thì web này theo ngay. */
  follow() {
    if (!this.line || this.hasSavedSession() || this.kicked || BUSY.includes(this.state) || (this.session && !this.borrowed)) return;
    const from = this.line.state, name = this.guard ? this.guard.name : "web kia", Name = name[0].toUpperCase() + name.slice(1); this.following = true;
    if (from && from.state === "connected") { if (!this.session || this.session.run !== from.run) this._attach(this.line.borrow(), ++this.epoch).catch(err => this.onLog("Dùng chung Zalo lỗi:", err.message)); return; }
    this.epoch++; Object.assign(this, { session: null, groupCache: null, qr: null, account: (from && from.account) || this.account, state: from && from.state === "error" ? "error" : "disconnected" });
    this.message = !from ? `Đang hỏi ${name} về kết nối Zalo...` : from.state === "error" ? `${Name} đang mất kết nối Zalo. ${from.message}` : BUSY.includes(from.state) ? `${Name} đang nối Zalo, chờ một lát.` : `${Name} chưa nối Zalo. Nối ở ${name} là web này dùng được luôn.`;
  }

  /** Web kia nhờ hỏi Zalo một việc. Điện thoại chỉ gửi tin cũ cho một nơi một lúc nên hai web không cùng xin được. */
  async lend(call, args = [], onStep) {
    const s = this._need(); if (!s[call]) throw new Error(`Bản Zalo này không có lệnh ${call}`);
    if (call !== "phoneHistory") return s[call](...args);
    if (this.lent || this.phone.state === "running") throw new Error("other web is syncing");
    this.lent = true; try { return await this._askPhone(...args, onStep); } finally { this.lent = false; }
  }

  async _attach(session, epoch, actor = null) {
    const before = this.account || {};
    this.session = session; this.qr = null; this.groupCache = null; this.joined = null; this.kept = 0; this.moved = 0;
    const a = await session.account(); if (epoch !== this.epoch) { session.stop(); return false; }
    // Zalo có lúc không trả tên: cùng tài khoản thì giữ tên đã biết, để trang quản trị luôn nói được đang nối Zalo nào.
    const same = before.uid === a.uid; this.account = { ...a, name: a.name || (same && before.name) || NO_NAME, phone_tail: a.phone_tail || (same && before.phone_tail) || null };
    if (!same) { for (const g of this.sides) g.clearErrors(); if (this.phone.state !== "idle") this.phone = { state: "idle" }; }
    if (!session.borrowed) { this._save(); this.following = false; if (this.guard) this.guard.use(a.uid); }
    this.state = "connected"; this.message = ""; this.onInfo(session.borrowed ? "Dùng chung Zalo của web kia, đang nghe tin nhóm" : "Đã kết nối Zalo, đang nghe tin nhóm");
    session.listen({
      onConnected: () => { if (epoch === this.epoch) { this.attempt = 0; this.state = "connected"; this.message = ""; } },
      onMessage: m => { if (epoch !== this.epoch) return; if (this.joined) this.joined.add(bare(m.group_id)); const side = this.receive(m, "truc_tiep"); if (side) { this.kept++; this.onKept(side); } this.onHeard(m); },
      // Đã tích đồng bộ ngay lúc quét QR: lấy luôn tin 3 ngày của các nhóm đang dùng, khỏi hỏi điện thoại lần nữa.
      onSyncOffer: () => { const sides = this.sides.filter(g => g.active().length).map(g => g.side); if (epoch === this.epoch && this.connected && this.phone.state !== "running" && sides.length) { try { this.syncPhone(actor, 3, sides); } catch (err) { this.onLog("Tự lấy tin cũ lỗi:", err.message); } } },
      onClosed: why => { if (epoch === this.epoch) this._closed(why); }
    });
    this.checkReader(epoch); this.checking = this.checkGroups(epoch, !same).then(() => { if (epoch === this.epoch && this.connected) this.onLive(!same); }); return true;
  }

  /** Xem tài khoản đang nối có trong những nhóm nào. Tài khoản mới, hoặc có nhóm không thấy, thì hỏi cả danh sách để nối lại nhóm. */
  async checkGroups(epoch = this.epoch, full = true) {
    if (!this.session) return;
    try {
      if (!full && this.session.joinedIds) { const ids = await this.session.joinedIds(); if (epoch !== this.epoch) return; this.joined = new Set(ids.map(bare)); full = this.sides.some(g => (this._missing(g.side) || []).length || g.active().some(x => !x.global_id)); }
      if (full) { await this.listJoinedGroups({ refresh: true }); if (epoch !== this.epoch) return; }
      const none = this.sides.flatMap(g => this._missing(g.side) || []); if (none.length) this.onInfo(`Tài khoản Zalo đang nối không có trong ${none.length} nhóm đang dùng`);
    } catch (err) { this.onLog("Xem nhóm của tài khoản Zalo lỗi:", err.message); }
  }

  /** Thử bộ giải mã tin cũ ngay khi kết nối. Kết quả ghi vào nhật ký và hiện ở trang Lấy đơn. */
  async checkReader(epoch = this.epoch) {
    if (!this.session || !this.session.checkPhoneSync) return;
    try { const name = await this.session.checkPhoneSync(); if (epoch === this.epoch) { this.reader = { state: "ok" }; this.onInfo("Bộ giải mã tin cũ: dùng được", name); } }
    catch (err) { if (epoch === this.epoch) { this.reader = { state: "error" }; this.onLog("Bộ giải mã tin cũ: hỏng,", err.message); } }
  }

  _closed(why) {
    if (why === "manual") return;
    const h = this.session && this.session.heard; this.onInfo(`Zalo ngắt kết nối (${why}).${h ? ` Đã nghe ${h.group} tin nhóm, giữ ${this.kept} tin của nhóm đang dùng.` : ""}`);
    this.session = null; this.state = "error"; this.message = REASONS[why] || REASONS.network;
    // Vừa bị đá thì giữ lại phiên và dấu thêm ít phút: có thể người dùng vừa quét nhầm tài khoản này cho web kia, web kia trả lại là nối lại được (takeBack).
    if (why === "kicked") { this.kicked = { raw: this.settings.getRaw(KEY), at: Date.now() }; this.settings.removeRaw(KEY); clearTimeout(this.freeing); this.freeing = setTimeout(() => { this.kicked = null; if (this.guard && !this.hasSavedSession()) this.guard.free(); this.follow(); }, GIVE_BACK); if (this.freeing.unref) this.freeing.unref(); return; }
    if (why === "network") this._retryLater();
  }
  _retryLater() {
    clearTimeout(this.timer);
    const wait = this.retryMs[Math.min(this.attempt++, this.retryMs.length - 1)];
    this.timer = setTimeout(() => this.reconnect().catch(() => {}), wait);
    if (this.timer.unref) this.timer.unref();
  }

  /** Web kia báo vừa trả lại tài khoản của web này: nối lại, kể cả khi vừa bị đá ra. */
  takeBack() {
    if (this.connected) return this.status(); if (!this.hasSavedSession() && this.kicked?.raw) this.settings.setRaw(KEY, this.kicked.raw);
    this.kicked = null; return this.reconnect();
  }

  /** Dùng lại phiên đã lưu, khi khởi động hoặc khi rớt mạng. */
  async reconnect() {
    if (this.connected) return this.status();
    const saved = this.settings.getRaw(KEY);
    if (!saved && this.line) { this.follow(); this.line.open(); return this.status(); }
    if (!saved) throw new AppError(409, "Chưa có phiên Zalo nào được lưu. Hãy quét mã QR.");
    clearTimeout(this.timer);
    const epoch = ++this.epoch;
    this.state = "connecting"; this.message = "Đang kết nối lại Zalo...";
    try {
      const data = JSON.parse(decrypt(this.secretKey, saved)); this.account ||= data.account || null;
      const session = await this.adapter.restore(data.credentials);
      if (epoch !== this.epoch) { session.stop(); return this.status(); }
      await this._attach(session, epoch);
    } catch (err) {
      if (epoch !== this.epoch) return this.status();
      this.onLog("Kết nối lại Zalo lỗi:", err.message);
      this.state = "error"; this.session = null; this.message = "Chưa kết nối lại được Zalo, hệ thống sẽ tự thử lại. Nếu kéo dài, hãy quét lại mã QR.";
      this._retryLater();
    }
    return this.status();
  }

  /** Thoát nick đang nối. Nick nằm lại trong danh sách đã dùng để vào lại khỏi quét mã; forget thì xóa hẳn phiên. */
  disconnect(actor, { forget = false } = {}) {
    if (this.borrowed) throw new AppError(409, `Zalo này nối ở ${this.guard ? this.guard.name : "web kia"}. Muốn ngắt thì vào trang quản trị của web đó.`, "SHARED_ZALO");
    this.epoch++; this.loginRun++; clearTimeout(this.timer); this.screen.end(); if (this.swap) { this.adapter.cancelQr(); this.swap = null; }
    const name = this.account ? this.account.name : "", last = this._current(); if (last) this._setPast([...(forget ? [] : [last]), ...this._past().filter(x => x.uid !== last.uid)]);
    if (this.session) this.session.stop();
    Object.assign(this, { session: null, account: null, state: "disconnected", message: "", qr: null, groupCache: null });
    this.settings.removeRaw(KEY); this.kicked = null; if (this.guard) this.guard.free();
    if (actor) this.audit.write(actor, forget ? "Thoát và quên Zalo" : "Ngắt kết nối Zalo", name); this.follow();
  }
  shutdown() { this.epoch++; clearTimeout(this.timer); clearTimeout(this.freeing); if (this.session) { this._save(); this.session.stop(); } }

  _need() { if (!this.connected) throw new AppError(409, "Chưa nối Zalo. Super Admin vào trang Lấy đơn, khung Zalo để nối.", "ZALO_NOT_CONNECTED"); return this.session; }

  async listJoinedGroups({ refresh = false } = {}) {
    const s = this._need();
    if (!this.groupCache || refresh || Date.now() - this.groupCache.at > 5 * 60e3) this.groupCache = { at: Date.now(), list: await s.listGroups() };
    const list = this.groupCache.list; this.joined = new Set(list.map(g => bare(g.id)));
    let n = 0; for (const g of this.sides) n += g.relink(list); if (n) { this.moved = n; this.onInfo(`Đã nối lại ${n} nhóm theo tài khoản Zalo đang dùng`); }
    return list;
  }

  /** Nhóm mà tài khoản đang nối không thấy, kèm nhóm trùng tên để nối lại. Chỉ biết sau khi đã hỏi Zalo cả danh sách. */
  lostGroups(side) { return this.connected && this.groupCache ? this._side(side).lost(this.groupCache.list) : []; }

  /** Lưu tin nếu và chỉ nếu nhóm đang được dùng. Tin nhóm khác bị bỏ ngay, không ghi lại gì. Trả về bên vừa có tin mới, chuỗi rỗng là không lưu gì. */
  receive(m, via) {
    let own = null; const g = this.sides.find(x => (own = x.byZalo(m.group_id)) && own.status === "active"); if (!g) return "";
    const f = { file_url: m.file ? m.file.url : "", file_name: m.file ? m.file.name : "", file_size: m.file ? m.file.size : null };
    const row = { group_id: own.id, msg_id: m.msg_id, ts: m.ts, sender_uid: m.sender_uid, sender_name: m.sender_name, kind: m.kind, text: m.text, received_at: new Date().toISOString(), ...f }, cols = Object.keys(row);
    return this.db.run(`INSERT OR IGNORE INTO ${g.T.messages} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, ...Object.values(row)).changes > 0 && via ? g.side : "";
  }

  /** Tin thiếu tên người đăng thì hỏi lại Zalo, để mục Nguồn lấy đơn có tên cán bộ. Lỗi thì bỏ qua, không làm hỏng lần quét. */
  async fillNames(groupId, side) {
    const table = this._side(side).T.messages, uids = this.db.all(`SELECT DISTINCT sender_uid FROM ${table} WHERE group_id=? AND sender_name='' AND sender_uid<>'' AND processed_at IS NULL LIMIT 500`, groupId).map(r => r.sender_uid);
    if (!uids.length || !this.connected) return;
    try { for (const [uid, name] of await this.session.memberNames(uids)) if (name) this.db.run(`UPDATE ${table} SET sender_name=? WHERE group_id=? AND sender_uid=? AND sender_name=''`, name, groupId, uid); }
    catch (err) { this.onLog("Hỏi tên người đăng lỗi:", err.message); }
  }

  /** Bên không tham gia lần này chỉ biết điện thoại đang bận, không thấy tên nhóm hay kết quả của bên kia. */
  phoneStatus(side = "dai_loan") {
    const { sides = [side], results = {}, ...p } = this.phone;
    if (!sides.includes(side)) return p.state === "running" ? { state: "running", other_side: true, text: "Điện thoại đang gửi tin cũ cho phần việc khác. Chờ vài phút rồi thử lại." } : { state: "idle", text: "" };
    const mine = results[side] || {}; return { ...p, ...mine, text: p.step ? PHONE_STEPS[p.step](this.who) : mine.message || p.message || "" };
  }

  /** Tải tệp trong tin nhóm. Phiên Zalo nào không tải được tệp thì báo như lỗi tải. */
  async download(url, max) { const s = this._need(); if (!s.download) throw new Error("Bản Zalo này chưa tải được tệp"); return s.download(url, max); }

  /** Đường truyền kẹt đúng lúc gọi thì nối lại rồi gọi tiếp một lần, để người đang cầm điện thoại chờ khỏi phải bấm lại từ đầu. */
  async _askPhone(ids, from, onStep) {
    const s = this._need(); try { return await s.phoneHistory(ids, from, onStep); }
    catch (err) {
      if (s.borrowed || !LINE_DOWN.test(err.message)) throw err; onStep("relink"); const uid = this.account && this.account.uid;
      for (let i = 0, again = false; i < 40; i++) {
        await this.sleep(1000); if (this.connected && (i > 1 || this.session !== s) && (!this.session.ready || this.session.ready())) break;
        if (!again && this.state === "error" && this.hasSavedSession()) { again = true; this.reconnect().catch(() => {}); }
      }
      if (!this.connected || !this.account || this.account.uid !== uid) throw err; onStep("calling"); return this.session.phoneHistory(ids, from, onStep);
    }
  }

  /** Người dùng vừa mở Zalo trên điện thoại: gọi lại ngay. opening: vừa bấm nút mở Zalo ngay trên máy này, chờ Zalo hiện lên rồi mới gọi. */
  callAgain(side = "dai_loan", { opening = false } = {}) {
    const job = this.phone, kick = () => { if (this.phone === job && job.state === "running" && UNANSWERED.includes(job.step) && this.session && this.session.recall) Promise.resolve(this.session.recall()).catch(() => {}); };
    if (job.state === "running" && (job.sides || []).includes(side)) { if (opening) setTimeout(kick, 2000).unref(); else kick(); }
    return this.phoneStatus(side);
  }

  /**
   * Zalo chỉ trả tin nhóm kể từ lúc máy này đăng nhập. Tin cũ hơn chỉ còn trên điện thoại, nên phải xin điện thoại gửi sang.
   * Trả về ngay, việc nhận chạy nền; xong thì gọi onPhoneDone để quét luôn.
   */
  syncPhone(actor, days, sides = ["dai_loan"]) {
    const n = Number(days); if (!Number.isInteger(n) || n < 1 || n > 14) throw new AppError(400, "Số ngày lấy tin cũ phải từ 1 đến 14.");
    if (this.phone.state === "running") throw new AppError(409, "Đang lấy tin cũ từ điện thoại rồi.");
    if (this.lent) throw new AppError(409, "Web kia đang lấy tin cũ từ điện thoại này. Chờ vài phút rồi thử lại.");
    this._need(); const mine = sides.map(x => this._side(x)), active = mine.flatMap(g => g.active());
    if (!active.length) throw new AppError(409, "Chưa có nhóm Zalo nào đang dùng. Hãy thêm nhóm trước.", "NO_GROUPS");
    const from = Date.now() - n * 86400e3, job = this.phone = { state: "running", step: "calling", days: n, sides, results: {}, started_at: new Date().toISOString() };
    if (actor) for (const g of mine) this.audit.write(actor, "Lấy tin cũ từ điện thoại", `${n} ngày, ${g.active().length} nhóm`, null, null, g.side);
    this.phonePromise = this._askPhone(active.map(zaloIdOf), from, step => { if (this.phone === job) job.step = step; }).then(r => {
      this.onInfo("Lấy tin cũ từ điện thoại xong:", r.info || `${r.messages.length} tin`);
      for (const side of mine) {
        let saved = 0; const groups = new Set(), own = side.active();
        for (const m of r.messages) if (m.ts >= from && own.some(g => bare(zaloIdOf(g)) === bare(m.group_id))) { groups.add(m.group_id); if (this.receive(m, "dien_thoai")) saved++; }
        const lost = own.filter(g => !r.groups_found.includes(zaloIdOf(g))).map(g => g.name);
        job.results[side.side] = { saved, groups: groups.size, message: `Đã lấy ${saved} tin mới từ ${groups.size} nhóm.${lost.length ? ` Trong ${n} ngày qua điện thoại không có tin của: ${lost.join(", ")}.` : ""}` };
      }
      Object.assign(job, { state: "done", step: null });
      for (const side of mine) if (job.results[side.side].saved && this.onPhoneDone) this.onPhoneDone(actor, job.results[side.side], side.side);
    }).catch(err => {
      this.onLog("Lấy tin cũ từ điện thoại lỗi:", err.message, err.trace ? `(${err.trace})` : "");
      const known = PHONE_ERRORS.find(([re]) => re.test(err.message));
      Object.assign(job, { state: "error", step: null, phone_side: PHONE_SIDE.test(err.message), message: known ? (typeof known[1] === "function" ? known[1](this.who) : known[1]) : "Chưa lấy được tin cũ từ điện thoại. Thử lại sau ít phút." });
    });
    return this.phoneStatus();
  }

  /** Đọc lùi tin cũ của một nhóm tới mốc sinceTs. Trả về số tin mới lưu và lý do dừng. */
  async fetchHistory(g, sinceTs, { onPage = () => {}, cancelled = () => false } = {}) {
    let cursor = null, read = 0, saved = 0, oldest = null, raw = 0;
    for (let page = 0; page < this.maxPages; page++) {
      if (cancelled()) return { read, saved, raw, stop: "cancelled", oldest };
      const r = await this._need().fetchPage(zaloIdOf(g), cursor);
      let reached = false; raw += r.raw ?? r.messages.length;
      for (const m of r.messages) {
        if (m.ts < sinceTs) { reached = true; continue; }
        read++; oldest = oldest === null ? m.ts : Math.min(oldest, m.ts);
        if (this.receive(m, "lich_su")) saved++;
      }
      onPage(read);
      if (reached || !r.next) return { read, saved, raw, stop: "done", oldest };
      cursor = r.next;
      await this.sleep(this.pageDelayMs);
    }
    return { read, saved, raw, stop: "limit", oldest };
  }
}

module.exports = { ZaloService };
