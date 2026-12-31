/**
 * Cầu nối tới zca-js: thư viện KHÔNG chính thức, mô phỏng Zalo Web của tài khoản cá nhân.
 * Chỉ dùng các lệnh ĐỌC: đăng nhập QR, danh sách nhóm, tin trong nhóm. Không có lệnh gửi tin nào ở đây.
 */
const path = require("path");
const decoder = require("./zproto");
const { attachmentOf, download } = require("./files");
const { Zalo, LoginQRCallbackEventType: QR, ThreadType, CloseReason } = require("zca-js");

/** Phần đồng bộ từ điện thoại của zca-js. Dùng thẳng từng bước thay cho api.syncMessages, vì lệnh đó tải MỌI cuộc trò chuyện, kể cả chat riêng. */
const syncLib = f => require(path.join(path.dirname(require.resolve("zca-js")), "sync", f));
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

const bare = id => String(id || "").replace(/^g/, ""); // Zalo có chỗ ghi mã nhóm kèm chữ g ở đầu
const REQUEST_SYNC = 590, DEAF_MS = 10 * 60e3;
// Thư viện chỉ gọi điện thoại một lần rồi ngồi chờ. Lời gọi không tới nơi (Zalo chưa mở, máy vừa ngủ) thì mở Zalo sau đó cũng không thấy hộp hỏi.
// Nên im lặng là gọi lại: phút đầu cứ 10 giây một lần để vừa mở Zalo là thấy hộp hỏi, sau đó 20 giây một lần cho tới khoảng 4 phút.
const SILENT_MS = 10e3, SLOW_MS = 20e3, QUICK_CALLS = 6, IDLE_MS = 15e3, CONFIRM_MS = 180e3, CALL_MS = 240e3, ACK_MS = 8e3, PONG_MS = 4e3;
const QUIET = { logging: false, checkUpdate: false, selfListen: true };

/** Đưa tin nhắn của zca-js về dạng chung của hệ thống. Trả null nếu không phải tin nhóm. */
function mapMessage(m) {
  if (!m || m.type !== ThreadType.Group || !m.data || !m.threadId) return null;
  const d = m.data, c = d.content;
  const type = String(d.msgType || "");
  let kind = "text", text = "", file = null;
  if (typeof c === "string") text = c;
  else if (c && typeof c === "object") {
    kind = /photo|image|gif/.test(type) ? "image" : "other";
    text = [c.title, c.description].filter(x => typeof x === "string" && x.trim()).join("\n");
    if (kind !== "image" && text) kind = "text";
    file = attachmentOf(c, /photo|image/.test(type));
  }
  const ts = Number(d.ts);
  if (!d.msgId || !Number.isFinite(ts) || ts <= 0) return null;
  return { group_id: bare(m.threadId), msg_id: String(d.msgId), ts, sender_uid: String(d.uidFrom || ""), sender_name: String(d.dName || ""), kind, text: text.slice(0, 20000), ...(file ? { file } : {}) };
}

const PHOTO_TYPES = new Set([32, 37, 49]);
/** Tin lấy từ điện thoại có dạng khác tin trực tiếp: chữ nằm ở content, chú thích ảnh hay liên kết nằm ở content dạng JSON hoặc phần đính kèm. */
function mapSynced(m, groupId, uid, name) {
  const texts = [], add = v => { const t = typeof v === "string" ? v.trim() : ""; if (t && !texts.includes(t)) texts.push(t); };
  let json = null; if (/^\s*[{[]/.test(m.content || "")) { try { json = JSON.parse(m.content); } catch { /* chữ bình thường bắt đầu bằng ngoặc */ } }
  if (json && typeof json === "object") { add(json.title); add(json.description); add(json.msg); } else add(m.content);
  for (const a of (m.meta && m.meta.attachs) || []) { add(a.title); add(a.description); }
  const photo = PHOTO_TYPES.has(m.msgType), file = [json, ...((m.meta && m.meta.attachs) || [])].map(a => attachmentOf(a, photo)).find(Boolean);
  const id = m.globalId && m.globalId !== "0" ? m.globalId : `c${m.clientId}`, ts = Number(m.timestamp), text = texts.join("\n");
  if (id === "c0" || !Number.isFinite(ts) || ts <= 0) return null;
  return { group_id: String(groupId), msg_id: String(id), ts, sender_uid: String(uid || ""), sender_name: String(name || ""), kind: photo ? "image" : text ? "text" : "other", text: text.slice(0, 20000), ...(file ? { file } : {}) };
}

class ZcaSession {
  constructor(api, credentials) { this.api = api; this.credentials = credentials; this.heard = { since: Date.now(), group: 0, unreadable: 0, last_at: null }; this.tempKey = ""; this.syncSeen = []; this.ponged = false; this.nudge = null; }

  /** Tên và 3 số cuối của tài khoản đang nối, để người dùng biết phải mở Zalo nào. Không đưa cả số điện thoại ra ngoài. */
  async account() {
    const uid = String(this.api.getOwnId());
    try {
      const r = await this.api.fetchAccountInfo(), p = r.profile || r, digits = String(p.phoneNumber || "").replace(/\D/g, "");
      return { uid, name: p.displayName || p.zaloName || "", phone_tail: digits.length >= 9 ? digits.slice(-3) : null };
    } catch { return { uid, name: "", phone_tail: null }; }
  }

  /** Mã các nhóm tài khoản này đang tham gia, để biết nhóm đang dùng có thuộc tài khoản đang nối không. */
  async joinedIds() { return Object.keys((await this.api.getAllGroups()).gridVerMap || {}).map(bare); }

  currentCredentials() {
    try { const cookies = this.api.getCookie().toJSON().cookies; if (cookies && cookies.length) return { ...this.credentials, cookie: cookies }; } catch { /* giữ phiên cũ */ }
    return this.credentials;
  }

  async listGroups() {
    const ids = Object.keys((await this.api.getAllGroups()).gridVerMap || {});
    const out = [];
    for (let i = 0; i < ids.length; i += 50) {
      const info = await this.api.getGroupInfo(ids.slice(i, i + 50));
      for (const [id, g] of Object.entries(info.gridInfoMap || {})) out.push({ id: String(id), name: g.name || `Nhóm ${id}`, member_count: g.totalMember || null, global_id: g.globalId && String(g.globalId) !== "0" ? String(g.globalId) : "" });
    }
    return out;
  }

  /** Một trang tin (tối đa 50), từ mới về cũ. cursor = null là trang mới nhất. */
  async fetchPage(groupId, cursor) {
    try {
      const r = await this.api.getCloudMessage(groupId, cursor ? cursor.last : undefined, { isOld: cursor ? cursor.isOld : false });
      const messages = r.groupMsgs.map(mapMessage).filter(Boolean).filter(m => m.group_id === bare(groupId));
      const stuck = !r.groupMsgs.length && (r.isFiltered || (cursor && r.lastMsgId === cursor.last));
      return { messages, raw: r.groupMsgs.length, next: r.hasMore && !stuck ? { last: r.lastMsgId, isOld: r.isOld } : null };
    } catch (err) {
      if (err && Number(err.code) === -69) return { messages: [], raw: 0, next: null };
      throw err;
    }
  }

  /** Tải ảnh hay tệp đính kèm trong tin nhóm. */
  download(url, max) { return download(url, { max }); }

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
   * Hộp hỏi chỉ hiện trên điện thoại: Zalo không nhận yêu cầu này ở bản Zalo trên máy tính (TargetDevice của thư viện chỉ có Mobile).
   * Chỉ xin nội dung của các nhóm trong groupIds; các cuộc trò chuyện khác chỉ biết có tồn tại, không tải nội dung.
   */
  async phoneHistory(groupIds, from, onStep = () => {}) {
    const { runSyncSession, SyncTaskPriority, SyncDeviceStatus: S } = syncLib("session.cjs"), { decodeConversationChunk, decodeMessageChunk, SyncConversationType } = syncLib("proto.cjs");
    const steps = { [S.Idle]: "sleeping", [S.WaitingConfirm]: "confirm", [S.Active]: "receiving", [S.Confirmed]: "receiving", [S.BypassConfirmed]: "receiving" };
    const ctx = this.api.getContext(), [zproto] = await Promise.all([decoder.loadZProto(ctx), this._lively()]), identity = zproto.generateKeyPair(), LIMIT = 2147483647;
    let index = 0, key = this.tempKey, calls = 0, state = null; this.tempKey = ""; this.syncSeen = [];
    // Người dùng tích "Đồng bộ tin nhắn" lúc quét QR thì Zalo cho một khóa dùng một lần, gửi kèm để điện thoại không hỏi lại.
    let hear = null, syncId = "", nudged = false;
    const l = this.api.listener, line = { on: (ev, fn) => { hear = fn; l.on(ev, fn); }, off: l.off.bind(l), sendRequest: (cmd, sub, data, ms) => { if (cmd === REQUEST_SYNC) { syncId = data.syncId; if (key) data = { ...data, tempKey: key }; } return l.sendRequest(cmd, sub, data, cmd === REQUEST_SYNC ? ACK_MS : ms); } };
    const times = this.times || { silent: SILENT_MS, slow: SLOW_MS, idle: IDLE_MS, confirm: CONFIRM_MS, call: CALL_MS };
    // Người dùng vừa mở Zalo và bấm gọi lại: đóng lời gọi đang chờ như thể đã hủy, vòng lặp bên dưới gọi lại ngay. Điện thoại đã hiện hộp hỏi thì thôi.
    this.nudge = () => { if (nudged || !hear || !(state === null || state === S.Idle)) return false; nudged = true; hear({ act: "transfer_status", data: { syncId, status: S.UserCancel } }); return true; };
    const ask = (type, priority, queries) => {
      state = null; calls++;
      return runSyncSession(ctx, line, zproto, identity, {
        type, priority, queries, index, deviceName: "Chrome - Windows", batchTimeout: 60000,
        // Thư viện đọc lại số này mỗi khi điện thoại báo trạng thái: chưa đáp thì chờ ngắn để gọi lại, đang hỏi người dùng thì chờ lâu.
        get confirmTimeout() { return state === null ? (calls > QUICK_CALLS && times.slow) || times.silent : state === S.Idle ? times.idle : times.confirm; },
        onDeviceStatus: s => { if (nudged) return; state = s; key = ""; if (steps[s]) onStep(steps[s]); }
      });
    };
    const run = async (...a) => {
      const until = Date.now() + times.call;
      for (let kept = 0; ;) {
        try { const r = await ask(...a); index++; return r; }
        catch (err) {
          if (nudged) { nudged = false; onStep("calling"); continue; }
          if (/did not answer|did not come back/.test(err.message) && Date.now() < until) { onStep(state === S.Idle ? "sleeping" : "silent"); continue; }
          // Zalo có lúc không nhận yêu cầu đầu tiên. Thử lại một lần; vẫn im thì đường truyền đã kẹt, ngắt để web tự nối lại.
          if (/Request timed out/.test(err.message) && !kept++) { await new Promise(r => setTimeout(r, this.retryWait ?? 1000)); continue; }
          if (/Request timed out/.test(err.message) && l.ws) l.ws.terminate();
          err.trace = `đã gọi ${calls} lần, điện thoại báo: ${this.syncSeen.join(" ") || "không gì cả"}`; throw err;
        }
      }
    };
    const real = async ids => { const out = new Map(); for (const part of chunk([...ids], 50)) for (const [k, v] of Object.entries((await this.api.decryptGlobalID(part)).data || {})) if (v) out.set(k, String(v)); return out; };

    let list; try { list = await run("conversation", SyncTaskPriority.High, [{ partition: "", from, to: Number.MAX_SAFE_INTEGER, limit: LIMIT }]); } finally { this.nudge = null; }
    onStep("receiving");
    const groups = list.chunks.flatMap(c => decodeConversationChunk(c).conversations).filter(c => c.convType === SyncConversationType.Group);
    const ids = await real(new Set(groups.map(c => c.convId))), want = new Map(groupIds.map(g => [bare(g), String(g)])), wanted = new Map();
    for (const c of groups) { const id = want.get(bare(ids.get(c.convId))); if (id) wanted.set(`group/${c.convId}`, { id, to: c.lastTs }); }

    const raw = new Map();
    for (const part of chunk([...wanted], 30)) {
      const r = await run("message", SyncTaskPriority.Low, part.map(([partition, g]) => ({ partition, from, to: g.to, limit: LIMIT })));
      for (const c of r.chunks) for (const p of decodeMessageChunk(c).partitions) for (const m of p.messages) if (wanted.has(p.id)) raw.set(`${p.id}|${m.globalId !== "0" ? m.globalId : `c${m.clientId}`}`, { m, group: wanted.get(p.id).id });
    }
    const rows = [...raw.values()], senders = await real(new Set(rows.map(r => r.m.senderId).filter(Boolean))), names = await this.memberNames([...new Set(senders.values())]);
    return { info: `điện thoại có ${groups.length} nhóm, dịch được ${ids.size} mã, khớp ${wanted.size} nhóm, ${rows.length} tin`, groups_found: [...new Set([...wanted.values()].map(g => g.id))], messages: rows.map(({ m, group }) => { const uid = senders.get(m.senderId) || ""; return mapSynced(m, group, uid, names.get(uid)); }).filter(Boolean) };
  }

  /** Đường truyền tới Zalo đang mở. */
  ready() { const ws = this.api.listener.ws; return !!ws && ws.readyState === 1; }

  /** Gọi điện thoại lại ngay, không chờ hết nhịp. Trả false khi không còn gì phải gọi. */
  recall() { return !!(this.nudge && this.nudge()); }

  /**
   * Đường truyền có thể đã chết mà chưa ai biết, khi đó lời gọi đầu tiên chờ vô ích. Thử một nhịp trước khi gọi; không đáp thì ngắt để web nối lại.
   * Chỉ thử khi đã từng nghe Zalo đáp nhịp, để khỏi ngắt nhầm một đường truyền đang tốt.
   */
  _lively() {
    const ws = this.api.listener.ws; if (!this.ponged || !ws || ws.readyState !== 1) return null;
    return new Promise((ok, no) => {
      const wait = setTimeout(() => { ws.terminate(); no(new Error("Request timed out (đường truyền không đáp)")); }, this.pongWait ?? PONG_MS);
      ws.once("pong", () => { clearTimeout(wait); ok(); }); try { ws.ping(); } catch { /* hết giờ thì ngắt */ }
    });
  }

  /** Nạp sẵn bộ giải mã tin cũ và thử, để biết hỏng trước khi người dùng cần tới. */
  async checkPhoneSync() { return (await decoder.loadZProto(this.api.getContext())).name; }

  listen({ onMessage, onConnected, onClosed, onSyncOffer = () => {} }) {
    const l = this.api.listener; let beat = Date.now();
    l.on("connected", () => {
      const ws = l.ws; beat = Date.now(); if (ws && ws.on) { ws.on("message", () => { beat = Date.now(); }); ws.on("pong", () => { beat = Date.now(); this.ponged = true; }); }
      onConnected();
    });
    // Máy ngủ dậy hoặc đổi mạng có thể để lại kết nối chết mà không báo. Quá lâu không nghe thấy gì thì ngắt để nối lại.
    this.watch = setInterval(() => { const ws = l.ws; if (!ws || ws.readyState !== 1) return; if (Date.now() - beat > DEAF_MS) ws.terminate(); else try { ws.ping(); } catch { /* đang đóng */ } }, 60e3); this.watch.unref();
    l.on("sync_event", e => {
      const d = e.data || {}, k = d.temp_key || d.tempKey; if (this.syncSeen.length < 40) this.syncSeen.push(`${e.act}${d.status === undefined ? "" : `:${d.status}`}`);
      if (e.act === "transfer_after_login" && k) { this.tempKey = String(k); onSyncOffer(); }
    });
    l.on("message", m => {
      const x = mapMessage(m), group = m && m.type === ThreadType.Group;
      if (group) { this.heard.group++; this.heard.last_at = Date.now(); if (!x) this.heard.unreadable++; }
      if (x) onMessage(x);
    });
    l.on("error", () => { /* "closed" sẽ đến sau */ });
    l.on("closed", code => onClosed(code === CloseReason.DuplicateConnection ? "duplicate" : code === CloseReason.KickConnection ? "kicked" : code === CloseReason.ManualClosure ? "manual" : "network"));
    l.start({ retryOnClose: true });
  }
  stop() { clearInterval(this.watch); try { this.api.listener.stop(); } catch { /* đã dừng */ } }
}

/** Mỗi mã chỉ sống 100 giây. Người quét đang cầm điện thoại khác nên không bấm lấy mã mới được: web tự đổi mã trong 10 phút. */
const LOGIN_MS = 10 * 60e3, RETRY_MS = 2000, DROPS = 5;
/** Đường truyền đứt lúc chờ quét. Thư viện coi đó là hỏng cả lượt đăng nhập, ở đây thì lấy mã khác rồi chờ tiếp. */
const DROPPED = /Cannot get (scan|confirm) result|Cannot get API login version|Unable to generate QRCode|fetch failed|terminated|socket|network/i;
/** Zalo trả mã này sau lần quét đầu khi nick đòi quét thêm mã thứ hai. */
const NEED_SECOND = 4;

class ZcaAdapter {
  constructor() { this.job = null; }

  async loginQr({ onQr, onScanned, onExpired, onDeclined, onSecond = () => {} }) {
    this.cancelQr(); const job = this.job = { off: false, abort: null }, until = Date.now() + (this.loginMs ?? LOGIN_MS);
    for (let drops = 0; ;) {
      let credentials = null, final = false; const end = (tell, ev) => { final = true; tell(); ev.actions.abort(); };
      try {
        const api = await new Zalo(QUIET).loginQR({}, ev => {
          if (ev.type === QR.QRCodeGenerated) { job.abort = ev.actions.abort; if (job.off) ev.actions.abort(); else onQr(`data:image/png;base64,${ev.data.image}`); }
          else if (job.off) { if (ev.actions) ev.actions.abort(); }
          else if (ev.type === QR.QRCodeScanned) { if (Number(ev.data.status) === NEED_SECOND) end(onSecond, ev); else onScanned(ev.data.display_name); }
          else if (ev.type === QR.QRCodeExpired) { if (Date.now() < until) ev.actions.retry(); else end(onExpired, ev); }
          else if (ev.type === QR.QRCodeDeclined) end(onDeclined, ev);
          else if (ev.type === QR.GotLoginInfo) credentials = { cookie: ev.data.cookie, imei: ev.data.imei, userAgent: ev.data.userAgent };
        });
        if (this.job === job) this.job = null;
        return new ZcaSession(api, credentials);
      } catch (err) {
        if (job.off || final || credentials || !DROPPED.test(err.message) || ++drops > DROPS || Date.now() > until) throw err;
        await new Promise(r => setTimeout(r, this.retryMs ?? RETRY_MS)); if (job.off) throw err;
      }
    }
  }
  cancelQr() { const job = this.job; this.job = null; if (job) { job.off = true; if (job.abort) job.abort(); } }

  async restore(credentials) { return new ZcaSession(await new Zalo(QUIET).login(credentials), credentials); }
}

module.exports = { ZcaAdapter, mapMessage, mapSynced };
