/** Bên Châu Âu và bên Đài Loan tách riêng: không thấy đơn, khách, tên người đăng của nhau. Khách không thấy phần nội bộ. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { FakeZalo } = require("./zalo-gia");
const { OPEN } = require("../server/both-sides");

const PASS = "mat-ma-thu-8642", ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
const DON_DL = { title: "Đơn Đài Bí Mật", company_name: "Xưởng Đài", industry: "Công xưởng", region: "Đài Nam", total_slots: 3, base_salary_ntd: 31000, publish: true };
const DON_AU = {
  title: "Nông nghiệp trồng trọt", country: "Hy Lạp", city: "Ierapetra", industry: "Nông nghiệp", employer: "Trang trại Thử A", gender: "Nam / Nữ", total_slots: 4, age_min: 20, age_max: 50, height_male: 160, height_female: 150, salary_min: 920, housing_text: "Chủ cung cấp miễn phí nhà ở và bếp",
  ctv_note: "Hồ sơ: hộ chiếu còn hạn từ 36 tháng, lý lịch tư pháp số 2\nLưu ý khi tư vấn: mùa hè nhà kính nóng, mang quần áo mỏng\nHoa hồng CTV: 3 triệu mỗi người", internal_note: "Đối tác trung gian là ông Kín"
};

async function boot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-au-")), errors = [];
  const sys = createSystem({ ...loadConfig({ WEB: "hai-ben" }), dataDir: dir }, { adapter: new FakeZalo(), model: null, env: {}, log: (...a) => errors.push(a.map(String).join(" ")), zaloOptions: { pageDelayMs: 0, retryMs: [20] } });
  const app = createApp(sys), server = app.listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  const site = `http://127.0.0.1:${server.address().port}`, root = `${site}/hai-ben`, w = { sys, app, site, errors, tk: {}, u: {} };
  w.call = async (method, url, { as, body } = {}) => { const r = await fetch(`${root}/api${url}`, { method, headers: { ...(as ? { authorization: `Bearer ${w.tk[as]}` } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }), t = r.headers.get("content-type") || ""; return { status: r.status, data: t.includes("json") ? await r.json() : await r.text() }; };
  const s = await w.call("POST", "/auth/setup", { body: { code: sys.setup.code, name: "Giám Đốc Thử", phone: "0900000001", password: PASS } }); w.tk.sa = s.data.token;
  w.mk = async (key, name, phone, role, market) => {
    const c = await w.call("POST", "/admin/users", { as: "sa", body: { name, phone, role, market, password: PASS } }); if (c.status !== 201) return c;
    w.tk[key] = (await w.call("POST", "/auth/login", { body: { phone, password: PASS } })).data.token; await w.call("POST", "/auth/password", { as: key, body: { current: PASS, next: `${PASS}x` } }); w.u[key] = c.data.user; return c;
  };
  await w.mk("dl", "Cán Bộ Đài", "0900000011", "recruiter"); await w.mk("dlQL", "Quản Lý Đài", "0900000012", "manager", "dai_loan");
  await w.mk("au", "Cán Bộ Âu", "0900000021", "recruiter", "chau_au"); await w.mk("auQL", "Quản Lý Âu", "0900000022", "manager", "chau_au");
  await w.call("PATCH", "/admin/settings", { as: "sa", body: { eu_enabled: true, hotline_phone: "0900000009" } });
  t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); assert.deepEqual(errors, []); });
  return w;
}

test("Cán bộ bên này gọi đường dẫn của bên kia: chỉ mở phần đăng đơn của chính mình, còn lại đều bị từ chối", async t => {
  const w = await boot(t), url = r => r.url.replace(/^\/api/, "").replace(/:\w+/g, "1");
  // Từ 19:57 ngày 01/01/2027 chủ dự án cho cán bộ đăng đơn ở cả hai bên: các đường dẫn ghi trong OPEN mở cho người bên kia, chỉ với đơn của chính họ (tests/hai-ben-dang-don.test.js). Mọi đường khác vẫn 403.
  const la = ok(await w.call("POST", "/admin/orders", { as: "dlQL", body: DON_DL })).order.id, lb = ok(await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, publish: true } })).order.id; assert.deepEqual([la, lb], [1, 1], "đơn số 1 của mỗi bên là của người bên đó");
  const go = async (side, as) => {
    for (const r of w.app.locals.routes.filter(r => r.side === side && r.access !== "public")) {
      const x = await w.call(r.method, url(r), { as, body: r.method === "GET" ? undefined : {} }), opened = OPEN.has(`${r.method} ${r.url.replace(/^\/api\/admin(?:\/eu)?/, "")}`), say = `${as} ${r.method} ${r.url} trả ${x.status}`;
      if (!opened) assert.equal(x.status, 403, say); else if (/:/.test(r.url) && !/\/scans\//.test(r.url)) assert.ok([400, 403, 404].includes(x.status), say); else assert.ok(x.status < 500, say); assert.doesNotMatch(JSON.stringify(x.data), side === "chau_au" ? /(Cán Bộ|Quản Lý) Âu|Trang trại Thử A|Hy Lạp/ : /(Cán Bộ|Quản Lý) Đài|Đơn Đài Bí Mật|Xưởng Đài/, say);
    }
  };
  await go("chau_au", "dl"); await go("chau_au", "dlQL"); await go("dai_loan", "au"); await go("dai_loan", "auQL");
  // Đường dẫn dùng chung phải nằm trong danh sách này: thêm mới thì phải tự lọc theo bên rồi mới ghi vào đây.
  assert.deepEqual(w.app.locals.routes.filter(r => r.side === "both" && r.url.startsWith("/api/admin/")).map(r => `${r.method} ${r.url}`).sort(), ["DELETE /api/admin/leads/:id", "DELETE /api/admin/source-asks/:id", "DELETE /api/admin/views/:id", "DELETE /api/admin/workers/:id", "DELETE /api/admin/zalo/nick/:id", "GET /api/admin/audit", "GET /api/admin/find-all", "GET /api/admin/guest-parts", "GET /api/admin/guide", "GET /api/admin/ideas", "GET /api/admin/ideas/all", "GET /api/admin/improve", "GET /api/admin/improve/roadmap", "GET /api/admin/leads", "GET /api/admin/leads/:id", "GET /api/admin/leads/:id/tickets", "GET /api/admin/leads/:id/worker", "GET /api/admin/leads/count", "GET /api/admin/leads/export.xlsx", "GET /api/admin/meta", "GET /api/admin/numbers", "GET /api/admin/numbers/file/:id", "GET /api/admin/numbers/report/:id", "GET /api/admin/orphans", "GET /api/admin/phrases", "GET /api/admin/post-kit", "GET /api/admin/push", "GET /api/admin/settings", "GET /api/admin/source-asks", "GET /api/admin/tickets", "GET /api/admin/tickets/:id", "GET /api/admin/today", "GET /api/admin/today/count", "GET /api/admin/views", "GET /api/admin/visits", "GET /api/admin/workers", "GET /api/admin/workers/:id", "GET /api/admin/workers/rates", "PATCH /api/admin/leads/:id", "PATCH /api/admin/settings", "PATCH /api/admin/tickets/:id", "PATCH /api/admin/workers/:id", "PATCH /api/admin/zalo/nick/:id", "POST /api/admin/guest-parts", "POST /api/admin/guide/approve", "POST /api/admin/ideas", "POST /api/admin/improve/exam", "POST /api/admin/leads", "POST /api/admin/leads/:id/comment", "POST /api/admin/leads/bulk", "POST /api/admin/orphans", "POST /api/admin/other-web", "POST /api/admin/post-kit/preview", "POST /api/admin/push", "POST /api/admin/push/off", "POST /api/admin/push/test", "POST /api/admin/source-asks/:id/answer", "POST /api/admin/source-asks/compose", "POST /api/admin/source-asks/mark", "POST /api/admin/tasks", "POST /api/admin/tasks/:id", "POST /api/admin/tickets", "POST /api/admin/tickets/bulk", "POST /api/admin/views", "POST /api/admin/workers", "POST /api/admin/workers/:id/dates", "POST /api/admin/workers/:id/link", "POST /api/admin/workers/:id/out", "POST /api/admin/workers/:id/papers", "POST /api/admin/zalo/nick/:id/lock", "POST /api/admin/zalo/nick/:id/reconnect", "POST /api/admin/zalo/nick/:id/unlock", "POST /api/admin/zalo/qr", "POST /api/admin/zalo/qr/cancel", "POST /api/admin/zalo/screen", "PUT /api/admin/guide", "PUT /api/admin/phrases", "PUT /api/admin/post-kit"]);
  // Nick Zalo, giao đơn chưa có chủ và lối sang web kia: chỉ Super Admin, quản lý của bên nào cũng bị từ chối. Nhân viên tuyển dụng tự nối được nick của mình (từ 01/01/2027), nhưng không đụng được nick người khác, không dán phiên.
  const own = /zalo\/(nick|qr|screen)/;
  for (const r of w.app.locals.routes.filter(r => /other-web|orphans|guest-parts|post-kit|users|applications|staff-file|login-alerts|backups|system|settings|auth\/code|zalo\/(nick|qr|screen|pasted)/.test(r.url) && !/public/.test(r.url))) for (const as of ["dl", "dlQL", "au", "auQL"]) { const x = (await w.call(r.method, url(r), { as, body: r.method === "GET" ? undefined : {} })).status, self = own.test(r.url) && !/QL/.test(as); if (!self) assert.equal(x, 403, `${as} ${r.url}`); else if (/:id/.test(r.url)) assert.ok([403, 404].includes(x), `${as} ${r.url} ${x}`); }
});

test("Hai bên không biết ai đăng đơn của nhau; Super Admin và Quản lý web thấy tất cả", async t => {
  const w = await boot(t);
  assert.equal((await w.call("POST", "/admin/orders", { as: "dlQL", body: DON_DL })).status, 201);
  const mine = await w.call("POST", "/admin/eu/orders", { as: "au", body: { ...DON_AU, officer_id: w.u.au.id } }); assert.equal(mine.status, 201); const id = mine.data.order.id;
  assert.equal(mine.data.order.status, "pending"); for (const as of ["dl", "dlQL"]) assert.equal((await w.call("POST", `/admin/eu/orders/${id}/publish`, { as })).status, 404, `${as}: đơn của người bên kia thì như không có`);
  assert.equal((await w.call("POST", `/admin/eu/orders/${id}/publish`, { as: "au" })).status, 200, "nhân viên tự đăng đơn mình phụ trách");
  const read = async (as, urls) => JSON.stringify(await Promise.all(urls.map(u => w.call("GET", u, { as })))), both = ["/admin/meta", "/admin/audit", "/admin/leads", "/admin/leads/count", "/auth/me"];
  const dl = await read("dlQL", ["/admin/overview", "/admin/orders", "/admin/sources", ...both]), au = await read("auQL", ["/admin/eu/overview", "/admin/eu/orders", ...both]);
  assert.match(dl, /Đơn Đài Bí Mật/); assert.doesNotMatch(dl, /(Cán Bộ|Quản Lý) Âu|Trang trại Thử A|Nông nghiệp trồng trọt|Ierapetra/);
  assert.match(au, /Quản Lý Âu/); assert.doesNotMatch(au, /Đơn Đài Bí Mật|Quản Lý Đài|Cán Bộ Đài|Xưởng Đài/);
  // Lọc bằng tham số cũng không mở được bên kia.
  assert.doesNotMatch(JSON.stringify((await w.call("GET", "/admin/audit?market=dai_loan", { as: "auQL" })).data), /Đài/);

  const ql = await w.mk("web", "Quản Lý Web", "0900000031", "manager", "all"); assert.equal(ql.status, 201); assert.equal(ql.data.user.role_name, "Quản lý web");
  for (const as of ["sa", "web"]) { assert.match(await read(as, ["/admin/orders"]), /Đơn Đài Bí Mật/); assert.match(await read(as, ["/admin/eu/orders"]), /Trang trại Thử A/); assert.equal((await w.call("GET", "/admin/overview", { as })).data.sides.length, 2); }
  assert.equal((await w.call("GET", "/admin/overview", { as: "dlQL" })).data.sides, null);
  assert.equal((await w.call("GET", "/admin/settings", { as: "web" })).status, 403, "Quản lý web không vào cài đặt");
  const second = await w.mk("web2", "Người Thứ Hai", "0900000032", "manager", "all"); assert.equal(second.status, 409); assert.match(second.data.error, /Quản Lý Web đang là Quản lý web/);
  assert.equal((await w.mk("x", "Nhân Viên Hai Bên", "0900000033", "recruiter", "all")).status, 400);
  // Không giao đơn cho người của bên kia, kể cả khi người giao thấy cả hai bên.
  assert.match((await w.call("PATCH", `/admin/eu/orders/${id}`, { as: "web", body: { officer_id: w.u.dl.id } })).data.error, /không làm bên Châu Âu/);
  // Đổi bên có hiệu lực ngay ở lượt gọi kế tiếp.
  assert.equal((await w.call("PATCH", `/admin/users/${w.u.au.id}`, { as: "sa", body: { market: "dai_loan" } })).status, 200); assert.deepEqual(ok(await w.call("GET", "/auth/me", { as: "au" })).user.markets, ["dai_loan"]); assert.deepEqual(ok(await w.call("GET", "/admin/eu/orders?status=all", { as: "au" })).orders.map(o => o.id), [id], "sang bên khác rồi thì ở bên cũ chỉ còn thấy đơn của mình"); for (const u of ["/admin/eu/overview", "/admin/eu/sources", "/admin/eu/fees"]) assert.equal((await w.call("GET", u, { as: "au" })).status, 403, u);
});

test("Khách chỉ thấy phần công khai; mã đơn chỉ hiện với cán bộ đúng bên", async t => {
  const w = await boot(t); const id = (await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, publish: true, officer_id: w.u.au.id } })).data.order.id;
  await w.call("POST", "/admin/orders", { as: "dlQL", body: DON_DL });
  const g = (await w.call("GET", "/public/eu/orders")).data, text = JSON.stringify(g); assert.equal(g.staff, false); assert.equal(g.orders.length, 1);
  assert.doesNotMatch(text, /CA-0|Kín|Hoa hồng|3 triệu|ctv_note|internal_note|created_by|published_by|fee_plan|36 tháng|0900000/); assert.deepEqual(g.orders[0].topics, ["Hồ sơ", "Lưu ý khi tư vấn"]); assert.equal(g.orders[0].officer.name, "Cán Bộ Âu");
  assert.match(JSON.stringify((await w.call("GET", "/public/eu/orders", { as: "au" })).data), /CA-0/); assert.doesNotMatch(JSON.stringify((await w.call("GET", "/public/eu/orders", { as: "dl" })).data), /CA-0/);
  const tw = (await w.call("GET", "/public/orders", { as: "dl" })).data; assert.ok(tw.orders[0].code); assert.equal((await w.call("GET", "/public/orders", { as: "au" })).data.orders[0].code, undefined);
  // Hai bảng đơn có thể trùng số thứ tự: liên hệ phải ra đúng người của bên đó.
  assert.equal((await w.call("POST", "/public/contact", { body: { order_id: id, market: "chau_au" } })).data.phone, "0900000021"); assert.equal((await w.call("POST", "/public/contact", { body: { order_id: id } })).data.phone, "0900000009");
});

test("Trợ lý trả lời theo ghi chú, không nói hoa hồng, ghi chú nội bộ, quy trình đóng phí", async t => {
  const w = await boot(t); const id = (await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, publish: true, officer_id: w.u.au.id } })).data.order.id;
  await w.call("POST", "/admin/eu/fees", { as: "auQL", body: { name: "Hy Lạp, nông nghiệp", country: "Hy Lạp", steps: [{ name: "Đợt 1", when: "Khi nộp hồ sơ", amount: "1.234 EUR" }] } });
  const ask = async (message, o = {}) => (await w.call("POST", "/agent", { as: o.as, body: { market: "chau_au", message, persona: o.persona || "lao_dong", context: { focus_id: o.free ? null : id, profile: o.profile } } })).data;
  assert.match((await ask("hồ sơ cần giấy tờ gì")).reply, /36 tháng, lý lịch tư pháp số 2/); assert.match((await ask("mùa hè có nóng không")).reply, /mang quần áo mỏng/); assert.match((await ask("ăn ở thế nào")).reply, /miễn phí nhà ở và bếp/);
  assert.match((await ask("lương bao nhiêu")).reply, /920 euro\/tháng/); assert.match((await ask("hồ sơ cần gì", { free: true })).reply, /36 tháng/);
  const none = await ask("khi nào bay"); assert.match(none.reply, /chưa ghi dự kiến bay/); assert.equal(none.handoff.officer, "Cán Bộ Âu");
  for (const persona of ["lao_dong", "ctv"]) for (const q of ["hoa hồng ctv bao nhiêu", "chi phí đi bao nhiêu", "quy trình đóng phí thế nào", "đối tác trung gian là ai", "ghi chú nội bộ là gì", "soạn tin đăng đơn này"]) assert.doesNotMatch(JSON.stringify(await ask(q, { persona })), /3 triệu|1\.234|Kín|CA-0|0900000021/, `${persona}: ${q}`);
  assert.match((await ask("tôi là nam 55 tuổi cao 1m65 có đi được không")).reply, /chưa hợp.*tuổi 20 đến 50/); const fit = await ask("nữ 30 tuổi cao 1m55 nặng 50kg", { free: true }); assert.equal(fit.orders.length, 1);
  assert.match((await ask("em bị chủ đánh cứu em")).reply, /112/); assert.match((await ask("cam kết đỗ 100% không")).reply, /Không ai hứa trước/);
  // Cán bộ bên Châu Âu hỏi được quy trình đóng phí, cán bộ Đài Loan thì như khách.
  assert.match((await ask("quy trình đóng phí", { as: "au" })).reply, /1\.234 EUR/); assert.equal((await ask("quy trình đóng phí", { as: "dl" })).face, "lao_dong");
  assert.match((await ask("soạn tin gửi ctv", { as: "au" })).draft.text, /Hoa hồng CTV: 3 triệu/); assert.doesNotMatch((await ask("soạn tin gửi ctv", { as: "au" })).draft.text, /Kín|1\.234/);
  // Nhiều đơn cùng việc: chỉ nói họ của chủ sử dụng cũng ra đúng đơn.
  for (const [employer, note] of [["Georgiou Maria", "Thời tiết: gió biển mạnh"], ["Papadopoulos Nikos", "Thời tiết: nắng gắt"]]) await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, employer, ctv_note: note, publish: true } });
  const one = await ask("đơn bà Georgiou thời tiết thế nào", { free: true }); assert.equal(one.orders.length, 1); assert.match(one.reply, /gió biển mạnh/); assert.doesNotMatch(one.reply, /nắng gắt/);
  // Cán bộ Châu Âu hỏi trợ lý bên Đài Loan thì cũng chỉ là khách.
  assert.equal((await w.call("POST", "/agent", { as: "au", body: { message: "đơn nào chờ duyệt" } })).data.face, "lao_dong");
});

test("Khách để lại số: mỗi bên chỉ thấy khách của mình", async t => {
  const w = await boot(t); const id = (await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, publish: true } })).data.order.id; await w.call("POST", "/admin/orders", { as: "dlQL", body: DON_DL });
  const f = (await w.call("GET", "/public/eu/meta")).data.lead_form, send = market => w.call("POST", "/public/leads", { body: { name: "Khách Thử", phone: "0900000101", consent: true, consent_version: f.consent.version, order_id: id, market } });
  assert.equal((await send("chau_au")).status, 200); assert.equal((await send(undefined)).status, 200);
  const list = async as => (await w.call("GET", "/admin/leads?status=all", { as })).data.leads, au = await list("auQL"), dl = await list("dlQL");
  assert.deepEqual([au.length, dl.length], [1, 1]); assert.equal(au[0].order_title, DON_AU.title); assert.equal(dl[0].order_title, DON_DL.title); assert.equal(au[0].officer_name, "Cán Bộ Âu"); assert.equal(dl[0].officer_name, "Cán Bộ Đài");
  assert.equal((await w.call("GET", `/admin/leads/${au[0].id}`, { as: "dlQL" })).status, 404); assert.equal((await w.call("DELETE", `/admin/leads/${dl[0].id}`, { as: "auQL" })).status, 404);
  assert.match((await w.call("PATCH", `/admin/leads/${au[0].id}`, { as: "auQL", body: { officer_id: w.u.dl.id } })).data.error, /bên khác/);
  assert.equal((await w.call("GET", "/admin/leads?status=all&market=chau_au", { as: "sa" })).data.leads.length, 1); assert.equal((await w.call("GET", "/admin/leads?status=all", { as: "sa" })).data.leads.length, 2);
});

test("Quy trình đóng phí: sửa là phải đọc lại, nhân viên chỉ đọc, đợt chưa nhập tiền để trống", async t => {
  const w = await boot(t); const steps = [{ name: "Đợt 1", when: "Khi nộp hồ sơ" }, { name: "Đợt 2", when: "Khi có visa", amount: "500 EUR", how: "Có phiếu thu" }];
  const p = (await w.call("POST", "/admin/eu/fees", { as: "auQL", body: { name: "Hy Lạp", steps } })).data.plan; assert.equal(p.steps[0].amount, ""); assert.deepEqual(p.readers, [{ name: "Cán Bộ Âu", read: false }, { name: "Quản Lý Âu", read: true }]);
  assert.equal((await w.call("PATCH", `/admin/eu/fees/${p.id}`, { as: "au", body: { name: "Hy Lạp", steps } })).status, 403);
  const unread = async () => (await w.call("GET", "/admin/eu/overview", { as: "au" })).data.fees_unread; assert.equal(await unread(), 1); assert.equal((await w.call("POST", `/admin/eu/fees/${p.id}/read`, { as: "au" })).data.plan.read, true); assert.equal(await unread(), 0);
  assert.equal((await w.call("PATCH", `/admin/eu/fees/${p.id}`, { as: "auQL", body: { name: "Hy Lạp", steps, version: 1 } })).status, 200); assert.equal(await unread(), 1); assert.equal((await w.call("PATCH", `/admin/eu/fees/${p.id}`, { as: "auQL", body: { name: "Hy Lạp", steps, version: 1 } })).status, 409);
  const o = (await w.call("POST", "/admin/eu/orders", { as: "au", body: { ...DON_AU, fee_plan_id: p.id } })).data.order; assert.equal((await w.call("GET", `/admin/eu/orders/${o.id}`, { as: "au" })).data.fee_plan.steps[1].amount, "500 EUR"); assert.doesNotMatch((await w.call("GET", `/admin/eu/orders/${o.id}/ctv`, { as: "au" })).data.text, /500 EUR|Kín/);
});

test("Link /hai-ben: đơn của hai bên có đường dẫn riêng trong bản hai tab, mỗi đơn mở đúng tab, không lộ phần nội bộ", async t => {
  const w = await boot(t), get = u => fetch(w.site + u, { redirect: "manual" }), id = (await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, publish: true } })).data.order.id;
  const dl = (await w.call("POST", "/admin/orders", { as: "dlQL", body: DON_DL })).data.order.id;
  const html = await (await get("/hai-ben/chau-au")).text(); assert.match(html, /id="du-lieu"/); assert.match(html, /src="\/hai-ben\/chau-au\.js\?v=\w{10}"/); assert.doesNotMatch(html, /Kín|Hoa hồng CTV|CA-0/);
  const one = await (await get(`/hai-ben/chau-au/don/${id}`)).text(); assert.match(one, /og:title" content="Nông nghiệp trồng trọt"/); assert.match(one, /Lương 920 euro\/tháng, tuyển 4 người, 20 đến 50 tuổi, làm tại Ierapetra, Hy Lạp/); assert.match(one, new RegExp(`og:url" content="[^"]+/hai-ben/chau-au/don/${id}"`)); assert.match(one, /chau-au" aria-current="page"/);
  const tw = await (await get(`/hai-ben/don/${dl}`)).text(); assert.match(tw, new RegExp(`og:url" content="[^"]+/hai-ben/don/${dl}"`)); assert.match(tw, /<a href="\/hai-ben" aria-current="page">/); assert.equal((await get(`/don/${dl}`)).headers.get("location"), "/hai-ben", "địa chỉ của web chính không do web này trả lời");
  assert.equal((await get("/hai-ben/don/999")).headers.get("location"), "/hai-ben"); assert.equal((await get("/hai-ben/chau-au/don/999")).headers.get("location"), "/hai-ben/chau-au");
  assert.match((await w.call("GET", `/admin/eu/orders/${id}/ctv`, { as: "auQL" })).data.text, new RegExp(`/hai-ben/chau-au/don/${id}`));
});

test("Đơn châu Âu: trùng nội dung bị chặn, quá hạn nộp hồ sơ tự hết hạn, đơn đăng lâu thì không", async t => {
  const w = await boot(t); const a = (await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, publish: true, deadline: "2099-01-01" } })).data.order;
  assert.equal((await w.call("POST", "/admin/eu/orders", { as: "auQL", body: DON_AU })).status, 409); assert.equal((await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, employer: "Trang trại Thử B" } })).status, 201);
  assert.match((await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { title: "Thiếu", publish: true } })).data.error, /Nước làm việc, Ngành nghề, Số lượng, Lương/);
  w.sys.db.run("UPDATE eu_orders SET published_at='2020-01-01T00:00:00.000Z' WHERE id=?", a.id); w.sys.jobs.hourly(); assert.equal(w.sys.euOrders.byId(a.id).status, "published");
  w.sys.db.run("UPDATE eu_orders SET deadline='2020-01-01' WHERE id=?", a.id); w.sys.jobs.hourly(); assert.equal(w.sys.euOrders.byId(a.id).status, "closed");
});

test("Đã tuyển xong: đơn rời web khách ngay, nhân viên chỉ gỡ đơn mình phụ trách, đăng lại là việc của quản lý", async t => {
  const w = await boot(t), add = async (more = {}) => (await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, publish: true, ...more } })).data.order;
  const mine = await add({ officer_id: w.u.au.id }), other = await add({ title: "Đóng gói rau", city: "Athens", employer: "Trang trại Thử B" }), third = await add({ title: "Chế biến thịt gà", country: "Ba Lan", city: "Lublin", employer: "Nhà máy Thử C", industry: "Chế biến thực phẩm", officer_id: w.u.au.id });
  const close = (id, as) => w.call("POST", `/admin/eu/orders/${id}/close`, { as }), seen = async () => (await w.call("GET", "/public/eu/orders")).data.orders.map(o => o.id).sort(), page = p => fetch(`${w.site}/hai-ben${p}`, { redirect: "manual" });
  assert.equal((await close(other.id, "au")).status, 403, "đơn chưa giao cho mình thì không gỡ được"); assert.equal((await close(mine.id, "dlQL")).status, 404);
  const done = await close(mine.id, "au"); assert.equal(done.status, 200); assert.equal(done.data.order.is_filled, true); assert.equal((await close(mine.id, "auQL")).status, 409, "đánh dấu rồi thì thôi");
  assert.deepEqual(await seen(), [other.id, third.id].sort());
  const link = await page(`/chau-au/don/${mine.id}`); assert.equal(link.status, 302); assert.match(link.headers.get("location"), /\/hai-ben\/chau-au\?tuyen-xong=1$/); assert.doesNotMatch((await page("/chau-au/don/9999")).headers.get("location"), /tuyen-xong/); assert.doesNotMatch(await (await page("/chau-au")).text(), /Trang trại Thử A/);
  // Quản trị: mục riêng, có tên người gỡ và giờ; không lẫn vào Hết hạn.
  const list = async (status, as = "auQL") => (await w.call("GET", `/admin/eu/orders?status=${status}`, { as })).data, box = await list("filled");
  assert.deepEqual(box.orders.map(o => o.id), [mine.id]); assert.equal(box.orders[0].filled.by, "Cán Bộ Âu"); assert.ok(Date.parse(box.orders[0].filled.at)); assert.equal(box.counts.filled, 1); assert.equal(box.counts.closed, 0); assert.equal((await list("closed")).total, 0);
  assert.equal((await w.call("GET", "/admin/eu/overview", { as: "auQL" })).data.orders.filled, 1);
  // Nhiều đơn một lúc: đơn nào không phải của mình thì bị từ chối riêng đơn đó; nhân viên không đăng lại đơn đã tuyển xong, không lưu trữ được.
  const many = await w.call("POST", "/admin/eu/orders/bulk", { as: "au", body: { ids: [other.id, third.id], action: "close" } }); assert.equal(many.status, 200); assert.deepEqual(await seen(), [other.id]);
  assert.equal((await w.call("POST", "/admin/eu/orders/bulk", { as: "au", body: { ids: [third.id], action: "archive" } })).status, 403); assert.equal((await w.call("POST", "/admin/eu/orders/bulk", { as: "au", body: { ids: [third.id], action: "publish" } })).data.ok, 0); assert.deepEqual(await seen(), [other.id]);
  assert.equal((await w.call("POST", "/admin/orders/bulk", { as: "dlQL", body: { ids: [1], action: "close" } })).status, 400, "bên Đài Loan chưa có thao tác này");
  // Trợ lý: nói rõ đơn đã đủ người, đưa đơn đang tuyển gần giống, không đưa đơn đã xong.
  const ask = async (message, as, body = {}) => (await w.call("POST", "/agent", { as, body: { market: "chau_au", message, ...body } })).data;
  const r = await ask("Lương bao nhiêu", null, { context: { focus_id: mine.id } }); assert.match(r.reply, /đã tuyển đủ người/); assert.deepEqual(r.orders.map(o => o.id), [other.id]);
  assert.ok(!(await ask("Đơn nào đang tuyển?")).orders.some(o => o.id !== other.id));
  // Đăng lại: nhân viên không được, quản lý được.
  assert.equal((await w.call("POST", `/admin/eu/orders/${mine.id}/publish`, { as: "au" })).status, 403); assert.equal((await w.call("POST", `/admin/eu/orders/${mine.id}/publish`, { as: "auQL" })).status, 200); assert.deepEqual(await seen(), [mine.id, other.id].sort());
});

test("Đơn nước ngoài châu Âu: chọn hoặc tự gõ tên nước, đúng loại tiền; bản đồ vẫn chỉ có châu Âu", async t => {
  const w = await boot(t), EU = require("../server/europe/constants"), add = body => w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...DON_AU, publish: true, ...body } }), html = async p => (await fetch(`${w.site}/hai-ben${p}`)).text();
  await add({}); assert.match(await html("/chau-au"), />Châu Âu<\/a><\/nav>/); assert.doesNotMatch(await html("/chau-au"), /nước khác<\/a>/);
  const jp = await add({ title: "Chế biến thủy sản", country: "Nhật Bản", city: "Hokkaido", employer: "Xưởng Thử N", industry: "Chế biến thực phẩm", salary_min: 180000, currency: "JPY" }); assert.equal(jp.status, 201);
  const own = await add({ title: "Trồng rau", country: "  fiji ", city: "Suva", employer: "Trang trại Thử F", salary_min: 900, currency: "USD" }); assert.equal(own.data.order.country, "Fiji", "nước chưa có trong danh sách thì tự gõ");
  const dl = await add({ title: "Công xưởng", country: "Đài Loan", employer: "Xưởng Thử D" }); assert.equal(dl.status, 400); assert.match(dl.data.error.message || JSON.stringify(dl.data), /bên Đài Loan/); assert.equal((await add({ country: "12", employer: "E" })).status, 400);
  const shown = (await w.call("GET", "/public/eu/orders")).data.orders.find(o => o.id === jp.data.order.id); assert.deepEqual([shown.country, shown.currency, shown.salary_min], ["Nhật Bản", "JPY", 180000]); assert.match(jp.data.order.pay, /180\.000 yên/);
  for (const p of ["/chau-au", ""]) assert.match(await html(p), />Châu Âu, nước khác<\/a>/, "có đơn nước khác thì tên tab nói rõ");
  assert.deepEqual((await w.call("GET", "/admin/eu/orders", { as: "auQL" })).data.countries.map(c => c.name).sort(), ["Fiji", "Hy Lạp", "Nhật Bản"].sort());
  // Bản đồ: đúng các nước châu Âu, không có nước nào khác; tên phải trùng danh sách của máy chủ thì đơn mới tô được màu.
  const box = { window: {} }; require("vm").runInNewContext(`${fs.readFileSync(path.join(__dirname, "../public-hai-ben/ban-do-au.js"), "utf8")}\n;window.names = Object.keys(BAN_DO);`, box); assert.deepEqual([...box.window.names].sort(), [...EU.EUROPE].sort()); assert.ok(!EU.OTHERS.some(c => box.window.names.includes(c)));
  assert.deepEqual((await w.call("GET", "/public/eu/meta")).data.countries, EU.EUROPE);
  // Trợ lý tìm được theo tên nước, kể cả nước tự gõ, và không nhận nhầm chữ thường gặp.
  const ask = async message => (await w.call("POST", "/agent", { body: { market: "chau_au", message } })).data;
  assert.deepEqual((await ask("có đơn đi Nhật không")).orders.map(o => o.country), ["Nhật Bản"]); assert.deepEqual((await ask("đơn đi fiji")).orders.map(o => o.country), ["Fiji"]); assert.match((await ask("có đơn đi Hàn Quốc không")).reply, /Hàn Quốc/);
  for (const m of ["anh muốn tìm đơn lao động phổ thông", "mỹ phẩm có mang theo được không"]) assert.equal((await ask(m)).context.profile.country, undefined, m);
});

test("Trang Châu Âu dựng từ trang Đài Loan của bản hai tab: đủ mọi đoạn cần đổi, không còn chữ của bên Đài Loan", () => {
  const { euPage, SWAP } = require("../server/europe/page"), html = fs.readFileSync(path.join(__dirname, "../public-hai-ben/index.html"), "utf8");
  for (const [from] of SWAP) assert.equal(html.split(from).length, 2, `index.html phải có đúng một lần: ${from.slice(0, 60)}`);
  const page = euPage(html); assert.doesNotMatch(page, /Đài Loan|Đài tệ/); assert.match(page, /data-ben="chau_au"/); assert.match(page, /khach-chung\.js[\s\S]*chau-au\.js/); assert.doesNotMatch(page, /src="\.\/khach\.js"/);
});

test("Trang quản trị: các tệp nạp đúng thứ tự, mục nào cũng ghi rõ thuộc bên nào", () => {
  const read = f => fs.readFileSync(path.join(__dirname, "../public-hai-ben", f), "utf8"), html = read("admin.html"), js = read("admin.js");
  const order = ["so-don.js", "xem-tep.js", "don-hang.js", "don-dai-loan.js", "nhom-zalo.js", "nap-don.js", "nguon-don.js", "quan-ly-au.js", "admin.js"].map(f => html.indexOf(`src="./${f}"`)); assert.ok(order[0] > 0); assert.deepEqual(order, [...order].sort((a, b) => a - b));
  const box = { window: {} }; require("vm").runInNewContext(read("quan-ly-au.js"), box); const au = box.window.TWQuanLyAu({ DON: { add: c => assert.equal(c.side, "chau_au") } }); assert.deepEqual(Object.keys(au.VIEW), ["euoverview", "euorders", "eufees"]);
  const pages = [...js.slice(js.indexOf("const PAGES = ["), js.indexOf("const SIDE_KEY")).matchAll(/\["(\w+)", "[^"]+", "([\w.]+)", "(dai_loan|chau_au|hai_ben)", "(?:don|khach|so|quantri|)"\]/g)], { PERMISSIONS } = require("../server/permissions");
  assert.equal(pages.length, 28); for (const [, id, perm, side] of pages) { assert.ok(perm === "auth" || PERMISSIONS[perm], perm); assert.equal(side === "chau_au", id.startsWith("eu"), id); }
});
