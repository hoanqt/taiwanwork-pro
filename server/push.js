/**
 * Báo việc về điện thoại cán bộ kể cả khi app đang đóng, chỉ có ở web hai tab (lần 8, chủ dự án duyệt lúc 01:32 ngày 01/01/2027).
 * Dùng chuẩn Web Push có sẵn trong trình duyệt, miễn phí: web gửi tới máy chủ của hãng trình duyệt (Google, Apple, Mozilla, Microsoft), hãng chuyển tới điện thoại.
 * Câu báo chỉ lấy trong SAY, không nhận chữ từ ngoài vào, nên không bao giờ có tên, số điện thoại khách, tên nhóm Zalo hay nội dung đơn. Muốn biết việc gì thì phải mở app và đăng nhập.
 * Người lao động bật nhắc lịch ngay trên trang riêng của họ thì cũng đi đường này (lần 9), máy của họ ghi dưới tên "hs:SỐ" và chỉ nhận các câu bắt đầu bằng my_.
 * Mỗi cán bộ tự bật trên từng máy. Tài khoản bị khóa thì không gửi nữa và xóa máy đã bật.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { encrypt, decrypt } = require("./security");

/** Khóa câu báo -> [tiêu đề, dòng dưới, trang mở ra khi bấm]. */
const SAY = {
  lead_new: ["Có khách mới cần gọi", "Mở app để xem và gọi lại.", "viec"],
  lead_moved: ["Anh/chị được giao thêm khách", "Mở app để xem.", "viec"],
  lead_due: ["Sắp tới giờ gọi khách", "Mở app để gọi, kẻo trễ hẹn.", "viec"],
  lead_comment: ["Có bình luận mới về khách anh/chị chăm sóc", "Mở app để xem.", "viec"],
  ask_new: ["Có cán bộ hỏi về đơn của anh/chị", "Mở Tổng quan để trả lời.", "overview"],
  ask_done: ["Câu hỏi của anh/chị đã có trả lời", "Mở Tổng quan để xem.", "overview"],
  twin_new: ["Có đơn mới giống đơn đang đăng", "Mở Tổng quan để chọn liên hệ người phụ trách hay đăng đơn của anh/chị.", "overview"],
  ticket_guest: ["Khách vừa gửi phản ánh", "Mở Phiếu hỗ trợ để giao người xử lý.", "phieu"],
  ticket_back: ["Một phiếu hỗ trợ cần quản lý giao người", "Mở Phiếu hỗ trợ để xem.", "phieu"],
  ticket_new: ["Anh/chị được giao một phiếu hỗ trợ", "Mở app để xử lý.", "phieu"],
  ticket_soon: ["Một phiếu hỗ trợ sắp hết hạn", "Mở app để xử lý.", "phieu"],
  ticket_late: ["Một phiếu hỗ trợ đã quá hạn", "Mở app để xử lý ngay.", "phieu"],
  task_new: ["Anh/chị được giao một việc", "Mở Việc hôm nay để xem.", "viec"],
  task_due: ["Tới giờ một việc đã hẹn", "Mở Việc hôm nay để xem.", "viec"],
  worker_agreed: ["Một người vừa đồng ý lập hồ sơ", "Mở Hồ sơ người lao động để điền tiếp.", "hoso"],
  worker_moved: ["Anh/chị được giao thêm hồ sơ người lao động", "Mở app để xem.", "hoso"],
  worker_ask: ["Người lao động vừa gửi yêu cầu", "Mở Phiếu hỗ trợ để xử lý.", "phieu"],
  worker_date_soon: ["Ngày mai có lịch của người lao động", "Mở Việc hôm nay để nhắc họ.", "viec"],
  worker_date: ["Sắp tới giờ một lịch của người lao động", "Mở Việc hôm nay để xem.", "viec"],
  worker_paper: ["Có giấy tờ sắp hoặc đã hết hạn", "Mở Việc hôm nay để xem giấy nào, của ai.", "viec"],
  my_date_new: ["Lịch hẹn của anh/chị vừa thay đổi", "Bấm để xem giờ và chỗ hẹn.", "hosotoi"],
  my_date_soon: ["Ngày mai anh/chị có lịch hẹn", "Bấm để xem giờ và chỗ hẹn.", "hosotoi"],
  my_date: ["Sắp tới giờ hẹn của anh/chị", "Bấm để xem giờ và chỗ hẹn.", "hosotoi"],
  my_paper: ["Một giấy tờ của anh/chị sắp hoặc đã hết hạn", "Bấm để xem giấy nào.", "hosotoi"],
  my_test: ["Báo thử thành công", "Máy này sẽ nhắc khi anh/chị sắp có lịch hẹn.", "hosotoi"],
  test: ["Báo thử thành công", "Máy này sẽ nhận báo khi có khách mới, sắp trễ hẹn, có người hỏi.", "viec"]
};
/** Chỉ gửi tới máy chủ của các hãng trình duyệt. Địa chỉ do trình duyệt đưa lên, không lọc thì có người lợi dụng để bắt web gọi đi nơi khác. */
const HOSTS = /^(?:fcm\.googleapis\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*push\.apple\.com|(?:[\w-]+\.)*notify\.windows\.com)$/;
const MAX_DEVICES = 5, TTL = 12 * 3600, VN = 7 * 3600e3;
const b64 = b => Buffer.from(b).toString("base64url"), un64 = s => Buffer.from(String(s || ""), "base64url");

/** Mã hóa câu báo cho đúng một máy theo chuẩn RFC 8291, 8188 (aes128gcm). Máy chủ của hãng chỉ chuyển, không đọc được. keys: chỉ dùng khi thử bằng mẫu của chuẩn. */
function seal(text, { p256dh, auth }, { salt = crypto.randomBytes(16), priv = null } = {}) {
  const ec = crypto.createECDH("prime256v1"); if (priv) ec.setPrivateKey(priv); else ec.generateKeys();
  const ua = un64(p256dh), as = ec.getPublicKey(), hkdf = (key, s, info, n) => Buffer.from(crypto.hkdfSync("sha256", key, s, info, n));
  const ikm = hkdf(ec.computeSecret(ua), un64(auth), Buffer.concat([Buffer.from("WebPush: info\0"), ua, as]), 32);
  const c = crypto.createCipheriv("aes-128-gcm", hkdf(ikm, salt, "Content-Encoding: aes128gcm\0", 16), hkdf(ikm, salt, "Content-Encoding: nonce\0", 12));
  const size = Buffer.alloc(5); size.writeUInt32BE(4096, 0); size[4] = as.length;
  return Buffer.concat([salt, size, as, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

class PushService {
  constructor({ db, settings, users, secretKey, send = (...a) => fetch(...a), log = () => {}, now = Date.now }) { Object.assign(this, { db, settings, users, key: secretKey, send, log, now, busy: Promise.resolve() }); }
  /** Khóa của web, tạo một lần rồi giữ: đổi khóa thì mọi máy phải bật lại. */
  _keys() {
    if (this.own) return this.own; const kept = this.settings.getRaw("push_keys"); if (kept) try { return (this.own = JSON.parse(decrypt(this.key, kept))); } catch { /* đổi khóa máy thì tạo lại */ }
    const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" }), jwk = privateKey.export({ format: "jwk" });
    this.own = { jwk, pub: b64(Buffer.concat([Buffer.from([4]), un64(jwk.x), un64(jwk.y)])) }; this.settings.setRaw("push_keys", encrypt(this.key, JSON.stringify(this.own))); return this.own;
  }
  /** Chữ ký chứng minh câu báo đến từ web này, chuẩn VAPID (RFC 8292). */
  _sign(aud, sub) {
    const { jwk, pub } = this._keys(), head = `${b64('{"typ":"JWT","alg":"ES256"}')}.${b64(JSON.stringify({ aud, exp: Math.floor(this.now() / 1000) + TTL, sub }))}`;
    return `vapid t=${head}.${b64(crypto.sign("sha256", Buffer.from(head), { key: crypto.createPrivateKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }))}, k=${pub}`;
  }
  _mark(endpoint) { return crypto.createHmac("sha256", this.key).update(`push:${endpoint}`).digest("hex"); }

  info(user) { return { key: this._keys().pub, devices: this.db.all("SELECT id, name, mark, created_at, ok_at FROM push_devices WHERE user_id=? ORDER BY id DESC", user.id).map(d => ({ id: d.id, name: d.name, mark: d.mark.slice(0, 16), created_at: d.created_at, ok_at: d.ok_at })) }; }
  /** Bật trên một máy. Máy đó đang bật cho người khác (hai người dùng chung máy) thì chuyển sang người mới đăng nhập. */
  add(user, { subscription: s, name } = {}, origin) {
    let u; try { u = new URL(String(s.endpoint)); } catch { throw new AppError(400, "Trình duyệt chưa đưa được địa chỉ nhận báo. Hãy thử lại.", "BAD_PUSH"); }
    const keys = s.keys || {}; if (u.protocol !== "https:" || u.port || !HOSTS.test(u.hostname) || u.href.length > 1000 || un64(keys.p256dh).length !== 65 || un64(keys.p256dh)[0] !== 4 || un64(keys.auth).length !== 16) throw new AppError(400, "Trình duyệt này chưa dùng được phần báo về điện thoại.", "BAD_PUSH");
    try { const e = crypto.createECDH("prime256v1"); e.generateKeys(); e.computeSecret(un64(keys.p256dh)); } catch { throw new AppError(400, "Trình duyệt này chưa dùng được phần báo về điện thoại.", "BAD_PUSH"); }
    const mark = this._mark(u.href), now = new Date(this.now()).toISOString();
    this.db.tx(() => {
      this.db.run("DELETE FROM push_devices WHERE mark=?", mark); this.db.insert("push_devices", { user_id: user.id, mark, data_enc: encrypt(this.key, JSON.stringify({ endpoint: u.href, p256dh: keys.p256dh, auth: keys.auth, origin })), name: String(name || "").replace(/[<>\u0000-\u001f]/g, " ").trim().slice(0, 60) || "Máy này", created_at: now });
      this.db.run("DELETE FROM push_devices WHERE user_id=? AND id NOT IN (SELECT id FROM push_devices WHERE user_id=? ORDER BY id DESC LIMIT ?)", user.id, user.id, MAX_DEVICES);
    });
    return { ...this.info(user), mark: mark.slice(0, 16) };
  }
  /** which: số thứ tự của máy trong danh sách, hoặc địa chỉ nhận báo của chính máy đang mở. */
  remove(user, { id = 0, endpoint = "" } = {}) { this.db.run("DELETE FROM push_devices WHERE user_id=? AND (id=? OR mark=?)", user.id, Number(id) || 0, endpoint ? this._mark(String(endpoint)) : ""); return this.info(user); }
  /** Người bị khóa tài khoản thì bỏ mọi máy của họ. Hồ sơ đã xóa, hoặc không còn máy nào đang mở trang riêng, thì bỏ máy của người lao động đó. */
  sweep() { this.db.run("DELETE FROM push_devices WHERE user_id NOT IN (SELECT id FROM users WHERE status='active') AND user_id NOT IN (SELECT 'hs:' || worker_id FROM worker_sessions)"); }

  /**
   * Gửi câu báo cho nhiều người. Chạy sau, không bắt việc chính phải chờ, hỏng thì thôi. side: bên của việc đó, để bấm vào là mở đúng bên.
   * Từ 21h30 đến 7h thì báo im lặng: vẫn nằm trong khay thông báo, máy không kêu.
   */
  tell(ids, what, side = "") {
    const say = SAY[what]; if (!say) throw new Error(`Chưa có câu báo ${what}`); const to = [...new Set(ids)].filter(Boolean); if (!to.length) return this.busy;
    const min = Math.floor(((this.now() + VN) % 86400e3) / 60e3), quiet = !/test$/.test(what) && (min >= 1290 || min < 420), body = JSON.stringify({ title: say[0], text: say[1], page: say[2], side, tag: what, quiet });
    const list = this.db.all("SELECT d.* FROM push_devices d LEFT JOIN users u ON u.id=d.user_id WHERE d.user_id IN (SELECT value FROM json_each(?)) AND (u.status='active' OR d.user_id LIKE 'hs:%')", JSON.stringify(to)).filter(d => d.user_id.startsWith("hs:") === what.startsWith("my_"));
    return (this.busy = this.busy.then(() => Promise.all(list.map(d => this._post(d, body, what)))).catch(err => { this.log("Báo về điện thoại lỗi:", err.message); }));
  }
  async _post(d, body, what) {
    let x; try { x = JSON.parse(decrypt(this.key, d.data_enc)); } catch { this.db.run("DELETE FROM push_devices WHERE id=?", d.id); return false; }
    try {
      const r = await this.send(x.endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15e3), headers: { Authorization: this._sign(new URL(x.endpoint).origin, x.origin), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(TTL), Urgency: "high", Topic: what.replace(/_/g, "-") }, body: seal(body, x) });
      if (r.status === 404 || r.status === 410) { this.db.run("DELETE FROM push_devices WHERE id=?", d.id); return false; } // máy đã gỡ app hoặc tắt báo
      if (r.status >= 300) { this.log(`Báo về điện thoại: hãng trả lời ${r.status}`); return false; }
      this.db.run("UPDATE push_devices SET ok_at=? WHERE id=?", new Date(this.now()).toISOString(), d.id); return true;
    } catch (err) { this.log("Báo về điện thoại chưa gửi được:", err.name); return false; }
  }
}

module.exports = { PushService, seal, SAY };
