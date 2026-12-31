/**
 * Đường nối nội bộ giữa hai chương trình của hai web trên cùng một máy (tiến trình cha và con). Hai đầu như nhau:
 *   on(tên, việc)   đầu này làm được việc gì. Việc không khai ở đây thì đầu kia gọi cũng không được.
 *   tell(tên, tin)  báo cho đầu kia, không chờ trả lời.
 *   ask(tên, tin)   nhờ đầu kia làm rồi chờ kết quả. Lỗi bên kia được ném lại ở đây với đúng câu báo và mã lỗi.
 * Chỉ chuyển những gì hai web được phép biết về nhau: các nick Zalo dùng chung (zalo/shared.js) và lối vào của Super Admin (users.js).
 */
const { AppError } = require("./errors");

class Wire {
  constructor(send) { Object.assign(this, { send, jobs: new Map(), waiting: new Map(), next: 0 }); }
  on(name, fn) { this.jobs.set(name, fn); return this; }
  tell(name, data = null) { this.send({ job: name, data }); }
  ask(name, data = null, { onStep = () => {}, timeout = 90e3 } = {}) {
    return new Promise((ok, fail) => {
      const id = ++this.next, timer = setTimeout(() => { this.waiting.delete(id); fail(new AppError(503, "Web kia chưa trả lời. Chờ ít giây rồi thử lại.", "OTHER_WEB_SILENT")); }, timeout); if (timer.unref) timer.unref();
      this.waiting.set(id, { ok, fail, onStep, timer }); if (this.send({ id, job: name, data }) === false) { clearTimeout(timer); this.waiting.delete(id); fail(new AppError(503, "Web kia đang tắt hoặc đang mở lại. Thử lại sau ít giây.", "OTHER_WEB_SILENT")); }
    });
  }
  async handle(m) {
    if (!m || typeof m !== "object") return;
    if (!m.job) {
      const w = this.waiting.get(m.id); if (!w) return; if (m.step !== undefined) return w.onStep(m.step);
      clearTimeout(w.timer); this.waiting.delete(m.id); const e = m.error;
      if (e) w.fail(Object.assign(e.status ? new AppError(e.status, e.message, e.code) : new Error(e.message), e.trace ? { trace: e.trace } : {})); else w.ok(m.ok); return;
    }
    const fn = this.jobs.get(m.job); if (!m.id) { if (fn) fn(m.data); return; }
    try { if (!fn) throw new Error(`Không có lệnh ${m.job}`); const r = await fn(m.data, step => this.send({ id: m.id, step })); this.send({ id: m.id, ok: r === undefined ? null : r }); }
    catch (err) { this.send({ id: m.id, error: { message: err.message, status: err.status, code: err.code, trace: err.trace } }); }
  }
  /** Đầu kia vừa tắt: việc đang chờ coi như hỏng, khỏi treo. */
  drop() { for (const w of this.waiting.values()) { clearTimeout(w.timer); w.fail(new AppError(503, "Web kia vừa mở lại. Thử lại sau ít giây.", "OTHER_WEB_SILENT")); } this.waiting.clear(); }
}

/** Hai đầu dây trong cùng một chương trình: cho bản chạy thử và kiểm thử. Tin vẫn được chép qua JSON như khi đi giữa hai chương trình. */
function pair() { const go = to => m => { const t = JSON.stringify(m); setImmediate(() => to().handle(JSON.parse(t))); }, a = new Wire(go(() => b)), b = new Wire(go(() => a)); return [a, b]; }

module.exports = { Wire, pair };
