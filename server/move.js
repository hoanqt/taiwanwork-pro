/**
 * Chuyển web sang máy khác qua mạng: Super Admin tạo mã dùng một lần, máy mới dùng mã để tải gói dữ liệu đã mã hóa.
 * Gói có dữ liệu của cả hai web (xem webs.js), chuyển một lần là đủ.
 * Máy cũ chỉ nhường chỗ khi máy mới đã thử mở được dữ liệu, và tự chạy lại nếu máy mới không lên được web (xem scripts/mo-link.js).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const { AppError } = require("./errors");
const { Database } = require("./db");
const { twoDir } = require("./webs");

/** Đã chuyển hẳn: máy này không chạy web nữa. */
const MOVED = "DA-CHUYEN-MAY-CHU.txt";
/** Vừa nhường chỗ: chờ xem máy mới có lên web không. */
const HANDOVER = "CHO-MAY-MOI.json";
/** Tên tệp dữ liệu của web hai tab trong gói, cũng là chỗ của nó trong thư mục dữ liệu. */
const TWO_DB = "hai-ben/taiwanwork.sqlite";
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", CODE_MS = 30 * 60e3, MAX_WRONG = 10, MAX_PACKS = 6;
/** Những dòng trong .env đi theo web. TEN_MIEN nằm trong tệp ten-mien.txt. */
const ENV_KEYS = ["SECRET_KEY", "ALLOWED_ORIGINS", "ANTHROPIC_API_KEY", "AI_MODEL", "AI_MAX_CALLS_PER_DAY"];

/** Bản sao gọn, nhất quán của dữ liệu, lấy được cả khi web đang chạy. Mặc định bỏ phiên đăng nhập. */
function collect(dataDir, domain, { keepSessions = false } = {}) {
  const files = {}; if (!fs.existsSync(path.join(dataDir, "taiwanwork.sqlite"))) throw new Error("Chưa có dữ liệu trên máy này.");
  for (const [name, dir] of [["taiwanwork.sqlite", dataDir], [TWO_DB, twoDir(dataDir)]]) if (fs.existsSync(path.join(dir, "taiwanwork.sqlite"))) files[name] = snapshot(path.join(dir, "taiwanwork.sqlite"), keepSessions);
  for (const f of ["secret.key", "cloudflare/duong-ham.json"]) if (fs.existsSync(path.join(dataDir, f))) files[f] = fs.readFileSync(path.join(dataDir, f));
  if (domain && files["cloudflare/duong-ham.json"]) files["ten-mien.txt"] = Buffer.from(domain);
  return files;
}
function snapshot(src, keepSessions) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tw-chuyen-")), copy = path.join(tmp, "a.sqlite"), small = path.join(tmp, "b.sqlite"), q = f => f.replace(/'/g, "''");
  try {
    let db = new Database(src); db.raw.exec(`VACUUM INTO '${q(copy)}'`); db.close();
    if (!keepSessions) { db = new Database(copy); db.run("DELETE FROM sessions"); db.raw.exec(`VACUUM INTO '${q(small)}'`); db.close(); }
    return fs.readFileSync(keepSessions ? copy : small);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

const clean = code => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Mã có 100 bit ngẫu nhiên nên không cần làm chậm việc tạo khóa. Mỗi mục đích một khóa riêng. */
const derive = (code, purpose) => crypto.createHmac("sha256", clean(code)).update(`taiwanwork:${purpose}`).digest();
const newCode = () => Array.from({ length: 20 }, () => ABC[crypto.randomInt(ABC.length)]).join("").replace(/.{4}(?=.)/g, "$&-");

function pack(code, files, env = {}) {
  const body = zlib.gzipSync(JSON.stringify({ files: Object.fromEntries(Object.entries(files).map(([n, b]) => [n, b.toString("base64")])), env }));
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", derive(code, "goi"), iv), out = Buffer.concat([c.update(body), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), out]);
}
function unpack(code, blob) {
  const d = crypto.createDecipheriv("aes-256-gcm", derive(code, "goi"), blob.subarray(0, 12)); d.setAuthTag(blob.subarray(12, 28));
  const { files, env } = JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(blob.subarray(28)), d.final()])));
  return { files: Object.fromEntries(Object.entries(files).map(([n, s]) => [n, Buffer.from(s, "base64")])), env: env || {} };
}
const proof = (code, purpose) => derive(code, purpose).toString("hex");

class MoveService {
  constructor({ config, audit, env = process.env, now = Date.now }) {
    Object.assign(this, { config, audit, env, now }); this.live = null; this.requireDomain = true; this.onMoved = () => {};
  }
  get domain() { return this.env.TEN_MIEN && fs.existsSync(path.join(this.config.dataDir, "cloudflare", "duong-ham.json")) ? this.env.TEN_MIEN : ""; }
  _live() { if (this.live && this.live.until < this.now()) this.live = null; return this.live; }

  create(actor) {
    if (!this.domain && this.requireDomain) throw new AppError(409, "Web chưa có tên miền cố định nên chưa chuyển được. Chạy KET-NOI-TEN-MIEN.bat trước.");
    this.live = { code: newCode(), until: this.now() + CODE_MS, wrong: 0, packs: 0, actor: { id: actor.id, name: actor.name } };
    this.audit.write(actor, "Tạo mã chuyển web sang máy khác");
    return { code: this.live.code, expires_at: new Date(this.live.until).toISOString() };
  }
  cancel(actor) { if (this._live()) this.audit.write(actor, "Hủy mã chuyển web"); this.live = null; }

  _check(value, purpose) {
    const l = this._live();
    if (!l) throw new AppError(404, "Mã chuyển đã hết hạn hoặc chưa được tạo. Vào Cài đặt tạo mã mới.", "NO_MOVE");
    const want = Buffer.from(proof(l.code, purpose)), got = Buffer.from(String(value || ""));
    if (want.length === got.length && crypto.timingSafeEqual(want, got)) return l;
    if (++l.wrong >= MAX_WRONG) this.live = null;
    throw new AppError(403, "Mã chuyển không đúng.", "BAD_MOVE");
  }
  package(value, ip) {
    const l = this._check(value, "tai");
    if (++l.packs > MAX_PACKS) { this.live = null; throw new AppError(409, "Mã này đã dùng quá nhiều lần. Hãy tạo mã mới."); }
    if (l.packs === 1) this.audit.write({ ...l.actor, ip }, "Máy mới tải dữ liệu để chuyển web");
    return pack(l.code, collect(this.config.dataDir, this.domain, { keepSessions: true }), Object.fromEntries(ENV_KEYS.filter(k => this.env[k]).map(k => [k, this.env[k]])));
  }
  /** Máy mới báo đã sẵn sàng: máy này dừng web và chuyển sang chế độ chờ. */
  done(value, ip) {
    const l = this._check(value, "xong");
    if (!l.packs) throw new AppError(409, "Máy mới chưa tải dữ liệu.");
    this.live = null; this.audit.write({ ...l.actor, ip }, "Chuyển web sang máy khác");
    fs.writeFileSync(path.join(this.config.dataDir, HANDOVER), JSON.stringify({ at: new Date(this.now()).toISOString(), url: this.domain ? `https://${this.domain}` : "" }));
    setTimeout(() => this.onMoved(), 500);
    return { ok: true };
  }
}

module.exports = { MoveService, collect, pack, unpack, proof, MOVED, HANDOVER, ENV_KEYS, TWO_DB };
