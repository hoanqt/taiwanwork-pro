/**
 * Cán bộ đăng nhập một lần, làm được ở cả hai bên Đài Loan, Châu Âu (chủ dự án yêu cầu 19:36, 19:57 và 19:58 ngày 01/01/2027, chỉ web hai tab).
 * Người của bên này sang bên kia thì chỉ dùng được các đường dẫn ghi ở đây, và chỉ với đơn, tệp, nhóm Zalo của chính mình. Đơn của người khác: chưa biết có,
 * trừ đơn mà máy báo giống đơn của mình, khi đó so được phần tuyển dụng, biết tên người phụ trách và gửi yêu cầu phối hợp; nguồn đơn vẫn bị che.
 *
 * Thêm đường dẫn mới cho một bên thì mặc định người bên kia bị từ chối. Muốn mở thì ghi vào OPEN, và kiểm phần nào của người khác có lọt ra không (tests/hai-ben-dang-don.test.js).
 */
const { AppError } = require("./errors");

/** Địa chỉ tính từ sau /admin hoặc /admin/eu. */
const OPEN = new Set([
  "GET /orders", "POST /orders", "POST /orders/preview", "POST /orders/bulk", "POST /orders/bulk-edit", "POST /orders/move",
  "GET /orders/:id", "PATCH /orders/:id", "GET /orders/:id/ctv", "GET /orders/:id/posts", "POST /orders/:id/publish", "POST /orders/:id/close", "POST /orders/:id/archive", "POST /orders/:id/restore",
  "GET /orders/:id/files", "POST /orders/:id/files", "POST /orders/:id/files/:file/khach", "DELETE /orders/:id/files/:file", "GET /orders/:id/reread", "POST /orders/:id/reread",
  "GET /orders/:id/proof", "POST /orders/:id/clashes/:clash", "GET /orders/:id/history", "GET /orders/:id/history/:no",
  "GET /files", "POST /files", "POST /files/read", "GET /files/:id/content", "GET /files/:id/view", "GET /files/:id/page/:n", "GET /files/:id/khach/:n", "POST /intake/paste",
  "GET /duplicates", "GET /duplicates/:key", "POST /duplicates/keep-all", "POST /duplicates/:key", "GET /orders/:id/contact",
  "GET /asks", "GET /asks/count", "POST /asks/:id", "GET /orders/:id/asks", "POST /orders/:id/asks",
  "GET /groups", "GET /groups/available", "POST /groups", "PATCH /groups/:id", "GET /zalo", "GET /zalo/phone-sync",
  "GET /scans", "GET /scans/current", "GET /scans/:id", "GET /scans/:id/items", "POST /scans", "POST /scans/estimate"
]);
/** Dùng được cả với đơn của người khác khi đơn đó giống đơn mình đang giữ: liên hệ, hỏi. */
const ABOUT_TWIN = new Set(["GET /orders/:id/contact", "GET /orders/:id/asks", "POST /orders/:id/asks"]);

/** orders, files: { dai_loan, chau_au }; twinItems: tin trong nhóm Zalo trùng hẳn một đơn đang có, chỉ bên Đài Loan. */
class BothSides {
  constructor({ lock, orders, files, twinItems = {} }) { Object.assign(this, { lock, orders, files, twinItems }); }
  opens(method, path) { return OPEN.has(`${method} ${path}`); }

  /** Đơn này giống một đơn chờ duyệt của người này, hoặc giống tin trong nhóm Zalo của người này. */
  _twin(user, side, id) {
    const s = this.orders[side]; if (s.waitingTwins(0).some(o => { const t = s.twinOf(o); return t && Number(t.id) === Number(id) && this.lock.owns(user, side, o); })) return true;
    return !!this.twinItems[side] && this.twinItems[side]().some(i => Number(i.duplicate_of) === Number(id) && this.lock.owns(user, side, { group_id: i.group_id, source: "zalo" }));
  }
  /** Chặn trước khi vào từng đường dẫn. Không phải của mình thì trả lời như không có, để không ai dò được bên kia đang có đơn nào. */
  check(user, side, method, path, req) {
    const key = `${method} ${path}`, gone = () => new AppError(404, "Không tìm thấy đơn hàng."), own = id => { const o = this.orders[side].byId(id); return !!o && this.lock.owns(user, side, o); };
    if (path.startsWith("/orders/:id") && !own(req.params.id) && !(ABOUT_TWIN.has(key) && this._twin(user, side, req.params.id))) throw gone();
    if (/^POST \/orders\/(?:bulk|bulk-edit|move)$/.test(key) && req.body && Array.isArray(req.body.ids) && req.body.ids.some(id => !own(id))) throw gone();
    if (key === "POST /orders/preview" && req.body && req.body.id && !own(req.body.id)) throw gone();
    if (path.startsWith("/files/:id")) { const f = this.files[side]._file(req.params.id); if (!this.lock.ownsFile(user, side, f)) throw new AppError(404, "Không tìm thấy tệp này."); }
  }
}

module.exports = { BothSides, OPEN };
