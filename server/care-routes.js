/** Đường dẫn của phần chăm sóc khách ở web hai tab (lần 8): phiếu hỗ trợ, việc hôm nay, nhập khách thay, báo về điện thoại, duyệt câu chữ trước khi bật. Web chính không có đường nào ở đây. */
const crypto = require("crypto");
const { AppError } = require("./errors");
const { consentTexts, privacyPolicy } = require("./leads");
const { complaintTexts } = require("./tickets");
const { fileTexts, referTexts } = require("./workers");
const { hotlines } = require("./settings");

const str = v => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v)), page = (v, max = 1e6) => Math.min(max, Math.max(1, Number.parseInt(v, 10) || 1));

/** Những phần có câu xin khách đồng ý hoặc đổi chính sách dữ liệu: tắt tới khi chủ dự án đọc đúng từng chữ rồi bấm Duyệt và bật. Câu hiện ra đây lấy từ chính chỗ khách sẽ đọc. */
const GUEST_PARTS = {
  lead_v2: { name: "Đăng ký tư vấn bản ngắn, cán bộ nhập khách thay", what: "Khách chỉ điền tên, số điện thoại, ô Số này có Zalo. Cán bộ nhập được khách gọi tới, kèm khách đã đồng ý bằng cách nào, lúc nào.", words: (c, was) => [["Câu bên ô đồng ý", consentTexts(c).main], ["Dòng chữ nhỏ bên dưới", consentTexts(c).note], ...news(c, was)] },
  complaint_form: { name: "Khách gửi phản ánh, khiếu nại trên web", what: "Khách gửi được phản ánh và nhận mã phiếu. Phiếu vào mục Phiếu hỗ trợ, chỉ quản lý thấy cho tới khi giao người.", words: (c, was) => [["Câu bên ô đồng ý", complaintTexts(c).main], ["Dòng chữ nhỏ bên dưới", complaintTexts(c).note], ...news(c, was)] },
  worker_files: { name: "Hồ sơ người lao động, giữ 5 năm", what: "Cán bộ gửi link trang riêng cho khách. Khách bấm đồng ý, hoặc ký giấy, thì web mới lập hồ sơ: 12 bước, giấy tờ, lịch phỏng vấn, xuất cảnh.", words: (c, was) => [["Câu bên ô đồng ý", fileTexts(c).main], ["Dòng chữ nhỏ bên dưới", fileTexts(c).note], ...news(c, was)] },
  worker_refer: { name: "Người giới thiệu xem đang ở bước nào", what: "Người lao động tự bật và tự gửi đường dẫn. Nên hỏi luật sư trước khi bật. Cần bật Hồ sơ người lao động trước.", words: (c, was) => [["Câu bên ô đồng ý", referTexts().main], ...news({ ...c, worker_files: true }, { ...was, worker_files: true })] },
  flyer_camera: { name: "Nút Chụp tờ rơi", what: "Khách chụp tờ rơi, biển tuyển dụng để tìm đúng đơn đó trên web.", words: (c, was) => news(c, was) }
};
/** Các mục của chính sách dữ liệu sẽ đổi khi bật phần này. */
function news(c, was) { const old = new Map(privacyPolicy(was).map(p => [p.title, p.text])); return privacyPolicy(c).filter(p => old.get(p.title) !== p.text).map(p => [`Chính sách dữ liệu, mục ${p.title}`, p.text]); }
/** Từng phần đang bật hay tắt, kèm đúng câu chữ khách sẽ đọc và dấu của câu chữ đó. */
function guestParts(settings) {
  const was = settings.all(); return Object.entries(GUEST_PARTS).map(([id, p]) => { const words = p.words({ ...was, [id]: true }, { ...was, [id]: false }).map(([where, text]) => ({ where, text })); return { id, name: p.name, what: p.what, on: was[id] === true, words, stamp: crypto.createHash("sha256").update(JSON.stringify(words)).digest("hex").slice(0, 16) }; });
}
/** Những lần chủ dự án đọc đúng từng chữ trên thẻ duyệt rồi bấm đồng ý. Dấu là của đúng câu chữ trên thẻ. Duyệt thêm lần nào thì thêm một dòng ở cuối, với khóa `once` mới. */
const OWNER_OK = [
  { once: "owner_ok_words", when: "07:26 ngày 01/01/2027", stamps: { lead_v2: "eafde9df3ab341c4", complaint_form: "586d5a8228112017", flyer_camera: "b80f6da0a77d47a1" } },
  { once: "owner_ok_words_2", when: "09:36 ngày 01/01/2027", stamps: { worker_files: "2631fc2c2b624103" } }
];
/** Mỗi lần duyệt chỉ bật đúng một lần ở web hai tab. Câu chữ trên web khác câu đã duyệt (tên công ty, số tháng giữ vừa đổi) thì để tắt, chờ duyệt lại. Sau này Super Admin tắt tay thì không tự bật lại. */
function applyOwnerOk({ db, settings, audit, log = () => {} }) {
  if (!hotlines(settings.all()).length) return;
  for (const ok of OWNER_OK) {
    if (settings.getRaw(ok.once)) continue;
    const off = guestParts(settings).filter(p => !p.on && ok.stamps[p.id]), ready = off.filter(p => p.stamp === ok.stamps[p.id]), late = off.filter(p => !ready.includes(p));
    db.tx(() => {
      for (const p of ready) { settings.update({ [p.id]: true }); audit.write(null, "Duyệt câu chữ và bật", `${p.name}, chủ dự án duyệt lúc ${ok.when}`, null, { cau_chu: p.words.map(w => w.text) }); }
      settings.setRaw(ok.once, { on: ready.map(p => p.id), off: late.map(p => p.id) });
    });
    if (late.length) log(`Chưa bật ${late.length} phần vì câu chữ khác bản đã duyệt: ${late.map(p => p.name).join("; ")}`);
  }
}

function careRoutes(route, { leads, tickets, care, push, settings, audit, limit, sideOf }) {
  const both = { side: "both" }, body = req => req.body || {};
  // ---------- Khách vừa gửi số ----------
  route("POST", "/public/leads/zalo", "public", req => { limit("contact", req.ip); return leads.zaloOf(str(body(req).pass)); });
  route("POST", "/public/leads/more", "public", req => { limit("contact", req.ip); return leads.addMore(body(req)); });

  // ---------- Khách hàng ----------
  route("POST", "/admin/leads", "leads.own", req => leads.enter(req.user, body(req)), both);
  route("POST", "/admin/leads/bulk", "leads.own", req => leads.bulk(req.user, body(req).ids, body(req)), both);
  route("POST", "/admin/leads/:id/comment", "leads.own", req => ({ lead: leads.comment(req.user, req.params.id, body(req).text) }), both);
  route("GET", "/admin/leads/:id/tickets", "leads.own", req => ({ tickets: tickets.ofLead(req.user, req.params.id) }), both);

  // ---------- Phiếu hỗ trợ ----------
  route("GET", "/admin/tickets", "leads.own", req => { const q = req.query; return tickets.list(req.user, { status: str(q.status) || "open", side: str(q.market), officer: str(q.officer), kind: str(q.kind), q: str(q.q), page: page(q.page), size: page(q.size || 20, 100) }); }, both);
  route("POST", "/admin/tickets", "leads.own", req => ({ ticket: tickets.create(req.user, body(req)) }), both);
  route("POST", "/admin/tickets/bulk", "leads.own", req => tickets.bulk(req.user, body(req).ids, body(req)), both);
  route("GET", "/admin/tickets/:id", "leads.own", req => ({ ticket: tickets.get(req.user, req.params.id) }), both);
  route("PATCH", "/admin/tickets/:id", "leads.own", req => ({ ticket: tickets.update(req.user, req.params.id, body(req)) }), both);

  // ---------- Việc hôm nay ----------
  route("GET", "/admin/today", "leads.own", req => care.today(req.user, str(req.query.market)), both);
  route("GET", "/admin/today/count", "leads.own", req => care.count(req.user, str(req.query.market)), both);
  route("POST", "/admin/tasks", "leads.own", req => ({ task: care.add(req.user, body(req)) }), both);
  route("POST", "/admin/tasks/:id", "leads.own", req => ({ task: care.act(req.user, req.params.id, body(req)) }), both);
  route("GET", "/admin/phrases", "leads.own", () => ({ phrases: care.phrases() }), both);
  route("PUT", "/admin/phrases", "settings.manage", req => ({ phrases: care.setPhrases(req.user, body(req).phrases) }), both);

  // ---------- Báo về điện thoại ----------
  route("GET", "/admin/push", "auth", req => push.info(req.user), both);
  route("POST", "/admin/push", "auth", req => push.add(req.user, body(req), `https://${req.get("host")}`), both);
  route("POST", "/admin/push/off", "auth", req => push.remove(req.user, body(req)), both);
  route("POST", "/admin/push/test", "auth", async req => { limit("pushTest", req.user.id); await push.tell([req.user.id], "test"); return push.info(req.user); }, both);

  // ---------- Duyệt câu chữ rồi mới bật ----------
  const parts = () => guestParts(settings);
  route("GET", "/admin/guest-parts", "lock.manage", () => ({ parts: parts() }), both);
  route("POST", "/admin/guest-parts", "lock.manage", req => {
    const { id, on, stamp } = body(req), p = parts().find(x => x.id === id); if (!p) throw new AppError(400, "Không có phần này.");
    if (on === true && stamp !== p.stamp) throw new AppError(409, "Câu chữ vừa đổi so với bản anh/chị đang đọc. Hãy tải lại và đọc lại giúp.", "STALE");
    settings.update({ [id]: on === true }); audit.write(req.user, on === true ? "Duyệt câu chữ và bật" : "Tắt phần đã duyệt", p.name, null, on === true ? { cau_chu: p.words.map(w => w.text) } : null); return { parts: parts() };
  }, both);
}

module.exports = { careRoutes, GUEST_PARTS, guestParts, applyOwnerOk };
