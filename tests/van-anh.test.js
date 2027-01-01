/** Vân tay ảnh, đọc nhanh, chờ kết quả một lượt: tìm đơn bằng ảnh nhanh hơn. Chỉ web hai tab. Tên, số trong bài đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const jpeg = require("jpeg-js");
const { PNG } = require("pngjs");
const { PicPrints, printOf, readPrints, apart } = require("../server/pic-print");
const VAN = require("../public-hai-ben/van-anh.js");
const { draw } = require("../server/text-draw");
const { moWeb } = require("./mo-web");
const { anh } = require("./tep-mau");

const ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; }, nap = ms => new Promise(r => setTimeout(r, ms));
const DON = (o = {}) => `Công ty: ${o.boss || "Xưởng Thử Nghiệm"}\nCông việc: ${o.job || "đứng máy ép nhựa, đóng gói, kiểm hàng, xếp thùng lên kệ, vệ sinh máy cuối ca"}\nĐịa điểm: ${o.at || "Đài Trung"}\nSố lượng: ${o.n || 3} nam\nĐộ tuổi: 20-40\nLương cơ bản: ${o.pay || "30.900"}${o.more || "\nTăng ca: 2 giờ một ngày\nĂn ở: trừ 2.500, ở ký túc xá"}`;
/** Ảnh trong bộ nhớ: { width, height, data } bốn byte một điểm. */
const pic = buf => PNG.sync.read(buf);
/** Thu nhỏ rồi nén như Zalo làm khi gửi ảnh. */
function zalo(p, width, quality) {
  const k = p.width / width, height = Math.round(p.height / k), data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 4; c++) { let s = 0, n = 0; for (let v = Math.floor(y * k); v < Math.max(Math.floor(y * k) + 1, Math.min(p.height, Math.floor((y + 1) * k))); v++) for (let u = Math.floor(x * k); u < Math.max(Math.floor(x * k) + 1, Math.min(p.width, Math.floor((x + 1) * k))); u++) { s += p.data[(v * p.width + u) * 4 + c]; n++; } data[(y * width + x) * 4 + c] = Math.round(s / n); }
  return jpeg.decode(jpeg.encode({ width, height, data }, quality).data, { useTArray: true, formatAsRGBA: true });
}
/** Ảnh chụp màn hình lúc đang xem ảnh: nền đen trên dưới, có thanh giờ màu trắng trên cùng. */
function screen(p, top, low, side = 0) { const width = p.width + side * 2, height = p.height + top + low, data = Buffer.alloc(width * height * 4); for (let i = 3; i < data.length; i += 4) data[i] = 255; for (let x = 20; x < 120; x++) for (let y = 10; y < 24; y++) data.fill(255, (y * width + x) * 4, (y * width + x) * 4 + 3); for (let y = 0; y < p.height; y++) Buffer.from(p.data.buffer, p.data.byteOffset, p.data.length).copy(data, ((y + top) * width + side) * 4, y * p.width * 4, (y + 1) * p.width * 4); return { width, height, data }; }
const sent = p => [{ w: p.width, h: p.height }, VAN.trim(p.data, p.width, p.height)].flatMap(x => { const v = x && VAN.printOf(p.data, p.width, x); return v ? [{ r: v.r, d: Buffer.from(v.d).toString("base64") }] : []; });

test("Máy khách và máy chủ tính ra cùng một vân tay; ảnh nén lại vẫn nhận ra, đơn khác thì không", () => {
  const a = pic(draw(DON()).data), b = pic(draw(DON({ boss: "Trại Nấm Mẫu", job: "trồng nấm", at: "Đài Nam", more: "\nHợp đồng: 3 năm\nThi tuyển: gửi form\nNghỉ chủ nhật\nCó xe đưa đón tới chỗ làm" })).data), va = printOf(a), vb = printOf(b);
  const c = VAN.printOf(a.data, a.width, { w: a.width, h: a.height }); assert.equal(c.r, va.r); assert.deepEqual([...c.d].map((v, i) => Math.abs(v - va.d[i])).filter(x => x > 1), [], "hai nơi tính lệch nhau");
  for (const [w, q] of [[720, 60], [540, 75], [960, 40]]) { const z = printOf(zalo(a, w, q)); assert.ok(apart(va, z) < 5, `${w}: ${apart(va, z)}`); assert.ok(apart(vb, z) > 13); }
  const shot = screen(zalo(a, 720, 60), 300, 400), list = readPrints(sent(shot)); assert.equal(list.length, 2); assert.ok(Math.min(...list.map(x => apart(va, x))) < 6, "ảnh chụp màn hình có nền đen"); assert.equal(VAN.trim(a.data, a.width, a.height), null, "ảnh không có nền đen thì không cắt");
});

test("Vân tay sai dạng, ảnh trơn một màu thì bỏ qua", () => {
  const flat = Buffer.alloc(2048, 250).toString("base64"), fine = Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 7) % 256)).toString("base64");
  for (const bad of [null, "x", {}, [1, null], [{ r: 1 }], [{ r: 1, d: 5 }], [{ r: "x", d: fine }], [{ r: 99, d: fine }], [{ r: 1, d: "ngan" }], [{ r: 1, d: "A".repeat(9000) }], [{ r: 1, d: flat }]]) assert.deepEqual(readPrints(bad), [], JSON.stringify(bad).slice(0, 60)); assert.equal(readPrints([{ r: 1, d: fine }, { r: 1, d: fine }, { r: 1, d: fine }]).length, 2, "nhận nhiều nhất hai vân tay");
});

test("Khách, cán bộ dán đúng ảnh trên web: ra đơn ngay, đúng quyền; ẩn ảnh, gỡ đơn thì khách không tìm ra nữa", async t => {
  const w = await moWeb(t), S = { as: "ql" }, { prints, textPics } = w.sys, make = async o => { const id = ok(await w.call("POST", "/admin/intake/paste", { ...S, body: { text: DON(o) } })).items[0].order_id; ok(await w.call("POST", `/admin/orders/${id}/publish`, { ...S, body: { compared: true } })); return id; };
  const one = await make(), two = await make({ boss: "Trại Nấm Mẫu", job: "trồng nấm, hái nấm, đóng khay", at: "Đài Nam", pay: "31.200" }); await textPics.sweep(); assert.equal(await prints.sweep(), 2); assert.equal(await prints.sweep(), 0, "không làm lại");
  const fileOf = async id => ok(await w.call("GET", `/admin/orders/${id}`, S)).order.files[0].id, f = await fileOf(one), img = (await w.call("GET", `/public/orders/${one}/tep/${f}/1`)).data, mine = sent(zalo(pic(img), 720, 55)), ask = (body = {}) => w.call("POST", "/public/find-print", { body: { market: "dai_loan", prints: mine, ...body } }).then(ok), staff = (as, base = "/admin") => w.call("POST", `${base}/find-print`, { as, body: { prints: mine } });
  const r = await ask(); assert.equal(r.found, "dung"); assert.equal(r.items[0].order.id, one); assert.ok(r.items[0].sure && r.items[0].percent >= 95); assert.match(r.reply, /Đúng đơn này/); assert.doesNotMatch(JSON.stringify(r), /"code"|raw_text|source_name|fee_internal/);
  assert.equal((await ask({ market: "chau_au", persona: "ctv" })).items[0].order.id, one, "đang ở tab bên kia vẫn tìm ra"); assert.deepEqual(await ask({ prints: [] }), { found: null }); assert.deepEqual(await ask({ prints: "x" }), { found: null });
  const s = ok(await staff("cb")); assert.equal(s.groups[0].found[0].id, one); assert.equal(s.groups[0].found[0].by, "Đúng ảnh của đơn"); assert.equal(s.market, "dai_loan");
  // Cán bộ bên kia không biết đơn bên này; chưa đăng nhập thì bị từ chối.
  assert.deepEqual(ok(await staff("au", "/admin/eu")), { groups: null }); assert.equal((await staff("au")).status, 403); assert.equal((await w.call("POST", "/admin/find-print", { body: { prints: mine } })).status, 401);
  // Ảnh ẩn với khách: khách không nhận ra, cán bộ vẫn nhận ra.
  ok(await w.call("POST", `/admin/orders/${one}/files/${f}/khach`, { ...S, body: { show: false } })); assert.deepEqual(await ask(), { found: null }); assert.equal(ok(await staff("cb")).groups[0].found[0].id, one);
  ok(await w.call("POST", `/admin/orders/${one}/files/${f}/khach`, { ...S, body: { show: true } })); assert.equal((await ask()).found, "dung"); ok(await w.call("POST", `/admin/orders/${one}/archive`, { ...S, body: {} })); assert.deepEqual(await ask(), { found: null }, "đơn đã gỡ khỏi web"); assert.equal(ok(await staff("cb")).groups[0].found[0].status, "archived");
  // Vân tay nằm cạnh tệp gốc và mất theo tệp.
  const dir = path.join(w.sys.config.dataDir, "tep-dai-loan"), g = await fileOf(two); assert.ok(fs.existsSync(path.join(dir, `${g}.khach-van`))); w.sys.db.run("UPDATE orders SET raw_text=raw_text||? WHERE id=?", "\nHợp đồng: 3 năm", two); await textPics.sweep(); await prints.sweep(); assert.ok(!fs.existsSync(path.join(dir, `${g}.khach-van`))); assert.ok(fs.existsSync(path.join(dir, `${await fileOf(two)}.khach-van`)));
  const again = new PicPrints({ db: w.sys.db, sides: prints.sides }); assert.equal(await again.sweep(), 0, "mở lại web thì đọc vân tay từ đĩa");
});

test("Hai đơn chép cùng một mẫu, chỉ khác con số: vân tay không quyết định, để phần đọc chữ phân biệt", () => {
  const base = Buffer.from(Array.from({ length: 2048 }, (_, i) => (i % 32 < 20 && i % 96 < 32 ? 90 : 250))), twin = Buffer.from(base); twin[700] = 180; const p = new PicPrints({ db: null, sides: { dai_loan: { dir: "/khong-co" } } }); p.kept.dai_loan = new Map([[1, [{ r: 0.7, d: base }]], [2, [{ r: 0.7, d: twin }]]]); const s = [{ r: 0.7, d: base }];
  assert.deepEqual(p.match("dai_loan", s, [{ order_id: 5, file_id: 1 }, { order_id: 6, file_id: 2 }]), []); assert.deepEqual(p.match("dai_loan", s, [{ order_id: 5, file_id: 1 }, { order_id: 5, file_id: 2 }]), [{ order_id: 5, percent: 100 }], "một đơn đính hai bản của một ảnh"); assert.deepEqual(p.match("dai_loan", s, [{ order_id: 5, file_id: 1 }]), [{ order_id: 5, percent: 100 }]);
});

test("Bật khóa nguồn đơn: nhận ra ảnh đơn của người khác thì chỉ thấy tên người phụ trách", async t => {
  const { boot, lock } = require("./ba-can-bo"), w = await boot(t, ["dai_loan"]); await w.sys.textPics.sweep(); await w.sys.prints.sweep(); const row = w.sys.db.get("SELECT f.id, l.order_id FROM tw_files f JOIN tw_order_files l ON l.file_id=f.id JOIN orders o ON o.id=l.order_id WHERE f.made='tin'"), o = w.sys.orders.byId(row.order_id), owner = w.sys.lock.owner("dai_loan", o), other = w.sys.users.byId(w.sys.db.get("SELECT id FROM users WHERE role='recruiter' AND id<>?", owner || "").id);
  // Ảnh chụp các tin mẫu gần như y hệt nhau, nên cho tệp này một vân tay riêng để chỉ thử phần che nguồn.
  const own = { r: 0.7, d: Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 97) % 251)) }; w.sys.prints._of("dai_loan").set(row.id, [own]); const saved = [{ r: own.r, d: own.d.toString("base64") }]; await lock(w, true);
  const r = w.sys.lock.as(other, () => w.sys.finder.staffPrint("dai_loan", ["dai_loan"], saved)); if (r) { const x = r.groups[0].found[0]; assert.ok(x.source_hidden); assert.equal(x.owner_name, w.sys.lock.ownerName("dai_loan", o)); assert.ok(!JSON.stringify(r).includes(o.raw_text.slice(0, 40))); } else assert.fail("không nhận ra ảnh");
});

test("Chờ kết quả một lượt: máy chủ giữ câu hỏi tới khi đọc xong; người khác không chờ ké được", async t => {
  const w = await moWeb(t); let open; const gate = new Promise(r => { open = r; }), real = w.sys.finder.reader.read.bind(w.sys.finder.reader), how = []; w.sys.finder.reader.read = async (b, n, o) => { how.push(o); await gate; return real(b, n, o); };
  const j = ok(await w.call("POST", "/public/find-pic?market=dai_loan", { raw: anh(DON()) })); assert.equal(j.status, "reading"); assert.equal((await w.call("GET", `/admin/find-file/${j.id}?cho=1`, { as: "ql" })).status, 404); assert.equal(ok(await w.call("GET", `/public/find-pic/${j.id}`)).status, "reading", "không xin chờ thì trả lời ngay");
  let done = false; const held = w.call("GET", `/public/find-pic/${j.id}?cho=1`).then(r => { done = true; return ok(r); }); await nap(60); assert.equal(done, false); open(); assert.equal((await held).status, "done"); assert.deepEqual(how[0], { first: true, quick: true }, "tìm đơn thì đọc nhanh, đọc trước việc nền");
  const c = ok(await w.call("POST", "/admin/find-file?name=a.png&mode=cv", { as: "ql", raw: anh("Họ tên: Mẫu\nTuổi 30") })); await w.call("GET", `/admin/find-file/${c.id}?cho=1`, { as: "ql" }); assert.equal(how[1].quick, false, "hồ sơ ứng viên phải đọc đủ từng ô");
});

test("Bộ đọc thật, đọc nhanh: ảnh một đơn đủ chữ để nhận ra; việc của người đang chờ chen trước việc nền", { timeout: 120000 }, async t => {
  const { FileReader } = require("../server/europe/reader"), r = new FileReader({ log: () => {}, more: true }); t.after(() => r.stop()); const text = DON({ more: "\nTăng ca: 2 giờ một ngày\nĂn ở: trừ 2.500, ở ký túc xá\nHình thức tuyển: gửi form, phỏng vấn qua Line\nHợp đồng: 3 năm\nYêu cầu: sức khỏe tốt, không hình xăm lớn\nGiờ làm: 8 giờ tới 17 giờ, thứ bảy làm nửa ngày\nCông việc thêm: bốc xếp nguyên liệu, quét xưởng, kiểm đếm hàng cuối ngày" }), order = [];
  const back = r.read(draw(text).data, "nen.png").then(() => order.push("nền 1")), last = r.read(Buffer.from("chữ thường trong tệp"), "b.txt").catch(() => {}).then(() => order.push("nền 2")), now = r.read(draw(text).data, "gap.png", { quick: true }).then(x => { order.push("người chờ"); return x; });
  const out = await now; await Promise.all([back, last]); assert.deepEqual(order, ["nền 1", "người chờ", "nền 2"]); const words = x => x.normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter(Boolean), got = new Set(words(out.text)), miss = words(text).filter(x => !got.has(x)); assert.ok(miss.length <= words(text).length * 0.08, `đọc thiếu: ${miss.join(" ")}`);
});
