/**
 * Đăng nhập bằng vân tay, khuôn mặt hoặc mã khóa màn hình của chính máy đang cầm (chuẩn WebAuthn), chỉ web hai tab. Ai muốn thì tự bật, mật khẩu vẫn dùng được.
 * - Vân tay, khuôn mặt không rời khỏi máy. Web chỉ giữ một khóa công khai, người có dữ liệu của web cũng không đăng nhập được bằng khóa đó.
 * - Bật phải nhập lại mật khẩu. Cấp lại mật khẩu, khóa tài khoản, hay báo máy lạ thì khóa của máy bị bỏ theo; tự đổi mật khẩu thì các máy khác phải bật lại.
 * - Chỉ thay cho mật khẩu: ai bật mã 6 số thì vẫn phải nhập mã.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { sideOf } = require("./users");

const LIVE = 5 * 60e3, MAX_WAIT = 2000, MAX_KEYS = 5, NO = "Máy này chưa xác nhận được. Hãy đăng nhập bằng mật khẩu, rồi vào Tài khoản của tôi bật lại.";
const sha = v => crypto.createHash("sha256").update(v).digest(), b64 = v => Buffer.from(v).toString("base64url"), raw = v => Buffer.from(String(v || ""), "base64url");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b), bad = (m = NO, code = "BAD_KEY") => new AppError(401, m, code);

/** Khóa công khai máy gửi lên phải đúng một trong ba loại đã khai lúc bật: EC P-256 (-7), Ed25519 (-8), RSA từ 2048 bit (-257). */
function readKey(der, alg) {
  let k; try { k = crypto.createPublicKey({ key: der, format: "der", type: "spki" }); } catch { throw bad(); } const d = k.asymmetricKeyDetails || {};
  if (!((alg === -7 && k.asymmetricKeyType === "ec" && d.namedCurve === "prime256v1") || (alg === -8 && k.asymmetricKeyType === "ed25519") || (alg === -257 && k.asymmetricKeyType === "rsa" && d.modulusLength >= 2048))) throw bad(); return k;
}

class Passkeys {
  constructor({ db, audit, users, signIn, now = Date.now }) { Object.assign(this, { db, audit, users, signIn, now }); this.wait = new Map(); users.passkeys = this; }
  _iso() { return new Date(this.now()).toISOString(); }
  /** Câu đố dùng một lần. who: người đang bật; trống là lượt đăng nhập. */
  _ask(who = "") {
    const t = this.now(); for (const [k, w] of this.wait) if (w.until <= t) this.wait.delete(k); while (this.wait.size >= MAX_WAIT) this.wait.delete(this.wait.keys().next().value);
    const c = b64(crypto.randomBytes(32)); this.wait.set(c, { who, until: t + LIVE }); return c;
  }
  /** Câu trả lời phải đúng việc, đúng câu đố vừa đưa, đúng địa chỉ web, và máy đã hỏi vân tay hay mã khóa màn hình. */
  _check({ client_data, auth_data }, type, who, origin) {
    const client = raw(client_data), auth = raw(auth_data); let c; try { c = JSON.parse(client.toString("utf8")); } catch { throw bad(); } if (!c || typeof c !== "object") throw bad();
    const w = this.wait.get(String(c.challenge)); if (!w || w.until <= this.now() || w.who !== who) throw bad("Đã quá 5 phút hoặc lượt này dùng rồi. Hãy bấm lại.", "KEY_LATE");
    if (c.type !== type || c.origin !== origin || c.crossOrigin === true || auth.length < 37 || !same(auth.subarray(0, 32), sha(new URL(origin).hostname)) || (auth[32] & 5) !== 5) { this.wait.delete(c.challenge); throw bad(); }
    return { client, auth, challenge: c.challenge, count: auth.readUInt32BE(33) };
  }

  list(user) { return this.db.all("SELECT id, label, created_at, used_at FROM passkeys WHERE user_id=? ORDER BY created_at DESC", user.id).map(({ id, ...k }) => ({ key: id.slice(0, 16), ...k })); }
  async addStart(user, password, origin) {
    await this.users.confirmPassword(user, password); const mine = this.db.all("SELECT id FROM passkeys WHERE user_id=?", user.id); if (mine.length >= MAX_KEYS) throw new AppError(409, `Mỗi người bật được trên ${MAX_KEYS} máy. Bỏ bớt một máy cũ trước.`);
    return { challenge: this._ask(user.id), rp: new URL(origin).hostname, user: b64(sha("nguoi|" + user.id).subarray(0, 24)), name: `${user.name} ...${String(user.phone).slice(-3)}`, have: mine.map(k => k.id) };
  }
  add(user, body, { origin, label, token }) {
    const v = this._check(body, "webauthn.create", user.id, origin), id = raw(body.id), at = v.auth; this.wait.delete(v.challenge);
    if (!(at[32] & 64) || at.length < 55 || id.length < 16 || id.length > 1023 || at.readUInt16BE(53) !== id.length || !same(at.subarray(55, 55 + id.length), id)) throw bad(); const alg = Number(body.alg), der = raw(body.public_key); if (der.length > 1200) throw bad(); readKey(der, alg);
    if (this.db.get("SELECT 1 AS x FROM passkeys WHERE id=?", b64(id))) throw new AppError(409, "Máy này đã bật rồi.");
    this.db.tx(() => { this.db.insert("passkeys", { id: b64(id), user_id: user.id, key: b64(der), alg, count: v.count, label, device: this.signIn.deviceOf(token), created_at: this._iso() }); this.audit.write(user, "Bật đăng nhập bằng vân tay, khuôn mặt", label, null, null, sideOf(user.market)); });
    return { keys: this.list(user) };
  }
  remove(user, key) {
    const k = this.db.get("SELECT * FROM passkeys WHERE user_id=? AND substr(id,1,16)=?", user.id, String(key)); if (!k) throw new AppError(404, "Máy này đã bỏ rồi.");
    this.db.tx(() => { this.db.run("DELETE FROM passkeys WHERE id=?", k.id); this.audit.write(user, "Tắt đăng nhập bằng vân tay, khuôn mặt", k.label, null, null, sideOf(user.market)); }); return { keys: this.list(user) };
  }

  start(origin) { return { challenge: this._ask(), rp: new URL(origin).hostname }; }
  login(body, { origin, ip, userAgent }) {
    const v = this._check(body, "webauthn.get", "", origin), k = this.db.get("SELECT * FROM passkeys WHERE id=?", b64(raw(body.id))), u = k && this.users.byId(k.user_id); let ok = false;
    if (u) { const pub = readKey(raw(k.key), k.alg); try { ok = crypto.verify(k.alg === -8 ? null : "sha256", Buffer.concat([v.auth, sha(v.client)]), pub, raw(body.signature)); } catch { ok = false; } }
    if (ok && (v.count || k.count) && v.count <= k.count) ok = false; // bộ đếm lùi lại: có thể khóa đã bị sao chép
    if (!ok) { this.wait.delete(v.challenge); this.signIn.failed(u || null, ip, false, "khóa vân tay không khớp"); throw bad(); }
    const done = this.users.enter(u, { ip, userAgent, remember: body.remember === true, may: String(body.may || ""), code: String(body.code || ""), how: "bằng vân tay, khuôn mặt" });
    this.wait.delete(v.challenge); this.db.update("passkeys", { count: v.count, used_at: this._iso() }, "id=?", k.id); return done;
  }

  /** Tự đổi mật khẩu: chỉ giữ khóa của chính máy đang đổi, như các phiên đăng nhập. */
  dropOthers(userId, device) { return this.db.run("DELETE FROM passkeys WHERE user_id=? AND (device='' OR device<>?)", userId, device).changes; }
  /** Bỏ khóa: của cả người đó, hoặc chỉ khóa bật từ một máy. */
  drop(userId, device = null) { return device === null ? this.db.run("DELETE FROM passkeys WHERE user_id=?", userId).changes : this.db.run("DELETE FROM passkeys WHERE user_id=? AND device=?", userId, device).changes; }
}
module.exports = { Passkeys };
