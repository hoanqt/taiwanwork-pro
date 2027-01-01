/**
 * Khách hỏi gì: ghi lại câu hỏi của người lao động và cộng tác viên, thống kê mỗi ngày, rồi đề xuất chỗ cần sửa.
 * - Nội dung câu hỏi được che số điện thoại, giấy tờ, tên trước khi lưu, mã hóa, để ở thư mục riêng data/cau-hoi (không nằm trong bản sao lưu) và xóa sau KEEP_DAYS ngày.
 *   Câu khẩn cấp hay khiếu nại chỉ đếm, không lưu chữ. Trong cơ sở dữ liệu chỉ còn con số theo chủ đề, không có gì nối về một người.
 * - Đề xuất chỉ là đề xuất: người có quyền bấm Duyệt thì mới có thay đổi.
 * - Claude chạy theo lịch đọc báo cáo này bằng khóa ký riêng và gửi đề xuất về, không đăng nhập, không thấy khách hàng, đơn hàng hay tài khoản. Tắt được ở Cài đặt.
 * Lời nói với khách nằm ở privacyPolicy trong server/leads.js: đổi cách lưu ở đây thì sửa cả ở đó.
 * Web hai tab dùng InsightTwo (server/insight-two.js), thêm bên Châu Âu, điểm tuần, lộ trình tháng, đề xuất của cán bộ trên cùng các bảng này.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { AppError } = require("./errors");
const { encrypt, decrypt } = require("./security");
const { redact } = require("./agent/guard");
const { TOPICS, companyTopics, approvedTopics, vnDate } = require("./agent/knowledge");

const KEEP_DAYS = 30, KEEP_COUNTS_DAYS = 400, MAX_TEXTS_A_DAY = 1000, MAX_TEXT = 300, DAY = 86400e3;
const FACES = { lao_dong: "Người lao động", ctv: "Cộng tác viên" };
/** Kết quả của mỗi câu hỏi. staff, missing, no_order là chưa giúp được khách. */
const OUTCOMES = { ok: "Trả lời được", missing: "Đơn chưa ghi", no_order: "Không có đơn phù hợp", staff: "Phải mời gọi cán bộ", contact: "Khách muốn gặp cán bộ", guard: "Câu trợ lý không được trả lời" };
const UNSOLVED = ["staff", "missing", "no_order"];
const NAMES = {
  tim_don: "Tìm đơn theo điều kiện", hoi_don: "Hỏi chi tiết một đơn", so_sanh: "So sánh các đơn", du_dieu_kien: "Có đủ điều kiện không", lien_he: "Muốn gặp cán bộ", soan_tin: "Soạn tin đăng", tra_loi_khach: "Nhờ cách trả lời khách",
  nuoc_khac: "Hỏi nước khác, không phải Đài Loan", di_cung: "Đi cùng người thân", khan_cap: "Khẩn cấp", khieu_nai: "Khiếu nại, đòi tiền", hua_hen: "Hỏi có chắc đậu, bao giờ bay", noi_bo: "Hỏi nguồn đơn, thông tin nội bộ", ngoai_viec: "Hỏi ngoài việc của trợ lý", khac: "Trợ lý chưa hiểu", giai_thich_luong: "Lương cơ bản khác thu nhập thế nào",
  chuan_bi_phong_van: "Chuẩn bị phỏng vấn", chuan_bi_xuat_canh: "Chuẩn bị trước ngày bay", chuan_bi_cuoc_song: "Cuộc sống bên đó", chuan_bi_van_hoa: "Văn hóa, nếp sống", chuan_bi_ho_so: "Chuẩn bị hồ sơ", chuan_bi_ngon_ngu: "Cách học tiếng"
};
/** Chủ đề trợ lý bên Châu Âu hỏi đáp, mã bắt đầu bằng eu_, xem europe/agent.js. */
const euTopic = id => (id.startsWith("eu_") ? `Hỏi: ${(require("./europe/agent").TOPIC_NAMES[id.slice(3)] || id).toLowerCase()}` : "");
const topicName = id => NAMES[id] || euTopic(id) || (TOPICS[id] && TOPICS[id].title) || id;
/** Loại đề xuất: answer là dạy trợ lý một câu trả lời, data là việc của cán bộ với đơn hàng, web là sửa trang web. */
const KINDS = { answer: "Câu trả lời cho trợ lý", data: "Việc của cán bộ", web: "Sửa trang web", staff: "Góp ý của cán bộ" };
const STATUS = { new: "Chờ duyệt", approved: "Đã duyệt, chờ làm", done: "Đã xong", dismissed: "Bỏ qua" };
/** Khóa công khai của Claude. Khóa riêng nằm trong thư mục riêng của dự án, không có ở đây và không lên GitHub. */
const CLAUDE_KEY = "MCowBQYDK2VwAyEAQ5phEuKJj5pm3foM+Qf0Mo2AL7CsJKlc0XbRl4yHoGo=";

const SURNAME = "nguyễn|nguyen|trần|tran|lê|phạm|pham|hoàng|huỳnh|huynh|phan|vũ|võ|đặng|dang|bùi|bui|đỗ|hồ|ngô|dương|đinh|đoàn|trịnh|lương|đào|tạ|lâm|mai|cao|lý|hà";
const IS_NAME = new RegExp(`^(?:${SURNAME})\\s`, "iu"), PLACE = /^(?:Hà (?:Nội|Nam|Tĩnh|Giang|Đông)|Cao (?:Hùng|Bằng)|Đào Viên|Lâm Đồng|Vũng Tàu)(?!\p{L})/u;
/** Che kỹ hơn redact(): thêm tên người, ngày sinh, địa chỉ, email, mọi dãy số dài. Máy vẫn có thể sót, nên nội dung chỉ giữ có hạn. */
function maskQuestion(raw) {
  return redact(String(raw || "").normalize("NFC")).text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[đã che email]").replace(/(?:https?:\/\/|www\.)\S+/gi, "[đã che liên kết]")
    .replace(/(?:\+|\b00)\d[\d\s.-]{7,}\d/g, "[đã che số]").replace(/\b\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*(?:19|20)?\d{2}\b/g, "[đã che ngày]").replace(/(?<![\d.])\d{7,}(?![\d.])/g, "[đã che số]")
    .replace(/(?<!\p{L})([Tt][êe]n\s+(?:(?:em|tôi|toi|mình|minh|cháu|chau|anh|chị|chi|con|là|la)\s+){1,2})(?!(?:gì|gi|đơn|don|công|cong|nhà|nha|web|trang)(?!\p{L}))\p{L}+(?:\s+\p{Lu}\p{L}*){0,4}/gu, (_all, head) => `${head}[đã che tên]`)
    .replace(new RegExp(`(?<!\\p{L})(?:${SURNAME})\\s+(?:văn|van|thị|thi)(?:\\s+\\p{L}+){1,2}`, "giu"), "[đã che tên]")
    .replace(/(?<!\p{L})\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+){1,3}/gu, m => (IS_NAME.test(m) && !PLACE.test(m) ? "[đã che tên]" : m))
    .replace(/(?<!\p{L})(số nhà|thôn|xóm|ấp|xã|phường|huyện|tổ dân phố|ngõ|ngách)\s+(?:\d[\d/]*|\p{Lu}[\p{L}\d]*(?:\s+\p{Lu}[\p{L}\d]*){0,3})/gu, "$1 [đã che]")
    .replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

const stamp = (purpose, at, nonce, payload) => Buffer.from(`taiwanwork:${purpose}:${at}:${nonce}:${crypto.createHash("sha256").update(payload).digest("hex")}`);
/** Phía Claude: tạo lời gọi đã ký. Dùng trong scripts/bao-cao-an-danh.js. */
function signed(privateKey, purpose, payload = "", at = Date.now(), nonce = crypto.randomBytes(16).toString("hex")) {
  return { at, nonce, payload, sig: crypto.sign(null, stamp(purpose, at, nonce, payload), privateKey).toString("base64") };
}

const line = (v, max) => String(v ?? "").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, max);

class InsightService {
  constructor({ db, audit, settings, dir, secretKey, now = Date.now, claudeKey = CLAUDE_KEY }) {
    Object.assign(this, { db, audit, settings, dir, key: secretKey, now, claudeKey }); this.used = new Map(); this.texts = { day: "", n: 0 };
  }
  _iso(t = this.now()) { return new Date(t).toISOString(); }

  // ---------- Ghi ----------
  /** Trợ lý gọi sau mỗi câu trả lời cho khách. Không nhận địa chỉ mạng, tài khoản hay mã phiên. */
  record({ face, topic, outcome, text = "", order_id = null, industry = "", region = "", missing = [], side = "dai_loan" }) {
    if (!FACES[face] || !OUTCOMES[outcome] || !topic || !this.settings.get("save_questions")) return;
    const t = this.now(), day = vnDate(t);
    this.db.insert("agent_questions", { day, face, topic, outcome, order_id, industry, region, missing: missing.join("|"), side });
    if (["khan_cap", "khieu_nai"].includes(topic)) return;
    if (this.texts.day !== day) this.texts = { day, n: this._read(day).length };
    if (this.texts.n >= MAX_TEXTS_A_DAY) return;
    const body = maskQuestion(text); if (!body) return;
    fs.mkdirSync(this.dir, { recursive: true }); this.texts.n++;
    fs.appendFileSync(path.join(this.dir, `${day}.txt`), encrypt(this.key, JSON.stringify({ at: this._iso(t), face, topic, outcome, text: body, ...(side === "dai_loan" ? {} : { side }) })) + "\n", { mode: 0o600 });
  }
  /** Bộ đếm theo ngày: visit (mở trang), contact (bấm lấy số liên hệ), lead (để lại số). Chỉ đếm, không ghi ai. */
  hit(name) { this.db.run("INSERT INTO daily_counts (day,name,n) VALUES (?,?,1) ON CONFLICT(day,name) DO UPDATE SET n=n+1", vnDate(this.now()), name); }

  _files() { return fs.existsSync(this.dir) ? fs.readdirSync(this.dir).filter(f => /^\d{4}-\d\d-\d\d\.txt$/.test(f)).sort() : []; }
  _read(day) {
    const f = path.join(this.dir, `${day}.txt`); if (!fs.existsSync(f)) return [];
    return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map(l => { try { return JSON.parse(decrypt(this.key, l)); } catch { return null; } }).filter(Boolean);
  }
  /** Quá hạn thì xóa hẳn tệp câu hỏi, chỉ còn con số. Tắt việc lưu câu hỏi thì xóa luôn nội dung đang có. */
  purge() {
    const t = this.now(), oldest = vnDate(t - KEEP_DAYS * DAY), off = !this.settings.get("save_questions");
    for (const f of this._files()) if (off || f.slice(0, 10) < oldest) fs.rmSync(path.join(this.dir, f), { force: true });
    const last = vnDate(t - KEEP_COUNTS_DAYS * DAY); this.db.run("DELETE FROM agent_questions WHERE day<?", last); this.db.run("DELETE FROM daily_counts WHERE day<?", last);
  }

  // ---------- Báo cáo ----------
  report(days = 7, side = "dai_loan") {
    days = [1, 7, 30].includes(days) ? days : 7;
    const t = this.now(), from = vnDate(t - (days - 1) * DAY), rows = this.db.all("SELECT * FROM agent_questions WHERE day>=? AND side=?", from, side), counts = this.db.all("SELECT * FROM daily_counts WHERE day>=?", from);
    const n = (list, ...o) => list.filter(r => o.includes(r.outcome)).length, count = (list, key) => { const m = new Map(); for (const r of list) for (const k of [key(r)].flat().filter(Boolean)) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
    /** Tỉ lệ câu trợ lý chưa giúp được. Không tính lúc khách tự muốn gặp người, và câu trợ lý không được phép trả lời. */
    const sum = list => { const base = list.length - n(list, "contact", "guard"); return { total: list.length, unsolved: n(list, ...UNSOLVED), contact: n(list, "contact"), rate: base ? Math.round((n(list, ...UNSOLVED) * 100) / base) : null }; };
    const of = (day, name) => counts.filter(c => c.day === day && c.name === name).reduce((a, c) => a + c.n, 0);
    const by_day = Array.from({ length: days }, (_, i) => vnDate(t - i * DAY)).map(day => ({ day, ...sum(rows.filter(r => r.day === day)), visit: of(day, "visit"), contacted: of(day, "contact"), lead: of(day, "lead") }));
    const add = k => by_day.reduce((a, d) => a + d[k], 0), titles = id => (this.db.get(`SELECT title FROM ${side === "chau_au" ? "eu_orders" : "orders"} WHERE id=?`, id) || {}).title;
    return {
      days, from, saving: !!this.settings.get("save_questions"), keep_days: KEEP_DAYS, total: { ...sum(rows), visit: add("visit"), contacted: add("contacted"), lead: add("lead") }, by_day,
      faces: Object.entries(FACES).map(([id, name]) => ({ id, name, ...sum(rows.filter(r => r.face === id)) })),
      topics: count(rows, r => r.topic).map(([id, total]) => { const l = rows.filter(r => r.topic === id); return { id, name: topicName(id), total, ctv: l.filter(r => r.face === "ctv").length, unsolved: n(l, ...UNSOLVED) }; }),
      missing: count(rows, r => r.missing.split("|")).slice(0, 8).map(([name, total]) => ({ name, total })),
      wanted: count(rows.filter(r => r.outcome === "no_order" && (r.industry || r.region)), r => [r.industry, r.region].filter(Boolean).join(", ")).slice(0, 8).map(([name, total]) => ({ name, total })),
      orders: count(rows.filter(r => r.order_id), r => String(r.order_id)).slice(0, 8).map(([id, total]) => ({ id: Number(id), title: titles(Number(id)), total })).filter(o => o.title),
      samples: this._samples(from, side)
    };
  }

  /** Câu chưa giúp được, câu giống nhau gộp làm một, hỏi nhiều đứng trước. Câu "đơn chưa ghi" đã có trong bảng missing nên không lặp lại ở đây. */
  _samples(from, side = "dai_loan") {
    const m = new Map();
    for (const f of this._files()) if (f.slice(0, 10) >= from) for (const q of this._read(f.slice(0, 10))) if (["staff", "no_order"].includes(q.outcome) && (q.side || "dai_loan") === side) {
      const k = q.text.toLowerCase().replace(/[\s.,?!]+/g, " ").trim(), old = m.get(k); m.set(k, { at: q.at, face: FACES[q.face], topic: topicName(q.topic), outcome: OUTCOMES[q.outcome], text: q.text, total: (old ? old.total : 0) + 1 });
    }
    return [...m.values()].sort((a, b) => b.total - a.total || b.at.localeCompare(a.at)).slice(0, 30);
  }

  // ---------- Đề xuất ----------
  _put(s) {
    const now = this._iso(), old = this.db.get("SELECT * FROM suggestions WHERE key=?", s.key);
    if (!old) return this.db.insert("suggestions", { draft: "", source_url: "", topic: "", origin: "web", status: "new", ...s, created_at: now, updated_at: now });
    const age = this.now() - Date.parse(old.decided_at || now), again = (old.status === "dismissed" && age > 30 * DAY) || (old.status === "done" && (s.kind === "answer" || age > 14 * DAY));
    this.db.update("suggestions", { title: s.title, detail: s.detail, updated_at: now, ...(again ? { status: "new", decided_at: null, decided_by: "" } : {}) }, "id=?", old.id);
    return old.id;
  }
  /** Đề xuất do web tự rút ra từ con số 7 ngày gần nhất. Mỗi việc chỉ có một dòng, số liệu mới thì cập nhật dòng cũ. */
  suggest() {
    const rows = this.db.all("SELECT * FROM agent_questions WHERE day>=? AND side='dai_loan'", vnDate(this.now() - 6 * DAY)), known = approvedTopics(this.settings.all()), count = list => { const m = new Map(); for (const k of list) m.set(k, (m.get(k) || 0) + 1); return [...m]; };
    for (const t of companyTopics(known)) {
      const n = rows.filter(r => r.topic === t.id && r.outcome === "staff").length, key = `answer:${t.id}`;
      if (t.text) this.db.run("UPDATE suggestions SET status='done', decided_at=?, decided_by='Đã nhập trong Cài đặt' WHERE topic=? AND kind='answer' AND status='new'", this._iso(), t.id);
      else if (n >= 3) this._put({ key, kind: "answer", topic: t.id, title: `Dạy trợ lý trả lời: ${t.title}`, detail: `${n} lượt hỏi trong 7 ngày, lần nào trợ lý cũng phải mời khách gọi cán bộ. Nên ghi: ${t.need}.` });
    }
    for (const [name, n] of count(rows.flatMap(r => r.missing.split("|").filter(Boolean)))) if (n >= 5) this._put({ key: `field:${name}`, kind: "data", title: `Bổ sung ${name} vào tin đơn`, detail: `${n} lượt khách hỏi ${name} trong 7 ngày mà đơn chưa ghi. Cán bộ hỏi lại người đăng tin rồi điền vào đơn.` });
    for (const [name, n] of count(rows.filter(r => r.outcome === "no_order" && (r.industry || r.region)).map(r => [r.industry, r.region].filter(Boolean).join(", ")))) if (n >= 3) this._put({ key: `want:${name}`, kind: "data", title: `Tìm thêm đơn: ${name}`, detail: `${n} lượt khách tìm trong 7 ngày mà web không có đơn phù hợp.` });
  }
  _view(s) { return { id: s.id, kind: s.kind, kind_name: KINDS[s.kind], title: s.title, detail: s.detail, draft: s.draft, source_url: s.source_url, topic: s.topic, current: s.kind === "answer" ? this.settings.get("agent_topics")[s.topic] || "" : "", origin: s.origin, status: s.status, status_name: STATUS[s.status], created_at: s.created_at, decided_at: s.decided_at, decided_by: s.decided_by }; }
  /** more: điều kiện thêm, chỉ là chữ viết sẵn trong mã. Mặc định bỏ góp ý của cán bộ; chúng có chỗ riêng ở InsightTwo. */
  list(more = "") { return this.db.all("SELECT * FROM suggestions WHERE kind<>'staff' " + more + " ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, CASE WHEN status IN ('new','approved') THEN created_at ELSE '' END, updated_at DESC, id DESC LIMIT 60").map(s => this._view(s)); }
  waiting() { return this.db.get("SELECT COUNT(*) AS n FROM suggestions WHERE status='new'").n; }

  /** Người có quyền quyết định. Duyệt câu trả lời thì trợ lý dùng ngay; việc khác thì chuyển sang chờ làm. */
  decide(actor, id, { action, text } = {}) {
    const s = this.db.get("SELECT * FROM suggestions WHERE id=?", Number(id)); if (!s) throw new AppError(404, "Không tìm thấy đề xuất này.");
    const allowed = { new: ["approve", "dismiss"], approved: ["done", "dismiss"], dismissed: ["reopen"], done: ["reopen"] }[s.status];
    if (!allowed.includes(action)) throw new AppError(409, "Đề xuất này đã được xử lý. Hãy tải lại trang.");
    let status = { approve: "approved", dismiss: "dismissed", done: "done", reopen: "new" }[action];
    return this.db.tx(() => {
      if (action === "approve" && s.kind === "answer") {
        const answer = String(text ?? s.draft).trim(); if (answer.length < 10) throw new AppError(400, "Hãy viết câu trả lời trước khi duyệt.");
        const cur = this.settings.get("agent_topics"), before = cur[s.topic] || ""; this.settings.update({ agent_topics: { ...cur, [s.topic]: answer } }); status = "done";
        this.audit.write(actor, "Đổi câu trả lời của trợ lý", topicName(s.topic), before ? { text: before } : null, { text: answer });
      }
      this.db.update("suggestions", { status, decided_at: action === "reopen" ? null : this._iso(), decided_by: action === "reopen" ? "" : actor.name, updated_at: this._iso() }, "id=?", s.id);
      this.audit.write(actor, { approve: "Duyệt đề xuất", dismiss: "Bỏ qua đề xuất", done: "Đánh dấu đã làm đề xuất", reopen: "Mở lại đề xuất" }[action], s.title);
      return this._view(this.db.get("SELECT * FROM suggestions WHERE id=?", s.id));
    });
  }

  // ---------- Claude chạy theo lịch ----------
  _claude(purpose, { at, nonce, payload = "", sig } = {}) {
    const now = this.now(), no = () => new AppError(403, "Không được phép.", "BAD_KEY");
    if (!this.settings.get("claude_report")) throw no();
    if (!Number.isSafeInteger(at) || Math.abs(now - at) > 5 * 60e3 || !/^[0-9a-f]{32}$/.test(String(nonce)) || typeof payload !== "string" || payload.length > 60000) throw no();
    let ok = false; try { ok = crypto.verify(null, stamp(purpose, at, nonce, payload), { key: Buffer.from(this.claudeKey, "base64"), format: "der", type: "spki" }, Buffer.from(String(sig || ""), "base64")); } catch { /* khóa hay chữ ký hỏng */ }
    if (!ok) throw no();
    for (const [k, t] of this.used) if (now - t > 10 * 60e3) this.used.delete(k);
    if (this.used.has(nonce)) throw no(); this.used.set(nonce, now); return payload;
  }
  claudeReport(body, ip) {
    this._claude("bao-cao", body); this.suggest(); this.audit.write({ id: null, name: "Claude", ip }, "Đọc báo cáo ẩn danh");
    const known = approvedTopics(this.settings.all());
    return { at: this._iso(), report: this.report(7), answers_missing: companyTopics(known).filter(t => !t.text).map(t => ({ topic: t.id, title: t.title, need: t.need })), suggestions: this.list("AND side='dai_loan' AND cycle=''") };
  }
  /** Claude chỉ thêm được đề xuất chờ duyệt, và báo đã làm xong những việc người có quyền đã duyệt. */
  claudeSuggest(body, ip) {
    let d; try { d = JSON.parse(this._claude("de-xuat", body)); } catch (err) { if (err.status) throw err; throw new AppError(400, "Nội dung không đọc được."); }
    const items = Array.isArray(d.items) ? d.items.slice(0, 10) : [], topics = new Set(companyTopics().map(t => t.id)), actor = { id: null, name: "Claude", ip };
    const today = this.db.get("SELECT COUNT(*) AS n FROM suggestions WHERE origin='claude' AND created_at>=?", this._iso(this.now() - DAY)).n; if (today + items.length > 20) throw new AppError(429, "Quá nhiều đề xuất trong một ngày.");
    const added = [], done = [];
    this.db.tx(() => {
      for (const i of items) {
        const title = line(i.title, 120), detail = line(i.detail, 800), draft = line(i.draft, 1500), url = /^https:\/\/[^\s"'<>]{4,300}$/.test(i.source_url || "") ? i.source_url : "";
        if (!KINDS[i.kind] || i.kind === "staff" || title.length < 5 || (i.kind === "answer" && !topics.has(i.topic))) throw new AppError(400, `Đề xuất "${title}" thiếu thông tin.`);
        const old = i.kind === "answer" ? this.db.get("SELECT * FROM suggestions WHERE topic=? AND kind='answer' AND status='new'", i.topic) : null;
        if (old) { this.db.update("suggestions", { detail, draft, source_url: url, origin: "claude", updated_at: this._iso() }, "id=?", old.id); added.push(old.id); continue; }
        const key = `claude:${crypto.createHash("sha1").update(`${i.kind}|${i.topic || ""}|${title.toLowerCase()}`).digest("hex").slice(0, 16)}`;
        added.push(this._put({ key, kind: i.kind, topic: i.kind === "answer" ? i.topic : "", title, detail, draft, source_url: url, origin: "claude" }));
      }
      for (const id of Array.isArray(d.done) ? d.done.slice(0, 20) : []) if (this.db.update("suggestions", { status: "done", updated_at: this._iso() }, "id=? AND status='approved' AND kind='web'", Number(id))) done.push(Number(id));
      this.audit.write(actor, "Gửi đề xuất", `${added.length} đề xuất, ${done.length} việc đã làm xong`);
    });
    return { added, done };
  }
}

module.exports = { InsightService, maskQuestion, signed, topicName, KEEP_DAYS, OUTCOMES };
