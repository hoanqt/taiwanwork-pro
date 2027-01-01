/**
 * Cán bộ đăng nhập một lần, làm được ở cả hai bên Đài Loan và Châu Âu; sang bên kia chỉ thấy đơn, nhóm Zalo, khách của chính mình; đơn của người khác thì gửi yêu cầu phối hợp.
 * Đơn châu Âu, nước khác không đăng được ở tab Đài Loan, có nút chuyển sang bên Châu Âu (chủ dự án yêu cầu 19:36, 19:57, 19:58 ngày 01/01/2027). Chỉ web hai tab. Tên, số tự đặt.
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { KEYS, SIDES, mark, lock, ok, boot } = require("./ba-can-bo");
const { OPEN } = require("../server/both-sides");
const { abroadOf, isHome } = require("../server/abroad");
const { anh } = require("./tep-mau");
const { moWeb } = require("./mo-web");
const { msg } = require("./zalo-gia");
const { idOf } = require("../server/zalo/nicks");

const KIA = { dai_loan: "chau_au", chau_au: "dai_loan" }, PUB = { dai_loan: "/public/orders", chau_au: "/public/eu/orders" }, TABLE = { dai_loan: "orders", chau_au: "eu_orders" };
const MOI = {
  dai_loan: { title: "Lắp ráp quạt điện", company_name: "Xưởng Quạt Gió", industry: "Công xưởng", region: "Đài Trung", total_slots: 9, base_salary_ntd: 32500 },
  chau_au: { title: "Đóng gói hoa tươi", country: "Hà Lan", industry: "Nông nghiệp", employer: "Vườn Hoa Thử", total_slots: 9, salary_min: 1450 }
};

for (const away of ["chau_au", "dai_loan"]) test(`Sang bên ${away === "chau_au" ? "Châu Âu" : "Đài Loan"}: đăng được đơn của mình, không thấy đơn, nguồn, tệp, nhóm của ai khác, khóa nguồn bật hay tắt cũng vậy`, async t => {
  const w = await boot(t), x = w.x[away], home = w.x[KIA[away]], A = home.as("A"), at = x.at, get = (u, as = A) => w.call("GET", `${at}${u}`, { as });
  const me = ok(await w.call("GET", "/auth/me", { as: A })).user; assert.deepEqual(me.markets, [KIA[away]]); assert.deepEqual(me.visit, [away]); assert.ok(me.permissions.includes("orders.both"));
  const la = [...Object.values(x.hand), ...Object.values(x.read), ...Object.values(x.zalo)], routes = [...OPEN].filter(r => r.startsWith("GET "));
  for (const on of [false, true]) {
    await lock(w, on); let l = ok(await get("/orders?status=all")); const before = l.orders.length; if (!on) assert.equal(before, 0, "chưa đăng gì thì danh sách trống"); assert.ok(l.orders.every(o => !la.includes(o.id)));
    // Mọi đường dẫn được mở: không câu nào nói ra đơn, nguồn, tệp, nhóm của bên kia.
    for (const r of routes) for (const id of /:/.test(r) ? [x.zalo.A, x.read.B, x.hand.C, x.file.A, x.scans[0]] : [0]) { const y = await get(r.slice(4).replace(":id", id).replace(/:\w+/g, "1")), s = JSON.stringify(y.data); for (const k of KEYS) assert.doesNotMatch(s, mark(k), `${r} ${id}`); assert.doesNotMatch(s, new RegExp(`Người Thử [ABC]${x.n}|Xưởng (?:Mai|Lan|Cúc|Tay)|Trại Mai|Đội Cúc|Nhà Kính`), `${r} ${id}`); }
    for (const id of la) for (const [m, u, body] of [["GET", ""], ["PATCH", "", { title: "Đổi trộm" }], ["POST", "/publish", {}], ["POST", "/close", {}], ["POST", "/archive", {}], ["GET", "/files"], ["GET", "/history"], ["GET", "/proof"], ["GET", "/contact"], ["POST", "/asks", { question: "Đơn này còn không ạ?" }], ["POST", "/reread", {}]]) { const y = await w.call(m, `${at}/orders/${id}${u}`, { as: A, body }); assert.ok([403, 404].includes(y.status), `${m} ${u} ${y.status}`); }
    for (const body of [{ ids: [x.hand.A], action: "publish" }]) assert.equal((await w.call("POST", `${at}/orders/bulk`, { as: A, body })).status, 404); assert.equal((await w.call("POST", `${at}/orders/preview`, { as: A, body: { id: x.hand.A, title: "x" } })).status, 404);
    for (const f of Object.values(x.file)) for (const u of ["/content", "/view", "/page/1", "/khach/1"]) assert.equal((await get(`/files/${f}${u}`)).status, 404);
    for (const u of ["/overview", "/sources", "/export.xlsx", "/duplicates/done", "/fees", "/fee-rates"]) { const y = await get(u); assert.ok([403, 404].includes(y.status), `${u} ${y.status}`); }

    // Đăng đơn của mình: lên web ngay, đứng tên mình, người bên đó vẫn làm việc như cũ.
    const o = ok(await w.call("POST", `${at}/orders`, { as: A, body: { ...MOI[away], title: `${MOI[away].title} ${on ? "ca đêm" : ""}`.trim(), total_slots: on ? 15 : 9, ...(away === "chau_au" ? { city: on ? "Rotterdam" : "Amsterdam", employer: on ? "Nhà Kính Xanh Thử" : "Vườn Hoa Thử" } : { company_name: on ? "Xưởng Đèn Sáng" : "Xưởng Quạt Gió", region: on ? "Đài Nam" : "Đài Trung" }), publish: true } })).order;
    assert.equal(o.status, "published"); assert.equal(o.officer_id, w.u[A].id); l = ok(await get("/orders?status=all")); assert.equal(l.orders.length, before + 1); assert.equal(l.counts.published, before + 1); assert.ok(l.orders[0].code);
    const seen = ok(await w.call("GET", PUB[away])).orders.find(z => z.id === o.id); assert.equal(seen.officer.name, w.u[A].name); ok(await w.call("PATCH", `${at}/orders/${o.id}`, { as: A, body: { total_slots: on ? 16 : 10 } })); assert.equal(ok(await get(`/orders/${o.id}`)).order.total_slots, on ? 16 : 10);
    assert.equal(ok(await w.call("POST", "/public/contact", { body: { order_id: o.id, market: away } })).phone, w.u[A].phone);
    assert.ok(ok(await w.call("GET", `${at}/orders?status=published`, { as: x.boss })).orders.some(z => z.id === o.id && z.owner_name === w.u[A].name || z.officer_name === w.u[A].name), "quản lý bên đó biết đơn của ai");
  }
  // Bỏ quyền thì thôi ngay; đơn đã đăng vẫn còn.
  ok(await w.call("PATCH", `/admin/users/${w.u[A].id}`, { as: "sa", body: { grants: { "orders.both": false } } })); assert.equal((await get("/orders")).status, 403); assert.equal(ok(await w.call("GET", "/auth/me", { as: A })).user.visit, undefined);
});

test("Nhận ra đơn không đi Đài Loan: tên nước chỉ nhắc tới thì không tính, chưa chắc thì không chặn", () => {
  const TW = [{ title: "Nhà máy Nhật Bản tuyển 5 nữ", raw_text: "Nhà máy Nhật Bản tuyển 5 nữ, lương 30.900" }, { raw_text: "Công ty Đức Xương tuyển 3 nam đứng máy, lương 30.900" }, { raw_text: "Đi Đài Loan, chủ Nhật Bản, tuyển 5 nam cnc, ưu tiên người từng đi Hàn Quốc" }, { title: "Thợ hàn", county: "TP. Đài Trung", region: "Đài Trung" }, { raw_text: "Tuyển nữ may mỹ phẩm, không nhận người từng đi Nhật Bản về" }, { raw_text: "Xưởng Đức Hòa Vân Lâm tuyển 2 nam nuôi lợn, phí 5000 usd" }, { raw_text: "Tuyển 3 nam tiện CNC, nghỉ Chủ Nhật, liên hệ số 12 Yên Hòa Hà Nội" }, { raw_text: "Phỏng vấn tại Mỹ Đình, tuyển 10 nam đúc nhôm" }, { raw_text: "tiếp nhận 5 nam, tiếng Trung Quốc cơ bản" }, { raw_text: "Tuyển nam đi ý thức tốt, chăm chỉ" }, { raw_text: "Nhật Bản đầu tư, nhà máy linh kiện, tuyển 10 nữ", county: "Gia Nghĩa", region: "Đài Nam" }];
  const AWAY = [["Ba Lan", { raw_text: "Đi Ba Lan làm công ty Đài Loan, lương 1.100 euro" }], ["Nhật Bản", { title: "Đơn hàng Nhật Bản đóng gói", county: "TP. Đài Nam", region: "Đài Nam" }], ["Hàn Quốc", { raw_text: "XKLĐ Hàn Quốc: tuyển 20 nam đóng tàu, lương 2.500.000 won, ưu tiên người từng đi Đài Loan" }], ["Đức", { title: "Tuyển bếp đi Đức" }], ["Úc", { raw_text: "Tuyển thợ hàn đi Úc, lương 30 AUD/giờ" }], ["Ba Lan", { raw_text: "Cong ty tuyen 10 nam di Ba Lan, luong 1000 euro" }], ["nước khác", { raw_text: "Tuyển 10 nữ may, lương 950 € một tháng, bao ăn ở" }], ["Nhật Bản", { raw_text: "Tuyển 12 nữ chế biến thực phẩm\nĐịa điểm: Osaka, lương 19 man yên" }], ["Canada", { raw_text: "CANADA TUYỂN GẤP 5 NAM LÁI XE" }], ["Séc", { raw_text: "Đơn hàng Séc\nCông việc: đóng gói" }]];
  for (const o of TW) assert.equal(abroadOf(o), "", JSON.stringify(o)); for (const [nuoc, o] of AWAY) assert.equal(abroadOf(o), nuoc, JSON.stringify(o));
});

test("Bên Châu Âu, nước khác không đăng được đơn Đài Loan, kể cả khi cán bộ chọn một nước khác ở ô Nước làm việc", async t => {
  const TW = [{ title: "Công xưởng Đài Trung", country: "Ba Lan" }, { title: "Đóng gói", city: "Đài Nam" }, { title: "Đơn hàng Đài Loan cnc" }, { title: "Vận hành máy", raw_text: "Nhà máy tại Đào Viên Đài Loan tuyển 5 nữ, lương 30.900 Đài tệ" }, { title: "Chăm cây", requirements: "Lương cơ bản 30.900 NTD" }];
  const EU = [{ title: "Công ty Đài Loan tại Ba Lan tuyển lắp ráp" }, { title: "Nhà máy Đài Loan", city: "Warsaw" }, { title: "Lắp ráp", city: "Ba Lan", requirements: "Ưu tiên người từng đi Đài Loan" }, { title: "Đóng gói thịt", country: "Ba Lan", raw_text: "Đi Ba Lan làm công ty Đài Loan, lương 1.100 euro" }, { title: "Đóng tàu", raw_text: "XKLĐ Hàn Quốc tuyển 20 nam, ưu tiên từng đi Đài Loan" }, { title: "Hái dâu", country: "Ý" }, { title: "Chế biến thủy sản", raw_text: "Đơn hàng Nhật Bản, lương 180.000 yên, chủ người Đài Loan" }];
  for (const o of TW) assert.equal(isHome(o), true, JSON.stringify(o)); for (const o of EU) assert.equal(isHome(o), false, JSON.stringify(o));
  const w = await boot(t, ["chau_au"]), x = w.x.chau_au, A = x.as("A"), moi = { ...MOI.chau_au, title: "Công xưởng Đài Trung", employer: "Xưởng Thử", city: "" };
  // Tạo rồi đăng luôn, đăng từng đơn, đăng cả loạt, đổi đơn đang đăng thành đơn Đài Loan: đều bị chặn, với mọi vai trò.
  for (const as of [A, x.boss, "sa"]) { const r = await w.call("POST", "/admin/eu/orders", { as, body: { ...moi, publish: true } }); assert.equal(r.status, 422); assert.equal(r.data.code, "HOME"); assert.match(r.data.error, /đơn Đài Loan.*không đăng được ở bên Châu Âu/); }
  const o = ok(await w.call("POST", "/admin/eu/orders", { as: A, body: { ...moi, officer_id: w.u[A].id } })).order; assert.equal(o.status, "pending"); assert.equal(o.home, true); assert.equal((await w.call("POST", `/admin/eu/orders/${o.id}/publish`, { as: A, body: { compared: true } })).data.code, "HOME");
  assert.equal(ok(await w.call("POST", "/admin/eu/orders/bulk", { as: "sa", body: { ids: [o.id], action: "publish" } })).ok, 0); assert.equal((await w.call("POST", "/admin/eu/intake/paste", { as: A, body: { text: "Đài Loan tuyển gấp 5 nữ đứng máy tại Đài Trung, lương cơ bản 30.900 Đài tệ, tuổi 20 - 38" } })).status, 422);
  const live = ok(await w.call("POST", "/admin/eu/orders", { as: A, body: { ...MOI.chau_au, title: "Trồng rau sạch", employer: "Vườn Rau Thử", publish: true } })).order; assert.equal((await w.call("PATCH", `/admin/eu/orders/${live.id}`, { as: A, body: { title: "Trồng rau Đài Nam", city: "" } })).status, 422); assert.equal(w.sys.euOrders.byId(live.id).title, "Trồng rau sạch");
  // Web nhận nhầm thì ghi tên nước vào ô Thành phố là đăng được.
  ok(await w.call("PATCH", `/admin/eu/orders/${o.id}`, { as: A, body: { city: "tại Ba Lan" } })); ok(await w.call("POST", `/admin/eu/orders/${o.id}/publish`, { as: A, body: { compared: true } }));
});

test("Đơn châu Âu, nước khác không đăng được ở tab Đài Loan; bấm chuyển thì sang đúng bên, giữ người phụ trách, ô đã sửa tay, tệp gốc, không mang theo tên nhóm Zalo", async t => {
  const w = await boot(t, ["dai_loan"]), x = w.x.dai_loan, A = x.as("A"), B = x.as("B"), paste = async (as, text, at = "/admin") => ok(await w.call("POST", `${at}/intake/paste`, { as, body: { text } })).items[0], go = (as, ids) => w.call("POST", "/admin/orders/move", { as, body: { ids } });
  const tin = "ĐƠN HÀNG BA LAN\nChủ sử dụng: Xưởng Thử Nghiệm\nCông việc: đóng gói thịt\nSố lượng: 04 người\nĐộ tuổi: 20 - 50 tuổi\nLương cơ bản: 1.100 EUR/tháng";
  const i = await paste(A, tin); let o = ok(await w.call("GET", `/admin/orders/${i.order_id}`, { as: A })).order; assert.equal(o.status, "pending"); assert.equal(o.abroad, "Ba Lan");
  // Điền đủ trường bắt buộc rồi vẫn không đăng được: bấm Đăng, tạo rồi đăng luôn, đăng cả loạt, tự động đăng.
  ok(await w.call("PATCH", `/admin/orders/${o.id}`, { as: A, body: { region: "Đài Nam", industry: "Công xưởng", base_salary_ntd: 31000, total_slots: 6, fee_internal: "PHINOIBO_A", requirements: "Chịu được lạnh" } }));
  for (const as of [A, "ql", "sa"]) { const r = await w.call("POST", `/admin/orders/${o.id}/publish`, { as, body: { compared: true } }); assert.equal(r.status, 422); assert.equal(r.data.code, "ABROAD"); assert.match(r.data.error, /Ba Lan.*Chuyển sang bên Châu Âu/); }
  const moi = await w.call("POST", "/admin/orders", { as: A, body: { title: "Đơn hàng Nhật Bản đóng gói", company_name: "Xưởng Thử", industry: "Công xưởng", region: "Đài Nam", total_slots: 5, base_salary_ntd: 31000, publish: true } }); assert.equal(moi.status, 422); assert.equal(moi.data.code, "ABROAD");
  assert.equal(ok(await w.call("POST", "/admin/orders/bulk", { as: "ql", body: { ids: [o.id], action: "publish" } })).ok, 0); ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { auto_publish: true } })); x.say("A", tin.replace("BA LAN", "HY LẠP").replace("thịt", "cà chua").replace("04", "15")); await x.scan();
  const tuNhom = ok(await w.call("GET", "/admin/orders?status=all", { as: "sa" })).orders.find(z => z.abroad === "Hy Lạp"); assert.equal(tuNhom.status, "pending", "bật Tự động đăng cũng không lên tab Đài Loan"); assert.ok(!ok(await w.call("GET", "/public/orders")).orders.some(z => /Ba Lan|Hy Lạp/i.test(JSON.stringify(z))));

  // Ai chuyển được: người phụ trách, quản lý. Đơn Đài Loan thì không chuyển. Khóa nguồn bật thì không chuyển được đơn của người khác.
  await lock(w, true); assert.equal(ok(await go(B, [o.id])).ok, 0); assert.equal(w.sys.orders.byId(o.id).status, "pending"); let r = ok(await go(A, [x.hand.A])); assert.equal(r.ok, 0); assert.match(JSON.stringify(r.failed), /đơn Đài Loan/);
  ok(await w.call("POST", `/admin/orders/${o.id}/files?name=anh-TEPGOC_A.png`, { as: A, raw: anh(tin) })); r = ok(await go(A, [o.id])); assert.equal(r.ok, 1); const m = r.moved[0].items[0]; assert.equal(m.result, "pending"); assert.equal(w.sys.orders.byId(o.id).status, "archived");
  let e = ok(await w.call("GET", `/admin/eu/orders/${m.order_id}`, { as: A })).order; assert.deepEqual([e.country, e.employer, e.salary_min, e.currency, e.total_slots, e.fee_internal, e.requirements, e.officer_id, e.status], ["Ba Lan", "Xưởng Thử Nghiệm", 1100, "EUR", 6, "PHINOIBO_A", "Chịu được lạnh", w.u[A].id, "pending"], "số lượng đã sửa tay thì giữ số đã sửa");
  assert.equal(ok(await w.call("GET", `/admin/eu/orders/${m.order_id}/files`, { as: A })).files.length, 1, "tệp gốc đi theo"); ok(await w.call("POST", `/admin/eu/orders/${m.order_id}/publish`, { as: A, body: {} })); const k = ok(await w.call("GET", "/public/eu/orders")).orders.find(z => z.id === m.order_id); assert.equal(k.officer.name, w.u[A].name); assert.doesNotMatch(JSON.stringify(k), /PHINOIBO/);
  assert.equal(ok(await go(A, [o.id])).ok, 0, "chuyển rồi thì thôi"); const nk = w.sys.db.all("SELECT action, market FROM audit_logs WHERE action LIKE '%bên %'").map(z => `${z.action}|${z.market}`); assert.ok(nk.includes("Chuyển đơn sang bên Châu Âu|dai_loan") && nk.includes("Nhận đơn từ bên Đài Loan|chau_au"));
  // Đơn từ nhóm Zalo: quản lý Đài Loan chuyển giúp thì đơn vẫn của người phụ trách nhóm, bên Châu Âu không thấy tên nhóm, người gửi.
  r = ok(await go(A, [tuNhom.id])); const z = r.moved[0].items[0], s = JSON.stringify([ok(await w.call("GET", `/admin/eu/orders/${z.order_id}`, { as: "auQL" })), ok(await w.call("GET", "/admin/eu/orders?status=all", { as: "sa" })).orders, ok(await w.call("GET", `/admin/eu/orders/${z.order_id}/history`, { as: "sa" }))]); assert.doesNotMatch(s, /NHOMKIN|NGUOIGUI/); assert.equal(w.sys.euOrders.byId(z.order_id).officer_id, w.u[A].id);
  // Đơn chưa có ai phụ trách: nhân viên không chuyển để tự nhận; Super Admin chuyển thì vẫn là chưa giao cho ai.
  const mo = w.sys.orders.createRead(null, "Đơn hàng Slovakia\nCông việc: lắp ráp ô tô\nSố lượng: 08 người", { source: "paste", by: "Máy" }).order_id; assert.equal(ok(await go(A, [mo])).ok, 0); assert.equal(ok(await go("ql", [mo])).ok, 0, "quản lý một bên cũng không chuyển đơn chưa có chủ");
  r = ok(await go("sa", [mo])); assert.equal(r.ok, 1); assert.equal(w.sys.lock.owner("chau_au", w.sys.euOrders.byId(r.moved[0].items[0].order_id)), "", "vẫn chờ giao người");
  // Tắt quyền Đăng đơn ở cả hai bên thì không chuyển được nữa.
  const y = await paste(A, tin.replace("BA LAN", "ROMANIA").replace("đóng gói thịt", "thợ xây").replace("04", "22")); ok(await w.call("PATCH", `/admin/users/${w.u[A].id}`, { as: "sa", body: { grants: { "orders.both": false } } })); assert.equal((await go(A, [y.order_id])).status, 403);
});

for (const away of ["chau_au", "dai_loan"]) test(`Sang bên ${away === "chau_au" ? "Châu Âu" : "Đài Loan"}: đơn giống đơn của người bên đó thì so được, biết ai phụ trách, gửi yêu cầu phối hợp được hai chiều; nguồn vẫn che; khách của đơn mình thì mình nhận`, async t => {
  const w = await boot(t, [away]), x = w.x[away], at = x.at, A = { chau_au: "cb", dai_loan: "au" }[away], B = x.as("B"), get = (u, as = A) => w.call("GET", `${at}${u}`, { as });
  for (const k of ["B", "C"]) assert.equal(w.sys.db.get(`SELECT status FROM ${TABLE[away]} WHERE id=?`, x.zalo[k]).status, "published", "đơn trong nhóm của nhân viên tự lên web");
  // Dán đúng nội dung đơn của B (chữ của người khác): thành đơn chờ của chính người dán, web không tự đăng.
  const tin = x.text("B", 1).replace("TINGOC_B", "hồ sơ").replace(/3 nam|04 người/, v => (v[0] === "3" ? "4 nam" : "05 người")), i = ok(await w.call("POST", `${at}/intake/paste`, { as: A, body: { text: tin } })).items[0]; assert.equal(i.result, "pending");
  const list = ok(await get("/duplicates?all=1")).items; assert.equal(list.length, 1, "chỉ thấy cặp của mình"); assert.equal(list[0].old.officer_name, w.u[B].name); assert.equal(list[0].can, true); assert.ok(list[0].score >= 85); const so = ok(await get(`/duplicates/${list[0].key}`)); for (const s of [list, so]) assert.doesNotMatch(JSON.stringify(s), mark("B"));
  assert.equal((await w.call("POST", `${at}/orders/${i.order_id}/publish`, { as: A, body: {} })).status, 409, "phải so trước"); const c = ok(await get(`/orders/${x.zalo.B}/contact`)); assert.ok(c.phone.endsWith(w.u[B].phone.slice(-9)));
  // Đơn không giống đơn mình thì không liên hệ, không hỏi được, như không có.
  for (const u of [`/orders/${x.zalo.C}/contact`, `/orders/${x.zalo.C}/asks`]) assert.equal((await get(u)).status, 404); assert.equal((await w.call("POST", `${at}/orders/${x.zalo.C}/asks`, { as: A, body: { question: "Đơn này còn không ạ?" } })).status, 404);
  // Hỏi người phụ trách ở bên kia, kể cả khi công tắc Khóa nguồn đơn đang tắt.
  ok(await w.call("POST", `${at}/orders/${x.zalo.B}/asks`, { as: A, body: { question: "Đơn này mình cùng gửi hồ sơ được không ạ?" } })); let a = ok(await get("/asks", B)).waiting; assert.equal(a.length, 1); assert.equal(a[0].from, w.u[A].name); ok(await w.call("POST", `${at}/asks/${a[0].id}`, { as: B, body: { action: "answer", text: "Được nhé, gửi trước thứ sáu." } }));
  const t1 = ok(await get("/asks")); assert.equal(t1.mine[0].answer, "Được nhé, gửi trước thứ sáu."); assert.equal(t1.waiting.length, 0); assert.equal((await get("/asks/count")).data.answered, 1);
  // Chiều ngược lại: B hỏi người bên kia về đơn người đó đang đăng ở đây.
  const key = list[0].key; ok(await w.call("POST", `${at}/duplicates/${key}`, { as: A, body: { action: "publish" } })); const o = w.sys.db.get(`SELECT * FROM ${TABLE[away]} WHERE id=?`, i.order_id); assert.deepEqual([o.status, o.officer_id], ["published", w.u[A].id]); assert.equal(w.sys.db.get(`SELECT status FROM ${TABLE[away]} WHERE id=?`, x.zalo.B).status, "published", "đơn cũ giữ nguyên");
  await lock(w, true); const thay = ok(await get(`/orders/${o.id}`, B)).order; assert.equal(thay.owner_name || thay.officer_name, w.u[A].name); ok(await w.call("POST", `${at}/orders/${o.id}/asks`, { as: B, body: { question: "Đơn này của nguồn nào vậy ạ?" } })); a = ok(await get("/asks")).waiting; assert.equal(a.length, 1); ok(await w.call("POST", `${at}/asks/${a[0].id}`, { as: A, body: { action: "answer", text: "Nguồn riêng của em." } })); assert.equal(ok(await get("/asks", B)).mine[0].by, w.u[A].name);

  // Khách để lại số ở đơn này: người phụ trách nhận và gọi được; khách khác của bên đó thì không thấy. Quản lý bên đó vẫn thấy.
  const v = ok(await w.call("GET", away === "chau_au" ? "/public/eu/meta" : "/public/meta")).lead_form.consent.version, khach = async (id, phone) => ok(await w.call("POST", "/public/leads", { body: { name: "Khách Thử", phone, consent: true, consent_version: v, order_id: id, market: away } })); await khach(o.id, "0900000711"); await khach(x.zalo.C, "0900000712");
  const l = ok(await w.call("GET", "/admin/leads?status=all", { as: A })); assert.equal(l.leads.length, 1); assert.equal(l.leads[0].order_id, o.id); assert.equal(ok(await w.call("GET", "/admin/leads?status=all", { as: x.boss })).leads.length, 2);
});

for (const away of ["chau_au", "dai_loan"]) test(`Sang bên ${away === "chau_au" ? "Châu Âu" : "Đài Loan"}: dán đúng tin mà người bên đó đã lấy nhưng chưa đăng thì vẫn ra đơn của mình để chọn liên hệ hay đăng; đơn người ta đã lưu trữ thì không nói gì`, async t => {
  const w = await boot(t, [away]), x = w.x[away], at = x.at, A = { chau_au: "cb", dai_loan: "au" }[away], B = x.as("B"), dan = async (as, text) => ok(await w.call("POST", `${at}/intake/paste`, { as, body: { text } })).items[0];
  const tin = n => (away === "chau_au" ? `ĐƠN HÀNG ROMANIA\nChủ sử dụng: Xưởng Gốm ${n}\nCông việc: nặn gốm, tráng men\nSố lượng: 06 người\nĐộ tuổi: 20 - 45 tuổi\nLương cơ bản: 900 EUR/tháng` : `Công ty: Xưởng Gốm ${n}\nCông việc: nặn gốm, tráng men\nĐịa điểm: Đài Nam\nSố lượng: 6 nam\nĐộ tuổi: 20-45\nLương cơ bản: 31.700`);
  const b = await dan(B, tin("Sứ")), a = await dan(A, tin("Sứ")), code = w.sys.db.get(`SELECT code FROM ${TABLE[away]} WHERE id=?`, b.order_id).code; assert.equal(a.result, "pending"); assert.notEqual(a.order_id, b.order_id); assert.equal(w.sys.db.get(`SELECT officer_id FROM ${TABLE[away]} WHERE id=?`, a.order_id).officer_id, w.u[A].id);
  const d = ok(await w.call("GET", `${at}/duplicates?all=1`, { as: A })).items; assert.deepEqual(d.map(z => [z.mine.id, z.old.id, z.old.officer_name, z.score]), [[a.order_id, b.order_id, w.u[B].name, 100]]); assert.ok(ok(await w.call("GET", `${at}/orders/${b.order_id}/contact`, { as: A })).phone);
  const lai = await dan(A, tin("Sứ")); assert.deepEqual([lai.result, lai.order_id], ["duplicate", a.order_id], "dán lần nữa thì chỉ tới đơn của mình"); assert.equal((await dan(B, tin("Sứ"))).result, "duplicate", "người bên đó vẫn như cũ");
  const c = await dan(B, tin("Nung")); ok(await w.call("POST", `${at}/orders/${c.order_id}/archive`, { as: x.boss, body: {} })); const e = await dan(A, tin("Nung")), ma = w.sys.db.get(`SELECT code FROM ${TABLE[away]} WHERE id=?`, c.order_id).code; assert.equal(e.result, "pending"); assert.doesNotMatch(JSON.stringify(e), new RegExp(ma)); assert.ok(code);
});

test("Cán bộ nối một nick thì thêm được nhóm Zalo của mình ở cả hai bên; mỗi nhóm một bên; đơn trong nhóm tự ra đúng bên, đứng tên mình", async t => {
  const w = await moWeb(t), nhom = (id, name) => ({ id, name, member_count: 9, global_id: `c${id}` }), nick = (uid, name, tail, joined) => ({ account: { uid, name, phone_tail: tail }, joined }); ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { zalo_auto: false, eu_enabled: true, source_lock: true } }));
  w.zalo.nicks = { za: nick("za", "Nick Một", "111", [nhom("a1", "Nhóm Đài Một"), nhom("a2", "Nhóm Âu Một"), nhom("a3", "Nhóm Còn Lại")]), zb: nick("zb", "Nick Hai", "222", [nhom("b1", "Nhóm Đài Hai"), nhom("b2", "Nhóm Âu Hai")]) };
  const noi = async (as, uid, at) => { w.zalo.next = uid; ok(await w.call("POST", "/admin/zalo/qr", { as })); for (let i = 0; i < 300 && !w.sys.zalo.hub.nicks().some(n => n.id === idOf(uid) && n.state === "connected"); i++) await new Promise(r => setTimeout(r, 10)); await w.sys.zalo.checking; await new Promise(r => setTimeout(r, 5)); };
  await noi("cb", "za"); await noi("au", "zb"); const con = async (as, at) => Object.fromEntries(ok(await w.call("GET", `${at}/groups/available?refresh=1`, { as })).groups.map(g => [g.id, g.why || ""]));
  // cb thuộc bên Đài Loan, au thuộc bên Châu Âu: cùng một cách làm, hai chiều như nhau.
  for (const [as, g] of [["cb", ["a1", "a2"]], ["au", ["b1", "b2"]]]) {
    ok(await w.call("POST", "/admin/groups", { as, body: { ids: [g[0]] } })); const c = await con(as, "/admin/eu"); assert.equal(c[g[0]], "side", "nhóm đã thêm ở bên kia thì ghi rõ"); assert.ok(!Object.keys(c).some(k => k[0] !== g[0][0]), "chỉ thấy nhóm của nick mình");
    const r = await w.call("POST", "/admin/eu/groups", { as, body: { ids: [g[0]] } }); assert.ok(r.status >= 400 || r.data.added === 0, "một nhóm chỉ thuộc một bên"); assert.equal(ok(await w.call("POST", "/admin/eu/groups", { as, body: { ids: [g[1]] } })).added, 1);
    for (const [at, id] of [["/admin", g[0]], ["/admin/eu", g[1]]]) assert.deepEqual(ok(await w.call("GET", `${at}/groups`, { as })).groups.map(y => [y.id, y.officer_id]), [[id, w.u[as].id]], "mỗi bên chỉ thấy nhóm của mình");
  }
  const tw = "Công ty: Xưởng Sen\nCông việc: đứng máy ép nhựa, đóng gói\nĐịa điểm: Đài Trung\nSố lượng: 3 nam\nĐộ tuổi: 20-40\nLương cơ bản: 30.900", eu = "ĐƠN HÀNG HY LẠP\nChủ sử dụng: Trại Sen\nCông việc: hái cà chua trong nhà kính\nSố lượng: 04 người\nĐộ tuổi: 20 - 50 tuổi\nLương cơ bản: 950 EUR/tháng", nhan = (uid, g, text) => w.zalo.nicks[uid].session.h.onMessage(msg(g, text, 0));
  nhan("za", "a2", eu); nhan("zb", "b1", tw); w.sys.scanner.start(null, { window: "new" }); await w.sys.scanner.promise; w.sys.euIntake.scan(null); await w.sys.euIntake.promise;
  const d = ok(await w.call("GET", "/public/orders")).orders, e = ok(await w.call("GET", "/public/eu/orders")).orders; assert.deepEqual([d.length, d[0].officer.name], [1, w.u.au.name], "nhóm bên Đài Loan của người bên Châu Âu"); assert.deepEqual([e.length, e[0].officer.name], [1, w.u.cb.name], "nhóm bên Châu Âu của người bên Đài Loan");
  // Tự bấm Quét ở cả hai bên; không thấy nhóm, lượt quét của nhau; không đụng được nhóm của nhau.
  for (const [as, at] of [["cb", "/admin/eu"], ["au", "/admin"]]) { ok(await w.call("POST", `${at}/scans`, { as, body: {} })); await w.sys.scanner.promise; await w.sys.euIntake.promise; const s = JSON.stringify([ok(await w.call("GET", `${at}/scans`, { as })), ok(await w.call("GET", `${at}/groups`, { as })), ok(await w.call("GET", `${at}/orders?status=all`, { as })), ok(await w.call("GET", `${at}/zalo`, { as }))]); assert.doesNotMatch(s, as === "cb" ? /Đài Hai|Âu Hai|Nick Hai/ : /Đài Một|Âu Một|Nick Một/); }
  assert.ok((await w.call("PATCH", "/admin/groups/a1", { as: "au", body: { active: false } })).status >= 403); assert.ok((await w.call("PATCH", "/admin/eu/groups/b2", { as: "cb", body: { active: false } })).status >= 403);
  // Chưa có quyền Tự nối nick Zalo thì không thêm được nhóm nào ở bên kia.
  ok(await w.call("PATCH", `/admin/users/${w.u.cb.id}`, { as: "sa", body: { grants: { "zalo.own": false } } })); assert.equal((await w.call("POST", "/admin/eu/groups", { as: "cb", body: { ids: ["a3"] } })).status, 403);
});
