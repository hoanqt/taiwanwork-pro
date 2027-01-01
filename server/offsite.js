/**
 * Bản sao dữ liệu của cả hai web tự chép về máy tính, để điện thoại giữ web có hỏng cũng không mất đơn hàng.
 * Từ lần 6 (chủ dự án duyệt 00:28 ngày 01/01/2027) máy tính cũng tự chép ảnh, tệp gốc của đơn ở web hai tab, từng tệp một, tệp đã có thì không chép lại: OffsiteFiles.
 * Máy tính không đăng nhập mà chứng minh bằng khóa bí mật data/secret.key, tệp đi theo web lúc chuyển máy nên hai máy cùng có. Gói trả về mã hóa bằng chính khóa đó.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { AppError } = require("./errors");
const { collect, pack, unpack, TWO_DB } = require("./move");

const DB = "taiwanwork.sqlite", NOTE = "ban-sao-ve-may-tinh.txt", FILES_NOTE = "ban-sao-tep.json", WINDOW = 5 * 60e3;
/** Thư mục tệp gốc của từng bên, tên bảng chỉ lấy từ đây. */
const STORES = { dai_loan: { dir: "tep-dai-loan", files: "tw_files", links: "tw_order_files" }, chau_au: { dir: "tep-chau-au", files: "eu_files", links: "eu_order_files" } };
const mac = (key, text) => crypto.createHmac("sha256", key).update(`taiwanwork:${text}`).digest("hex");
/** what: xin gì. Lời xin bản sao dữ liệu thì để trống; xin tệp thì ghi rõ việc, để lời xin này không dùng được cho việc khác. */
const ask = (key, at = Date.now(), nonce = crypto.randomBytes(16).toString("hex"), what = "") => ({ at, nonce, ...(what ? { what } : {}), proof: mac(key, `ban-sao:${at}:${nonce}${what ? `:${what}` : ""}`) });
const lock = (key, nonce) => mac(key, `ban-sao-goi:${nonce}`);
const openPack = (key, nonce, blob) => unpack(lock(key, nonce), blob).files;

class Gate {
  constructor({ secretKey, now = Date.now }) { Object.assign(this, { secretKey, now }); this.used = new Map(); }
  check({ at, nonce, proof } = {}, what = "") {
    const now = this.now(), no = () => new AppError(403, "Không lấy được bản sao dữ liệu.", "BAD_COPY");
    if (!Number.isSafeInteger(at) || Math.abs(now - at) > WINDOW || !/^[0-9a-f]{32}$/.test(String(nonce))) throw no();
    const want = Buffer.from(ask(this.secretKey, at, nonce, what).proof), got = Buffer.from(String(proof || ""));
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw no();
    // Mỗi lời xin chỉ dùng một lần, người nghe lén gửi lại y nguyên cũng không được gì.
    for (const [n, t] of this.used) if (now - t > 2 * WINDOW) this.used.delete(n);
    if (this.used.has(nonce)) throw no(); this.used.set(nonce, now); return now;
  }
}
class OffsiteCopy extends Gate {
  constructor({ config, secretKey, audit, now }) { super({ secretKey, now }); Object.assign(this, { config, audit }); }
  give(body, ip) {
    const now = this.check(body), { nonce } = body, all = collect(this.config.dataDir, ""), blob = pack(lock(this.secretKey, nonce), Object.fromEntries([DB, TWO_DB].filter(n => all[n]).map(n => [n, all[n]])));
    this.audit.write({ id: null, name: "Máy tính", ip }, "Tự chép dữ liệu về máy tính"); fs.writeFileSync(path.join(this.config.dataDir, NOTE), new Date(now).toISOString());
    return blob;
  }
}

/** Mã hóa từng tệp bằng khóa riêng của lời xin đó. */
const fileKey = (key, nonce) => crypto.createHmac("sha256", key).update(`taiwanwork:tep:${nonce}`).digest();
const seal = (key, nonce, buf) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", fileKey(key, nonce), iv), out = Buffer.concat([c.update(buf), c.final()]); return Buffer.concat([iv, c.getAuthTag(), out]); };
const unseal = (key, nonce, blob) => { const d = crypto.createDecipheriv("aes-256-gcm", fileKey(key, nonce), blob.subarray(0, 12)); d.setAuthTag(blob.subarray(12, 28)); return Buffer.concat([d.update(blob.subarray(28)), d.final()]); };
/**
 * Đưa ảnh, tệp gốc của đơn cho máy tính chép. Chỉ web hai tab có. Chỉ đưa tệp đã đọc xong và đang gắn với một đơn: giấy tờ cá nhân, tệp chờ đọc, tệp không ra đơn không bao giờ có trong danh sách.
 * Lời xin (what): "ds" lấy danh sách; "tep:BÊN:SỐ" lấy một tệp; "xong:SỐ TỆP:CÒN LẠI" báo đã chép tới đâu.
 */
class OffsiteFiles extends Gate {
  constructor({ config, db, secretKey, audit, now }) { super({ secretKey, now }); Object.assign(this, { config, db, audit }); }
  _rows(side, more = "", ...args) { const T = STORES[side]; return this.db.all(`SELECT id, kind, size, sha FROM ${T.files} f WHERE on_disk=1 AND status='done' AND made='' AND EXISTS (SELECT 1 FROM ${T.links} l WHERE l.file_id=f.id AND l.order_id IS NOT NULL) ${more}`, ...args); }
  give(body, ip) {
    const what = String((body && body.what) || "").slice(0, 60); if (!what) throw new AppError(400, "Lời xin chưa ghi cần gì."); const now = this.check(body, what), [verb, a, b] = what.split(":");
    if (verb === "ds") return seal(this.secretKey, body.nonce, Buffer.from(JSON.stringify({ files: Object.keys(STORES).flatMap(side => this._rows(side).map(f => [side, f.id, f.kind, f.size, f.sha])) })));
    if (verb === "tep" && STORES[a]) {
      const f = this._rows(a, "AND id=?", Number(b) || 0)[0]; if (!f) throw new AppError(404, "Tệp này không còn.", "GONE");
      let buf; try { buf = fs.readFileSync(path.join(this.config.dataDir, STORES[a].dir, `${f.id}.${f.kind}`)); } catch { throw new AppError(410, "Máy giữ web không còn tệp này.", "LOST"); } return seal(this.secretKey, body.nonce, buf);
    }
    if (verb === "xong") {
      const n = Number(a) || 0, left = Number(b) || 0; this.audit.write({ id: null, name: "Máy tính", ip }, "Tự chép ảnh, tệp gốc về máy tính", `${n} tệp${left ? `, còn ${left}` : ""}`);
      fs.writeFileSync(path.join(this.config.dataDir, FILES_NOTE), JSON.stringify({ at: new Date(now).toISOString(), n, left })); return seal(this.secretKey, body.nonce, Buffer.from("{}"));
    }
    throw new AppError(400, "Lời xin không đúng.");
  }
}
/** Lần gần nhất máy tính chép xong tệp gốc: { at, n, left }, hoặc null. */
const lastFiles = dataDir => { try { const v = JSON.parse(fs.readFileSync(path.join(dataDir, FILES_NOTE), "utf8")); return v && v.at ? v : null; } catch { return null; } };
const lastCopy = dataDir => { try { return fs.readFileSync(path.join(dataDir, NOTE), "utf8").trim() || null; } catch { return null; } };
module.exports = { OffsiteCopy, OffsiteFiles, ask, openPack, unseal, lastCopy, lastFiles, STORES, DB, TWO_DB };
