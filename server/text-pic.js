/**
 * Đơn Đài Loan lấy từ tin chữ (nhóm Zalo, dán tay, chia sẻ từ Zalo) thì web tự chụp tin đó thành ảnh, đính vào đơn cho cán bộ và người lao động xem. Chỉ có ở web hai tab.
 * Chủ dự án yêu cầu 11:55 ngày 01/01/2027. Chữ được dọn ở tin-clean.js, vẽ ở text-draw.js.
 * Ảnh nằm chung kho với tệp của đơn nhưng đánh dấu made='tin': web tự làm lại được, nên không đọc chữ, không so với đơn, không chép về máy Windows.
 * Ảnh bị giữ, chờ cán bộ xem, khi: còn dấu vết phí, mã, số điện thoại, tên công ty khác; tin rao nhiều đơn; dọn xong mà đọc ra khác tin gốc; hoặc đơn đã được sửa nên ảnh ghi khác với đơn (GuestFiles.view so lại mỗi lần đọc).
 */
const fs = require("fs");
const crypto = require("crypto");
const { parseOrder } = require("./parser");
const { cleanInput } = require("./orders");
const { cleanTin, once, manyOrders, leftCode, leftFee, CLEAN_VERSION } = require("./tin-clean");
const { Drawer } = require("./text-draw");
const { SAYS } = require("./europe/guest-files");

const NAME = "Ảnh chụp tin chữ.png", MADE = "tin", SHORT = 40, LONG = 8000, WAIT_MS = 1500, REST_MS = 30;
/** Các ô phải đọc ra y như tin gốc, và các ô ít nhất phải còn. */
const SAME = [...SAYS, "total_income_min_ntd", "total_income_max_ntd", "overtime_hours", "interview_date", "deadline", "height_male", "height_female"], THERE = ["housing_text", "contract_text", "overtime_text", "company_name"];
const ELIGIBLE = "raw_text<>'' AND status IN ('published','pending') AND ((source='zalo' AND intake='') OR intake='paste')";

class TextPics {
  /** files: kho tệp bên Đài Loan (OrderIntake). drawer: thay phần vẽ khi kiểm thử. */
  constructor({ db, orders, files, log = () => {}, drawer = new Drawer() }) { Object.assign(this, { db, orders, files, log, drawer }); this.closed = false; this.working = null; this.again = false; this.said = new Map(); }
  _key(o) { return `${CLEAN_VERSION}.${crypto.createHash("sha1").update(`${o.code}\n${o.raw_text}`).digest("hex").slice(0, 16)}`; }
  _file(id) { return this.db.get("SELECT f.*, l.guest FROM tw_order_files l JOIN tw_files f ON f.id=l.file_id WHERE l.order_id=? AND f.made=? ORDER BY f.id DESC", id, MADE); }

  /** Các đơn chưa có ảnh, hoặc tin gốc, cách dọn đã đổi. Đơn đang đăng làm trước. */
  due() { const have = new Set(this.db.all("SELECT l.order_id AS id FROM tw_order_files l JOIN tw_files f ON f.id=l.file_id WHERE f.made=? AND f.on_disk=1", MADE).map(r => r.id)); return this.db.all(`SELECT id, code, raw_text, text_pic FROM orders WHERE ${ELIGIBLE} ORDER BY status='published' DESC, id DESC`).filter(o => { const k = this._key(o); return o.text_pic === `${k}-` ? false : o.text_pic !== k || !have.has(o.id); }).map(o => o.id); }
  /** Chữ trong ảnh của các đơn này: Map(số đơn, chữ), để phần tìm đơn so với đúng chữ người ta đang đọc trong ảnh. Dọn một lần rồi nhớ. */
  textOf(ids) {
    const out = new Map(); for (let k = 0; k < ids.length; k += 400) { const part = ids.slice(k, k + 400); for (const o of this.db.all(`SELECT id, code, raw_text FROM orders WHERE id IN (${part.map(() => "?").join(",")})`, ...part)) { const key = this._key(o); let t = this.said.get(o.id); if (!t || t.key !== key) this.said.set(o.id, t = { key, text: cleanTin(o.raw_text, { code: o.code }) }); out.set(o.id, t.text); } }
    return out;
  }
  /** Có đơn mới: chờ một chút cho lượt quét lấy xong rồi làm. */
  poke() { if (this.closed || this.timer) return; this.timer = setTimeout(() => { this.timer = null; this.sweep(); }, WAIT_MS); this.timer.unref(); }
  /** Làm lần lượt mọi đơn còn thiếu. Trả về số ảnh vừa làm. */
  sweep() { if (this.closed) return Promise.resolve(0); if (this.working) { this.again = true; return this.working; } this.working = this._run().catch(err => { if (!this.closed) this.log("Chụp tin chữ lỗi:", err.message); return 0; }).finally(() => { this.working = null; if (this.again) { this.again = false; this.poke(); } }); return this.working; }
  async _run() { let n = 0; for (const id of this.due()) { if (this.closed) break; if (await this._one(id)) n++; await new Promise(r => setTimeout(r, REST_MS)); } await this._warm(); return n; }
  /** Dọn sẵn chữ của các đơn đang đăng lúc máy rảnh, để lần tìm đầu tiên không phải chờ. */
  async _warm() { for (const { id } of this.db.all(`SELECT id FROM orders WHERE text_pic<>'' AND status='published'`)) { if (this.closed) return; if (this.said.has(id)) continue; this.textOf([id]); await new Promise(r => setTimeout(r, 5)); } }

  _read(text, o) { const p = this.orders.fill(cleanInput(parseOrder(text, { refTs: o.msg_ts || Date.parse(o.posted_at || o.created_at) || Date.now() }))); if (p.salary_assumed) p.base_salary_ntd = null; return p; }
  /** Dọn một tin rồi soi lại. Trả về { text, flags, says }; text trống là tin quá ngắn hoặc quá dài, không chụp. */
  prepare(o) {
    const text = cleanTin(o.raw_text, { code: o.code }); if ((text.match(/[\p{L}\p{N}]/gu) || []).length < SHORT || text.length > LONG) return { text: "", flags: [], says: {} };
    const look = this.files.guest._look(text), flags = new Set(look.flags.filter(k => k !== "faint")); if (leftCode(text)) flags.add("code"); if (leftFee(text)) flags.add("fee"); if (manyOrders(text)) flags.add("many");
    let was = {}, now = {}; try { was = this._read(once(o.raw_text), o); now = this._read(text, o); } catch { flags.add("cut"); } // số đọc ra ngoài khoảng hợp lý: để người xem
    if (SAME.some(k => (was[k] ?? null) !== (now[k] ?? null)) || THERE.some(k => !!was[k] && !now[k])) flags.add("cut");
    return { text, flags: [...flags], firms: look.firms, says: Object.fromEntries(SAYS.filter(k => now[k] !== null && now[k] !== undefined && now[k] !== "").map(k => [k, now[k]])) };
  }
  async _one(id) {
    const o = this.orders.byId(id); if (!o) return false; const key = this._key(o), { text, ...look } = this.prepare(o), old = this._file(id); let pic = null;
    if (text) try { pic = await this.drawer.draw(text); } catch (err) { if (this.closed) return false; this.log(`Chụp tin của đơn #${id} lỗi:`, err.message); }
    if (this.closed) return false; const live = this.orders.byId(id); if (!live || this._key(live) !== key) { this.again = true; return false; } // tin vừa đổi trong lúc vẽ
    const f = pic && this.files._store(pic.data, { name: NAME, source: "upload", status: "done", made: MADE, created_by: "Web tự làm" });
    this.db.tx(() => {
      if (old) this.db.run("DELETE FROM tw_files WHERE id=?", old.id);
      if (f) { fs.writeFileSync(this.files.guest._name(f.id, 1), pic.data, { mode: 0o600 }); this.files.guest._save(f.id, { pages: [[pic.w, pic.h]], small: false, flags: look.flags, firms: look.firms, says: look.says, note: "" }); this.db.run("INSERT INTO tw_order_files (file_id,order_id,result,guest) VALUES (?,?,'pending',?)", f.id, id, old && old.guest === 0 ? 0 : null); } // đã ẩn thì bản mới cũng ẩn
      this.db.run("UPDATE orders SET text_pic=? WHERE id=?", f ? key : `${key}-`, id);
    });
    if (old) this.files._erase(old); return !!f;
  }
  async stop() { this.closed = true; clearTimeout(this.timer); await this.drawer.stop(); await Promise.allSettled([this.working].filter(Boolean)); }
}

module.exports = { TextPics, MADE };
