/**
 * Cầu nối tới zca-js: thư viện KHÔNG chính thức, mô phỏng Zalo Web của tài khoản cá nhân.
 * Chỉ dùng các lệnh ĐỌC: đăng nhập QR, danh sách nhóm, tin trong nhóm. Không có lệnh gửi tin nào ở đây.
 */
const path = require("path");
const { Zalo, LoginQRCallbackEventType: QR, ThreadType, CloseReason } = require("zca-js");

/** Phần đồng bộ từ điện thoại của zca-js. Dùng thẳng từng bước thay cho api.syncMessages, vì lệnh đó tải MỌI cuộc trò chuyện, kể cả chat riêng. */
const syncLib = f => require(path.join(path.dirname(require.resolve("zca-js")), "sync", f));
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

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

const PHOTO_TYPES = new Set([32, 37, 49]);
/** Tin lấy từ điện thoại có dạng khác tin trực tiếp: chữ nằm ở content, chú thích ảnh hay liên kết nằm ở content dạng JSON hoặc phần đính kèm. */
function mapSynced(m, groupId, uid, name) {
  const texts = [], add = v => { const t = typeof v === "string" ? v.trim() : ""; if (t && !texts.includes(t)) texts.push(t); };
  let json = null; if (/^\s*[{[]/.test(m.content || "")) { try { json = JSON.parse(m.content); } catch { /* chữ bình thường bắt đầu bằng ngoặc */ } }
  if (json && typeof json === "object") { add(json.title); add(json.description); add(json.msg); } else add(m.content);
  for (const a of (m.meta && m.meta.attachs) || []) { add(a.title); add(a.description); }
  const id = m.globalId && m.globalId !== "0" ? m.globalId : `c${m.clientId}`, ts = Number(m.timestamp), text = texts.join("\n");
  if (id === "c0" || !Number.isFinite(ts) || ts <= 0) return null;
  return { group_id: String(groupId), msg_id: String(id), ts, sender_uid: String(uid || ""), sender_name: String(name || ""), kind: PHOTO_TYPES.has(m.msgType) ? "image" : text ? "text" : "other", text: text.slice(0, 20000) };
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

  /** Tên Zalo của người gửi theo mã người dùng. Người nào không tra được thì bỏ qua: thiếu tên vẫn đọc được đơn. */
  async memberNames(uids) {
    const names = new Map();
    for (const part of chunk(uids, 50)) {
      try { for (const [id, p] of Object.entries((await this.api.getGroupMembersInfo(part)).profiles || {})) names.set(String(id).split("_")[0], p.zaloName || p.displayName || ""); } catch { /* xem ghi chú trên */ }
    }
    return names;
  }

  /**
   * Xin điện thoại gửi lại tin cũ, giống "Đồng bộ tin nhắn" của Zalo Web. Chủ tài khoản phải bấm đồng ý trên điện thoại.
   * Chỉ xin nội dung của các nhóm trong groupIds; các cuộc trò chuyện khác chỉ biết có tồn tại, không tải nội dung.
   */
  async phoneHistory(groupIds, from, onStep = () => {}) {
    const { runSyncSession, SyncTaskPriority, SyncDeviceStatus: S } = syncLib("session.cjs"), { decodeConversationChunk, decodeMessageChunk, SyncConversationType } = syncLib("proto.cjs"), { loadZProto } = syncLib("zproto.cjs");
    const steps = { [S.Idle]: "sleeping", [S.WaitingConfirm]: "confirm", [S.Active]: "receiving", [S.Confirmed]: "receiving", [S.BypassConfirmed]: "receiving" };
    const ctx = this.api.getContext(), zproto = await loadZProto(ctx), identity = zproto.generateKeyPair(), LIMIT = 2147483647;
    let index = 0;
    const run = (type, priority, queries) => runSyncSession(ctx, this.api.listener, zproto, identity, { type, priority, queries, index: index++, deviceName: "Chrome - Windows", confirmTimeout: 120000, batchTimeout: 60000, onDeviceStatus: s => { if (steps[s]) onStep(steps[s]); } });
    const real = async ids => { const out = new Map(); for (const part of chunk([...ids], 50)) for (const [k, v] of Object.entries((await this.api.decryptGlobalID(part)).data || {})) if (v) out.set(k, String(v)); return out; };

    const list = await run("conversation", SyncTaskPriority.High, [{ partition: "", from, to: Number.MAX_SAFE_INTEGER, limit: LIMIT }]);
    onStep("receiving");
    const groups = list.chunks.flatMap(c => decodeConversationChunk(c).conversations).filter(c => c.convType === SyncConversationType.Group);
    const ids = await real(new Set(groups.map(c => c.convId))), want = new Set(groupIds.map(String)), wanted = new Map();
    for (const c of groups) { const id = ids.get(c.convId); if (want.has(id)) wanted.set(`group/${c.convId}`, { id, to: c.lastTs }); }

    const raw = new Map();
    for (const part of chunk([...wanted], 30)) {
      const r = await run("message", SyncTaskPriority.Low, part.map(([partition, g]) => ({ partition, from, to: g.to, limit: LIMIT })));
      for (const c of r.chunks) for (const p of decodeMessageChunk(c).partitions) for (const m of p.messages) if (wanted.has(p.id)) raw.set(`${p.id}|${m.globalId !== "0" ? m.globalId : `c${m.clientId}`}`, { m, group: wanted.get(p.id).id });
    }
    const rows = [...raw.values()], senders = await real(new Set(rows.map(r => r.m.senderId).filter(Boolean))), names = await this.memberNames([...new Set(senders.values())]);
    return { groups_found: [...new Set([...wanted.values()].map(g => g.id))], messages: rows.map(({ m, group }) => { const uid = senders.get(m.senderId) || ""; return mapSynced(m, group, uid, names.get(uid)); }).filter(Boolean) };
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

module.exports = { ZcaAdapter, mapMessage, mapSynced };
