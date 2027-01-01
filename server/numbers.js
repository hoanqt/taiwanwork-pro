/**
 * Số liệu theo vai trò, phễu, báo cáo và tệp tải về, chỉ web hai tab (lần 11).
 * - Mỗi con số có định nghĩa ở METRICS: tính thế nào, lấy từ đâu, kỳ nào, ai xem. Đổi cách tính thì sửa luôn chỗ đó.
 * - Ai thấy gì do máy chủ quyết định: cán bộ chỉ có số của mình, quản lý có số của bên mình. Lọc theo nhóm Zalo chỉ thấy nhóm mình được xem (lock).
 * - Báo cáo và tệp tải về không có tên, số điện thoại khách, nhóm Zalo, người gửi, tin gốc, phí nội bộ. Mỗi lần tải có một dòng nhật ký.
 * - Chưa đặt chỉ tiêu: chỉ hiện con số và so với kỳ liền trước, tới khi có đủ số nền.
 */
const { AppError } = require("./errors");
const { MARKETS, can, marketsOf } = require("./permissions");
const { infoOf } = require("./order-standard");
const { STATUS: LEAD_STATUS } = require("./leads");
const { toXlsx, toCsv } = require("./export");
const { plus, startOf, pct } = require("./insight-two");

const DAY = 86400e3, MAX_DAYS = 400, vnDay = t => new Date(t + 7 * 3600e3).toISOString().slice(0, 10);
const TABLES = { dai_loan: { orders: "orders", groups: "zalo_groups", company: "company_name" }, chau_au: { orders: "eu_orders", groups: "eu_groups", company: "employer" } };
const ORDER_STATUS = { published: "Đang đăng", pending: "Chờ duyệt", closed: "Hết hạn, đã đóng", archived: "Lưu trữ" };
const REACHED = ["called", "appointment", "applied", "passed"];

const WHO = { all: "Mọi người có quyền xem đơn", own: "Cán bộ thấy số của mình; quản lý thấy cả bên", boss: "Quản lý, Super Admin", insight: "Người có quyền xem Khách hỏi gì" };
/** Định nghĩa từng chỉ số, hiện nguyên văn ở trang Số liệu. */
const METRICS = [
  ["don_moi", "Đơn mới nhập", "Số đơn được tạo trong kỳ, kể cả đơn web tự đọc từ Zalo, tệp.", "Ngày tạo của đơn", "Kỳ đang chọn", "all"],
  ["don_dang", "Đơn đăng trong kỳ", "Số đơn có lần đăng gần nhất nằm trong kỳ. Đơn đăng lại tính theo lần sau.", "Ngày đăng của đơn", "Kỳ đang chọn", "all"],
  ["dang_tuyen", "Đơn đang tuyển", "Số đơn khách đang thấy trên web.", "Trạng thái đơn", "Ngay lúc mở trang", "all"],
  ["cho_duyet", "Đơn chờ duyệt", "Số đơn chưa ai duyệt.", "Trạng thái đơn", "Ngay lúc mở trang", "all"],
  ["du_7", "Đơn đủ 7 thông tin", "Số đơn đang tuyển có đủ nước, nghề, lương, phí, tuổi, sức khỏe, hạn nộp hoặc lịch thi, chia cho số đơn đang tuyển.", "Các ô của đơn", "Ngay lúc mở trang", "all"],
  ["khach_moi", "Khách mới", "Số khách để lại số trong kỳ, cộng khách cán bộ nhập thay.", "Mục Khách hàng", "Kỳ đang chọn", "own"],
  ["dung_hen", "Gọi đúng hẹn", "Trong số khách mới đã tới giờ phải gọi: số người được gọi lần đầu trước hoặc đúng hạn, chia cho tổng số.", "Giờ gọi đầu, hạn gọi đầu", "Khách mới trong kỳ", "own"],
  ["phieu_mo", "Phiếu đang mở", "Số phiếu hỗ trợ chưa xong.", "Mục Phiếu hỗ trợ", "Ngay lúc mở trang", "own"],
  ["phieu_tre", "Phiếu quá hạn", "Số phiếu chưa xong mà đã qua hạn xử lý.", "Mục Phiếu hỗ trợ", "Ngay lúc mở trang", "own"],
  ["ho_so", "Hồ sơ đang theo", "Số hồ sơ người lao động đã có lời đồng ý, chưa dừng, chưa xóa.", "Mục Hồ sơ người lao động", "Ngay lúc mở trang", "own"],
  ["xem", "Phễu: xem đơn", "Số lượt mở xem một đơn. Một người xem ba đơn tính ba lượt.", "Bộ đếm của trang khách, không ghi ai", "Kỳ đang chọn", "insight"],
  ["lien_he", "Phễu: bấm liên hệ", "Số lượt bấm Liên hệ và Nhắn Zalo.", "Bộ đếm của trang khách", "Kỳ đang chọn", "insight"],
  ["de_so", "Phễu: để lại số", "Bằng chỉ số Khách mới. Từ bước này trở đi đếm theo người, và chỉ đếm những người vào trong kỳ.", "Mục Khách hàng", "Khách mới trong kỳ", "own"],
  ["lien_he_duoc", "Phễu: liên hệ được", "Trong nhóm khách mới: người đang ở bước Đã gọi, Hẹn, Nộp hồ sơ, Trúng tuyển; người đã Dừng thì tính khi trước đó từng qua một bước khác. Gọi không nghe máy thì chưa tính.", "Bước chăm sóc khách", "Khách mới trong kỳ", "own"],
  ["dang_ky", "Phễu: đăng ký", "Trong nhóm khách mới: người đã Nộp hồ sơ, hoặc hồ sơ đã tới bước Đăng ký.", "Bước chăm sóc khách, hồ sơ người lao động", "Khách mới trong kỳ", "own"],
  ["phong_van", "Phễu: phỏng vấn", "Trong nhóm khách mới: hồ sơ đã tới bước Phỏng vấn, hoặc khách đã Trúng tuyển.", "Hồ sơ người lao động", "Khách mới trong kỳ", "own"],
  ["trung_tuyen", "Phễu: trúng tuyển", "Trong nhóm khách mới: khách Trúng tuyển hoặc hồ sơ đã tới bước Đạt.", "Bước chăm sóc khách, hồ sơ", "Khách mới trong kỳ", "own"],
  ["xuat_canh", "Phễu: xuất cảnh", "Trong nhóm khách mới: hồ sơ đã tới bước Đã xuất cảnh.", "Hồ sơ người lao động", "Khách mới trong kỳ", "own"]
].map(([id, name, how, from, period, who]) => ({ id, name, how, from, period, who: WHO[who] }));
const REPORTS = { don: "Đơn hàng", can_bo: "Cán bộ", lao_dong: "Người lao động" };

class NumbersService {
  constructor({ db, audit, users, lock, services, leads, tickets, workers, now = Date.now }) { Object.assign(this, { db, audit, users, lock, services, leads, tickets, workers, now }); }
  _iso(t = this.now()) { return new Date(t).toISOString(); }

  /** Kỳ và bộ lọc, đã bỏ phần người này không được lọc. */
  _ask(actor, q = {}) {
    const today = vnDay(this.now()), ok = d => /^\d{4}-\d\d-\d\d$/.test(d || "") && !Number.isNaN(Date.parse(d)), days = Math.min(MAX_DAYS, Math.max(1, Number(q.days) || 30)); let to = ok(q.to) && q.to <= today ? q.to : today, from = ok(q.from) && q.from <= to ? q.from : plus(to, 1 - days);
    if (Date.parse(to) - Date.parse(from) > MAX_DAYS * DAY) from = plus(to, -MAX_DAYS); const mine = marketsOf(actor), sides = mine.includes(q.side) ? [q.side] : mine, len = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
    const boss = can(actor, "leads.all"), list = can(actor, "orders.view"), manyOrders = list && (boss || can(actor, "orders.edit_published") || !can(actor, "orders.edit_own")), text = k => String(q[k] || "").trim().slice(0, 120);
    return { from, to, days: len, sides, boss, list, manyOrders, officer: boss || manyOrders ? text("officer") : "", group: list ? text("group") : "", company: list ? text("company") : "", industry: text("industry"), status: ORDER_STATUS[q.status] ? q.status : "", before: { from: plus(from, -len), to: plus(from, -1) } };
  }
  _narrow(a) { return !!(a.group || a.company || a.industry || a.status); }
  /** Đơn nằm trong bộ lọc, của các bên đang chọn. */
  _orders(actor, a) {
    if (!a.list) return []; const out = [];
    for (const side of a.sides) for (const o of this.db.all(`SELECT * FROM ${TABLES[side].orders}`)) {
      if (!a.manyOrders && !this.lock.owns(actor, side, o)) continue; if (a.officer && (a.officer === "none" ? this.lock.owner(side, o) : this.lock.owner(side, o) !== a.officer)) continue;
      if (a.status && o.status !== a.status) continue; if (a.industry && o.industry !== a.industry) continue; if (a.company && String(o[TABLES[side].company] || "").trim() !== a.company) continue; if (a.group && !(`${side}:${o.group_id}` === a.group && this.lock.sees(side, o))) continue;
      out.push({ side, o });
    }
    return out;
  }
  _in(t, a) { return !!t && t >= startOf(a.from) && t < startOf(plus(a.to, 1)); }
  _leads(actor, a, orders, period = a) {
    if (!can(actor, "leads.own")) return []; const ids = this._narrow(a) ? new Set(orders.map(x => `${x.side}:${x.o.id}`)) : null;
    return this.db.all("SELECT id, status, officer_id, order_id, market, created_at, first_call_at, first_due_at, entered_by FROM leads WHERE created_at>=? AND created_at<? AND market IN (SELECT value FROM json_each(?))", startOf(period.from), startOf(plus(period.to, 1)), JSON.stringify(a.sides))
      .filter(l => (a.boss || l.officer_id === actor.id) && (!a.officer || (a.officer === "none" ? !l.officer_id : l.officer_id === a.officer)) && (!ids || ids.has(`${l.market}:${l.order_id}`)));
  }
  _far(leads) { // mỗi khách đã đi xa tới đâu: theo bước chăm sóc và theo hồ sơ
    const ids = JSON.stringify(leads.map(l => l.id)), steps = new Map(); for (const r of this.db.all("SELECT w.lead_id AS lead, s.step AS step FROM workers w JOIN worker_steps s ON s.worker_id=w.id WHERE w.lead_id IN (SELECT value FROM json_each(?))", ids)) steps.set(r.lead, (steps.get(r.lead) || new Set()).add(r.step));
    const moved = new Map(this.db.all("SELECT lead_id, COUNT(*) AS n FROM lead_events WHERE kind='status' AND lead_id IN (SELECT value FROM json_each(?)) GROUP BY lead_id", ids).map(r => [r.lead_id, r.n])), ORDER = Object.keys(require("./workers").STEPS), at = (l, k) => [...(steps.get(l.id) || [])].some(s => ORDER.indexOf(s) >= ORDER.indexOf(k)), is = (l, ...k) => k.includes(l.status);
    const n = f => leads.filter(f).length, flown = l => at(l, "da_bay"), passed = l => is(l, "passed") || at(l, "dat"), met = l => passed(l) || at(l, "pv"), joined = l => met(l) || is(l, "applied") || at(l, "dang_ky"), reached = l => joined(l) || is(l, ...REACHED) || (l.status === "stopped" && (moved.get(l.id) || 0) >= 2);
    return { de_so: leads.length, lien_he_duoc: n(reached), dang_ky: n(joined), phong_van: n(met), trung_tuyen: n(passed), xuat_canh: n(flown), typed: n(l => !!l.entered_by) };
  }
  _guest(actor, a, orders, period = a) { // lượt xem, bấm liên hệ của khách; có lọc thì chỉ cộng đơn trong bộ lọc
    if (!can(actor, "insight.view")) return null; const only = this._narrow(a) || a.officer ? new Set(orders.map(x => `${x.side}:${x.o.id}`)) : null, sum = { xem: 0, lien_he: 0 };
    for (const r of this.db.all("SELECT side, key, SUM(n) AS n FROM guest_counts WHERE day>=? AND day<=? AND side IN (SELECT value FROM json_each(?)) GROUP BY side, key", period.from, period.to, JSON.stringify(a.sides))) { const m = /^(xem|lien_he|zalo)(?::(\d+))?$/.exec(r.key); if (m && (!only || only.has(`${r.side}:${m[2]}`))) sum[m[1] === "xem" ? "xem" : "lien_he"] += r.n; }
    return sum;
  }
  _onTime(leads) { const now = this._iso(), due = leads.filter(l => l.first_call_at || l.first_due_at < now), ok = due.filter(l => l.first_call_at && l.first_call_at <= l.first_due_at); return { n: ok.length, of: due.length, rate: pct(ok.length, due.length) }; }

  /** Trang Số liệu: các ô số, phễu, danh sách để lọc. Phần người này không có quyền xem thì không có trong câu trả lời. */
  board(actor, q) {
    const a = this._ask(actor, q), orders = this._orders(actor, a), leads = this._leads(actor, a, orders), old = this._leads(actor, a, orders, a.before), guest = this._guest(actor, a, orders), oldGuest = this._guest(actor, a, orders, a.before), cards = [], put = (id, n, more = {}) => cards.push({ id, name: METRICS.find(m => m.id === id).name, n, ...more });
    if (a.list) {
      const live = orders.filter(x => x.o.status === "published"), full = live.filter(x => infoOf(x.side, x.o).n === 7).length, count = (k, p) => orders.filter(x => this._in(x.o[k], p)).length;
      put("dang_tuyen", live.length); put("cho_duyet", orders.filter(x => x.o.status === "pending").length); put("don_moi", count("created_at", a), { was: count("created_at", a.before) }); put("don_dang", count("published_at", a), { was: count("published_at", a.before) }); put("du_7", full, { of: live.length, rate: pct(full, live.length) });
    }
    if (can(actor, "leads.own")) {
      const t = this._onTime(leads), o = this._onTime(old), open = this._tickets(actor, a), files = this._files(actor, a).filter(w => !["khong_dat", "dung"].includes(w.step)).length; put("khach_moi", leads.length, { was: old.length }); put("dung_hen", t.n, { of: t.of, rate: t.rate, was_rate: o.rate });
      put("phieu_mo", open.length); put("phieu_tre", open.filter(x => x.due_at && x.due_at < this._iso()).length, { bad: true }); put("ho_so", files);
    }
    const f = can(actor, "leads.own") ? this._far(leads) : null, steps = [...(guest ? [["xem", guest.xem, oldGuest.xem], ["lien_he", guest.lien_he, oldGuest.lien_he]] : []), ...(f ? ["de_so", "lien_he_duoc", "dang_ky", "phong_van", "trung_tuyen", "xuat_canh"].map(k => [k, f[k]]) : [])];
    return {
      from: a.from, to: a.to, days: a.days, before: a.before, scope: a.boss || a.manyOrders ? "all" : "own", sides: marketsOf(actor).map(id => ({ id, name: MARKETS[id] })), side: a.sides.length === 1 ? a.sides[0] : "", cards,
      funnel: steps.map(([id, n, was], i) => ({ id, name: METRICS.find(m => m.id === id).name.replace(/^Phễu: (.)/u, (_m, c) => c.toUpperCase()), n, ...(was === undefined ? {} : { was }), rate: i && id !== "de_so" ? pct(n, steps[i - 1][1]) : null })), typed: f ? f.typed : 0,
      choices: this._choices(actor, a), metrics: METRICS, reports: this.reportsFor(actor), can_export: can(actor, "reports.export"), filter: { officer: a.officer, group: a.group, company: a.company, industry: a.industry, status: a.status }
    };
  }
  _tickets(actor, a) { const mine = can(actor, "leads.all"); return this.db.all("SELECT officer_id, side, due_at, order_id FROM tickets WHERE erased_at IS NULL AND status<>'done' AND side IN (SELECT value FROM json_each(?))", JSON.stringify(a.sides)).filter(t => (mine || t.officer_id === actor.id) && (!a.officer || (a.officer === "none" ? !t.officer_id : t.officer_id === a.officer))); }
  _files(actor, a) { const mine = can(actor, "leads.all"); return this.db.all("SELECT * FROM workers WHERE erased_at IS NULL AND consent_at IS NOT NULL AND side IN (SELECT value FROM json_each(?)) ORDER BY id DESC", JSON.stringify(a.sides)).filter(w => (mine || w.officer_id === actor.id) && (!a.officer || (a.officer === "none" ? !w.officer_id : w.officer_id === a.officer))); }
  _choices(actor, a) {
    const out = { status: Object.entries(ORDER_STATUS).map(([id, name]) => ({ id, name })), officers: [], groups: [], companies: [], industries: [] }; if (!a.list && !a.boss) return { ...out, status: [] };
    if (a.boss || a.manyOrders) out.officers = this.users.listFor(a.sides).filter(u => u.status === "active").map(u => ({ id: u.id, name: u.name }));
    const names = k => [...new Set(k)].filter(Boolean).sort((x, y) => x.localeCompare(y, "vi")), all = a.list ? this._orders(actor, { ...a, group: "", company: "", industry: "", status: "", officer: "" }) : [];
    out.companies = names(all.map(x => String(x.o[TABLES[x.side].company] || "").trim())).slice(0, 300); out.industries = names(all.map(x => x.o.industry));
    if (a.list && can(actor, "scan.view")) for (const side of a.sides) for (const g of this.db.all(`SELECT id, name, officer_id FROM ${TABLES[side].groups} WHERE status<>'removed' ORDER BY name`)) if (this.lock.seesGroup(g)) out.groups.push({ id: `${side}:${g.id}`, name: g.name });
    return out;
  }

  // ---------- Báo cáo ----------
  reportsFor(actor) { return Object.entries(REPORTS).filter(([id]) => this._mayReport(actor, id)).map(([id, name]) => ({ id, name })); }
  _mayReport(actor, id) { return id === "don" ? can(actor, "orders.view") : id === "can_bo" ? can(actor, "leads.all") : id === "lao_dong" && can(actor, "leads.own"); }
  /** { name, head, rows, note }. Ô đầu mỗi dòng của đơn, hồ sơ là số để mở; không cột nào nói ra nguồn đơn hay tên khách. */
  report(actor, id, q) {
    if (!REPORTS[id]) throw new AppError(404, "Không có báo cáo này."); if (!this._mayReport(actor, id)) throw new AppError(403, "Tài khoản của bạn không xem được báo cáo này.", "FORBIDDEN");
    const a = this._ask(actor, q), names = new Map(this.db.all("SELECT id, name FROM users").map(u => [u.id, u.name])), day = t => (t ? vnDay(Date.parse(t)).split("-").reverse().join("/") : ""), two = a.sides.length > 1;
    const out = id === "don" ? this._reportOrders(actor, a, names, day) : id === "can_bo" ? this._reportStaff(actor, a) : this._reportWorkers(actor, a, names, day);
    return { id, name: REPORTS[id], from: a.from, to: a.to, ...out, head: two ? out.head : out.head.filter((_h, i) => i !== out.sideAt), rows: two ? out.rows : out.rows.map(r => r.filter((_c, i) => i !== out.sideAt)) };
  }
  _reportOrders(actor, a, names, day) {
    const orders = this._orders(actor, a).filter(x => a.status || x.o.status !== "archived"), insight = can(actor, "insight.view"), seen = new Map(), leads = new Map(), put = (m, k, f, n = 1) => { const v = m.get(k) || {}; v[f] = (v[f] || 0) + n; m.set(k, v); };
    if (insight) for (const r of this.db.all("SELECT side, key, SUM(n) AS n FROM guest_counts WHERE day>=? AND day<=? GROUP BY side, key", a.from, a.to)) { const m = /^(xem|lien_he|zalo):(\d+)$/.exec(r.key); if (m) put(seen, `${r.side}:${m[2]}`, m[1] === "xem" ? "xem" : "lien_he", r.n); }
    const who = can(actor, "leads.own"); if (who) for (const l of this._leads(actor, { ...a, group: "", company: "", industry: "", status: "", officer: "" }, [])) { const k = `${l.market}:${l.order_id}`; put(leads, k, "n"); if (["applied", "passed"].includes(l.status)) put(leads, k, "ap"); if (l.status === "passed") put(leads, k, "ok"); }
    const rows = orders.sort((x, y) => (x.o.status === "published" ? 0 : 1) - (y.o.status === "published" ? 0 : 1) || String(y.o.created_at).localeCompare(String(x.o.created_at))).map(({ side, o }) => { const i = infoOf(side, o), s = seen.get(`${side}:${o.id}`) || {}, l = leads.get(`${side}:${o.id}`) || {}; return [o.code, MARKETS[side], o.title, o[TABLES[side].company] || "", o.industry || "", side === "chau_au" ? [o.city, o.country].filter(Boolean).join(", ") : o.county || o.region || "", ORDER_STATUS[o.status], names.get(this.lock.owner(side, o)) || "Chưa giao", day(o.created_at), day(o.published_at), `${i.n}/${i.of}`, i.thieu.join(", "), ...(insight ? [s.xem || 0, s.lien_he || 0] : []), ...(who ? [l.n || 0, l.ap || 0, l.ok || 0] : [])]; });
    return { sideAt: 1, head: ["Mã đơn", "Bên", "Tên đơn", "Nhà máy, chủ sử dụng", "Ngành", "Nơi làm", "Trạng thái", "Người phụ trách", "Ngày tạo", "Ngày đăng", "Đủ thông tin", "Còn thiếu", ...(insight ? ["Lượt xem", "Bấm liên hệ"] : []), ...(who ? ["Khách mới", "Nộp hồ sơ", "Trúng tuyển"] : [])], rows, note: "Mọi đơn chưa lưu trữ. Lượt xem, bấm liên hệ, khách mới tính trong kỳ đang chọn." };
  }
  _reportStaff(actor, a) {
    const rows = [], orders = this._orders(actor, { ...a, officer: "" }), leads = this._leads(actor, { ...a, officer: "" }, orders), files = this._files(actor, { ...a, officer: "" }), open = this._tickets(actor, { ...a, officer: "" }), now = this._iso();
    const people = this.users.listFor(a.sides).filter(u => u.status === "active" && (can(u, "leads.own") || can(u, "orders.edit_unpublished"))).map(u => [u.id, u.name]);
    for (const [id, name] of [...people, ["", "Chưa giao cho ai"]]) {
      if (a.officer && (a.officer === "none" ? id : id !== a.officer)) continue; const mine = orders.filter(x => (this.lock.owner(x.side, x.o) || "") === id), live = mine.filter(x => x.o.status === "published"), l = leads.filter(x => (x.officer_id || "") === id), f = this._far(l), t = this._onTime(l), p = open.filter(x => (x.officer_id || "") === id), w = files.filter(x => (x.officer_id || "") === id);
      const full = live.reduce((s, x) => s + infoOf(x.side, x.o).n, 0), row = [name, live.length, mine.filter(x => this._in(x.o.published_at, a)).length, live.length ? `${(Math.round((full * 10) / live.length) / 10).toLocaleString("vi-VN")}/7` : "", l.length, t.of ? `${t.n}/${t.of}` : "", f.lien_he_duoc, f.dang_ky, f.trung_tuyen, p.length, p.filter(x => x.due_at && x.due_at < now).length, w.filter(x => !["khong_dat", "dung"].includes(x.step)).length, f.xuat_canh]; if (id || row.slice(1).some(x => x && x !== "")) rows.push(row);
    }
    return { sideAt: -1, head: ["Cán bộ", "Đơn đang tuyển", "Đăng trong kỳ", "Thông tin trung bình", "Khách mới", "Gọi đúng hẹn", "Liên hệ được", "Đăng ký", "Trúng tuyển", "Phiếu đang mở", "Phiếu quá hạn", "Hồ sơ đang theo", "Xuất cảnh"], rows, note: "Khách mới tới Trúng tuyển, Xuất cảnh: đếm trên những khách vào trong kỳ. Số ít người thì đừng dùng để so ai hơn ai." };
  }
  _reportWorkers(actor, a, names, day) {
    const W = require("./workers"), today = vnDay(this.now()), next = new Map(); for (const d of this.db.all("SELECT worker_id, kind, at FROM worker_dates WHERE done_at IS NULL AND at>=? ORDER BY at DESC", this._iso())) next.set(d.worker_id, d);
    const papers = new Map(); for (const p of this.db.all("SELECT worker_id, have, expires_on FROM worker_papers")) { const x = papers.get(p.worker_id) || { n: 0, have: 0, soon: 0 }; x.n++; if (p.have) x.have++; if (p.expires_on && Date.parse(p.expires_on) - Date.parse(today) < 30 * DAY) x.soon++; papers.set(p.worker_id, x); }
    const ids = this._narrow(a) ? new Set(this._orders(actor, a).map(x => `${x.side}:${x.o.id}`)) : null, rows = this._files(actor, a).filter(w => (!ids || ids.has(`${w.side}:${w.order_id}`)) && (!["khong_dat", "dung"].includes(w.step) || this._in(w.step_at, a))).map(w => { const p = papers.get(w.id) || { n: 0, have: 0, soon: 0 }, d = next.get(w.id); return [`Hồ sơ #${w.id}`, MARKETS[w.side], { ...W.STEPS, ...W.ENDS }[w.step] || w.step, day(w.step_at), Math.max(0, Math.floor((this.now() - Date.parse(w.step_at)) / DAY)), w.order_title || "", names.get(w.officer_id) || "Chưa giao", p.n ? `${p.have}/${p.n}` : "", p.soon || 0, d ? `${W.DATES[d.kind] || "Lịch hẹn"}, ${day(d.at)}` : "", day(w.created_at)]; });
    return { sideAt: 1, head: ["Hồ sơ", "Bên", "Đang ở bước", "Từ ngày", "Số ngày ở bước này", "Đơn", "Cán bộ", "Giấy tờ đã có", "Giấy sắp hết hạn", "Lịch kế tiếp", "Ngày lập"], rows, note: "Hồ sơ đang theo, và hồ sơ dừng hay không đạt trong kỳ. Không ghi tên, số điện thoại; cần thì mở hồ sơ theo số." };
  }
  async file(actor, id, format, q) {
    if (!can(actor, "reports.export")) throw new AppError(403, "Tài khoản của bạn không được tải báo cáo.", "FORBIDDEN"); const r = this.report(actor, id, q), csv = format === "csv", data = csv ? toCsv([r.head, ...r.rows]) : await toXlsx(r.head, r.rows, r.name);
    const sides = q && MARKETS[q.side] && marketsOf(actor).includes(q.side) ? q.side : marketsOf(actor).length > 1 ? "" : marketsOf(actor)[0]; this.audit.write(actor, "Tải báo cáo", `${r.name}, ${r.rows.length} dòng, từ ${r.from} tới ${r.to}, ${csv ? "CSV" : "Excel"}`, null, null, sides || "dai_loan");
    return { data, type: csv ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name: `bao-cao-${id.replace("_", "-")}-${r.to}.${csv ? "csv" : "xlsx"}` };
  }
}
module.exports = { NumbersService, METRICS, REPORTS, LEAD_STATUS };
