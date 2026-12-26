/**
 * Bản sao dữ liệu của cả hai web tự chép về máy tính, để điện thoại giữ web có hỏng cũng không mất đơn hàng.
 * Máy tính không đăng nhập mà chứng minh bằng khóa bí mật data/secret.key, tệp đi theo web lúc chuyển máy nên hai máy cùng có. Gói trả về mã hóa bằng chính khóa đó.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { AppError } = require("./errors");
const { collect, pack, unpack, TWO_DB } = require("./move");

const DB = "taiwanwork.sqlite", NOTE = "ban-sao-ve-may-tinh.txt", WINDOW = 5 * 60e3;
const mac = (key, text) => crypto.createHmac("sha256", key).update(`taiwanwork:${text}`).digest("hex");
const ask = (key, at = Date.now(), nonce = crypto.randomBytes(16).toString("hex")) => ({ at, nonce, proof: mac(key, `ban-sao:${at}:${nonce}`) });
const lock = (key, nonce) => mac(key, `ban-sao-goi:${nonce}`);
const openPack = (key, nonce, blob) => unpack(lock(key, nonce), blob).files;

class OffsiteCopy {
  constructor({ config, secretKey, audit, now = Date.now }) { Object.assign(this, { config, secretKey, audit, now }); this.used = new Map(); }
  give({ at, nonce, proof } = {}, ip) {
    const now = this.now(), no = () => new AppError(403, "Không lấy được bản sao dữ liệu.", "BAD_COPY");
    if (!Number.isSafeInteger(at) || Math.abs(now - at) > WINDOW || !/^[0-9a-f]{32}$/.test(String(nonce))) throw no();
    const want = Buffer.from(ask(this.secretKey, at, nonce).proof), got = Buffer.from(String(proof || ""));
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw no();
    // Mỗi lời xin chỉ dùng một lần, người nghe lén gửi lại y nguyên cũng không được gì.
    for (const [n, t] of this.used) if (now - t > 2 * WINDOW) this.used.delete(n);
    if (this.used.has(nonce)) throw no(); this.used.set(nonce, now);
    const all = collect(this.config.dataDir, ""), blob = pack(lock(this.secretKey, nonce), Object.fromEntries([DB, TWO_DB].filter(n => all[n]).map(n => [n, all[n]])));
    this.audit.write({ id: null, name: "Máy tính", ip }, "Tự chép dữ liệu về máy tính"); fs.writeFileSync(path.join(this.config.dataDir, NOTE), new Date(now).toISOString());
    return blob;
  }
}
const lastCopy = dataDir => { try { return fs.readFileSync(path.join(dataDir, NOTE), "utf8").trim() || null; } catch { return null; } };
module.exports = { OffsiteCopy, ask, openPack, lastCopy, DB, TWO_DB };
