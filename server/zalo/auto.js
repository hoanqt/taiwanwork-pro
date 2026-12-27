/**
 * Tự lấy đơn từ nhóm Zalo (chủ dự án yêu cầu ngày 27/12/2026: cán bộ không phải bấm quét, không phụ thuộc hộp đồng bộ trên điện thoại).
 *   Có tin mới        chờ nhóm im một lát cho người đăng gửi hết chữ và ảnh, rồi đọc các tin đã nghe được. Không hỏi Zalo gì thêm.
 *   Vừa nối lại Zalo  hỏi Zalo một lượt để vét tin lọt trong lúc rớt mạng.
 *   Mỗi giờ           vét một lượt như trên, phòng khi có tin nghe sót.
 * Bên Đài Loan và Châu Âu lần lượt, không chạy cùng lúc: máy giữ web là điện thoại, và để không hỏi Zalo dồn dập.
 */
const QUIET = 20e3, LONGEST = 90e3, BUSY_WAIT = 15e3, AFTER_LOGIN = 8e3, SWEEP_MINUTES = 60, GAP = 10 * 60e3;

class AutoPull {
  /** sides: [{ side, busy(), has(), read(), sweep() }]. read, sweep trả về lời hứa; read có thể trả về { later } là số mili giây nữa mới tới lúc đọc tin đang để dành. */
  constructor({ settings, zalo, sides, log = () => {}, delay = 0, times = {} }) {
    Object.assign(this, { settings, zalo, log, delay, t: { quiet: QUIET, longest: LONGEST, busy: BUSY_WAIT, login: AFTER_LOGIN, ...times } });
    this.sides = sides.map(s => ({ ...s, first: 0, timer: null, swept: 0, due: false })); this.running = false;
  }
  get on() { return this.running && this.settings.get("zalo_auto"); }
  get every() { return (this.settings.get("auto_scan_minutes") || SWEEP_MINUTES) * 60e3; }
  start() { this.running = true; this.zalo.onKept = side => this.heard(side); this.zalo.onLive = changed => this.live(changed); if (this.zalo.connected) this.live(true); }
  stop() { this.running = false; for (const s of this.sides) clearTimeout(s.timer); }

  _in(s, ms, job) { clearTimeout(s.timer); s.timer = setTimeout(() => { s.timer = null; job(); }, ms); if (s.timer.unref) s.timer.unref(); }
  /** Bên này vừa có tin mới. Nhóm nhắn liên tục thì cũng không chờ quá longest. */
  heard(side) {
    const s = this.sides.find(x => x.side === side); if (!s || !this.on) return; const now = Date.now(); s.first ||= now;
    this._in(s, Math.max(0, Math.min(this.t.quiet, s.first + this.t.longest - now)), () => this._read(s));
  }
  live(changed) { for (const s of this.sides) if (this.on && s.has() && (changed || Date.now() - s.swept > GAP)) { s.due = true; this._in(s, this.t.login + this.delay, () => this._read(s)); } }
  /** Gọi mỗi phút. */
  tick() { for (const s of this.sides) if (this.on && this.zalo.connected && s.has() && !s.timer && Date.now() - s.swept >= this.every) this._sweep(s); }

  _busy(s, again) { if (!this.sides.some(x => x.busy())) return false; this._in(s, this.t.busy, again); return true; }
  _read(s) { if (!this.on || this._busy(s, () => this._read(s))) return; if (s.due && this.zalo.connected) return this._sweep(s); s.first = 0; this._go(s, () => s.read()); }
  _sweep(s) { if (!this.on || !this.zalo.connected || !s.has() || this._busy(s, () => this._sweep(s))) return; s.first = 0; s.due = false; s.swept = Date.now(); this._go(s, () => s.sweep()); }
  _go(s, job) {
    Promise.resolve().then(job).then(r => { if (r && r.later && !s.timer && this.on) this._in(s, Math.max(1000, r.later), () => this._read(s)); }).catch(err => this.log("Tự lấy đơn lỗi:", err.message));
  }
  /** Lần vét kế tiếp của một bên, để trang quản trị nói được web đang làm gì. null là chưa biết. */
  next(side) { const s = this.sides.find(x => x.side === side); return this.on && s && s.swept ? s.swept + this.every : null; }
}

module.exports = { AutoPull, SWEEP_MINUTES };
