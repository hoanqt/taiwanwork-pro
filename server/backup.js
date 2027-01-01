const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { AppError } = require("./errors");

const BROKEN = /^hong-(\d+)\.sqlite(-wal|-shm)?$/, KEEP_BROKEN = 7;
const NAME = /^taiwanwork-\d{8}-\d{6}\.sqlite$/;

/** Xóa hẳn tên, số, ghi chú của một khách. Chỉ giữ dòng trống để đếm. Dùng chung cho dữ liệu đang chạy và các bản sao lưu. */
function wipeLead(run, id, at) {
  run("UPDATE leads SET name_enc='', phone_enc='', phone_key='', phone_tail='', status='stopped', due_at=NULL, want_news=0, erased_at=?, updated_at=? WHERE id=?", at, at, id);
  run("UPDATE lead_events SET text_enc='' WHERE lead_id=?", id);
}

/** Xóa hẳn tên, số, nội dung của một phiếu hỗ trợ, chỉ giữ mã, loại, ngày để đếm. */
function wipeTicket(run, id, at) {
  run("UPDATE tickets SET name_enc='', phone_enc='', phone_tail='', text_enc='', result_enc='', consent_text='', status='done', erased_at=?, updated_at=? WHERE id=?", at, at, id);
  run("UPDATE ticket_events SET text_enc='' WHERE ticket_id=?", id);
}
/** Xóa chữ của một việc đã nhắc, vì cán bộ có thể ghi tên khách trong đó. */
function wipeTask(run, id, at) { run("UPDATE staff_tasks SET text_enc='', done_at=COALESCE(done_at, ?), erased_at=?, updated_at=? WHERE id=?", at, at, at, id); }
/** Xóa hẳn một hồ sơ người lao động. Chỉ còn dòng trống và các bước đã qua (worker_steps, không có thông tin riêng) để đếm tỷ lệ chốt. */
function wipeWorker(run, id, at) {
  run("UPDATE workers SET lead_id=NULL, name_enc='', phone_enc='', phone_key='', phone_tail='', info_enc='', consent_text='', link_hash='', link_until=NULL, refer_on=0, refer_hash='', refer_enc='', refer_text='', erased_at=?, updated_at=? WHERE id=?", at, at, id);
  run("UPDATE worker_events SET text_enc='' WHERE worker_id=?", id); for (const t of ["worker_papers", "worker_dates", "worker_sessions"]) run(`DELETE FROM ${t} WHERE worker_id=?`, id); run("DELETE FROM push_devices WHERE user_id=?", `hs:${id}`);
}
/** Những bảng có thông tin của khách: tên bảng và cách xóa. */
const PEOPLE = { lead: ["leads", wipeLead], ticket: ["tickets", wipeTicket], task: ["staff_tasks", wipeTask], worker: ["workers", wipeWorker] };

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
   * gone: [{ id, created_at, kind }], kind là tên trong PEOPLE, không ghi thì là khách. So cả lúc tạo, vì sau khi khôi phục bản cũ thì số thứ tự có thể được dùng lại cho người khác.
   */
  forget(gone) {
    const root = path.dirname(this.dir), names = d => (fs.existsSync(d) ? fs.readdirSync(d) : []), key = (kind, l) => `${kind} ${l.id} ${l.created_at}`, set = new Set(gone.map(l => key(l.kind || "lead", l))); if (!set.size) return 0;
    const files = [...this.list().map(b => path.join(this.dir, b.name)), ...names(root).filter(f => /^(taiwanwork\.sqlite\.truoc-nang-cap-v\d+-\d+|truoc-khi-khoi-phuc-\d+\.sqlite)$/.test(f)).map(f => path.join(root, f))];
    let cleaned = 0;
    for (const file of files) {
      const st = fs.statSync(file), d = new DatabaseSync(file);
      try {
        const hit = Object.entries(PEOPLE).filter(([, [table]]) => d.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(table)).flatMap(([kind, [table, wipe]]) => d.prepare(`SELECT id, created_at FROM ${table} WHERE erased_at IS NULL`).all().filter(l => set.has(key(kind, l))).map(l => ({ id: l.id, wipe }))); if (!hit.length) continue;
        d.exec("PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON; BEGIN");
        for (const l of hit) l.wipe((sql, ...p) => d.prepare(sql).run(...p), l.id, new Date().toISOString());
        d.exec("COMMIT; PRAGMA wal_checkpoint(TRUNCATE)"); cleaned++;
      } finally { d.close(); }
      fs.utimesSync(file, st.atime, st.mtime); // giữ ngày của bản sao lưu, để lịch sao lưu hằng ngày không bị lệch
    }
    return cleaned;
  }

  /** Danh sách khách, phiếu hỗ trợ đã bị xóa ghi trong một tệp dữ liệu. */
  static gone(file) {
    const d = new DatabaseSync(file, { readOnly: true });
    try { return Object.entries(PEOPLE).flatMap(([kind, [table]]) => (d.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(table) ? d.prepare(`SELECT id, created_at FROM ${table} WHERE erased_at IS NOT NULL`).all().map(l => ({ ...l, kind })) : [])); } finally { d.close(); }
  }

  /** Tệp dữ liệu có thật sự hỏng không. Lỗi khác (tệp đang bận, hết chỗ, bản mã cũ hơn dữ liệu...) không tính là hỏng, để không ai thay nhầm dữ liệu còn tốt. */
  static broken(file) {
    let d; try { d = new DatabaseSync(file, { readOnly: true }); const r = d.prepare("PRAGMA quick_check(1)").get(); return Object.values(r)[0] !== "ok"; }
    catch (err) { return [11, 26].includes(err.errcode & 255); } finally { if (d) d.close(); } // 11: dữ liệu hỏng, 26: không phải tệp dữ liệu
  }
  /** Cất tệp hỏng sang bên, không xóa, để còn cứu được phần chưa kịp sao lưu. dropBroken dọn sau KEEP_BROKEN ngày vì trong đó có thông tin khách. */
  static setAside(file) {
    const to = path.join(path.dirname(file), `hong-${Date.now()}.sqlite`); for (const x of ["", "-wal", "-shm"]) if (fs.existsSync(file + x)) fs.renameSync(file + x, to + x);
    return path.basename(to);
  }
  dropBroken(now = Date.now()) {
    const root = path.dirname(this.dir); if (!fs.existsSync(root)) return 0;
    const old = fs.readdirSync(root).filter(f => { const m = BROKEN.exec(f); return m && now - Number(m[1]) > KEEP_BROKEN * 86400e3; }); for (const f of old) fs.rmSync(path.join(root, f), { force: true }); return old.length;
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

module.exports = { BackupService, wipeLead, wipeTicket, wipeTask, wipeWorker };
