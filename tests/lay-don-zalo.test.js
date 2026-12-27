/** Lấy đơn từ nhóm Zalo: đổi tài khoản mà nhóm, đơn giữ nguyên; web tự đọc tin mới; ảnh trong nhóm vào đúng đơn; một đơn nhiều ảnh, khách xem được. Tên, số đều tự đặt. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { AutoPull } = require("../server/zalo/auto");
const { similarity } = require("../server/dedup");
const { flagsOf } = require("../server/europe/guest-files");
const { moWeb } = require("./mo-web");
const { msg } = require("./zalo-gia");
const { anh } = require("./tep-mau");

const DON = (o = {}) => `Mã đơn: ${o.code || "BK 201"}\nCông ty: ${o.boss || "Xưởng Thử An Khang"}\nĐịa điểm: ${o.at || "Đào Viên"}\nCông việc: ${o.job || "đóng gói thực phẩm"}\nSố lượng: ${o.n || "10 nữ"}\nTuổi: ${o.age || "20-38"}\nLương cơ bản: 31.000 Đài tệ\nTăng ca: 2-3 tiếng/ngày\nĂn ở: ký túc xá công ty`;
const TREO = (o = {}) => DON(o).replace(/^Mã đơn.*\n/, "THÔNG BÁO TUYỂN DỤNG\n"), HO_CHIEU = "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nHỘ CHIẾU / PASSPORT\nSố hộ chiếu: X0000000\nHọ và tên: NGUYỄN VĂN THỬ\nNgày sinh: 01/01/1990\nQuốc tịch: VIỆT NAM";
const KHO = "https://kho.zdn.vn/", nhom = (id, name, global_id = "") => ({ id, name, member_count: 90, global_id }), ngu = ms => new Promise(r => setTimeout(r, ms));
const doi = async (what, fn) => { for (let i = 0; i < 400; i++) { const v = await fn(); if (v) return v; await ngu(20); } throw new Error(`chờ quá lâu: ${what}`); };
const pic = (g, name, hoursAgo, extra = {}) => msg(g, "", hoursAgo, { kind: "image", file: { url: KHO + name, name, size: 900 }, ...extra });

async function boot(t, { joined = [nhom("g1", "Đơn Miền Bắc", "c1"), nhom("g2", "Đơn Miền Trung", "c2"), nhom("g3", "Đơn Miền Nam")], add = joined.map(g => g.id), allow } = {}) {
  const w = await moWeb(t, { allow }); w.zalo.account = { uid: "z1", name: "Nick Một", phone_tail: "111" }; w.zalo.joined = joined; assert.equal((await w.call("PATCH", "/admin/settings", { as: "sa", body: { zalo_auto: false } })).status, 200); await w.login();
  if (add.length) assert.equal((await w.call("POST", "/admin/groups", { as: "ql", body: { ids: add } })).status, 200);
  w.groups = async (at = "/admin") => (await w.call("GET", `${at}/groups`, { as: at === "/admin" ? "ql" : "auQL" })).data; w.pull = async () => { w.sys.scanner.start(null, { window: "new" }); await w.sys.scanner.promise; };
  w.orders = async (q = "") => (await w.call("GET", `/admin/orders?size=50${q}`, { as: "ql" })).data.orders; w.files = async id => (await w.call("GET", `/admin/orders/${id}/files`, { as: "ql" })).data.files;
  w.ready = id => doi("làm ảnh cho khách", async () => { const l = await w.files(id); return l.every(f => f.guest.state !== "cho") && l; });
  /** Đăng nhập tài khoản khác: danh sách nhóm đổi đúng lúc tài khoản mới vào. */
  w.swap = async (account, list) => { w.zalo.autoLogin = false; assert.equal((await w.call("POST", "/admin/zalo/qr", { as: "sa" })).status, 200); const z = (await w.call("GET", "/admin/zalo", { as: "sa" })).data; assert.equal(z.state, "connected", "tài khoản cũ vẫn chạy trong lúc chờ quét"); w.zalo.account = account; w.zalo.joined = list; w.zalo.finish(); await doi("đổi tài khoản", () => w.sys.zalo.account && w.sys.zalo.account.uid === account.uid && w.sys.zalo.groupCache); await w.sys.zalo.checking; };
  return w;
}

test("Đổi tài khoản Zalo: nhóm được nhận ra bằng mã chung, trùng tên thì hỏi, đơn và cán bộ phụ trách giữ nguyên", async t => {
  const w = await boot(t); w.zalo.messages.push(msg("g1", DON(), 2), msg("g3", DON({ code: "NN 5", boss: "Trại Thử Xanh Lá", at: "Vân Lâm", job: "trồng rau" }), 2)); await w.pull();
  await w.call("PATCH", "/admin/groups/g1", { as: "ql", body: { officer_id: w.u.cb.id, supplier: "company" } }); const before = await w.orders(); assert.equal(before.length, 2);
  // Tài khoản hai thấy cùng nhóm bằng mã khác. g3 không có mã chung, chỉ trùng tên. g2 không có trong tài khoản này.
  await w.swap({ uid: "z2", name: "Nick Hai", phone_tail: "222" }, [nhom("m1", "Đơn Miền Bắc (tên mới)", "c1"), nhom("m3", "Đơn Miền Nam", "c3")]);
  let g = await w.groups(); const by = id => g.groups.find(x => x.id === id); assert.equal(g.groups.length, 3, "không sinh nhóm mới"); assert.deepEqual([by("g1").officer_id, by("g1").supplier, by("g1").order_count], [w.u.cb.id, "company", 1]);
  assert.notEqual(by("g1").state, "out"); assert.deepEqual([by("g2").state, by("g3").state], ["out", "out"]); assert.match(by("g2").state_text, /không có trong nhóm/); assert.deepEqual(g.lost.map(x => [x.id, x.match && x.match.id]).sort(), [["g2", null], ["g3", "m3"]]);
  // Tin mới tới bằng mã của tài khoản hai vẫn vào đúng nhóm cũ. Nhóm trùng tên chưa ai xác nhận thì chưa đọc.
  w.zalo.session.h.onMessage(msg("m1", DON({ code: "BK 305", boss: "Xưởng Thử Bình Minh", job: "lắp ráp linh kiện" }), 0.01)); w.zalo.session.h.onMessage(msg("m3", DON({ code: "BK 306", boss: "Xưởng Thử Hoa Sen" }), 0.01));
  assert.deepEqual(w.sys.db.all("SELECT DISTINCT group_id FROM zalo_messages ORDER BY group_id").map(x => x.group_id), ["g1", "g3"]); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM zalo_messages WHERE group_id='g3'").n, 1);
  assert.equal((await w.call("POST", "/admin/groups/relink", { as: "cb", body: { ids: ["g3"] } })).status, 403); assert.equal((await w.call("POST", "/admin/groups/relink", { as: "ql", body: { ids: ["g2"] } })).status, 409); assert.deepEqual((await w.call("POST", "/admin/groups/relink", { as: "ql", body: { ids: ["g3"] } })).data.linked, 1);
  w.zalo.messages.push(msg("m3", DON({ code: "NN 9", boss: "Trại Thử Hoa Cúc", at: "Vân Lâm", job: "hái rau" }), 0.01)); w.zalo.fetchCalls = []; await w.pull(); assert.ok(w.zalo.fetchCalls.includes("m1") && w.zalo.fetchCalls.includes("m3") && !w.zalo.fetchCalls.includes("g1"), w.zalo.fetchCalls.join());
  g = await w.groups(); assert.equal(by("g3").state, "ok"); assert.equal(by("g3").order_count, 2); const now = await w.orders(); assert.equal(now.length, 4); for (const o of before) assert.equal(now.find(x => x.id === o.id).group_id, o.group_id);
  // Quay lại tài khoản một không phải quét mã, mã nhóm trở về như cũ.
  let z = (await w.call("GET", "/admin/zalo", { as: "sa" })).data; assert.deepEqual(z.past.map(x => x.name), ["Nick Một"]); assert.doesNotMatch(JSON.stringify(z), /bi-mat-cookie/); assert.equal(((await w.call("GET", "/admin/zalo", { as: "ql" })).data.past || []).length, 0, "chỉ người được nối Zalo thấy các nick đã dùng");
  w.zalo.account = { uid: "z1", name: "Nick Một", phone_tail: "111" }; w.zalo.joined = [nhom("g1", "Đơn Miền Bắc", "c1"), nhom("g2", "Đơn Miền Trung", "c2"), nhom("g3", "Đơn Miền Nam")]; assert.equal((await w.call("POST", "/admin/zalo/past", { as: "ql", body: { uid: "z1" } })).status, 403); assert.equal((await w.call("POST", "/admin/zalo/past", { as: "sa", body: { uid: "z1" } })).status, 200);
  await doi("quay lại nick một", () => w.sys.zalo.account && w.sys.zalo.account.uid === "z1" && w.sys.zalo.groupCache); await w.sys.zalo.checking; g = await w.groups(); assert.deepEqual(g.groups.map(x => x.state).filter(x => x === "out"), []); w.zalo.fetchCalls = []; await w.pull(); assert.deepEqual([...new Set(w.zalo.fetchCalls)].sort(), ["g1", "g2", "g3"]);
  // Quên nick, thoát Zalo: phiên đã lưu mất hẳn, nhóm và đơn còn nguyên.
  z = (await w.call("GET", "/admin/zalo", { as: "sa" })).data; assert.deepEqual(z.past.map(x => x.uid), ["z2"]); await w.call("DELETE", "/admin/zalo/past/z2", { as: "sa" }); assert.equal(w.sys.settings.getRaw("zalo_past"), null); assert.equal((await w.call("POST", "/admin/zalo/past", { as: "sa", body: { uid: "z2" } })).status, 404);
  await w.call("POST", "/admin/zalo/disconnect", { as: "sa" }); g = await w.groups(); assert.ok(g.groups.every(x => x.state === "zalo")); assert.equal((await w.orders()).length, 4); assert.equal(w.sys.settings.getRaw("zalo_session"), null);
  // Thoát thì web vẫn nhớ nick, bấm một cái là vào lại. Chọn quên luôn thì phiên mất hẳn.
  z = (await w.call("GET", "/admin/zalo", { as: "sa" })).data; assert.deepEqual([z.state, z.past.map(x => x.uid)], ["disconnected", ["z1"]]); assert.doesNotMatch(w.sys.settings.getRaw("zalo_past"), /bi-mat-cookie|Nick Một/);
  assert.equal((await w.call("POST", "/admin/zalo/past", { as: "sa", body: { uid: "z1" } })).status, 200); await doi("vào lại nick vừa thoát", () => w.sys.zalo.connected); assert.deepEqual((await w.call("GET", "/admin/zalo", { as: "sa" })).data.past, []);
  // Đang mất kết nối mà thoát cũng nhớ được, lấy từ phiên đã lưu.
  w.zalo.restoreFails = true; w.zalo.session.h.onClosed("duplicate"); assert.equal(w.sys.zalo.connected, false); await w.call("POST", "/admin/zalo/disconnect", { as: "sa" }); assert.deepEqual((await w.call("GET", "/admin/zalo", { as: "sa" })).data.past.map(x => x.uid), ["z1"]); w.zalo.restoreFails = false;
  await w.call("POST", "/admin/zalo/past", { as: "sa", body: { uid: "z1" } }); await doi("vào lại lần nữa", () => w.sys.zalo.connected); await w.call("POST", "/admin/zalo/disconnect", { as: "sa", body: { forget: true } }); assert.equal(w.sys.settings.getRaw("zalo_past"), null); assert.equal(w.sys.settings.getRaw("zalo_session"), null);
});

test("Máy thứ hai hiện mã QR: chỉ người được nối Zalo thấy số, số dùng một lần, máy kia không thấy gì ngoài mã", async t => {
  const w = await moWeb(t); w.zalo.autoLogin = false; const view = key => w.call("POST", "/public/zalo-screen/view", { body: { key } }), enter = code => w.call("POST", "/public/zalo-screen", { body: { code } }), st = async (as = "sa") => (await w.call("GET", "/admin/zalo", { as })).data;
  assert.equal((await enter("000000")).status, 404, "chưa ai nối Zalo thì không có số nào đúng"); assert.equal((await w.call("POST", "/admin/zalo/screen", { as: "ql" })).status, 403);
  await w.call("POST", "/admin/zalo/qr", { as: "sa" }); let z = await st(); assert.match(z.screen.code, /^\d{6}$/); assert.equal(z.screen.open, false); assert.equal((await st("ql")).screen, null, "quản lý không thấy số");
  const wrong = z.screen.code === "111111" ? "222222" : "111111"; assert.equal((await enter(wrong)).status, 404);
  const e = await enter(`${z.screen.code.slice(0, 3)} ${z.screen.code.slice(3)}`); assert.equal(e.status, 200); assert.equal((await enter(z.screen.code)).status, 404, "số chỉ dùng một lần");
  let v = (await view(e.data.key)).data; assert.deepEqual(Object.keys(v).sort(), ["qr", "state"]); assert.equal(v.state, "waiting_qr"); assert.match(v.qr, /^data:image/); z = await st(); assert.deepEqual(z.screen, { code: null, open: true }); assert.equal((await view("sai")).status, 410);
  // Lấy số mới cho máy khác thì máy cũ thôi thấy mã.
  z = (await w.call("POST", "/admin/zalo/screen", { as: "sa" })).data; assert.equal((await view(e.data.key)).status, 410); const e2 = await enter(z.screen.code); w.zalo.finish(); await doi("nối xong", () => w.sys.zalo.connected && w.sys.zalo.settings.getRaw("zalo_login_at"));
  await doi("máy kia báo xong", () => w.sys.zalo.screen.it && w.sys.zalo.screen.it.done); v = (await view(e2.data.key)).data; assert.deepEqual(v, { state: "connected" }); assert.equal((await st()).screen, null);
  // Hủy lượt nối thì máy kia cũng thôi, và nối lại phải có số khác.
  await w.call("POST", "/admin/zalo/qr", { as: "sa" }); z = await st(); const e3 = await enter(z.screen.code); await w.call("POST", "/admin/zalo/qr/cancel", { as: "sa" }); assert.equal((await view(e3.data.key)).status, 410);
  const page = await fetch(`${w.root}/ma`), html = await page.text(); assert.equal(page.status, 200); assert.match(page.headers.get("content-security-policy"), /script-src 'self';/); assert.match(html, /ma\.js\?v=/);
});

test("Số hiện mã hết hạn, sai nhiều lần thì bỏ; lấy lại mã QR thì máy đang xem không phải nhập số nữa", () => {
  const { QrScreen } = require("../server/zalo/screen"); let now = 1e6; const s = new QrScreen({ now: () => now });
  s.start(); const key = s.enter(s.info().code); s.start(); assert.equal(s.check(key), false); now += 9000; assert.equal(s.info().open, false); now += 15 * 60e3; assert.throws(() => s.check(key), /đã kết thúc/); assert.equal(s.info(), null);
  s.start(); const code = s.info().code; for (let i = 0; i < 40; i++) assert.throws(() => s.enter(code === "123456" ? "654321" : "123456"), /không đúng/); assert.throws(() => s.enter(code), /không đúng/);
});

/** Cookie giả, đúng kiểu tiện ích Cookie-Editor xuất ra. */
const KHOA = "khoa-thu-khong-lo-ra", COOKIE = [{ domain: ".zalo.me", hostOnly: false, httpOnly: true, name: "zpsid", path: "/", sameSite: "no_restriction", secure: true, session: false, expirationDate: 1893456000, storeId: null, value: `${KHOA}.1` }, { domain: "chat.zalo.me", hostOnly: true, httpOnly: true, name: "zpw_sek", path: "/", secure: true, session: true, value: `${KHOA}.2` }, { domain: ".trang-khac.test", name: "sid", path: "/", secure: true, value: "x" }];

test("Phiên Zalo chép từ Firefox: nhận cả ba kiểu Cookie-Editor xuất ra, bỏ phần của trang khác, sai thì nói rõ mà không nhắc lại nội dung", () => {
  const { readPasted } = require("../server/zalo/pasted"), names = x => x.cookie.map(c => `${c.domain} ${c.name}`), both = ["zalo.me zpsid", "chat.zalo.me zpw_sek"];
  const j = readPasted(`\n${JSON.stringify(COOKIE, null, 4)}\n`); assert.deepEqual(names(j), both); assert.match(j.imei, /^[0-9a-f-]{36}-[0-9a-f]{32}$/); assert.match(j.userAgent, /Firefox/); assert.notEqual(readPasted(JSON.stringify(COOKIE)).imei, j.imei); assert.deepEqual(names(readPasted(JSON.stringify({ cookies: COOKIE }))), both);
  assert.deepEqual(names(readPasted(`# Netscape HTTP Cookie File\n#HttpOnly_.zalo.me\tTRUE\t/\tTRUE\t1893456000\tzpsid\t${KHOA}\n#HttpOnly_chat.zalo.me\tFALSE\t/\tTRUE\t0\tzpw_sek\t${KHOA}\n.trang-khac.test\tTRUE\t/\tTRUE\t0\tsid\tx`)), both); assert.deepEqual(names(readPasted(`_zlang=vn; zpsid=${KHOA}; zpw_sek=${KHOA}==`)), ["zalo.me _zlang", "zalo.me zpsid", "zalo.me zpw_sek"]);
  const no = (text, re) => assert.throws(() => readPasted(text), e => e.status === 400 && re.test(e.message) && !e.message.includes(KHOA));
  for (const x of ["", "chat.zalo.me", "xin chào", "{", "[]", "[1,null]", '{"cookies":5}', null]) no(x, /không phải phiên đăng nhập Zalo/);
  no(JSON.stringify([COOKIE[2], { ...COOKIE[0], domain: "zalo.me.trang-khac.test" }, { ...COOKIE[0], domain: "giazalo.me" }]), /trang khác/); no(JSON.stringify([{ ...COOKIE[0], name: "_zlang" }]), /chưa đăng nhập xong/); no(JSON.stringify([{ ...COOKIE[0], value: "" }]), /chưa đăng nhập xong/);
  // Thư viện thật nhận được và gửi kèm khi hỏi máy chủ Zalo.
  const jar = new (require("zca-js").Zalo)({ logging: false }).parseCookies(j.cookie), sent = u => jar.getCookieStringSync(u); assert.match(sent("https://wpa.chat.zalo.me/api"), /zpsid=.*zpw_sek=|zpw_sek=.*zpsid=/); assert.equal(sent("https://trang-khac.test/"), "");
});

test("Nối Zalo bằng một điện thoại: chỉ Super Admin dán được phiên, nick cũ chạy tới khi nick mới vào xong, phiên không lộ ra đâu", async t => {
  const w = await boot(t, { allow: [/^Đăng nhập Zalo lỗi: hết phiên$/] }), got = [], real = w.zalo.restore.bind(w.zalo); w.zalo.restore = c => { got.push(c); return real(c); }; const text = JSON.stringify(COOKIE), paste = (session, as = "sa") => w.call("POST", "/admin/zalo/pasted", { as, body: { session } }), st = async () => (await w.call("GET", "/admin/zalo", { as: "sa" })).data;
  for (const as of ["ql", "cb", null]) assert.ok([401, 403].includes((await paste(text, as)).status)); assert.equal(got.length, 0); let r = await paste("linh tinh"); assert.equal(r.status, 400); assert.equal((await st()).state, "connected"); assert.equal((await st()).account.name, "Nick Một");
  // Phiên hỏng: nick đang chạy không bị đụng tới, câu báo nói phải làm gì.
  w.zalo.restoreFails = true; r = await paste(text); assert.equal(r.status, 200); await doi("báo phiên hỏng", () => w.sys.zalo.swap && w.sys.zalo.swap.state === "error"); let z = await st(); assert.equal(z.state, "connected"); assert.equal(z.account.uid, "z1"); assert.match(z.swap.message, /không nhận phiên vừa dán/); w.zalo.restoreFails = false;
  // Đang chờ quét mã QR mà chuyển sang dán phiên thì thôi chờ mã.
  w.zalo.autoLogin = false; await w.call("POST", "/admin/zalo/qr", { as: "sa" }); await doi("có mã", async () => (await st()).swap.state === "waiting_qr"); w.zalo.account = { uid: "z2", name: "Nick Hai", phone_tail: "222" }; r = await paste(text); assert.equal(r.status, 200); assert.ok(!JSON.stringify(r.data).includes(KHOA));
  await doi("vào nick mới", () => w.sys.zalo.account && w.sys.zalo.account.uid === "z2" && w.sys.zalo.groupCache); await w.sys.zalo.checking; z = await st(); assert.deepEqual([z.state, z.swap, z.past.map(x => x.uid)], ["connected", null, ["z1"]]); assert.deepEqual(got.at(-1).cookie.map(c => c.name), ["zpsid", "zpw_sek"]);
  assert.equal((await w.groups()).groups.length, 3); assert.ok(!JSON.stringify(z).includes(KHOA)); assert.ok(!JSON.stringify(w.sys.db.all("SELECT * FROM settings")).includes(KHOA)); assert.ok(!JSON.stringify(w.sys.db.all("SELECT * FROM audit_logs")).includes(KHOA));
  // Dán đi dán lại quá nhiều thì phải nghỉ.
  let last; for (let i = 0; i < 12; i++) last = await paste("linh tinh"); assert.equal(last.status, 429);
});

test("Mã QR Zalo hết hạn hay đứt mạng thì web tự lấy mã khác; nick đòi quét mã thứ hai thì báo rõ, không treo", async () => {
  const zca = require("zca-js"), { ZcaAdapter } = require("../server/zalo/zca-adapter"), E = zca.LoginQRCallbackEventType, real = zca.Zalo.prototype.loginQR; let play;
  // Giống thư viện: retry() bắt đầu lượt mới, abort() làm hỏng lượt đang chờ.
  zca.Zalo.prototype.loginQR = function (_o, cb) { return new Promise((ok, no) => { play(cb, { retry: () => ok(this.loginQR(_o, cb)), abort: () => no(new Error("QR login aborted")) }, ok, no); }); };
  const run = (steps, set = {}) => { const a = Object.assign(new ZcaAdapter(), { retryMs: 1 }, set), seen = []; let n = 0; play = (...x) => setImmediate(() => steps[n++](...x)); const on = k => v => seen.push(k === "qr" ? v.slice(-2) : k); return { a, seen, done: a.loginQr({ onQr: on("qr"), onScanned: on("quet"), onExpired: on("het"), onDeclined: on("tu-choi"), onSecond: on("hai") }) }; };
  const qr = name => (cb, x) => cb({ type: E.QRCodeGenerated, data: { image: name }, actions: x }), late = name => (cb, x) => { qr(name)(cb, x); cb({ type: E.QRCodeExpired, data: null, actions: x }); };
  const good = name => (cb, x, ok) => { qr(name)(cb, x); cb({ type: E.QRCodeScanned, data: { display_name: "Thử" }, actions: x }); cb({ type: E.GotLoginInfo, data: { cookie: [], imei: "i", userAgent: "u" }, actions: null }); ok({}); };
  try {
    let r = run([late("m1"), (cb, x, _ok, no) => { qr("m2")(cb, x); no(new Error("Cannot get scan result")); }, good("m3")]); assert.equal((await r.done).credentials.imei, "i"); assert.deepEqual(r.seen, ["m1", "m2", "m3", "quet"]);
    r = run([late("m1")], { loginMs: 0 }); await assert.rejects(r.done); assert.deepEqual(r.seen, ["m1", "het"]);
    r = run([(cb, x) => { qr("m1")(cb, x); cb({ type: E.QRCodeScanned, data: { status: 4 }, actions: x }); }]); await assert.rejects(r.done); assert.deepEqual(r.seen, ["m1", "hai"]);
    r = run([(cb, x) => { qr("m1")(cb, x); cb({ type: E.QRCodeDeclined, data: {}, actions: x }); }]); await assert.rejects(r.done); assert.deepEqual(r.seen, ["m1", "tu-choi"]);
    r = run([qr("m1")]); await new Promise(x => setTimeout(x, 10)); r.a.cancelQr(); await assert.rejects(r.done); assert.deepEqual(r.seen, ["m1"]);
    r = run([(_cb, _x, _ok, no) => no(new Error("Đăng nhập thất bại"))]); await assert.rejects(r.done, /thất bại/); assert.deepEqual(r.seen, []);
  } finally { zca.Zalo.prototype.loginQR = real; }
});

test("Nhóm của bên kia trùng tên hay trùng mã chung cũng không bị kéo sang bên này", async t => {
  const w = await boot(t, { add: ["g1"] }); assert.equal((await w.call("POST", "/admin/eu/groups", { as: "auQL", body: { ids: ["g2"] } })).status, 200);
  await w.swap({ uid: "z2", name: "Nick Hai", phone_tail: "222" }, [nhom("m1", "Đơn Miền Bắc", "c1"), nhom("m2", "Đơn Miền Trung", "c2")]);
  const a = await w.groups(), b = await w.groups("/admin/eu"); assert.deepEqual([a.groups.map(g => g.id), b.groups.map(g => g.id)], [["g1"], ["g2"]]); assert.deepEqual([...a.groups, ...b.groups].map(g => g.state), ["quiet", "quiet"]); assert.doesNotMatch(JSON.stringify(a), /Miền Trung/); assert.doesNotMatch(JSON.stringify(b), /Miền Bắc/);
  w.zalo.session.h.onMessage(msg("m2", "Tuyển 5 nam đi Ba Lan đóng gói thực phẩm, lương 1.100 euro", 0.01)); assert.equal(w.sys.db.get("SELECT group_id AS g FROM eu_messages").g, "g2"); assert.equal(w.sys.db.get("SELECT COUNT(*) AS n FROM zalo_messages").n, 0);
});

test("Tự lấy đơn: chờ nhóm nhắn xong mới đọc, nối lại thì vét, tắt công tắc thì thôi, hai bên không chạy cùng lúc", async () => {
  const log = [], on = { zalo_auto: true }, zalo = { connected: false }; let live = 0;
  const side = name => ({ side: name, busy: () => live > 0, has: () => true, read: async () => { live++; assert.equal(live, 1); log.push(`doc ${name}`); await ngu(15); live--; }, sweep: async () => { live++; assert.equal(live, 1); log.push(`vet ${name}`); await ngu(15); live--; } });
  const a = new AutoPull({ settings: { get: k => on[k] }, zalo, sides: [side("a"), side("b")], times: { quiet: 30, longest: 90, busy: 10, login: 10 } }); a.start();
  for (let i = 0; i < 3; i++) { a.heard("a"); await ngu(8); } assert.deepEqual(log, [], "nhóm còn đang nhắn"); await ngu(90); assert.deepEqual(log, ["doc a"], "ba tin liền nhau đọc một lượt");
  log.length = 0; const t0 = Date.now(); while (Date.now() - t0 < 140) { a.heard("a"); await ngu(10); } assert.ok(log.length >= 1, "nhắn liên tục thì vẫn đọc, không chờ mãi"); await ngu(80);
  log.length = 0; zalo.connected = true; a.live(true); await ngu(120); assert.deepEqual([...log].sort(), ["vet a", "vet b"]); assert.ok(a.next("a") > Date.now()); log.length = 0; a.live(false); a.tick(); await ngu(60); assert.deepEqual(log, [], "vừa vét xong thì rớt mạng nối lại không vét nữa");
  on.zalo_auto = false; a.heard("a"); a.live(true); await ngu(80); assert.deepEqual(log, []); assert.equal(a.next("a"), null); a.stop();
});

test("Có tin mới là web tự đọc ra đơn chờ duyệt, không ai phải bấm; tắt Tự lấy đơn thì chờ người bấm", async t => {
  const w = await boot(t); w.sys.auto.t = { quiet: 20, longest: 100, busy: 10, login: 10 }; w.sys.auto.start(); w.zalo.fetchCalls = [];
  w.zalo.session.h.onMessage(msg("g1", DON(), 0.01)); await ngu(150); assert.equal((await w.orders()).length, 0, "đang tắt");
  assert.equal((await w.call("PATCH", "/admin/settings", { as: "sa", body: { zalo_auto: true } })).status, 200); w.zalo.session.h.onMessage(msg("g1", DON({ code: "BK 7", boss: "Xưởng Thử Bình Minh", job: "hàn khung thép", at: "Đài Trung" }), 0.005));
  const ra = n => doi(`tự ra ${n} đơn`, async () => { const x = await w.orders(); return x.length === n && x; }); await ra(2); await doi("vét xong", () => !w.sys.scanner.live); assert.deepEqual([...w.zalo.fetchCalls].sort(), ["g1", "g2", "g3"], "vừa bật thì vét một lượt");
  w.zalo.fetchCalls = []; w.zalo.session.h.onMessage(msg("g1", DON({ code: "BK 8", boss: "Xưởng Thử Hoa Sen", job: "lái xe nâng", at: "Cao Hùng" }), 0.001)); const l = await ra(3); assert.ok(l.every(o => o.status === "pending")); assert.deepEqual(w.zalo.fetchCalls, [], "sau đó chỉ đọc tin đã nghe được, không hỏi Zalo thêm"); const g = await w.groups(); assert.equal(g.auto.on, true); assert.deepEqual([g.groups.find(x => x.id === "g1").state, g.groups.find(x => x.id === "g1").pending_count], ["ok", 3]);
});

test("Ảnh trong nhóm Đài Loan: ảnh gửi kèm tin chữ vào đúng đơn đó, ảnh tờ đơn ra đơn riêng, giấy tờ cá nhân không giữ", async t => {
  const w = await boot(t), A = { sender_uid: "u1", sender_name: "Chị Mai" }, B = { sender_uid: "u2", sender_name: "Anh Hải" };
  w.zalo.files = { [`${KHO}xuong.png`]: anh(""), [`${KHO}phong.png`]: anh("Phong 2"), [`${KHO}to-don.png`]: anh(TREO({ boss: "Xưởng Thử Minh Phát", job: "lắp ráp điện tử", at: "Đài Trung" })), [`${KHO}giay.png`]: anh(HO_CHIEU) };
  w.zalo.messages.push(msg("g1", DON(), 5, A), pic("g1", "xuong.png", 4.99, A), pic("g1", "phong.png", 4.985, A), pic("g1", "to-don.png", 4.98, B), pic("g2", "giay.png", 3, B)); await w.pull();
  const l = await w.orders(); assert.equal(l.length, 2, l.map(o => o.title).join(" | ")); const chu = l.find(o => /An Khang/.test(o.company_name)), to = l.find(o => /Minh Phát/.test(o.company_name)); assert.deepEqual([chu.n_files, to.n_files], [2, 1]);
  assert.deepEqual((await w.files(chu.id)).map(f => f.name), ["xuong.png", "phong.png"], "ảnh của người khác gửi xen giữa không lẫn vào"); assert.equal(to.status, "pending"); assert.equal((await w.call("GET", `/admin/orders/${to.id}`, { as: "ql" })).data.order.origin.poster, "Anh Hải");
  assert.doesNotMatch(JSON.stringify(w.sys.db.all("SELECT * FROM tw_files")) + JSON.stringify(w.sys.db.all("SELECT * FROM audit_logs")), /X0000000|NGUYỄN VĂN THỬ/); assert.equal(fs.readdirSync(path.join(w.dir, "tep-dai-loan")).filter(f => !f.includes("khach")).length, 3, "ảnh hộ chiếu đã xóa");
  await w.pull(); assert.equal((await w.orders()).length, 2, "đọc lại không ra đơn lần nữa"); assert.equal((await w.files(chu.id)).length, 2);
});

test("Một đơn Đài Loan nhiều ảnh: thêm, bỏ, cho khách xem; ảnh có phí hay mã đơn thì giữ lại", async t => {
  const w = await boot(t, { add: [] }), id = (await w.call("POST", "/admin/orders", { as: "ql", body: { title: "Đóng gói thực phẩm", company_name: "Xưởng Thử An Khang", region: "Đài Bắc", county: "Đào Viên", industry: "Công xưởng", gender: "Nữ", total_slots: 10, base_salary_ntd: 31000, publish: true } })).data.order.id;
  const put = (name, raw, as = "ql") => w.call("POST", `/admin/orders/${id}/files?name=${encodeURIComponent(name)}`, { as, raw }), khach = async () => (await w.call("GET", "/public/orders")).data.orders.find(o => o.id === id).pics || [];
  assert.equal((await put("a.png", anh(TREO()), "xem")).status, 403); assert.equal((await put("a.png", anh(TREO()), "au")).status, 403, "bên Châu Âu không đụng được đơn Đài Loan");
  for (const [n, chu] of [["to-don.png", TREO()], ["xuong.png", ""], ["phi.png", `${TREO()}\nPhí: 5.200 USD, cọc 1.000 USD`], ["ma.png", `${TREO()}\nMã đơn: BK 201`], ["khac.png", TREO({ boss: "Công ty TNHH Nhân Lực Khác" })]]) assert.equal((await put(n, anh(chu))).status, 201, n);
  const f = Object.fromEntries((await w.ready(id)).map(x => [x.name, x])); assert.deepEqual(Object.values(f).map(x => x.guest.state), ["hien", "giu", "giu", "giu", "giu"]); assert.match(f["phi.png"].guest.why.join(), /phí/); assert.match(f["ma.png"].guest.why.join(), /mã đơn/); assert.match(f["khac.png"].guest.why.join(), /công ty khác/); assert.deepEqual([f["xuong.png"].guest.faint, f["phi.png"].guest.faint], [true, false], "ảnh nhà xưởng không có chữ được cho xem một lần");
  assert.deepEqual((await khach()).map(p => p.id), [f["to-don.png"].id]); const row = (await w.orders()).find(o => o.id === id); assert.deepEqual([row.n_files, row.n_held], [5, 4]);
  assert.equal((await w.call("GET", `/public/orders/${id}/tep/${f["phi.png"].id}/1`)).status, 404); assert.equal((await w.call("POST", `/admin/orders/${id}/files/${f["xuong.png"].id}/khach`, { as: "ql", body: { show: true } })).status, 200); assert.deepEqual((await khach()).map(p => p.id), [f["to-don.png"].id, f["xuong.png"].id]);
  const r = await w.call("GET", `/public/orders/${id}/tep/${f["xuong.png"].id}/1`); assert.equal(r.status, 200); assert.match(r.headers.get("content-security-policy"), /sandbox/); const raw = JSON.stringify((await w.call("GET", "/public/orders")).data); assert.doesNotMatch(raw, /xuong\.png|to-don\.png|n_files|n_held/, "khách không thấy tên tệp");
  assert.equal((await w.call("DELETE", `/admin/orders/${id}/files/${f["to-don.png"].id}`, { as: "ql" })).status, 200); assert.deepEqual((await khach()).map(p => p.id), [f["xuong.png"].id]); assert.equal((await w.call("GET", `/public/orders/${id}/tep/${f["to-don.png"].id}/1`)).status, 404);
  // Một ảnh nhà xưởng dùng cho hai đơn: không coi là tờ ghi nhiều đơn.
  const id2 = (await w.call("POST", "/admin/orders", { as: "ql", body: { title: "Lái xe nâng", region: "Đài Bắc", county: "Đào Viên", industry: "Công xưởng" } })).data.order.id; await w.call("POST", `/admin/orders/${id2}/files?name=xuong.png`, { as: "ql", raw: anh("") }); const [g] = await w.ready(id2); assert.equal(g.id, f["xuong.png"].id); assert.equal(g.guest.faint, true);
  assert.equal((await w.call("POST", `/admin/orders/${id}/archive`, { as: "ql" })).status, 200); assert.equal((await w.call("GET", `/public/orders/${id}/tep/${f["xuong.png"].id}/1`)).status, 404);
});

test("Mã đơn trong ảnh chỉ là lý do giữ lại ở bên Đài Loan; có chỗ khác nhau thì không ghi giống 100%", () => {
  const own = { phones: [], links: [], names: [] }, t = `${TREO()}\nMã đơn: BK 201`; assert.deepEqual(flagsOf(t, { ...own, codes: true }), ["code"]); assert.deepEqual(flagsOf(t, own), []);
  const a = { title: "Đóng gói thực phẩm", company_name: "Xưởng Thử An Khang", county: "Đào Viên", region: "Đài Bắc", industry: "Công xưởng", gender: "Nữ", base_salary_ntd: 31000, total_slots: 10, age_min: 20, age_max: 38, summary: "đóng gói thực phẩm" }, s = b => { const v = similarity(a, b); return typeof v === "number" ? v : v.score; };
  assert.equal(s({ ...a }), 100); assert.equal(s({ ...a, total_slots: 12 }), 99); assert.equal(s({ ...a, age_max: 40 }), 99);
});

test("So đơn trùng: thấy cả đơn gần giống khi mở hết, mỗi bên có nguồn, người đăng, ảnh", async t => {
  const w = await boot(t); w.zalo.files = { [`${KHO}xuong.png`]: anh("") }; w.zalo.messages.push(msg("g1", DON(), 5)); await w.pull(); const [o] = await w.orders(); assert.equal((await w.call("POST", `/admin/orders/${o.id}/publish`, { as: "ql" })).status, 200);
  w.zalo.messages.push(msg("g2", DON({ code: "NA 9", n: "12 nữ" }), 0.02, { sender_uid: "u7", sender_name: "Anh Tuấn" }), pic("g2", "xuong.png", 0.0195, { sender_uid: "u7", sender_name: "Anh Tuấn" })); w.sys.db.run("UPDATE zalo_messages SET ts=ts"); await w.pull();
  const r = await w.call("GET", "/admin/duplicates?all=1", { as: "ql" }); assert.equal(r.status, 200, JSON.stringify(r.data)); const txt = JSON.stringify(r.data); assert.match(txt, /Đơn Miền Trung/); assert.match(txt, /Đơn Miền Bắc/); assert.match(txt, /Anh Tuấn/); assert.equal((await w.groups()).groups.find(g => g.id === "g2").twin_count, 1);
});
