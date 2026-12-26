/**
 * Một tài khoản Zalo dùng cho cả hai web (chủ dự án yêu cầu ngày 27/12/2026). Zalo cắt kết nối khi một tài khoản mở ở hai nơi, nên chỉ web chính nối Zalo;
 * web hai tab dùng nhờ qua đường nối nội bộ giữa hai chương trình trên cùng máy. Mỗi web tự chọn nhóm, tự lưu tin và đơn vào dữ liệu của mình:
 * ở đây chỉ chuyển tin và câu trả lời của Zalo, không chuyển đơn, nhóm đang dùng hay cài đặt của web này sang web kia.
 *   ZaloLender  phía web chính, cho dùng nhờ
 *   ZaloLine    phía web hai tab, đi theo kết nối của web chính
 */
const { download } = require("./files");

/** Chỉ những lệnh đọc này. Đăng nhập, đổi và ngắt Zalo chỉ làm được ở web đang giữ kết nối. */
const CALLS = ["joinedIds", "listGroups", "fetchPage", "memberNames", "checkPhoneSync", "phoneHistory", "recall"];

class ZaloLender {
  constructor(zalo, send) {
    Object.assign(this, { zalo, send }); zalo.lender = this;
    zalo.onHeard = m => this.send({ heard: m });
  }
  /** Gọi mỗi khi kết nối của web chính đổi: nối được, rớt, đổi tài khoản. */
  tell() { const z = this.zalo; this.send({ state: { state: z.state, message: z.message, run: z.epoch, account: z.account, login_at: z.loginAt } }); }
  async handle(m) {
    if (m.ask) return this.tell();
    if (!m.call) return;
    try {
      if (!CALLS.includes(m.call)) throw new Error(`Không có lệnh ${m.call}`);
      const r = await this.zalo.lend(m.call, m.args, step => this.send({ id: m.id, step }));
      this.send({ id: m.id, ok: r instanceof Map ? [...r] : r });
    } catch (err) { this.send({ id: m.id, error: { message: err.message, trace: err.trace } }); }
  }
}

/** Kết nối dùng nhờ, có đủ những gì ZaloService cần ở một kết nối thật. */
class BorrowedSession {
  constructor(line) { this.line = line; this.borrowed = true; this.run = line.state.run; this.heard = { since: Date.now(), group: 0, unreadable: 0, last_at: null }; this.h = null; }
  async account() { return this.line.state.account; }
  joinedIds() { return this.line.call("joinedIds"); }
  listGroups() { return this.line.call("listGroups"); }
  fetchPage(groupId, cursor) { return this.line.call("fetchPage", [groupId, cursor]); }
  async memberNames(uids) { return new Map(await this.line.call("memberNames", [uids])); }
  checkPhoneSync() { return this.line.call("checkPhoneSync"); }
  phoneHistory(groupIds, from, onStep) { return this.line.call("phoneHistory", [groupIds, from], onStep); }
  recall() { return this.line.call("recall"); }
  /** Tệp nằm ở kho của Zalo, tải không cần tài khoản nên web này tự tải. */
  download(url, max) { return this.line.download(url, { max }); }
  listen(h) { this.h = h; h.onConnected(); }
  hear(m) { this.heard.group++; this.heard.last_at = Date.now(); if (this.h) this.h.onMessage(m); }
  stop() { this.h = null; }
}

class ZaloLine {
  constructor(send, { get = download } = {}) { Object.assign(this, { send, download: get, state: null, session: null, waiting: new Map(), next: 0 }); this.onState = () => {}; }
  /** Hỏi web chính tình trạng hiện giờ. Từ đó về sau web chính tự báo mỗi khi đổi. */
  open() { this.send({ ask: "state" }); }
  borrow() { return (this.session = new BorrowedSession(this)); }
  call(name, args = [], onStep = () => {}) { return new Promise((ok, fail) => { const id = ++this.next; this.waiting.set(id, { ok, fail, onStep }); this.send({ id, call: name, args }); }); }
  handle(m) {
    if (m.state) { this.state = m.state; return this.onState(); }
    if (m.heard) { if (this.session) this.session.hear(m.heard); return; }
    const w = this.waiting.get(m.id); if (!w) return;
    if (m.step) return w.onStep(m.step);
    this.waiting.delete(m.id); if (m.error) w.fail(Object.assign(new Error(m.error.message), { trace: m.error.trace })); else w.ok(m.ok);
  }
}

module.exports = { ZaloLender, ZaloLine };
