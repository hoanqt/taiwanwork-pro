/**
 * Lịch sử từng đơn, chỉ có ở web hai tab (chủ dự án duyệt lần 6 lúc 00:28 ngày 01/01/2027): mỗi lần sửa là một bản, ai sửa, lúc nào, khác gì.
 * Bản số 1 là bản đọc đầu tiên từ tin, tệp, hay bản người nhập tay lưu lần đầu; không bao giờ bị ghi đè (bảng order_versions chỉ thêm được).
 *
 * Mọi việc đổi đơn đều đã ghi nhật ký kèm nội dung trước, sau, nên lịch sử nghe từ nhật ký (audit.also) chứ không đặt lời gọi ở từng chỗ sửa: thêm cách sửa mới mà có ghi nhật ký là tự có lịch sử.
 * Lịch sử nói ra người sửa, nguồn, phí nội bộ, nên chỉ người xem được nguồn của đơn mới mở được (lock.need).
 */
const { AppError } = require("./errors");
const tw = require("./orders"), eu = require("./europe/orders");

const TABLE = { dai_loan: "orders", chau_au: "eu_orders" }, FIELDS = { dai_loan: tw.FIELDS, chau_au: eu.FIELDS };
const REF = /\((Châu Âu )?#(\d{1,12})\)$/, MADE = /^(?:Đọc đơn từ |Tạo )/, READY = "order_history_ready";
/** Việc không đổi ô nào mà vẫn nên thấy trong lịch sử. */
const NOTES = new Set(["Đính kèm tệp vào đơn", "Bỏ tệp khỏi đơn", "Đính ảnh trong nhóm Zalo vào đơn", "Giữ tin trùng thành đơn riêng", "Chọn số liệu giữa chữ và ảnh"]);
const HOW = { file: "Đọc từ tệp", paste: "Đọc từ tin dán", zalo: "Đọc từ nhóm Zalo", manual: "Nhập tay" };
const EXTRA = ["status", "reason", "tep"];

const parse = t => { try { return JSON.parse(t) || {}; } catch { return {}; } };
const empty = v => v === null || v === undefined || v === "" || v === false;
const norm = v => (v === undefined || v === "" ? null : typeof v === "boolean" ? Number(v) : v);
const howOf = o => (o.source === "zalo" ? (o.intake === "file" ? "Đọc từ ảnh trong nhóm Zalo" : HOW.zalo) : HOW[o.intake || o.source] || HOW.manual);

class OrderHistory {
  constructor({ db, audit, settings, lock, services, now = Date.now }) { Object.assign(this, { db, audit, settings, lock, services, now }); audit.also = e => this._hear(e); for (const [side, s] of Object.entries(services)) s.history = { first: o => this.first(side, o), many: (ids, action, before, after) => this.many(side, ids, action, before, after) }; }

  _values(side, o) { return Object.fromEntries(FIELDS[side].filter(k => !empty(o[k])).map(k => [k, o[k]])); }
  _pick(side, v) { return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => EXTRA.includes(k) || FIELDS[side].includes(k))) : {}; }
  _next(side, id) { return this.db.get("SELECT COALESCE(MAX(no),0)+1 AS n FROM order_versions WHERE side=? AND order_id=?", side, id).n; }
  _add(side, id, { at = new Date(this.now()).toISOString(), user_id = "", user_name = "", action, before = {}, after = {}, rebuilt = 0 }) { return this.db.insert("order_versions", { side, order_id: id, no: this._next(side, id), at, user_id: user_id || "", user_name: user_name || "", action, before_json: JSON.stringify(before), after_json: JSON.stringify(after), rebuilt }); }

  /** Đơn vừa tạo: ghi bản đầu tiên. */
  first(side, o) { if (this._next(side, o.id) === 1) this._add(side, o.id, { at: o.created_at, user_id: o.created_id, user_name: o.created_by, action: howOf(o), after: this._values(side, o) }); }
  /** Web tự đổi nhiều đơn một lúc, nhật ký chỉ ghi một dòng chung: hết hạn, gỡ nhóm, đổi mức lương tạm ghi. */
  many(side, ids, action, before, after) { for (const id of ids) this._add(side, id, { action, before: typeof before === "function" ? before(id) : before, after }); }

  _refOf(target) { const m = REF.exec(target); return m ? { side: m[1] ? "chau_au" : "dai_loan", id: Number(m[2]) } : null; }
  _hear({ at, actor, action, target, before, after }) {
    const r = this._refOf(target); if (!r || MADE.test(action)) return; const b = this._pick(r.side, before), a = this._pick(r.side, after);
    if (!Object.keys(b).length && !Object.keys(a).length ? !NOTES.has(action) : !Object.keys(b).length && !NOTES.has(action)) return;
    if (!this.db.get(`SELECT 1 AS x FROM ${TABLE[r.side]} WHERE id=?`, r.id)) return;
    this._add(r.side, r.id, { at, user_id: actor?.id, user_name: actor?.name, action, before: b, after: a });
  }

  /**
   * Chạy một lần khi lên bản này: đơn có từ trước thì dựng lại lịch sử từ nhật ký. Đơn đọc từ tệp, tin dán, nhập tay có sẵn bản đầu tiên trong nhật ký;
   * đơn quét từ nhóm Zalo thì lấy nội dung đang có rồi lùi lại từng lần sửa. Bản dựng lại được ghi rõ là dựng lại.
   */
  rebuild() {
    if (this.settings.getRaw(READY)) return 0; let n = 0;
    this.db.tx(() => {
      const logs = new Map(); for (const r of this.db.all("SELECT at, user_id, user_name, action, target, before_json, after_json FROM audit_logs WHERE target LIKE '%#%)' ORDER BY id")) { const f = this._refOf(r.target); if (f) { const k = `${f.side}:${f.id}`; if (!logs.has(k)) logs.set(k, []); logs.get(k).push(r); } }
      for (const side of Object.keys(TABLE)) for (const o of this.db.all(`SELECT * FROM ${TABLE[side]} ORDER BY id`)) {
        if (this._next(side, o.id) > 1) continue; const list = logs.get(`${side}:${o.id}`) || [], made = list.find(r => MADE.test(r.action)), edits = list.filter(r => !MADE.test(r.action)).map(r => ({ ...r, before: this._pick(side, parse(r.before_json)), after: this._pick(side, parse(r.after_json)) })).filter(r => Object.keys(r.before).length || NOTES.has(r.action));
        let first = made ? this._values(side, parse(made.after_json)) : null;
        if (!first || !Object.keys(first).length) { const v = { ...o }; for (const e of [...edits].reverse()) for (const k of FIELDS[side]) if (k in e.before) v[k] = e.before[k]; first = this._values(side, v); }
        this._add(side, o.id, { at: o.created_at, user_id: o.created_id, user_name: o.created_by, action: howOf(o), after: first, rebuilt: 1 });
        for (const e of edits) this._add(side, o.id, { at: e.at, user_id: e.user_id, user_name: e.user_name, action: e.action, before: e.before, after: e.after }); n++;
      }
      this.settings.setRaw(READY, "1");
    });
    return n;
  }

  _need(side, id) { const o = this.services[side].byId(id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); this.lock.need(side, o); return o; }
  _rows(side, id) { return this.db.all("SELECT * FROM order_versions WHERE side=? AND order_id=? ORDER BY no", side, id).map(r => ({ ...r, before: parse(r.before_json), after: parse(r.after_json) })); }
  /** Mã tài khoản, số quy trình phí thành tên để người đọc hiểu. */
  _said(k, v) { if (empty(v)) return ""; if (k === "officer_id") return (this.db.get("SELECT name FROM users WHERE id=?", v) || {}).name || "tài khoản đã xóa"; if (k === "fee_plan_id") return (this.db.get("SELECT name FROM eu_fee_plans WHERE id=?", v) || {}).name || ""; return undefined; }

  /** Các lần đổi của một đơn, mới nhất trước. Không kèm nội dung đầy đủ từng bản để mở đơn cho nhanh. */
  list(side, id) {
    const o = this._need(side, id), rows = this._rows(side, o.id);
    return { total: rows.length, versions: rows.reverse().map(r => ({ no: r.no, at: r.at, by: r.user_name || "Web tự làm", action: r.action, rebuilt: !!r.rebuilt, first: r.no === 1, note: r.after.tep || r.after.reason || "",
      changes: r.no === 1 ? [] : [...new Set([...Object.keys(r.before), ...Object.keys(r.after)])].filter(k => k !== "tep" && k !== "reason" && norm(r.before[k]) !== norm(r.after[k])).map(k => ({ k, from: norm(r.before[k]), to: norm(r.after[k]), ...(["officer_id", "fee_plan_id"].includes(k) ? { from_text: this._said(k, r.before[k]), to_text: this._said(k, r.after[k]) } : {}) })) })) };
  }
  /** Nội dung đơn ở đúng bản số no. Bản 1 là bản đọc đầu tiên; các bản sau tính lùi từ nội dung đang có. */
  at(side, id, no) {
    const o = this._need(side, id), rows = this._rows(side, o.id), hit = rows.find(r => r.no === Number(no)); if (!hit) throw new AppError(404, "Không có bản này.");
    let values = hit.after; if (hit.no > 1) { const v = Object.fromEntries(FIELDS[side].map(k => [k, norm(o[k])])); for (const r of [...rows].reverse()) { if (r.no <= hit.no) break; for (const k of FIELDS[side]) if (k in r.before) v[k] = norm(r.before[k]); } values = this._values(side, v); }
    return { no: hit.no, at: hit.at, by: hit.user_name || "Web tự làm", action: hit.action, rebuilt: !!hit.rebuilt, values, officer_name: this._said("officer_id", values.officer_id) || "" };
  }
  /** Ô nào đã có người trong công ty sửa sau bản đọc đầu tiên: { ô: { by, at, was } }, lấy lần sửa gần nhất; was là nội dung web đọc được lúc đầu. */
  handEdits(side, id) {
    const rows = this._rows(side, id), out = {}, first = rows[0] ? rows[0].after : {}; if (rows[0] && rows[0].action === HOW.manual) return out;
    for (const r of rows.slice(1)) if (r.user_id) for (const k of Object.keys(r.after)) if (FIELDS[side].includes(k)) out[k] = { by: r.user_name, at: r.at, was: norm(first[k]) }; return out;
  }
}

module.exports = { OrderHistory };
