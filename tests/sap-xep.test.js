/** Cách sắp xếp mới của web hai tab: gõ điều khách nói ra đơn hợp, soạn tin gửi khách, đăng nhập bằng khóa của máy, menu theo nhóm, nút Tìm cho người khác. Tên, số đều tự đặt. */
const test = require("node:test"), assert = require("node:assert/strict"), crypto = require("crypto"), fs = require("fs"), path = require("path");
const { moWeb } = require("./mo-web"), totp = require("../server/totp");

const PASS = "mat-ma-thu-8642", MINE = `${PASS}x`, ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; }, b64 = b => Buffer.from(b).toString("base64url"), sha = v => crypto.createHash("sha256").update(v).digest();
const doc = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

// ---------- Tìm đơn theo điều khách nói, soạn tin ----------
async function coDon(t) {
  const w = await moWeb(t), add = async (at, as, body, who) => { const o = ok(await w.call("POST", at, { as, body: { ...body, officer_id: w.u[who].id } })).order; ok(await w.call("POST", `${at}/${o.id}/publish`, { as })); return o; };
  const tw = { company_name: "Xưởng Mai", region: "Đài Trung", total_slots: 3, base_salary_ntd: 31000 };
  w.nong = await add("/admin/orders", "ql", { ...tw, title: "Trồng rau – Chương Hóa", industry: "Nông nghiệp", gender: "Nữ", age_min: 25, age_max: 45, fee_internal: "PHINOIBO 49", notes: "" }, "cb");
  w.cho = ok(await w.call("POST", "/admin/orders", { as: "ql", body: { ...tw, title: "Trồng hoa chờ duyệt", industry: "Nông nghiệp", gender: "Nữ", age_min: 20, age_max: 50 } })).order;
  w.nam = await add("/admin/orders", "ql", { ...tw, company_name: "Xưởng Sắt", region: "Đài Nam", title: "Hàn khung sắt – Đài Nam", industry: "Cơ khí, thợ hàn", gender: "Nam", age_min: 20, age_max: 30 }, "cb");
  w.au = await add("/admin/eu/orders", "auQL", { title: "Đóng gói thịt – Ba Lan", country: "Ba Lan", industry: "Chế biến thực phẩm", employer: "Xưởng Thử", total_slots: 4, salary_min: 950, currency: "EUR", internal_note: "GHICHU riêng", age_max: 45 }, "au");
  return w;
}
const look = (w, text, as = "cb", at = "/admin") => w.call("POST", `${at}/advise`, { as, body: { text } });

test("Gõ điều khách nói thì ra đơn đang đăng hợp với người đó, kèm người phụ trách, không kèm nguồn hay phí nội bộ", async t => {
  const w = await coDon(t), r = ok(await look(w, "nữ 38 tuổi muốn làm nông"));
  assert.deepEqual(r.rows.map(x => x.id), [w.nong.id], "không có đơn chờ duyệt, không có đơn chỉ tuyển nam"); assert.ok(r.who); assert.ok(r.said.length >= 3, r.said.join()); assert.equal(r.rows[0].owner_name, w.u.cb.name); assert.ok(r.rows[0].ok.length);
  assert.ok(!/PHINOIBO|GHICHU/.test(JSON.stringify(r))); assert.equal(ok(await look(w, "Phạm Thị Hoa")).n, 0, "tên người thì không phải câu tìm đơn"); assert.equal(ok(await look(w, "")).n, 0);
  const au = ok(await look(w, "nam 35 tuổi đi ba lan làm thực phẩm", "au", "/admin/eu")); assert.deepEqual(au.rows.map(x => [x.market, x.id]), [["chau_au", w.au.id]]); assert.ok(!/GHICHU/.test(JSON.stringify(au)));
  // Không đơn nào đủ: bỏ bớt ngành và nói rõ, không bỏ tuổi.
  const gan = ok(await look(w, "nữ 38 tuổi làm hàn")); assert.ok(gan.rows.every(x => x.id === w.nong.id)); if (gan.rows.length) assert.ok(gan.dropped.length, "nói rõ đã bỏ điều gì");
});

test("Tin gửi khách chỉ ghi điều đơn có ghi, không có mã đơn, phí nội bộ; đơn không còn đăng thì không soạn", async t => {
  const w = await coDon(t), letter = (ids, as = "cb", at = "/admin") => w.call("POST", `${at}/advise/letter`, { as, body: { ids } });
  const s = ok(await letter([w.nong.id, w.nam.id])).text; assert.match(s, /Trồng rau/); assert.match(s, /Hàn khung sắt/); assert.match(s, new RegExp(`/don/${w.nong.id}\\b`)); assert.ok(s.includes(w.u.cb.name)); assert.match(s, /31\.000/); assert.ok(!s.includes(w.nong.code), "không có mã đơn"); assert.ok(!/PHINOIBO|GHICHU|undefined|null|NaN/.test(s), s);
  const e = ok(await letter([w.au.id], "au", "/admin/eu")).text; assert.match(e, new RegExp(`/chau-au/don/${w.au.id}\\b`)); assert.ok(!/GHICHU|undefined|null/.test(e), e);
  assert.equal((await letter([w.cho.id])).status, 409, "đơn chờ duyệt"); assert.equal((await letter([])).status, 400); assert.equal((await letter("x")).status, 400); assert.equal((await letter([1, 2, 3, 4, 5, 6])).status, 400);
  ok(await w.call("POST", `/admin/orders/${w.nam.id}/archive`, { as: "ql" })); assert.ok(!ok(await letter([w.nong.id, w.nam.id])).text.includes("Hàn khung sắt"));
  w.sys.db.run("UPDATE orders SET base_salary_ntd=30900, salary_assumed=1 WHERE id=?", w.nong.id); assert.match(ok(await letter([w.nong.id])).text, /tạm ghi/, "lương tạm ghi phải nói rõ");
});

test("Tìm theo điều khách nói: khách, cán bộ bên kia và người không xem đơn đều không vào được", async t => {
  const w = await coDon(t); for (const u of ["/advise", "/advise/letter"]) {
    for (const [as, at] of [["", "/admin"], ["", "/admin/eu"]]) assert.equal((await w.call("POST", at + u, { as: as || undefined, body: {} })).status, 401);
    assert.equal((await w.call("POST", `/admin/eu${u}`, { as: "cb", body: { text: "nam", ids: [w.au.id] } })).status, 403); assert.equal((await w.call("POST", `/admin${u}`, { as: "au", body: { text: "nam", ids: [w.nong.id] } })).status, 403);
  }
  ok(await w.call("PATCH", "/admin/settings", { as: "sa", body: { source_lock: true } })); assert.equal(ok(await look(w, "nữ 38 tuổi muốn làm nông")).rows[0].owner_name, w.u.cb.name, "bật khóa nguồn vẫn biết ai phụ trách");
});

// ---------- Đăng nhập bằng khóa của máy ----------
/** Máy giả: giữ khóa riêng, trả lời đúng mẫu WebAuthn như điện thoại thật. */
function mayGia(origin) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }), id = crypto.randomBytes(32), m = { n: 0, flags: 5, origin, id };
  const client = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin: m.origin, crossOrigin: false })), auth = more => { const b = Buffer.alloc(5); b[0] = m.flags | (more ? 64 : 0); b.writeUInt32BE(m.n, 1); return Buffer.concat([sha(new URL(m.origin).hostname), b, ...(more || [])]); };
  m.create = c => { const len = Buffer.alloc(2); len.writeUInt16BE(id.length); return { id: b64(id), client_data: b64(client("webauthn.create", c)), auth_data: b64(auth([Buffer.alloc(16), len, id, Buffer.from([0xa0])])), public_key: b64(publicKey.export({ format: "der", type: "spki" })), alg: -7 }; };
  m.get = c => { m.n++; const cd = client("webauthn.get", c), a = auth(); return { id: b64(id), client_data: b64(cd), auth_data: b64(a), signature: b64(crypto.sign("sha256", Buffer.concat([a, sha(cd)]), privateKey)) }; }; return m;
}
const batKhoa = async (w, as, pass = MINE) => { const s = await w.call("POST", "/auth/keys/start", { as, body: { password: pass } }); if (s.status >= 300) return s; const m = mayGia(w.origin); const r = await w.call("POST", "/auth/keys", { as, body: m.create(s.data.challenge) }); return { ...r, m, s: s.data }; };
const vao = async (w, m, more = {}) => { const s = ok(await w.call("POST", "/auth/key/start")); return w.call("POST", "/auth/key", { body: { ...m.get(s.challenge), ...more } }); };
/** Mật khẩu đang dùng của người đó: lúc dựng web thử, có người đã đổi có người chưa. */
const matKhau = async (w, as) => ((await w.call("POST", "/auth/keys/start", { as, body: { password: PASS } })).status === 200 ? PASS : MINE);
async function moKhoa(t) { const w = await moWeb(t); w.origin = new URL(w.root).origin; return w; }

test("Vân tay, khuôn mặt: bật phải đúng mật khẩu, đăng nhập được, web chỉ giữ khóa công khai", async t => {
  const w = await moKhoa(t), pass = await matKhau(w, "cb");
  assert.equal((await batKhoa(w, "cb", "sai-mat-khau-1")).status, 400); assert.equal((await w.call("POST", "/auth/keys/start", { body: { password: pass } })).status, 401); const k = await batKhoa(w, "cb", pass); assert.equal(k.status, 200, JSON.stringify(k.data)); assert.equal(k.data.keys.length, 1);
  const r = ok(await vao(w, k.m)); assert.equal(r.user.id, w.u.cb.id); w.tk.van = r.token; assert.equal(ok(await w.call("GET", "/auth/me", { as: "van" })).user.id, w.u.cb.id);
  const log = ok(await w.call("GET", "/admin/audit", { as: "sa" })).rows; assert.ok(log.some(x => x.action === "Đăng nhập" && /vân tay/.test(JSON.stringify(x)))); assert.ok(log.some(x => /^Bật đăng nhập bằng vân tay/.test(x.action)));
  assert.deepEqual(Object.keys(w.sys.db.get("SELECT * FROM passkeys")).sort(), ["alg", "count", "created_at", "device", "id", "key", "label", "used_at", "user_id"]);
  // Người khác không thấy, không bỏ được máy của mình; mình bỏ thì hết dùng được.
  const key = k.data.keys[0].key; assert.equal(ok(await w.call("GET", "/auth/keys", { as: "ql" })).keys.length, 0); assert.equal((await w.call("DELETE", `/auth/keys/${key}`, { as: "ql" })).status, 404); ok(await w.call("DELETE", `/auth/keys/${key}`, { as: "cb" })); assert.equal((await vao(w, k.m)).data.code, "BAD_KEY");
});

test("Vân tay, khuôn mặt: trang giả mạo, câu trả lời dùng lại, máy chưa hỏi vân tay, khóa bị sao chép đều bị từ chối", async t => {
  const w = await moKhoa(t), pass = await matKhau(w, "cb"), k = await batKhoa(w, "cb", pass), m = k.m; assert.equal(k.status, 200);
  const s = ok(await w.call("POST", "/auth/key/start")), body = m.get(s.challenge); ok(await w.call("POST", "/auth/key", { body })); assert.equal((await w.call("POST", "/auth/key", { body })).status, 401, "gửi lại lần hai");
  m.origin = "https://trang-gia-mao.example"; assert.equal((await vao(w, m)).status, 401, "trang giả mạo"); m.origin = w.origin;
  m.flags = 1; assert.equal((await vao(w, m)).status, 401, "máy chưa hỏi vân tay hay mã khóa màn hình"); m.flags = 5;
  const old = m.n; m.n = 0; assert.equal((await vao(w, m)).status, 401, "bộ đếm lùi lại"); m.n = old;
  const la = mayGia(w.origin); assert.equal((await vao(w, la)).status, 401, "khóa lạ"); la.id.copy(m.id); for (const x of [{}, { client_data: "x", auth_data: "y" }, { client_data: b64("null") }, { client_data: 5, auth_data: [], signature: {} }]) assert.equal((await w.call("POST", "/auth/key", { body: x })).status, 401);
  // Câu đố của lượt bật không dùng để đăng nhập, và câu đố của người này không bật được cho người kia.
  const add = ok(await w.call("POST", "/auth/keys/start", { as: "cb", body: { password: pass } })); assert.equal((await w.call("POST", "/auth/key", { body: m.get(add.challenge) })).status, 401); assert.equal((await w.call("POST", "/auth/keys", { as: "ql", body: mayGia(w.origin).create(add.challenge) })).status, 401);
});

test("Vân tay, khuôn mặt: khóa tài khoản, đặt lại mật khẩu, link mật khẩu mới thì bỏ theo; có mã 6 số thì vẫn phải nhập mã", async t => {
  const w = await moKhoa(t), pw = as => matKhau(w, as), n = id => w.sys.db.get("SELECT COUNT(*) AS n FROM passkeys WHERE user_id=?", id).n;
  const a = await batKhoa(w, "cb", await pw("cb")), id = w.u.cb.id; assert.equal(n(id), 1); ok(await w.call("PATCH", `/admin/users/${id}`, { as: "sa", body: { status: "locked" } })); assert.equal(n(id), 0); assert.equal((await vao(w, a.m)).status, 401);
  const q = await batKhoa(w, "ql", await pw("ql")); assert.equal(n(w.u.ql.id), 1); ok(await w.call("POST", `/admin/users/${w.u.ql.id}/reset-password`, { as: "sa", body: { password: "mat-khau-moi-2468" } })); assert.equal(n(w.u.ql.id), 0); assert.equal((await vao(w, q.m)).status, 401);
  const e = await batKhoa(w, "au", await pw("au")); assert.equal(e.status, 200); const { link } = ok(await w.call("POST", `/admin/users/${w.u.au.id}/link`, { as: "sa" })); ok(await w.call("POST", "/auth/activate", { body: { token: link.token, password: "mat-khau-moi-1357" } })); assert.equal(n(w.u.au.id), 0);
  const sp = await pw("sa"), s = await batKhoa(w, "sa", sp); assert.equal(s.status, 200); const c = ok(await w.call("POST", "/auth/code/start", { as: "sa", body: { password: sp } })), secret = w.sys.signIn._secret(w.sys.db.get("SELECT * FROM user_codes")); let now = Date.now(); w.sys.signIn.now = () => now;
  const ma = () => totp.codeAt(secret, Math.floor(now / totp.STEP)); assert.ok(c.secret); ok(await w.call("POST", "/auth/code/confirm", { as: "sa", body: { code: ma() } })); now += 60e3;
  const x = ok(await w.call("POST", "/auth/key/start")), body = s.m.get(x.challenge), first = await w.call("POST", "/auth/key", { body }); assert.deepEqual([first.status, first.data.code], [401, "NEED_CODE"]); assert.equal((await w.call("POST", "/auth/key", { body: { ...body, code: "000000" === ma() ? "111111" : "000000" } })).data.code, "BAD_CODE"); ok(await w.call("POST", "/auth/key", { body: { ...body, code: ma() } })); assert.equal((await w.call("POST", "/auth/key", { body: { ...body, code: ma() } })).status, 401);
});

test("Vân tay, khuôn mặt: tự đổi mật khẩu thì chỉ máy đang đổi còn dùng được, máy khác phải bật lại", async t => {
  const w = await moKhoa(t), pass = await matKhau(w, "cb"), may = { m1: "may-so-mot-".padEnd(30, "a"), m2: "may-so-hai-".padEnd(30, "b") };
  for (const k of Object.keys(may)) w.tk[k] = ok(await w.call("POST", "/auth/login", { body: { phone: w.u.cb.phone, password: pass, may: may[k] } })).token;
  const a = await batKhoa(w, "m1", pass), b = await batKhoa(w, "m2", pass); assert.equal(a.status, 200); assert.equal(b.status, 200); assert.equal(b.data.keys.length, 2);
  ok(await w.call("POST", "/auth/password", { as: "m2", body: { current: pass, next: "mat-khau-moi-9753" } })); assert.equal((await vao(w, a.m)).status, 401); assert.equal((await vao(w, b.m)).status, 200);
});

// ---------- Cách sắp xếp ----------
test("Mọi trang trong menu cũ đều có chỗ trong nhóm mới, web chính không có phần này", () => {
  const admin = doc("public-hai-ben/admin.js"), bc = doc("public-hai-ben/bo-cuc.js"), pages = [...admin.slice(admin.indexOf("const PAGES = ["), admin.indexOf("], PARTS")).matchAll(/\["(\w+)", "/g)].map(m => m[1]), hubs = bc.slice(bc.indexOf("const HUBS = ["), bc.indexOf("], FIRST"));
  assert.ok(pages.length > 20); for (const p of pages) assert.ok(hubs.includes(`["${p}", `), `trang ${p} chưa nằm trong nhóm nào`);
  assert.ok(doc("public-hai-ben/admin.html").includes("./bo-cuc.js")); assert.ok(!doc("public/admin.html").includes("bo-cuc.js")); assert.ok(!fs.existsSync(path.join(__dirname, "../public/bo-cuc.js")));
  const home = bc.slice(bc.indexOf("async function home")); assert.ok(home.indexOf("T.lockTop(") > 0 && home.indexOf("T.lockTop(") < home.indexOf("Cần làm ngay"), "khung khóa nguồn đơn phải nằm đầu trang");
});

test("Nút Tìm cho người khác: nhớ riêng trên máy, không gửi lên máy chủ, xóa được", () => {
  const k = doc("public-hai-ben/khach-chung.js"); assert.match(k, /Tìm cho người khác/); const f = k.slice(k.indexOf("function setRole"), k.indexOf("function setRole") + 500); assert.ok(!/api\(|fetch\(/.test(f.slice(0, f.indexOf("\n")))); assert.match(k, /for \(const k of \["hb_toi", "hb_ung_vien"/); assert.ok(!doc("public/khach.js").includes("Tìm cho người khác"), "web chính giữ nguyên");
});
