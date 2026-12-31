/** Lần 7, web hai tab: đếm lượt xem không ghi ai, xem hết khi quá 600 đơn, Google tìm thấy từng đơn, lối gửi phản ánh, tách Bay nhanh khỏi Tuyển gấp. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { moWeb } = require("./mo-web"), { createSystem } = require("../server/system"), { createApp } = require("../server/app"), { loadConfig } = require("../server/config"), { FakeZalo } = require("./zalo-gia");
const { parseOrder } = require("../server/parser"), { splitFast } = require("../server/fast-flight");

const PHONE = "Mozilla/5.0 (Linux; Android 11) Chrome/140 Mobile", DAY = 86400e3;
const good = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
/** Một web có vài đơn đang đăng ở cả hai bên. */
async function mo(t) {
  const w = await moWeb(t); good(await w.call("PATCH", "/admin/settings", { as: "sa", body: { eu_enabled: true, hotline_phone: "0900000009", company_name: "Công ty Thử", license_no: "01/THU", lead_form_enabled: true } }));
  const add = async (side, body) => { const at = side === "eu" ? "/admin/eu/orders" : "/admin/orders", o = good(await w.call("POST", at, { as: side === "eu" ? "auQL" : "ql", body })).order; good(await w.call("POST", `${at}/${o.id}/publish`, { as: side === "eu" ? "auQL" : "ql", body: {} })); return o.id; };
  w.tw = [await add("tw", { title: "Đóng gói – Đài Trung", company_name: "Xưởng Mai", industry: "Công xưởng", region: "Đài Trung", county: "Chương Hóa", total_slots: 3, gender: "Nam", age_min: 20, age_max: 40, base_salary_ntd: 31000 }), await add("tw", { title: "Trồng rau – Vân Lâm & <b>", company_name: "Trại Lan", industry: "Nông nghiệp", region: "Đài Trung", county: "Vân Lâm", total_slots: 2, gender: "Nữ", age_min: 20, age_max: 45, base_salary_ntd: 32000 })];
  w.eu = [await add("eu", { title: "Hái cà chua – Hy Lạp", country: "Hy Lạp", industry: "Nông nghiệp", employer: "Trại Thử", total_slots: 4, salary_min: 950, currency: "EUR" })];
  w.draft = good(await w.call("POST", "/admin/orders", { as: "ql", body: { title: "Đơn chưa đăng", company_name: "Xưởng Kín", industry: "Công xưởng", region: "Đài Nam", total_slots: 1, base_salary_ntd: 30900 } })).order.id;
  w.dem = (body, { ua = PHONE, as } = {}) => fetch(`${w.root}/api/public/dem`, { method: "POST", headers: { "content-type": "application/json", "user-agent": ua, ...(as ? { authorization: `Bearer ${w.tk[as]}` } : {}) }, body: JSON.stringify(body) });
  w.rows = () => Object.fromEntries(w.sys.db.all("SELECT side, key, n FROM guest_counts").map(r => [`${r.side}|${r.key}`, r.n])); return w;
}

test("Đếm lượt xem: chỉ cộng con số có trong danh sách, không ghi ai, không tính cán bộ và máy tìm kiếm", async t => {
  const w = await mo(t), [a] = w.tw, [e] = w.eu;
  await w.dem({ n: { [`xem:${a}`]: 2, [`zalo:${a}`]: 1, tim: 3, tim_0: 1, "loc:region": 1, "loc:Lurgent": 1, [`xem:${w.draft}`]: 5, "xem:999999": 5, "ten:Nguyễn Văn Thử": 1, "loc:0900000001": 1, __proto__x: 1, [`form_gui:${a}`]: 9, [`lien_he:${a}`]: 9 } });
  await w.dem({ market: "chau_au", n: { [`xem:${e}`]: 500, "loc:country": 1 } }); await w.dem({ n: { [`xem:${a}`]: 9 } }, { as: "cb" }); await w.dem({ n: { [`xem:${a}`]: 9 } }, { ua: "Googlebot/2.1" }); for (const n of [null, [1], "x", { tim: -4 }, { tim: "nhiều" }]) assert.equal((await w.dem({ n })).status, 200);
  assert.deepEqual(w.rows(), { [`dai_loan|xem:${a}`]: 2, [`dai_loan|zalo:${a}`]: 1, "dai_loan|tim": 3, "dai_loan|tim_0": 1, "dai_loan|loc:region": 1, "dai_loan|loc:Lurgent": 1, [`chau_au|xem:${e}`]: 20, "chau_au|loc:country": 1 });
  assert.deepEqual(w.sys.db.all("PRAGMA table_info(guest_counts)").map(c => c.name), ["day", "side", "key", "n"], "bảng chỉ có ngày, bên, tên con số, con số");
  // Bấm Liên hệ do máy chủ đếm; bấm Nhắn Zalo cũng xin số nhưng không cộng thêm một lượt Liên hệ.
  good(await w.call("POST", "/public/contact", { body: { order_id: a } })); good(await w.call("POST", "/public/contact", { body: { order_id: a, zalo: true } })); assert.equal(w.rows()[`dai_loan|lien_he:${a}`] || w.rows()["dai_loan|lien_he"], 1);
});

test("Trang Lượt xem: người giữ mục Khách hỏi gì mới xem được, mỗi người chỉ thấy bên của mình", async t => {
  const w = await mo(t), [a] = w.tw, [e] = w.eu; await w.dem({ n: { [`xem:${a}`]: 12, "loc:industry": 2 } }); await w.dem({ market: "chau_au", n: { [`xem:${e}`]: 1 } });
  const see = async as => { const r = await w.call("GET", "/admin/visits?days=7", { as }); return r.status === 200 ? r.data.sides.map(s => s.id).join() : r.status; };
  assert.equal(await see("sa"), "dai_loan,chau_au"); assert.equal(await see("ql"), "dai_loan"); assert.equal(await see("auQL"), "chau_au"); for (const as of ["cb", "xem", "au"]) assert.equal(await see(as), 403, as); assert.equal(await see(), 401);
  const s = (await w.call("GET", "/admin/visits", { as: "ql" })).data.sides[0]; assert.equal(s.total.xem, 12); assert.equal(s.orders[0].id, a); assert.deepEqual(s.quiet.map(o => o.id), [a], "nhiều người xem mà chưa ai liên hệ"); assert.deepEqual(s.filters, [{ name: "Ngành nghề", n: 2 }]);
  const { visits } = w.sys, now = visits.now; visits.now = () => now() + 40 * DAY; assert.equal(visits.report(["dai_loan"], 30).sides[0].total.xem, 0); visits.now = () => now() + 401 * DAY; visits.purge(); assert.deepEqual(w.rows(), {}); visits.now = now;
});

test("Quá 600 đơn thì lấy tiếp được phần sau; web cũ không gửi offset vẫn nhận 600 đơn đầu", async t => {
  const w = await mo(t), one = w.sys.orders.queryPublic({}, { withCode: false })[0]; w.sys.orders.queryPublic = () => Array.from({ length: 1450 }, (_, i) => ({ ...one, id: i + 1 }));
  const get = async q => (await w.call("GET", `/public/orders${q}`)).data, ids = r => [r.orders[0]?.id, r.orders.length, r.count];
  assert.deepEqual(ids(await get("")), [1, 600, 1450]); assert.deepEqual(ids(await get("?offset=600")), [601, 600, 1450]); assert.deepEqual(ids(await get("?offset=1200")), [1201, 250, 1450]); assert.deepEqual(ids(await get("?offset=9000")), [undefined, 0, 1450]); for (const q of ["?offset=-5", "?offset=abc", "?offset=1;drop"]) assert.deepEqual(ids(await get(q)), [1, 600, 1450], q);
});

test("Google tìm thấy từng đơn: bản đồ trang và trang danh sách chỉ có đơn khách đang thấy, không mã đơn, không số điện thoại", async t => {
  const w = await mo(t), text = async p => { const r = await fetch(`${w.root}${p}`, { redirect: "manual" }); return { status: r.status, body: await r.text() }; };
  const m = (await text("/sitemap.xml")).body; for (const p of [`/hai-ben/don/${w.tw[0]}`, `/hai-ben/don/${w.tw[1]}`, `/hai-ben/chau-au/don/${w.eu[0]}`, "/hai-ben/danh-sach", "/hai-ben/chau-au/danh-sach"]) assert.ok(m.includes(`${p}</loc>`), p); assert.ok(!m.includes(`/don/${w.draft}<`));
  const tw = (await text("/danh-sach")).body, eu = (await text("/chau-au/danh-sach")).body, code = good(await w.call("GET", `/admin/orders/${w.tw[0]}`, { as: "ql" })).order.code;
  assert.match(tw, /Đóng gói – Đài Trung/); assert.match(tw, /<h2>Chương Hóa<\/h2>/); assert.match(tw, /Trồng rau – Vân Lâm &amp; &lt;b&gt;/); assert.match(eu, /Hái cà chua – Hy Lạp/); assert.doesNotMatch(tw, /Hy Lạp<|Đơn chưa đăng/); assert.match(tw, /giấy phép số 01\/THU/);
  assert.ok(code && !tw.includes(code) && !m.includes(code)); assert.doesNotMatch(tw + eu + m, /0900000009|<script|onclick/); assert.match(tw, new RegExp(`rel="canonical" href="[^"]*/hai-ben/danh-sach"`));
  for (const p of [`/don/${w.tw[0]}`, `/chau-au/don/${w.eu[0]}`, "/", "/chau-au"]) assert.equal((await text(p)).status, 200, p);
  good(await w.call("PATCH", "/admin/settings", { as: "sa", body: { eu_enabled: false } })); assert.equal((await text("/danh-sach")).status, 302); assert.doesNotMatch((await text("/sitemap.xml")).body, /chau-au\/don/);
});

const PA = { kind: "chi_phi", text: "Tôi được báo phí khác với phí ghi trên đơn.", name: "Người Thử", phone: "0900000033", consent: true, consent_version: 1 };
test("Phản ánh: tắt cho tới khi chủ dự án duyệt câu chữ, Cài đặt không bật được; bật rồi thì phải tích đồng ý, nội dung mã hóa, nhật ký không có tên và số", async t => {
  const w = await mo(t), send = b => w.call("POST", "/public/phan-anh", { body: { ...PA, ...b } }), { settings, tickets, db } = w.sys, policy = async () => JSON.stringify((await w.call("GET", "/public/meta")).data);
  assert.equal((await send({})).status, 503); assert.equal(settings.get("complaint_form"), false); assert.equal(settings.get("flyer_camera"), false); assert.doesNotMatch(await policy(), /Phản ánh, khiếu nại/);
  good(await w.call("PATCH", "/admin/settings", { as: "sa", body: { complaint_form: true, flyer_camera: true } })); assert.equal(settings.get("complaint_form"), false, "chưa duyệt thì không bật từ Cài đặt"); assert.equal(settings.get("flyer_camera"), false);
  settings.update({ complaint_form: true }); assert.match(await policy(), /Phản ánh, khiếu nại/);
  assert.equal((await send({ consent: false })).data.code, "NO_CONSENT"); assert.equal((await send({ consent_version: 0 })).data.code, "CONSENT_CHANGED"); assert.equal((await send({ text: "ngắn" })).status, 400); assert.equal((await send({ phone: "12" })).status, 400); assert.equal(db.get("SELECT COUNT(*) AS n FROM tickets").n, 0);
  const { code } = good(await send({ order_id: w.tw[0] })); assert.match(code, /^PH-[A-Z0-9]{6}$/); const r = db.get("SELECT * FROM tickets WHERE code=?", code); assert.equal(r.order_id, w.tw[0]); assert.equal(r.topic, "Chi phí"); assert.match(r.consent_text, /Tôi đồng ý để Công ty Thử lưu tên, số điện thoại và nội dung phản ánh này/);
  for (const c of ["name_enc", "phone_enc", "text_enc"]) assert.ok(r[c] && !/Người Thử|0900000033|báo phí/.test(r[c]), c); assert.equal(tickets._open(r.text_enc), PA.text);
  assert.doesNotMatch(JSON.stringify(db.all("SELECT * FROM audit_logs")), /0900000033|báo phí khác/); good(await send({ order_id: w.draft })); assert.equal(db.get("SELECT order_id FROM tickets ORDER BY id DESC").order_id, null, "không nhận đơn khách chưa thấy");
  // Xử lý xong quá hạn giữ thì xóa hẳn, xóa cả trong bản sao lưu.
  const zip = await w.sys.backup.create(); db.run("UPDATE tickets SET status='done', done_at=?", new Date(Date.now() - 70 * DAY).toISOString()); assert.equal(tickets.purge(), 2); assert.ok(db.all("SELECT * FROM tickets").every(x => !x.name_enc && !x.phone_enc && !x.phone_tail && !x.text_enc && x.erased_at)); assert.ok(zip); assert.ok(tickets.forgetCopies() >= 1);
});

test("Phản ánh: mỗi máy 6 lần một giờ, gõ thiếu không mất lượt", async t => {
  const w = await mo(t); w.sys.settings.update({ complaint_form: true }); const send = b => w.call("POST", "/public/phan-anh", { body: { ...PA, ...b } }); for (let i = 0; i < 8; i++) assert.equal((await send({ consent: false })).status, 400);
  const out = []; for (let i = 0; i < 7; i++) out.push((await send({})).status); assert.deepEqual(out.slice(0, 6).every(s => s < 300), true); assert.equal(out[6], 429);
});

const TIN = more => `Công ty: Xưởng Thử\nCông việc: đóng gói\nĐịa điểm: Đài Trung\nSố lượng: 3 nam\nĐộ tuổi: 20-40\nLương cơ bản: 31.000\n${more}`;
test("Bay nhanh khác Tuyển gấp: đơn cũ được tách một lần, đơn có chữ gấp hay người đã tự chọn thì giữ", async t => {
  const w = await mo(t), { db, settings, audit, history } = w.sys; assert.equal(parseOrder(TIN("Đơn bay nhanh")).urgent, true, "cách đọc chung với web chính không đổi"); assert.equal(parseOrder(TIN("Đơn bay nhanh")).fast_only, true); assert.equal(parseOrder(TIN("Tuyển gấp, bay nhanh")).fast_only, false);
  assert.equal(w.sys.orders.urgentOf(parseOrder(TIN("Đơn bay nhanh"))), 0); assert.equal(w.sys.orders.urgentOf(parseOrder(TIN("Tuyển gấp, bay nhanh"))), 1);
  const make = async (title, raw) => { const id = good(await w.call("POST", "/admin/orders", { as: "ql", body: { title, industry: "Công xưởng", region: "Đài Trung", total_slots: 2, base_salary_ntd: 31000 } })).order.id; db.run("UPDATE orders SET urgent=1, fast_visa=1, raw_text=? WHERE id=?", raw, id); return id; };
  const a = await make("Chỉ bay nhanh", TIN("Đơn bay nhanh")), b = await make("Có chữ gấp", TIN("Tuyển gấp, bay nhanh")), c = await make("Người tự chọn", TIN("Đơn bay nhanh")); audit.write({ id: w.u.ql.id, name: "Q" }, "Sửa đơn", `Người tự chọn (#${c})`, { urgent: 0 }, { urgent: 1 }, "dai_loan");
  settings.setRaw("fast_split", null); splitFast({ db, settings, audit, history }); const u = id => db.get("SELECT urgent, fast_visa FROM orders WHERE id=?", id); assert.deepEqual({ ...u(a) }, { urgent: 0, fast_visa: 1 }); assert.equal(u(b).urgent, 1); assert.equal(u(c).urgent, 1);
  db.run("UPDATE orders SET urgent=1 WHERE id=?", a); splitFast({ db, settings, audit, history }); assert.equal(u(a).urgent, 1, "chỉ chạy một lần");
});

test("Trợ lý web hai tab: câu hai nghĩa thì hỏi lại kèm hai nút, nói tới nước khác thì chỉ sang tab kia", async t => {
  const w = await mo(t), ask = async (message, market) => good(await w.call("POST", "/agent", { body: { message, market } })); const r = await ask("em trai 30 tủi muốn đi hàn"); assert.match(r.reply, /thợ hàn, hay muốn đi Hàn Quốc/); assert.equal(r.quick_replies.length, 2); assert.equal(r.orders.length, 0);
  assert.match((await ask("em muốn đi ba lan")).reply, /tab Châu Âu/); assert.equal((await ask("nữ 38 tuổi muốn làm nông")).orders[0]?.id, w.tw[1]); assert.equal((await ask("chị 40 tuổi muốn đi hy lạp làm nông", "chau_au")).orders[0]?.id, w.eu[0]);
});

test("Web chính không có phần nào của lần 7", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-chinh-")), sys = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} }), app = createApp(sys), server = app.listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r)); t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const urls = app.locals.routes.map(r => r.url); for (const u of ["/api/public/dem", "/api/public/phan-anh", "/api/admin/visits"]) assert.ok(!urls.includes(u), u); const root = `http://127.0.0.1:${server.address().port}`; for (const p of ["/danh-sach", "/sitemap.xml", "/hieu-cau.js", "/luot-xem.js"]) assert.notEqual((await fetch(root + p)).status, 200, p);
  assert.ok(!sys.visits && !sys.tickets); assert.equal(sys.orders.urgentOf(parseOrder(TIN("Đơn bay nhanh"))), 1, "nhãn Tuyển gấp ở web chính như cũ");
});
