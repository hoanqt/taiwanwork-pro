/** Mã 6 số đổi mỗi 30 giây theo chuẩn TOTP (RFC 6238), chạy được với Google Authenticator, Microsoft Authenticator và các ứng dụng cùng loại. Không cần dịch vụ ngoài. */
const crypto = require("crypto");
const STEP = 30e3, ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const newSecret = () => crypto.randomBytes(20);
function base32(buf) { let bits = "", out = ""; for (const b of buf) bits += b.toString(2).padStart(8, "0"); for (let i = 0; i < bits.length; i += 5) out += ABC[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)]; return out; }
function codeAt(secret, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step)); const h = crypto.createHmac("sha1", secret).update(msg).digest(), at = h[19] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1e6).padStart(6, "0");
}
/** Trả về số thứ tự của mã nếu đúng, 0 nếu sai. Cho lệch một nhịp vì đồng hồ điện thoại có thể sai; mã đã dùng (từ nhịp after trở về trước) thì không nhận lại. */
function verify(secret, code, now, after = 0) {
  const c = String(code || "").replace(/\D/g, ""), t = Math.floor(now / STEP); let hit = 0; if (c.length !== 6) return 0;
  for (const s of [t - 1, t, t + 1]) if (crypto.timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(c)) && s > after) hit = s;
  return hit;
}
const uri = (secret, issuer, account) => `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${base32(secret)}&issuer=${encodeURIComponent(issuer)}`;
module.exports = { STEP, newSecret, base32, codeAt, verify, uri };
