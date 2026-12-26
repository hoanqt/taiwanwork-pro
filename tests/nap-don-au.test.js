/** Nạp đơn châu Âu: đọc tin và tệp, tạo đơn chờ duyệt, nhóm Zalo riêng của bên Châu Âu. Mọi tên, số trong tệp này đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { FileReader, kindOf } = require("../server/europe/reader");
const { parseEu, splitEu, fixOcr, personalPaper, otherMarket } = require("../server/europe/parser");
const { attachmentOf, download } = require("../server/zalo/files");
const { mapMessage } = require("../server/zalo/zca-adapter");
const { FakeZalo, msg } = require("./zalo-gia");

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

// ---------- Tạo tệp thử ngay trong bộ nhớ ----------
const crcOf = b => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
/** Tệp zip không nén, đủ cho Word. */
function zip(files) {
  const body = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crcOf(d), 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); h.copy(c, 16, 14, 28); c.writeUInt32LE(at, 42); body.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dir.length / 2, 8); end.writeUInt16LE(dir.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16); return Buffer.concat([...body, cd, end]);
}
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"), P = s => `<w:p><w:r><w:t xml:space="preserve">${esc(s)}</w:t></w:r></w:p>`;
/** Mỗi dòng là một đoạn; dòng có tab thành một hàng của bảng. */
function docx(text) {
  const rows = l => `<w:tbl>${l.map(r => `<w:tr>${r.split("\t").map(c => `<w:tc>${c.split("\n").map(P).join("")}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`, out = []; let t = [];
  for (const l of text.split("\n")) { if (l.includes("\t")) { t.push(l); continue; } if (t.length) out.push(rows(t.splice(0))); out.push(P(l)); } if (t.length) out.push(rows(t));
  return zip({ "[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${out.join("")}</w:body></w:document>` });
}
/** PDF một trang, chữ không dấu vì phông chuẩn của PDF không có chữ Việt. */
function pdf(lines, size = 12) {
  const s = `BT /F1 ${size} Tf ${size * 1.6} TL 50 780 Td ${lines.map(l => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`, obj = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", `<</Length ${s.length}>>\nstream\n${s}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let out = "%PDF-1.4\n"; const at = obj.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; }), x = out.length;
  return Buffer.from(`${out}xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${at.map(p => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`, "latin1");
}
/** Ảnh giả: phần đầu là PNG thật, phần sau là chữ mà bộ đọc ảnh giả sẽ trả ra. */
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000100000001008020000009091683600000000", "hex"), anh = text => Buffer.concat([PNG, Buffer.from(text)]);
const ocr = async buf => ({ text: buf.subarray(PNG.length).toString(), confidence: 80 });

async function boot(t, { fakeOcr = ocr, allow = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-nap-")), errors = [], zalo = new FakeZalo();
  const sys = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: zalo, model: null, ocr: fakeOcr, env: {}, log: (...a) => errors.push(a.map(String).join(" ")), zaloOptions: { pageDelayMs: 0, retryMs: [20] } });
  const app = createApp(sys), server = app.listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  const root = `http://127.0.0.1:${server.address().port}`, w = { sys, dir, zalo, errors, tk: {}, u: {} };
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
  assert.match(o.city, /Ierapetra/); assert.match(o.contract_text, /09 tháng/); assert.deepEqual(docs, DOCS); assert.doesNotMatch(JSON.stringify(o), /0900000123/);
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
  assert.ok(personalPaper(HO_CHIEU)); assert.ok(!personalPaper(HY_LAP())); assert.ok(otherMarket("MS 7101 Đài Loan\nCông ty: Xưởng Thử\nĐịa điểm: Đào Viên\nSố lượng: 8 nam\nLương cơ bản 30.900 đài tệ")); assert.ok(!otherMarket(HY_LAP()));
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
  assert.equal((await w.call("GET", `/admin/eu/files/${id}/content`, { as: "dl" })).status, 403); assert.equal((await w.call("GET", `/admin/eu/files/${id}/content`)).status, 401);
  // Danh sách đơn không kèm tin gốc; khách không thấy gì của phần nạp đơn.
  assert.doesNotMatch(JSON.stringify(await w.orders()), /raw_text|Liên hệ: 0900/); await w.call("PATCH", "/admin/settings", { as: "sa", body: { eu_enabled: true } }); assert.equal((await w.call("GET", "/public/eu/orders")).data.orders.length, 0);
  assert.equal((await w.call("POST", `/admin/eu/orders/${oid}/publish`, { as: "auQL" })).status, 200); const pub = JSON.stringify((await w.call("GET", "/public/eu/orders")).data); assert.match(pub, /Phiếu lý lịch tư pháp số 2/); assert.doesNotMatch(pub, /raw_text|read_json|sender_name|group_|Hy Lạp tháng 12/);
  assert.match((await w.call("GET", `/admin/eu/orders/${oid}/ctv`, { as: "au" })).data.text, /GIẤY TỜ HỒ SƠ YÊU CẦU\n1\. Hộ chiếu còn hạn tối thiểu 36 tháng\n2\. Phiếu/);
  assert.match((await w.call("POST", "/agent", { body: { market: "chau_au", persona: "lao_dong", message: "cần giấy tờ gì", context: { focus_id: oid } } })).data.reply || "", /lý lịch tư pháp/);
  // Đúng tệp đó thì không đọc lại; tệp khác cùng nội dung thì chỉ về đơn đã có.
  const again = await w.send("auQL", "bản khác tên.docx", docx(HY_LAP())); assert.equal(again.status, 200); assert.equal(again.data.again, true);
  const [g] = await w.wait((await w.send("auQL", "ảnh chụp.png", anh(HY_LAP()))).data.file.id); assert.deepEqual([g.ocr, g.items[0].result, g.items[0].order_id], [true, "duplicate", oid]); assert.equal((await w.orders()).length, 1);
  // Ảnh có đơn khác: tạo mới, kèm lời nhắc so lại số vì chữ đọc từ ảnh.
  const [h] = await w.wait((await w.send("au", "ba lan.png", anh(BA_LAN))).data.file.id), b = h.items[0].order; assert.deepEqual([b.country, b.status], ["Ba Lan", "pending"]); assert.ok(b.warnings.some(x => /ảnh/.test(x)));
  assert.equal((await w.send("auXem", "x.docx", docx(HY_LAP()))).status, 403); const odd = await w.send("au", "x.exe", Buffer.from("MZ gì đó")); assert.equal(odd.status, 400); assert.match(odd.data.error, /Loại tệp này chưa đọc được/);
});

test("Tệp không có đơn, giấy tờ cá nhân, nhiều trang và tin dán vào", async t => {
  const w = await boot(t), disk = () => fs.readdirSync(path.join(w.dir, "tep-chau-au")).length;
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
  assert.ok(list.every(o => o.status === "pending" && o.source === "zalo" && o.group_name === "Nhóm Âu Thử" && o.sender_name === "Chị Đầu Mối" && o.officer_id === w.u.au.id && o.supplier === "other")); assert.deepEqual(by("Georgiou Maria").docs, ["Hộ chiếu", "Ảnh 4x6"]); assert.deepEqual(by("Papadopoulos Nikos").docs, DOCS); assert.equal(by("Ba Lan").total_slots, 15);
  assert.equal(fs.readdirSync(path.join(w.dir, "tep-chau-au")).length, 3, "chỉ giữ tệp ra đơn"); assert.doesNotMatch(JSON.stringify(s), /NGUYỄN VĂN THỬ/); assert.match(s.items.find(i => i.result === "error").reason, /Không tải được tệp/);
  // Quét lại: chỉ thử lại tệp tải hỏng, đủ ba lần thì thôi. Tin cũ không tạo đơn lần nữa.
  await w.scan(); await w.scan(); const last = await w.scan(); assert.equal(last.total.messages, 0); assert.equal(w.zalo.downloads.filter(u => /mat\.pdf/.test(u)).length, 3); assert.equal((await w.orders()).length, 3);
  // Tin đăng lại trong nhóm: về đơn cũ. Bên Đài Loan không có tin nào của nhóm này.
  w.zalo.session.h.onMessage(msg("g2", BA_LAN, 0)); w.zalo.session.h.onMessage(msg("la", BA_LAN, 0)); const r = await w.scan(); assert.deepEqual([r.total.messages, r.total.orders, r.total.duplicate], [1, 0, 1]);
  assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM zalo_messages WHERE group_id='g2'").n, 0); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM eu_messages WHERE group_id<>'g2'").n, 0); assert.equal((await w.call("GET", "/admin/eu/scans", { as: "dl" })).status, 403);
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
