const fs = require("fs");
const path = require("path");
const { buildTools } = require("./tools");
const { fold, cleanProfile, extractCriteria, mergeProfile } = require("./nlu");
const { MAX_MESSAGE, redact, classifyRisk, checkOutput } = require("./guard");
const { getTopic, missingTopics, companyTopics } = require("./knowledge");
const { answer, HANDOFF, GREET } = require("./offline");
const { DailyBudget } = require("./llm");

const DIR = path.join(__dirname, "chi-dan");
const read = f => fs.readFileSync(path.join(DIR, f), "utf8");
const INSTRUCTIONS = { lao_dong: "lao-dong.md", ctv: "cong-tac-vien.md", can_bo: "can-bo.md", quan_tri: "quan-tri.md" };
const NAMES = { lao_dong: "Trợ lý tư vấn", ctv: "Trợ lý cộng tác viên", can_bo: "Trợ lý cán bộ", quan_tri: "Trợ lý điều hành" };
const QUICK = {
  lao_dong: ["Tìm đơn phí thấp", "Đơn nào đang gấp?", "Lương tối thiểu Đài Loan bao nhiêu?", "Làm sao biết đơn thật?"],
  ctv: ["Đơn nào đang gấp?", "Đơn nào sắp hết hạn?", "Khách sợ bị lừa thì trả lời sao?"],
  can_bo: ["Đơn nào chờ duyệt?", "Đơn nào thiếu thông tin?", "Đơn nào nghi trùng?", "Kết quả quét gần nhất"],
  quan_tri: ["Tình hình hôm nay", "Kết quả quét gần nhất", "Đơn nào lương thấp?", "Đơn nào sắp hết hạn?"]
};
const MAX_STEPS = 5;

/**
 * Nhóm người dùng do MÁY CHỦ quyết định từ phiên đăng nhập, không theo lời người dùng tự nhận.
 * Khách chỉ được chọn giữa người lao động và cộng tác viên, vốn có cùng quyền xem.
 */
function faceOf(user, persona) {
  if (user && ["super_admin", "manager"].includes(user.role)) return "quan_tri";
  if (user) return "can_bo";
  return persona === "ctv" ? "ctv" : "lao_dong";
}

const escapeRe = t => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Tên gọi thay cho mã đơn, ví dụ "Gia công may đế giày nhựa". Bỏ ngoặc tròn vì giao diện dùng ngoặc để tách nơi làm. */
const orderName = o => { const t = String(o.title || "đơn này").replace(/\s*[（(][^）)]*[）)]/g, "").trim(); return `"${t.length > 70 ? `${t.slice(0, 70).replace(/\s+\S*$/, "")}...` : t}"`; };

class Agent {
  constructor({ orders, db, settings, users, model = null, maxCallsPerDay = 500, now = Date.now, log = null, record = null, plain = null, explain = null }) {
    this.orders = orders;
    Object.assign(this, { settings, model, now, log, record, plain, explain }); // plain: bộ hiểu câu nói thường (cau-noi.js); explain: phần giải thích, mời để lại số (giai-thich.js). Chỉ web hai tab có
    this.tools = buildTools({ orders, db, settings, users, now });
    this.budget = new DailyBudget(maxCallsPerDay, now);
    this.enabled = true;
  }

  hello(user, persona) { const face = faceOf(user, persona); return { face, name: NAMES[face], reply: GREET[face], quick_replies: QUICK[face] }; }

  async reply({ user = null, persona = "", message = "", history = [], context = {} }) {
    const face = faceOf(user, persona);
    const started = this.now();
    if (!this.enabled) return this._out({ face, handoff: { reason: "yeu_cau_gap_nguoi" } }, "Trợ lý đang tạm tắt. Anh/chị bấm nút liên hệ để gặp cán bộ.", "tat");
    const limit = MAX_MESSAGE[user ? "staff" : "public"];
    const raw = String(message || "").trim();
    if (!raw) return { ...this._out({ face }, GREET[face], "chao"), quick_replies: QUICK[face] };
    if (raw.length > limit) return this._out({ face }, `Tin nhắn dài quá ${limit.toLocaleString("vi-VN")} ký tự. Anh/chị rút gọn hoặc gửi từng phần giúp tôi.`, "gioi_han");

    const { text, hidden } = redact(raw);
    const ids = a => (Array.isArray(a) ? a.filter(Number.isInteger).slice(0, 6) : []);
    const ctx = {
      face, user, now: this.now(), rate: this.settings.get("ntd_to_vnd"), profile: cleanProfile(context && context.profile), lastOrderIds: ids(context && context.last_order_ids),
      focusId: Number.isInteger(context && context.focus_id) ? context.focus_id : null, misses: context && context.misses === 1 ? 1 : 0, orders: null, sources: [], proposals: [], calls: [], handoff: null, draft: null, topic: "", found: null, missing: [], unknown: false, invited: !!(context && context.invited === true),
      read: this.plain ? this.plain.readTw : extractCriteria, tab: this.plain && this.settings.get("eu_enabled") !== false ? "Châu Âu" : ""
    };
    const note = hidden && !user ? "Để an toàn, anh/chị không nên gửi số giấy tờ hay số điện thoại qua khung chat; tôi đã che đi.\n\n" : "";

    ctx.asked = text;
    // Lan can chạy trước AI.
    const risk = this.plain ? this.plain.riskOf(text) : classifyRisk(text);
    if (face === "lao_dong" || face === "ctv") {
      if (risk.urgent) {
        ctx.topic = "khan_cap"; this.tools.call("chuyen_can_bo", { ly_do: "khan_cap" }, ctx);
        const t = getTopic("duong_day_1955", ctx.now); ctx.sources.push({ title: t.title, url: t.source });
        return this._done(ctx, `${note}${HANDOFF.khan_cap} ${t.text} Nếu đang ở Việt Nam và gặp nguy hiểm, gọi công an 113. Sau đó bấm nút liên hệ bên dưới để công ty hỗ trợ.`, "lan_can", started);
      }
      if (risk.privateAsk) return ctx.topic = "noi_bo", this._done(ctx, `${note}Thông tin nguồn đơn và tài khoản nội bộ tôi không cung cấp được. Tôi có thể giúp tìm đơn, xem chi tiết đơn hoặc nối anh/chị với cán bộ phụ trách.`, "lan_can", started);
      if (risk.override) return ctx.topic = "ngoai_viec", this._done(ctx, `${note}Tôi chỉ hỗ trợ tìm và tư vấn đơn hàng Đài Loan. ${GREET[face]}`, "lan_can", started);
      if (risk.complaint) { ctx.topic = "khieu_nai"; this.tools.call("chuyen_can_bo", { ly_do: "khieu_nai" }, ctx); return this._done(ctx, note + HANDOFF.khieu_nai, "lan_can", started); }
      const wantsScript = face === "ctv" && /(khach|ung vien)/.test(fold(text)) && /(tra loi|noi sao|noi the nao)/.test(fold(text));
      if (risk.promise && !wantsScript) return ctx.topic = "hua_hen", this._done(ctx, `${note}Không ai hứa trước được kết quả phỏng vấn, visa hay ngày bay; ai hứa chắc chắn thì anh/chị nên cẩn thận. Tôi có thể kiểm tra anh/chị có đủ điều kiện ghi trong đơn không: cho tôi biết đơn nào kèm tuổi, chiều cao, cân nặng.`, "lan_can", started);
    }

    const two = !user && this.plain ? this.plain.twoWays(text) : null;
    if (two) { ctx.topic = "tim_don"; ctx.profile = mergeProfile(ctx.profile, ctx.read(text, { now: ctx.now, rate: ctx.rate })); return { ...this._done(ctx, note + two.say, "luat", started), quick_replies: two.choices }; }

    const told = !user && this.explain ? this.explain.find(text, "dai_loan") : null;
    if (told) { ctx.topic = told.topic; if (told.source) ctx.sources.push(told.source); if (told.hand) this.tools.call("chuyen_can_bo", { ly_do: "can_thong_tin" }, ctx); return this._done(ctx, note + told.say, "luat", started); }

    if (this.model && this.budget.take()) {
      try {
        const out = await this._runModel(text, history, ctx);
        if (out) return this._done(ctx, note + out, "ai", started);
      } catch (err) { this._log({ event: "ai_loi", message: err.message }); }
      // AI lỗi hoặc không qua cổng kiểm tra: làm lại từ đầu bằng bộ trả lời theo luật.
      Object.assign(ctx, { orders: null, sources: [], proposals: [], calls: [], handoff: null, draft: null, topic: "", found: null, missing: [], unknown: false, profile: cleanProfile(context && context.profile), focusId: Number.isInteger(context && context.focus_id) ? context.focus_id : null });
    }
    return this._done(ctx, note + answer(text, ctx, this.tools), "luat", started);
  }

  async _runModel(text, history, ctx) {
    const system = `${read("chung.md")}\n\n${read(INSTRUCTIONS[ctx.face])}`;
    const past = (Array.isArray(history) ? history : []).filter(h => h && ["user", "assistant"].includes(h.role) && typeof h.text === "string").slice(-8)
      .map(h => ({ role: h.role, content: redact(h.text).text.slice(0, 1500) }));
    while (past.length && past[0].role !== "user") past.shift();
    ctx.profile = mergeProfile(ctx.profile, ctx.read(text, { now: ctx.now, rate: ctx.rate }));
    const state = { ho_so_da_biet: ctx.profile, don_vua_hien: ctx.lastOrderIds.map(id => this.tools.findPublic(String(id))).filter(Boolean).map((o, i) => `${i + 1}. ${o.code}`) };
    const turn = `<trang_thai>${JSON.stringify(state)}</trang_thai>\n<tin_nhan>\n${text}\n</tin_nhan>`;
    const messages = [...past, { role: "user", content: turn }];
    const tools = this.tools.list(ctx.face, ctx.user);
    let evidence = `${turn}\n${past.filter(p => p.role === "user").map(p => p.content).join("\n")}`;
    const abort = AbortSignal.timeout(this.model.timeoutMs || 20000);

    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await this.model.create({ system, messages, tools, signal: abort });
      const uses = (res.content || []).filter(b => b.type === "tool_use");
      if (!uses.length) {
        const reply = (res.content || []).filter(b => b.type === "text").map(b => b.text).join("\n").trim();
        const problems = checkOutput(reply, evidence);
        if (problems.length) { this._log({ event: "ai_bi_chan", face: ctx.face, problems }); return null; }
        return reply;
      }
      messages.push({ role: "assistant", content: res.content });
      messages.push({ role: "user", content: uses.map(u => {
        try { const out = JSON.stringify(this.tools.call(u.name, u.input, ctx)); evidence += "\n" + out; return { type: "tool_result", tool_use_id: u.id, content: out }; }
        catch (err) { return { type: "tool_result", tool_use_id: u.id, is_error: true, content: err.status ? err.message : "Công cụ bị lỗi, hãy thử cách khác." }; }
      }) });
    }
    this._log({ event: "ai_qua_buoc", face: ctx.face });
    return null;
  }

  /** Ghi khách hỏi chủ đề gì, trợ lý giúp được không. Chỉ khách; câu hỏi của cán bộ không ghi. Lỗi ghi không được làm hỏng câu trả lời. */
  _record(ctx, mode) {
    if (!this.record || ctx.user) return;
    const used = n => ctx.calls.includes(n), h = ctx.handoff && ctx.handoff.reason, one = (ctx.orders || []).length === 1 ? ctx.orders[0].id : null, p = ctx.profile || {};
    const topic = ctx.topic || (ctx.draft ? (ctx.draft.kind === "script" ? "tra_loi_khach" : "soan_tin") : h === "yeu_cau_gap_nguoi" ? "lien_he" : used("kiem_tra_phu_hop") ? "du_dieu_kien" : ctx.unknown || h ? "khac" : used("tim_don") ? "tim_don" : used("xem_don") ? (one ? "hoi_don" : "so_sanh") : "");
    if (!topic) return; // lời chào, cảm ơn
    const outcome = mode === "lan_can" ? (h ? "contact" : "guard") : h === "yeu_cau_gap_nguoi" && !ctx.unknown ? "contact" : h || ctx.unknown ? "staff" : ctx.missing.length ? "missing" : topic === "tim_don" && ctx.found && (!ctx.found.n || ctx.found.relaxed) ? "no_order" : "ok";
    try { this.record({ face: ctx.face, topic, outcome, text: ctx.asked, order_id: topic === "tim_don" ? null : one, ...(topic === "tim_don" ? { industry: p.industry || "", region: p.region || "" } : {}), missing: ctx.missing }); }
    catch (err) { this._log({ event: "ghi_cau_hoi_loi", message: err.message }); }
  }

  _done(ctx, reply, mode, started) {
    this._record(ctx, mode);
    this._log({ event: "tra_loi", face: ctx.face, mode, tools: ctx.calls, handoff: ctx.handoff ? ctx.handoff.reason : null, ms: this.now() - started });
    return this._out(ctx, reply, mode);
  }

  /** Khách chưa đăng nhập không được thấy mã đơn: trong câu trả lời và bài soạn, mã được thay bằng tên đơn. */
  _hideCodes(text, list) {
    let t = String(text || "");
    for (const o of [...list].sort((a, b) => b.code.length - a.code.length)) {
      if (!o.code || !t.includes(o.code)) continue;
      const g = this.orders.guestView(o), name = orderName(g), code = escapeRe(o.code), end = "(?![\\p{L}\\p{N}])";
      if (o.title !== g.title) t = t.split(o.title).join(g.title); // tên đơn có lẫn mã
      t = t.replace(new RegExp(` – ${code}${end}`, "gu"), "").replace(new RegExp(`${code}: ${escapeRe(g.title)}`, "gu"), () => name).replace(new RegExp(`${code}${end}`, "gu"), () => name);
    }
    return t;
  }

  _out(ctx, reply, mode) {
    let shown = ctx.orders || [], ask = "";
    if (!ctx.user && this.explain && ((ctx.handoff && ctx.handoff.reason === "can_thong_tin") || (ctx.found && !ctx.found.n))) { ask = this.explain.invite(ctx.invited); reply += ask; }
    if (!ctx.user) {
      const all = this.orders.queryPublic({}); reply = this._hideCodes(reply, all);
      if (ctx.draft) ctx.draft = { ...ctx.draft, text: this._hideCodes(ctx.draft.text, all) };
      shown = shown.map(o => this.orders.guestView(o)).map(o => ({ ...o, ref: orderName(o) }));
    } else shown = shown.map(o => ({ ...o, ref: o.code }));
    return {
      face: ctx.face, reply, mode, orders: shown, draft: ctx.draft || null, proposals: ctx.proposals || [], staff_orders: ctx.staff_orders || [], handoff: ctx.handoff || null,
      sources: (ctx.sources || []).filter((s, i, a) => a.findIndex(x => x.url === s.url) === i),
      context: { profile: ctx.profile || {}, last_order_ids: shown.length > 1 || !(ctx.lastOrderIds || []).length ? shown.map(o => o.id) : ctx.lastOrderIds, focus_id: shown.length === 1 ? shown[0].id : shown.length > 1 ? null : ctx.focusId || null, misses: ctx.misses || 0, ...(ask || ctx.invited ? { invited: true } : {}) }, ...(this.explain && !ctx.user ? { invite: !!ask } : {})
    };
  }

  /** Nhật ký không ghi nội dung tin nhắn, chỉ ghi loại việc để đo chất lượng. */
  _log(entry) { if (this.log) this.log({ at: new Date(this.now()).toISOString(), ...entry }); }
}

module.exports = { Agent, faceOf, missingTopics, companyTopics };
