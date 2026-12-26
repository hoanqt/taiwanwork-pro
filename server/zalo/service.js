const { AppError } = require("../errors");
const { encrypt, decrypt } = require("../security");

const KEY = "zalo_session";
const RETRY_MS = [10e3, 30e3, 60e3, 300e3];

const REASONS = {
  duplicate: "Tài khoản Zalo này vừa được mở trên Zalo Web ở nơi khác nên kết nối bị ngắt. Hãy đóng nơi đó rồi bấm Kết nối lại.",
  kicked: "Zalo đã đăng xuất phiên này. Hãy quét lại mã QR.",
  network: "Mất kết nối tới Zalo, hệ thống đang tự thử lại."
};

const LOGIN_AT = "zalo_login_at";
const PHONE_STEPS = {
  calling: "Đang gọi tới điện thoại đang đăng nhập Zalo...",
  sleeping: "Điện thoại chưa mở Zalo. Mở ứng dụng Zalo trên điện thoại lên giúp tôi.",
  confirm: "Điện thoại đang hỏi. Mở Zalo trên điện thoại, hiện hộp \"Đồng bộ tin nhắn\" thì bấm Đồng bộ ngay. Có 3 phút để bấm.",
  receiving: "Điện thoại đã đồng ý, đang nhận tin..."
};
const PHONE_ERRORS = [
  [/rejected/, "Yêu cầu đã bị từ chối trên điện thoại. Bấm thử lại và chọn đồng ý."], [/cancelled/, "Việc đồng bộ đã bị hủy trên điện thoại."],
  [/busy/, "Điện thoại đang đồng bộ với một máy khác. Chờ vài phút rồi thử lại."], [/storage/, "Điện thoại sắp hết bộ nhớ nên không đồng bộ được."], [/logged out/, "Điện thoại đã đăng xuất Zalo."],
  [/Request timed out/, "Đường truyền tới Zalo bị kẹt, web đang tự nối lại. Chờ khoảng 1 phút rồi bấm quét lại."],
  [/not confirmed/, "Hết 3 phút mà trên điện thoại chưa bấm Đồng bộ ngay. Mở sẵn Zalo trên điện thoại rồi bấm quét lại, hộp hỏi sẽ hiện trong Zalo."],
  [/did not answer|did not come back/, "Điện thoại không trả lời. Mở sẵn ứng dụng Zalo trên điện thoại, để màn hình sáng, rồi thử lại."],
  [/stopped sending/, "Điện thoại ngừng gửi giữa chừng. Giữ Zalo mở trên màn hình và thử lại, có thể chọn ít ngày hơn."],
  [/not connected|closed/i, "Mất kết nối tới Zalo. Vào mục Kết nối Zalo kiểm tra rồi thử lại."], [/not compatible|libzproto/, "Zalo vừa đổi phiên bản web nên cách lấy tin cũ tạm chưa dùng được. Tin mới vẫn đọc bình thường."]
];

/** Giữ MỘT kết nối Zalo cho cả hệ thống. Chỉ lưu tin của nhóm đang được chọn. */
class ZaloService {
  constructor({ db, settings, audit, groups, adapter, secretKey, sleep = ms => new Promise(r => setTimeout(r, ms)), pageDelayMs = 1200, maxPages = 20, retryMs = RETRY_MS, onLog = () => {}, onInfo = () => {} }) {
    Object.assign(this, { db, settings, audit, groups, adapter, secretKey, sleep, pageDelayMs, maxPages, retryMs, onLog, onInfo });
    this.state = "disconnected"; this.message = ""; this.account = null; this.session = null; this.qr = null; this.groupCache = null; this.attempt = 0; this.timer = null; this.epoch = 0;
    this.phone = { state: "idle" }; this.onPhoneDone = null; this.kept = 0; this.reader = { state: "unknown" };
  }

  get connected() { return this.state === "connected" && !!this.session; }
  hasSavedSession() { return !!this.settings.getRaw(KEY); }

  status({ withQr = false } = {}) {
    return { state: this.state, message: this.message, account: this.account, has_saved_session: this.hasSavedSession(), login_at: this.settings.getRaw(LOGIN_AT), qr: withQr ? this.qr : null, heard: this.connected && this.session.heard ? { ...this.session.heard, kept: this.kept } : null, phone_reader: this.reader.state };
  }

  _save() { if (this.session) this.settings.setRaw(KEY, encrypt(this.secretKey, JSON.stringify({ credentials: this.session.currentCredentials(), account: this.account }))); }

  startQr(actor) {
    if (this.state === "connected") throw new AppError(409, "Đang có tài khoản Zalo kết nối. Hãy ngắt trước khi đổi tài khoản.");
    if (["waiting_qr", "scanned", "connecting"].includes(this.state)) return this.status({ withQr: true });
    clearTimeout(this.timer);
    const epoch = ++this.epoch, mine = () => epoch === this.epoch;
    this.state = "connecting"; this.message = "Đang lấy mã QR từ Zalo..."; this.qr = null;
    this.adapter.loginQr({
      onQr: image => { if (mine()) { this.state = "waiting_qr"; this.qr = image; this.message = "Mở Zalo trên điện thoại, chọn Quét mã QR."; } },
      onScanned: name => { if (mine()) { this.state = "scanned"; this.qr = null; this.message = `${name || "Bạn"} đã quét mã. Hãy bấm Đăng nhập trên điện thoại.`; } },
      onExpired: () => { if (mine()) { this.state = "error"; this.qr = null; this.message = "Mã QR đã hết hạn. Bấm Lấy mã QR mới."; } },
      onDeclined: () => { if (mine()) { this.state = "error"; this.qr = null; this.message = "Bạn đã từ chối đăng nhập trên điện thoại."; } }
    }).then(async session => {
      if (!mine()) { session.stop(); return; }
      await this._attach(session, epoch, actor);
      this.settings.setRaw(LOGIN_AT, new Date().toISOString());
      this.audit.write(actor, "Kết nối Zalo", this.account.name);
    }).catch(err => {
      if (!mine()) return;
      this.onLog("Đăng nhập Zalo lỗi:", err.message);
      this.qr = null;
      if (this.state !== "error") { this.state = "error"; this.message = "Không đăng nhập được Zalo. Kiểm tra mạng của máy chủ rồi thử lại."; }
    });
    return this.status({ withQr: true });
  }

  cancelQr() { this.epoch++; this.adapter.cancelQr(); this.state = "disconnected"; this.qr = null; this.message = ""; }

  async _attach(session, epoch, actor = null) {
    this.session = session; this.qr = null; this.groupCache = null; this.kept = 0;
    this.account = await session.account();
    this._save();
    this.state = "connected"; this.message = ""; this.onInfo("Đã kết nối Zalo, đang nghe tin nhóm");
    session.listen({
      onConnected: () => { if (epoch === this.epoch) { this.attempt = 0; this.state = "connected"; this.message = ""; } },
      onMessage: m => { if (epoch === this.epoch && this.receive(m, "truc_tiep")) this.kept++; },
      // Đã tích đồng bộ ngay lúc quét QR: lấy luôn tin 3 ngày của các nhóm đang dùng, khỏi hỏi điện thoại lần nữa.
      onSyncOffer: () => { if (epoch === this.epoch && this.connected && this.phone.state !== "running" && this.groups.active().length) { try { this.syncPhone(actor, 3); } catch (err) { this.onLog("Tự lấy tin cũ lỗi:", err.message); } } },
      onClosed: why => { if (epoch === this.epoch) this._closed(why); }
    });
    this.checkReader(epoch);
  }

  /** Thử bộ giải mã tin cũ ngay khi kết nối. Kết quả ghi vào nhật ký và hiện ở trang Quét đơn. */
  async checkReader(epoch = this.epoch) {
    if (!this.session || !this.session.checkPhoneSync) return;
    try { const name = await this.session.checkPhoneSync(); if (epoch === this.epoch) { this.reader = { state: "ok" }; this.onInfo("Bộ giải mã tin cũ: dùng được", name); } }
    catch (err) { if (epoch === this.epoch) { this.reader = { state: "error" }; this.onLog("Bộ giải mã tin cũ: hỏng,", err.message); } }
  }

  _closed(why) {
    if (why === "manual") return;
    const h = this.session && this.session.heard; this.onInfo(`Zalo ngắt kết nối (${why}).${h ? ` Đã nghe ${h.group} tin nhóm, giữ ${this.kept} tin của nhóm đang dùng.` : ""}`);
    this.session = null; this.state = "error"; this.message = REASONS[why] || REASONS.network;
    if (why === "kicked") { this.settings.removeRaw(KEY); return; }
    if (why === "network") this._retryLater();
  }
  _retryLater() {
    clearTimeout(this.timer);
    const wait = this.retryMs[Math.min(this.attempt++, this.retryMs.length - 1)];
    this.timer = setTimeout(() => this.reconnect().catch(() => {}), wait);
    if (this.timer.unref) this.timer.unref();
  }

  /** Dùng lại phiên đã lưu, khi khởi động hoặc khi rớt mạng. */
  async reconnect() {
    if (this.connected) return this.status();
    const saved = this.settings.getRaw(KEY);
    if (!saved) throw new AppError(409, "Chưa có phiên Zalo nào được lưu. Hãy quét mã QR.");
    clearTimeout(this.timer);
    const epoch = ++this.epoch;
    this.state = "connecting"; this.message = "Đang kết nối lại Zalo...";
    try {
      const data = JSON.parse(decrypt(this.secretKey, saved));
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

  disconnect(actor) {
    this.epoch++; clearTimeout(this.timer);
    if (this.session) this.session.stop();
    const name = this.account ? this.account.name : "";
    Object.assign(this, { session: null, account: null, state: "disconnected", message: "", qr: null, groupCache: null });
    this.settings.removeRaw(KEY);
    if (actor) this.audit.write(actor, "Ngắt kết nối Zalo", name);
  }
  shutdown() { this.epoch++; clearTimeout(this.timer); if (this.session) { this._save(); this.session.stop(); } }

  _need() { if (!this.connected) throw new AppError(409, "Chưa kết nối Zalo. Super Admin vào mục Kết nối Zalo để quét mã QR.", "ZALO_NOT_CONNECTED"); return this.session; }

  async listJoinedGroups({ refresh = false } = {}) {
    const s = this._need();
    if (!this.groupCache || refresh || Date.now() - this.groupCache.at > 5 * 60e3) this.groupCache = { at: Date.now(), list: await s.listGroups() };
    return this.groupCache.list;
  }

  /** Lưu tin nếu và chỉ nếu nhóm đang được dùng. Tin nhóm khác bị bỏ ngay, không ghi lại gì. */
  receive(m, via) {
    if (!this.groups.isActive(m.group_id)) return false;
    return this.db.run(
      "INSERT OR IGNORE INTO zalo_messages (group_id,msg_id,ts,sender_uid,sender_name,kind,text,received_at) VALUES (?,?,?,?,?,?,?,?)",
      m.group_id, m.msg_id, m.ts, m.sender_uid, m.sender_name, m.kind, m.text, new Date().toISOString()
    ).changes > 0 && !!via;
  }

  /** Tin thiếu tên người đăng thì hỏi lại Zalo, để mục Nguồn lấy đơn có tên cán bộ. Lỗi thì bỏ qua, không làm hỏng lần quét. */
  async fillNames(groupId) {
    const uids = this.db.all("SELECT DISTINCT sender_uid FROM zalo_messages WHERE group_id=? AND sender_name='' AND sender_uid<>'' AND processed_at IS NULL LIMIT 500", groupId).map(r => r.sender_uid);
    if (!uids.length || !this.connected) return;
    try { for (const [uid, name] of await this.session.memberNames(uids)) if (name) this.db.run("UPDATE zalo_messages SET sender_name=? WHERE group_id=? AND sender_uid=? AND sender_name=''", name, groupId, uid); }
    catch (err) { this.onLog("Hỏi tên người đăng lỗi:", err.message); }
  }

  phoneStatus() { return { ...this.phone, text: this.phone.step ? PHONE_STEPS[this.phone.step] : this.phone.message || "" }; }

  /**
   * Zalo chỉ trả tin nhóm kể từ lúc máy này đăng nhập. Tin cũ hơn chỉ còn trên điện thoại, nên phải xin điện thoại gửi sang.
   * Trả về ngay, việc nhận chạy nền; xong thì gọi onPhoneDone để quét luôn.
   */
  syncPhone(actor, days) {
    const n = Number(days); if (!Number.isInteger(n) || n < 1 || n > 14) throw new AppError(400, "Số ngày lấy tin cũ phải từ 1 đến 14.");
    if (this.phone.state === "running") throw new AppError(409, "Đang lấy tin cũ từ điện thoại rồi.");
    const session = this._need(), active = this.groups.active();
    if (!active.length) throw new AppError(409, "Chưa có nhóm Zalo nào đang dùng. Hãy thêm nhóm trước.", "NO_GROUPS");
    const from = Date.now() - n * 86400e3, job = this.phone = { state: "running", step: "calling", days: n, started_at: new Date().toISOString() };
    if (actor) this.audit.write(actor, "Lấy tin cũ từ điện thoại", `${n} ngày, ${active.length} nhóm`);
    this.phonePromise = session.phoneHistory(active.map(g => g.id), from, step => { if (this.phone === job) job.step = step; }).then(r => {
      this.onInfo("Lấy tin cũ từ điện thoại xong:", r.info || `${r.messages.length} tin`);
      let saved = 0; const groups = new Set();
      for (const m of r.messages) if (m.ts >= from) { groups.add(m.group_id); if (this.receive(m, "dien_thoai")) saved++; }
      const lost = active.filter(g => !r.groups_found.includes(g.id)).map(g => g.name);
      Object.assign(job, { state: "done", step: null, saved, groups: groups.size, message: `Đã lấy ${saved} tin mới từ ${groups.size} nhóm.${lost.length ? ` Trong ${n} ngày qua điện thoại không có tin của: ${lost.join(", ")}.` : ""}` });
      if (saved && this.onPhoneDone) this.onPhoneDone(actor, job);
    }).catch(err => {
      this.onLog("Lấy tin cũ từ điện thoại lỗi:", err.message);
      const known = PHONE_ERRORS.find(([re]) => re.test(err.message));
      Object.assign(job, { state: "error", step: null, message: known ? known[1] : "Chưa lấy được tin cũ từ điện thoại. Thử lại sau ít phút." });
    });
    return this.phoneStatus();
  }

  /** Đọc lùi tin cũ tới mốc sinceTs. Trả về số tin mới lưu và lý do dừng. */
  async fetchHistory(groupId, sinceTs, { onPage = () => {}, cancelled = () => false } = {}) {
    let cursor = null, read = 0, saved = 0, oldest = null, raw = 0;
    for (let page = 0; page < this.maxPages; page++) {
      if (cancelled()) return { read, saved, raw, stop: "cancelled", oldest };
      const r = await this._need().fetchPage(groupId, cursor);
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
