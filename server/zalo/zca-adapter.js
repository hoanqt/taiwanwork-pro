/**
 * Cầu nối tới zca-js: thư viện KHÔNG chính thức, mô phỏng Zalo Web của tài khoản cá nhân.
 * Chỉ dùng các lệnh ĐỌC: đăng nhập QR, danh sách nhóm, tin trong nhóm. Không có lệnh gửi tin nào ở đây.
 */
const { Zalo, LoginQRCallbackEventType: QR, ThreadType, CloseReason } = require("zca-js");

const QUIET = { logging: false, checkUpdate: false, selfListen: true };

/** Đưa tin nhắn của zca-js về dạng chung của hệ thống. Trả null nếu không phải tin nhóm. */
function mapMessage(m) {
  if (!m || m.type !== ThreadType.Group || !m.data || !m.threadId) return null;
  const d = m.data, c = d.content;
  const type = String(d.msgType || "");
  let kind = "text", text = "";
  if (typeof c === "string") text = c;
  else if (c && typeof c === "object") {
    kind = /photo|image|gif/.test(type) ? "image" : "other";
    text = [c.title, c.description].filter(x => typeof x === "string" && x.trim()).join("\n");
    if (kind !== "image" && text) kind = "text";
  }
  const ts = Number(d.ts);
  if (!d.msgId || !Number.isFinite(ts) || ts <= 0) return null;
  return { group_id: String(m.threadId), msg_id: String(d.msgId), ts, sender_uid: String(d.uidFrom || ""), sender_name: String(d.dName || ""), kind, text: text.slice(0, 20000) };
}

class ZcaSession {
  constructor(api, credentials) { this.api = api; this.credentials = credentials; }

  async account() {
    const uid = String(this.api.getOwnId());
    try {
      const r = await this.api.fetchAccountInfo();
      const p = r.profile || r;
      return { uid, name: p.displayName || p.zaloName || "Tài khoản Zalo" };
    } catch { return { uid, name: "Tài khoản Zalo" }; }
  }

  currentCredentials() {
    try { const cookies = this.api.getCookie().toJSON().cookies; if (cookies && cookies.length) return { ...this.credentials, cookie: cookies }; } catch { /* giữ phiên cũ */ }
    return this.credentials;
  }

  async listGroups() {
    const ids = Object.keys((await this.api.getAllGroups()).gridVerMap || {});
    const out = [];
    for (let i = 0; i < ids.length; i += 50) {
      const info = await this.api.getGroupInfo(ids.slice(i, i + 50));
      for (const [id, g] of Object.entries(info.gridInfoMap || {})) out.push({ id: String(id), name: g.name || `Nhóm ${id}`, member_count: g.totalMember || null });
    }
    return out;
  }

  /** Một trang tin (tối đa 50), từ mới về cũ. cursor = null là trang mới nhất. */
  async fetchPage(groupId, cursor) {
    try {
      const r = await this.api.getCloudMessage(groupId, cursor ? cursor.last : undefined, { isOld: cursor ? cursor.isOld : false });
      const messages = r.groupMsgs.map(mapMessage).filter(Boolean).filter(m => m.group_id === String(groupId).replace(/^g/, ""));
      const stuck = !r.groupMsgs.length && (r.isFiltered || (cursor && r.lastMsgId === cursor.last));
      return { messages, next: r.hasMore && !stuck ? { last: r.lastMsgId, isOld: r.isOld } : null };
    } catch (err) {
      if (err && Number(err.code) === -69) return { messages: [], next: null };
      throw err;
    }
  }

  listen({ onMessage, onConnected, onClosed }) {
    const l = this.api.listener;
    l.on("connected", () => onConnected());
    l.on("message", m => { const x = mapMessage(m); if (x) onMessage(x); });
    l.on("error", () => { /* "closed" sẽ đến sau */ });
    l.on("closed", code => onClosed(code === CloseReason.DuplicateConnection ? "duplicate" : code === CloseReason.KickConnection ? "kicked" : code === CloseReason.ManualClosure ? "manual" : "network"));
    l.start({ retryOnClose: true });
  }
  stop() { try { this.api.listener.stop(); } catch { /* đã dừng */ } }
}

class ZcaAdapter {
  constructor() { this.abortQr = null; }

  async loginQr({ onQr, onScanned, onExpired, onDeclined }) {
    let credentials = null;
    const api = await new Zalo(QUIET).loginQR({}, ev => {
      if (ev.type === QR.QRCodeGenerated) { this.abortQr = ev.actions.abort; onQr(`data:image/png;base64,${ev.data.image}`); }
      else if (ev.type === QR.QRCodeScanned) onScanned(ev.data.display_name);
      else if (ev.type === QR.QRCodeExpired) { onExpired(); ev.actions.abort(); }
      else if (ev.type === QR.QRCodeDeclined) { onDeclined(); ev.actions.abort(); }
      else if (ev.type === QR.GotLoginInfo) credentials = { cookie: ev.data.cookie, imei: ev.data.imei, userAgent: ev.data.userAgent };
    });
    this.abortQr = null;
    return new ZcaSession(api, credentials);
  }
  cancelQr() { if (this.abortQr) { this.abortQr(); this.abortQr = null; } }

  async restore(credentials) { return new ZcaSession(await new Zalo(QUIET).login(credentials), credentials); }
}

module.exports = { ZcaAdapter, mapMessage };
