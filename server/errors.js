/** Lỗi có thông báo tiếng Việt an toàn để hiển thị cho người dùng. */
class AppError extends Error {
  constructor(status, message, code = "", extra = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
module.exports = { AppError };
