const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { AppError } = require("./errors");

const NAME = /^taiwanwork-\d{8}-\d{6}\.sqlite$/;

class BackupService {
  constructor({ db, dir, keep = 14 }) {
    this.db = db; this.dir = dir; this.keep = keep;
  }

  list() {
    if (!fs.existsSync(this.dir)) return [];
    return fs.readdirSync(this.dir).filter(f => NAME.test(f)).sort().reverse().map(f => {
      const st = fs.statSync(path.join(this.dir, f));
      return { name: f, size: st.size, created_at: st.mtime.toISOString() };
    });
  }

  /** Tạo bản sao rồi mở lại kiểm tra; chỉ giữ bản sao đọc được. */
  create() {
    fs.mkdirSync(this.dir, { recursive: true });
    const stamp = new Date(Date.now() + 7 * 3600e3).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    const file = path.join(this.dir, `taiwanwork-${stamp}.sqlite`);
    if (fs.existsSync(file)) return { name: path.basename(file) };
    this.db.raw.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    try {
      BackupService.verify(file);
    } catch (err) {
      fs.rmSync(file, { force: true });
      throw new AppError(500, "Bản sao lưu vừa tạo bị lỗi, hãy kiểm tra dung lượng ổ đĩa.");
    }
    for (const old of this.list().slice(this.keep)) fs.rmSync(path.join(this.dir, old.name), { force: true });
    return { name: path.basename(file) };
  }

  static verify(file) {
    const d = new DatabaseSync(file, { readOnly: true });
    try {
      const r = d.prepare("PRAGMA integrity_check").get();
      if (r.integrity_check !== "ok") throw new Error("integrity_check: " + r.integrity_check);
      d.prepare("SELECT COUNT(*) AS n FROM users").get();
    } finally { d.close(); }
  }

  path(name) {
    if (!NAME.test(name)) throw new AppError(400, "Tên bản sao lưu không hợp lệ.");
    const file = path.join(this.dir, name);
    if (!fs.existsSync(file)) throw new AppError(404, "Không tìm thấy bản sao lưu.");
    return file;
  }

  createIfDue(hours = 24) {
    const last = this.list()[0];
    if (last && Date.now() - new Date(last.created_at).getTime() < hours * 3600e3) return null;
    return this.create();
  }
}

module.exports = { BackupService };
