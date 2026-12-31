/**
 * Các nick Zalo dùng chung cho hai web (chủ dự án yêu cầu ngày 27/12/2026). Web chính giữ mọi kết nối (nicks.js); web hai tab nói chuyện với web chính qua đường
 * nối nội bộ (wire.js) nên hai trang quản trị thấy và quản lý cùng một danh sách. Mỗi web tự chọn nhóm, tự lưu tin và đơn vào dữ liệu của mình:
 * ở đây chỉ chuyển tình trạng nick, tin, câu trả lời của Zalo và lệnh quản lý nick, không chuyển đơn, nhóm đang dùng hay cài đặt.
 *   lendHub  phía web chính
 *   FarHub   phía web hai tab, dùng y như NickHub
 */
const { download } = require("./files");

function lendHub(hub, wire) {
  const tell = () => wire.tell("zalo.state", hub.nicks());
  hub.listen({ change: tell, heard: (nick, m) => wire.tell("zalo.heard", { nick, m }), acted: a => wire.tell("zalo.acted", a) });
  // Quyền đã được kiểm ở đường dẫn của web nhận yêu cầu (zalo.connect). hub.call chỉ có lệnh đọc, hub.manage chỉ có lệnh quản lý nick.
  wire.on("zalo.open", tell).on("zalo.view", () => hub.view()).on("zalo.do", ({ what, args, by }) => hub.manage(what, args, by)).on("zalo.enter", code => hub.enter(code)).on("zalo.look", key => hub.look(key)).on("zalo.take", rows => hub.adopt(rows))
    .on("zalo.call", async ({ nick, name, args }, onStep) => { const r = await hub.call(nick, name, args, onStep); return r instanceof Map ? [...r] : r; });
}

/** Phiên đăng nhập Zalo không bao giờ sang web hai tab: ở đây chỉ có tên, 3 số cuối và tình trạng từng nick. */
class FarHub {
  constructor(wire, { get = download } = {}) {
    Object.assign(this, { wire, get, far: null, ears: [] });
    wire.on("zalo.state", list => { this.far = list; this._emit("change"); }).on("zalo.heard", ({ nick, m }) => this._emit("heard", nick, m)).on("zalo.acted", a => this._emit("acted", a));
  }
  get ready() { return !!this.far; }
  listen(ear) { this.ears.push(ear); }
  _emit(name, ...a) { for (const e of this.ears) if (e[name]) e[name](...a); }
  nicks() { return this.far || []; }
  get usable() { return true; }
  view() { return this.wire.ask("zalo.view", null, { timeout: 5000 }); }
  manage(what, args, by) { return this.wire.ask("zalo.do", { what, args, by }, { timeout: 20e3 }); }
  enter(code) { return this.wire.ask("zalo.enter", code, { timeout: 5000 }); }
  look(key) { return this.wire.ask("zalo.look", key, { timeout: 5000 }); }
  async call(nick, name, args = [], onStep) { const r = await this.wire.ask("zalo.call", { nick, name, args }, { onStep, timeout: name === "phoneHistory" ? 30 * 60e3 : 90e3 }); return name === "memberNames" ? new Map(r) : r; }
  phoneBusy() { return false; }
  /** Tệp nằm ở kho của Zalo, tải không cần tài khoản nên web này tự tải. */
  download(url, max) { return this.get(url, { max }); }
  /** Hỏi web chính tình trạng hiện giờ. Từ đó về sau web chính tự báo mỗi khi đổi. */
  async start() { this.wire.tell("zalo.open"); }
  stop() { this.wire.drop(); }
}

module.exports = { lendHub, FarHub };
