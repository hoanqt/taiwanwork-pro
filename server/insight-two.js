/**
 * Tự cải tiến, chỉ web hai tab (lần 11). Mở rộng InsightService trên cùng các bảng, không phải hệ thống thứ hai.
 * - Khách hỏi gì cho cả hai bên, theo ngày, tuần, tháng, so với kỳ liền trước.
 * - Hằng ngày: đề xuất từ tìm kiếm (không ra đơn, bộ lọc hay dùng, chỗ bấm lỗi) và từ các bước của form đăng ký.
 * - Hằng tuần: chấm điểm. Mỗi điểm giữ đủ tử số, mẫu số để tính lại bằng tay ra cùng con số.
 * - Hằng tháng: gom đề xuất, góp ý còn mở thành lộ trình theo vai trò.
 * Không đề xuất nào tự áp dụng: chỉ Super Admin bấm Duyệt (insight.decide) mới có thay đổi, như trước. Ở đây không có tên khách, số điện thoại, nguồn đơn.
 * Claude chạy theo lịch vẫn chỉ đọc đúng phần cũ (claudeReport ở insight.js), không thấy góp ý của cán bộ.
 */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { InsightService } = require("./insight");
const { redact } = require("./agent/guard");
const { approvedTopics, vnDate } = require("./agent/knowledge");
const { BO_DE, CAU, cham } = require("./agent/bo-de-tuan");
const { LOC, LOI } = require("./visits");
const { MARKETS, marketsOf, roleOf, ROLES_TWO } = require("./permissions");

const DAY = 86400e3, PERIODS = { ngay: 1, tuan: 7, thang: 30 }, PERIOD_NAMES = { ngay: "Hôm nay", tuan: "7 ngày", thang: "30 ngày" };
const CYCLES = { ngay: "Hằng ngày", tuan: "Hằng tuần", thang: "Hằng tháng" };
/** Ô không đọc từ tin, hoặc chỉ nội bộ: không tính vào tỷ lệ đọc đúng. */
const NOT_READ = new Set(["code", "officer_id", "supplier", "fee_internal", "source_name", "source_officer", "internal_note", "ctv_note", "fee_plan_id", "urgent", "fast_visa", "salary_assumed"]);
/** Dưới chừng này lượt thì con số chưa nói lên điều gì, không đề xuất. Claude chọn các con số này. */
const MIN = { find: 30, empty: 0.3, form: 20, filter: 30, quiet: 20, error: 5, wrong: 3 };
const ROLE_OF_KIND = { answer: "Người lao động", web: "Người lao động", data: "Cán bộ tuyển dụng" };
const MAX_IDEAS_A_DAY = 10;

const pct = (n, of) => (of ? Math.round((n * 1000) / of) / 10 : null);
const parse = t => { try { return JSON.parse(t) || {}; } catch { return {}; } };
const line = (v, max) => String(typeof v === "string" ? v : "").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, max);
/** Thứ hai của tuần có ngày này, giờ Việt Nam. */
const monday = day => { const d = new Date(`${day}T00:00:00Z`); return new Date(d - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10); };
const plus = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** 0 giờ ngày đó ở Việt Nam, viết theo giờ quốc tế như trong cơ sở dữ liệu. */
const startOf = day => new Date(Date.parse(`${day}T00:00:00Z`) - 7 * 3600e3).toISOString();

class InsightTwo extends InsightService {
  constructor({ history, services, ...rest }) { super(rest); Object.assign(this, { history, services }); this.agents = null; }

  _guests(side, from, to) { const rows = this.db.all("SELECT key, SUM(n) AS n FROM guest_counts WHERE side=? AND day>=? AND day<=? GROUP BY key", side, from, to), one = k => (rows.find(r => r.key === k) || { n: 0 }).n, all = p => rows.filter(r => r.key === p || r.key.startsWith(`${p}:`)).reduce((a, r) => a + r.n, 0); return { rows, one, all }; }
  _sum(side, from, to) {
    const q = this.db.all("SELECT outcome, COUNT(*) AS n FROM agent_questions WHERE side=? AND day>=? AND day<=? GROUP BY outcome", side, from, to), n = (...o) => q.filter(r => o.includes(r.outcome)).reduce((a, r) => a + r.n, 0), total = q.reduce((a, r) => a + r.n, 0), base = total - n("contact", "guard"), g = this._guests(side, from, to);
    return { from, to, total, base, unsolved: n("staff", "missing", "no_order"), rate: pct(n("staff", "missing", "no_order"), base), no_order: n("no_order"), xem: g.all("xem"), lien_he: g.all("lien_he") + g.all("zalo"), form_gui: g.all("form_gui"), tim: g.one("tim"), tim_0: g.one("tim_0") };
  }
  /** Trang Khách hỏi gì, cải tiến: số liệu của một bên trong một kỳ, đặt cạnh kỳ liền trước. */
  board(actor, { side = "", period = "tuan" } = {}) {
    const sides = marketsOf(actor); side = sides.includes(side) ? side : sides[0]; period = PERIODS[period] ? period : "tuan"; const days = PERIODS[period], today = vnDate(this.now()), from = plus(today, 1 - days);
    return { side, sides: sides.map(id => ({ id, name: MARKETS[id] })), period, periods: PERIOD_NAMES, report: this.report(days, side), now: this._sum(side, from, today), before: this._sum(side, plus(from, -days), plus(from, -1)), suggestions: this.list("AND side=?", side) };
  }
  list(more = "", ...params) { return this.db.all(`SELECT * FROM suggestions WHERE kind<>'staff' ${more} ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, CASE WHEN status IN ('new','approved') THEN created_at ELSE '' END, updated_at DESC, id DESC LIMIT 60`, ...params).map(s => this._view(s)); }
  _view(s) { return { ...super._view(s), side: s.side, cycle: s.cycle, cycle_name: CYCLES[s.cycle] || "", note: s.note }; }

  // ---------- Hằng ngày ----------
  suggest() { super.suggest(); for (const side of Object.keys(MARKETS)) this.daily(side); this.weekly(); }
  _say(side, cycle, key, kind, title, detail) { return this._put({ key: `${side}:${key}`, side, cycle, kind, title: `${title}`, detail }); }
  daily(side) {
    const today = vnDate(this.now()), from = plus(today, -6), g = this._guests(side, from, today), say = (...a) => this._say(side, "ngay", ...a);
    const rows = this.db.all("SELECT * FROM agent_questions WHERE side=? AND day>=?", side, from), count = list => { const m = new Map(); for (const k of list) m.set(k, (m.get(k) || 0) + 1); return [...m]; };
    if (side === "chau_au") { // bên Đài Loan đã có ở InsightService.suggest
      for (const [name, n] of count(rows.flatMap(r => r.missing.split("|").filter(Boolean)))) if (n >= 5) say(`field:${name}`, "data", `Bổ sung ${name} vào tin đơn`, `${n} lượt khách hỏi ${name} trong 7 ngày mà đơn chưa ghi. Cán bộ hỏi lại người đăng tin rồi điền vào đơn.`);
      for (const [name, n] of count(rows.filter(r => r.outcome === "no_order" && (r.industry || r.region)).map(r => [r.industry, r.region].filter(Boolean).join(", ")))) if (n >= 3) say(`want:${name}`, "data", `Tìm thêm đơn: ${name}`, `${n} lượt khách tìm trong 7 ngày mà web không có đơn phù hợp.`);
      for (const [topic, n] of count(rows.filter(r => r.outcome === "staff" && r.topic.startsWith("eu_")).map(r => r.topic))) if (n >= 3) say(`note:${topic}`, "data", `Ghi thêm vào ghi chú đơn: ${this.nameOf(topic).replace("Hỏi: ", "")}`, `${n} lượt hỏi trong 7 ngày mà không đơn nào ghi. Viết vào Ghi chú gửi cộng tác viên thì trợ lý trả lời được.`);
    }
    // Tìm kiếm
    const find = g.one("tim"), empty = g.one("tim_0"), used = new Map(); for (const r of g.rows) { const k = /^loc:(.+)$/.exec(r.key); if (k && LOC[k[1]]) used.set(LOC[k[1]], (used.get(LOC[k[1]]) || 0) + r.n); }
    const top = [...used].sort((a, b) => b[1] - a[1]), all = top.reduce((a, [, n]) => a + n, 0), fast = new Set(Object.entries(LOC).filter(([k]) => /^L[a-z]/.test(k)).map(([, v]) => v));
    if (find >= MIN.find && empty / find >= MIN.empty) say("tim0", "web", "Nhiều lượt tìm không ra đơn", `${empty} trong ${find} lượt gõ tìm 7 ngày qua không ra đơn nào (${pct(empty, find)}%). ${top.length ? `Khách hay lọc: ${top.slice(0, 3).map(([k, n]) => `${k} ${n} lượt`).join(", ")}. ` : ""}Nên xem lại từ khóa và tìm thêm đơn đúng chỗ khách cần.`);
    const hot = top.find(([k]) => !fast.has(k)); if (hot && hot[1] >= MIN.filter && hot[1] / all >= 0.3) say(`loc:${hot[0]}`, "web", `Đưa bộ lọc ${hot[0]} ra ngoài danh sách`, `${hot[1]} trong ${all} lượt lọc 7 ngày qua là ${hot[0]} (${pct(hot[1], all)}%), mà khách phải mở bảng lọc mới thấy.`);
    for (const r of g.rows) { const m = /^loi:(.+)$/.exec(r.key); if (m && LOI[m[1]] && r.n >= MIN.error) say(`loi:${m[1]}`, "web", `Có lỗi ở ${LOI[m[1]]}`, `Máy khách báo ${r.n} lượt lỗi ở ${LOI[m[1]]} trong 7 ngày. Nhờ Claude mở thử và sửa.`); }
    const views = new Map(), touched = new Set(); for (const r of g.rows) { const m = /^(xem|zalo|lien_he|form_gui):(\d+)$/.exec(r.key); if (m) m[1] === "xem" ? views.set(Number(m[2]), r.n) : touched.add(Number(m[2])); }
    const quiet = [...views].filter(([id, n]) => n >= MIN.quiet && !touched.has(id)).map(([id, n]) => [this.services[side].byId(id), n]).filter(([o]) => o && o.status === "published").sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (quiet.length) say("vang", "data", "Đơn nhiều người xem mà chưa ai liên hệ", `${quiet.map(([o, n]) => `${o.title} (${n} lượt xem)`).join("; ")}. Nên xem lại lương, phí, điều kiện đã ghi rõ chưa.`);
    // Form đăng ký: bước nào rơi nhiều nhất
    const f = this.formSteps(side, from, today), open = f[0].n; if (open >= MIN.form) { const worst = f.slice(1).map((s, i) => ({ ...s, from: f[i], lost: f[i].n - s.n })).filter(s => s.lost > 0).sort((a, b) => b.lost - a.lost)[0]; if (worst && worst.lost / open >= 0.25) say("form", "web", `Form đăng ký: khách dừng nhiều nhất ở bước ${worst.name.toLowerCase()}`, `${f.map(s => `${s.name} ${s.n}`).join(", ")} (7 ngày). ${worst.lost} người qua bước ${worst.from.name.toLowerCase()} rồi thôi. ${worst.fix}`); }
    const seen = g.all("xem"), act = g.all("lien_he") + g.all("zalo") + open; if (seen >= 200 && act / seen < 0.02) say("moi", "web", "Khách xem đơn nhưng ít bấm liên hệ", `${seen} lượt xem đơn, chỉ ${act} lượt bấm liên hệ hay mở form trong 7 ngày (${pct(act, seen)}%). Nên đổi lời mời hoặc chỗ đặt nút.`);
  }
  nameOf(topic) { return require("./insight").topicName(topic); }
  /** Phễu của form Đăng ký tư vấn, cùng con số với trang Lượt xem, liên hệ. */
  formSteps(side, from, to) {
    const g = this._guests(side, from, to); return [["Mở form", g.one("form_mo"), ""], ["Điền tên", g.one("form_ten"), "Nên rút gọn lời mở đầu để khách thấy ngay ô cần điền."], ["Điền số điện thoại", g.one("form_so"), "Nên nói rõ ai gọi, gọi lúc nào, và số chỉ dùng để tư vấn."], ["Tích ô đồng ý", g.one("form_ok"), "Nên xem lại câu xin đồng ý có dài quá không. Đổi câu này phải duyệt lại từng chữ."], ["Gửi", g.all("form_gui"), "Nên thử lại nút gửi trên điện thoại yếu, mạng chậm."]].map(([name, n, fix]) => ({ name, n, fix }));
  }

  // ---------- Hằng tuần ----------
  /** Chấm bộ đề trên đơn thật. Trợ lý ở đây không ghi gì vào Khách hỏi gì. */
  async exam() {
    const out = { bo_de: BO_DE, total: CAU.length, right: 0, wrong: [] }, approved = approvedTopics(this.settings.all()), { dai_loan, chau_au } = this.agents();
    for (const c of CAU) {
      const live = this.services[c.ben].queryPublic({}); let why = ""; try { why = cham(c, await (c.ben === "chau_au" ? chau_au : dai_loan).reply({ message: c.cau }), { live, approved }); } catch (err) { why = `lỗi khi trả lời: ${String(err.message).slice(0, 80)}`; }
      if (why) out.wrong.push({ side: c.ben, cau: c.cau, why }); else out.right++;
    }
    return { ...out, rate: pct(out.right, out.total) };
  }
  /** Ô đọc từ tin, tệp có đúng không: chỉ tính đơn web tự đọc trong kỳ mà đã có cán bộ sửa hoặc bấm đăng, vì đơn chưa ai xem thì chưa biết đúng hay sai. */
  reading(fromIso, toIso) {
    const out = { orders: 0, cells: 0, fixed: 0, added: 0, fields: {} };
    for (const v of this.db.all("SELECT side, order_id, after_json FROM order_versions WHERE no=1 AND action<>'Nhập tay' AND at>=? AND at<?", fromIso, toIso)) {
      const later = this.db.all("SELECT user_id, after_json FROM order_versions WHERE side=? AND order_id=? AND no>1", v.side, v.order_id).filter(r => r.user_id); if (!later.length) continue;
      const first = parse(v.after_json), o = this.services[v.side].byId(v.order_id); if (!o) continue; const touched = new Set(later.flatMap(r => Object.keys(parse(r.after_json)))), same = (a, b) => String(a ?? "").trim() === String(typeof b === "boolean" ? Number(b) : b ?? "").trim();
      out.orders++; for (const k of Object.keys(first)) if (!NOT_READ.has(k) && k !== "status") { out.cells++; if (touched.has(k) && !same(first[k], o[k])) { out.fixed++; out.fields[k] = (out.fields[k] || 0) + 1; } }
      for (const k of touched) if (!NOT_READ.has(k) && !(k in first) && k in o && o[k] !== null && o[k] !== "") out.added++;
    }
    return { ...out, rate: pct(out.cells - out.fixed, out.cells) };
  }
  async score(week) {
    const last = plus(week, 6), side = Object.fromEntries(Object.keys(MARKETS).map(m => [m, this._sum(m, week, last)])), base = Object.values(side).reduce((a, s) => a + s.base, 0), unsolved = Object.values(side).reduce((a, s) => a + s.unsolved, 0);
    return { week, to: last, exam: await this.exam(), asked: { base, unsolved, rate: pct(unsolved, base) }, read: this.reading(startOf(week), startOf(plus(week, 7))) };
  }
  /** Tuần vừa xong mà chưa có điểm thì chấm, một lần. Chấm chạy sau, không giữ việc định kỳ lại. */
  weekly() {
    const week = plus(monday(vnDate(this.now())), -7); if (this.scoring || !this.agents || this.db.get("SELECT 1 AS x FROM week_scores WHERE week=?", week)) return this.scoring || null;
    return (this.scoring = this.score(week).then(d => { this.db.run("INSERT OR IGNORE INTO week_scores (week,data_json,created_at) VALUES (?,?,?)", week, JSON.stringify(d), this._iso()); this._afterScore(week, d); return d; }).catch(() => null).finally(() => { this.scoring = null; }));
  }
  _afterScore(week, d) {
    const old = this._score(plus(week, -7)), say = (...a) => this._say("dai_loan", "tuan", ...a), vn = `${week.slice(8)}/${week.slice(5, 7)}`;
    if (d.exam.wrong.length >= MIN.wrong) say("bo-de", "web", `Trợ lý làm sai ${d.exam.wrong.length} câu trong bộ đề tuần`, `Tuần từ ${vn}: đúng ${d.exam.right}/${d.exam.total}. Câu sai: ${d.exam.wrong.slice(0, 5).map(w => `"${w.cau}"`).join("; ")}. Nhờ Claude sửa luật hiểu câu rồi chấm lại.`);
    if (old && old.asked.rate !== null && d.asked.rate !== null && d.asked.base >= 20 && d.asked.rate - old.asked.rate >= 5) say("giam", "web", "Trợ lý giúp được ít hơn tuần trước", `Chưa giúp được ${d.asked.unsolved}/${d.asked.base} câu (${d.asked.rate}%), tuần trước ${old.asked.rate}%. Xem bảng chủ đề để biết khách hỏi gì mới.`);
    const bad = Object.entries(d.read.fields).sort((a, b) => b[1] - a[1])[0]; if (bad && bad[1] >= 5) say(`doc:${bad[0]}`, "web", "Cán bộ hay phải sửa cùng một ô khi duyệt đơn", `${bad[1]} đơn trong tuần từ ${vn} phải sửa ô "${bad[0]}" sau khi web đọc. Nhờ Claude xem lại luật đọc ô này.`);
  }
  _score(week) { const r = this.db.get("SELECT data_json FROM week_scores WHERE week=?", week); return r ? parse(r.data_json) : null; }
  scores(n = 8) { return this.db.all("SELECT data_json FROM week_scores ORDER BY week DESC LIMIT ?", n).map(r => parse(r.data_json)).map((d, i, all) => { const p = all[i + 1], diff = (a, b) => (a === null || a === undefined || b === null || b === undefined ? null : Math.round((a - b) * 10) / 10); return { ...d, change: p && p.exam.bo_de === d.exam.bo_de ? diff(d.exam.rate, p.exam.rate) : null, ask_change: p ? diff(d.asked.rate, p.asked.rate) : null, read_change: p ? diff(d.read.rate, p.read.rate) : null }; }); }

  // ---------- Góp ý của cán bộ ----------
  addIdea(actor, data = {}) {
    const title = redact(line(data.title, 120)).text, detail = redact(line(data.detail, 800)).text; if (title.length < 5) throw new AppError(400, "Hãy ghi ngắn gọn muốn đổi điều gì, từ 5 chữ trở lên.");
    const mine = marketsOf(actor), side = mine.includes(data.side) ? data.side : mine[0]; if (this.db.get("SELECT COUNT(*) AS n FROM suggestions WHERE by_id=? AND created_at>=?", actor.id, this._iso(this.now() - DAY)).n >= MAX_IDEAS_A_DAY) throw new AppError(429, `Mỗi người gửi tối đa ${MAX_IDEAS_A_DAY} góp ý một ngày.`);
    const now = this._iso(), id = this.db.insert("suggestions", { key: `staff:${crypto.randomUUID()}`, kind: "staff", side, title, detail, origin: "staff", status: "new", by_id: actor.id, by_role: roleOf(actor), created_at: now, updated_at: now }); this.audit.write(actor, "Gửi góp ý cải tiến", title, null, null, side);
    return this._idea(this.db.get("SELECT * FROM suggestions WHERE id=?", id));
  }
  _idea(s) { const u = this.db.get("SELECT name FROM users WHERE id=?", s.by_id), v = this._view(s); return { id: v.id, title: v.title, detail: v.detail, side: v.side, status: v.status, status_name: { new: "Chờ xem", approved: "Đã duyệt, chờ làm", done: "Đã làm xong", dismissed: "Chưa làm" }[v.status], note: v.note, by: u ? u.name : "Tài khoản đã xóa", role: ROLES_TWO[s.by_role] || "", created_at: v.created_at, decided_at: v.decided_at }; }
  myIdeas(actor) { return this.db.all("SELECT * FROM suggestions WHERE by_id=? ORDER BY id DESC LIMIT 50", actor.id).map(s => this._idea(s)); }
  /** Góp ý của cán bộ các bên mà người này được xem. */
  ideas(actor) { return this.db.all("SELECT * FROM suggestions WHERE kind='staff' AND side IN (SELECT value FROM json_each(?)) ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, id DESC LIMIT 60", JSON.stringify(marketsOf(actor))).map(s => this._idea(s)); }
  /** Như cũ, thêm lời trả lời cho người góp ý. */
  decide(actor, id, data = {}) { const out = super.decide(actor, id, data), note = line(data.note, 400); if (!note) return out; this.db.run("UPDATE suggestions SET note=? WHERE id=?", note, out.id); return { ...out, note }; }

  // ---------- Hằng tháng ----------
  /** Mọi đề xuất, góp ý còn mở, xếp theo vai trò được lợi; việc đã duyệt đứng trước. Chỉ gom lại để chủ dự án chọn, không tự duyệt gì. */
  roadmap(actor) {
    const mine = JSON.stringify(marketsOf(actor)), open = this.db.all("SELECT * FROM suggestions WHERE status IN ('new','approved') AND side IN (SELECT value FROM json_each(?)) ORDER BY CASE status WHEN 'approved' THEN 0 ELSE 1 END, created_at", mine), groups = new Map();
    for (const s of open) { const k = s.kind === "staff" ? ROLES_TWO[s.by_role] || "Cán bộ" : ROLE_OF_KIND[s.kind]; if (!groups.has(k)) groups.set(k, []); groups.get(k).push({ id: s.id, title: s.title, detail: s.detail, side: s.side, side_name: MARKETS[s.side] || "", status: s.status, from: s.kind === "staff" ? "Góp ý của cán bộ" : s.origin === "claude" ? "Claude đề xuất" : CYCLES[s.cycle] || "Web tự rút ra", created_at: s.created_at }); }
    const since = this._iso(this.now() - 30 * DAY), kinds = this.db.all("SELECT kind, COUNT(*) AS n FROM tickets WHERE created_at>=? AND side IN (SELECT value FROM json_each(?)) GROUP BY kind ORDER BY n DESC LIMIT 5", since, mine), names = require("./tickets").KINDS;
    return { month: vnDate(this.now()).slice(0, 7), groups: [...groups].map(([name, items]) => ({ name, items })), tickets: kinds.map(k => ({ name: names[k.kind] || k.kind, n: k.n })), done: this.db.get("SELECT COUNT(*) AS n FROM suggestions WHERE status='done' AND updated_at>=? AND side IN (SELECT value FROM json_each(?))", since, mine).n };
  }
}
module.exports = { InsightTwo, CYCLES, monday, plus, startOf, pct };
