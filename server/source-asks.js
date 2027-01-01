/**
 * Câu cần hỏi lại công ty, đầu mối, chỉ web hai tab (lần 11).
 * Web gom những điều đơn chưa ghi và những điều khách đã hỏi mà đơn không có, xếp theo từng nơi gửi đơn, rồi soạn sẵn một tin để cán bộ chép đi hỏi.
 * Web không tự gửi tin cho ai và không tự sửa đơn: có câu trả lời thì cán bộ ghi lại rồi tự điền vào đơn.
 * Chỉ thấy đơn mà mình xem được nguồn và sửa được. Câu trả lời mã hóa khi lưu, vì người ta có thể viết tên, số điện thoại trong đó.
 */
const { AppError } = require("./errors");
const { can, marketsOf } = require("./permissions");
const { encrypt, decrypt } = require("./security");
const { lacksOf, SEVEN } = require("./order-standard");

const DAY = 86400e3, TABLES = { dai_loan: { orders: "orders", groups: "zalo_groups", company: "company_name" }, chau_au: { orders: "eu_orders", groups: "eu_groups", company: "employer" } };
const ASK = { no_country: "Làm ở nước nào, thành phố nào?", no_industry: "Công việc cụ thể là gì?", no_salary: "Lương cơ bản bao nhiêu, có tăng ca không?", no_fee: "Phí báo cho người lao động là bao nhiêu, gồm những khoản nào?", no_age: "Nhận từ bao nhiêu tới bao nhiêu tuổi?", no_health: "Yêu cầu sức khỏe, chiều cao, cân nặng, hình xăm thế nào?", no_due: "Hạn nộp hồ sơ hoặc lịch thi là ngày nào?" };
const MAX_ORDERS = 15, AGAIN = 3;

class SourceAsks {
  constructor({ db, audit, lock, secretKey, now = Date.now }) { Object.assign(this, { db, audit, lock, key: secretKey, now }); }
  _iso() { return new Date(this.now()).toISOString(); }
  _side(actor, side) { const mine = marketsOf(actor); return mine.includes(side) ? side : mine[0]; }
  /** Đơn người này vừa xem được nguồn, vừa sửa được. */
  _may(actor, side, o) { return !!o && ["published", "pending"].includes(o.status) && this.lock.sees(side, o) && !this.lock.foreign(actor, side, o) && (can(actor, "orders.edit_published") || this.lock.owns(actor, side, o)); }
  _asked(side) { const m = new Map(); for (const r of this.db.all("SELECT * FROM source_asks WHERE side=? ORDER BY id", side)) m.set(r.order_id, r); return m; }
  _row(r) { let answer = ""; try { answer = r.answer_enc ? decrypt(this.key, r.answer_enc) : ""; } catch { answer = "(không đọc được)"; } return { id: r.id, status: r.status, fields: JSON.parse(r.fields_json), by: r.asked_name, at: r.asked_at, answer, answered_by: r.answered_name, answered_at: r.answered_at, old: r.status === "asked" && this.now() - Date.parse(r.asked_at) > AGAIN * DAY }; }
  /** Các điều nên hỏi của một đơn: 7 thông tin còn thiếu, rồi điều khách đã hỏi trong 30 ngày mà đơn không có. */
  _needs(side, o, asked) { const out = lacksOf(side, o).map(k => ({ id: k, name: SEVEN[k], ask: ASK[k], guests: 0 })), known = { "phí": "no_fee", "tuổi": "no_age", "lương": "no_salary" }; for (const [name, n] of asked) { const low = name.toLowerCase(), same = out.find(x => Object.entries(known).some(([w, k]) => x.id === k && low.includes(w)) || (x.id === "no_due" && /hạn|lịch|phỏng vấn|thi/.test(low)) || (x.id === "no_health" && /sức khỏe|chiều cao|cân nặng|xăm/.test(low))); if (same) same.guests += n; else out.push({ id: name, name: low, ask: `Cho em xin thêm thông tin về ${low}?`, guests: n }); } return out.sort((a, b) => b.guests - a.guests); }

  list(actor, { side = "" } = {}) {
    side = this._side(actor, side); const T = TABLES[side], asked = this._asked(side), guests = new Map(), since = new Date(this.now() - 30 * DAY + 7 * 3600e3).toISOString().slice(0, 10);
    for (const r of this.db.all("SELECT order_id, missing FROM agent_questions WHERE side=? AND day>=? AND order_id IS NOT NULL AND missing<>''", side, since)) { const m = guests.get(r.order_id) || new Map(); for (const k of r.missing.split("|").filter(Boolean)) m.set(k, (m.get(k) || 0) + 1); guests.set(r.order_id, m); }
    const places = new Map(), wait = [], back = [];
    for (const o of this.db.all(`SELECT * FROM ${T.orders} WHERE status IN ('published','pending') ORDER BY status='published' DESC, id DESC`)) {
      if (!this._may(actor, side, o)) continue; const needs = this._needs(side, o, guests.get(o.id) || new Map()), last = asked.get(o.id), row = { id: o.id, code: o.code, title: o.title, company: o[T.company] || "", approval_no: o.approval_no || "", status: o.status, needs, asked: last && last.status !== "dropped" ? this._row(last) : null };
      if (row.asked && row.asked.status === "asked") { wait.push(row); continue; } if (row.asked) back.push(row); if (!needs.length || (row.asked && this.now() - Date.parse(row.asked.answered_at) < 7 * DAY)) continue; // vừa có câu trả lời thì để cán bộ điền đã, chưa hỏi tiếp
      const g = o.group_id ? this.db.get(`SELECT name FROM ${T.groups} WHERE id=?`, String(o.group_id)) : null, name = g ? g.name : row.company || "Đơn nhập tay, chưa rõ nơi gửi", key = g ? `g:${o.group_id}` : `c:${name}`;
      if (!places.has(key)) places.set(key, { key, name, kind: g ? "Nhóm Zalo" : row.company ? "Công ty" : "", orders: [] }); places.get(key).orders.push(row);
    }
    const weight = p => p.orders.reduce((a, o) => a + o.needs.reduce((n, x) => n + 1 + x.guests * 3, 0), 0);
    return { side, sides: marketsOf(actor), places: [...places.values()].map(p => ({ ...p, n: p.orders.length, orders: p.orders.sort((a, b) => b.needs.reduce((n, x) => n + x.guests, 0) - a.needs.reduce((n, x) => n + x.guests, 0)).slice(0, 60) })).sort((a, b) => weight(b) - weight(a)), waiting: wait, answered: back.slice(0, 40), max: MAX_ORDERS };
  }
  /** Soạn tin: chỉ lấy tên đơn, số phiếu, điều cần hỏi. Không có phí nội bộ, tên khách hay nhóm khác. */
  compose(actor, { side = "", ids = [] } = {}) {
    const list = this.list(actor, { side }), want = new Set((Array.isArray(ids) ? ids : []).map(Number)), orders = [...list.places.flatMap(p => p.orders), ...list.waiting].filter(o => want.has(o.id)).slice(0, MAX_ORDERS); if (!orders.length) throw new AppError(400, "Hãy chọn đơn cần hỏi.");
    const text = ["Chào anh/chị, em đang tư vấn đơn anh/chị gửi. Nhờ anh/chị cho em xin thêm thông tin:", ...orders.map((o, i) => [`\n${orders.length > 1 ? `${i + 1}. ` : ""}${o.title}${o.approval_no ? ` (số phiếu ${o.approval_no})` : ""}`, ...(o.needs.length ? o.needs : []).slice(0, 8).map(n => `- ${n.ask}`)].join("\n")), "\nEm cảm ơn anh/chị."].join("\n");
    return { side: list.side, text, orders: orders.map(o => ({ id: o.id, title: o.title, fields: o.needs.slice(0, 8).map(n => n.name) })) };
  }
  /** Cán bộ bấm "Tôi đã gửi" sau khi tự gửi tin. */
  mark(actor, data = {}) {
    const { side, orders } = this.compose(actor, data), now = this._iso(); this.db.tx(() => { for (const o of orders) { this.db.run("DELETE FROM source_asks WHERE side=? AND order_id=? AND status='asked'", side, o.id); this.db.insert("source_asks", { side, order_id: o.id, fields_json: JSON.stringify(o.fields), status: "asked", asked_by: actor.id, asked_name: actor.name, asked_at: now }); } });
    this.audit.write(actor, "Đã hỏi lại nơi gửi đơn", `${orders.length} đơn`, null, null, side); return { n: orders.length };
  }
  _get(actor, id) { const r = this.db.get("SELECT * FROM source_asks WHERE id=?", Number(id) || 0), o = r && this.db.get(`SELECT * FROM ${TABLES[r.side].orders} WHERE id=?`, r.order_id); if (!r || !marketsOf(actor).includes(r.side) || !this._may(actor, r.side, o)) throw new AppError(404, "Không tìm thấy câu hỏi này."); return { r, o }; }
  /** Ghi câu trả lời. Không tự sửa đơn: cán bộ mở đơn rồi điền, để mọi thay đổi vẫn có người chịu trách nhiệm. */
  answer(actor, id, data = {}) {
    const { r, o } = this._get(actor, id), text = String(typeof data.text === "string" ? data.text : "").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, 1500); if (text.length < 2) throw new AppError(400, "Hãy ghi câu trả lời của nơi gửi đơn.");
    this.db.run("UPDATE source_asks SET status='answered', answer_enc=?, answered_name=?, answered_at=? WHERE id=?", encrypt(this.key, text), actor.name, this._iso(), r.id); this.audit.write(actor, "Ghi câu trả lời của nơi gửi đơn", this.lock._ref(r.side, o), null, null, r.side);
    return { ask: this._row(this.db.get("SELECT * FROM source_asks WHERE id=?", r.id)), order_id: o.id, side: r.side };
  }
  drop(actor, id) { const { r } = this._get(actor, id); this.db.run("UPDATE source_asks SET status='dropped' WHERE id=?", r.id); return { ok: true }; }
}
module.exports = { SourceAsks, ASK };
