/**
 * Tư vấn nhanh cho cán bộ, chỉ web hai tab: gõ đúng điều khách nói ("nữ 38 tuổi cao m52 muốn làm nông") là ra đơn đang tuyển hợp với người đó,
 * rồi soạn sẵn một tin gửi khách. Web không tự gửi tin, không lưu điều vừa gõ.
 * Hiểu câu nói bằng đúng bộ của trợ lý (agent/cau-noi.js). Chỉ đọc phần đơn khách cũng thấy, cộng tên người phụ trách; không có nguồn đơn, phí nội bộ.
 */
const { AppError } = require("./errors");
const { readTw, addEu, twoWays } = require("./agent/cau-noi");
const { explainMatch, searchWithRelax } = require("./agent/match");
const { describe } = require("./agent/nlu");
const { fit, readProfile, describe: describeEu } = require("./europe/agent");

const SHOW = 12, MAX_PICK = 5, ABOUT = ["gender", "age", "height", "weight", "couple", "noExp", "tattoo", "returnee"];

class Advise {
  constructor({ finder, sides, settings, lock, now = Date.now }) { Object.assign(this, { finder, sides, settings, lock, now }); }

  /** n: số điều web hiểu được trong câu; who: câu có nói về chính người đi làm không (tuổi, nam nữ, chiều cao...). */
  look(side, text) {
    const t = String(text || "").trim().slice(0, 300); if (t.length < 2) return { n: 0, rows: [] };
    const r = side === "chau_au" ? this._eu(t) : this._tw(t), two = twoWays(t), rows = r.list.slice(0, SHOW).map(({ o, m }) => this._row(side, o, m));
    return { n: r.n, who: ABOUT.some(k => r.p[k]), said: r.said, dropped: r.dropped, choice: two && !r.p.industry ? two : null, total: r.list.length, rows };
  }
  _tw(t) {
    const p = readTw(t, { now: this.now(), rate: this.settings.get("ntd_to_vnd") }).set, n = Object.keys(p).filter(k => k !== "sort").length; if (!n) return { p, n, said: [], dropped: [], list: [] };
    const { results, dropped } = searchWithRelax(q => this.sides.dai_loan.orders.queryPublic(q), p); return { p, n, said: describe(p), dropped, list: results.map(({ order }) => ({ o: order, m: explainMatch(p, order) })) };
  }
  _eu(t) {
    const s = this.sides.chau_au.orders, all = s.queryPublic({ staff: true }).filter(o => o.status !== "closed"), p = addEu(t, readProfile(t, this.now(), [...new Set(all.map(o => o.country).filter(Boolean))]), { now: this.now() }), n = Object.keys(p).length; if (!n) return { p, n, said: [], dropped: [], list: [] };
    const run = q => all.filter(o => (!q.country || o.country === q.country) && (!q.industry || o.industry === q.industry)).map(o => ({ o, m: fit(q, o) })).filter(x => !x.m.no.length).sort((a, b) => a.m.ask.length - b.m.ask.length); let list = run(p), dropped = [];
    // Không đơn nào đủ thì bỏ nghề, rồi bỏ nước, và nói rõ đã bỏ gì. Tuổi, chiều cao thì không bao giờ bỏ.
    for (const k of ["industry", "country"]) { if (list.length || !p[k]) continue; const q = { ...p }; delete q[k]; list = run(q); if (list.length) dropped = [p[k]]; }
    return { p, n, said: describeEu(p).split(", ").filter(Boolean), dropped, list };
  }
  _row(side, o, m) {
    const ask = [...new Set([...(m.unknown || []), ...(m.unknown ? [] : m.ask)])];
    return { market: side, id: o.id, code: o.code, title: o.title, ...this.finder._line(side, o), owner_name: this.lock.ownerName(side, this.sides[side].orders.byId(o.id)), ok: m.ok, ask };
  }

  /** Tin gửi khách cho các đơn đã chọn. Chỉ ghi điều đơn có ghi; lương tạm ghi thì nói rõ là tạm ghi. Không có mã đơn. */
  letter(side, ids, { me, origin }) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))]; if (!list.length) throw new AppError(400, "Hãy chọn đơn muốn gửi."); if (list.length > MAX_PICK) throw new AppError(400, `Mỗi tin nên gửi tối đa ${MAX_PICK} đơn để khách dễ chọn.`);
    const s = this.sides[side].orders, eu = side === "chau_au", live = (eu ? s.queryPublic({}) : s.queryPublic({ status: "recruiting" }, { withCode: false })).filter(o => o.status !== "closed");
    const found = list.map(id => live.find(o => o.id === id)).filter(Boolean); if (!found.length) throw new AppError(409, "Các đơn này không còn đăng trên web. Anh/chị tìm lại giúp.");
    const age = o => (o.age_min && o.age_max ? `${o.age_min}–${o.age_max} tuổi` : o.age_max ? `đến ${o.age_max} tuổi` : o.age_min ? `từ ${o.age_min} tuổi` : ""), many = found.length > 1;
    const one = (o, i) => { const g = s.guestView ? s.guestView(o) : o, l = this.finder._line(side, g), who = [g.gender && `tuyển ${g.gender.toLowerCase().replace(" / ", ", ")}`, age(g)].filter(Boolean).join(", "); return [`${many ? `${i + 1}. ` : ""}${g.title}`, l.pay && `${eu ? "Lương" : "Lương cơ bản"}: ${l.pay}`, who && `${who[0].toUpperCase()}${who.slice(1)}`, `${origin}/hai-ben${eu ? "/chau-au" : ""}/don/${o.id}`].filter(Boolean).join("\n"); };
    return { text: `Chào anh/chị, tôi là ${me.name}. Tôi gửi anh/chị ${many ? `${found.length} đơn đang tuyển` : "đơn đang tuyển"} hợp với điều anh/chị vừa nói:\n\n${found.map(one).join("\n\n")}\n\nAnh/chị bấm vào link để xem đủ thông tin và ảnh đơn. Thích đơn nào thì nhắn lại, tôi tư vấn kỹ.`, left: list.length - found.length };
  }
}

/** Đường dẫn: chỉ cán bộ xem được đơn của bên đó. */
function adviseRoutes(route, advise, { limit, originOf }) {
  for (const [base, side] of [["/admin", "dai_loan"], ["/admin/eu", "chau_au"]]) {
    route("POST", `${base}/advise`, "orders.view", req => { limit("staffFind", req.user.id); return advise.look(side, typeof req.body?.text === "string" ? req.body.text : ""); });
    route("POST", `${base}/advise/letter`, "orders.view", req => { limit("staffFind", req.user.id); return advise.letter(side, req.body?.ids, { me: req.user, origin: originOf(req) }); });
  }
}

module.exports = { Advise, adviseRoutes };
