/**
 * Tìm đơn đang có bằng cách dán chữ, dán ảnh hay thả tệp. Chỉ có ở web hai tab.
 * Chủ dự án duyệt lần 6 lúc 00:28 ngày 01/01/2027, và lúc 00:38 duyệt thêm phần khách, cộng tác viên cũng dán được chữ, ảnh vào ô tìm kiếm và trợ lý.
 *
 * Không tạo đơn, không lưu tệp: ảnh, tệp, hồ sơ chỉ nằm trong bộ nhớ lúc đọc, đọc xong là bỏ. Nhật ký không ghi tên tệp hay nội dung.
 * Khách chỉ được so với đúng phần khách đang thấy trên web, nên không dò ra được nguồn, phí nội bộ hay mã đơn.
 * Khách, cộng tác viên, cán bộ đều thấy đơn giống bao nhiêu phần trăm (chủ dự án yêu cầu 11:55 ngày 01/01/2027). Điểm của khách tính trên đúng phần khách đang thấy, từ SURE trở lên mới nói "đúng đơn này".
 * Đọc ảnh chạy lần lượt trên máy giữ web, việc của cán bộ đứng trước việc của khách.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { normalizeVi, orderSignals } = require("./parser");
const { personalPaper, isTaiwan, signals: euSignals } = require("./europe/parser");
const { SAME } = require("./duplicates");
const { kindOf } = require("./twin-kinds");
const { evidenceOf } = require("./evidence");
const { readCv } = require("./cv-read");
const { isFilled } = require("./order-list");
const { readPrints } = require("./pic-print");
const { explainMatch } = require("./agent/match");
const { fit } = require("./europe/agent");
const { FIELDS: TW_FIELDS } = require("./orders");
const { FIELDS: EU_FIELDS, payText: euPay, placeText } = require("./europe/orders");

const MAX_TEXT = 60000, MAX_PARTS = 10, TOP = 5, KEEP_MS = 10 * 60e3, SLOW_MS = 4 * 60e3, GUEST_BYTES = 4e6, GUEST_PIXELS = 12e6, WAIT_MS = 12e3;
/** SURE: đúng đơn này; NEAR: đủ giống để đưa ra. CLOSE: các ô giống từng này mà phần lớn chữ cũng có trong đơn thì cũng là đúng đơn. LIKELY: nhiều khả năng là đơn này, nhưng khách phải mở ra xem lại. */
const SURE = 90, NEAR = 45, CLOSE = 88, LIKELY = 72;
const PAPER = "Đây là giấy tờ cá nhân, không phải tin tuyển dụng. Web không giữ lại ảnh này.", NOTHING = "Không đọc được chữ nào trong ảnh. Hãy chụp gần hơn, rõ hơn rồi thử lại.";
const PRIVATE = ["fee_internal", "source_name", "source_officer", "internal_note", "officer_id", "supplier", "code", "fee_plan_id"], OTHER = { dai_loan: "chau_au", chau_au: "dai_loan" };

const STOP = new Set("va cac cua cho la o tai co khong duoc trong ngay thang nam nu nguoi don hang tuyen dung lao dong cong ty nha may lam viec luong tuoi anh chi em lien he zalo sdt hotline gap can voi theo tu den mot hai the thi nay moi neu ai quan tam inbox".split(" "));
const wordsOf = t => new Set(normalizeVi(String(t || "").normalize("NFC")).replace(/https?:\/\/\S+/g, " ").replace(/(\d)[.,\s](?=\d{3}(?!\d))/g, "$1").split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1 && !STOP.has(w)));
/** Dòng tựa và dòng cuối của ảnh web tự chụp (server/text-draw.js): ảnh nào cũng có, không nói gì về đơn. */
const FRAME = /^\W*thong tin don hang\W*$|\bweb tu chup tu tin\b|\bhoi them,? gap can bo phu trach\b/;
const unframe = t => t.split("\n").filter(l => !FRAME.test(normalizeVi(l))).join("\n");
/** Hai bản chữ giống nhau bao nhiêu phần (0 tới 1), tính từ cả hai phía: thiếu hay thừa đều bớt điểm. */
function alike(a, b) { if (!a.size || !b.size) return 0; let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.max(a.size, b.size); }
/** Hai đơn chép theo cùng một mẫu thì chữ gần như nhau, chỉ khác con số. Một ô dưới đây ghi khác là chưa gọi là "đúng đơn này". */
const TELL = ["total_slots", "gender", "age_min", "age_max", "base_salary_ntd", "county", "country", "salary_min", "salary_max", "interview_date", "deadline"];
const clash = (v, o) => TELL.some(k => v[k] && o[k] && !(k === "base_salary_ntd" && (v.salary_assumed || o.salary_assumed)) && (k === "gender" ? !String(v[k]).includes(o[k]) && !String(o[k]).includes(v[k]) : String(v[k]) !== String(o[k])));
const squash = s => normalizeVi(String(s || "")).replace(/[^\p{L}\p{N}]+/gu, "");
/** Link đơn của web hai tab nằm trong chữ vừa dán: { dai_loan: [số], chau_au: [số] }. Link của web chính không dùng được, vì hai web đánh số đơn riêng. */
function linksIn(text) { const out = { dai_loan: [], chau_au: [] }; for (const m of String(text).matchAll(/\/hai-ben(\/chau-au)?\/don\/(\d{1,9})/g)) out[m[1] ? "chau_au" : "dai_loan"].push(Number(m[2])); return out; }

const PUBLIC_TEXT = {
  dai_loan: o => [o.title, o.company_name, o.region, o.county, o.location_detail, o.industry, o.summary, o.requirements, o.overtime_text, o.housing_text, o.fee_text, o.contract_text, o.interview_type, o.approval_no, o.salary_assumed ? "" : o.base_salary_ntd, o.total_income_min_ntd, o.total_income_max_ntd],
  chau_au: o => [o.title, o.employer, o.country, o.city, o.industry, o.jobs_text, o.summary, o.requirements, o.salary_min, o.salary_max, o.currency, o.salary_note, o.hours_text, o.overtime_text, o.housing_text, o.meal_text, o.flight_text, o.contract_text, o.language_text, o.docs_text, o.welfare_text, o.approval_no]
};
const kindOfPic = buf => (buf.subarray(0, 4).toString("hex") === "89504e47" ? "png" : buf.subarray(0, 3).toString("hex") === "ffd8ff" ? "jpg" : "");
/** Kích thước ghi ở đầu ảnh, để không mở ảnh quá lớn. 0: không đọc được. */
function pixels(buf, kind) {
  if (kind === "png") return buf.length > 24 ? buf.readUInt32BE(16) * buf.readUInt32BE(20) : 0;
  for (let i = 2; i + 9 < buf.length;) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return buf.readUInt16BE(i + 5) * buf.readUInt16BE(i + 7); i += m === 0xff ? 1 : m >= 0xd0 && m <= 0xd9 ? 2 : 2 + buf.readUInt16BE(i + 2); } return 0;
}

class Finder {
  /** sides: { dai_loan: { orders, files }, chau_au: {...} }. agents: hai trợ lý, để lấy tên và ghi câu hỏi. euOn: tab Châu Âu có đang mở cho khách không. */
  constructor({ reader, lock, users, audit, sides, textOf = () => new Map(), euOn = () => true, prints = null, now = Date.now, log = () => {} }) { Object.assign(this, { reader, lock, users, audit, sides, textOf, euOn, prints, now, log }); this.jobs = new Map(); this.queue = []; this.working = null; this.closed = false; }

  // ---------- So với kho đơn ----------
  _parts(side, text, ocr) { return this.sides[side].files.parts(text, { ocr, refTs: this.now() }).slice(0, MAX_PARTS); }
  /**
   * rows: [{ o, text }] là các đơn được đem ra so và phần chữ được phép so. Trả về các đơn giống nhất, điểm cao trước.
   * like: điểm so từng ô, cùng cách tính với phần chống trùng. share: bao nhiêu phần chữ vừa dán có trong đơn, chữ hiếm (tên nhà máy, thành phố) tính nặng hơn chữ hay gặp.
   * whole: cả bài vừa dán giống cả tin của đơn bao nhiêu phần trăm. Với khách, tin của đơn là chữ trong ảnh chụp tin mà khách đang xem được; đơn không có ảnh đó thì không tính.
   */
  _rank(side, part, rows) {
    const df = new Map(); for (const r of rows) { r.words = r.words || wordsOf(r.text); for (const w of r.words) df.set(w, (df.get(w) || 0) + 1); }
    const mine = wordsOf(part.raw), rare = w => Math.log(1 + rows.length / (df.get(w) || 0.5)), known = [...mine].filter(w => df.has(w)), all = known.reduce((t, w) => t + rare(w), 0) + (mine.size - known.length) * 0.4, out = [];
    for (const r of rows) {
      const { score: like, apart } = this.sides[side].orders.likeness(part.values, r.o), hit = known.filter(w => r.words.has(w)), share = all ? hit.reduce((t, w) => t + rare(w), 0) / all : 0;
      if (apart && share < 0.8) continue; let total = like ? Math.round(0.6 * like + 40 * share) : Math.round(88 * share); if (r.tin && !r.tinWords) r.tinWords = wordsOf(r.tin); const whole = r.tin ? Math.round(100 * alike(mine, r.tinWords)) : 0; if (whole > total) total = clash(part.values, r.o) ? Math.max(total, Math.min(whole, SURE - 1)) : whole;
      if (Math.max(total, like >= 80 ? like : 0) >= NEAR && hit.length > 1) out.push({ o: r.o, like, share, whole, total: like >= SAME ? Math.max(total, like) : like >= CLOSE && share >= 0.6 ? Math.max(total, SURE) : total });
    }
    return out.sort((a, b) => b.total - a.total || b.share - a.share);
  }
  _staffRows(side) { const s = this.sides[side].orders, T = side === "chau_au" ? "eu_orders" : "orders"; return s.db.all(`SELECT * FROM ${T}`).map(o => ({ o, tin: o.raw_text, text: [...PUBLIC_TEXT[side](o), o.raw_text].filter(Boolean).join("\n") })); }
  _guestRows(side) { const s = this.sides[side].orders, list = side === "chau_au" ? s.queryPublic({ filled: true }) : s.queryPublic({}, { withCode: false }).map(o => s.guestView(o)); const said = side === "dai_loan" ? this.textOf(list.filter(o => (o.pics || []).some(p => p.kind === "tin")).map(o => o.id)) : new Map(); return list.map(o => ({ o, tin: said.get(o.id) || "", text: [...PUBLIC_TEXT[side](o), said.get(o.id)].filter(Boolean).join("\n") })); }
  /** Chữ này nói về đơn bên nào trước. */
  _order(text, side, may) { const first = isTaiwan(text) ? "dai_loan" : euSignals(text) > orderSignals(text) + 1 ? "chau_au" : side; return [...new Set([first, side, OTHER[side]])].filter(x => may.includes(x)); }

  /** Ba dòng đủ nhận ra một đơn, cùng cách viết cho hai bên: nơi làm, lương, số người. Chỉ có ô khách cũng thấy. */
  _line(side, o) { const eu = side === "chau_au"; return { place: eu ? placeText(o) : [o.county || o.region, o.company_name].filter(Boolean).join(", "), pay: eu ? euPay(o) : o.base_salary_ntd ? `${o.base_salary_ntd.toLocaleString("vi-VN")} NT$${o.salary_assumed ? " (tạm ghi)" : ""}` : "", people: [o.total_slots && `${o.total_slots} người`, o.gender].filter(Boolean).join(", ") }; }

  /** Đơn dành cho cán bộ: kể cả đơn chờ duyệt, hết hạn, lưu trữ. Đơn của người khác khi khóa nguồn đang bật thì chỉ có thông tin tuyển dụng và tên người phụ trách. */
  _brief(side, r, part, more = {}) {
    const s = this.sides[side].orders, v = s.staffView(r.o), score = more.exact ? 100 : Math.max(r.like || r.total, r.whole || 0), kind = kindOf(side, { ...part.values, raw_text: part.raw }, r.o, r.like, { exact: !!more.exact });
    return { market: side, id: v.id, code: v.code, title: v.title, status: v.status, is_filled: isFilled(r.o), expired: r.o.status === "closed" && !!r.o.closed_reason, ...this._line(side, r.o),
      score, same: score >= SAME, by: more.by || "", percent: more.by && !more.exact ? r.like || null : score, kind, owner_name: this.lock.ownerName(side, r.o), mine: this.lock.is(this.lock.owner(side, r.o)), source_hidden: v.source_hidden || "", not_mine: !!v.not_mine };
  }
  /** Đơn mà chữ vừa dán chỉ thẳng ra: link đơn, mã đơn, hay đúng nguyên văn tin gốc. */
  _direct(side, text, rows, links) {
    const flat = ` ${normalizeVi(text).replace(/[^a-z0-9]+/g, " ")} `, whole = squash(text), out = [];
    for (const { o } of rows) {
      if (links[side].includes(o.id)) out.push([o, "Theo link đơn"]);
      else if (whole.length > 60 && o.raw_text && squash(o.raw_text) === whole) out.push([o, "Đúng nguyên văn tin"]);
      else { const c = normalizeVi(o.code || "").replace(/[^a-z0-9]+/g, " ").trim(); if (c.replace(/\D/g, "").length >= 2 && c.length >= 4 && flat.includes(` ${c} `)) out.push([o, "Cùng mã đơn"]); }
    }
    return out.slice(0, TOP);
  }

  /** Cán bộ tìm. sides: các bên người này được vào, bên đang đứng ở đầu. Chạy trong ngữ cảnh của người đang xem để phần khóa nguồn đơn che đúng. */
  staff(side, may, text, { ocr = false } = {}) {
    text = unframe(String(text || "").slice(0, MAX_TEXT)); if (personalPaper(text)) return { note: PAPER, groups: [] }; const links = linksIn(text); let best = null;
    for (const sd of this._order(text, side, may)) {
      const rows = this._staffRows(sd), direct = this._direct(sd, text, rows, links), parts = this._parts(sd, text, ocr), list = parts.length ? parts : [{ raw: text, values: {} }];
      const groups = list.map((p, i) => {
        const near = this._rank(sd, p, rows), sure = list.length === 1 || direct.length === 1 ? direct : direct.filter(([o]) => near.some(r => r.o.id === o.id)), ids = new Set(sure.map(([o]) => o.id));
        const found = [...sure.map(([o, by]) => { const like = this.sides[sd].orders.likeness(p.values, o).score; return this._brief(sd, { o, like, total: 100 }, p, { exact: by === "Đúng nguyên văn tin", by }); }), ...near.filter(r => !ids.has(r.o.id) && r.o.status !== "archived").slice(0, TOP).map(r => this._brief(sd, r, p)), ...near.filter(r => !ids.has(r.o.id) && r.o.status === "archived" && r.total >= SURE).slice(0, 1).map(r => this._brief(sd, r, p))].slice(0, TOP);
        return { n: i + 1, title: p.values.title || p.raw.split("\n").find(x => x.trim()) || "", found };
      });
      const top = Math.max(0, ...groups.flatMap(g => g.found.map(f => (f.by ? 101 : f.score)))); if (!best || top > best.top + (sd === side ? -5 : 5)) best = { top, market: sd, groups, orders: parts.length }; if (best.top >= SAME) break;
    }
    const n = best.groups.reduce((t, g) => t + g.found.length, 0); return { market: best.market, groups: best.groups, orders: best.orders, note: n ? "" : best.orders ? "Chưa có đơn nào trên web giống nội dung này." : "Không thấy đơn nào có nội dung này. Hãy dán đủ cả tin tuyển dụng." };
  }

  /** Khách, cộng tác viên tìm: chỉ các đơn và phần thông tin khách đang thấy. */
  guest(side, text, { ocr = false, face = "lao_dong" } = {}) {
    text = unframe(String(text || "").slice(0, MAX_TEXT)); if (personalPaper(text)) return this._say(side, [], { note: PAPER, face }); const links = linksIn(text), may = this.euOn() ? ["dai_loan", "chau_au"] : ["dai_loan"]; let best = null;
    for (const sd of this._order(text, may.includes(side) ? side : "dai_loan", may)) {
      const rows = this._guestRows(sd), parts = this._parts(sd, text, ocr), hit = new Map(); for (const { o } of rows) if (links[sd].includes(o.id)) hit.set(o.id, { o, total: 101 });
      for (const p of parts.length ? parts : [{ raw: text, values: {} }]) { const v = { ...p.values }; for (const k of PRIVATE) delete v[k]; for (const r of this._rank(sd, { raw: p.raw, values: v }, rows).slice(0, 4)) if (!hit.has(r.o.id) || hit.get(r.o.id).total < r.total) hit.set(r.o.id, r); }
      const list = [...hit.values()].sort((a, b) => b.total - a.total), top = list[0] ? list[0].total : 0; if (!best || top > best.top + (sd === side ? -5 : 5)) best = { top, market: sd, list, orders: parts.length }; if (top >= SURE) break;
    }
    return this._say(best.market, best.list, { face, from: side });
  }
  _say(side, list, { note = "", face, from = side }) {
    const s = this.sides[side].orders, open = list.filter(r => r.o.status !== "closed"), sure = list.filter(r => r.total >= SURE), gone = sure.filter(r => r.o.status === "closed")[0], show = (sure.length && !gone ? open.filter(r => r.total >= SURE).concat(open.filter(r => r.total < SURE).slice(0, 2)) : open).slice(0, 4), it = show[0] && show[0].total >= SURE && !gone, eu = side === "chau_au";
    // Ảnh mờ thì đọc thiếu ô nên điểm thấp, nhưng phần lớn chữ có trong đúng một đơn và cách xa đơn đứng nhì thì vẫn nhiều khả năng là đơn đó.
    const near = !it && !gone && show[0] && (show[0].total >= LIKELY || (show[0].share >= 0.65 && show[0].share - (show[1] ? show[1].share : 0) >= 0.1));
    const name = o => `"${String(o.title || "đơn này").trim()}"`, who = o => (o.officer ? `Cán bộ phụ trách: ${o.officer.name}.` : "Đơn này liên hệ qua hotline công ty."), other = side !== from && show.length ? ` Đơn này thuộc phần ${eu ? "Châu Âu" : "Đài Loan"}.` : "";
    const reply = note || (gone ? `Đơn ${name(gone.o)} ${gone.o.closed_as === "Đã tuyển xong" ? "đã tuyển đủ người" : "đã hết hạn"}, không nhận thêm hồ sơ.${show.length ? " Đơn đang tuyển gần giống:" : " Anh/chị bấm liên hệ để cán bộ tìm đơn tương tự."}`
      : it ? `Đúng đơn này: ${name(show[0].o)}. ${who(show[0].o)} Anh/chị bấm vào đơn để xem kỹ rồi bấm Liên hệ.${other}` : near ? `Nhiều khả năng là đơn ${name(show[0].o)}. ${who(show[0].o)} Anh/chị mở đơn xem lại số lượng, tuổi, lương cho chắc.${show.length > 1 ? " Kèm đơn gần giống:" : ""}${other}` : show.length ? `Chưa thấy đúng đơn này trên web. ${show.length > 1 ? `${show.length} đơn` : "Đơn"} đang tuyển gần giống nhất:${other}` : "Chưa thấy đơn nào đang tuyển giống nội dung này. Anh/chị bấm liên hệ để cán bộ kiểm tra giúp.");
    return { market: side, reply, found: it ? "dung" : near ? "co_the" : show.length ? "gan" : "khong", note, from, items: show.map((r, i) => ({ sure: i === 0 && !!it, percent: Math.min(100, r.total), order: eu ? r.o : s.guestView(r.o), ...this._line(side, r.o) })), handoff: show.length ? null : { reason: "yeu_cau_gap_nguoi", order_id: null, officer: null }, face };
  }

  // ---------- Nhận ra ảnh đã có trên web, không cần đọc chữ ----------
  /**
   * sent: vân tay ảnh do trình duyệt tính (server/pic-print.js). Khách chỉ được so với ảnh đang hiện cho khách của đơn khách đang thấy.
   * Không nhận ra, hoặc hai đơn khác nhau cùng khớp, thì trả null: trình duyệt gửi cả ảnh lên để đọc chữ như thường.
   */
  guestPrint(side, sent, { face = "lao_dong" } = {}) {
    const list = readPrints(sent); if (!this.prints || !list.length) return null; const may = this.euOn() ? [side, OTHER[side]] : ["dai_loan"];
    for (const sd of may) {
      const s = this.sides[sd].orders, rows = sd === "chau_au" ? s.queryPublic({ filled: true }) : s.queryPublic({}, { withCode: false }), hit = this.prints.match(sd, list, rows.flatMap(o => (o.pics || []).map(p => ({ order_id: o.id, file_id: p.id })))); if (!hit.length) continue;
      const by = new Map(hit.map(h => [h.order_id, h.percent])), found = rows.filter(o => by.has(o.id)).map(o => ({ o: sd === "chau_au" ? o : s.guestView(o), total: Math.max(SURE, by.get(o.id)), share: 1 })); return this._say(sd, found, { face, from: side });
    }
    return null;
  }
  /** Cán bộ: so với mọi ảnh của mọi đơn trong các bên người này được vào. Đơn của người khác vẫn chỉ hiện phần được phép thấy. */
  staffPrint(side, may, sent) {
    const list = readPrints(sent); if (!this.prints || !list.length) return null;
    for (const sd of [side, OTHER[side]].filter(x => may.includes(x))) {
      const { orders: s, files } = this.sides[sd], hit = this.prints.match(sd, list, s.db.all(`SELECT order_id, file_id FROM ${files.T.links}`)); if (!hit.length) continue;
      const found = hit.map(h => ({ h, o: s.byId(h.order_id) })).filter(x => x.o).sort((a, b) => (a.o.status === "archived") - (b.o.status === "archived") || b.o.id - a.o.id).slice(0, TOP).map(({ h, o }) => ({ ...this._brief(sd, { o, like: 100, total: 100 }, { raw: "", values: {} }, { exact: true, by: "Đúng ảnh của đơn" }), score: h.percent, percent: h.percent }));
      if (found.length) return { market: sd, groups: [{ n: 1, title: "", found }], orders: 1, note: "", text: "" };
    }
    return null;
  }

  // ---------- Trợ lý ----------
  /**
   * Tin nhắn có phải một tin tuyển dụng, một link đơn dán vào không. Câu khách tự kể ("em 28 tuổi muốn tìm việc...") thì không phải.
   * Trả về câu trả lời cùng dạng với trợ lý, hoặc null để trợ lý trả lời như thường.
   */
  chat({ user, side, may, message, persona }) {
    const text = String(message || ""), links = linksIn(text), linked = links.dai_loan.length + links.chau_au.length > 0, s = normalizeVi(text), rows = text.split("\n").filter(l => l.trim()).length;
    if (!linked && (text.trim().length < 60 || Math.max(orderSignals(text), euSignals(text)) < 3 || /\?|\b(?:em|toi|minh|chau) (?:la|muon|can|tim|nam nay|sinh|cao|nang|\d)|\b(?:tim|kiem) (?:giup|cho|don)|\bsoan\b|\bviet (?:giup|bai|tin)\b/.test(s))) return null;
    if (user) {
      const r = this.staff(side, may, text), list = r.groups.flatMap(g => g.found).slice(0, 10); if (!list.length && !linked && rows < 3) return null;
      return { face: "can_bo", mode: "luat", reply: list.length ? this.sayStaff(r) : r.note, orders: [], staff_orders: list, handoff: null, draft: null, proposals: [], sources: [], context: {} };
    }
    const r = this.guest(side, text, { face: persona === "ctv" ? "ctv" : "lao_dong" }); if (r.found === "khong" && !linked && rows < 3) return null; return this.chatOf(r);
  }
  /** Kết quả tìm của khách thành câu trả lời trong khung trợ lý. */
  chatOf(r) { const here = r.market === r.from, orders = here ? r.items.map(x => x.order) : []; return { face: r.face, mode: "luat", reply: r.reply, market: r.market, items: r.items, orders, staff_orders: [], handoff: r.handoff, draft: null, proposals: [], sources: [], context: { focus_id: here && r.items.length && r.items[0].sure ? orders[0].id : null } }; }
  sayStaff(r) { const all = r.groups.flatMap(g => g.found), top = all[0], who = top.mine ? "anh/chị đang phụ trách" : top.owner_name ? `do ${top.owner_name} phụ trách` : "chưa giao cho ai"; return top.by || top.same ? `Đơn này đã có trên web: ${top.code}, ${who}.${all.length > 1 ? ` Kèm ${all.length - 1} đơn gần giống.` : ""}` : `Chưa thấy đơn trùng hẳn. ${all.length} đơn gần giống nhất:`; }

  // ---------- So một tệp với một đơn, từng ô ----------
  _compare(side, id, text, ocr) {
    const s = this.sides[side].orders, o = s.byId(id); if (!o) throw new AppError(404, "Không tìm thấy đơn hàng."); this.lock.need(side, o); if (personalPaper(text)) return { note: PAPER, fields: [] };
    const parts = this._parts(side, text, ocr); if (!parts.length) return { note: "Không thấy đơn hàng nào trong tệp này.", fields: [] };
    const near = p => { const mine = wordsOf(`${o.title} ${o.raw_text}`), w = wordsOf(p.raw); let n = 0; for (const x of w) if (mine.has(x)) n++; return s.likeness(p.values, o).score + 100 * n / Math.max(1, w.size); }, best = parts.map(p => [near(p), p]).sort((a, b) => b[0] - a[0])[0][1], v = { ...best.values };
    for (const k of PRIVATE) if (k !== "fee_internal") delete v[k]; if (v.salary_assumed) { delete v.salary_assumed; delete v.base_salary_ntd; }
    const keys = (side === "chau_au" ? EU_FIELDS : TW_FIELDS).filter(k => k in v && !["", null, undefined, false].includes(v[k])), why = new Map(evidenceOf({ ...v, raw_text: best.raw, created_at: o.created_at }, { fields: keys, files: ocr ? [{ id: 0, name: "", ocr: true }] : [] }).fields.map(x => [x.k, x])), norm = x => normalizeVi(String(typeof x === "boolean" ? Number(x) : x ?? "")).replace(/\s+/g, " ").trim();
    const fields = keys.map(k => { const e = why.get(k) || {}, mine = o[k] === "" || o[k] === undefined || (k === "base_salary_ntd" && o.salary_assumed) ? null : o[k]; return { k, mine, theirs: v[k], state: mine === null ? "moi" : norm(mine) === norm(v[k]) ? "giong" : "khac", sure: e.sure || "", line: e.line || "" }; });
    const { score, apart } = s.likeness(best.values, o); return { note: "", score, apart, many: parts.length, version: o.version, fields: fields.sort((a, b) => "khac moi giong".indexOf(a.state) - "khac moi giong".indexOf(b.state)) };
  }

  // ---------- Khớp hồ sơ ứng viên với đơn ----------
  /** p do người đang xem sửa lại rồi gửi lên, lọc theo danh sách ô. Chỉ tính rồi trả về, không ghi gì. */
  _person(p) {
    const n = (k, lo, hi) => { const v = Number(p && p[k]); return p && p[k] !== null && p[k] !== "" && Number.isInteger(v) && v >= lo && v <= hi ? v : undefined; }, out = { age: n("age", 15, 75), height: n("height", 130, 210), weight: n("weight", 30, 150), years: n("years", 0, 50), gender: ["Nam", "Nữ"].includes(p && p.gender) ? p.gender : undefined, trade: String((p && p.trade) || "").slice(0, 60), work: String((p && p.work) || "").slice(0, 200) };
    for (const k of ["returnee", "tattoo", "couple"]) if (p && p[k] === true) out[k] = true; if (out.years === 0) out.noExp = true; return out;
  }
  match(side, data) {
    const p = this._person(data), s = this.sides[side].orders, eu = side === "chau_au", list = eu ? s.queryPublic({ staff: true }).filter(o => o.status !== "closed") : s.queryPublic({ status: "recruiting" }); if (![p.age, p.gender, p.height, p.weight, p.trade, p.work].some(Boolean)) throw new AppError(400, "Hãy ghi ít nhất tuổi, nam hay nữ, hoặc nghề của ứng viên."); const want = wordsOf(p.work);
    const rows = list.map(o => {
      const r = eu ? fit(p, o) : explainMatch(p, o), ok = [...r.ok], no = [...r.no], ask = eu ? [...r.ask] : [...r.unknown, ...r.ask.map(x => `hồ sơ chưa có ${x}`)], text = wordsOf(PUBLIC_TEXT[side](o).filter(Boolean).join("\n")), hit = [...want].filter(w => text.has(w)).length, same = !!p.trade && o.industry === p.trade;
      if (same) ok.unshift(`đúng ngành ${o.industry.toLowerCase()}`); if (p.years > 0 && o.experience_required === true && !same && !hit) ask.push("đơn cần kinh nghiệm, xem lại nghề đã làm"); const full = s.byId(o.id);
      return { rank: (same ? 40 : 0) + (want.size ? 40 * hit / want.size : 0) + ok.length * 3 - ask.length * 2 + (o.status === "urgent" ? 1 : 0), no, row: { market: side, id: o.id, code: o.code, title: o.title, ...this._line(side, o), owner_name: this.lock.ownerName(side, full), ok, no, ask } };
    }).sort((a, b) => b.rank - a.rank);
    const good = rows.filter(r => !r.no.length), near = rows.filter(r => r.no.length === 1 && r.rank > 0); return { total: good.length, checked: rows.length, fit: good.slice(0, 30).map(r => r.row), near: near.slice(0, 8).map(r => r.row) };
  }

  // ---------- Đọc tệp, ảnh ----------
  /**
   * Nhận tệp rồi trả lời ngay, đọc chạy nền. what: { mode: "find" | "compare" | "cv", side, order_id }. who: tài khoản cán bộ, hoặc null là khách.
   * Tệp nằm trong bộ nhớ tới khi đọc xong; chữ đọc được giữ tối đa 10 phút để trình duyệt hỏi kết quả, hồ sơ ứng viên thì bỏ ngay khi trình duyệt đã nhận.
   */
  start(who, buf, name, what) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError(400, "Tệp trống."); const waiting = [...this.jobs.values()].filter(j => j.status === "reading");
    if (!who) {
      const kind = kindOfPic(buf), px = kind && pixels(buf, kind); if (!kind || !px) throw new AppError(400, "Chỉ dán được ảnh JPG hoặc PNG."); if (buf.length > GUEST_BYTES || px > GUEST_PIXELS) throw new AppError(413, "Ảnh quá lớn. Anh/chị chụp màn hình phần tin tuyển dụng rồi dán lại.");
      if (waiting.filter(j => !j.who).length >= 6) throw new AppError(429, "Đang có nhiều ảnh chờ đọc. Anh/chị thử lại sau vài phút, hoặc dán chữ của tin.", "BUSY"); name = `anh.${kind}`;
    } else if (waiting.filter(j => j.who === who.id).length >= 5) throw new AppError(429, "Anh/chị đang có 5 tệp chờ đọc. Chờ đọc bớt rồi gửi tiếp.", "BUSY");
    this._sweep(); const id = crypto.randomBytes(16).toString("hex"), job = { id, who: who ? who.id : "", status: "reading", at: this.now(), buf, name: String(name || "").slice(-160), what, text: "", ocr: false, ms: 0, note: "", heard: [] };
    this.jobs.set(id, job); this.queue.push(job); this._work(); return { id, status: "reading", ahead: this._ahead(job) };
  }
  _ahead(job) { return this.queue.filter(j => j !== job && (!!j.who > !!job.who || (!!j.who === !!job.who && j.at <= job.at))).length + (this.working && !job.busy ? 1 : 0); }
  _sweep() { for (const [k, j] of this.jobs) if (this.now() - j.at > KEEP_MS && j.status !== "reading") this.jobs.delete(k); }
  _work() {
    if (this.working || this.closed || !this.queue.length) return; const k = Math.max(0, this.queue.findIndex(j => j.who)), job = this.queue.splice(k, 1)[0]; job.busy = true;
    this.working = this.lock.system(() => this._read(job)).finally(() => { this.working = null; const t = setTimeout(() => this.jobs.delete(job.id), KEEP_MS); if (t.unref) t.unref(); this._work(); });
  }
  async _read(job) {
    const from = this.now(), buf = job.buf; job.buf = null;
    try { const r = await this.reader.read(buf, job.name, { first: true, quick: job.what.mode === "find" }); Object.assign(job, { status: "done", text: String(r.text || "").slice(0, MAX_TEXT), ocr: !!r.ocr, note: r.text ? "" : r.note || NOTHING }); }
    catch (err) { if (!(err instanceof AppError)) this.log("Đọc tệp để tìm đơn lỗi:", err && err.message); Object.assign(job, { status: "error", note: err instanceof AppError ? err.message : "Không đọc được tệp này. Hãy thử lại." }); }
    job.ms = this.now() - from; job.name = ""; for (const go of job.heard.splice(0)) go();
  }
  /** Chờ tới khi đọc xong, lâu nhất là ms, để trình duyệt có kết quả ngay lúc đọc xong chứ không phải hỏi đi hỏi lại. */
  async ready(who, id, ms = WAIT_MS) {
    const j = this.jobs.get(String(id)); if (!j || j.who !== (who ? who.id : "") || j.status !== "reading" || j.heard.length >= 4) return; let t;
    await Promise.race([new Promise(ok => j.heard.push(ok)), new Promise(ok => { t = setTimeout(ok, ms); if (t.unref) t.unref(); })]); clearTimeout(t);
  }
  /** Trình duyệt hỏi kết quả. Phần so đơn tính ngay lúc này, theo đúng quyền của người đang hỏi. */
  result(who, id, { may = [] } = {}) {
    const j = this.jobs.get(String(id)); if (!j || j.who !== (who ? who.id : "")) throw new AppError(404, "Lần đọc này không còn. Hãy gửi lại tệp.", "GONE");
    if (j.status === "reading") return { id: j.id, status: "reading", ahead: this._ahead(j), waited: this.now() - j.at, slow: this.now() - j.at > SLOW_MS }; const { mode, side, order_id, face } = j.what, base = { id: j.id, status: j.status, ms: j.ms, note: j.note }; if (mode === "cv") this.jobs.delete(j.id);
    if (j.status === "error" || !j.text) return { ...base, status: "error" };
    if (mode === "compare") return { ...base, ...this._compare(side, order_id, j.text, j.ocr) };
    if (mode === "cv") return { ...base, profile: readCv(j.text, { now: this.now() }) };
    return who ? { ...base, ...this.staff(side, may, j.text, { ocr: j.ocr }), text: j.text.slice(0, 4000) } : { ...base, ...this.guest(side, j.text, { ocr: j.ocr, face }) };
  }
  async stop() { this.closed = true; this.queue = []; for (const j of this.jobs.values()) for (const go of j.heard.splice(0)) go(); this.jobs.clear(); await Promise.allSettled([this.working].filter(Boolean)); }
}

/**
 * Đường dẫn của phần tìm, chỉ web hai tab gọi. Khách: dán chữ, dán ảnh. Cán bộ: thêm tệp Word, PDF, Excel, so tệp với đơn, khớp hồ sơ.
 * raw: phần nhận tệp của express, truyền vào để tệp này không phải biết tới máy chủ web.
 */
function finderRoutes(route, finder, { limit, hit, raw, sideOf, users }) {
  const text = v => { const t = typeof v === "string" ? v.trim() : ""; if (t.length < 8) throw new AppError(400, "Hãy dán nội dung tin tuyển dụng, hoặc link của đơn."); return t; }, face = v => (v === "ctv" ? "ctv" : "lao_dong"), str = v => (typeof v === "string" ? v : "");
  route("POST", "/public/find", "public", req => { limit("find", req.ip); hit("find"); return finder.guest(sideOf(req.body?.market), text(req.body?.text), { face: face(req.body?.persona) }); });
  route("POST", "/public/find-pic", "public", (req, res) => { limit("findPic", req.ip); limit("findPicAll", "all"); hit("find"); const r = finder.start(null, req.body, "", { mode: "find", side: sideOf(req.query.market), face: face(req.query.persona) }); res.status(202); return r; }, { body: raw("4mb") });
  // cho=1: giữ câu hỏi lại tới khi đọc xong rồi mới trả lời.
  const wait = async (who, req) => { if (req.query.cho === "1") await finder.ready(who, req.params.id); };
  route("GET", "/public/find-pic/:id", "public", async req => { await wait(null, req); return finder.result(null, req.params.id); });
  // Chỉ nhận vân tay của ảnh, không nhận ảnh. { found: null } là chưa nhận ra, trình duyệt gửi ảnh lên đọc chữ.
  route("POST", "/public/find-print", "public", req => { limit("find", req.ip); const r = finder.guestPrint(sideOf(req.body?.market), req.body?.prints, { face: face(req.body?.persona) }); if (r) hit("find"); return r || { found: null }; });
  for (const [base, side] of [["/admin", "dai_loan"], ["/admin/eu", "chau_au"]]) {
    const may = req => users.sidesOf(req.user);
    route("POST", `${base}/find`, "orders.view", req => { limit("staffFind", req.user.id); return finder.staff(side, may(req), text(req.body?.text)); });
    // mode: find tìm đơn, compare so với một đơn, cv đọc hồ sơ ứng viên. Tệp chỉ nằm trong bộ nhớ, không ghi ra đĩa.
    route("POST", `${base}/find-file`, "orders.view", (req, res) => { limit("files", req.user.id); const mode = ["compare", "cv"].includes(req.query.mode) ? req.query.mode : "find", r = finder.start(req.user, req.body, str(req.query.name), { mode, side, order_id: Number(req.query.order) || 0 }); if (mode === "cv") finder.audit.write(req.user, "Đọc hồ sơ ứng viên để tìm đơn hợp", "", null, null, side); res.status(202); return r; }, { body: raw("20mb") });
    route("GET", `${base}/find-file/:id`, "orders.view", async req => { await wait(req.user, req); return finder.result(req.user, req.params.id, { may: may(req) }); });
    route("POST", `${base}/find-print`, "orders.view", req => { limit("staffFind", req.user.id); return finder.staffPrint(side, may(req), req.body?.prints) || { groups: null }; });
    route("POST", `${base}/match`, "orders.view", req => { limit("staffFind", req.user.id); return finder.match(side, req.body || {}); });
  }
}

module.exports = { Finder, finderRoutes, linksIn, SURE, NEAR };
