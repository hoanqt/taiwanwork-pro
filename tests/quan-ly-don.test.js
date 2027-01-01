/** Quản lý đơn trong trang quản trị, cả hai bên: nạp đơn Đài Loan từ tệp và tin dán, phí nội bộ, lọc chỗ còn thiếu, sửa nhiều đơn, nguồn đơn. Mọi tên, số đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { unfold } = require("../server/order-intake");
const { FakeZalo, msg } = require("./zalo-gia");
const { docx, anh, ocr } = require("./tep-mau");

const PASS = "mat-ma-thu-8642";
const DON = (o = {}) => `Công ty: ${o.boss || "Xưởng Thử Nghiệm"}\nCông việc: ${o.job || "đứng máy CNC"}\nĐịa điểm: ${o.at || "Đài Trung"}\nSố lượng: ${o.n || "3 nam"}\nĐộ tuổi: 20-40\nLương cơ bản: ${o.pay || "30.900"}\nPhí: ${o.fee || "49 + pp"}\nLiên hệ: 0900000123`;
const AU = { title: "Trồng rau nhà kính", country: "Hy Lạp", industry: "Nông nghiệp", total_slots: 4, salary_min: 920, employer: "Papadopoulos Nikos" };
const HO_CHIEU = "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nHỘ CHIẾU / PASSPORT\nSố hộ chiếu: X0000000\nHọ và tên: NGUYỄN VĂN THỬ\nNgày sinh: 01/01/1990\nQuốc tịch: VIỆT NAM";

async function boot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-ql-")), errors = [], zalo = new FakeZalo();
  const sys = createSystem({ ...loadConfig({ WEB: "hai-ben" }), dataDir: dir }, { adapter: zalo, model: null, ocr, env: {}, log: (...a) => errors.push(a.map(String).join(" ")), zaloOptions: { pageDelayMs: 0, retryMs: [20] } });
  const server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  const w = { sys, dir, zalo, tk: {}, u: {} };
  w.call = async (method, url, { as, body, raw } = {}) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/hai-ben/api${url}`, { method, headers: { ...(as ? { authorization: `Bearer ${w.tk[as]}` } : {}), ...(raw ? { "content-type": "application/octet-stream" } : body ? { "content-type": "application/json" } : {}) }, body: raw || (body ? JSON.stringify(body) : undefined) }), type = r.headers.get("content-type") || "";
    return { status: r.status, headers: r.headers, data: type.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  w.tk.sa = (await w.call("POST", "/auth/setup", { body: { code: sys.setup.code, name: "Giám Đốc Thử", phone: "0900000001", password: PASS } })).data.token;
  for (const [key, name, phone, role, market] of [["ql", "Quản Lý Đài", "0900000012", "manager", "dai_loan"], ["cb", "Cán Bộ Đài", "0900000011", "recruiter", "dai_loan"], ["xem", "Người Xem", "0900000013", "viewer", "dai_loan"], ["au", "Cán Bộ Âu", "0900000021", "recruiter", "chau_au"], ["auQL", "Quản Lý Âu", "0900000022", "manager", "chau_au"]]) {
    w.u[key] = (await w.call("POST", "/admin/users", { as: "sa", body: { name, phone, role, market, password: PASS } })).data.user; w.tk[key] = (await w.call("POST", "/auth/login", { body: { phone, password: PASS } })).data.token; await w.call("POST", "/auth/password", { as: key, body: { current: PASS, next: `${PASS}x` } });
  }
  w.send = (as, name, raw, q = "") => w.call("POST", `/admin/files?name=${encodeURIComponent(name)}${q}`, { as, raw });
  w.wait = async ids => { for (let i = 0; i < 400; i++) { const r = (await w.call("GET", `/admin/files?ids=${ids}`, { as: "ql" })).data; if (r.files.every(f => !["waiting", "reading"].includes(f.status))) return r.files; await new Promise(x => setTimeout(x, 25)); } throw new Error("đọc tệp quá lâu"); };
  w.orders = async (q = "", base = "/admin", as = base === "/admin" ? "ql" : "auQL") => (await w.call("GET", `${base}/orders?size=100${q}`, { as })).data;
  t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); assert.deepEqual(errors, []); });
  return w;
}

test("Nạp đơn Đài Loan từ tệp: luôn chờ duyệt, giữ tin gốc và tệp gốc, nhận nguồn và người phụ trách chọn lúc nạp", async t => {
  const w = await boot(t); await w.call("PATCH", "/admin/settings", { as: "sa", body: { auto_publish: true } });
  const up = await w.send("cb", "don-dai-loan.docx", docx(DON()), `&source_name=${encodeURIComponent("Đối tác Thử")}&source_officer=${encodeURIComponent("Chị Mẫu 0900000124")}&officer_id=${w.u.ql.id}`); assert.equal(up.status, 202); const [f] = await w.wait(up.data.file.id);
  assert.deepEqual([f.status, f.items.length, f.items[0].result, f.items[0].order.status], ["done", 1, "pending", "pending"], "đang bật tự đăng thì đơn từ tệp vẫn chờ người duyệt"); const id = f.items[0].order_id, o = (await w.call("GET", `/admin/orders/${id}`, { as: "xem" })).data.order;
  assert.deepEqual([o.company_name, o.total_slots, o.officer_id, o.officer_name, o.origin.source_name, o.origin.poster, o.origin.importer, o.origin.how, o.files.map(x => x.name)], ["Xưởng Thử Nghiệm", 3, w.u.ql.id, "Quản Lý Đài", "Đối tác Thử", "Chị Mẫu 0900000124", "Cán Bộ Đài", "file", ["don-dai-loan.docx"]]); assert.match(o.raw_text, /Liên hệ: 0900000123/);
  const c = await w.call("GET", `/admin/files/${f.id}/content`, { as: "xem" }); assert.ok(c.data.equals(docx(DON()))); assert.match(c.headers.get("content-disposition"), /^attachment/); assert.equal((await w.call("GET", `/admin/files/${f.id}/content`, { as: "au" })).status, 404, "người bên kia: như không có"); assert.equal((await w.call("GET", `/admin/files/${f.id}/content`)).status, 401);
  assert.equal((await w.send("xem", "x.docx", docx(DON()))).status, 403); assert.equal((await w.send("cb", "lai.docx", docx(DON()))).data.again, true); assert.equal((await w.send("cb", "x.docx", docx(DON({ boss: "Xưởng Khác" })), `&officer_id=${w.u.au.id}`)).status, 400, "không giao được cho cán bộ bên kia");
  // Danh sách không kèm tin gốc. Ảnh cùng nội dung chỉ về đơn đã có; không chọn người phụ trách thì người nạp nhận đơn.
  assert.doesNotMatch(JSON.stringify(await w.orders()), /raw_text/); const [g] = await w.wait((await w.send("cb", "anh.png", anh(DON()))).data.file.id); assert.deepEqual([g.ocr, g.items[0].result, g.items[0].order_id], [true, "duplicate", id]);
  const [h] = await w.wait((await w.send("cb", "anh2.png", anh(DON({ boss: "Xưởng Mẫu Hai", job: "đóng gói hộp giấy", at: "Cao Hùng", n: "5 nữ" })))).data.file.id), b = h.items[0].order; assert.deepEqual([b.officer_id, b.county, b.gender, b.status], [w.u.cb.id, "TP. Cao Hùng", "Nữ", "pending"]); assert.ok(b.pending_reasons.some(x => /so lại số với ảnh/.test(x)));
  // Giấy tờ cá nhân xóa ngay; tệp không có đơn báo rõ.
  const dir = path.join(w.dir, "tep-dai-loan"), kept = () => fs.readdirSync(dir).filter(f => !f.includes(".khach-")).sort(), before = kept(), [p] = await w.wait((await w.send("cb", "ho-chieu.png", anh(HO_CHIEU))).data.file.id); assert.deepEqual([p.status, p.on_disk], ["none", false]); assert.deepEqual(kept(), before, "bản ảnh cho khách của đơn khác làm ở luồng phụ nên không tính"); assert.ok(!fs.readdirSync(dir).some(f => f.startsWith(`${p.id}.`)));
  const [n] = await w.wait((await w.send("cb", "canh.png", anh("Chúc mừng năm mới cả nhà"))).data.file.id); assert.match(n.note, /Không thấy đơn hàng/); assert.equal((await w.call("DELETE", `/admin/files/${n.id}`, { as: "cb" })).status, 403); assert.equal((await w.call("DELETE", `/admin/files/${n.id}`, { as: "ql" })).status, 200);
  assert.equal((await w.call("POST", `/admin/orders/${id}/publish`, { as: "ql" })).status, 200); assert.doesNotMatch(JSON.stringify([(await w.call("GET", "/public/orders")).data, (await w.call("GET", "/public/orders", { as: "ql" })).data]), /fee_internal|49 \+ pp|Đối tác Thử|Chị Mẫu|raw_text|intake/);
});

test("Dán tin và bảng nhiều cột: tách từng đơn, tạo luôn đơn chờ duyệt, tin cũ thì chỉ về đơn đã có", async t => {
  const w = await boot(t), paste = (text, extra = {}) => w.call("POST", "/admin/intake/paste", { as: "cb", body: { text, ...extra } });
  const r = await paste(DON(), { officer_id: "", source_name: "Nhóm bạn hàng" }); assert.equal(r.status, 201); assert.equal(r.data.items[0].result, "pending"); assert.deepEqual([r.data.items[0].order.officer_id, r.data.items[0].order.origin.source_name, r.data.items[0].order.origin.how], [null, "Nhóm bạn hàng", "paste"]);
  assert.equal((await paste(DON())).data.items[0].result, "duplicate"); assert.equal((await paste("Chào anh chị, mai mình họp nhé các bạn")).status, 422); assert.equal((await paste("ngắn")).status, 400); assert.equal((await paste(HO_CHIEU)).status, 422);
  const u = unfold("DANH SÁCH ĐƠN\nSTT\tCông ty\tCông việc\tSố lượng\tLương cơ bản\tĐịa điểm\n1\tXưởng Một\tđứng máy ép nhựa\t2 nam\t31.000\tĐào Viên\n2\tXưởng Hai\tmay túi vải\t4 nữ\t31.500\tChương Hóa\nGhi chú\tbao ăn ở");
  assert.deepEqual(u.rows.map(x => x.split("\n")[0]), ["Công ty: Xưởng Một", "Công ty: Xưởng Hai"]); assert.match(u.text, /Ghi chú: bao ăn ở/);
  const [f] = await w.wait((await w.send("cb", "bang.docx", docx("STT\tCông ty\tCông việc\tSố lượng\tLương cơ bản\tĐịa điểm\n1\tXưởng Một\tđứng máy ép nhựa\t2 nam\t31.000\tĐào Viên\n2\tXưởng Hai\tmay túi vải\t4 nữ\t31.500\tChương Hóa"))).data.file.id);
  assert.deepEqual(f.items.map(i => [i.order.company_name, i.order.total_slots, i.order.base_salary_ntd, i.order.county]), [["Xưởng Một", 2, 31000, "Đào Viên"], ["Xưởng Hai", 4, 31500, "Chương Hóa"]]);
});

test("Phí nội bộ tách riêng: đọc từ tin, cán bộ thấy, khách và trợ lý không thấy", async t => {
  const w = await boot(t); const id = (await w.call("POST", "/admin/intake/paste", { as: "cb", body: { text: DON() } })).data.items[0].order_id, get = async () => (await w.call("GET", `/admin/orders/${id}`, { as: "cb" })).data.order;
  assert.deepEqual([(await get()).fee_internal, (await get()).fee_text], ["49 + pp", ""]);
  const e = await w.call("PATCH", `/admin/orders/${id}`, { as: "ql", body: { fee_internal: "49 + pp, cò Mẫu 0900000125", fee_text: "3.500 USD" } }); assert.equal(e.status, 200); assert.match(e.data.order.fee_internal, /0900000125/, "ô nội bộ giữ nguyên số điện thoại"); await w.call("POST", `/admin/orders/${id}/publish`, { as: "ql" });
  const pub = JSON.stringify((await w.call("GET", `/public/orders/${id}`)).data); assert.match(pub, /3\.500 USD/); assert.doesNotMatch(pub, /cò Mẫu|49 \+ pp/);
  for (const as of [undefined, "ql"]) assert.doesNotMatch(JSON.stringify((await w.call("POST", "/agent", { as, body: { message: "chi phí đi bao nhiêu", persona: "ctv", context: { focus_id: id } } })).data), /cò Mẫu|49 \+ pp/);
  const eu = (await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...AU, fee_internal: "Phí đối tác Kín 77", source_name: "Đối tác Kín", source_officer: "Anh Kín", publish: true } })).data.order; assert.deepEqual([eu.fee_internal, eu.origin.source_name, eu.origin.poster], ["Phí đối tác Kín 77", "Đối tác Kín", "Anh Kín"]);
  for (const x of [w.call("GET", "/public/eu/orders", { as: "au" }), w.call("GET", `/admin/eu/orders/${eu.id}/ctv`, { as: "au" }), w.call("POST", "/agent", { body: { market: "chau_au", persona: "ctv", message: "chi phí bao nhiêu", context: { focus_id: eu.id } } })]) assert.doesNotMatch(JSON.stringify((await x).data), /Kín/);
  // Phí, hoa hồng ghi trong tin châu Âu vào thẳng ô phí nội bộ.
  const read = (await w.call("POST", "/admin/eu/intake/paste", { as: "au", body: { text: "ĐƠN HÀNG BA LAN - Chế biến thịt gà\nTuyển 15 nam, 22-45 tuổi\nLương: 5.200 PLN/tháng\nNơi làm việc: Poznan\nPhí xuất cảnh: 150 triệu" } })).data.items[0].order; assert.match(read.fee_internal, /150 triệu/); assert.equal(read.fee_text, "");
});

test("Lọc đơn còn thiếu gì, theo người phụ trách; sửa nhiều đơn một lúc theo đúng quyền", async t => {
  const w = await boot(t), add = async (o, extra = {}) => (await w.call("POST", "/admin/intake/paste", { as: "ql", body: { text: DON(o), officer_id: "", ...extra } })).data.items[0].order_id;
  const a = await add({ fee: "chưa rõ" }), b = await add({ boss: "Xưởng Mẫu Hai", job: "đóng gói hộp giấy", at: "Cao Hùng", n: "5 nữ" }), c = await add({ boss: "Trang trại Ba", job: "trồng rau", at: "Vân Lâm", n: "2 nam" }, { officer_id: w.u.cb.id });
  await w.call("PATCH", `/admin/orders/${a}`, { as: "ql", body: { fee_text: "" } });
  let r = await w.orders("&status=pending"); assert.equal(r.total, 3); assert.deepEqual([r.gaps.officer, r.gaps.fee, r.gaps.supplier], [2, 1, 3]); assert.deepEqual(r.ids, r.orders.map(o => o.id)); assert.deepEqual((await w.orders("&gap=fee")).ids, [a]); assert.deepEqual((await w.orders(`&officer=${w.u.cb.id}`)).ids, [c]); assert.deepEqual((await w.orders("&officer=none")).ids.sort(), [a, b].sort());
  const edit = (as, ids, patch, base = "/admin") => w.call("POST", `${base}/orders/bulk-edit`, { as, body: { ids, patch } });
  assert.deepEqual((await edit("ql", [a, b], { officer_id: w.u.cb.id, supplier: "company", fee_internal: "45 triệu" })).data, { ok: 2, failed: [] }); r = await w.orders("&status=pending"); assert.deepEqual([r.gaps.officer, r.gaps.fee, r.gaps.supplier], [0, 0, 1]); assert.ok(r.orders.filter(o => o.id !== c).every(o => o.officer_name === "Cán Bộ Đài" && o.fee_internal === "45 triệu"));
  assert.equal((await edit("ql", [a], { title: "Đổi tên", status: "published" })).status, 400, "chỉ sửa được các ô chung"); assert.equal((await edit("ql", [], { fee_text: "x" })).status, 400); assert.equal((await edit("xem", [a], { fee_text: "x" })).status, 403); assert.equal((await edit("au", [a], { fee_text: "x" })).status, 404, "đơn của người khác ở bên kia: như không có"); assert.equal((await edit("ql", [a], { officer_id: w.u.au.id })).data.failed.length, 1);
  // Nhân viên không sửa được đơn đang đăng của người khác; đơn nào không được thì báo lý do.
  await w.call("POST", `/admin/orders/${b}/publish`, { as: "ql" }); await w.call("PATCH", `/admin/orders/${b}`, { as: "ql", body: { officer_id: w.u.ql.id } }); const some = (await edit("cb", [a, b], { fee_internal: "46 triệu" })).data; assert.equal(some.ok, 1); assert.match(some.failed[0].reason, /không được sửa đơn đã đăng/);
  // Bên Châu Âu làm được đúng như vậy.
  const e = []; for (const employer of ["Papadopoulos Nikos", "Georgiou Maria"]) e.push((await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...AU, employer } })).data.order.id); assert.deepEqual((await edit("auQL", e, { officer_id: w.u.au.id, fee_internal: "2.000 EUR", supplier: "other" }, "/admin/eu")).data, { ok: 2, failed: [] });
  const list = await w.orders("&status=pending", "/admin/eu"); assert.deepEqual([list.gaps.officer, list.gaps.fee, list.gaps.supplier], [0, 0, 0]); const bulk = (as, ids) => w.call("POST", "/admin/eu/orders/bulk", { as, body: { ids, action: "publish" } }), la = (await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...AU, employer: "Nikolaou Petros", country: "Síp" } })).data.order.id;
  assert.equal((await bulk("xem", e)).status, 403); assert.deepEqual((await bulk("au", [e[0], la])).data.ok, 1, "nhân viên tự đăng được đơn mình phụ trách, không đăng được đơn chưa giao cho mình"); assert.equal((await bulk("auQL", [e[1]])).data.ok, 1);
  assert.equal((await edit("ql", e, { fee_internal: "x" }, "/admin/eu")).status, 404, "quản lý bên này sang bên kia cũng chỉ sửa được đơn của mình");
});

test("Nguồn đơn bên Châu Âu: nhóm Zalo, người đăng, người lấy về; bên Đài Loan không xem được", async t => {
  const w = await boot(t); w.zalo.joined = [{ id: "g2", name: "Nhóm Âu Thử", member_count: 5 }]; await w.call("POST", "/admin/zalo/qr", { as: "sa" }); for (let i = 0; i < 100 && !w.sys.zalo.connected; i++) await new Promise(r => setTimeout(r, 10));
  await w.call("POST", "/admin/eu/groups", { as: "auQL", body: { ids: ["g2"], officer_id: w.u.au.id } }); w.zalo.messages = [msg("g2", "ĐƠN HÀNG BA LAN - Chế biến thịt gà\nTuyển 15 nam, 22-45 tuổi\nLương: 5.200 PLN/tháng\nNơi làm việc: Poznan", 5)]; await w.call("POST", "/admin/eu/scans", { as: "au", body: {} }); await w.sys.euIntake.promise;
  await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...AU, source_name: "Đối tác Sao Mẫu", source_officer: "Chị Nguồn" } });
  const by = async v => (await w.call("GET", `/admin/eu/sources?by=${v}`, { as: "au" })).data.rows, g = await by("group"); assert.deepEqual(g.map(r => [r.name, r.total, !!r.zalo]).sort(), [["Nhóm Âu Thử", 1, true], ["Đối tác Sao Mẫu", 1, false]]); assert.equal(g.find(r => r.zalo).officer_id, w.u.au.id);
  assert.deepEqual((await by("poster")).map(r => r.name).sort(), ["Chị Nguồn", "Chị Đầu Mối"]); assert.deepEqual((await by("importer")).map(r => r.name).sort(), ["Cán Bộ Âu", "Quản Lý Âu"]);
  assert.deepEqual((await w.orders("&source=g:g2", "/admin/eu")).orders.map(o => o.origin.source_name), ["Nhóm Âu Thử"]); assert.equal((await w.orders(`&q=${encodeURIComponent("sao mau")}`, "/admin/eu")).total, 1);
  const same = (await w.call("POST", "/admin/eu/orders", { as: "auQL", body: { ...AU, employer: "Georgiou Maria", source_name: "nhóm âu thử" } })).data.order; assert.equal(same.origin.source_key, "g:g2", "nhập tay mà ghi đúng tên nhóm thì tính chung vào nhóm đó"); assert.equal((await by("group")).find(r => r.zalo).total, 2);
  assert.equal((await w.call("GET", "/admin/eu/sources", { as: "ql" })).status, 403); assert.doesNotMatch(JSON.stringify((await w.call("GET", "/admin/meta", { as: "ql" })).data), /Sao Mẫu|Chị Nguồn/); assert.match(JSON.stringify((await w.call("GET", "/admin/meta", { as: "au" })).data.eu_order_sources), /Sao Mẫu/);
});

test("Màn hình sửa đơn: ô nào cũng là ô máy chủ nhận, không ô nào của máy chủ bị bỏ quên", async () => {
  const read = f => fs.readFileSync(path.join(__dirname, "../public-hai-ben", f), "utf8"), box = { window: {} }; for (const f of ["don-dai-loan.js", "quan-ly-au.js"]) require("vm").runInNewContext(read(f), box);
  const cfg = {}, meta = { info_gaps: require("../server/order-standard").INFO_GAPS }, T = { api: async () => ({ plans: [] }), may: () => true, visiting: () => false, mine: () => null, esc: String, opt: String, nf: String, meta: () => ({ ...meta, regions: { "Miền Bắc": ["Đào Viên"] }, industries: ["Công xưởng"], required_choices: { region: "Khu vực", total_slots: "Số lượng" }, eu: { COUNTRIES: ["Hy Lạp", "Nhật Bản"], EUROPE: ["Hy Lạp"], OTHERS: ["Nhật Bản"], INDUSTRIES: ["Nông nghiệp"], CURRENCIES: ["EUR"], MONEY_NAMES: { EUR: "euro" }, MONEY_OF: { "Hy Lạp": "EUR" } } }), DON: { add: c => { cfg[c.side] = c; } } };
  box.window.TWDonDaiLoan(T, T.DON); box.window.TWQuanLyAu(T);
  const SHARED = ["source_name", "source_officer", "officer_id", "supplier", "fee_internal", "fee_text"], seen = c => { const list = [...SHARED], one = n => list.push(n) && "", K = { t: one, num: one, date: one, area: one, sel: one, seg: one, tri: one, check: one, pair: (_l, a, b) => one(a) + one(b) }, o = { salary_assumed: 1 }; if (c.manage) c.manage(o, K, {}); c.parts(o, K, {}); assert.equal(new Set(list).size, list.length, "không ô nào hiện hai lần"); return list; };
  const server = { dai_loan: require("../server/orders").FIELDS.filter(k => k !== "overtime_hours"), chau_au: require("../server/europe/orders").FIELDS };
  assert.deepEqual(seen(cfg.dai_loan).flatMap(k => (k === "place" ? ["region", "county"] : [k])).sort(), [...server.dai_loan].sort()); assert.deepEqual(seen(cfg.chau_au).sort(), [...server.chau_au].sort());
  delete meta.info_gaps; assert.ok(!seen(cfg.dai_loan).includes("health_text"), "web chính không có ô Sức khỏe"); meta.info_gaps = {};
  for (const [side, c] of Object.entries(cfg)) for (const k of [...c.keep, ...c.nulls, ...c.tris, ...Object.keys(c.names)]) assert.ok(server[side].includes(k), `${side}: ${k}`);
  const place = v => ({ ...cfg.dai_loan.read({ place: v }) }); assert.deepEqual([place("Đào Viên"), place("r:Miền Bắc"), place("")], [{ county: "Đào Viên", region: null }, { county: null, region: "Miền Bắc" }, { county: null, region: null }]); assert.deepEqual({ ...cfg.dai_loan.read({ title: "A" }) }, { title: "A" }, "ô bị khóa thì không gửi");
  assert.equal(cfg.chau_au.read({ docs_text: "Hộ chiếu\n\n Ảnh thẻ " }).docs_text, "Hộ chiếu; Ảnh thẻ");
  const gaps = /gaps: \{([^}]*)\}/.exec(read("admin.js"))[1]; assert.deepEqual([...gaps.matchAll(/(\w+):/g)].map(m => m[1]), Object.keys(require("../server/order-list").GAPS));
});
