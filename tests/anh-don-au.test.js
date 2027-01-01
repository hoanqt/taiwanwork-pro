/** Ảnh, PDF đơn hàng hiện cho khách ở tab Châu Âu: soi trước khi cho xem, gỡ thông tin ẩn trong ảnh, ai xem được gì, cán bộ bật tắt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const jpeg = require("jpeg-js");
const { flagsOf } = require("../server/europe/guest-files");
const { makePics } = require("../server/europe/guest-pic");
const { moWeb } = require("./mo-web");
const { docx, pdfBang, anh } = require("./tep-mau");

const DON = "THÔNG BÁO TUYỂN DỤNG\nNước: Ba Lan\nCông việc: Đóng gói thực phẩm trong nhà máy\nSố lượng: 10 nam\nTuổi: 20-45\nLương: 1.100 euro/tháng\nHợp đồng: 2 năm\nChỗ ở: miễn phí", at = "/admin/eu";

test("Soi tệp trước khi cho khách xem: giữ tệp có phí, số lạ, tên công ty khác, chữ mờ; không giữ nhầm", () => {
  const own = { phones: ["0900000009"], links: ["vidu.vn"], names: ["Công ty cổ phần Đào tạo nhân lực Ví Dụ"] }, see = l => flagsOf(`${DON}\n${l}`, own).join();
  for (const l of ["Chi phí: 5.000 euro", "Phí 49 + pp", "Đặt cọc 10tr", "Phí trọn gói 6000 euro", "Thu phí dịch vụ theo quy định", "Đợt 1: nộp 20 triệu", "Đóng trước 500 euro", "Hoa hồng CTV 5tr"]) assert.equal(see(l), "fee", l);
  for (const l of ["Hotline 0900000123", `Liên hệ ${["0900", "000", "123"].join(".")}`, "https://la.vn/x", "Zalo: zalo.me/0900000123"]) assert.equal(see(l), "phone", l);
  assert.equal(see("Công ty TNHH Nhân Lực Khác thông báo"), "firm"); assert.equal(flagsOf("mờ quá", own).join(), "faint");
  for (const l of ["Miễn phí 100% chi phí chỗ ở", "Công nhân tự túc chi phí ăn uống 150 euro", "Phụ phí 0,5 euro/bữa", "- Đóng gói: 765 euro", "rửa cốc chén", "Hỗ trợ chi phí đi lại 50 euro", "Miễn phí dịch vụ", "Thu nhập 30 triệu", `Hotline ${["0900", "000", "009"].join(" ")}`, "Website: www.vidu.vn", "Công ty cổ phần Đào tạo nhân lực Ví Dụ thông báo", "Số phiếu 2026-00001/QLLĐNN-ĐKHĐ ngày 12/11/2026"]) assert.equal(see(l), "", l);
});

test("Ảnh cho khách: gỡ vị trí chụp, tên máy; xoay đúng chiều; ảnh lớn thì thu lại", async () => {
  const W = 40, H = 24, raw = Buffer.alloc(W * H * 4, 255); for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) raw.set([200, 0, 0, 255], (y * W + x) * 4);
  // Phần EXIF giả: hướng xoay 6 (chụp dọc) và một dòng chữ không được lọt ra ngoài.
  const tiff = Buffer.concat([Buffer.from("49492a0008000000010012010300010000000600000000000000", "hex"), Buffer.from("GPS-BI-MAT-21.0278")]), body = Buffer.concat([Buffer.from("Exif\0\0"), tiff]), head = Buffer.alloc(4); head.writeUInt16BE(0xffe1, 0); head.writeUInt16BE(body.length + 2, 2);
  const b = jpeg.encode({ data: raw, width: W, height: H }, 90).data, shot = Buffer.concat([b.subarray(0, 2), head, body, b.subarray(2), Buffer.from("DUOI-BI-MAT")]);
  const r = await makePics({ kind: "jpg", buf: shot, small: true }), out = Buffer.from(r.data); assert.deepEqual([r.w, r.h], [H, W]); assert.doesNotMatch(out.toString("latin1"), /BI-MAT|Exif/);
  const big = jpeg.encode({ data: Buffer.alloc(2400 * 300 * 4, 200), width: 2400, height: 300 }, 60).data, s = await makePics({ kind: "jpg", buf: big, small: true }); assert.ok(s.w <= 1600 && s.small, `${s.w}x${s.h}`);
  await assert.rejects(makePics({ kind: "jpg", buf: Buffer.from("khong phai anh"), small: true }));
});

const boot = async t => {
  const w = await moWeb(t); w.files = async (id, as = "au") => (await w.call("GET", `${at}/orders/${id}/files`, { as })).data.files;
  w.ready = async id => { for (let i = 0; i < 400; i++) { const l = await w.files(id); if (l.every(f => f.guest.state !== "cho")) return l; await new Promise(r => setTimeout(r, 20)); } throw new Error("làm ảnh cho khách quá lâu"); };
  w.list = async () => (await w.call("GET", "/public/eu/orders")).data.orders; w.pic = (id, f, n = 1, as) => w.call("GET", `/public/eu/orders/${id}/tep/${f}/${n}`, { as });
  w.put = async (id, name, raw, as = "au") => w.call("POST", `${at}/orders/${id}/files?name=${encodeURIComponent(name)}`, { as, raw });
  const [f] = await w.wait((await w.send("au", "Zalo chi Bi Mat.png", anh(DON), at)).data.file.id, "au", at); w.id = f.items[0].order_id; w.f = f.id; await w.ready(w.id); return w;
};

test("Khách chỉ xem được ảnh của đơn đang đăng, không thấy tên tệp; cán bộ ẩn thì mất ngay", async t => {
  const w = await boot(t), { id, f } = w; assert.equal((await w.pic(id, f)).status, 404, "đơn chờ duyệt thì chưa ai xem được"); assert.equal((await w.pic(id, f, 1, "au")).status, 404);
  assert.equal((await w.call("POST", `${at}/orders/${id}/publish`, { as: "auQL" })).status, 200); const [o] = await w.list(); assert.deepEqual(o.pics.map(p => [p.id, p.kind, p.pages.length]), [[f, "anh", 1]]); assert.doesNotMatch(JSON.stringify(o), /Bi Mat|\.png/);
  const r = await w.pic(id, f); assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "image/jpeg"); assert.match(r.headers.get("content-security-policy"), /sandbox/); assert.doesNotMatch(r.data.toString("latin1"), /TUY/, "chỉ đưa ảnh làm lại, không đưa tệp gốc");
  for (const [a, b, n] of [[id, f, 2], [id, f, 0], [id, f, "../1"], [id, 999, 1], [999, f, 1], ["x", f, 1]]) assert.equal((await w.pic(a, b, encodeURIComponent(n))).status, 404, `${a}/${b}/${n}`);
  const html = await (await fetch(`${w.root}/chau-au/don/${id}`)).text(); assert.match(html, /anh-don\.js/); assert.doesNotMatch(html, /Bi Mat/); assert.match(await (await fetch(w.root)).text(), /anh-don\.js[\s\S]*\/khach\.js/, "tab Đài Loan cũng có phần ảnh, nạp trước trang chính");
  const set = (show, as = "auQL") => w.call("POST", `${at}/orders/${id}/files/${f}/khach`, { as, body: { show } }); assert.equal((await set(false, "ql")).status, 404); assert.equal((await set("co")).status, 400);
  assert.equal((await set(false)).data.files[0].guest.state, "an"); assert.equal((await w.pic(id, f)).status, 404); assert.deepEqual((await w.list())[0].pics || [], []); assert.equal((await set(true)).data.files[0].guest.state, "hien"); assert.equal((await w.pic(id, f)).status, 200);
  await w.call("POST", `${at}/orders/${id}/archive`, { as: "auQL" }); assert.equal((await w.pic(id, f)).status, 404, "đơn lưu trữ thì khách không xem được nữa");
});

test("Tệp có phí thì giữ lại tới khi cán bộ cho xem; đính kèm, bỏ tệp, giấy tờ cá nhân", async t => {
  const w = await boot(t), { id } = w; await w.call("POST", `${at}/orders/${id}/publish`, { as: "auQL" }); const disk = () => fs.readdirSync(path.join(w.dir, "tep-chau-au"));
  assert.equal((await w.put(id, "a.png", anh(DON), "ql")).status, 404); assert.equal((await w.put(id, "a.docx", docx(DON), "auQL")).status, 400, "Word thì khách không xem được"); assert.equal((await w.put(999, "a.png", anh(DON), "auQL")).status, 404);
  const pdf = pdfBang([["Nuoc", "Ba Lan"], ["Cong viec", "Dong goi thuc pham tai nha may, dan nhan va xep hang"], ["Chi phi", "5.000 euro"], ["Luong", "1.100 euro"]]), r = await w.put(id, "bang phi.pdf", pdf, "auQL"); assert.equal(r.status, 201, JSON.stringify(r.data));
  const held = (await w.ready(id)).find(x => x.name === "bang phi.pdf"); assert.equal(held.guest.state, "giu"); assert.match(held.guest.why.join(), /phí/); assert.equal((await w.pic(id, held.id)).status, 404); assert.equal((await w.list())[0].pics.length, 1);
  assert.equal((await w.call("GET", `${at}/files/${held.id}/khach/1`, { as: "au" })).status, 200, "cán bộ vẫn xem trước được"); await w.call("POST", `${at}/orders/${id}/files/${held.id}/khach`, { as: "auQL", body: { show: true } });
  const pics = (await w.list())[0].pics; assert.deepEqual(pics.map(p => p.kind), ["anh", "pdf"]); assert.equal((await w.pic(id, held.id)).status, 200);
  assert.equal((await w.call("DELETE", `${at}/orders/${id}/files/${held.id}`, { as: "ql" })).status, 404); assert.equal((await w.call("DELETE", `${at}/orders/${id}/files/${held.id}`, { as: "auQL" })).status, 200); assert.equal((await w.pic(id, held.id)).status, 404);
  assert.ok(!(await w.files(id)).some(x => x.id === held.id)); assert.ok(disk().includes(`${held.id}.pdf`), "web hai tab giữ tệp gốc tới kỳ dọn, gỡ nhầm thì đính lại được");
  await w.put(id, "ho-chieu.png", anh("HỘ CHIẾU / PASSPORT\nCỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nSố hộ chiếu / Passport No: X0000000\nHọ và tên: NGUYEN VAN THU\nNgày sinh: 01/01/1990\nP<VNMNGUYEN<<VAN<THU<<<<<<<<<<<<<<<<<<<<<<<<"), "auQL");
  for (let i = 0; i < 200 && (await w.files(id)).length > 1; i++) await new Promise(x => setTimeout(x, 20)); assert.deepEqual((await w.files(id)).map(x => x.id), [w.f], "giấy tờ cá nhân bị gỡ khỏi đơn"); assert.deepEqual([...new Set(disk().map(n => Number(n.split(".")[0])))].sort(), [w.f, held.id].sort(), "ảnh giấy tờ cá nhân bị xóa hẳn");
  const log = JSON.stringify((await w.call("GET", "/admin/audit", { as: "auQL" })).data); for (const x of ["Đính kèm tệp vào đơn", "Cho khách xem tệp", "Bỏ tệp khỏi đơn"]) assert.ok(log.includes(x), x);
});
