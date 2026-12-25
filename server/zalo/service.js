const { AppError } = require("../errors");
const { encrypt, decrypt } = require("../security");

const KEY = "zalo_session";
const RETRY_MS = [10e3, 30e3, 60e3, 300e3];

const REASONS = {
  duplicate: "Tài khoản Zalo này vừa được mở trên Zalo Web ở nơi khác nên kết nối bị ngắt. Hãy đóng nơi đó rồi bấm Kết nối lại.",
  kicked: "Zalo đã đăng xuất phiên này. Hãy quét lại mã QR.",
  network: "Mất kết nối tới Zalo, hệ thống đang tự thử lại."
};

/** Giữ MỘT kết nối Zalo cho cả hệ thống. Chỉ lưu tin của nhóm đang được chọn. */
class ZaloService {
  constructor({ db, settings, audit, groups, adapter, secretKey, sleep = ms => new Promise(r => setTimeout(r, ms)), pageDelayMs = 1200, maxPages = 20, retryMs = RETRY_MS, onLog = () => {} }) {
    Object.assign(this, { db, settings, audit, groups, adapter, secretKey, sleep, pageDelayMs, maxPages, retryMs, onLog });
    this.state = "disconnected"; this.message = ""; this.account = null; this.session = null; this.qr = null; this.groupCache = null; this.attempt = 0; this.timer = null; this.epoch = 0;
  }

  get connected() { return this.state === "connected" && !!this.session; }
  hasSavedSession() { return !!this.settings.getRaw(KEY); }

  status({ withQr = false } = {}) {
    return { state: this.state, message: this.message, account: this.account, has_saved_session: this.hasSavedSession(), qr: withQr ? this.qr : null };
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
      await this._attach(session, epoch);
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

  async _attach(session, epoch) {
    this.session = session; this.qr = null; this.groupCache = null;
    this.account = await session.account();
    this._save();
    this.state = "connected"; this.message = "";
    session.listen({
      onConnected: () => { if (epoch === this.epoch) { this.attempt = 0; this.state = "connected"; this.message = ""; } },
      onMessage: m => { if (epoch === this.epoch) this.receive(m, "truc_tiep"); },
      onClosed: why => { if (epoch === this.epoch) this._closed(why); }
    });
  }

  _closed(why) {
    if (why === "manual") return;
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

  /** Đọc lùi tin cũ tới mốc sinceTs. Trả về số tin mới lưu và lý do dừng. */
  async fetchHistory(groupId, sinceTs, { onPage = () => {}, cancelled = () => false } = {}) {
    let cursor = null, read = 0, saved = 0, oldest = null;
    for (let page = 0; page < this.maxPages; page++) {
      if (cancelled()) return { read, saved, stop: "cancelled", oldest };
      const r = await this._need().fetchPage(groupId, cursor);
      let reached = false;
      for (const m of r.messages) {
        if (m.ts < sinceTs) { reached = true; continue; }
        read++; oldest = oldest === null ? m.ts : Math.min(oldest, m.ts);
        if (this.receive(m, "lich_su")) saved++;
      }
      onPage(read);
      if (reached || !r.next) return { read, saved, stop: "done", oldest };
      cursor = r.next;
      await this.sleep(this.pageDelayMs);
    }
    return { read, saved, stop: "limit", oldest };
  }
}

module.exports = { ZaloService };
