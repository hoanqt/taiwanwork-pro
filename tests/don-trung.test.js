/** Đơn trùng từ 95%: không bao giờ tự đăng, có bảng so với đơn đang đăng kèm nguồn, cán bộ quyết định. Mọi tên, số đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { msg } = require("./zalo-gia");
const { docx } = require("./tep-mau");
const { moWeb } = require("./mo-web");
const { levelOf } = require("../server/duplicates");

const DON = (o = {}) => `Công ty: ${o.boss || "Xưởng Thử Nghiệm"}\nCông việc: ${o.job || "đứng máy ép nhựa, đóng gói, kiểm hàng"}\nĐịa điểm: ${o.at || "Đài Trung"}\nSố lượng: ${o.n || "3 nam"}\nĐộ tuổi: ${o.age || "20-40"}\nLương cơ bản: 30.900${o.more || ""}`;
const quet = async w => { const r = await w.call("POST", "/admin/scans", { as: "ql", body: {} }); assert.equal(r.status, 202, JSON.stringify(r.data)); await w.sys.scanner.promise; return (await w.call("GET", `/admin/scans/${r.data.id}`, { as: "ql" })).data; };
const nhom = async w => {
  w.zalo.joined = [{ id: "A", name: "Nhóm Đài Một", member_count: 5 }, { id: "B", name: "Nhóm Đài Hai", member_count: 5 }]; await w.login();
  assert.equal((await w.call("POST", "/admin/groups", { as: "ql", body: { ids: ["A", "B"] } })).status, 200);
};
const trung = async (w, as = "ql", base = "/admin") => (await w.call("GET", `${base}/duplicates`, { as })).data;
const don = async (w, q = "", base = "/admin", as = "ql") => (await w.call("GET", `${base}/orders?size=100${q}`, { as })).data.orders;

test("Đang bật tự động đăng: đơn giống từ 95% vẫn chờ duyệt, nằm trong mục đơn trùng kèm nguồn hai bên", async t => {
  const w = await moWeb(t); await nhom(w); await w.call("PATCH", "/admin/settings", { as: "sa", body: { auto_publish: true, near_duplicate_percent: 95 } });
  w.zalo.messages.push(msg("A", DON(), 5)); assert.equal((await quet(w)).total.published, 1);
  // Khác tuổi một chút nên không trùng hẳn, nhưng giống từ 95%. Cài đặt để mức cao nhất vẫn không được tự đăng.
  w.zalo.messages.push(msg("B", DON({ age: "20-38" }), 0.5, { sender_name: "Anh Hai Nhóm" })); const v = await quet(w); assert.deepEqual([v.total.published, v.total.pending], [0, 1]);
  const l = await trung(w); assert.equal(l.total, 1); const [d] = l.items; assert.ok(d.score >= 95 && d.key.startsWith("o"));
  assert.deepEqual([d.mine.source_name, d.mine.poster, d.old.source_name, d.old.poster, d.old.status], ["Nhóm Đài Hai", "Anh Hai Nhóm", "Nhóm Đài Một", "Chị Đầu Mối", "published"]); assert.ok(d.old.posted_at && d.mine.posted_at);
  const c = (await w.call("GET", `/admin/duplicates/${d.key}`, { as: "cb" })).data; assert.deepEqual([c.mine.order.age_max, c.old.order.age_max, c.waiting], [38, 40, true]);
  // Bấm Đăng thẳng từ danh sách, hay đăng nhiều đơn một lúc, đều bị hỏi lại; đã so rồi thì đăng được.
  const id = Number(d.key.slice(1)), thang = await w.call("POST", `/admin/orders/${id}/publish`, { as: "ql" }); assert.deepEqual([thang.status, thang.data.code, thang.data.order_id], [409, "NEAR_DUPLICATE", d.old.id]);
  const many = (await w.call("POST", "/admin/orders/bulk", { as: "ql", body: { ids: [id], action: "publish" } })).data; assert.equal(many.ok, 0); assert.match(many.failed[0].reason, /giống \d+% đơn/);
  assert.equal((await w.call("POST", `/admin/duplicates/${d.key}`, { as: "xem", body: { action: "publish" } })).status, 403); assert.equal((await w.call("POST", `/admin/duplicates/${d.key}`, { as: "ql", body: { action: "publish" } })).data.order.status, "published"); assert.equal((await trung(w)).total, 0);
});

test("Tin trùng hẳn đơn đang đăng: nhóm khác đăng thì hỏi một lần, cùng người nhắc lại thì không hỏi", async t => {
  const w = await moWeb(t); await nhom(w); await w.call("PATCH", "/admin/settings", { as: "sa", body: { auto_publish: true } });
  w.zalo.messages.push(msg("A", DON(), 6)); await quet(w); w.zalo.messages.push(msg("A", DON(), 0.8)); assert.equal((await quet(w)).total.duplicate, 1); assert.equal((await trung(w)).total, 0, "cùng người đăng lại trong cùng nhóm chỉ là nhắc lại");
  w.zalo.messages.push(msg("B", `${DON()}\nHạn nộp form gấp, mọi người chốt sớm giúp em`, 0.6, { sender_name: "Anh Hai Nhóm" })); const v = await quet(w); assert.deepEqual([v.total.duplicate, v.total.published], [1, 0]);
  let l = await trung(w); assert.equal(l.total, 1); let [d] = l.items; assert.deepEqual([d.score, d.mine.source_name, d.mine.poster, d.old.source_name], [100, "Nhóm Đài Hai", "Anh Hai Nhóm", "Nhóm Đài Một"]); assert.match(d.key, /^i\d+$/);
  const c = (await w.call("GET", `/admin/duplicates/${d.key}`, { as: "ql" })).data; assert.match(c.mine.order.raw_text, /chốt sớm giúp em/); assert.equal(c.mine.order.company_name, c.old.order.company_name);
  // Giữ đơn đang đăng: thôi không hỏi nữa, kể cả khi họ đăng lại hôm sau.
  assert.equal((await w.call("POST", "/admin/duplicates/keep-all", { as: "ql", body: { keys: [d.key] } })).data.ok, 1); assert.equal((await trung(w)).total, 0);
  w.zalo.messages.push(msg("B", DON(), 0.4, { sender_name: "Anh Hai Nhóm" })); await quet(w); assert.equal((await trung(w)).total, 0); assert.equal((await don(w)).length, 1);
  // Người khác trong nhóm B đăng: hỏi. Chọn vẫn đăng thì thành đơn riêng, sửa sau đó không bị báo trùng lại.
  w.zalo.messages.push(msg("B", DON(), 0.2, { sender_name: "Chị Ba" })); await quet(w); l = await trung(w); assert.equal(l.total, 1); [d] = l.items;
  const r = (await w.call("POST", `/admin/duplicates/${d.key}`, { as: "ql", body: { action: "publish" } })).data; assert.equal(r.order.status, "published"); assert.deepEqual([r.order.origin.source_name, r.order.origin.poster], ["Nhóm Đài Hai", "Chị Ba"]); assert.equal((await don(w)).length, 2); assert.equal((await trung(w)).total, 0);
  const sua = await w.call("PATCH", `/admin/orders/${r.order.id}`, { as: "ql", body: { fee_internal: "49 + pp", version: r.order.version } }); assert.equal(sua.status, 200, JSON.stringify(sua.data)); assert.equal((await w.call("POST", `/admin/duplicates/${d.key}`, { as: "ql", body: { action: "publish" } })).status, 409, "một tin chỉ thành một đơn");
});

test("Dán tin, nạp tệp, nhập tay trùng đơn đang đăng: để chờ duyệt cho cán bộ so, không bỏ mất", async t => {
  const w = await moWeb(t), dan = async text => (await w.call("POST", "/admin/intake/paste", { as: "cb", body: { text } })).data.items[0];
  const a = await dan(DON()); assert.equal(a.result, "pending"); assert.equal((await dan(DON())).result, "duplicate", "đơn kia còn chờ duyệt thì chỉ về đơn đó"); await w.call("POST", `/admin/orders/${a.order_id}/publish`, { as: "ql" });
  const b = await dan(DON()); assert.deepEqual([b.result, b.order.similar.id, b.order.similar.score, b.order.status], ["pending", a.order_id, 100, "pending"]); assert.equal((await dan(DON())).result, "duplicate", "đã có một bản đang chờ thì không tạo thêm");
  const giu = (await w.call("POST", `/admin/duplicates/o${b.order_id}`, { as: "ql", body: { action: "keep" } })).data; assert.equal(giu.order.status, "archived"); assert.match(giu.order.archived_reason, /Trùng 100% đơn .*giữ đơn đang có/);
  const [f] = await w.wait((await w.send("cb", "don.docx", docx(DON()))).data.file.id); assert.deepEqual([f.items[0].result, f.items[0].order.similar.score], ["pending", 100]);
  // Nhập tay rồi bấm Đăng: bị hỏi, đã so thì đăng thành đơn riêng.
  const o = (await w.call("GET", `/admin/orders/${a.order_id}`, { as: "ql" })).data.order, body = { title: o.title, company_name: o.company_name, industry: o.industry, region: o.region, county: o.county, gender: o.gender, total_slots: o.total_slots, age_min: o.age_min, age_max: o.age_max, base_salary_ntd: o.base_salary_ntd, summary: o.summary, publish: true };
  const no = await w.call("POST", "/admin/orders", { as: "ql", body }); assert.deepEqual([no.status, no.data.order_id], [409, a.order_id]); const yes = await w.call("POST", "/admin/orders", { as: "ql", body: { ...body, compared: true } }); assert.equal(yes.status, 201); assert.equal(yes.data.order.status, "published");
});

test("Bên Châu Âu: cùng thông báo chép lại lệch chữ vẫn nhận ra, không lộ sang bên Đài Loan", async t => {
  const w = await moWeb(t), E = "/admin/eu", AU = (o = {}) => `ĐƠN HÀNG HY LẠP\nChủ sử dụng: Papadopoulos Nikos\nĐịa điểm: Ierapetra, đảo Crete\nNgành nghề: Nông nghiệp trồng trọt\nCông việc: ${o.job || "trồng, chăm sóc, thu hoạch, đóng gói cà chua trong nhà kính"}\nSố lượng: 04 người\nĐộ tuổi: ${o.age || "20 - 50"} tuổi\nLương cơ bản: 920 EUR/tháng`;
  const dan = async text => (await w.call("POST", `${E}/intake/paste`, { as: "au", body: { text } })).data.items[0], a = await dan(AU()); assert.equal(a.result, "pending"); assert.equal((await w.call("POST", `${E}/orders/${a.order_id}/publish`, { as: "auQL" })).status, 200);
  const b = await dan(AU({ age: "20 - 45" })); assert.equal(b.result, "pending"); assert.equal(b.order.similar.id, a.order_id); assert.ok(b.order.similar.score >= 95, String(b.order.similar.score));
  assert.equal((await w.call("POST", `${E}/orders/${b.order_id}/publish`, { as: "auQL" })).data.code, "NEAR_DUPLICATE"); const l = await trung(w, "auQL", E); assert.deepEqual([l.total, l.items[0].old.id], [1, a.order_id]);
  for (const [as, url] of [["ql", `${E}/duplicates`], ["ql", `${E}/duplicates/o${b.order_id}`], ["auQL", "/admin/duplicates"]]) { const r = await w.call("GET", url, { as }); if (/\/o\d+$/.test(url)) assert.equal(r.status, 404, "cặp của người khác"); else assert.deepEqual([r.status, r.data.items], [200, []], "người bên kia chỉ thấy cặp của mình, ở đây là không có"); } assert.equal((await w.call("GET", `${E}/duplicates`)).status, 401);
  assert.equal((await w.call("POST", `${E}/duplicates/o${b.order_id}`, { as: "auQL", body: { action: "publish" } })).data.order.status, "published");
  // Cùng chủ nhưng việc khác hẳn: chỉ nhắc, không coi là trùng.
  const c = await dan(AU({ job: "lái xe tải giao hàng, bốc xếp kho lạnh" }).replace("trồng trọt", "").replace("Ngành nghề: Nông nghiệp", "Ngành nghề: Lái xe")); assert.equal(c.result, "pending"); assert.ok(!c.order.similar || (c.order.similar.score || 0) < 95); assert.equal((await w.call("POST", `${E}/orders/${c.order_id}/publish`, { as: "auQL" })).status, 200);
});

test("Đổi tỷ lệ trùng trong Cài đặt: có tác dụng ngay với cán bộ bấm Đăng, web tự đăng và đơn đang chờ; web chính giữ cách cũ", async t => {
  const w = await moWeb(t); await nhom(w); const dat = (n, as = "sa") => w.call("PATCH", "/admin/settings", { as, body: { near_duplicate_percent: n } }), dan = async text => (await w.call("POST", "/admin/intake/paste", { as: "ql", body: { text } })).data.items[0];
  assert.equal((await dat(95)).status, 200); const a = await dan(DON()); assert.equal((await w.call("POST", `/admin/orders/${a.order_id}/publish`, { as: "ql" })).status, 200);
  // Khác tuổi, số người, thêm một việc: giống một phần. Con số lấy từ chính web để ca thử không phụ thuộc cách chấm điểm.
  const LECH = DON({ age: "22-35", n: "9 nam", job: "đứng máy ép nhựa, đóng gói, xếp hàng lên kệ" }), b = await dan(LECH), x = w.sys.db.get("SELECT * FROM orders WHERE id=?", b.order_id), d = w.sys.orders.findSimilar(x, x.id, { least: 1, live: true }).score; assert.ok(d >= 62 && d < 95, `điểm ${d}`);
  const xem = async () => (await w.call("GET", `/admin/orders/${b.order_id}`, { as: "ql" })).data.order.similar, tren = d + 1, duoi = d - 1;
  // Đặt thấp hơn điểm giống: đơn đang chờ hiện ngay trong mục phải so, bấm Đăng thì bị hỏi.
  const thap = await dat(duoi); assert.deepEqual([thap.status, thap.data.twins], [200, 1]); assert.deepEqual([(await xem()).must, (await xem()).score], [true, d]); assert.equal((await trung(w)).total, 1);
  const no = await w.call("POST", `/admin/orders/${b.order_id}/publish`, { as: "ql" }); assert.deepEqual([no.status, no.data.code, no.data.order_id], [409, "NEAR_DUPLICATE", a.order_id]);
  // Web tự đăng cũng theo mức đó: tin nhóm Zalo giống chừng ấy thì nằm chờ.
  await w.call("PATCH", "/admin/settings", { as: "sa", body: { auto_publish: true } }); const TIN = DON({ age: "22-36", n: "9 nam", job: "đứng máy ép nhựa, đóng gói, xếp hàng lên kệ" }); w.zalo.messages.push(msg("A", TIN, 3)); const v = await quet(w); assert.deepEqual([v.total.published, v.total.pending], [0, 1]);
  // Đặt cao hơn: thôi không bắt so nữa, đăng được luôn.
  const cao = await dat(tren); assert.equal(cao.status, 200); const nay = await xem(); assert.ok(!nay || !nay.must || nay.id !== a.order_id, "không còn so với đơn đang đăng nữa"); assert.equal((await w.call("POST", `/admin/orders/${b.order_id}/publish`, { as: "ql" })).status, 200);
  // Cao nhất là 95, và chỉ người giữ Cài đặt đổi được.
  const qua = await dat(96); assert.equal(qua.status, 400); assert.match(qua.data.error, /60 đến 95/); assert.equal((await dat(80, "cb")).status, 403); assert.equal((await w.call("GET", "/admin/settings", { as: "sa" })).data.settings.near_duplicate_percent, tren);
  assert.deepEqual([levelOf({ get: () => 70 }, true), levelOf({ get: () => 99 }, true), levelOf({ get: () => 70 }, false)], [70, 95, 95]);
});
