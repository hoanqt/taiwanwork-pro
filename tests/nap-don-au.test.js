/** Nạp đơn châu Âu: đọc tin và tệp, tạo đơn chờ duyệt, nhóm Zalo riêng của bên Châu Âu. Mọi tên, số trong tệp này đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { FileReader, kindOf } = require("../server/europe/reader");
const { parseEu, splitEu, fixOcr, personalPaper, isTaiwan } = require("../server/europe/parser");
const { attachmentOf, download } = require("../server/zalo/files");
const { mapMessage } = require("../server/zalo/zca-adapter");
const { FakeZalo, msg } = require("./zalo-gia");
const { docx, pdf, anh, ocr } = require("./tep-mau");

const PASS = "mat-ma-thu-8642";
const DOCS = ["Hộ chiếu còn hạn tối thiểu 36 tháng", "Phiếu lý lịch tư pháp số 2", "Giấy khám sức khỏe", "Ảnh 4x6"];
const HY_LAP = (o = {}) => `THÔNG BÁO TUYỂN DỤNG LAO ĐỘNG ĐI HY LẠP
Chủ sử dụng: ${o.boss || "Papadopoulos Nikos"}
Địa điểm: Ierapetra, đảo Crete
Ngành nghề: Nông nghiệp trồng trọt
Số phiếu: ${o.no || "2026-10001/QLLĐNN-ĐKHĐ"}
Số lượng: ${o.slots || "04 người (02 nam, 02 nữ)"}
Độ tuổi: 20 - 50 tuổi
Lương cơ bản: 920 EUR/tháng
Hợp đồng: 09 tháng, có thể gia hạn
Nhà ở: chủ cung cấp miễn phí
HỒ SƠ GỒM:
${DOCS.map((d, i) => `${i + 1}. ${d}`).join("\n")}
Liên hệ: 0900000123`;
const BA_LAN = "ĐƠN HÀNG BA LAN - Chế biến thịt gà\nTuyển 15 nam, 22-45 tuổi\nLương: 5.200 - 6.000 PLN/tháng\nNơi làm việc: Poznan\nChỗ ở miễn phí";
const HO_CHIEU = "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nHỘ CHIẾU / PASSPORT\nSố hộ chiếu: X0000000\nHọ và tên: NGUYỄN VĂN THỬ\nNgày sinh: 01/01/1990\nQuốc tịch: VIỆT NAM";

async function boot(t, { fakeOcr = ocr, allow = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-nap-")), errors = [], zalo = new FakeZalo();
  const sys = createSystem({ ...loadConfig({ WEB: "hai-ben" }), dataDir: dir }, { adapter: zalo, model: null, ocr: fakeOcr, env: {}, log: (...a) => errors.push(a.map(String).join(" ")), zaloOptions: { pageDelayMs: 0, retryMs: [20] } });
  const app = createApp(sys), server = app.listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  const root = `http://127.0.0.1:${server.address().port}/hai-ben`, w = { sys, dir, zalo, errors, tk: {}, u: {} };
  w.call = async (method, url, { as, body, raw } = {}) => {
    const r = await fetch(`${root}/api${url}`, { method, headers: { ...(as ? { authorization: `Bearer ${w.tk[as]}` } : {}), ...(raw ? { "content-type": "application/octet-stream" } : body ? { "content-type": "application/json" } : {}) }, body: raw || (body ? JSON.stringify(body) : undefined) }), type = r.headers.get("content-type") || "";
    return { status: r.status, headers: r.headers, data: type.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  w.tk.sa = (await w.call("POST", "/auth/setup", { body: { code: sys.setup.code, name: "Giám Đốc Thử", phone: "0900000001", password: PASS } })).data.token;
  for (const [key, name, phone, role, market] of [["dl", "Quản Lý Đài", "0900000012", "manager", "dai_loan"], ["au", "Cán Bộ Âu", "0900000021", "recruiter", "chau_au"], ["auQL", "Quản Lý Âu", "0900000022", "manager", "chau_au"], ["auXem", "Người Xem Âu", "0900000023", "viewer", "chau_au"]]) {
    w.u[key] = (await w.call("POST", "/admin/users", { as: "sa", body: { name, phone, role, market, password: PASS } })).data.user; w.tk[key] = (await w.call("POST", "/auth/login", { body: { phone, password: PASS } })).data.token; await w.call("POST", "/auth/password", { as: key, body: { current: PASS, next: `${PASS}x` } });
  }
  w.send = (as, name, raw, q = "") => w.call("POST", `/admin/eu/files?name=${encodeURIComponent(name)}${q}`, { as, raw });
  w.wait = async ids => { for (let i = 0; i < 400; i++) { const r = (await w.call("GET", `/admin/eu/files?ids=${ids}`, { as: "auQL" })).data; if (r.files.every(f => !["waiting", "reading"].includes(f.status))) return r.files; await new Promise(x => setTimeout(x, 25)); } throw new Error("đọc tệp quá lâu"); };
  w.scan = async (as = "auQL", body = {}) => { const r = await w.call("POST", "/admin/eu/scans", { as, body }); assert.equal(r.status, 202, JSON.stringify(r.data)); await sys.euIntake.promise; return (await w.call("GET", `/admin/eu/scans/${r.data.id}`, { as })).data; };
  w.login = async () => { await w.call("POST", "/admin/zalo/qr", { as: "sa" }); for (let i = 0; i < 100 && !sys.zalo.connected; i++) await new Promise(r => setTimeout(r, 10)); assert.ok(sys.zalo.connected); };
  w.orders = async (q = "") => (await w.call("GET", `/admin/eu/orders?size=100${q}`, { as: "auQL" })).data.orders;
  t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); assert.deepEqual(errors.filter(e => !allow.some(a => a.test(e))), []); });
  return w;
}

test("Đọc tin tuyển dụng châu Âu: nước, ngành, số lượng, độ tuổi, lương, giấy tờ", () => {
  const { orders } = splitEu(HY_LAP()); assert.equal(orders.length, 1); const { order: o, docs } = parseEu(orders[0]);
  assert.deepEqual([o.country, o.industry, o.total_slots, o.age_min, o.age_max, o.salary_min, o.currency, o.approval_no, o.employer], ["Hy Lạp", "Nông nghiệp", 4, 20, 50, 920, "EUR", "2026-10001/QLLĐNN-ĐKHĐ", "Papadopoulos Nikos"]);
  assert.match(o.city, /Ierapetra/); assert.match(o.contract_text, /^9 tháng/); assert.deepEqual(docs, DOCS); assert.doesNotMatch(JSON.stringify(o), /0900000123/);
  const two = splitEu(`${HY_LAP()}\n\n${BA_LAN}`); assert.equal(two.orders.length, 2); const b = parseEu(two.orders[1], { common: two.common }).order;
  assert.deepEqual([b.country, b.industry, b.total_slots, b.gender, b.age_min, b.age_max, b.salary_min, b.salary_max, b.currency, b.city], ["Ba Lan", "Chế biến thực phẩm", 15, "Nam", 22, 45, 5200, 6000, "PLN", "Poznan"]);
  // Một thông báo có hai dòng tiêu đề vẫn là một đơn.
  assert.equal(splitEu(`THÔNG BÁO TUYỂN DỤNG\nTuyển lao động đi Hy Lạp làm nông nghiệp\n${HY_LAP()}`).orders.length, 1);
  // Bảng trong ảnh hay bị đọc sót chữ đầu và lẫn chữ I với l: hàng "Nội dung công việc" không được dính vào nơi làm việc.
  const scan = parseEu("THÔNG BÁO TUYỂN DỤNG\nLao động đi làm việc tại Hy Lạp\nChủ sử dụng\tPapadopoulos Nikos\nĐịa điểm làm việc\tKhu trang trại vùng Tympaki, đảo Crete, Hy Lạp\ndung công việc\tTrồng, chăm sóc, thu hoạch nông sản\nSố lượng\t04 người (02 nam, 02 nữ)").order;
  assert.deepEqual([scan.city, scan.summary, scan.total_slots], ["Khu trang trại vùng Tympaki, đảo Crete", "Trồng, chăm sóc, thu hoạch nông sản", 4]); assert.match(fixOcr("lerapetra, đảo Crete"), /^Ierapetra/);
  // Đường kẻ bảng dính vào số "09 tháng" thành "109 tháng". Ngày tháng thì giữ nguyên.
  assert.equal(fixOcr("Thời hạn hợp đồng\t109 tháng, có thể gia hạn"), "Thời hạn hợp đồng\t09 tháng, có thể gia hạn"); assert.equal(fixOcr("10 tháng, 24 tháng, 103 tháng 5"), "10 tháng, 24 tháng, 103 tháng 5");
  // Tin không ghi thì để trống, không đoán.
  const bare = parseEu("Tuyển gấp lao động đi Hungary\nLương 320.000 HUF/tháng\nBao ăn ở").order; assert.deepEqual([bare.country, bare.total_slots, bare.age_min, bare.docs_text], ["Hungary", null, null, ""]); assert.equal(bare.salary_min, 320000);
  assert.equal(splitEu("Chào cả nhà, mai họp lúc 9 giờ nhé, ai đi Ba Lan nhớ mang áo ấm").orders.length, 0);
  assert.ok(personalPaper(HO_CHIEU)); assert.ok(!personalPaper(HY_LAP())); assert.ok(isTaiwan("MS 7101 Đài Loan\nCông ty: Xưởng Thử\nĐịa điểm: Đào Viên\nSố lượng: 8 nam\nLương cơ bản 30.900 đài tệ")); assert.ok(!isTaiwan(HY_LAP()));
});

test("Tin tuyển đi nước ngoài châu Âu: đúng nước, thành phố, lương và loại tiền; không nhầm nước chỉ nhắc tới", () => {
  const read = t => { const s = splitEu(t); assert.equal(s.orders.length, 1, t); const r = parseEu(s.orders[0], { common: s.common }), o = r.order; return [o.country, o.city, o.title, o.total_slots, o.salary_min, o.currency, r]; }, is = (t, want) => assert.deepEqual(read(t).slice(0, 6), want);
  is("ĐƠN HÀNG NHẬT BẢN - CHẾ BIẾN THỦY SẢN\nĐịa điểm: Hokkaido\nSố lượng: 12 nữ, tuổi 19-32\nLương: 18 man/tháng, chưa trừ bảo hiểm\nHợp đồng 3 năm", ["Nhật Bản", "Hokkaido", "Chế biến thủy sản", 12, 180000, "JPY"]);
  is("Đơn hàng Hàn Quốc: thợ hàn CO2\nSL: 5 nam, 22-39 tuổi\nLương 2,5 triệu won/tháng\nBao ăn ở. Làm tại Ulsan", ["Hàn Quốc", "Ulsan", "Thợ hàn CO2", 5, 2500000, "KRW"]);
  is("Đơn đi Dubai làm khách sạn\nNhân viên buồng phòng 8 nữ, dưới 35 tuổi\nLương 2.500 AED/tháng, bao ăn ở", ["UAE", "Dubai", "Làm khách sạn", 8, 2500, "AED"]);
  is("Đơn hàng Anh Quốc: hái dâu, 20 người, lương 1.900 bảng Anh/tháng, bao ở, hợp đồng 6 tháng", ["Anh", "", "Hái dâu", 20, 1900, "GBP"]);
  // "đô" đi Úc là đô Úc, nhưng phải nhắc cán bộ xem lại.
  const uc = read("ĐI ÚC – NÔNG TRẠI HÁI CHERRY\n- Tuyển 10 nam nữ, 20-45 tuổi\n- Lương 4.200 đô/tháng, làm 8 giờ/ngày\n- Chỗ ở miễn phí"); assert.deepEqual([uc[0], uc[4], uc[5]], ["Úc", 4200, "AUD"]); assert.match(uc[6].warnings.join(" "), /xem lại ô Loại tiền/);
  // Nước chỉ nhắc tới (từng đi làm, chủ người nước nào) không phải nơi làm việc.
  is("Đơn hàng Ba Lan: chế biến thịt gà\nLương 900 euro/tháng, 20 nam nữ\nƯu tiên người từng đi Hàn Quốc, Nhật Bản, Đài Loan về\nBao ở", ["Ba Lan", "", "Chế biến thịt gà", 20, 900, "EUR"]);
  assert.equal(read("Công ty Nhật Bản tại Hungary tuyển công nhân điện tử\nSố lượng 30 nữ, 18-38 tuổi, lương 1.050 EUR/tháng, bao ở")[0], "Hungary");
  assert.equal(read("Tuyển thợ hàn, lao động phổ thông làm Chủ Nhật có tăng ca\nSố lượng 10 nam, lương 1.200 euro, nhà ở miễn phí, nhà máy may mỹ phẩm")[0], null, "không đoán nước");
  // Đơn Đài Loan vẫn thuộc bên kia; đơn nước khác mà chỉ nhắc tới Đài Loan thì không.
  assert.ok(isTaiwan("DON HANG DAI LOAN - NHA MAY LINH KIEN\nCong ty Nhat Ban, so luong 8 nam\nLuong 30.900 dai te, tang ca nhieu")); assert.ok(!isTaiwan("Đơn hàng Singapore: thợ xây 15 nam\nLương 1.800 SGD/tháng\nƯu tiên lao động đã đi Đài Loan về"));
});

test("Tin chữ liệt kê nhiều nghề: một đơn, đúng thứ tự từ trên xuống; mỗi dòng một nước thì vẫn tách đơn", () => {
  const read = t => { const s = splitEu(t); return s.orders.map(o => parseEu(o, { common: s.common }).order); };
  const [a, more] = read("TUYỂN LAO ĐỘNG ĐI BA LAN\n1. Thợ hàn MIG: 5 người, lương 1.200 EUR/tháng\n2. Đóng gói thực phẩm: 10 người, lương 900 EUR/tháng\n3. Lái xe nâng: 3 người, lương 1.100 EUR/tháng\nHợp đồng 2 năm\nChủ lo chỗ ở, hỗ trợ ăn trưa\nTuổi 20-45"); assert.equal(more, undefined);
  assert.equal(a.jobs_text, "Thợ hàn MIG: 5 người; 1.200 EUR/tháng\nĐóng gói thực phẩm: 10 người; 900 EUR/tháng\nLái xe nâng: 3 người; 1.100 EUR/tháng"); assert.deepEqual([a.title, a.country, a.total_slots, a.salary_min, a.salary_max, a.age_min, a.contract_text, a.housing_text, a.meal_text], ["Thợ hàn MIG, đóng gói thực phẩm, lái xe nâng", "Ba Lan", 18, 900, 1200, 20, "2 năm", "Chủ lo chỗ ở", "Hỗ trợ ăn trưa"]);
  const [b] = read("Đơn Hungary cần gấp\n- 5 nam thợ hàn, lương 1.300 EUR\n- 3 nam thợ sơn, lương 1.200 EUR\n- 10 nữ đóng gói, lương 950 EUR\nBao ở, vé máy bay chủ trả"); assert.deepEqual([b.jobs_text, b.total_slots, b.gender, b.flight_text], ["Thợ hàn: 5 nam; 1.300 EUR\nThợ sơn: 3 nam; 1.200 EUR\nĐóng gói: 10 nữ; 950 EUR", 18, "Nam / Nữ", "Vé máy bay chủ trả"]);
  const two = read("1. Đơn Ba Lan: thợ hàn 5 nam, lương 1200 EUR, tuổi 20-45, bao ở\n2. Đơn Hungary: đóng gói 10 nữ, lương 900 EUR, tuổi 18-40, bao ở"); assert.deepEqual(two.map(o => [o.country, o.total_slots, o.jobs_text]), [["Ba Lan", 5, ""], ["Hungary", 10, ""]]);
  // "Nơi làm việc: Trang trại ông A, thành phố B": phần đầu là chủ sử dụng, không phải tên thành phố.
  const [c] = read("THÔNG BÁO TUYỂN DỤNG\nQuốc gia: Hy Lạp\nCông việc: Thu hoạch nông sản\nNơi làm việc: Trang trại ông Nguyễn Ví Dụ, Ierapetra, đảo Crete\nSố lượng: 4 người\nMức lương: 920 EUR/tháng"); assert.deepEqual([c.employer, c.city], ["Trang trại ông Nguyễn Ví Dụ", "Ierapetra, đảo Crete"]);
});

test("Bảng có cột số thứ tự: số ở đầu dòng không lẫn vào tên đơn và các ô", () => {
  const t = `CÔNG TY CỔ PHẦN VÍ DỤ\nTHÔNG BÁO TUYỂN DỤNG\nSLOVAKIA\nI. YÊU CẦU\nGiới tính: 10 Nữ\nĐộ tuổi: 19 - 50 tuổi\nII. CÔNG VIỆC VÀ CHẾ ĐỘ\n1 Thời gian làm việc 08h/ngày\n05 ngày/tuần\nLàm theo ca và luân phiên ca\n2 ILương cơ bản (sau thuế) 1.100 EUR/tháng + tăng ca\n2 IHợp đồng 2 năm + gia hạn\n3 lLàm thêm giờ Tiền làm thêm giờ theo quy định của luật lao động Slovakia\n4 Nội dung công việc Lắp ráp linh kiện điện tử cho ô tô\n8 |Thời gian xuất cảnh 3-4 tháng\nNgày 10 tháng 11 năm2026`;
  const { orders, common } = splitEu(t); assert.equal(orders.length, 1); const o = parseEu(orders[0], { refTs: Date.now(), common, ocr: true }).order;
  assert.match(o.title, /^Lắp ráp linh kiện điện tử/); assert.deepEqual([o.country, o.total_slots, o.salary_min, o.age_min, o.age_max], ["Slovakia", 10, 1100, 19, 50]); assert.match(o.contract_text, /^2 năm/); assert.match(o.hours_text, /ngày\/tuần/); assert.doesNotMatch(JSON.stringify(o), /"(?:\d [A-ZĐ|]|[Il|](?:Lương|Hợp|Làm))/);
});

test("Lấy chữ từ Word, Excel, PDF, tệp chữ; tệp lạ báo rõ lý do", async t => {
  const r = new FileReader({ ocr, log: () => {} }); t.after(() => r.stop());
  const table = ["THÔNG BÁO TUYỂN DỤNG ĐI HY LẠP", "Chủ sử dụng\tGeorgiou Maria", "Số lượng\t3 người", "Độ tuổi\t20 - 45", "Lương\t920 EUR/tháng", "Hồ sơ dự tuyển\tHộ chiếu; Giấy khám sức khỏe; Ảnh 4x6"].join("\n"), w = await r.read(docx(table), "a.docx"), o = parseEu(splitEu(w.text).orders[0]);
  assert.equal(w.kind, "docx"); assert.equal(w.ocr, false); assert.deepEqual([o.order.employer, o.order.total_slots, o.order.age_max, o.docs.length], ["Georgiou Maria", 3, 45, 3]);
  const writeXlsx = require("write-excel-file/node").default, sheet = await writeXlsx([["Nước", "Công việc", "Số lượng", "Độ tuổi", "Lương"], ["Ba Lan", "Đóng gói thực phẩm", "10", "20-45", "5200 PLN"], ["Séc", "Thợ hàn MIG", "6", "22-50", "38000 CZK"]].map(row => row.map(value => ({ value, type: String })))).toBuffer(), x = splitEu((await r.read(sheet, "ds.xlsx")).text);
  assert.equal(x.orders.length, 2); const second = parseEu(x.orders[1], { common: x.common }).order; assert.deepEqual([second.country, second.total_slots, second.salary_min, second.currency], ["Séc", 6, 38000, "CZK"]);
  const p = await r.read(pdf(["TUYEN DUNG LAO DONG DI HY LAP", "Cong viec: thu hoach nong san", "So luong: 4 nguoi", "Do tuoi: 20-50", "Luong: 920 EUR/thang"]), "a.pdf"), q = parseEu(splitEu(p.text).orders[0]).order; assert.deepEqual([p.kind, q.country, q.total_slots, q.age_min, q.salary_min], ["pdf", "Hy Lạp", 4, 20, 920]);
  assert.match((await r.read(Buffer.from(HY_LAP()), "tin.txt")).text, /HY LẠP/); assert.equal((await r.read(anh(HY_LAP()), "x.png")).ocr, true);
  await assert.rejects(r.read(Buffer.from("MZ chương trình"), "virus.exe"), /chưa đọc được/); await assert.rejects(r.read(Buffer.from("%PDF-1.4 hỏng"), "hong.pdf"), /Không mở được/); await assert.rejects(r.read(docx("x").subarray(0, 90), "a.docx"));
  assert.throws(() => kindOf(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic0000000000")]), "a.heic"), /HEIC/); assert.throws(() => kindOf(Buffer.from("d0cf11e0a1b11ae10000", "hex"), "a.xls"), /xlsx/);
});

test("Đọc chữ trong ảnh bằng bộ đọc thật, chạy ngay trên máy", async t => {
  // Trang PDF chỉ có ít chữ thì web coi như trang quét: vẽ ra ảnh rồi đọc ảnh. Nhờ vậy thử được cả hai bộ đọc mà không cần kèm ảnh mẫu.
  const logs = [], r = new FileReader({ log: (...a) => logs.push(a.join(" ")) }); t.after(() => r.stop());
  const x = await r.read(pdf(["HUNGARY 320 EUR", "Budapest"], 30), "quet.pdf"); assert.equal(x.ocr, true); assert.match(x.text, /HUNGARY\s+320\s+EUR/); assert.match(x.text, /Budapest/); assert.deepEqual(logs, []);
});

test("Kéo thả tệp: tạo đơn chờ duyệt kèm giấy tờ hồ sơ, không tự đăng, nạp lại thì báo đã có", async t => {
  const w = await boot(t), up = await w.send("au", "Hy Lạp tháng 12.docx", docx(HY_LAP())); assert.equal(up.status, 202); const id = up.data.file.id, [f] = await w.wait(id);
  assert.deepEqual([f.status, f.items.length, f.items[0].result, f.items[0].order.status], ["done", 1, "pending", "pending"]); const oid = f.items[0].order_id, o = (await w.call("GET", `/admin/eu/orders/${oid}`, { as: "au" })).data.order;
  assert.deepEqual([o.docs, o.source, o.created_by, o.officer_id, o.files.map(x => x.name)], [DOCS, "file", "Cán Bộ Âu", w.u.au.id, ["Hy Lạp tháng 12.docx"]]); assert.match(o.raw_text, /Papadopoulos/);
  const c = await w.call("GET", `/admin/eu/files/${id}/content`, { as: "au" }); assert.equal(c.status, 200); assert.ok(c.data.equals(docx(HY_LAP()))); assert.match(c.headers.get("content-disposition"), /^attachment/);
  assert.equal((await w.call("GET", `/admin/eu/files/${id}/content`, { as: "dl" })).status, 404, "cán bộ bên kia sang được nhưng không thấy tệp của ai"); assert.equal((await w.call("GET", `/admin/eu/files/${id}/content`)).status, 401);
  // Danh sách đơn không kèm tin gốc; khách không thấy gì của phần nạp đơn.
  assert.doesNotMatch(JSON.stringify(await w.orders()), /raw_text|Liên hệ: 0900/); await w.call("PATCH", "/admin/settings", { as: "sa", body: { eu_enabled: true } }); assert.equal((await w.call("GET", "/public/eu/orders")).data.orders.length, 0);
  assert.equal((await w.call("POST", `/admin/eu/orders/${oid}/publish`, { as: "auQL" })).status, 200); const pub = JSON.stringify((await w.call("GET", "/public/eu/orders")).data); assert.match(pub, /Phiếu lý lịch tư pháp số 2/); assert.doesNotMatch(pub, /raw_text|read_json|sender_name|group_|Hy Lạp tháng 12/);
  assert.match((await w.call("GET", `/admin/eu/orders/${oid}/ctv`, { as: "au" })).data.text, /GIẤY TỜ HỒ SƠ YÊU CẦU\n1\. Hộ chiếu còn hạn tối thiểu 36 tháng\n2\. Phiếu/);
  assert.match((await w.call("POST", "/agent", { body: { market: "chau_au", persona: "lao_dong", message: "cần giấy tờ gì", context: { focus_id: oid } } })).data.reply || "", /lý lịch tư pháp/);
  // Đúng tệp đó thì không đọc lại; tệp khác cùng nội dung với đơn đang đăng thì chờ duyệt, kèm đơn đang đăng để so. Nạp thêm lần nữa thì chỉ về đơn đã có.
  const again = await w.send("auQL", "bản khác tên.docx", docx(HY_LAP())); assert.equal(again.status, 200); assert.equal(again.data.again, true);
  const [g] = await w.wait((await w.send("auQL", "ảnh chụp.png", anh(HY_LAP()))).data.file.id); assert.deepEqual([g.ocr, g.items[0].result, g.items[0].order.status, g.items[0].order.similar.id, g.items[0].order.similar.score], [true, "pending", "pending", oid, 100]);
  const [k] = await w.wait((await w.send("auQL", "bản thứ ba.docx", docx(`${HY_LAP()}\n\n`, "x"))).data.file.id); assert.deepEqual([k.items[0].result, k.items[0].order_id], ["duplicate", oid]); assert.equal((await w.orders()).length, 2);
  // Ảnh có đơn khác: tạo mới, kèm lời nhắc so lại số vì chữ đọc từ ảnh.
  const [h] = await w.wait((await w.send("au", "ba lan.png", anh(BA_LAN))).data.file.id), b = h.items[0].order; assert.deepEqual([b.country, b.status], ["Ba Lan", "pending"]); assert.ok(b.warnings.some(x => /ảnh/.test(x)));
  assert.equal((await w.send("auXem", "x.docx", docx(HY_LAP()))).status, 403); const odd = await w.send("au", "x.exe", Buffer.from("MZ gì đó")); assert.equal(odd.status, 400); assert.match(odd.data.error, /Loại tệp này chưa đọc được/);
});

test("Tệp không có đơn, giấy tờ cá nhân, nhiều trang và tin dán vào", async t => {
  const w = await boot(t), disk = () => fs.readdirSync(path.join(w.dir, "tep-chau-au")).filter(n => !n.includes(".khach-")).length; // không đếm bản ảnh làm cho khách
  const [chat] = await w.wait((await w.send("au", "phong-canh.png", anh("Chúc mừng năm mới cả nhà"))).data.file.id); assert.equal(chat.status, "none"); assert.match(chat.note, /Không thấy đơn hàng/); assert.equal(disk(), 1);
  const [paper] = await w.wait((await w.send("au", "ho-chieu.png", anh(HO_CHIEU))).data.file.id); assert.deepEqual([paper.status, paper.on_disk], ["none", false]); assert.equal(disk(), 1, "ảnh hộ chiếu phải bị xóa ngay"); assert.doesNotMatch(fs.readFileSync(path.join(w.dir, "taiwanwork.sqlite")).toString("latin1") + JSON.stringify(w.sys.db.all("SELECT * FROM eu_files")), /X0000000/);
  // Hai ảnh là hai trang của một thông báo thì chỉ ra một đơn, có đủ giấy tờ ở trang sau.
  const all = HY_LAP().split("HỒ SƠ GỒM:"), a = (await w.send("au", "trang1.png", anh(all[0]), "&hold=1")).data.file, b = (await w.send("au", "trang2.png", anh(`HỒ SƠ GỒM:${all[1]}`), "&hold=1")).data.file; assert.equal((await w.call("POST", "/admin/eu/files/read", { as: "au", body: { ids: [a.id, b.id] } })).status, 202);
  const two = await w.wait(`${a.id},${b.id}`); assert.deepEqual(two.map(f => f.status), ["done", "done"]); assert.equal(two[0].items[0].order_id, two[1].items[0].order_id); assert.deepEqual(two[0].items[0].order.docs, DOCS); assert.equal((await w.orders()).length, 1);
  const p = await w.call("POST", "/admin/eu/intake/paste", { as: "au", body: { text: `${HY_LAP()}\n\n${BA_LAN}` } }); assert.equal(p.status, 201); assert.deepEqual(p.data.items.map(i => i.result), ["duplicate", "pending"]);
  assert.equal((await w.call("POST", "/admin/eu/intake/paste", { as: "au", body: { text: "Chào anh chị, mai mình họp nhé các bạn" } })).status, 422); assert.match((await w.call("POST", "/admin/eu/intake/paste", { as: "au", body: { text: "MS 7101 Đài Loan\nCông ty: Xưởng Thử\nĐịa điểm: Đào Viên\nSố lượng: 8 nam\nLương cơ bản: 30.900 đài tệ" } })).data.error, /đơn Đài Loan/);
  // Cùng số phiếu, cùng chủ, nơi làm viết dài ngắn khác nhau vẫn là một đơn. Khác nơi thì là đơn khác.
  const place = to => w.call("POST", "/admin/eu/intake/paste", { as: "au", body: { text: HY_LAP().replace(/Ierapetra[^\n]*/, to) } }).then(r => r.data.items[0].result); assert.equal(await place("lerapetra, đảo Crete, Hy Lạp, mã bưu chính 72200"), "duplicate"); assert.equal(await place("Tympaki, đảo Crete, Hy Lạp"), "pending");
  // Đơn đã lưu trữ thì tin đăng lại không hiện ra lần nữa.
  const bl = p.data.items[1].order_id; await w.call("POST", `/admin/eu/orders/${bl}/archive`, { as: "auQL" }); const re = await w.call("POST", "/admin/eu/intake/paste", { as: "au", body: { text: `${HY_LAP()}\n\n${BA_LAN}` } }); assert.deepEqual(re.data.items.map(i => [i.result, i.order_id]), [["duplicate", two[0].items[0].order_id], ["duplicate", bl]]);
  // Hết hạn giữ: tệp không có đơn xóa sau 7 ngày, tệp của đơn đang dùng thì giữ.
  w.sys.euIntake.now = () => Date.now() + 90 * 86400e3; assert.ok(w.sys.euIntake.purge() >= 2); assert.equal(disk(), 2);
});

test("Nhóm Zalo châu Âu: chỉ bên Châu Âu thấy, quét cả chữ lẫn tệp, ảnh giấy tờ thì xóa", async t => {
  const w = await boot(t, { allow: [/Tải tệp trong nhóm/] }), U = "https://f1.dlfl.vn/"; w.zalo.joined = [{ id: "g1", name: "Nhóm Đài Thử", member_count: 9 }, { id: "g2", name: "Nhóm Âu Thử", member_count: 5 }]; await w.login();
  assert.equal((await w.call("POST", "/admin/groups", { as: "dl", body: { ids: ["g1"] } })).status, 200);
  // Bên này không thấy và không lấy được nhóm của bên kia.
  assert.deepEqual((await w.call("GET", "/admin/eu/groups/available", { as: "auQL" })).data.groups.map(g => g.name), ["Nhóm Âu Thử"]); const taken = await w.call("POST", "/admin/eu/groups", { as: "auQL", body: { ids: ["g1"] } }); assert.equal(taken.status, 409);
  assert.equal((await w.call("POST", "/admin/eu/groups", { as: "auQL", body: { ids: ["g2"], officer_id: w.u.au.id } })).status, 200); assert.equal((await w.call("PATCH", "/admin/eu/groups/g2", { as: "auQL", body: { supplier: "other" } })).status, 200);
  assert.deepEqual((await w.call("GET", "/admin/groups/available", { as: "dl" })).data.groups.map(g => g.name), ["Nhóm Đài Thử"]); assert.doesNotMatch(JSON.stringify((await w.call("GET", "/admin/groups", { as: "dl" })).data), /Âu Thử/); assert.doesNotMatch(JSON.stringify((await w.call("GET", "/admin/audit", { as: "dl" })).data), /Âu Thử/);
  const file = (name, buf, h, extra = {}) => { const url = `${U}${name}`; if (buf) w.zalo.files[url] = buf; return msg("g2", extra.text || "", h, { kind: extra.kind || "text", file: { url, name: extra.kind ? "" : name, size: buf ? buf.length : 10 }, ...extra }); };
  w.zalo.messages = [msg("g2", BA_LAN, 9), msg("g2", "Chào buổi sáng cả nhà nhé, hôm nay trời đẹp quá", 8), file("hylap.docx", docx(HY_LAP()), 7), file("ho-chieu.jpg", anh(HO_CHIEU), 6, { kind: "image" }), file("canh.jpg", anh("Phong cảnh"), 5, { kind: "image" }), file("mat.pdf", null, 4), msg("g1", "Tin của nhóm Đài", 3),
    file("t1.jpg", anh(HY_LAP({ boss: "Georgiou Maria", no: "2026-10002/QLLĐNN-ĐKHĐ" }).split("HỒ SƠ GỒM:")[0]), 2, { kind: "image" }), file("t2.jpg", anh(`HỒ SƠ GỒM:\n1. Hộ chiếu\n2. Ảnh 4x6`), 2 - 0.005, { kind: "image" })];
  const s = await w.scan(); assert.deepEqual([s.status, s.total.orders, s.total.duplicate, s.total.error, s.total.messages], ["done", 3, 0, 1, 8]); const list = await w.orders(), by = c => list.find(o => o.employer === c || o.country === c);
  assert.ok(list.every(o => o.status === (o === by("Ba Lan") ? "published" : "pending") && o.source === "zalo" && o.group_name === "Nhóm Âu Thử" && o.sender_name === "Chị Đầu Mối" && o.officer_id === w.u.au.id && o.supplier === "other"), "nhóm đã giao cho nhân viên: tin chữ đủ thông tin tự lên web, đơn từ tệp, ảnh thì chờ người đó xem"); assert.deepEqual(by("Georgiou Maria").docs, ["Hộ chiếu", "Ảnh 4x6"]); assert.deepEqual(by("Papadopoulos Nikos").docs, DOCS); assert.equal(by("Ba Lan").total_slots, 15);
  assert.deepEqual(fs.readdirSync(path.join(w.dir, "tep-chau-au")).filter(f => !f.includes(".khach-")).map(f => parseInt(f, 10)).sort(), [1, 4, 5], "chỉ giữ tệp ra đơn, ảnh giấy tờ đã xóa"); // bản ảnh cho khách làm ngầm, có khi đã xong assert.doesNotMatch(JSON.stringify(s), /NGUYỄN VĂN THỬ/); assert.match(s.items.find(i => i.result === "error").reason, /Không tải được tệp/);
  // Quét lại: chỉ thử lại tệp tải hỏng, đủ ba lần thì thôi. Tin cũ không tạo đơn lần nữa.
  await w.scan(); await w.scan(); const last = await w.scan(); assert.equal(last.total.messages, 0); assert.equal(w.zalo.downloads.filter(u => /mat\.pdf/.test(u)).length, 3); assert.equal((await w.orders()).length, 3);
  // Tin đăng lại trong nhóm: về đơn cũ. Bên Đài Loan không có tin nào của nhóm này.
  w.zalo.session.h.onMessage(msg("g2", BA_LAN, 0)); w.zalo.session.h.onMessage(msg("la", BA_LAN, 0)); const r = await w.scan(); assert.deepEqual([r.total.messages, r.total.orders, r.total.duplicate], [1, 0, 1]);
  assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM zalo_messages WHERE group_id='g2'").n, 0); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM eu_messages WHERE group_id<>'g2'").n, 0); assert.doesNotMatch(JSON.stringify((await w.call("GET", "/admin/eu/scans", { as: "dl" })).data), /"group_name":"[^"]|Nhóm/, "cán bộ bên kia không thấy lần quét, tên nhóm của ai");
  // Gỡ nhóm: đơn vào Lưu trữ, tin đã lưu bị xóa.
  const gone = await w.call("DELETE", "/admin/eu/groups/g2", { as: "auQL" }); assert.equal(gone.data.archived, 3); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM eu_messages").n, 0); assert.equal((await w.call("POST", "/admin/eu/scans", { as: "auQL", body: {} })).status, 409);
});

test("Lấy tin cũ từ điện thoại: mỗi bên chỉ thấy nhóm và kết quả của mình", async t => {
  const w = await boot(t); w.zalo.joined = [{ id: "g1", name: "Nhóm Đài Thử" }, { id: "g2", name: "Nhóm Âu Thử" }]; await w.login(); await w.call("POST", "/admin/groups", { as: "dl", body: { ids: ["g1"] } }); await w.call("POST", "/admin/eu/groups", { as: "auQL", body: { ids: ["g2"] } });
  let go; w.zalo.phoneWait = new Promise(r => { go = r; }); w.zalo.phoneMessages = [msg("g2", BA_LAN, 20), msg("g1", "tin đài", 20)];
  assert.equal((await w.call("POST", "/admin/eu/zalo/phone-sync", { as: "auQL", body: { days: 3 } })).status, 202); const other = (await w.call("GET", "/admin/zalo/phone-sync", { as: "dl" })).data; assert.equal(other.other_side, true); assert.doesNotMatch(JSON.stringify(other), /Âu/); go(); await w.sys.zalo.phonePromise; await w.sys.euIntake.promise;
  const mine = (await w.call("GET", "/admin/eu/zalo/phone-sync", { as: "auQL" })).data; assert.equal(mine.state, "done"); assert.match(mine.text, /Đã lấy 1 tin mới từ 1 nhóm/); assert.deepEqual(w.zalo.phoneAsked.groupIds, ["g2"]); assert.equal((await w.orders()).length, 1); assert.equal((await w.call("GET", "/admin/zalo/phone-sync", { as: "dl" })).data.state, "idle");
});

test("Tệp trong tin Zalo: chỉ tải từ kho tệp của Zalo, dừng khi quá lớn", async () => {
  const link = (host, title) => ({ title, href: `https://${host}/abc`, params: '{"fileSize":"1200","fileExt":"pdf"}' }), d = { msgId: "9", ts: "1700000000000", uidFrom: "5", dName: "Lan" };
  assert.deepEqual(attachmentOf(link("fg1.dlfl.vn", "Hy Lạp.pdf")), { url: "https://fg1.dlfl.vn/abc", name: "Hy Lạp.pdf", size: 1200 }); assert.equal(attachmentOf(link("fg1.dlfl.vn", "phim.mp4")), null);
  for (const host of ["example.com", "zdn.vn.example.com", "127.0.0.1", "xzdn.vn"]) assert.equal(attachmentOf(link(host, "a.pdf")), null, host); assert.equal(attachmentOf({ href: "http://f1.zdn.vn/a.jpg" }, true), null);
  const photo = mapMessage({ type: 1, threadId: "G", data: { ...d, msgType: "chat.photo", content: { title: "", href: "https://f1-zpc.zdn.vn/jpg/a.jpg", params: '{"hd":"https://f1-zpc.zdn.vn/hd/a.jpg"}' } } }); assert.deepEqual([photo.kind, photo.file.url], ["image", "https://f1-zpc.zdn.vn/hd/a.jpg"]);
  const doc = mapMessage({ type: 1, threadId: "G", data: { ...d, msgType: "share.file", content: link("fg1.dlfl.vn", "Hy Lạp.pdf") } }); assert.equal(doc.file.name, "Hy Lạp.pdf"); assert.equal(mapMessage({ type: 1, threadId: "G", data: { ...d, msgType: "chat.recommended", content: { title: "Tin hay", href: "https://example.com/a.pdf" } } }).file, undefined);
  const res = (status, body, headers = {}) => new Response(body, { status, headers }), calls = [];
  assert.equal((await download("https://f1.zdn.vn/a", { max: 100, get: async (u, o) => { calls.push(u); assert.equal(o.redirect, "manual"); assert.equal(o.headers.cookie, undefined); return u.endsWith("/a") ? res(302, null, { location: "https://f2.zdn.vn/b" }) : res(200, "chào"); } })).toString(), "chào"); assert.deepEqual(calls, ["https://f1.zdn.vn/a", "https://f2.zdn.vn/b"]);
  await assert.rejects(download("https://f1.zdn.vn/a", { max: 100, get: async () => res(302, null, { location: "http://127.0.0.1:3000/api" }) }), /không thuộc kho tệp/); await assert.rejects(download("https://f1.zdn.vn/a", { max: 3, get: async () => res(200, "quá dài") }), e => e.code === "TOO_BIG"); await assert.rejects(download("https://f1.zdn.vn/a", { max: 9, get: async () => res(404, "không có") }), /404/);
});

test("Nhận bảng trong ảnh: nét chữ của tựa đề đứng thẳng hàng với đường dọc không làm mất bảng", () => {
  const { tablesOf } = require("../server/europe/picture"), W = 900, H = 640, X = [40, 300, 860], ve = net => { const g = new Uint8Array(W * H).fill(255), o = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) g.fill(20, y * W + x0, y * W + x1 + 1); }; for (let y = 100; y <= 580; y += 60) o(X[0], y, X[2] + 1, y + 1); for (const x of X) o(x, 100, x + 1, 581); if (net) o(300, 46, 302, 78); return { w: W, h: H, g }; };
  for (const net of [false, true]) assert.deepEqual(tablesOf(ve(net)).map(t => [t.R, t.C, Math.round(t.y0 / 10)]), [[8, 2, 10]], net ? "có nét chữ phía trên" : "bảng trơn");
});

test("Bảng nhiều cột không kẻ ô trong ảnh: mỗi hàng một đơn; đoạn văn, thông báo hai cột vẫn đọc như cũ; web chính không dùng", async () => {
  const { textFromBlocks } = require("../server/europe/ocr-layout"), { khoi, BANG, A } = require("./mau-don"), bang = BANG.find(b => b.kind === "anh" && b.side === A).rows, read = async (rows, wide, opt) => (await textFromBlocks([khoi(rows, opt)], [], null, wide ? { wide: true, sparse: khoi(rows, opt) } : {})).text;
  const good = (await read(bang, true)).split("\n"); assert.equal(good.length, bang.length); assert.deepEqual(good.map(l => l.split("\t").length), bang.map(r => r.length)); assert.deepEqual(good[1].split("\t").slice(1, 4), ["Hungary", "Đóng gói thịt", "16 nam nữ"]); assert.equal(splitEu(good.join("\n")).orders.length, 4);
  assert.doesNotMatch(await read(bang, false), /Hungary\tĐóng gói thịt\t/, "không bật thì như trước"); // Ô để trống giữa bảng không đẩy ô sau sang cột khác.
  const hole = bang.map(r => [...r]); hole[2][6] = "-"; const h = (await read(hole, true)).split("\n")[2].split("\t"); assert.equal(h[7], "22/02/2027");
  for (const rows of [[["Chủ sử dụng:", "Georgiou Maria"], ["Số lượng:", "3 người"], ["Độ tuổi:", "20 - 45"], ["Lương:", "920 EUR/tháng"], ["Chỗ ở:", "miễn phí"]], [["Công ty cần tuyển lao động đi làm việc tại Hy Lạp"], ["công việc chính là thu hoạch rau quả trong nhà kính"], ["lương mỗi tháng 920 EUR, chủ lo chỗ ở cho người lao động"], ["ai quan tâm thì gửi hồ sơ về văn phòng trước ngày 20"]]]) assert.equal(await read(rows, true), await read(rows, false));
});

test("Tệp Excel đời cũ .xls: chỉ web hai tab đọc; tệp hỏng, tệp lạ báo rõ", async t => {
  const { BANG } = require("./mau-don"), file = BANG.find(b => b.file).file, more = new FileReader({ ocr, more: true }), cu = new FileReader({ ocr }); t.after(() => Promise.all([more.stop(), cu.stop()]));
  const r = await more.read(file, "ds.xls"); assert.equal(r.kind, "xls"); assert.equal(r.text.split("\n").length, 6); assert.match(r.text, /Xưởng Tre Mẫu\tĐóng gói thực phẩm\t10 nữ/); await assert.rejects(cu.read(file, "ds.xls"), /xlsx/, "web chính vẫn nhắc lưu thành .xlsx");
  const web = await more.read(Buffer.from("<html><meta charset=utf-8><table><tr><th>Nước</th><th>Công việc</th><th>Lương</th></tr><tr><td>Ba Lan</td><td>Thợ hàn</td><td>1.200 EUR</td></tr></table></html>"), "xuat.xls"); assert.match(web.text, /Ba Lan\tThợ hàn\t1\.200 EUR/); // nhiều phần mềm xuất ra .xls mà thật ra là trang web
  for (const n of [600, 1500, 3000]) await assert.rejects(more.read(file.subarray(0, n), "cut.xls"), e => e.status >= 400 && e.status < 500); const bad = Buffer.from(file); bad.fill(0xff, 512, 1024); await assert.rejects(more.read(bad, "hong.xls"), e => e.status >= 400 && e.status < 500);
});
