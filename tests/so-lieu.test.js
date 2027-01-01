/** Số liệu, phễu, báo cáo, tệp tải về, tìm tất cả, bộ lọc đã lưu (lần 11, chỉ web hai tab). Mọi con số kỳ vọng ở đây được tính tay từ dữ liệu dựng trong ca thử. */
const test = require("node:test"), assert = require("node:assert/strict");
const { mo } = require("./mo-cham-soc"), { METRICS } = require("../server/numbers"), { toCsv } = require("../server/export"), { permissionsOf } = require("../server/permissions");

const ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; }, so = (r, id) => r.cards.find(c => c.id === id), buoc = (r, id) => r.funnel.find(c => c.id === id);
const xem = async (w, as, q = "") => ok(await w.call("GET", `/admin/numbers?${q}`, { as }));
/** Năm khách Đài Loan, một khách châu Âu; bước đi xa nhất của từng người ghi ở ghi chú bên cạnh. */
async function dung(t) {
  const w = await mo(t, { on: [] }), db = w.sys.db, now = new Date().toISOString();
  const khach = async (n, more = {}) => { const r = await w.gui({ name: `Khách Số ${"ABCDEF"[n]}`, phone: `090000006${n}`, ...more }); ok(r); return w.lead().id; };
  w.a = await khach(0); w.b = await khach(1); w.c = await khach(2); w.d = await khach(3); w.e = await khach(4); w.f = await khach(5, { market: "chau_au", order_id: w.donAu });
  const set = (id, status, off, call = now) => db.run("UPDATE leads SET status=?, officer_id=?, first_call_at=? WHERE id=?", status, off, call, id), su = (id, n) => { for (let i = 0; i < n; i++) db.insert("lead_events", { lead_id: id, at: now, user_id: null, user_name: "", kind: "status", text_enc: "" }); };
  set(w.a, "called", w.u.cb.id); set(w.b, "new", w.u.cb.id, null); set(w.c, "stopped", w.u.cb.id); su(w.c, 2); set(w.d, "applied", w.u.ql.id); set(w.e, "passed", w.u.ql.id); set(w.f, "called", w.u.au.id);
  const file = (lead, steps) => { const id = db.insert("workers", { side: "dai_loan", lead_id: lead, name_enc: "", phone_enc: "", officer_id: w.u.ql.id, order_id: w.don, order_title: "Đóng gói – Đài Trung", step: steps[steps.length - 1], step_at: now, consent_at: now, created_at: now, updated_at: now, touched_at: now }); for (const s of steps) db.insert("worker_steps", { worker_id: id, side: "dai_loan", step: s, at: now }); return id; };
  w.hs = file(w.e, ["dang_ky", "pv", "dat", "da_bay"]); w.hs2 = file(w.d, ["dang_ky", "pv"]);
  for (const [side, key, n] of [["dai_loan", `xem:${w.don}`, 40], ["dai_loan", `lien_he:${w.don}`, 5], ["dai_loan", `zalo:${w.don}`, 3], ["chau_au", `xem:${w.donAu}`, 7]]) db.run("INSERT INTO guest_counts (day,side,key,n) VALUES (?,?,?,?)", new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), side, key, n); return w;
}

test("Phễu và các ô số ra đúng như tính tay, mỗi vai chỉ thấy phần của mình", async t => {
  const w = await dung(t), ql = await xem(w, "ql", "days=7"), sa = await xem(w, "sa", "days=7"), cb = await xem(w, "cb"), cs = await xem(w, "cs"), au = await xem(w, "au");
  // Quản lý Đài Loan: 5 khách. Liên hệ được: A đã gọi, C dừng sau khi đã qua một bước khác, D, E. Đăng ký: D, E. Phỏng vấn: D, E. Trúng tuyển, xuất cảnh: E.
  assert.deepEqual(ql.funnel.map(x => [x.id, x.n]), [["xem", 40], ["lien_he", 8], ["de_so", 5], ["lien_he_duoc", 4], ["dang_ky", 2], ["phong_van", 2], ["trung_tuyen", 1], ["xuat_canh", 1]]);
  assert.equal(buoc(ql, "lien_he_duoc").rate, 80); assert.equal(buoc(ql, "trung_tuyen").rate, 50); assert.equal(buoc(ql, "de_so").rate, null, "lượt và người không chia cho nhau");
  assert.equal(so(ql, "khach_moi").n, 5); assert.equal(so(ql, "dang_tuyen").n, 1); assert.equal(so(ql, "ho_so").n, 2); assert.equal(so(ql, "khach_moi").was, 0);
  assert.equal(buoc(sa, "de_so").n, 6); assert.equal(buoc(sa, "xem").n, 47); assert.equal(so(sa, "dang_tuyen").n, 2); assert.equal(buoc(await xem(w, "sa", "side=chau_au"), "de_so").n, 1);
  assert.equal(cb.scope, "own"); assert.deepEqual(cb.funnel.map(x => [x.id, x.n]), [["de_so", 3], ["lien_he_duoc", 2], ["dang_ky", 0], ["phong_van", 0], ["trung_tuyen", 0], ["xuat_canh", 0]]); assert.deepEqual(cb.choices.officers, []);
  assert.equal(buoc(await xem(w, "cb", `officer=${w.u.ql.id}`), "de_so").n, 3, "cán bộ không xem được số của người khác bằng bộ lọc"); assert.equal(buoc(await xem(w, "ql", `officer=${w.u.ql.id}`), "de_so").n, 2);
  assert.ok(!so(cs, "dang_tuyen") && so(cs, "khach_moi").n === 0, "chăm sóc không thấy số về đơn"); assert.deepEqual(au.sides.map(s => s.id), ["chau_au"]); assert.equal(buoc(await xem(w, "ql", "side=chau_au"), "de_so").n, 5, "xin bên kia thì vẫn chỉ ra bên mình"); assert.doesNotMatch(JSON.stringify(ql), /Hái cà chua|Trại Thử|Cán Bộ Âu/);
  const loc = await xem(w, "ql", "company=Kh%C3%B4ng+c%C3%B3"); assert.equal(so(loc, "dang_tuyen").n, 0); assert.equal(buoc(loc, "xem").n, 0);
  for (const id of [...ql.cards, ...ql.funnel].map(x => x.id)) { const m = METRICS.find(x => x.id === id); assert.ok(m && m.how && m.from && m.period && m.who, `${id} thiếu định nghĩa`); }
  assert.equal((await w.call("GET", "/admin/numbers", {})).status, 401);
});

test("Gọi đúng hẹn chỉ tính khách đã tới giờ phải gọi", async t => {
  const w = await dung(t), db = w.sys.db, at = h => new Date(Date.now() + h * 3600e3).toISOString(); db.run("UPDATE leads SET first_due_at=?, first_call_at=?", at(5), null);
  db.run("UPDATE leads SET first_due_at=?, first_call_at=? WHERE id=?", at(-1), at(-2), w.a); db.run("UPDATE leads SET first_due_at=?, first_call_at=? WHERE id=?", at(-3), at(-2), w.b); db.run("UPDATE leads SET first_due_at=? WHERE id=?", at(-1), w.c);
  const c = so(await xem(w, "ql"), "dung_hen"); assert.deepEqual([c.n, c.of, c.rate], [1, 3, 33.3]);
});

test("Báo cáo và tệp tải về không có tên, số khách, nguồn đơn; ai tải đều có nhật ký", async t => {
  const w = await dung(t), db = w.sys.db; db.run("INSERT INTO zalo_groups (id,name,status,added_at,updated_at) VALUES ('g1','NHOM BI MAT','active','x','x')"); db.run("UPDATE orders SET group_id='g1', group_name='NHOM BI MAT', fee_internal='49 + pp', source_name='NHOM BI MAT', title='=1+1 Đóng gói' WHERE id=?", w.don); db.run("UPDATE eu_orders SET internal_note='ghi chú kín', fee_internal='49 + pp' WHERE id=?", w.donAu);
  const kin = /NHOM BI MAT|49 \+ pp|ghi chú kín|Khách Số|09000000\d/;
  for (const [id, n] of [["don", 1], ["can_bo", 3], ["lao_dong", 2]]) { const r = ok(await w.call("GET", `/admin/numbers/report/${id}?days=7`, { as: "ql" })); assert.ok(r.total >= n, id); assert.doesNotMatch(JSON.stringify(r), kin, id); assert.ok(!r.head.includes("Bên"), "một bên thì không có cột Bên"); for (const row of r.rows) assert.equal(row.length, r.head.length); }
  const cb = ok(await w.call("GET", "/admin/numbers/report/can_bo", { as: "ql" })), ql = cb.rows.find(x => x[0] === w.u.ql.name), cot = h => ql[cb.head.indexOf(h)]; assert.deepEqual(["Khách mới", "Liên hệ được", "Đăng ký", "Trúng tuyển", "Hồ sơ đang theo", "Xuất cảnh"].map(cot), [2, 2, 2, 1, 2, 1]);
  const don = ok(await w.call("GET", "/admin/numbers/report/don", { as: "ql" })), d = don.rows[0], o = h => d[don.head.indexOf(h)]; assert.deepEqual([o("Lượt xem"), o("Bấm liên hệ"), o("Khách mới"), o("Nộp hồ sơ"), o("Trúng tuyển")], [40, 8, 5, 2, 1]);
  assert.equal((await w.call("GET", "/admin/numbers/report/can_bo", { as: "cb" })).status, 403); assert.equal((await w.call("GET", "/admin/numbers/report/don", { as: "cs" })).status, 403); assert.equal((await w.call("GET", "/admin/numbers/report/khac", { as: "sa" })).status, 404);
  assert.equal(ok(await w.call("GET", "/admin/numbers/report/lao_dong", { as: "cb" })).total, 0, "cán bộ chỉ thấy hồ sơ mình phụ trách");
  for (const as of ["cb", "cs", "au"]) assert.equal((await w.call("GET", "/admin/numbers/file/don?format=csv", { as })).status, 403, as);
  const tai = async f => { const r = await fetch(`${w.root}/api/admin/numbers/file/don?format=${f}&days=7`, { headers: { Authorization: `Bearer ${w.tk.ql}` } }); assert.equal(r.status, 200); return Buffer.from(await r.arrayBuffer()); };
  const csv = await tai("csv"), text = csv.toString("utf8"); assert.deepEqual([...csv.subarray(0, 3)], [0xef, 0xbb, 0xbf]); assert.doesNotMatch(text, kin); assert.match(text, /'=1\+1 Đóng gói/, "ô chữ giống công thức thì thêm dấu nháy"); assert.equal((await tai("xlsx")).subarray(0, 2).toString(), "PK");
  assert.equal(db.all("SELECT * FROM audit_logs WHERE action='Tải báo cáo'").length, 2); assert.equal(toCsv([["a,b", 'c"d', -5, "-5"]]).toString("utf8"), '\ufeff"a,b","c""d",-5,\'-5');
  assert.ok(permissionsOf({ role: "manager" }).includes("reports.export") && !permissionsOf({ role: "recruiter" }).includes("reports.export"));
});

test("Khóa nguồn đơn bật: lọc theo nhóm chỉ thấy nhóm của mình", async t => {
  const w = await dung(t), db = w.sys.db; db.run("INSERT INTO zalo_groups (id,name,status,added_at,updated_at,officer_id) VALUES ('g1','NHOM CUA QL','active','x','x',?),('g2','NHOM CUA CB','active','x','x',?)", w.u.ql.id, w.u.cb.id); db.run("UPDATE orders SET group_id='g1', officer_id=? WHERE id=?", w.u.ql.id, w.don);
  assert.equal((await xem(w, "cb")).choices.groups.length, 2); w.sys.settings.update({ source_lock: true }); const r = await xem(w, "cb"); assert.deepEqual(r.choices.groups.map(g => g.name), ["NHOM CUA CB"]); assert.doesNotMatch(JSON.stringify(r), /NHOM CUA QL/);
  assert.equal(so(await xem(w, "ql", "group=dai_loan:g1"), "dang_tuyen").n, 1); assert.equal(so(await xem(w, "ql", "group=dai_loan:g2"), "dang_tuyen").n, 0);
});

test("Tìm tất cả: ra đúng phạm vi của từng người, không đưa số điện thoại khách", async t => {
  const w = await dung(t), tim = async (as, q) => ok(await w.call("GET", `/admin/find-all?q=${encodeURIComponent(q)}`, { as })).groups, ten = g => g.map(x => x.id);
  const sa = await tim("sa", "hái cà chua"); assert.ok(ten(sa).includes("euorders")); assert.deepEqual(await tim("ql", "hái cà chua"), []); assert.deepEqual(ten(await tim("cs", "đóng gói")).filter(x => /orders/.test(x)), [], "không có quyền xem đơn thì không ra đơn");
  assert.equal((await tim("ql", "khách số")).find(g => g.id === "leads").total, 5); assert.equal((await tim("cb", "khách số")).find(g => g.id === "leads").total, 3); assert.equal((await tim("au", "khách số")).find(g => g.id === "leads").total, 1);
  const so3 = await tim("ql", "060"); assert.equal(so3.find(g => g.id === "leads").total, 1); assert.doesNotMatch(JSON.stringify(so3), /090000006/); assert.ok(!ten(await tim("ql", "giám đốc")).includes("users")); assert.ok(ten(await tim("sa", "cán bộ")).includes("users")); assert.deepEqual(await tim("sa", "a"), []);
});

test("Bộ lọc đã lưu: của riêng từng người, không lưu số điện thoại, có giới hạn", async t => {
  const w = await mo(t, { on: [] }), luu = (as, body) => w.call("POST", "/admin/views", { as, body }); const v = ok(await luu("cb", { page: "orders", name: "Chưa giao", query: { officer: "none", la: "bỏ", q: "đóng gói" } })).views; assert.deepEqual(v.map(x => [x.name, x.query]), [["Chưa giao", { officer: "none", q: "đóng gói" }]]);
  assert.deepEqual(ok(await w.call("GET", "/admin/views?page=orders", { as: "ql" })).views, []); assert.equal((await w.call("DELETE", `/admin/views/${v[0].id}`, { as: "ql" })).status, 404);
  assert.equal((await luu("cb", { page: "orders", name: "Số", query: { q: "0900000060" } })).status, 400); assert.equal((await luu("cb", { page: "orders", name: "0900000060", query: { gap: "fee" } })).status, 400); assert.equal((await luu("cb", { page: "leads", name: "Khách", query: { q: "An" } })).status, 400); assert.equal((await luu("cb", { page: "orders", name: "Rỗng", query: {} })).status, 400);
  ok(await luu("cb", { page: "orders", name: "Chưa giao", query: { officer: "none" } })); assert.equal(ok(await w.call("GET", "/admin/views?page=orders", { as: "cb" })).views.length, 1, "trùng tên thì ghi đè"); for (let i = 0; i < 19; i++) ok(await luu("cb", { page: "solieu", name: `Lọc ${i}`, query: { days: "7" } })); assert.equal((await luu("cb", { page: "solieu", name: "Thêm nữa", query: { days: "7" } })).status, 400);
  assert.deepEqual(ok(await w.call("DELETE", `/admin/views/${v[0].id}`, { as: "cb" })).views, []);
});
