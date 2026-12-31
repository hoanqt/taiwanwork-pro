/**
 * Căn cứ của từng ô, và chỗ lệch giữa chữ với ảnh. Chỉ có ở web hai tab (chủ dự án duyệt lần 6 lúc 00:28 ngày 01/01/2027).
 * Đơn đọc ra từ tệp thì nhớ dòng nào nằm ở tệp nào (remember). Ảnh gửi kèm hay đính thêm vào một đơn đã có thì đọc rồi so với đơn (heard): chữ ghi 10 người, ảnh ghi 20 người là một chỗ lệch.
 * Web không tự chọn bên nào đúng và không tự sửa đơn: chỗ lệch nằm chờ tới khi người có quyền sửa đơn chọn, hoặc sửa đơn cho khớp.
 */
const { AppError } = require("./errors");
const { evidenceOf } = require("./evidence");

/** Những ô mà lệch là sai việc: người lao động hỏi trước tiên và nộp hồ sơ theo đó. */
const FIELDS = {
  dai_loan: ["total_slots", "gender", "age_min", "age_max", "base_salary_ntd", "height_male", "height_female", "weight_male", "weight_female", "county", "deadline", "interview_date", "approval_no"],
  chau_au: ["total_slots", "gender", "age_min", "age_max", "salary_min", "salary_max", "currency", "country", "city", "height_male", "height_female", "weight_male", "weight_female", "deadline", "interview_date", "approval_no"]
};
const empty = v => v === null || v === undefined || v === "", same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const lines = t => String(t || "").split(/[\n\f]/).map(x => x.replace(/\s+/g, " ").trim());

class Clashes {
  /** files: { dai_loan, chau_au } là kho tệp của từng bên, gắn sau vì kho tệp dựng sau. */
  constructor({ db, audit, lock, history, services, now = Date.now }) { Object.assign(this, { db, audit, lock, history, services, now, files: {} }); }
  join(side, files) { this.files[side] = files; files.clashes = this; }

  // ---------- Đơn đọc ra từ tệp nào ----------
  /** read: [{ id, text }] theo thứ tự các tệp đã đọc. ids: các đơn vừa tạo. Tin gốc của đơn là một phần của chữ đó, dò từng dòng xem nằm ở tệp nào. */
  remember(side, ids, read) {
    const pages = read.map(r => ({ id: r.id, has: new Set(lines(r.text).filter(Boolean)), all: lines(r.text).join("\n") }));
    for (const id of ids) {
      const o = this.services[side].byId(id); if (!o) continue; const mine = lines(o.raw_text); let last = pages[0] ? pages[0].id : 0;
      const map = mine.map(l => { if (!l) return 0; const hit = pages.find(p => p.id === last && p.has.has(l)) || pages.find(p => p.has.has(l)) || pages.find(p => p.id === last && p.all.includes(l)) || pages.find(p => p.all.includes(l)); return hit ? (last = hit.id) : last; });
      this.db.run("INSERT OR REPLACE INTO order_sources (side,order_id,map_json) VALUES (?,?,?)", side, id, JSON.stringify(pages.length === 1 ? [pages[0].id] : map));
    }
  }
  _map(side, id) { const r = this.db.get("SELECT map_json FROM order_sources WHERE side=? AND order_id=?", side, id); return r ? JSON.parse(r.map_json) : null; }
  /** Tệp mà tin gốc của đơn được đọc ra. Đơn có từ trước bản này thì không có sổ ghi, coi tệp có trước đơn là tệp gốc. */
  _own(side, o, list) {
    const map = this._map(side, o.id); if (map) return list.filter(f => map.includes(f.id)); if (!o.raw_text) return [];
    const v = this.db.get("SELECT rebuilt FROM order_versions WHERE side=? AND order_id=? AND no=1", side, o.id); return v && !v.rebuilt ? [] : list.filter(f => String(f.created_at) <= String(o.created_at));
  }
  _filesOf(side, id) { return this.files[side] ? this.files[side]._names(id) : []; }

  // ---------- Ảnh đính vào đơn đã có ----------
  /** Vừa đọc chữ trong một tệp của đơn. Ghi lại các ô mà tệp nói khác đơn. Tệp chính là nguồn của đơn, hay có nhiều đơn, thì thôi. */
  heard(side, fileId, text, ocr) {
    const T = this.files[side].T; if (!String(text || "").trim()) return;
    for (const { order_id } of this.db.all(`SELECT order_id FROM ${T.links} WHERE file_id=?`, fileId)) {
      const o = this.services[side].byId(order_id), f = this._filesOf(side, order_id).find(x => x.id === fileId); if (!o || !f || this._own(side, o, [f]).length) continue;
      const list = this.files[side].parts(text, { ocr, refTs: Date.parse(o.posted_at || o.created_at) || this.now() }); if (list.length !== 1) continue; const v = { ...list[0].values }; if (v.salary_assumed) delete v.base_salary_ntd;
      const seen = new Map(evidenceOf({ ...v, raw_text: list[0].raw, created_at: o.created_at, posted_at: o.posted_at }, { fields: FIELDS[side] }).fields.map(x => [x.k, x])), at = new Date(this.now()).toISOString();
      for (const k of FIELDS[side]) {
        const hit = seen.get(k); if (empty(v[k]) || !hit || !["chac", "xem"].includes(hit.sure) || (!empty(o[k]) && same(o[k], v[k]) && !(k === "base_salary_ntd" && o.salary_assumed))) continue;
        this.db.run("INSERT OR IGNORE INTO order_clashes (side,order_id,file_id,field,value_json,line,at) VALUES (?,?,?,?,?,?,?)", side, o.id, fileId, k, JSON.stringify(v[k]), hit.line, at);
      }
    }
  }
  /** Còn đang lệch: chưa ai chọn, đơn chưa sửa cho khớp, và tệp vẫn còn trong đơn. */
  _open(side, o) {
    const files = new Map(this._filesOf(side, o.id).map(f => [f.id, f.name]));
    return this.db.all("SELECT * FROM order_clashes WHERE side=? AND order_id=? AND answer='' ORDER BY id", side, o.id).map(r => ({ id: r.id, k: r.field, file_id: r.file_id, file: files.get(r.file_id), theirs: JSON.parse(r.value_json), line: r.line, mine: empty(o[r.field]) || (r.field === "base_salary_ntd" && o.salary_assumed) ? null : o[r.field] })).filter(c => c.file !== undefined && (c.mine === null || !same(c.mine, c.theirs)));
  }
  /** Số chỗ lệch của nhiều đơn: Map số đơn -> số chỗ. */
  countOf(side, ids) { const out = new Map(), want = new Set(ids); for (const { order_id } of this.db.all("SELECT DISTINCT order_id FROM order_clashes WHERE side=? AND answer=''", side)) if (want.has(order_id)) { const o = this.services[side].byId(order_id), n = o ? this._open(side, o).filter(c => c.mine !== null).length : 0; if (n) out.set(order_id, n); } return out; }
  /** Đơn đang đăng hoặc chờ duyệt mà chữ và ảnh nói khác nhau, để nhắc ở Tổng quan. Chỉ đơn mà người đang xem thấy được nguồn. */
  waiting(side) { const s = this.services[side]; return this.db.all("SELECT DISTINCT order_id FROM order_clashes WHERE side=? AND answer=''", side).map(r => s.byId(r.order_id)).filter(o => o && ["published", "pending"].includes(o.status) && this.lock.sees(side, o) && this._open(side, o).some(c => c.mine !== null)).map(o => ({ id: o.id, code: o.code, status: o.status })); }

  _need(side, id) { const o = this.services[side].byId(id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); this.lock.need(side, o); return o; }
  /** Giữ số đang có trong đơn. Muốn lấy số trong ảnh thì sửa đơn, vì sửa đơn mới qua đủ các bước kiểm tra. */
  keep(actor, side, id, clash) {
    const o = this._need(side, id), s = this.services[side]; s.assertCanEdit(actor, o); this.lock.guardEdit(actor, side, o); const c = this._open(side, o).find(x => x.id === Number(clash)); if (!c) throw new AppError(404, "Chỗ này đã được xử lý rồi.");
    this.db.tx(() => { this.db.update("order_clashes", { answer: "keep", answered_by: actor.name, answered_at: new Date(this.now()).toISOString() }, "id=?", c.id); s.note(actor, "Chọn số liệu giữa chữ và ảnh", o, `Giữ số đang có trong đơn, không lấy ${c.theirs} ở tệp ${c.file}`.slice(0, 200)); }); return this.proof(side, o.id);
  }

  /** Mở đơn, xem từng ô lấy từ đâu. Đơn nhập tay không có tin gốc thì chỉ có tên người nhập. */
  proof(side, id) {
    const o = this._need(side, id), s = this.services[side], files = this._own(side, o, this._filesOf(side, o.id)).map(f => ({ id: f.id, name: f.name, ocr: !!f.ocr })), map = this._map(side, o.id), group = side === "dai_loan" ? s._suppliers().get(o.group_id) || "" : "";
    return { manual: !o.raw_text, by: o.created_by || "", ...evidenceOf(o, { files, map: map && map.length > 1 ? map : null, hands: this.history.handEdits(side, o.id), supplier: group }), clashes: this._open(side, o) };
  }
}

const proofRoutes = (route, base, side, { clashes, history }) => {
  route("GET", `${base}/orders/:id/proof`, "orders.view", req => clashes.proof(side, req.params.id));
  route("POST", `${base}/orders/:id/clashes/:clash`, "orders.edit_unpublished", req => { if (req.body?.choice !== "keep") throw new AppError(400, "Lựa chọn không hợp lệ."); return clashes.keep(req.user, side, req.params.id, req.params.clash); });
  route("GET", `${base}/orders/:id/history`, "orders.view", req => history.list(side, req.params.id));
  route("GET", `${base}/orders/:id/history/:no`, "orders.view", req => history.at(side, req.params.id, req.params.no));
};

module.exports = { Clashes, proofRoutes };
