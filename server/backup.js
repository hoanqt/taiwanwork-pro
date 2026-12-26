const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { AppError } = require("./errors");

const NAME = /^taiwanwork-\d{8}-\d{6}\.sqlite$/;

/** Xóa hẳn tên, số, ghi chú của một khách. Chỉ giữ dòng trống để đếm. Dùng chung cho dữ liệu đang chạy và các bản sao lưu. */
function wipeLead(run, id, at) {
  run("UPDATE leads SET name_enc='', phone_enc='', phone_key='', phone_tail='', status='stopped', due_at=NULL, want_news=0, erased_at=?, updated_at=? WHERE id=?", at, at, id);
  run("UPDATE lead_events SET text_enc='' WHERE lead_id=?", id);
}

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

  /**
   * Khách đã bị xóa (hết hạn giữ, hoặc tự yêu cầu) thì xóa luôn trong các bản sao lưu cũ, nếu không web nói "đã xóa" là sai.
   * gone: [{ id, created_at }]. So cả lúc tạo, vì sau khi khôi phục bản cũ thì số thứ tự có thể được dùng lại cho người khác.
   */
  forget(gone) {
    const root = path.dirname(this.dir), names = d => (fs.existsSync(d) ? fs.readdirSync(d) : []), key = l => `${l.id} ${l.created_at}`, set = new Set(gone.map(key)); if (!set.size) return 0;
    const files = [...this.list().map(b => path.join(this.dir, b.name)), ...names(root).filter(f => /^(taiwanwork\.sqlite\.truoc-nang-cap-v\d+-\d+|truoc-khi-khoi-phuc-\d+\.sqlite)$/.test(f)).map(f => path.join(root, f))];
    let cleaned = 0;
    for (const file of files) {
      const st = fs.statSync(file), d = new DatabaseSync(file);
      try {
        if (!d.prepare("SELECT 1 FROM sqlite_master WHERE name='leads'").get()) continue;
        const hit = d.prepare("SELECT id, created_at FROM leads WHERE erased_at IS NULL").all().filter(l => set.has(key(l))); if (!hit.length) continue;
        d.exec("PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON; BEGIN");
        for (const l of hit) wipeLead((sql, ...p) => d.prepare(sql).run(...p), l.id, new Date().toISOString());
        d.exec("COMMIT; PRAGMA wal_checkpoint(TRUNCATE)"); cleaned++;
      } finally { d.close(); }
      fs.utimesSync(file, st.atime, st.mtime); // giữ ngày của bản sao lưu, để lịch sao lưu hằng ngày không bị lệch
    }
    return cleaned;
  }

  /** Danh sách khách đã bị xóa ghi trong một tệp dữ liệu. */
  static gone(file) {
    const d = new DatabaseSync(file, { readOnly: true });
    try { return d.prepare("SELECT 1 FROM sqlite_master WHERE name='leads'").get() ? d.prepare("SELECT id, created_at FROM leads WHERE erased_at IS NOT NULL").all() : []; } finally { d.close(); }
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

module.exports = { BackupService, wipeLead };
