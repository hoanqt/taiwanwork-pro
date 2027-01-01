/** Đường dẫn của Số liệu, Cải tiến, Hỏi lại nơi gửi đơn, Tìm tất cả, chỉ có ở web hai tab (lần 11). */
const str = v => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

function improveRoutes(route, { insight, numbers, sourceAsks, searchAll, limit }) {
  const both = { side: "both" }, body = req => req.body || {}, ask = req => Object.fromEntries(["from", "to", "days", "side", "officer", "group", "company", "industry", "status"].map(k => [k, str(req.query[k])]));
  // Số liệu, báo cáo
  route("GET", "/admin/numbers", "auth", req => numbers.board(req.user, ask(req)), both);
  route("GET", "/admin/numbers/report/:id", "auth", req => { const r = numbers.report(req.user, req.params.id, ask(req)); return { ...r, total: r.rows.length, rows: r.rows.slice(0, 300) }; }, both);
  route("GET", "/admin/numbers/file/:id", "reports.export", async (req, res) => { limit("files", req.user.id); const f = await numbers.file(req.user, req.params.id, str(req.query.format), ask(req)); res.set({ "Content-Type": f.type, "Content-Disposition": `attachment; filename="${f.name}"`, "Cache-Control": "no-store" }); res.send(f.data); }, both);
  // Khách hỏi gì hai bên, điểm tuần, lộ trình tháng
  route("GET", "/admin/improve", "insight.view", req => ({ ...insight.board(req.user, { side: str(req.query.side), period: str(req.query.period) }), scores: insight.scores() }), both);
  route("GET", "/admin/improve/roadmap", "insight.view", req => insight.roadmap(req.user), both);
  route("POST", "/admin/improve/exam", "insight.view", async req => { limit("exam", req.user.id); return { exam: await insight.exam() }; }, both);
  // Góp ý: ai cũng gửi được và xem được góp ý của mình; duyệt thì theo insight.decide như mọi đề xuất khác
  route("GET", "/admin/ideas", "auth", req => ({ mine: insight.myIdeas(req.user) }), both);
  route("POST", "/admin/ideas", "auth", req => ({ idea: insight.addIdea(req.user, body(req)) }), both);
  route("GET", "/admin/ideas/all", "insight.view", req => ({ ideas: insight.ideas(req.user) }), both);
  // Hỏi lại nơi gửi đơn: chỉ soạn tin để chép, web không gửi
  route("GET", "/admin/source-asks", "orders.edit_unpublished", req => sourceAsks.list(req.user, { side: str(req.query.side) }), both);
  for (const k of ["compose", "mark"]) route("POST", `/admin/source-asks/${k}`, "orders.edit_unpublished", req => sourceAsks[k](req.user, body(req)), both);
  route("POST", "/admin/source-asks/:id/answer", "orders.edit_unpublished", req => sourceAsks.answer(req.user, req.params.id, body(req)), both);
  route("DELETE", "/admin/source-asks/:id", "orders.edit_unpublished", req => sourceAsks.drop(req.user, req.params.id), both);
  // Tìm trên cả trang quản trị, bộ lọc đã lưu
  route("GET", "/admin/find-all", "auth", req => { limit("findAll", req.user.id); return searchAll.find(req.user, str(req.query.q)); }, both);
  route("GET", "/admin/views", "auth", req => ({ views: searchAll.views(req.user, str(req.query.page)) }), both);
  route("POST", "/admin/views", "auth", req => ({ views: searchAll.saveView(req.user, body(req)) }), both);
  route("DELETE", "/admin/views/:id", "auth", req => ({ views: searchAll.dropView(req.user, req.params.id) }), both);
}
module.exports = { improveRoutes };
