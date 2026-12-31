/**
 * Bảng phí báo cho khách, chỉ web hai tab. Mỗi dòng: nước, ngành, loại hợp đồng, mức phí, áp dụng từ ngày nào; do người giữ Cài đặt nhập.
 * Web không tự đặt ra con số nào. Cán bộ chọn các đơn rồi bấm Điền theo bảng phí: xem trước từng đơn, chỉ điền vào ô Phí báo cho khách đang trống.
 * Khác với quy trình đóng phí (eu_fee_plans, chỉ nội bộ) và phí nội bộ (fee_internal).
 */
const { AppError } = require("./errors");
const { stripContacts, normalizeVi, isTradeFee } = require("./parser");
const { INDUSTRIES } = require("./constants");
const EU = require("./europe/constants");
const { eachOrder } = require("./order-list");

const MAX_ROWS = 200;
const vnToday = now => new Date(now + 7 * 3600e3).toISOString().slice(0, 10);
const line = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max), key = v => normalizeVi(String(v || "")).replace(/[^a-z0-9]+/g, " ").trim();
/** Thời hạn hợp đồng tính ra tháng: "2 năm" và "24 tháng" là một. Không có số thì null. */
const months = t => { const m = /(\d{1,2})(?:[.,](\d))? *(nam|thang)\b/.exec(normalizeVi(String(t || ""))); return m ? Math.round((Number(m[1]) + Number(m[2] || 0) / 10) * (m[3] === "nam" ? 12 : 1)) : null; };
/** Loại hợp đồng của dòng bảng phí có đúng với đơn không. Đơn không ghi hợp đồng thì không khớp dòng có ghi, vì không biết chắc. */
function sameContract(want, have) { if (!want) return true; if (!have) return false; const a = months(want), b = months(have); if (a && b) return a === b; const x = key(want), y = key(have); return !!x && ` ${y} `.includes(` ${x} `); }

class FeeRates {
  /** services: kho đơn của từng bên, { dai_loan, chau_au }. */
  constructor({ db, audit, services, now = Date.now }) { Object.assign(this, { db, audit, services, now }); }

  list(side) { const today = vnToday(this.now()); return this.db.all("SELECT * FROM fee_rates WHERE side=? ORDER BY country, industry, contract, from_date DESC, id DESC", side).map(({ side: _side, ...r }) => ({ ...r, waiting: r.from_date > today })); }

  _clean(side, d) {
    const eu = side === "chau_au", out = { country: "Đài Loan", industry: line(d.industry, 60), contract: line(d.contract, 60), fee_text: stripContacts(line(d.fee_text, 200)), from_date: line(d.from_date, 10) || vnToday(this.now()) };
    if (eu) { out.country = EU.countryName(d.country) || ""; if (!out.country) throw new AppError(400, "Hãy chọn nước."); }
    if (out.industry && !(eu ? EU.INDUSTRIES : INDUSTRIES).includes(out.industry)) throw new AppError(400, "Ngành nghề không hợp lệ.");
    if (!out.fee_text) throw new AppError(400, "Hãy nhập mức phí báo cho khách.");
    if (isTradeFee(out.fee_text)) throw new AppError(400, "Mức phí này giống mã phí nội bộ. Bảng phí hiện ra cho khách, hãy viết rõ số tiền, ví dụ \"5.200 USD\".");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(out.from_date) || Number.isNaN(Date.parse(out.from_date))) throw new AppError(400, "Ngày áp dụng không hợp lệ.");
    return out;
  }
  _name(r) { return [r.country, r.industry || "Mọi ngành", r.contract].filter(Boolean).join(", "); }
  _own(side, id) { const r = this.db.get("SELECT * FROM fee_rates WHERE id=? AND side=?", Number(id) || 0, side); if (!r) throw new AppError(404, "Dòng phí này không còn trong bảng."); return r; }
  save(actor, side, d, id = null) {
    const next = this._clean(side, d || {}), cur = id ? this._own(side, id) : null, at = new Date(this.now()).toISOString();
    if (!cur && this.db.get("SELECT COUNT(*) AS n FROM fee_rates WHERE side=?", side).n >= MAX_ROWS) throw new AppError(409, `Bảng phí đã có ${MAX_ROWS} dòng. Hãy xóa bớt dòng cũ.`);
    if (this.db.get("SELECT 1 AS x FROM fee_rates WHERE side=? AND country=? AND industry=? AND contract=? AND from_date=? AND id<>?", side, next.country, next.industry, next.contract, next.from_date, cur ? cur.id : 0)) throw new AppError(409, "Bảng đã có dòng cùng nước, ngành, hợp đồng và ngày áp dụng. Hãy sửa dòng đó.", "DUPLICATE");
    this.db.tx(() => {
      if (cur) this.db.update("fee_rates", { ...next, updated_by: actor.name, updated_at: at }, "id=?", cur.id); else this.db.insert("fee_rates", { side, ...next, created_by: actor.name, updated_by: actor.name, created_at: at, updated_at: at });
      this.audit.write(actor, cur ? "Sửa bảng phí" : "Thêm dòng bảng phí", this._name(next), cur ? { fee_text: cur.fee_text, from_date: cur.from_date, dong: this._name(cur) } : null, { fee_text: next.fee_text, from_date: next.from_date }, side);
    });
    return { rates: this.list(side) };
  }
  /** Xóa một dòng: đơn đã điền theo dòng đó vẫn giữ mức phí của mình. */
  remove(actor, side, id) { const cur = this._own(side, id); this.db.tx(() => { this.db.run("DELETE FROM fee_rates WHERE id=?", cur.id); this.audit.write(actor, "Xóa dòng bảng phí", this._name(cur), { fee_text: cur.fee_text, from_date: cur.from_date }, null, side); }); return { rates: this.list(side) }; }

  /** Dòng đúng nhất với một đơn: ghi rõ hợp đồng, ngành thì đứng trước dòng chung; cùng mức thì lấy dòng áp dụng gần đây nhất. Không có dòng nào thì null. */
  rateFor(side, o, rows = this.list(side)) {
    const country = side === "chau_au" ? o.country : "Đài Loan";
    return rows.filter(r => !r.waiting && r.country === country && (!r.industry || r.industry === o.industry) && sameContract(r.contract, o.contract_text)).sort((a, b) => Number(!!b.contract) - Number(!!a.contract) || Number(!!b.industry) - Number(!!a.industry) || b.from_date.localeCompare(a.from_date) || b.id - a.id)[0] || null;
  }
  /** Với một đơn: điền gì, hoặc vì sao để yên. */
  _plan(side, o, rows) {
    if (!o || o.status === "archived") return { skip: "Đơn không còn trong danh sách" }; if (String(o.fee_text || "").trim()) return { skip: "Ô phí đã có chữ, giữ nguyên" };
    const r = this.rateFor(side, o, rows); return r ? { fee_text: r.fee_text, rate: this._name(r) } : { skip: "Bảng phí chưa có dòng nào khớp" };
  }
  /** Xem trước, không ghi gì. */
  preview(actor, side, ids) {
    const s = this.services[side], rows = this.list(side); if (!rows.length) throw new AppError(409, "Bảng phí còn trống. Vào Cài đặt → Bảng phí để nhập trước.", "NO_RATES"); const items = [];
    eachOrder(s, ids, id => { const o = s.byId(id), p = this._plan(side, o, rows); let skip = p.skip || ""; if (o && !skip) { try { s.assertCanEdit(actor, o); s.lock.guardEdit(actor, side, o); } catch (err) { if (!err.status) throw err; skip = err.message; } } items.push({ id: Number(id), code: o ? o.code : "", title: o ? o.title : "", fee_text: skip ? "" : p.fee_text, rate: skip ? "" : p.rate, skip }); return { id }; });
    return { items, fill: items.filter(x => !x.skip).length };
  }
  /** Điền thật. Tính lại từ đầu ở đây, không nhận con số nào từ trình duyệt; ô đã có chữ thì không bao giờ ghi đè. */
  apply(actor, side, ids) {
    const s = this.services[side], rows = this.list(side); let kept = 0;
    const r = eachOrder(s, ids, id => { const o = s.byId(id), p = this._plan(side, o, rows); if (p.skip) { kept++; return { id }; } return s.update(actor, id, { fee_text: p.fee_text, version: o.version }); });
    return { ok: r.ok - kept, kept, failed: r.failed };
  }
}

/** Mỗi bên một bộ đường dẫn; bên nào do địa chỉ quyết định, xem route() ở server/app.js. */
function feeRateRoutes(route, base, side, rates) {
  route("GET", `${base}/fee-rates`, ["orders.view", "settings.manage"], () => ({ rates: rates.list(side) }));
  route("POST", `${base}/fee-rates`, "settings.manage", (req, res) => { res.status(201); return rates.save(req.user, side, req.body); });
  route("PATCH", `${base}/fee-rates/:id`, "settings.manage", req => rates.save(req.user, side, req.body, req.params.id));
  route("DELETE", `${base}/fee-rates/:id`, "settings.manage", req => rates.remove(req.user, side, req.params.id));
  route("POST", `${base}/orders/fee-preview`, "orders.edit_unpublished", req => rates.preview(req.user, side, req.body?.ids));
  route("POST", `${base}/orders/fee-fill`, "orders.edit_unpublished", req => rates.apply(req.user, side, req.body?.ids));
}

module.exports = { FeeRates, feeRateRoutes, months, sameContract };
