/** Ảnh chụp từ tin chữ của đơn Đài Loan, chỉ web hai tab: dọn mã, số thứ tự, phí, số điện thoại; đính vào đơn; khách và cán bộ xem được. Tên, số đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { PNG } = require("pngjs");
const { cleanTin, leftCode, leftFee, manyOrders } = require("../server/tin-clean");
const { draw } = require("../server/text-draw");
const { parseOrder } = require("../server/parser");
const { flagsOf } = require("../server/europe/guest-files");
const { msg } = require("./zalo-gia");
const { moWeb } = require("./mo-web");
const TIN = require("./mau-don").TIN.filter(x => x.side === "dai_loan");

const SAU = { phones: [], links: [], names: [], codes: true };
/** Cùng một số đặt thử, viết cách, chấm, gạch. */
const SO = ["", " ", ".", "-"].map(x => ["0900", "000", "123"].join(x));
const clean = (t, code) => cleanTin(t, { code });

test("Dọn tin: bỏ mã, số thứ tự, phí, số điện thoại; không đụng tới chữ và số khác", () => {
  const rows = [
    ["MS 8201\nCông ty: Xưởng Mẫu\nLương: 30.900", "Công ty: Xưởng Mẫu\nLương: 30.900"],
    ["Đơn 12: Tuyển 5 nam P49", "Tuyển 5 nam"], ["Tuyển 5 nam p 45 đi Đài Trung", "Tuyển 5 nam đi Đài Trung"], ["Tuyển 5 nam (P + 45)", "Tuyển 5 nam"], ["Tuyển 5 nam, pp", "Tuyển 5 nam"],
    ["Tuyển 3 nữ 49 + pp", "Tuyển 3 nữ"], ["Tuyển 3 nữ 42+500 cọc", "Tuyển 3 nữ"], ["Tuyển 3 nữ 45pp", "Tuyển 3 nữ"], ["Tuyển 3 nữ\n49p", "Tuyển 3 nữ"],
    ["ms: HN-77 Xưởng giày", "Xưởng giày"], ["TW45 Xưởng giày", "Xưởng giày"], ["Mã đơn: TW-00123\nXưởng giày", "Xưởng giày"], ["Mã số A12, tuyển 2 nam", "tuyển 2 nam"], ["STT 3\n#7 Xưởng giày", "Xưởng giày"], ["Đơn hàng số 5 - Đài Bắc", "Đài Bắc"], ["Tuyển 4 nam đi TW", "Tuyển 4 nam đi Đài Loan"],
    ["1. Xưởng giày\nTuyển 2 nam", "Xưởng giày\nTuyển 2 nam"], ["1. Trộn keo\n2. Cắt tấm", "1. Trộn keo\n2. Cắt tấm"],
    ["Lương: 30.900. Phí: 5.200 USD, đã gồm vé máy bay\nTăng ca: 2h", "Lương: 30.900.\nTăng ca: 2h"], ["Lương 31.500, tăng ca nhiều, phí 5200$, cọc 500, bay nhanh", "Lương 31.500, tăng ca nhiều, bay nhanh"],
    ["Phí\n- cọc: 1000$\n- sau thi: 2000$\nLương: 31.000", "Lương: 31.000"], ["Chi phí: trọn gói 130 triệu, đóng trước 30 triệu, sau khi có visa đóng nốt\nHợp đồng 3 năm", "Hợp đồng 3 năm"], ["Tuyển 5 nam Đài Nam 5200 usd", "Tuyển 5 nam Đài Nam"],
    ["CTV gửi form sớm, hoa hồng 200$\nLương: 31.000", "Lương: 31.000"], ["luong 30900, phi 5200 usd\ntuyen 5 nam", "luong 30900\ntuyen 5 nam"], ["Nguồn: cô Mẫu\nLương: 31.000", "Lương: 31.000"],
    ["LH: Ms Mẫu 0900000123\nLương: 31.000", "Lương: 31.000"], [`Cần 5 bạn nam, cao 1m65, gọi em Mẫu ${SO[2]}`, "Cần 5 bạn nam, cao 1m65"], [`SĐT: ${SO[3]} / +886 900 000 123\nLương: 31.000`, "Lương: 31.000"], ["Hồ sơ: zalo.me/0900000123\nLương: 31.000", "Lương: 31.000"],
    ["[ĐƠN 15] Giặt là\nTuyển 2 nữ", "Giặt là\nTuyển 2 nữ"], ["Mã số đơn: GD 2026-118\nTuyển 2 nữ", "Tuyển 2 nữ"], ["MSĐ: 4471\nTuyển 2 nữ", "Tuyển 2 nữ"], ["p2 300\nTuyển 2 nữ", "Tuyển 2 nữ"], ["Tuyển 2 nữ\nP5300 bao form", "Tuyển 2 nữ"], ["Tuyển 2 nữ\nphí như cũ\n+500 form đầu", "Tuyển 2 nữ"],
    ["*CÔNG TY*: Xưởng bánh\n*Phí dịch vụ*: 5.600$ (cọc 1000$ + 4.600$ sau visa)\nAi có lao động ib em nhé, hh cao", "CÔNG TY: Xưởng bánh"], ["Tuyển 2 nữ\ntiền phí visa: 2tr4", "Tuyển 2 nữ"], ["Tuyển 2 nữ\nChi phí: nộp 2 đợt\n- Đợt 1: 1.500$\n- Đợt 2: 3.800$\nHạn form: 8/1", "Tuyển 2 nữ\nHạn form: 8/1"], ["Hỗ trợ phí 500$\nTuyển 2 nữ", "Tuyển 2 nữ"],
    // Các kiểu viết gặp trong tin thật.
    ["ko thu quá 55\nNông trại Mẫu", "Nông trại Mẫu"], ["Ghi chú: Tuyển form + pv line 5.0", "Ghi chú: Tuyển form + pv line"], ["Phỏng vấn trực tiếp với nhà máy 5.8", "Phỏng vấn trực tiếp với nhà máy"], ["Tuyển 2 nam\n1,5", "Tuyển 2 nam"], ["Tuyển 2 nam\n1tr", "Tuyển 2 nam"], ["Tuyển 2 nam\n1tr5", "Tuyển 2 nam"], ["2 nam + 2 nữ nuôi gà\nNAM: 53\nNỮ: 55", "2 nam + 2 nữ nuôi gà"], ["Đại Liêu - Cao Hùng: 5 cọc", "Đại Liêu - Cao Hùng"], ["💰5.2\nTuyển 2 nam", "Tuyển 2 nam"], ["💵 5200$ trọn gói\nTuyển 2 nam", "Tuyển 2 nam"],
    ["Mã mới 0056\nXưởng Mẫu", "Xưởng Mẫu"], ["Mã nữ 0055\nXưởng Mẫu", "Xưởng Mẫu"], ["M0055\nXưởng Mẫu", "Xưởng Mẫu"], ["Tuyển hộ lý (6t - 0036)", "Tuyển hộ lý (6t)"], ["Tuyển 2 nam ps.47", "Tuyển 2 nam"], ["4. - TRANG TRẠI NUÔI GÀ MẪU B374\nTuyển 2 nam", "TRANG TRẠI NUÔI GÀ MẪU\nTuyển 2 nam"],
    ["Lương 4-5 vạn\n53) Công ty Mẫu", "Lương 4-5 vạn\nCông ty Mẫu"], ["52 Nhà máy Mẫu\nTuyển 2 nam", "Nhà máy Mẫu\nTuyển 2 nam"], ["Website: https://a.vn/b\nTuyển 2 nam", "Tuyển 2 nam"], ["Trang web cty\n---Mọi người xem bảng việc ở link dưới đây\nTuyển 2 nam", "Tuyển 2 nam"], ["Xưởng Mẫu @All   tuyển gấp", "Xưởng Mẫu tuyển gấp"]
  ];
  for (const [from, want] of rows) { const got = clean(from, "TW-00123"); assert.equal(got, want, from); assert.ok(!leftCode(got) && !leftFee(got), from); }
  // Những câu này phải còn nguyên từng chữ.
  for (const t of ["Công việc: đóng gói, lắp ráp, ép nhựa PP", "Chi phí ăn ở: 3000 đài tệ, ăn 3 bữa", "Hỗ trợ 100% phí đào tạo tiếng", "phí ktx 1500/th", "Cách ga 30p đi xe, nghỉ trưa 60p", "Đơn 10 nam, 5 nữ", "Lương cơ bản: 30.900 TWD + phụ cấp 2000 + chuyên cần 1000", "Thu nhập 40-45 triệu, thưởng 500$", "Ăn ở: 2.500 đài tệ, chi phí ăn ở trừ vào lương", "Miễn phí chỗ ở, phụ phí điện nước chia đều", "Giờ làm: 8h-17h, tăng ca 46-80h/tháng", "Độ tuổi: 20-35, cao 1m60, nặng 50kg", "Phỏng vấn qua Zalo ngày 18/01/2027", "Thị lực 10/10, không mù màu", "公司名稱 Công ty: 曉星, 台中市大雅區", "Hợp đồng: 3 năm", "Ống phi 60, cá phi lê", "Thi ngày 5.1", "Hạn form 5.2", "pv 5.1", "Nhà máy MẪU dùng thép Q235, máy B374", "CAO M165 trở lên", "ko thu ký túc xá", "khoan 5 cọc nhồi", "Nhiệt độ trung bình\n35 độ.", "Lương:\n30.900", "Số lượng:\n5", "3 xưởng sản xuất", "Số lượng:\nNam: 40\nNữ: 30", "Tuyển 2 nam\nNam: cao 1m65", "Giờ làm 00:30-08:00", "1. Nhà máy MẪU MỘT\n2. Nhà máy MẪU HAI"]) assert.equal(clean(t), t);
  // Tin một dòng nhiều mục thì mỗi mục một dòng.
  assert.equal(clean(`✅ Công ty: 曉星 • Phí: 4800 USD • Số lượng: 7 nam • SĐT ${SO[1]} Mẫu`), "• Công ty: 曉星\n• Số lượng: 7 nam");
});

test("Tin dán hai lần thì chụp một lần; tin rao nhiều đơn thì nhận ra", () => {
  const A = "Nhà máy MẪU\nĐịa chỉ: Đài Nam\nCông việc: tiện CNC\nTuyển 2 nam\nTuổi: 20-35\nLương cơ bản: 30.900", B = A.replace("MẪU", "KHÁC").replace("Đài Nam", "Đài Trung").replace("2 nam", "3 nữ").replace("20-35", "25-40");
  assert.equal(clean(`${A}\n\n${A}\nGửi form + pv line`), `${A}\n\nGửi form + pv line`); assert.equal(clean(`${A}\n\n${B}`), `${A}\n\n${B}`);
  for (const t of [`${A}\n\n${B}`, "2, MẪU HAI (khu AN ĐỊNH - ĐÀI NAM)- 2 NAM ĐI MỚI\n3, (51) MẪU BA (KHU AN NAM, ĐÀI NAM)- cần 1 NAM", "1... TRANG TRẠI MẪU MỘT\nnuôi gà\n2. TRANG TRẠI MẪU HAI\nnuôi vịt"]) assert.ok(manyOrders(clean(t)), t);
  for (const t of [A, "1. Nhà máy MẪU\n2. Địa chỉ An Định Đài Nam\n3. Công việc: tiện\n4. Chỗ ở: KTX khu Vĩnh Khang Đài Nam", "Tuyển:\n1. Hàn: 5 nam\n2. Tiện: 3 nam", ...TIN.map(x => x.text)]) assert.ok(!manyOrders(clean(t)), t);
});

test("Dọn xong vẫn đọc ra đúng đơn: bộ mẫu thêm mã, phí, số điện thoại vào mọi chỗ", () => {
  const KEYS = ["base_salary_ntd", "total_slots", "gender", "age_min", "age_max", "county", "deadline", "interview_date", "company_name"]; let n = 0;
  const WRAP = [t => t, t => `MS 8201\n${t}\nPhí: 5.200 USD\nLH: 0900000123`, t => `Đơn 7: ${t.split("\n")[0]} P49+pp\n${t.split("\n").slice(1).join("\n")}\n49+pp`, t => `TW-00456\n${t}\nTổng phí 4.800$, cọc 500$, còn lại đóng trước bay\nZalo ${SO[1]} (chị Mẫu)`, t => t.split("\n").map(l => `• ${l}`).join(" ") + " • Chi phí: 120 triệu • mã số 77"];
  for (const { text } of TIN) for (const w of WRAP) {
    const got = clean(w(text)), a = parseOrder(text), b = parseOrder(got), why = `${w(text)}\n→\n${got}`; n++;
    for (const k of KEYS) assert.deepEqual(b[k] ?? null, a[k] ?? null, `${k}: ${why}`);
    assert.ok(!leftCode(got) && !leftFee(got), why); assert.doesNotMatch(got, /8201|00456|5\.200|4\.800|0900|49\s*\+|120 triệu|pp(?!\p{L})/iu, why); assert.deepEqual(flagsOf(got, SAU).filter(k => k !== "faint"), [], why);
  }
  assert.equal(n, TIN.length * WRAP.length);
});

test("Vẽ ảnh: đúng khổ, đủ chữ Việt và chữ Hoa, không để chữ tràn lề", () => {
  const r = draw("Công ty: 曉星鑫椿\nYêu cầu: ằẳẵặ ỹỷỵ ĐƯỢC NGHỈ ỐM ≥ 45.000\n" + "dài ".repeat(60) + "x".repeat(200)), p = PNG.sync.read(r.data); assert.deepEqual([p.width, p.height], [r.w, r.h]); assert.deepEqual(r.missed, []);
  let dark = 0, edge = 0; for (let y = 120; y < p.height; y++) for (let x = 0; x < p.width; x++) { const v = p.data[(y * p.width + x) * 4]; if (v < 120) { dark++; if (x < 50 || x > p.width - 45) edge++; } } assert.ok(dark > 5000); assert.equal(edge, 0);
  assert.deepEqual(draw("Lương ก 30.900").missed, ["ก"]); assert.ok(r.data.length < 200e3);
});

const DON = (o = {}) => `MS 8201\nCông ty: ${o.boss || "Xưởng Thử Nghiệm"}\nCông việc: ${o.job || "đứng máy ép nhựa, đóng gói, kiểm hàng"}\nĐịa điểm: ${o.at || "Đài Trung"}\nSố lượng: 3 nam\nĐộ tuổi: 20-40\nLương cơ bản: ${o.pay || "30.900"}${o.more ?? "\nPhí: 5.200 USD\n49+pp\nLH: 0900000123"}`;
const ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };

test("Đơn từ nhóm Zalo và tin dán: tự có ảnh, khách và cán bộ xem được; sửa đơn thì giữ ảnh lại; ẩn rồi thì ở yên", async t => {
  const w = await moWeb(t), pics = w.sys.textPics, S = { as: "ql" }; w.zalo.joined = [{ id: "A", name: "Nhóm Đài Một", member_count: 5 }]; await w.login(); ok(await w.call("POST", "/admin/groups", { ...S, body: { ids: ["A"] } })); ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { auto_publish: true } }));
  w.zalo.messages.push(msg("A", DON(), 1)); ok(await w.call("POST", "/admin/scans", { ...S, body: {} })); await w.sys.scanner.promise;
  const dan = ok(await w.call("POST", "/admin/intake/paste", { ...S, body: { text: DON({ boss: "Xưởng Dán Tay", job: "may công nghiệp, cắt chỉ", at: "Chương Hóa", pay: "31.000" }) } })).items[0].order_id;
  assert.equal(await pics.sweep(), 2); assert.equal(await pics.sweep(), 0, "không làm lại ảnh đã có");
  const list = ok(await w.call("GET", "/public/orders")).orders, o = list.find(x => /ép nhựa/i.test(`${x.title} ${x.summary}`)); assert.equal(o.pics.length, 1); const p = o.pics[0]; assert.deepEqual([p.kind, p.small, p.pages.length, p.pages[0][0]], ["tin", false, 1, 1080]); assert.doesNotMatch(JSON.stringify({ ...o, fee_text: "" }), /5\.200|49\+pp|0900000123|8201/);
  const img = await w.call("GET", `/public/orders/${o.id}/tep/${p.id}/1`); assert.deepEqual([img.status, img.headers.get("content-type")], [200, "image/png"]);
  // Cán bộ: thấy ở phần ảnh của đơn, không lẫn với tệp gốc, không tính vào số tệp.
  const one = ok(await w.call("GET", `/admin/orders/${o.id}`, S)).order; assert.deepEqual(one.files.map(f => [f.made, f.guest.state]), [[true, "hien"]]); assert.equal(one.text_pic, undefined); assert.equal(ok(await w.call("GET", "/admin/orders?size=50", S)).orders.find(x => x.id === o.id).n_files, 0);
  assert.equal(ok(await w.call("GET", "/admin/files", S)).files.length, 0, "không nằm trong danh sách tệp đã nạp"); assert.equal(ok(await w.call("POST", `/admin/orders/${o.id}/reread`, S)).from, "text", "đọc lại thì đọc từ tin gốc, không đọc ảnh");
  assert.equal(ok(await w.call("GET", `/admin/orders/${dan}`, S)).order.files[0].guest.state, "hien");
  // Sửa lương: ảnh còn ghi số cũ nên tự giữ lại; sửa về như cũ thì hiện lại.
  const seen = async () => (ok(await w.call("GET", "/public/orders")).orders.find(x => x.id === o.id).pics || []).length, sua = v => w.call("PATCH", `/admin/orders/${o.id}`, { ...S, body: { base_salary_ntd: v } }).then(ok);
  await sua(32000); assert.equal(await seen(), 0); const g = ok(await w.call("GET", `/admin/orders/${o.id}`, S)).order.files[0].guest; assert.equal(g.state, "giu"); assert.match(g.why.join(), /đơn đã được sửa/); await sua(30900); assert.equal(await seen(), 1);
  // Ẩn với khách: tin đổi, ảnh làm lại vẫn ẩn. Không xóa riêng được.
  const f = one.files[0].id; assert.equal((await w.call("DELETE", `/admin/orders/${o.id}/files/${f}`, S)).status, 409); ok(await w.call("POST", `/admin/orders/${o.id}/files/${f}/khach`, { ...S, body: { show: false } })); assert.equal(await seen(), 0);
  w.sys.db.run("UPDATE orders SET raw_text=raw_text||? WHERE id=?", "\nHợp đồng: 3 năm", o.id); assert.equal(await pics.sweep(), 1); assert.equal(await seen(), 0); const now = ok(await w.call("GET", `/admin/orders/${o.id}`, S)).order.files; assert.deepEqual(now.map(x => x.guest.state), ["an"]); assert.notEqual(now[0].id, f);
  const dir = path.join(w.sys.config.dataDir, "tep-dai-loan"); assert.ok(!fs.readdirSync(dir).some(x => x.startsWith(`${f}.`)), "ảnh cũ đã xóa khỏi đĩa");
});

test("Tin còn điều không nên cho khách thấy, hoặc dọn xong đọc ra khác tin gốc, thì ảnh chờ cán bộ xem", async t => {
  const w = await moWeb(t), S = { as: "ql" }, make = async text => { const id = ok(await w.call("POST", "/admin/intake/paste", { ...S, body: { text } })).items[0].order_id; await w.sys.textPics.sweep(); return ok(await w.call("GET", `/admin/orders/${id}`, S)).order.files[0].guest; };
  const firm = await make(DON({ boss: "Xưởng Sắt Mẫu", job: "hàn CO2, mài sắt", more: "\nĐơn do công ty cổ phần nhân lực Mẫu Khác tuyển" })); assert.equal(firm.state, "giu"); assert.match(firm.why.join(), /tên một công ty khác/);
  const coc = await make(DON({ boss: "Xưởng Móng Mẫu", job: "khoan cọc nhồi, xây trát", at: "Tân Bắc", more: "" })); assert.equal(coc.state, "giu");
  const many = await make(`${DON({ boss: "Xưởng Mẫu Một", job: "tiện ren ốc vít", at: "Gia Nghĩa", more: "" })}\n\nNơi khác nữa\n${DON({ boss: "Xưởng Mẫu Hai", job: "sơn khung cửa", at: "Hoa Liên", more: "" }).split("\n").slice(2).join("\n")}`); assert.equal(many.state, "giu"); assert.match(many.why.join(), /nhiều đơn/);
  const fine = await make(DON({ boss: "Xưởng Nấm Mẫu", job: "trồng và hái nấm", at: "Đài Nam" })); assert.equal(fine.state, "hien");
});

test("Bật khóa nguồn đơn: ảnh chụp tin chữ của đơn người khác không mở được ở phần cán bộ, khách vẫn xem được", async t => {
  const { boot, lock } = require("./ba-can-bo"), w = await boot(t, ["dai_loan"]); await w.sys.textPics.sweep(); const row = w.sys.db.get("SELECT f.id, l.order_id FROM tw_files f JOIN tw_order_files l ON l.file_id=f.id JOIN orders o ON o.id=l.order_id WHERE f.made='tin'"); assert.ok(row);
  const o = w.sys.orders.byId(row.order_id), owner = w.sys.lock.owner("dai_loan", o), other = w.sys.users.byId(w.sys.db.get("SELECT id FROM users WHERE role='recruiter' AND id<>?", owner || "").id);
  await lock(w, true); assert.equal(w.sys.lock.as(other, () => w.sys.intake.filesOf(o.id).length), 0); assert.throws(() => w.sys.lock.as(other, () => w.sys.intake.content(row.id)), /cán bộ khác/);
});

test("Máy đọc lại được chữ trong ảnh web tự chụp, để dán chính ảnh đó vào ô tìm kiếm vẫn ra đơn", { timeout: 120000 }, async t => {
  const { FileReader } = require("../server/europe/reader"), r = new FileReader({ log: () => {} }); t.after(() => r.stop());
  const words = x => x.normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter(w => w && !/[\u3000-\u9fff]/.test(w)), want = TIN[0].text, got = new Map();
  const out = await r.read(draw(want).data, "image", "a.png"); for (const w of words(out.text)) got.set(w, (got.get(w) || 0) + 1);
  const all = words(want), miss = all.filter(w => { const n = got.get(w) || 0; if (n) got.set(w, n - 1); return !n; });
  assert.ok(miss.length <= all.length * 0.04, `đọc sai ${miss.length}/${all.length} chữ: ${miss.join(" ")}`);
});

test("Dán lại chính ảnh web chụp: ra đúng đơn, giống gần 100%; đơn cùng mẫu mà khác số người thì không nói là đúng đơn này", async t => {
  const w = await moWeb(t), S = { as: "ql" }, tin = (n, at) => `CẦN ${n} NAM ĐI GẤP\nCông ty: Xưởng Khung Mẫu\nĐịa điểm: ${at}\nSố lượng: ${n} nam\nTuổi: 20-35, cao từ 1m62, chấp nhận hình xăm nhỏ\nNgành nghề: chuyên sản xuất kim loại tấm chính xác, khung thiết bị quang điện, sản phẩm thép không gỉ\nCông việc: lắp ráp, hàn điện, mài, vận hành máy cắt laser, máy uốn CNC và việc khác theo sắp xếp của chủ\nLương: 30.900\nTăng ca: 3 giờ một ngày, thứ bảy làm 8 giờ, riêng thứ tư không tăng ca\nĂn ở: trừ 2.500, ăn tại công ty khi làm việc và tăng ca\nHình thức tuyển: gửi form, phỏng vấn qua Line\nPhí: 5.200$`;
  const id = ok(await w.call("POST", "/admin/intake/paste", { ...S, body: { text: tin("09", "Chương Hóa") } })).items[0].order_id; ok(await w.call("POST", `/admin/orders/${id}/publish`, { ...S, body: { compared: true } })); await w.sys.textPics.sweep();
  // Chữ máy đọc ra từ ảnh: có dòng tựa, dòng cuối của ảnh, dòng dài bị ngắt giữa câu, vài chữ đọc nhầm.
  const pic = x => `THÔNG TIN ĐƠN HÀNG\n${cleanTin(x, { code: "" }).replace(/(.{38,46}) /g, "$1\n").replace("quang", "quơng").replace("uốn", "uôn")}\nẢnh web tự chụp từ tin tuyển dụng. Cần hỏi thêm, gặp cán bộ phụ trách.`, find = async text => ok(await w.call("POST", "/public/find", { body: { text, market: "dai_loan" } }));
  const r = await find(pic(tin("09", "Chương Hóa"))); assert.equal(r.found, "dung"); assert.equal(r.items[0].order.id, id); assert.ok(r.items[0].percent >= 92 && r.items[0].percent < 100, `${r.items[0].percent}%`); assert.equal(r.items[0].order.raw_text, undefined);
  const other = await find(pic(tin("15", "Đài Nam").replace("20-35", "25-40"))); assert.notEqual(other.found, "dung"); assert.ok(other.items[0].percent < 90);
  // Ảnh đã ẩn thì khách không so được với chữ trong ảnh nữa.
  const f = ok(await w.call("GET", `/admin/orders/${id}`, S)).order.files[0].id; ok(await w.call("POST", `/admin/orders/${id}/files/${f}/khach`, { ...S, body: { show: false } })); assert.equal(w.sys.finder._guestRows("dai_loan")[0].tin, "");
});
