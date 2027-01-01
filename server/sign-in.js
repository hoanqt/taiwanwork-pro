/**
 * Phần đăng nhập thêm của web hai tab (nâng cấp lần 2, duyệt 21:27 ngày 31/12/2026). Web chính không dùng tệp này.
 * - Link dùng một lần để người mới tự đặt mật khẩu. Web chỉ lưu mã băm của link, hết hạn sau 72 giờ, tạo link mới thì link cũ mất tác dụng.
 * - Nhật ký ghi lần đăng nhập sai. Không ghi số điện thoại hay mật khẩu người ta gõ, vì có thể là số của người ngoài.
 * - Máy lạ: mỗi máy giữ một mã ngẫu nhiên do trình duyệt tự tạo, máy chủ chỉ lưu mã băm. Đăng nhập từ máy chưa gặp thì báo Super Admin.
 * - Mã 6 số cho Super Admin, mặc định tắt, ai muốn thì tự bật. Khóa của mã được mã hóa khi lưu, mã dự phòng chỉ lưu bản băm.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { hashPassword, assertStrongPassword, newToken, hashToken, encrypt, decrypt, RateLimiter } = require("./security");
const { sideOf } = require("./users");
const { roleOf, ROLES_TWO } = require("./permissions");
const totp = require("./totp");
const { qrImage } = require("./qr");

const HOUR = 3600e3, LINK_HOURS = 72, QUIET = 15 * 60e3, KEEP_DEVICES = 30, SPARES = 10, ISSUER = "QL Dai Au", STRANGER = { id: null, name: "(chưa đăng nhập)" };
const gone = () => new AppError(410, "Link này đã dùng rồi, đã hết hạn hoặc đã có link mới thay. Nhờ Super Admin gửi link khác.", "LINK_GONE");

/** Tên máy cho người đọc, đoán từ thông tin trình duyệt tự khai. */
function machineName(ua) {
  const s = String(ua || ""), os = /iPhone/.test(s) ? "iPhone" : /iPad/.test(s) ? "iPad" : /Android/.test(s) ? "Điện thoại Android" : /Windows/.test(s) ? "Máy Windows" : /Mac OS X/.test(s) ? "Máy Mac" : /Linux/.test(s) ? "Máy Linux" : "Máy không rõ loại";
  const app = /Zalo/i.test(s) ? "Zalo" : /EdgA?\//.test(s) ? "Edge" : /SamsungBrowser/.test(s) ? "Samsung Internet" : /coc_coc/i.test(s) ? "Cốc Cốc" : /FxiOS|Firefox/.test(s) ? "Firefox" : /CriOS|Chrome/.test(s) ? "Chrome" : /Safari/.test(s) ? "Safari" : ""; return app ? `${os}, ${app}` : os;
}

class SignIn {
  constructor({ db, audit, users, secretKey, now = Date.now }) {
    Object.assign(this, { db, audit, users, secretKey, now }); this.told = new Map();
    this.codeTries = new RateLimiter({ max: 5, windowMs: 15 * 60e3, now }); users.signIn = this;
  }
  _iso(t = this.now()) { return new Date(t).toISOString(); }

  // ---------- Nhật ký đăng nhập sai ----------
  /** Cùng tài khoản, cùng địa chỉ mạng thì 15 phút ghi một dòng, để người phá không làm đầy nhật ký. blocked: đã sai quá số lần cho phép. */
  failed(user, ip, blocked = false, why = "sai mật khẩu") {
    const k = `${user ? user.id : ""}|${ip}|${blocked}|${why}`, now = this.now(); if (now - (this.told.get(k) ?? -Infinity) < QUIET) return;
    if (this.told.size > 5000) for (const [x, at] of this.told) if (now - at >= QUIET) this.told.delete(x); if (this.told.size > 10000) return; this.told.set(k, now);
    this.audit.write({ ...STRANGER, ip }, blocked ? "Đăng nhập sai nhiều lần, tạm chặn" : "Đăng nhập sai", user ? `${user.name}: ${blocked ? "sai quá số lần cho phép" : why}` : "Số điện thoại không có trong danh sách tài khoản", null, null, user ? sideOf(user.market) : "dai_loan");
  }

  // ---------- Máy lạ ----------
  _device(may) { const s = String(may || ""); return /^[\w-]{20,64}$/.test(s) ? hashToken("may|" + s) : ""; }
  deviceOf(token) { return (this.db.get("SELECT device FROM sessions WHERE token_hash=?", hashToken(token || "")) || {}).device || ""; }
  _known(userId, device) { return !!device && !!this.db.get("SELECT 1 AS x FROM user_devices WHERE user_id=? AND device=?", userId, device); }
  _remember(userId, device, label) {
    if (!device) return; const t = this._iso();
    this.db.run("INSERT INTO user_devices (user_id,device,label,first_seen_at,last_seen_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id,device) DO UPDATE SET last_seen_at=excluded.last_seen_at, label=excluded.label", userId, device, label, t, t);
    this.db.run("DELETE FROM user_devices WHERE user_id=? AND device NOT IN (SELECT device FROM user_devices WHERE user_id=? ORDER BY last_seen_at DESC LIMIT ?)", userId, userId, KEEP_DEVICES);
  }
  /** Vừa đăng nhập đúng. Máy đầu tiên của một tài khoản thì chỉ ghi nhớ; từ máy thứ hai trở đi, chưa gặp thì báo. Trả về mã băm của máy để gắn vào phiên. */
  arrive(user, { may = "", ip = "", userAgent = "" }) {
    const device = this._device(may), label = machineName(userAgent);
    if (this._known(user.id, device) || (device && !this.db.get("SELECT 1 AS x FROM user_devices WHERE user_id=?", user.id))) { this._remember(user.id, device, label); return device; }
    if (!device && !this.db.get("SELECT 1 AS x FROM user_devices WHERE user_id=?", user.id)) return "";
    if (!this.db.get("SELECT 1 AS x FROM login_alerts WHERE user_id=? AND device=? AND answer='' AND (device<>'' OR ip=?)", user.id, device, ip)) {
      this.db.insert("login_alerts", { at: this._iso(), user_id: user.id, device, label, ip }); this.audit.write({ ...user, ip }, "Đăng nhập từ máy lạ", label, null, null, sideOf(user.market));
    }
    return device;
  }
  /** Trang quản trị mở lên thì báo mã máy. Phiên có từ trước khi có phần này: coi là máy quen. Phiên mở từ web kia sang: xét như vừa đăng nhập. */
  meet(user, token, { may = "", ip = "", userAgent = "" }) {
    const h = hashToken(token), s = this.db.get("SELECT device FROM sessions WHERE token_hash=?", h), device = this._device(may); if (!s || !device) return;
    if (s.device === "cu") this._remember(user.id, device, machineName(userAgent)); else if (!s.device) this.arrive(user, { may, ip, userAgent }); else return;
    this.db.run("UPDATE sessions SET device=? WHERE token_hash=?", device, h);
  }
  waiting() { return this.db.get("SELECT COUNT(*) AS n FROM login_alerts WHERE answer=''").n; }
  alerts(actor, token) {
    const here = (this.db.get("SELECT device FROM sessions WHERE token_hash=?", hashToken(token)) || {}).device || "";
    return this.db.all("SELECT a.*, u.name, u.role, u.duty, u.status FROM login_alerts a JOIN users u ON u.id=a.user_id ORDER BY a.answer='' DESC, a.id DESC LIMIT 20").map(a => ({ id: a.id, at: a.at, name: a.name, role_name: ROLES_TWO[roleOf(a)], label: a.label, ip: a.ip, answer: a.answer, done_by: a.done_by, done_at: a.done_at, mine: a.user_id === actor.id, wait: !a.answer && this._selfOnly(actor, a, here) }));
  }
  /** Người vừa đăng nhập bằng máy lạ không tự xác nhận ngay trên chính máy đó, nếu không kẻ có mật khẩu sẽ tự xóa lời báo. Đủ một ngày thì được, để công ty chỉ có một Super Admin không bị kẹt. */
  _selfOnly(actor, a, here) { return a.user_id === actor.id && (!a.device || a.device === here) && this.now() - Date.parse(a.at) < 24 * HOUR; }
  /** good: đúng người, từ nay là máy quen. Không đúng: tài khoản của người khác thì khóa lại; của chính mình thì đăng xuất mọi máy khác. */
  answer(actor, id, good, token) {
    return this.db.tx(() => {
      const a = this.db.get("SELECT * FROM login_alerts WHERE id=?", Number(id) || 0); if (!a || a.answer) throw new AppError(409, "Lần đăng nhập này đã có người xem rồi. Hãy tải lại trang.");
      const u = this.users.byId(a.user_id), mine = a.user_id === actor.id, here = (this.db.get("SELECT device FROM sessions WHERE token_hash=?", hashToken(token)) || {}).device || "";
      if (good && this._selfOnly(actor, a, here)) throw new AppError(403, "Đây chính là máy đang dùng. Hãy xác nhận trên máy quen của anh/chị, nhờ Super Admin khác, hoặc chờ đủ 24 giờ.", "SAME_DEVICE");
      if (!good && mine && a.device && a.device === here) throw new AppError(400, "Đây chính là máy đang dùng. Không phải anh/chị đăng nhập thì mở trang này trên máy quen rồi bấm ở đó.", "SAME_DEVICE");
      this.db.update("login_alerts", { answer: good ? "ok" : "bad", done_by: actor.name, done_at: this._iso() }, "id=?", a.id);
      if (good) this._remember(a.user_id, a.device, a.label);
      else if (mine) { this.db.run("DELETE FROM sessions WHERE user_id=? AND token_hash<>?", u.id, hashToken(token)); this.users.passkeys.drop(u.id, a.device); }
      else { this.db.run("DELETE FROM sessions WHERE user_id=?", u.id); if (u.status === "active") this.users.update(actor, u.id, { status: "locked" }); }
      this.audit.write(actor, good ? "Xác nhận máy lạ là đúng người" : "Báo máy lạ không phải của người này", `${u.name}: ${a.label}`, null, null, sideOf(u.market));
      return { ok: true, locked: !good && !mine, signed_out: !good && mine };
    });
  }

  // ---------- Link đặt mật khẩu ----------
  /** Trả về mã của link đúng một lần, web không xem lại được nữa. */
  makeLink(actor, id) {
    const u = this.users.byId(String(id)); if (!u) throw new AppError(404, "Không tìm thấy tài khoản."); if (u.id === actor.id) throw new AppError(400, "Hãy dùng mục Đổi mật khẩu cho tài khoản của bạn."); if (u.status !== "active") throw new AppError(400, "Tài khoản đang bị khóa. Mở khóa trước rồi tạo link.");
    const token = newToken(), until = this._iso(this.now() + LINK_HOURS * HOUR);
    this.db.tx(() => { this.dropLinks(u.id); this.db.insert("user_links", { token_hash: hashToken(token), user_id: u.id, created_by: actor.name, created_at: this._iso(), expires_at: until }); this.audit.write(actor, "Tạo link đặt mật khẩu", `${u.name} (${u.phone})`, null, null, sideOf(u.market)); });
    return { token, expires_at: until, hours: LINK_HOURS, name: u.name, phone: u.phone };
  }
  dropLinks(id) { this.db.run("DELETE FROM user_links WHERE user_id=?", id); }
  links() { return new Map(this.db.all("SELECT user_id, expires_at FROM user_links WHERE expires_at>?", this._iso()).map(l => [l.user_id, l.expires_at])); }
  _link(token) {
    const l = this.db.get("SELECT * FROM user_links WHERE token_hash=?", hashToken(String(token || ""))), u = l && l.expires_at > this._iso() ? this.users.byId(l.user_id) : null; if (!u || u.status !== "active") throw gone(); return { l, u };
  }
  checkLink(token) { const { l, u } = this._link(token); return { name: u.name, phone_tail: u.phone.slice(-3), expires_at: l.expires_at }; }
  async useLink(token, password, ip = "") {
    const { l, u } = this._link(token); assertStrongPassword(password, u.phone); const hash = await hashPassword(password);
    this.db.tx(() => {
      if (!this.db.run("DELETE FROM user_links WHERE token_hash=?", l.token_hash).changes || this.users.byId(u.id).status !== "active") throw gone(); // hai người bấm cùng lúc thì chỉ người đầu được
      this.db.update("users", { password_hash: hash, must_change_password: 0, updated_at: this._iso() }, "id=?", u.id); this.db.run("DELETE FROM sessions WHERE user_id=?", u.id); this.users.passkeys.drop(u.id);
      this.audit.write({ ...u, ip }, "Tự đặt mật khẩu bằng link", "", null, null, sideOf(u.market));
    });
    this.users.loginAnywhere.reset(u.phone); return { phone: u.phone, name: u.name };
  }

  // ---------- Mã 6 số ----------
  _code(id) { return this.db.get("SELECT * FROM user_codes WHERE user_id=?", id) || null; }
  codeOn(id) { const c = this._code(id); return !!(c && c.on_at); }
  codesOn() { return new Set(this.db.all("SELECT user_id FROM user_codes WHERE on_at IS NOT NULL").map(c => c.user_id)); }
  codeView(user) { const c = this._code(user.id); return { on: !!(c && c.on_at), since: c ? c.on_at : null, spare_left: c && c.on_at ? JSON.parse(c.spare_json).length : 0 }; }
  _secret(c) { try { return Buffer.from(decrypt(this.secretKey, c.secret_enc), "base64"); } catch { throw new AppError(503, "Không đọc được khóa của mã 6 số, có thể vì dữ liệu vừa chuyển sang máy khác. Dùng công cụ cứu hộ trên máy giữ web để tắt mã.", "CODE_BROKEN"); } }
  _spare(id, code) { return crypto.createHmac("sha256", this.secretKey).update(`${id}|${String(code).toUpperCase().replace(/[^0-9A-Z]/g, "")}`).digest("hex"); }
  /** Đúng mã trên điện thoại, hoặc một mã dự phòng chưa dùng. Dùng rồi thì mất. */
  _pass(c, code) {
    const step = totp.verify(this._secret(c), code, this.now(), c.last_step); if (step) return this.db.run("UPDATE user_codes SET last_step=? WHERE user_id=? AND last_step<?", step, c.user_id, step).changes ? "code" : "";
    const h = this._spare(c.user_id, code), left = JSON.parse(c.spare_json); if (!left.includes(h)) return ""; this.db.update("user_codes", { spare_json: JSON.stringify(left.filter(x => x !== h)) }, "user_id=?", c.user_id); return "spare";
  }
  _try(user, c, code, ip) {
    const key = "code:" + user.id; if (this.codeTries.blocked(key)) { this.failed(user, ip, true, "sai mã 6 số"); throw new AppError(429, `Nhập sai mã nhiều lần. Thử lại sau ${this.codeTries.retryMinutes(key)} phút.`, "TOO_MANY_ATTEMPTS"); }
    this.codeTries.hit(key); const how = this._pass(c, code); if (!how) { this.failed(user, ip, false, "đúng mật khẩu nhưng sai mã 6 số"); throw new AppError(401, "Mã 6 số không đúng hoặc đã dùng rồi. Chờ mã mới trên điện thoại rồi nhập lại.", "BAD_CODE"); }
    this.codeTries.reset(key); return how;
  }
  /** Gọi sau khi mật khẩu đã đúng. Chưa bật mã thì qua luôn. */
  checkCode(user, code, ip) {
    const c = this._code(user.id); if (!c || !c.on_at) return; if (!String(code || "").trim()) throw new AppError(401, "Nhập mã 6 số trên ứng dụng xác thực ở điện thoại của anh/chị.", "NEED_CODE");
    if (this._try(user, c, code, ip) === "spare") this.audit.write({ ...user, ip }, "Dùng một mã dự phòng để đăng nhập", `còn ${JSON.parse(this._code(user.id).spare_json).length} mã`);
  }
  _admin(user) { if (user.role !== "super_admin") throw new AppError(403, "Mã 6 số chỉ dành cho Super Admin.", "FORBIDDEN"); }
  /** Bước 1: hỏi lại mật khẩu, đưa khóa để gắn vào ứng dụng trên điện thoại. Chưa có hiệu lực cho tới khi nhập đúng một mã. */
  async codeStart(user, password) {
    this._admin(user); if (this.codeOn(user.id)) throw new AppError(409, "Mã 6 số đang bật rồi."); await this.users.confirmPassword(user, password);
    const secret = totp.newSecret(), uri = totp.uri(secret, ISSUER, `...${user.phone.slice(-3)}`); if (this.codeOn(user.id)) throw new AppError(409, "Mã 6 số đang bật rồi.");
    this.db.run("DELETE FROM user_codes WHERE user_id=?", user.id); this.db.insert("user_codes", { user_id: user.id, secret_enc: encrypt(this.secretKey, secret.toString("base64")) });
    return { secret: totp.base32(secret).match(/.{1,4}/g).join(" "), uri, qr: qrImage(uri) };
  }
  /** Bước 2: nhập đúng mã thì bật, trả về 10 mã dự phòng đúng một lần, đăng xuất các máy khác. */
  codeConfirm(user, code, token) {
    this._admin(user); const c = this._code(user.id); if (!c || c.on_at) throw new AppError(409, "Hãy bấm Bật mã 6 số lại từ đầu."); this._try(user, c, code, user.ip || "");
    const abc = "23456789ABCDEFGHJKMNPQRSTVWXYZ", spare = Array.from({ length: SPARES }, () => Array.from({ length: 8 }, () => abc[crypto.randomInt(abc.length)]).join("").replace(/^(.{4})/, "$1-"));
    this.db.tx(() => { this.db.update("user_codes", { on_at: this._iso(), spare_json: JSON.stringify(spare.map(s => this._spare(user.id, s))) }, "user_id=?", user.id); this.db.run("DELETE FROM sessions WHERE user_id=? AND token_hash<>?", user.id, hashToken(token)); this.audit.write(user, "Bật mã 6 số khi đăng nhập"); });
    return { spare, ...this.codeView(user) };
  }
  async codeStop(user, password, code) {
    const c = this._code(user.id); if (!c || !c.on_at) throw new AppError(409, "Mã 6 số đang tắt."); await this.users.confirmPassword(user, password); this._try(user, c, code, user.ip || "");
    this.db.tx(() => { this.db.run("DELETE FROM user_codes WHERE user_id=?", user.id); this.audit.write(user, "Tắt mã 6 số khi đăng nhập"); }); return this.codeView(user);
  }
  /** Super Admin khác tắt giúp khi người đó mất điện thoại và hết mã dự phòng. */
  codeClear(actor, id) {
    const u = this.users.byId(String(id)); if (!u) throw new AppError(404, "Không tìm thấy tài khoản."); if (u.id === actor.id) throw new AppError(400, "Tắt mã của mình ở mục Tài khoản của tôi."); if (!this.codeOn(u.id)) throw new AppError(409, "Tài khoản này đang không bật mã 6 số.");
    this.db.tx(() => { this.db.run("DELETE FROM user_codes WHERE user_id=?", u.id); this.audit.write(actor, "Tắt mã 6 số của tài khoản", `${u.name} (${u.phone})`, null, null, sideOf(u.market)); });
  }

  // ---------- Khi tài khoản đổi ----------
  /** Khóa tài khoản thì link đang chờ hết tác dụng. Không còn là Super Admin thì bỏ mã 6 số, vì người đó không có chỗ để tự tắt. */
  changed(before, after) { if (after.status === "locked") { this.dropLinks(after.id); this.users.passkeys.drop(after.id); } if (after.role !== "super_admin") this.db.run("DELETE FROM user_codes WHERE user_id=?", after.id); }
  /** Dọn link hết hạn, lời báo đã xem quá 180 ngày, máy không dùng quá một năm. */
  purge() {
    const ago = d => this._iso(this.now() - d * 24 * HOUR); this.db.run("DELETE FROM user_links WHERE expires_at<?", this._iso());
    this.db.run("DELETE FROM login_alerts WHERE answer<>'' AND at<?", ago(180)); this.db.run("DELETE FROM user_devices WHERE last_seen_at<?", ago(365));
  }
}
module.exports = { SignIn, machineName, LINK_HOURS };
