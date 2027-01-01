/** Đường dẫn của Hồ sơ người lao động và Trang hướng dẫn chuẩn bị đi, chỉ có ở web hai tab (lần 9). Trang riêng của người lao động chỉ nhận mã phiên trên máy họ, không nhận số hồ sơ. */
const str = v => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v)), page = (v, max = 1e6) => Math.min(max, Math.max(1, Number.parseInt(v, 10) || 1));
const RANGES = [0, 30, 90, 180, 365];

function workerRoutes(route, { workers, guide, limit, sideOf }) {
  const both = { side: "both" }, body = req => req.body || {}, token = req => str(req.headers["x-ho-so"]).slice(0, 200), file = (req, f) => ({ worker: f(req.user, req.params.id, body(req)) });
  // ---------- Trang riêng của người lao động ----------
  route("POST", "/public/ho-so/open", "public", req => { limit("fileOpen", req.ip); return workers.open(body(req)); });
  for (const [name, act] of Object.entries({ ask: (t, b) => ({ ...workers.ask(t, b), me: workers.me(t) }), refer: (t, b) => ({ me: workers.refer(t, b) }), contact: t => workers.contact(t), out: t => workers.out(t) })) route("POST", `/public/ho-so/${name}`, "public", req => { limit(name === "ask" ? "fileAsk" : "file", req.ip); return act(token(req), body(req)); });
  route("GET", "/public/ho-so/me", "public", req => { limit("file", req.ip); return { me: workers.me(token(req)) }; });
  // Người lao động tự bật nhắc lịch trên máy mình. Web không tự bật thay.
  const phone = { "": (t, b, req) => workers.phoneOn(t, b, `https://${req.get("host")}`), "/off": (t, b) => workers.phoneOff(t, b), "/test": (t, _b, req) => { limit("pushTest", req.ip); return workers.phoneTest(t); } };
  route("GET", "/public/ho-so/push", "public", req => { limit("file", req.ip); return workers.phoneInfo(token(req)); });
  for (const [url, act] of Object.entries(phone)) route("POST", `/public/ho-so/push${url}`, "public", req => { limit("file", req.ip); return act(token(req), body(req), req); });
  route("POST", "/public/ho-so/refer-view", "public", req => { limit("fileOpen", req.ip); return workers.referView(body(req).code); });
  route("GET", "/public/guide", "public", req => ({ sections: guide.public(sideOf(str(req.query.market))) }));

  // ---------- Trang quản trị ----------
  route("GET", "/admin/workers", "leads.own", req => { const q = req.query; return workers.list(req.user, { status: str(q.status) || "active", step: str(q.step), officer: str(q.officer), q: str(q.q), side: str(q.market), page: page(q.page), size: page(q.size || 20, 100) }); }, both);
  route("POST", "/admin/workers", "leads.own", req => ({ worker: workers.create(req.user, body(req)) }), both);
  route("GET", "/admin/workers/rates", "leads.own", req => workers.rates(req.user, { days: RANGES.includes(Number(req.query.days)) ? Number(req.query.days) : 90, side: str(req.query.market) }), both);
  route("GET", "/admin/workers/:id", "leads.own", req => ({ worker: workers.get(req.user, req.params.id) }), both);
  route("PATCH", "/admin/workers/:id", "leads.own", req => file(req, (...a) => workers.update(...a)), both);
  route("DELETE", "/admin/workers/:id", "leads.all", req => workers.erase(req.user, req.params.id), both);
  route("POST", "/admin/workers/:id/papers", "leads.own", req => file(req, (...a) => workers.setPapers(...a)), both);
  route("POST", "/admin/workers/:id/dates", "leads.own", req => file(req, (...a) => workers.setDate(...a)), both);
  route("POST", "/admin/workers/:id/link", "leads.own", req => workers.makeLink(req.user, req.params.id), both);
  route("POST", "/admin/workers/:id/out", "leads.own", req => file(req, (...a) => workers.signOut(...a)), both);
  route("GET", "/admin/leads/:id/worker", "leads.own", req => ({ on: workers.on, worker: workers.ofLead(req.user, req.params.id) }), both);

  // ---------- Trang hướng dẫn chuẩn bị đi: ai giữ Cài đặt thì sửa được, chỉ Super Admin duyệt cho khách thấy ----------
  route("GET", "/admin/guide", "leads.own", req => guide.view(req.user), both);
  route("PUT", "/admin/guide", "settings.manage", req => guide.save(req.user, body(req)), both);
  route("POST", "/admin/guide/approve", "lock.manage", req => guide.approve(req.user, body(req)), both);
}

module.exports = { workerRoutes };
