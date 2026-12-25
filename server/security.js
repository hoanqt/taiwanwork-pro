const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { promisify } = require("util");
const { AppError } = require("./errors");

const scrypt = promisify(crypto.scrypt);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const expected = Buffer.from(parts[2], "hex");
  const actual = await scrypt(String(password), Buffer.from(parts[1], "hex"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const TOO_COMMON = ["12345678", "123456789", "1234567890", "password", "matkhau", "dailoan", "canbo", "admin", "qwerty"];

function assertStrongPassword(password, phone = "") {
  const p = String(password || "");
  if (p.length < 10) throw new AppError(400, "Mật khẩu phải có ít nhất 10 ký tự.", "WEAK_PASSWORD");
  if (p.length > 200) throw new AppError(400, "Mật khẩu quá dài.", "WEAK_PASSWORD");
  if (!/[a-zA-ZÀ-ỹ]/.test(p) || !/\d/.test(p)) throw new AppError(400, "Mật khẩu phải có cả chữ và số.", "WEAK_PASSWORD");
  const low = p.toLowerCase();
  if (TOO_COMMON.some(w => low.startsWith(w) && p.length < w.length + 6)) {
    throw new AppError(400, "Mật khẩu này quá dễ đoán, hãy chọn mật khẩu khác.", "WEAK_PASSWORD");
  }
  if (phone && low.includes(String(phone))) throw new AppError(400, "Mật khẩu không được chứa số điện thoại.", "WEAK_PASSWORD");
}

const newToken = () => crypto.randomBytes(32).toString("base64url");
const hashToken = token => crypto.createHash("sha256").update(String(token)).digest("hex");

/** Khóa mã hóa phiên Zalo: lấy từ SECRET_KEY hoặc tự tạo một lần trong thư mục dữ liệu. */
function loadSecretKey(config) {
  if (config.secretKey) {
    if (config.secretKey.length < 32) throw new Error("SECRET_KEY phải dài ít nhất 32 ký tự.");
    return crypto.createHash("sha256").update(config.secretKey).digest();
  }
  const file = path.join(config.dataDir, "secret.key");
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  const key = Buffer.from(fs.readFileSync(file, "utf8").trim(), "hex");
  if (key.length !== 32) throw new Error("Tệp data/secret.key bị hỏng.");
  return key;
}

function encrypt(key, text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map(b => b.toString("base64")).join(".");
}

function decrypt(key, packed) {
  const [iv, tag, body] = String(packed).split(".").map(s => Buffer.from(s, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString("utf8");
}

/** Giới hạn tần suất theo cửa sổ thời gian, lưu trong bộ nhớ. */
class RateLimiter {
  constructor({ max, windowMs, now = Date.now }) {
    this.max = max; this.windowMs = windowMs; this.now = now; this.hits = new Map();
  }
  _entry(key) {
    const t = this.now();
    let e = this.hits.get(key);
    if (!e || e.resetAt <= t) { e = { count: 0, resetAt: t + this.windowMs }; this.hits.set(key, e); }
    if (this.hits.size > 20000) for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
    return e;
  }
  blocked(key) { return this._entry(key).count >= this.max; }
  hit(key) { this._entry(key).count++; }
  reset(key) { this.hits.delete(key); }
  retryMinutes(key) { return Math.max(1, Math.ceil((this._entry(key).resetAt - this.now()) / 60000)); }
}

module.exports = { hashPassword, verifyPassword, assertStrongPassword, newToken, hashToken, loadSecretKey, encrypt, decrypt, RateLimiter };
