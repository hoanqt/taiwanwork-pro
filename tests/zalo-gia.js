/** Zalo giả lập, CHỈ dùng trong thư mục kiểm thử. Mã chạy thật không bao giờ nạp tệp này. */
class FakeSession {
  constructor(world, uid) { this.world = world; this.uid = uid; this.stopped = false; }
  /** Nick của phiên này: khai trong nicks của Zalo giả thì có danh sách nhóm riêng, không khai thì dùng account, joined chung. */
  get me() { return this.world.nicks[this.uid] || this.world; }
  async account() { return { uid: "1", name: "Zalo Phụ Thử", phone_tail: "321", ...this.me.account }; }
  async joinedIds() { return this.me.joined.map(g => g.id); }
  currentCredentials() { return { cookie: "bi-mat-cookie", imei: "x", userAgent: "y", uid: this.uid }; }
  async listGroups() { return this.me.joined.map(g => ({ ...g })); }
  async fetchPage(groupId, cursor) {
    this.world.fetchCalls.push(groupId); this.world.asked.push(`${this.uid} ${groupId}`); if (this.me !== this.world && !this.me.joined.some(g => g.id === groupId)) throw new Error("Không ở trong nhóm");
    if (this.world.delay) await new Promise(r => setTimeout(r, this.world.delay));
    if (this.world.failGroups.has(groupId)) throw new Error("Zalo lỗi");
    const all = this.world.messages.filter(m => m.group_id === groupId).sort((a, b) => b.ts - a.ts), at = cursor || 0;
    return { messages: all.slice(at, at + 50), next: at + 50 < all.length ? at + 50 : null };
  }
  /** Điện thoại giả: giữ tin cũ mà fetchPage không trả. phoneFail = câu lỗi của thư viện khi điện thoại từ chối hay không trả lời. */
  async phoneHistory(groupIds, from, onStep) {
    this.world.phoneAsked = { groupIds, from, uid: this.uid }; for (const s of this.world.steps || ["confirm"]) onStep(s); if (this.world.phoneWait) await this.world.phoneWait;
    if (this.world.phoneFails.length) throw new Error(this.world.phoneFails.shift()); if (this.world.phoneFail) throw new Error(this.world.phoneFail);
    onStep("receiving"); const messages = this.world.phoneMessages.filter(m => groupIds.includes(m.group_id));
    return { groups_found: [...new Set(messages.map(m => m.group_id))], messages };
  }
  async recall() { this.world.recalls++; return true; }
  /** Kho tệp giả: files = { đường dẫn: Buffer }. Không có trong kho thì coi như tải lỗi. */
  async download(url) { this.world.downloads.push(url); const f = this.world.files[url]; if (!f) throw new Error("Kho tệp trả mã 404"); return f; }
  async checkPhoneSync() { if (this.world.checkFails) throw new Error(this.world.checkFails); return "giả lập"; }
  async memberNames(uids) { return new Map(uids.filter(u => this.world.names[u]).map(u => [u, this.world.names[u]])); }
  listen(h) { this.h = h; this.world.session = this.me.session = this; h.onConnected(); }
  stop() { this.stopped = true; }
}
class FakeZalo {
  /** nicks: { mã tài khoản: { account, joined, restoreFails } } khi thử nhiều nick cùng lúc. next: mã tài khoản sẽ quét mã QR lần tới. */
  constructor() { Object.assign(this, { nicks: {}, next: null, asked: [], restored: [], joined: [], messages: [], fetchCalls: [], failGroups: new Set(), delay: 0, phoneMessages: [], phoneFail: "", phoneFails: [], recalls: 0, phoneWait: null, phoneAsked: null, names: {}, files: {}, downloads: [], account: {}, checkFails: "", session: null, autoLogin: true, restoreFails: false }); }
  async loginQr({ onQr, onScanned }) { onQr("data:image/png;base64,iVBORw0KGgo="); if (!this.autoLogin) await new Promise(r => { this.finish = r; }); onScanned("Zalo Phụ Thử"); return new FakeSession(this, this.next || this.account.uid || "1"); }
  cancelQr() {}
  async restore(c = {}) { const uid = c.uid || this.next || this.account.uid || "1"; this.restored.push(uid); if (this.restoreFails || (this.nicks[uid] || {}).restoreFails) throw new Error("hết phiên"); return new FakeSession(this, uid); }
}
let n = 0;
const msg = (group_id, text, hoursAgo = 1, extra = {}) => ({ group_id, msg_id: `m${++n}`, ts: Date.now() - hoursAgo * 3600e3, sender_uid: "u1", sender_name: "Chị Đầu Mối", kind: "text", text, ...extra });
const order = (o = {}) => [`${o.code || `MS 7${100 + ++n}`}`, `Công ty: ${o.company || `Xưởng Thử ${n}`}`, `Địa điểm: ${o.place || "Đào Viên"}`, `Số lượng: ${o.slots || "8 nam"}`, "Tuổi: 20-38", `Nội dung công việc: ${o.work || `đứng máy ép nhựa số ${n}`}`, o.salary === null ? "Lương thỏa thuận" : `Lương cơ bản: ${o.salary || "31.000"} đài tệ`, o.extra || "", "LH: chị Hoa 0988 777 666"].filter(Boolean).join("\n");
module.exports = { FakeZalo, msg, order };
