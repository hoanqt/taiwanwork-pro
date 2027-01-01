/** Bài đăng, ảnh giới thiệu đơn và kho mẫu. Chỉ web hai tab có. Tên, số trong bài đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), vm = require("vm");
const { moWeb } = require("./mo-web");
const { boot, lock, mark, ok } = require("./ba-can-bo");
const { TIN } = require("./mau-don");
const { matrix } = require("../server/qr");
const { POSTS, IMAGES, UNKNOWN } = require("../server/posts");

const AT = { dai_loan: "/admin", chau_au: "/admin/eu" }, BOSS = { dai_loan: "ql", chau_au: "auQL" }, GUI = path.join(__dirname, "..", "public-hai-ben"), later = t => t.replace(/20(2[6-9])\b/g, "2099");
async function make(w, side, text) { const r = ok(await w.call("POST", `${AT[side]}/intake/paste`, { as: BOSS[side], body: { text: later(text) } })), o = r.items[0].order; const p = await w.call("POST", `${AT[side]}/orders/${o.id}/publish`, { as: BOSS[side], body: { compared: true, force: true } }); return p.status < 300 ? o : null; }
const kit = async (w, side, id, as = BOSS[side], q = "") => ok(await w.call("GET", `${AT[side]}/orders/${id}/posts${q}`, { as })), every = r => Object.values(r.posts).flat().map(p => p.text);
const nums = s => (String(s).replace(/https?:\/\/\S+|\d+ giây/g, " ").match(/\d[\d.,]*\d|\d/g) || []).map(x => x.replace(/[.,]/g, ""));

test("Không số nào trong bài và ảnh khác với đơn khách đang thấy, ở cả hai bên", async t => {
  const w = await moWeb(t); let n = 0;
  for (const [i, m] of TIN.entries()) {
    const side = m.side || (/Đài|đài loan/i.test(m.text) ? "dai_loan" : "chau_au"); let o; try { o = await make(w, side, m.text); } catch { continue; } if (!o) continue; n++;
    const pub = ok(await w.call("GET", side === "chau_au" ? "/public/eu/orders" : "/public/orders")).orders.find(x => x.id === o.id), me = ok(await w.call("GET", "/auth/me", { as: BOSS[side] })).user; assert.ok(pub, "đơn phải đang hiện cho khách");
    const r = await kit(w, side, o.id), has = new Set(nums(JSON.stringify([pub, w.sys[side === "chau_au" ? "euOrders" : "orders"].byId(o.id).health_text || ""]).replace(/[-T:]/g, " "))); for (const d of JSON.stringify(pub).match(/20\d\d-\d\d-\d\d/g) || []) for (const x of d.split("-")) { has.add(x); has.add(String(Number(x))); }
    for (const k of ["height_male", "height_female"]) if (pub[k] > 100) has.add("1").add(String(pub[k]).slice(1)); // 160 viết thành 1m60
    const co = ok(await w.call("GET", "/public/meta")).company || {}; for (const x of nums(`${me.phone} ${co.license_no || ""} ${co.name || ""}`)) has.add(x); const phone = me.phone.replace(/\D/g, "");
    for (const text of [...every(r), ...r.images.map(p => p.headline), JSON.stringify(r.image)]) for (const x of nums(text.replace(/0\d{3}[ .]?\d{3}[ .]?\d{3}/g, s => (s.replace(/\D/g, "") === phone ? " " : s)))) assert.ok(has.has(x), `tin ${i}: số ${x} không có trong đơn: ${text.slice(0, 400)}`);
    if (side === "dai_loan") { assert.match(r.image.luong.so, new RegExp(pub.base_salary_ntd.toLocaleString("vi-VN").replace(".", "\\."))); assert.equal(r.image.luong.tam, !!pub.salary_assumed); }
    assert.equal(Object.fromEntries(r.image.dong)["Tuyển"].split(" ")[0], pub.total_slots ? String(pub.total_slots) : Object.fromEntries(r.image.dong)["Tuyển"].split(" ")[0]);
    for (const text of every(r)) { assert.doesNotMatch(text, /undefined|null|\bfalse\b|\{\w+\}|NaN/); assert.ok(!o.code || !text.includes(o.code), "bài có mã đơn"); } assert.ok(!JSON.stringify(r).includes(`"${o.code}"`));
  }
  assert.ok(n >= 15, `mới thử được ${n} đơn`);
});

test("Ô thiếu ghi \"liên hệ để biết\", lương tạm ghi luôn có chữ tạm ghi, lời nhắc cho cán bộ", async t => {
  const w = await moWeb(t), id = ok(await w.call("POST", "/admin/orders", { as: "ql", body: { title: "Đơn thiếu", company_name: "Xưởng Thiếu", industry: "Công xưởng", region: "Đài Nam", total_slots: 3, fee_internal: "49 + pp", internal_note: "GHICHURIENG" } })).order.id; w.sys.db.run("UPDATE orders SET base_salary_ntd=30900, salary_assumed=1 WHERE id=?", id);
  assert.equal((await w.call("GET", `/admin/orders/${id}/posts`, { as: "ql" })).status, 409, "đơn chưa đăng mà đã có bài"); ok(await w.call("POST", `/admin/orders/${id}/publish`, { as: "ql", body: { force: true } }));
  const r = await kit(w, "dai_loan", id); for (const text of every(r)) { assert.ok(text.includes(UNKNOWN), "thiếu mà không nói"); assert.ok(!/30\.900/.test(text) || /tạm ghi/.test(text), text); }
  assert.ok(r.posts.facebook[0].text.includes("Chi phí: liên hệ để biết")); assert.ok(!/ăn ở:.*false/i.test(every(r).join("\n"))); assert.ok(r.image.luong.tam && /tạm ghi/.test(r.image.luong.ghi)); assert.ok(r.notes.some(x => x.includes("phí")) && r.notes.some(x => x.includes("tạm ghi")) && r.notes.some(x => x.includes("trực tiếp tuyển")));
  assert.doesNotMatch(JSON.stringify(r), /49 \+ pp|GHICHURIENG|TW-0/);
  const no = await kit(w, "dai_loan", id, "ql", "?zalo=0"), phone = r.me.phone; assert.equal(no.image.so_zalo, ""); assert.ok(!every(no).join("").replace(/\s/g, "").includes(phone)); assert.ok(every(r).join("").replace(/[\s.]/g, "").includes(phone));
  ok(await w.call("POST", `/admin/orders/${id}/close`, { as: "ql" })); assert.equal((await w.call("GET", `/admin/orders/${id}/posts`, { as: "ql" })).status, 409, "đơn ngừng tuyển vẫn ra bài");
});

test("Bật khóa nguồn đơn: bài của đơn người khác không lộ nguồn; mã QR và đường dẫn đúng đơn đó", async t => {
  const w = await boot(t); await lock(w, true);
  for (const side of ["dai_loan", "chau_au"]) {
    const x = w.x[side]; for (const k of ["A", "B"]) for (const id of [x.hand[k], x.read[k], x.zalo[k]]) {
      const st = (await w.call("POST", `${AT[side]}/orders/${id}/publish`, { as: "sa", body: { force: true, compared: true } })).status; if (st > 299) continue; const r = await kit(w, side, id, x.as("B"));
      assert.doesNotMatch(JSON.stringify(r).replace(/"notes":\[.*?\]/, ""), /NHOMKIN|NGUOIGUI|TEPGOC|NGUONTAY|DAUMOI|PHINOIBO|GHICHU/i, "lộ nguồn"); if (k === "A") assert.doesNotMatch(JSON.stringify(r.notes), mark("A"));
      assert.ok(r.order.url.endsWith(`/hai-ben${side === "chau_au" ? "/chau-au" : ""}/don/${id}`)); assert.deepEqual(r.qr, matrix(r.order.url).map(y => y.join(""))); for (const text of every(r)) for (const u of text.match(/https?:\/\/\S+/g) || []) assert.ok(u.split("#")[0] === r.order.url || u === `https://zalo.me/${r.me.phone}`, `đường dẫn lạ ${u}`);
      assert.equal(r.me.name, w.u[x.as("B")].name); if (k === "A") assert.ok(r.notes.some(n => n.includes("phụ trách")), "không nhắc đơn của người khác");
    }
  }
  assert.equal((await w.call("GET", `/admin/eu/orders/${w.x.chau_au.hand.A}/posts`, { as: "dai_loan_A" })).status, 404);
});

test("Kho mẫu: thêm, sửa, tắt; câu hứa chắc, hoa hồng, số viết sẵn và chữ thay lạ bị từ chối", async t => {
  const w = await moWeb(t), g = async () => ok(await w.call("GET", "/admin/post-kit", { as: "sa" })), put = body => w.call("PUT", "/admin/post-kit", { as: "sa", body }), a = await g();
  for (const [c, l] of Object.entries(POSTS)) { assert.ok(l.length >= 3 && l.length <= 5, `${c} phải có 3 đến 5 bản`); assert.deepEqual(a.lacks[c].flat(), [], `mẫu ${c} thiếu phần`); } assert.ok(IMAGES.length >= 3);
  for (const as of ["ql", "auQL"]) for (const [m, u] of [["GET", ""], ["PUT", ""], ["POST", "/preview"]]) assert.equal((await w.call(m, `/admin/post-kit${u}`, { as, ...(m === "GET" ? {} : { body: {} }) })).status, 403);
  const with_ = (text, more = {}) => ({ ...a.kit, zalo: [{ title: "Mẫu thử", text, on: true }], ...more });
  for (const bad of ["{ten} bao đậu, liên hệ {so_zalo} nhé", "{ten} cam kết bay ngay {so_zalo}", "{ten} giới thiệu có hoa hồng {so_zalo}", "{ten} lương 30.900 mỗi tháng {so_zalo}", "{ten} gọi 0900000123 ngay hôm nay", "{ten} nguồn {nguon} {so_zalo} nhé", "ngắn"]) assert.equal((await put(with_(bad))).status, 400, bad);
  assert.equal((await put(with_("{ten} tại {noi}, gọi {so_zalo}", { logo: "data:text/html;base64,AAAA" }))).status, 400); assert.equal((await put(with_("{ten} tại {noi}, gọi {so_zalo}", { main: "red" }))).status, 400);
  const s = ok(await put(with_("{ten} tại {noi}\nLương: {luong}\nGọi {so_zalo}", { main: "#123456", facebook: a.kit.facebook.map((p, i) => ({ ...p, on: i === 0 })) }))); assert.equal(s.kit.version, a.kit.version + 1); assert.ok(s.lacks.zalo[0].includes("chi phí") || s.lacks.zalo[0].length >= 3); assert.equal((await put(a.kit)).status, 409, "bản cũ đè lên bản mới");
  const o = await make(w, "dai_loan", TIN[1].text), r = await kit(w, "dai_loan", o.id); assert.equal(r.posts.facebook.length, 1); assert.equal(r.posts.zalo.length, 1); assert.match(r.posts.zalo[0].text, /Lương: 31\.500/); assert.equal(r.brand.main, "#123456");
  const log = JSON.stringify(ok(await w.call("GET", "/admin/audit", { as: "sa" }))); assert.match(log, /Sửa kho mẫu bài đăng/); const v = ok(await w.call("POST", "/admin/post-kit/preview", { as: "sa", body: { side: "dai_loan", text: "{ten} {luong}" } })); assert.match(v.text, /31\.500/);
});

test("Bản đồ trong ảnh có đủ mọi vùng, mọi nước của bản đồ trên web; máy vẽ không tự tải gì từ nơi khác", () => {
  const src = fs.readFileSync(path.join(GUI, "ve-anh.js"), "utf8"), win = {}; vm.runInNewContext(src, { window: win, document: { currentScript: { src: "http://x/hai-ben/ve-anh.js" } }, location: { href: "http://x/hai-ben/" }, URL, fetch: () => {}, FontFace: function () {} }); const { readMap, SIZES } = win.TWVeAnh; assert.deepEqual(Object.values(SIZES).map(x => x.slice(0, 2).join("x")).sort(), ["1080x1080", "1080x1920", "1920x1080"]);
  const eu = readMap(fs.readFileSync(path.join(GUI, "ban-do-au.js"), "utf8"), "chau_au"), list = Array.isArray(eu) ? eu : Object.keys(eu.land || eu); const { EUROPE } = require("../server/europe/constants"); for (const c of EUROPE) assert.ok(list.includes(c) || list.some(x => x.ten === c || x[0] === c), `thiếu ${c}`);
  assert.doesNotMatch(src, /https?:\/\/(?!www\.w3\.org)/);
});

test("Trang khách mở từ bài đăng thì vào thẳng đơn và form; web chính không có phần này", async () => {
  const chung = fs.readFileSync(path.join(GUI, "khach-chung.js"), "utf8"), don = fs.readFileSync(path.join(GUI, "don-hang.js"), "utf8"); assert.match(chung, /reg = location\.hash === "#dang-ky" && LEAD_FORM\.enabled[\s\S]{0,260}reg && openLead/); assert.match(don, /T\.BD && o\.status === "published"/);
  assert.ok(!fs.existsSync(path.join(GUI, "..", "public", "bai-dang.js")) && !/bai-dang|ve-anh/.test(fs.readFileSync(path.join(GUI, "..", "public", "admin.html"), "utf8")));
  const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "tw-bd-")), { createSystem } = require("../server/system"), { createApp } = require("../server/app"), { loadConfig } = require("../server/config"), { FakeZalo } = require("./zalo-gia");
  const sys = createSystem({ ...loadConfig({}), dataDir: tmp }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} }); assert.equal(sys.posts, null); assert.deepEqual(createApp(sys).locals.routes.filter(r => /\/posts$|post-kit/.test(r.url)), []); await sys.stop(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
});
