/** Xem lại đơn trước khi đăng, cả hai bên: khung "Như khách xem", xem tệp gốc trong trang quản trị, đọc lại đơn từ tệp hoặc tin gốc. Mọi tên, số đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { docx, pdfBang, anh, PNG } = require("./tep-mau");
const { moWeb } = require("./mo-web");

const DL = "Công ty: Xưởng Thử Nghiệm\nCông việc: đứng máy ép nhựa, đóng gói\nĐịa điểm: Đài Trung\nSố lượng: 3 nam\nĐộ tuổi: 20-40\nLương cơ bản: 30.900\nPhí: 49 + pp\nLiên hệ: 0900000123";
const AU = "THÔNG BÁO TUYỂN DỤNG\nQuốc gia\tHy Lạp\nChủ sử dụng\tPapadopoulos Nikos\nNội dung công việc\tTrồng, chăm sóc, thu hoạch nông sản\nSố lượng\t4 người (2 nam, 2 nữ)\nĐộ tuổi\t20 - 50\nMức lương\t920 EUR/tháng\nHồ sơ dự tuyển\tHộ chiếu\nẢnh 4x6";
const PDF = () => pdfBang([["Quoc gia", "Hy Lap"], ["Cong viec", "Trong, cham soc, thu hoach, dong goi nong san\ntrong nha kinh va ngoai dong"], ["So luong", "4 nguoi (2 nam, 2 nu)"], ["Do tuoi", "20 - 50 tuoi"], ["Muc luong", "920 EUR/thang"], ["Hop dong", "09 thang"]]);
const nap = async (w, as, base, name, raw) => { const up = await w.send(as, name, raw, base); assert.equal(up.status, 202, JSON.stringify(up.data)); const [f] = await w.wait(up.data.file.id, as, base); assert.ok(f.items.length, `${name}: ${f.note}`); return f; };
const doc = async (w, as, base, id) => { const r = await w.call("POST", `${base}/orders/${id}/reread`, { as }); assert.equal(r.status, 202, JSON.stringify(r.data)); for (let i = 0; i < 400; i++) { const x = (await w.call("GET", `${base}/orders/${id}/reread`, { as })).data; if (x.status !== "reading") return x; await new Promise(k => setTimeout(k, 20)); } throw new Error("đọc lại quá lâu"); };

test("Như khách xem: đúng hệt đơn khách sẽ thấy sau khi đăng, không lộ phần nội bộ, không ghi gì", async t => {
  const w = await moWeb(t), sides = [["ql", "/admin", "/public/orders", DL, { title: "Đứng máy ép nhựa", summary: "Đứng máy ép nhựa\nĐóng gói, kiểm hàng", fee_internal: "49 + pp", source_name: "Đối tác Thử" }, "au"], ["auQL", "/admin/eu", "/public/eu/orders", AU, { title: "Thu hoạch rau", internal_note: "ghi chú kín 77", fee_internal: "20 + 3", source_name: "Đối tác Thử" }, "ql"]];
  for (const [as, base, pub, text, change, other] of sides) {
    const o = (await w.call("POST", `${base}/intake/paste`, { as, body: { text } })).data.items[0].order, kept = JSON.stringify((await w.call("GET", `${base}/orders/${o.id}`, { as })).data), body = { id: o.id, ...change };
    const seen = await w.call("POST", `${base}/orders/preview`, { as, body }); assert.equal(seen.status, 200, JSON.stringify(seen.data)); const g = seen.data.order; assert.deepEqual([g.title, g.status], [change.title, "open"]);
    assert.doesNotMatch(JSON.stringify(g), /fee_internal|internal_note|ghi chú kín|49 \+ pp|20 \+ 3|Đối tác Thử|raw_text|0900000/); assert.ok(!g.code, "khách không thấy mã đơn");
    assert.equal(JSON.stringify((await w.call("GET", `${base}/orders/${o.id}`, { as })).data), kept, "xem thử không được lưu gì"); assert.deepEqual((await w.call("GET", pub)).data.orders, []);
    assert.equal((await w.call("POST", `${base}/orders/preview`, { as: other, body })).status, 404); assert.equal((await w.call("POST", `${base}/orders/preview`, { body })).status, 401);
    // Lưu đúng những ô đó rồi đăng: khách thấy đúng như khung xem thử.
    assert.equal((await w.call("PATCH", `${base}/orders/${o.id}`, { as, body: change })).status, 200); const up = await w.call("POST", `${base}/orders/${o.id}/publish`, { as }); assert.equal(up.status, 200, JSON.stringify(up.data));
    const [real] = (await w.call("GET", pub)).data.orders, clean = x => Object.fromEntries(Object.entries(x).filter(([k]) => !/_at$/.test(k))); assert.deepEqual(clean(real), clean(g));
  }
  assert.match((await w.call("GET", "/public/orders")).data.orders[0].summary, /^Đứng máy ép nhựa\nĐóng gói, kiểm hàng$/, "xuống dòng giữ nguyên, đúng thứ tự");
});

test("Trang khung xem thử: chỉ trang của chính web nhúng được, không kèm đơn thật; các trang khác vẫn cấm nhúng", async t => {
  const w = await moWeb(t), o = (await w.call("POST", "/admin/intake/paste", { as: "ql", body: { text: DL } })).data.items[0].order; await w.call("POST", `/admin/orders/${o.id}/publish`, { as: "ql" });
  for (const url of ["/xem-thu", "/chau-au/xem-thu"]) {
    const r = await fetch(w.root + url), html = await r.text(); assert.equal(r.status, 200, url); assert.equal(r.headers.get("x-frame-options"), "SAMEORIGIN"); assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'self'/); assert.match(r.headers.get("x-robots-tag"), /noindex/);
    assert.ok(html.indexOf("xem-thu.js") > 0 && html.indexOf("xem-thu.js") < html.indexOf("config.js"), "xem-thu.js phải nạp trước mọi tệp khác"); assert.match(html, /"orders":\[\]/); assert.doesNotMatch(html, /Đứng máy ép nhựa|đứng máy ép nhựa/);
  }
  for (const url of ["/", "/chau-au", "/admin.html"]) { const r = await fetch(w.root + url), html = await r.text(); assert.equal(r.headers.get("x-frame-options"), "DENY", url); assert.match(r.headers.get("content-security-policy") || "", /frame-ancestors 'none'/, url); assert.doesNotMatch(html, /xem-thu\.js/, url); }
});

test("Xem tệp gốc ngay trong trang quản trị: Word thành chữ và bảng, PDF thành ảnh từng trang, đúng bên mới xem được", async t => {
  const w = await moWeb(t), at = "/admin/eu", word = await nap(w, "au", at, "don.docx", docx(AU)), v = await w.call("GET", `${at}/files/${word.id}/view`, { as: "au" }); assert.equal(v.status, 200);
  assert.equal(v.data.kind, "docx"); const table = v.data.blocks.find(b => b.rows); assert.deepEqual(table.rows.map(r => r[0].text), ["Quốc gia", "Chủ sử dụng", "Nội dung công việc", "Số lượng", "Độ tuổi", "Mức lương", "Hồ sơ dự tuyển"]); assert.ok(v.data.blocks.some(b => /THÔNG BÁO/.test(b.text || "")));
  const ke = await nap(w, "au", at, "bang.pdf", PDF()), p = (await w.call("GET", `${at}/files/${ke.id}/view`, { as: "au" })).data; assert.deepEqual([p.kind, p.pages], ["pdf", 1]);
  const page = await w.call("GET", `${at}/files/${ke.id}/page/1`, { as: "au" }); assert.equal(page.headers.get("content-type"), "image/png"); assert.ok(page.data.subarray(0, 8).equals(PNG.subarray(0, 8)) && page.data.length > 2000); assert.equal((await w.call("GET", `${at}/files/${ke.id}/page/2`, { as: "au" })).status, 404); assert.equal((await w.call("GET", `${at}/files/${word.id}/page/1`, { as: "au" })).status >= 400, true);
  const pic = await nap(w, "au", at, "anh.png", anh(AU.replace("Papadopoulos Nikos", "Georgiou Maria").replace("4 người (2 nam, 2 nữ)", "7 người"))); assert.equal((await w.call("GET", `${at}/files/${pic.id}/view`, { as: "au" })).data.kind, "png");
  for (const u of [`${at}/files/${word.id}/view`, `${at}/files/${ke.id}/page/1`]) { assert.equal((await w.call("GET", u, { as: "ql" })).status, 404); assert.equal((await w.call("GET", u)).status, 401); }
  // Bảng trong PDF: mỗi hàng vào đúng ô, chữ xuống dòng trong cùng một ô không bị cắt.
  const o = (await w.call("GET", `${at}/orders/${ke.items[0].order_id}`, { as: "au" })).data.order; assert.deepEqual([o.country, o.total_slots, o.age_min, o.age_max, o.salary_min, o.summary], ["Hy Lạp", 4, 20, 50, 920, "Trong, cham soc, thu hoach, dong goi nong san trong nha kinh va ngoai dong"]);
  const dl = await nap(w, "cb", "/admin", "dl.txt", Buffer.from(DL)); assert.ok((await w.call("GET", `/admin/files/${dl.id}/view`, { as: "xem" })).data.blocks.some(b => /Xưởng Thử Nghiệm/.test(b.text || ""))); assert.equal((await w.call("GET", `/admin/files/${dl.id}/view`, { as: "au" })).status, 404);
});

test("Đọc lại đơn từ tệp hoặc tin gốc: trả về các ô để người duyệt xem, không tự lưu", async t => {
  const w = await moWeb(t), at = "/admin/eu", get = async (as, base, id) => (await w.call("GET", `${base}/orders/${id}`, { as })).data.order;
  const f = await nap(w, "au", at, "hai-don.docx", docx("DANH SÁCH ĐƠN HÀNG\nSTT\tNước\tCông việc\tSố lượng\tLương\n1\tBa Lan\tThợ hàn\t5\t1200 EUR\n2\t^\tĐóng gói thực phẩm\t10\t900 EUR\n3\tSéc\tThợ sơn\t4\t1100 EUR"));
  const list = await Promise.all(f.items.map(i => get("au", at, i.order_id))); assert.deepEqual(list.map(o => [o.country, o.total_slots, o.salary_min]).sort((a, b) => a[1] - b[1]), [["Séc", 4, 1100], ["Ba Lan", 5, 1200], ["Ba Lan", 10, 900]], "ô gộp trong bảng Word áp dụng cho mọi hàng nó phủ");
  const o = list.find(x => x.total_slots === 10); assert.equal((await w.call("PATCH", `${at}/orders/${o.id}`, { as: "auQL", body: { total_slots: 99, salary_min: 950, salary_max: 950 } })).status, 200);
  const r = await doc(w, "auQL", at, o.id); assert.deepEqual([r.status, r.from, r.values.total_slots, r.values.salary_min, r.values.country], ["done", "file", 10, 900, "Ba Lan"], "tệp nhiều đơn thì lấy đúng phần của đơn này"); assert.equal((await get("auQL", at, o.id)).total_slots, 99, "chưa bấm Lưu thì đơn giữ nguyên");
  // Tin dán thì đọc lại từ tin gốc; đơn nhập tay thì không có gì để đọc lại.
  const p = (await w.call("POST", "/admin/intake/paste", { as: "ql", body: { text: DL } })).data.items[0].order; await w.call("PATCH", `/admin/orders/${p.id}`, { as: "ql", body: { company_name: "Sai Tên", total_slots: 8 } }); const q = await doc(w, "ql", "/admin", p.id); assert.deepEqual([q.from, q.values.company_name, q.values.total_slots], ["text", "Xưởng Thử Nghiệm", 3]);
  const made = await w.call("POST", "/admin/orders", { as: "ql", body: { title: "Đơn nhập tay", total_slots: 2 } }), tay = made.data.order; assert.equal(made.status, 201, JSON.stringify(made.data)); assert.equal((await w.call("POST", `/admin/orders/${tay.id}/reread`, { as: "ql" })).status, 409);
  for (const [as, no] of [["xem", 403], ["au", 404]]) assert.equal((await w.call("POST", `/admin/orders/${p.id}/reread`, { as })).status, no, as); assert.equal((await w.call("GET", `${at}/orders/${o.id}/reread`, { as: "ql" })).status, 404); assert.equal((await w.call("GET", `/admin/orders/${tay.id}/reread`, { as: "ql" })).status, 404);
});

test("Khung xem thử nối với màn hình sửa đơn: dòng khách thấy nào bấm vào cũng tới một ô có thật", () => {
  const read = (d, f) => fs.readFileSync(path.join(__dirname, "..", d, f), "utf8"), names = s => new Set([...s.matchAll(/data-o="([a-z_]+)"/g), ...s.matchAll(/(?:infoRow|rowList|\brow)\("[^\n]*?, "([a-z_]+)"\)/g), ...(/const O_DK = \{([^}]*)\}/.exec(s) || ["", ""])[1].matchAll(/: "([a-z_]+)"/g)].map(m => m[1]));
  const dl = new Set([...require("../server/orders").FIELDS, "place"]), au = new Set(require("../server/europe/orders").FIELDS);
  for (const [d, f, fields] of [["public", "khach.js", dl], ["public-hai-ben", "khach.js", dl], ["public-hai-ben", "chau-au.js", au]]) { const got = names(read(d, f)); assert.ok(got.size >= 6, `${d}/${f}: ${[...got]}`); for (const k of got) assert.ok(fields.has(k), `${d}/${f}: ${k}`); }
});
