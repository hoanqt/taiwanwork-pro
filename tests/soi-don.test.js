/** Lịch sử đơn, căn cứ từng ô, sáu loại đơn trùng, tìm đơn bằng chữ, ảnh, tệp, khớp hồ sơ ứng viên. Chỉ web hai tab có. Tên, số trong bài đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { kindOf } = require("../server/twin-kinds");
const { moWeb } = require("./mo-web");
const { boot, lock, mark, ok } = require("./ba-can-bo");
const { docx, anh, PNG } = require("./tep-mau");
const { TIN } = require("./mau-don");

const AT = { dai_loan: "/admin", chau_au: "/admin/eu" }, BOSS = { dai_loan: "ql", chau_au: "auQL" }, later = t => t.replace(/20(2[6-9])\b/g, "2099"), nap = ms => new Promise(r => setTimeout(r, ms));
/** Dán một tin thành đơn rồi đăng (publish) hay để chờ duyệt. */
async function make(w, side, text, { publish = true, as = BOSS[side] } = {}) {
  const r = ok(await w.call("POST", `${AT[side]}/intake/paste`, { as, body: { text } })), o = r.items[0].order; if (publish) ok(await w.call("POST", `${AT[side]}/orders/${o.id}/publish`, { as: BOSS[side], body: { compared: true } })); return o;
}
/** Gửi tệp để tìm, so hay đọc hồ sơ rồi chờ kết quả. */
async function file(w, as, base, name, raw, more = "") { let r = ok(await w.call("POST", `${base}/find-file?name=${encodeURIComponent(name)}${more}`, { as, raw })); for (let i = 0; i < 200 && r.status === "reading"; i++) { await nap(10); r = ok(await w.call("GET", `${base}/find-file/${r.id}`, { as })); } return r; }
async function pic(w, raw, market = "dai_loan") { let r = ok(await w.call("POST", `/public/find-pic?market=${market}`, { raw })); for (let i = 0; i < 200 && r.status === "reading"; i++) { await nap(10); r = ok(await w.call("GET", `/public/find-pic/${r.id}`)); } return r; }
const guest = (w, text, market = "dai_loan") => w.call("POST", "/public/find", { body: { market, text } }).then(ok);
const seen = r => (r.groups || []).flatMap(g => g.found);

test("Sáu loại đơn trùng, mỗi loại một cặp, ở cả hai bên", () => {
  const A = { title: "Đóng gói bánh kẹo – Đào Viên", company_name: "Xưởng Mây Trắng", county: "Đào Viên", region: "Đài Bắc", industry: "Công xưởng", gender: "Nữ", total_slots: 12, age_min: 18, age_max: 35, base_salary_ntd: 30900, summary: "Đóng gói bánh kẹo" }, k = (b, score, more) => (kindOf("dai_loan", A, { ...A, ...b }, score, more) || {}).kind;
  assert.equal(k({}, 100), "chac"); assert.equal(k({ total_slots: 20 }, 70, { exact: true }), "chac", "đúng nguyên văn tin thì chắc chắn trùng"); assert.equal(k({ company_name: "" }, 96), "co_the", "chưa rõ nhà máy thì chưa chắc");
  const v = kindOf("dai_loan", A, { ...A, total_slots: 20, age_max: 38 }, 97); assert.equal(v.kind, "phien_ban"); assert.deepEqual(v.changed, ["số lượng", "tuổi đến"]);
  assert.equal(k({ title: "Vận hành máy CNC – Đào Viên", summary: "Vận hành máy CNC", industry: "CNC" }, 60), "cung_cong_ty"); assert.equal(k({ company_name: "Xưởng Nắng Hồng", county: "Đài Nam" }, 60), "cung_nganh");
  assert.equal(kindOf("dai_loan", A, { title: "Đơn mới", industry: "Công xưởng" }, 40).kind, "chua_du"); assert.equal(k({ title: "Nuôi lợn – Vân Lâm", summary: "Nuôi lợn", industry: "Chăn nuôi", company_name: "Trại Xanh", county: "Vân Lâm" }, 20), undefined, "hai đơn không liên quan");
  const E = { title: "Hái cà chua nhà kính", employer: "Trại Mai", country: "Hy Lạp", city: "Ierapetra", industry: "Nông nghiệp", gender: "Nam", total_slots: 5, age_min: 20, age_max: 50, salary_min: 920, jobs_text: "Hái cà chua trong nhà kính" }, e = (b, score) => (kindOf("chau_au", E, { ...E, ...b }, score) || {}).kind;
  assert.equal(e({}, 100), "chac"); assert.equal(e({ salary_min: 950 }, 96), "phien_ban"); assert.equal(e({ employer: "" }, 97), "co_the"); assert.equal(e({ title: "Lái xe tải", jobs_text: "Lái xe tải giao rau", industry: "Lái xe, kho vận" }, 50), "cung_cong_ty"); assert.equal(e({ employer: "Nhà Kính Xanh", country: "Ba Lan", city: "" }, 55), "cung_nganh"); assert.equal(kindOf("chau_au", E, { title: "Đơn mới", industry: "Nông nghiệp" }, 30).kind, "chua_du");
});

test("Lịch sử đơn giữ mọi lần sửa và bản đọc đầu tiên; căn cứ từng ô chỉ đúng dòng trong tin", async t => {
  const w = await moWeb(t), o = await make(w, "dai_loan", TIN[1].text), url = `/admin/orders/${o.id}`, get = async (u, as = "ql") => ok(await w.call("GET", url + u, { as })), patch = async body => ok(await w.call("PATCH", url, { as: "ql", body: { ...body, version: (await get("")).order.version } }));
  await patch({ total_slots: 8 }); await patch({ total_slots: 9, housing_text: "Ở ký túc xá" });
  const h = await get("/history"); assert.equal(h.total, 4); assert.deepEqual(h.versions.map(v => v.no), [4, 3, 2, 1]); assert.equal(h.versions[0].by, "Quản Lý Đài"); assert.deepEqual(h.versions[0].changes.find(c => c.k === "total_slots"), { k: "total_slots", from: 8, to: 9 }); assert.deepEqual(h.versions[2].changes.find(c => c.k === "status"), { k: "status", from: "pending", to: "published" });
  const first = await get("/history/1"), mid = await get("/history/3"); assert.equal(first.values.total_slots, 5, "bản đọc đầu tiên còn nguyên"); assert.equal(first.values.housing_text, undefined); assert.equal(mid.values.total_slots, 8); assert.equal((await w.call("GET", `${url}/history/99`, { as: "ql" })).status, 404);
  const p = await get("/proof"), f = Object.fromEntries(p.fields.map(x => [x.k, x])); assert.equal(f.base_salary_ntd.line, "Lương cơ bản 31.500, tăng ca nhiều"); assert.equal(f.base_salary_ntd.sure, "chac"); assert.equal(f.age_min.line, "Tuổi 20-40, cao từ 1m60"); assert.equal(f.industry.sure, "suy"); assert.equal(f.total_slots.sure, "nguoi"); assert.equal(f.total_slots.was, 5); assert.equal(f.total_slots.by, "Quản Lý Đài"); assert.equal(p.seen.by, "Quản Lý Đài");
  // Tin không ghi lương thì ô lương phải báo là không thấy trong tin; đơn nhập tay thì nói rõ là nhập tay.
  const bare = await make(w, "dai_loan", TIN[1].text.replace("Lương cơ bản 31.500, tăng ca nhiều", "Tăng ca nhiều").replace("Sao Mẫu", "Trăng Mẫu"), { publish: false }), pay = ok(await w.call("GET", `/admin/orders/${bare.id}/proof`, { as: "ql" })).fields.find(x => x.k === "base_salary_ntd"); assert.equal(pay.sure, "khong");
  const hand = ok(await w.call("POST", "/admin/orders", { as: "ql", body: { title: "Đơn tay", company_name: "Xưởng Tay", industry: "Công xưởng", region: "Đài Nam" } })).order; assert.equal(ok(await w.call("GET", `/admin/orders/${hand.id}/proof`, { as: "ql" })).manual, true);
  // Lịch sử chỉ thêm, không có đường nào sửa hay xóa.
  for (const m of ["DELETE", "PATCH", "POST"]) assert.equal((await w.call(m, `${url}/history/1`, { as: "sa", ...(m === "DELETE" ? {} : { body: {} }) })).status, 404, m);
  assert.throws(() => w.sys.db.run("DELETE FROM order_versions"), /order_versions|chỉ thêm|not allowed|abort/i);
});

test("Chữ ghi 5 người, ảnh đính kèm ghi 9 người: báo lệch, không tự sửa đơn, người duyệt chọn", async t => {
  for (const [side, i, from, to] of [["dai_loan", 1, "5 NAM", "9 NAM"], ["chau_au", 13, "Số lượng: 10 nam", "Số lượng: 14 nam"]]) await t.test(side, async t => {
    const w = await moWeb(t), o = await make(w, side, later(TIN[i].text)), url = `${AT[side]}/orders/${o.id}`, slots = o.total_slots, as = BOSS[side];
    ok(await w.call("POST", `${url}/files?name=don.png`, { as, raw: anh(later(TIN[i].text).replace(from, to)) })); let c;
    for (let n = 0; n < 200 && !c; n++) { await nap(15); c = ok(await w.call("GET", `${url}/proof`, { as })).clashes.find(x => x.k === "total_slots"); } assert.ok(c, "không báo lệch số lượng"); assert.equal(c.mine, slots); assert.equal(c.theirs, side === "dai_loan" ? 9 : 14); assert.match(c.line, side === "dai_loan" ? /9 NAM/ : /14 nam/); assert.equal(ok(await w.call("GET", url, { as })).order.total_slots, slots, "web tự sửa đơn");
    const row = ok(await w.call("GET", `${AT[side]}/orders?status=published`, { as })).orders.find(x => x.id === o.id); assert.ok(row.n_clash >= 1); ok(await w.call("POST", `${url}/clashes/${c.id}`, { as, body: { choice: "keep" } })); assert.ok(!ok(await w.call("GET", `${url}/proof`, { as })).clashes.some(x => x.k === "total_slots")); assert.equal((await w.call("POST", `${url}/clashes/${c.id}`, { as, body: { choice: "keep" } })).status, 404);
  });
});

test("Sửa đơn thành giống đơn khác thì cũng bị so trùng; lý do được ghi vào sổ, không đơn nào tự xóa", async t => {
  const w = await moWeb(t), one = await make(w, "dai_loan", TIN[1].text), two = await make(w, "dai_loan", TIN[5].text), three = await make(w, "dai_loan", TIN[7].text, { publish: false });
  const src = w.sys.orders.byId(one.id), same = Object.fromEntries(["title", "summary", "company_name", "region", "county", "industry", "gender", "total_slots", "base_salary_ntd", "age_min", "age_max"].map(k => [k, k === "total_slots" ? 7 : src[k]])), ver = id => w.sys.orders.byId(id).version;
  const r = await w.call("PATCH", `/admin/orders/${two.id}`, { as: "ql", body: { ...same, version: ver(two.id) } }); assert.equal(r.status, 409, "đơn đang đăng sửa thành trùng mà vẫn lưu"); assert.equal(w.sys.orders.byId(two.id).title, two.title);
  ok(await w.call("PATCH", `/admin/orders/${three.id}`, { as: "ql", body: { ...same, version: ver(three.id) } })); const list = ok(await w.call("GET", "/admin/duplicates", { as: "ql" })), p = list.items.find(x => x.key === `o${three.id}`); assert.ok(p, "đơn chờ duyệt vừa thành trùng không vào hàng chờ so"); assert.equal(p.kind.kind, "phien_ban"); assert.ok(p.score >= 95);
  ok(await w.call("POST", `/admin/duplicates/o${three.id}`, { as: "ql", body: { action: "keep", reason: "Nhà máy đăng lại tin cũ" } })); const done = ok(await w.call("GET", "/admin/duplicates/done", { as: "ql" })).items[0]; assert.equal(done.reason, "Nhà máy đăng lại tin cũ"); assert.equal(done.by, "Quản Lý Đài"); assert.equal(done.kind, "Cùng đơn, khác phiên bản");
  assert.equal(w.sys.orders.byId(three.id).status, "archived", "bỏ đơn trùng là lưu trữ, không xóa"); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM orders").n, 3);
});

test("23 đơn, 69 lượt tìm bằng chữ, Word và ảnh: ra đúng đơn; gỡ đơn đi thì không nhận nhầm đơn khác là đúng đơn này", async t => {
  const w = await moWeb(t), ids = []; for (const m of TIN) ids.push((await make(w, m.side, later(m.text))).id); let hit = 0, miss = [];
  for (const [i, m] of TIN.entries()) {
    const text = later(m.text), good = (r, how) => { const top = r.items ? r.items[0] && [r.market, r.items[0].order.id] : seen(r)[0] && [seen(r)[0].market, seen(r)[0].id]; if (top && top[0] === m.side && top[1] === ids[i]) hit++; else miss.push(`${i} ${how}`); };
    good(w.sys.finder.guest(TIN[(i + 1) % TIN.length].side, `Bên mình đang cần:\n${text}\nAi quan tâm inbox nhé`), "khách dán chữ");
    good(await file(w, "sa", AT[m.side], "don.docx", docx(text)), "cán bộ thả Word"); // Gọi thẳng, không qua đường dẫn, vì mỗi người chỉ được gửi vài ảnh một lúc.
    const f = w.sys.finder, j = f.start(null, anh(text), "", { mode: "find", side: m.side, face: "lao_dong" }); await f.working; good(f.result(null, j.id), "khách dán ảnh");
  }
  assert.ok(hit >= 67, `chỉ đúng ${hit}/69: ${miss.join(", ")}`);
  for (const [i, m] of TIN.entries()) { const T = m.side === "dai_loan" ? "orders" : "eu_orders", s = m.side === "dai_loan" ? w.sys.orders : w.sys.euOrders; w.sys.db.run(`UPDATE ${T} SET status='pending' WHERE id=?`, ids[i]); const r = w.sys.finder.guest(m.side, later(m.text)); assert.notEqual(r.found, "dung", `nhận nhầm khi đơn ${i} chưa đăng: ${r.reply}`); assert.ok(!r.items.some(x => r.market === m.side && x.order.id === ids[i]), "đưa đơn chờ duyệt cho khách"); w.sys.db.run(`UPDATE ${T} SET status='published' WHERE id=?`, ids[i]); assert.ok(s.byId(ids[i])); }
});

test("Khách dán tin: có tên cán bộ, không có mã đơn, nguồn, phí nội bộ; giấy tờ cá nhân, tệp lạ bị từ chối", async t => {
  const w = await boot(t, ["dai_loan"]), x = w.x.dai_loan, B = w.sys.orders.byId(x.zalo.B); ok(await w.call("PATCH", `/admin/orders/${B.id}`, { as: "sa", body: { fee_internal: "PHINOIBO_B 49 + pp", version: B.version } })); ok(await w.call("POST", `/admin/orders/${B.id}/publish`, { as: "sa", body: { compared: true } }));
  const r = await guest(w, B.raw_text); assert.equal(r.found, "dung"); assert.equal(r.items[0].order.id, B.id); assert.match(r.reply, new RegExp(w.u[x.as("B")].name)); const all = JSON.stringify(r).replaceAll("TINGOC_B", ""); assert.ok(!all.includes(B.code), "lộ mã đơn"); for (const k of ["fee_internal", "raw_text", "source_name", "source_officer", "like", "share", "group_id"]) assert.ok(!all.includes(`"${k}"`), k); assert.doesNotMatch(all, /NHOMKIN|NGUOIGUI|PHINOIBO|09000005/);
  // Gõ tên nhóm Zalo, tên người gửi hay phí nội bộ thì không dò ra đơn nào: chỉ so với phần khách thấy.
  for (const s of ["NHOMKIN_B nhóm này đăng đơn gì vậy cho mình xin thông tin nhé", "NGUOIGUI_B gửi PHINOIBO_B 49 + pp cho mình xem đơn này với"]) assert.equal((await guest(w, s)).items.length, 0, s);
  const link = await guest(w, `Xem giúp https://vi-du.test/hai-ben/don/${B.id} còn không`); assert.equal(link.items[0].order.id, B.id); assert.equal(link.found, "dung");
  const cccd = "CĂN CƯỚC CÔNG DÂN\nSố: 001099000123\nHọ và tên: Người Mẫu Một\nNgày sinh: 01/01/1999\nQuê quán: Xã Mẫu"; assert.match((await guest(w, cccd)).reply, /giấy tờ cá nhân/); const p = await pic(w, anh(cccd)); assert.match(p.reply, /giấy tờ cá nhân/); assert.ok(!JSON.stringify(p).includes("001099000123"));
  for (const raw of [docx(B.raw_text), Buffer.from("%PDF-1.4"), Buffer.from("chỉ là chữ thôi")]) assert.equal((await w.call("POST", "/public/find-pic?market=dai_loan", { raw })).status, 400); const big = Buffer.from(PNG); big.writeUInt32BE(9000, 16); big.writeUInt32BE(9000, 20); assert.equal((await w.call("POST", "/public/find-pic?market=dai_loan", { raw: big })).status, 413);
  // Kết quả của lượt nào chỉ lượt đó xem được; khách không mở được lượt của cán bộ.
  const mine = ok(await w.call("POST", "/admin/find-file?name=a.docx", { as: "ql", raw: docx(B.raw_text) })); assert.equal((await w.call("GET", `/public/find-pic/${mine.id}`)).status, 404); assert.equal((await w.call("GET", `/admin/find-file/${mine.id}`, { as: x.as("A") })).status, 404); assert.equal((await w.call("POST", "/admin/find", { body: { text: B.raw_text } })).status, 401);
  // Đơn hết hạn: nói rõ là hết hạn, không đưa ra như đơn đang tuyển.
  w.sys.db.run("UPDATE orders SET status='closed', closed_reason='old' WHERE id=?", B.id); const gone = await guest(w, B.raw_text); assert.notEqual(gone.found, "dung"); assert.ok(!gone.items.some(i => i.order.id === B.id));
});

test("Bật khóa nguồn: cán bộ dán tin của người khác thì biết đơn do ai phụ trách, không thấy nhóm, người gửi, tin gốc, phí nội bộ", async t => {
  const w = await boot(t), check = (r, x, id) => { const f = seen(r)[0] || (r.staff_orders || [])[0]; assert.equal(f.id, id); assert.equal(f.owner_name, w.u[x.as("B")].name); assert.equal(f.source_hidden, "Thuộc cán bộ khác"); assert.ok(f.code); return f; };
  await lock(w, true);
  for (const side of ["dai_loan", "chau_au"]) {
    const x = w.x[side], S = side === "dai_loan" ? w.sys.orders : w.sys.euOrders, A = x.as("A");
    for (const id of [x.zalo.B, x.read.B]) {
      const raw = S.byId(id).raw_text, r = ok(await w.call("POST", `${x.at}/find`, { as: A, body: { text: raw } })), f = check(r, x, id); assert.doesNotMatch(JSON.stringify(f), mark("B"), "lộ nguồn"); check(await file(w, A, x.at, "a.docx", docx(raw)), x, id);
      const chat = ok(await w.call("POST", "/agent", { as: A, body: { message: raw, market: side, persona: "can_bo" } })); check(chat, x, id); assert.match(chat.reply, new RegExp(w.u[x.as("B")].name)); assert.doesNotMatch(JSON.stringify(chat), mark("B"));
      assert.equal((await w.call("GET", `${x.at}/orders/${id}/proof`, { as: A })).status, 403); assert.equal((await w.call("GET", `${x.at}/orders/${id}/history`, { as: A })).status, 403); assert.equal((await w.call("GET", `${x.at}/orders/${id}/history/1`, { as: A })).status, 403);
      const cmp = await w.call("POST", `${x.at}/find-file?name=a.docx&mode=compare&order=${id}`, { as: A, raw: docx(raw) }); for (let i = 0, st = cmp.status; i < 100 && st < 300; i++) { await nap(10); const g = await w.call("GET", `${x.at}/find-file/${cmp.data.id}`, { as: A }); if (g.data.status !== "reading") { assert.equal(g.status, 403, "so tệp với đơn của người khác"); break; } }
      const own = ok(await w.call("POST", `${x.at}/find`, { as: x.as("B"), body: { text: raw } })); assert.equal(seen(own)[0].mine, true); assert.equal(seen(own)[0].source_hidden, "");
    }
    // Trong danh sách đơn cũng thấy tên người phụ trách, kể cả phụ trách qua nhóm Zalo; tên nhóm vẫn che.
    w.sys.db.run(`UPDATE ${side === "dai_loan" ? "orders" : "eu_orders"} SET officer_id=NULL WHERE id=?`, x.zalo.B); const o = ok(await w.call("GET", `${x.at}/orders/${x.zalo.B}`, { as: A })).order; assert.equal(o.owner_name, w.u[x.as("B")].name); assert.doesNotMatch(JSON.stringify(o), mark("B"));
  }
  // Cán bộ một bên không dò được đơn của bên kia.
  const eu = w.sys.euOrders.byId(w.x.chau_au.zalo.B), r = ok(await w.call("POST", "/admin/find", { as: w.x.dai_loan.as("A"), body: { text: eu.raw_text } })); assert.ok(!seen(r).some(f => f.market === "chau_au")); assert.equal((await w.call("POST", "/admin/eu/find", { as: w.x.dai_loan.as("A"), body: { text: eu.raw_text } })).status, 403);
});

test("So một tệp với đơn: chỉ ra ô khác, ô trống; web không tự sửa, không lưu tệp", async t => {
  const w = await moWeb(t), o = await make(w, "dai_loan", TIN[1].text), before = JSON.stringify(w.sys.orders.byId(o.id)), r = await file(w, "ql", "/admin", "ban-moi.docx", docx(TIN[1].text.replace("5 NAM", "9 NAM") + "\nĂn ở: ký túc xá miễn phí"), `&mode=compare&order=${o.id}`), f = Object.fromEntries(r.fields.map(x => [x.k, x]));
  assert.deepEqual([f.total_slots.mine, f.total_slots.theirs, f.total_slots.state], [5, 9, "khac"]); assert.equal(f.age_min.state, "giong"); assert.equal(f.housing_text.state, "moi"); assert.ok(r.score >= 80); assert.equal(JSON.stringify(w.sys.orders.byId(o.id)), before); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM tw_files").n, 0); assert.ok(!r.fields.some(x => ["source_name", "officer_id", "code"].includes(x.k)));
});

/** Mọi tệp trong thư mục dữ liệu và mọi bảng, để soi xem có dấu vết của hồ sơ không. */
function traces(w, words) {
  const out = [], walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { const b = fs.readFileSync(f); for (const x of words) if (b.includes(Buffer.from(x))) out.push(`${e.name}: ${x}`); } } }; w.sys.db.run("PRAGMA wal_checkpoint(TRUNCATE)"); walk(w.dir); return out;
}
test("Khớp hồ sơ ứng viên: ra đơn hợp, và hồ sơ không để lại dấu vết trên đĩa, trong dữ liệu, nhật ký", async t => {
  const w = await moWeb(t), hop = await make(w, "dai_loan", TIN[1].text), nu = await make(w, "dai_loan", later(TIN[3].text)), CV = "SƠ YẾU LÝ LỊCH\nHọ và tên: Trần Mẫu Riêng\nNgày sinh: 12/05/1998\nGiới tính: Nam\nChiều cao: 170 cm\nCân nặng: 62 kg\nĐiện thoại: 0900000123\nKinh nghiệm: 3 năm vận hành máy CNC";
  for (const [name, raw] of [["ho-so-rieng.docx", docx(CV)], ["ho-so-rieng.png", anh(CV)]]) {
    const r = await file(w, "cb", "/admin", name, raw, "&mode=cv"), p = r.profile; assert.equal(p.gender, "Nam"); assert.equal(p.height, 170); assert.equal(p.weight, 62); assert.ok(p.age >= 28); assert.ok(!JSON.stringify(r).includes("Riêng"), "trả cả tên ứng viên"); assert.ok(!JSON.stringify(r).includes("0900000123")); assert.equal((await w.call("GET", `/admin/find-file/${r.id}`, { as: "cb" })).status, 404, "đọc xong phải bỏ ngay");
    const m = ok(await w.call("POST", "/admin/match", { as: "cb", body: { ...p, age: 30, work: "vận hành máy CNC" } })); assert.equal(m.fit[0].id, hop.id); assert.ok(!m.fit.some(x => x.id === nu.id), "đơn chỉ nhận nữ"); assert.ok(m.fit[0].owner_name !== undefined);
  }
  assert.deepEqual(traces(w, ["Trần Mẫu Riêng", "0900000123", "ho-so-rieng", "12/05/1998"]), []); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM audit_logs WHERE action='Đọc hồ sơ ứng viên để tìm đơn hợp'").n, 2); assert.equal((await w.call("POST", "/admin/match", { as: "cb", body: {} })).status, 400);
  // Ảnh khách dán cũng vậy.
  await pic(w, anh("Tin riêng DAUVETKHACH tuyển 5 nam vận hành máy CNC lương cơ bản 31.500 tuổi 20-40")); assert.deepEqual(traces(w, ["DAUVETKHACH"]), []);
});

test("Trợ lý: khách dán cả tin thì ra đúng đơn, hỏi bình thường thì trả lời như cũ", async t => {
  const w = await moWeb(t), o = await make(w, "dai_loan", TIN[1].text), eu = await make(w, "chau_au", later(TIN[13].text)); ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { eu_enabled: true } })); const say = (message, market = "dai_loan") => w.call("POST", "/agent", { body: { message, market, persona: "lao_dong" } }).then(ok);
  let r = await say(TIN[1].text); assert.equal(r.items[0].order.id, o.id); assert.equal(r.context.focus_id, o.id); assert.ok(!JSON.stringify(r).includes(w.sys.orders.byId(o.id).code));
  r = await say(later(TIN[13].text)); assert.equal(r.market, "chau_au"); assert.equal(r.items[0].order.id, eu.id); assert.deepEqual(r.orders, [], "đơn của tab kia không lẫn vào danh sách đơn của tab này"); assert.equal(r.context.focus_id, null);
  for (const q of ["Em 28 tuổi, cao 1m65, nặng 55 kg, muốn tìm đơn công xưởng ở Đài Trung lương cao thì có đơn nào hợp không ạ?", "Chi phí đi Đài Loan hết bao nhiêu?"]) assert.equal((await say(q)).items, undefined, q);
});

test("Web chính không có phần tìm bằng tin, ảnh", async t => {
  const os = require("os"), { createSystem } = require("../server/system"), { createApp } = require("../server/app"), { loadConfig } = require("../server/config"), { FakeZalo } = require("./zalo-gia"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-chinh-"));
  const sys = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} }), server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r)); t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  assert.equal(sys.finder, null); for (const u of ["/public/find", "/public/find-pic", "/public/offsite/files"]) assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api${u}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 404, u);
  const page = fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8"); assert.ok(!page.includes("dan-don.js"));
});
