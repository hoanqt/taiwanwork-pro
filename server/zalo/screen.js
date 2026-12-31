/**
 * Màn hình thứ hai hiện mã QR đăng nhập Zalo. Zalo chỉ nhận mã khi quét bằng camera từ một màn hình khác, không nhận ảnh đã lưu
 * (lỗi 18020), nên người chỉ cầm một điện thoại cần đưa mã sang máy tính hoặc điện thoại của người bên cạnh.
 *
 * Super Admin bấm nối Zalo thì có một số gồm 6 chữ số. Máy kia mở /ma, nhập số đó là thấy mã, không cần tài khoản.
 * Số dùng được một lần cho một máy, hết hạn sau 15 phút, sai nhiều lần thì bỏ. Tất cả chỉ nằm trong bộ nhớ, không ghi lại.
 */
const crypto = require("crypto");
const { AppError } = require("../errors");

const LIFE = 15 * 60e3, MAX_WRONG = 40, SEEN = 8e3, AFTER = 3 * 60e3;
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

class QrScreen {
  constructor({ now = Date.now } = {}) { this.now = now; this.it = null; }
  _live() { if (this.it && this.it.until <= this.now()) this.it = null; return this.it; }

  /** Bắt đầu nối Zalo. Lấy mã lần nữa trong lúc máy kia đang mở thì máy đó xem tiếp, khỏi nhập số lại. */
  start() { const it = this._live(); if (it && it.key && !it.done) it.until = this.now() + LIFE; else this.renew(); }
  /** Số mới, cho một máy khác. Máy đang xem trước đó thôi thấy mã. */
  renew() { this.it = { code: String(crypto.randomInt(0, 1e6)).padStart(6, "0"), key: null, wrong: 0, seen: 0, done: false, until: this.now() + LIFE }; }
  /** Đã nối xong: máy kia còn hỏi lại vài phút để hiện chữ Xong. */
  finish() { const it = this._live(); if (it) Object.assign(it, { done: true, code: null, until: this.now() + AFTER }); }
  end() { this.it = null; }

  /** Cho trang quản trị: số để nhập, và máy kia có đang mở không. */
  info() { const it = this._live(); return it && !it.done ? { code: it.key ? null : it.code, open: this.now() - it.seen < SEEN } : null; }

  /** Máy kia nhập số, đổi lấy một khóa dài để xem mã. Số hết tác dụng ngay. */
  enter(code) {
    const it = this._live();
    if (!it || it.key || !it.code || !same(String(code).replace(/\D/g, ""), it.code)) {
      if (it && !it.key && ++it.wrong >= MAX_WRONG) this.it = null;
      throw new AppError(404, "Số này không đúng hoặc đã dùng rồi. Xem lại số đang hiện trên trang quản trị.", "WRONG_CODE");
    }
    Object.assign(it, { key: crypto.randomBytes(24).toString("base64url"), code: null, seen: this.now() });
    return it.key;
  }
  /** Khóa còn dùng được thì trả true khi đã nối xong, false khi còn đang chờ quét. */
  check(key) {
    const it = this._live(); if (!it || !it.key || !same(key, it.key)) throw new AppError(410, "Lượt nối Zalo này đã kết thúc. Muốn làm lại thì lấy số mới trên trang quản trị.", "SCREEN_CLOSED");
    it.seen = this.now(); return it.done;
  }
}

module.exports = { QrScreen };
