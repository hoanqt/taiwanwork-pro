/** Trang của khách (public/index.html, khach.js, khach.css, ban-do.js). */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), vm = require("vm");
const { createSystem } = require("../server/system"), { createApp } = require("../server/app"), { loadConfig } = require("../server/config"), { REGIONS, INDUSTRIES } = require("../server/constants");
const { FakeZalo } = require("./zalo-gia");
const PUB = path.join(__dirname, "..", "public"), read = f => fs.readFileSync(path.join(PUB, f), "utf8");

/** Chạy phần đầu của khach-chung.js và khach.js (đọc đơn, so điều kiện, tìm, lọc), không cần trình duyệt. */
function load(orders, me = {}) {
  const head = (f, mark) => { const t = read(f), cut = t.indexOf(mark); assert.ok(cut > 0, f); return t.slice(0, cut); }, code = `${head("khach-chung.js", "// ===== Bản đồ =====")}\n${head("khach.js", "// ===== Bản đồ chọn nơi làm")}`;
  const kept = { tw_toi: JSON.stringify(me) }, box = { matchMedia: () => ({ matches: true }), location: { hostname: "x", protocol: "https:" }, document: { documentElement: { dataset: {} }, getElementById: () => null, querySelectorAll: () => [] }, localStorage: { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } } };
  box.window = box; vm.runInNewContext(`${code}\nglobalThis.T = { S, tidy, cap, jobName, placeText, checks, fits, fitLine, whichOrder, overtimeShort, pick, sorted, start(r, i, o) { REGIONS = r; INDUSTRIES = i; ORDERS = o; }, me(m) { ME = m; } };`, box);
  box.T.start(REGIONS, INDUSTRIES, orders); return box.T;
}
const don = x => ({ id: 1, status: "open", title: "Đơn thử", region: "Đài Trung", county: "Chương Hóa", industry: "Công xưởng", published_at: "2026-12-26T00:00:00Z", ...x });

test("Tìm đơn: tên huyện là một cụm, có dấu hay không dấu ra như nhau, cách gọi vùng miền vẫn ra", () => {
  const list = [don({ id: 1, title: "Đóng gói – TP. Đài Nam", region: "Đài Nam", county: "TP. Đài Nam" }), don({ id: 2, title: "Đóng gói – TP. Đài Trung", county: "TP. Đài Trung", summary: "Tuyển nam, đài thọ bữa trưa" }), don({ id: 3, title: "Vận hành máy – Cao Hùng", region: "Đài Nam", county: "Cao Hùng" }), don({ id: 4, title: "Nuôi lợn", industry: "Chăn nuôi" }), don({ id: 5, title: "Thợ hàn", industry: "Cơ khí, thợ hàn" }), don({ id: 6, title: "Kiểm hàng", region: "Đài Nam", county: "" })];
  const T = load(list), ids = q => { T.S.q = q; return [...T.pick()].map(o => o.id).join(); };
  assert.equal(ids("đài nam"), "1,6", "không ra đơn ở Đài Trung có chữ nam, đơn chưa rõ huyện của vùng Đài Nam vẫn giữ"); assert.equal(ids("dai nam"), ids("đài nam")); assert.equal(ids("ĐÀI NAM"), ids("đài nam"));
  assert.equal(ids("miền nam"), "1,3,6"); assert.equal(ids("nuôi heo"), "4"); assert.equal(ids("hàn"), "5", "hàn không ra kiểm hàng"); assert.equal(ids("đóng gói đài trung"), "2"); assert.equal(ids("khongco"), ""); assert.equal(ids(""), "1,2,3,4,5,6");
});

test("So điều kiện: đơn không ghi thì báo hỏi cán bộ, không đoán là đạt hay không đạt", () => {
  const T = load([]), o = don({ gender: "Nam", age_min: 20, age_max: 40, height_male: 165 }), st = (x, me) => Object.fromEntries([...T.checks(x, me)].map(r => [r.name, r.state]));
  assert.deepEqual(st(o, { who: "Nam", age: 30, height: 168, weight: 60 }), { "Nam, nữ": "ok", "Tuổi": "ok", "Chiều cao": "ok", "Cân nặng": "ask" });
  assert.equal(T.fits(o, { who: "Nam", age: 30, weight: 60 }), true, "chưa rõ cân nặng thì vẫn giữ đơn"); assert.equal(T.fits(o, { who: "Nữ" }), false); assert.equal(T.fits(o, { age: 41 }), false); assert.equal(T.fits(o, { who: "Nam", height: 160 }), false);
  assert.equal(T.fits(don({ gender: "Nam / Nữ" }), { who: "Nữ" }), true); assert.equal(T.fits(don({ couple_friendly: true }), { who: "couple" }), true); assert.equal(T.fits(don({ gender: "Nữ" }), { who: "couple" }), false); assert.equal(T.fits(don({ accepts_tattoo: false }), { tattoo: true }), false); assert.equal(st(don({ accepts_tattoo: null }), { tattoo: true })["Hình xăm"], "ask");
  T.me({ who: "Nam", age: 30 }); assert.match(T.fitLine(o), /Nhận nam, hợp tuổi/); T.me({ who: "Nữ", age: 50 }); assert.match(T.fitLine(o), /Không nhận nữ, chưa hợp tuổi/); T.me({}); assert.equal(T.fitLine(o), "");
});

test("Lọc lương không tính lương tạm ghi, đơn hết hạn chỉ hiện khi khách chọn xem", () => {
  const T = load([don({ id: 1, base_salary_ntd: 30900, salary_assumed: true }), don({ id: 2, base_salary_ntd: 30900 }), don({ id: 3, status: "closed", base_salary_ntd: 40000 })]), ids = () => [...T.sorted(T.pick())].map(o => o.id).sort().join();
  assert.equal(ids(), "1,2"); T.S.base = 30000; assert.equal(ids(), "2"); T.S.base = 0; T.S.closed = true; assert.equal(ids(), "3");
});

test("Dọn chữ trong tin Zalo cho dễ đọc, không đổi nội dung", () => {
  const T = load([]);
  assert.equal(T.tidy("Trồng, chăm sóc, -phân loại ,đóng gói!!"), "Trồng, chăm sóc, phân loại, đóng gói!"); assert.equal(T.tidy("60- 80H/tháng"), "60–80H/tháng"); assert.equal(T.tidy("lương 30,900 và 2.500"), "lương 30,900 và 2.500"); assert.equal(T.cap("25–40 tuổi"), "25–40 tuổi"); assert.equal(T.cap("đóng gói"), "Đóng gói");
  assert.equal(T.jobName(don({ title: "Đóng gói – Chương Hóa" })), "Đóng gói"); assert.equal(T.jobName(don({ title: "Đóng gói – ca đêm" })), "Đóng gói – ca đêm");
  const ot = t => T.overtimeShort({ overtime_text: t }); assert.equal(ot("Tăng ca"), "Có, chưa ghi số giờ"); assert.equal(ot("có tăng ca 60h/tháng"), "60h/tháng"); assert.equal(ot("60-80h"), "60–80h"); assert.equal(ot("TCA"), "Có, chưa ghi số giờ"); assert.equal(ot("TCA CỐ ĐỊNH T7"), "CỐ ĐỊNH T7"); assert.equal(ot(""), "");
});

test("Trợ lý nói rõ đang hỏi về đơn nào: việc, nơi làm, lương; lương tạm ghi vẫn ghi tạm, khách không thấy mã", () => {
  const T = load([]), text = o => T.whichOrder(o, "Hỏi trợ lý về đơn").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
  assert.equal(text(don({ title: "Đóng gói – TP. Đài Trung", county: "TP. Đài Trung", base_salary_ntd: 29500 })), "|Hỏi trợ lý về đơn|Đóng gói|Đài Trung|29.500 NT$|");
  assert.equal(text(don({ title: "Đóng gói", county: "", base_salary_ntd: 30900, salary_assumed: true })), "|Hỏi trợ lý về đơn|Đóng gói|Miền Trung|30.900 NT$ tạm ghi|");
  assert.match(text(don({ title: "Đóng gói", base_salary_ntd: null })), /lương đang cập nhật/); assert.match(text(don({ code: "MS 9001" })), /Hỏi trợ lý về đơn MS 9001/);
  assert.doesNotMatch(T.whichOrder(don({ title: "<img src=x>" }), "x"), /<img/);
  assert.equal(T.jobName(don({ title: "Làm bánh kẹo, thao tác máy móc. Vận… – Chương Hóa" })), "Làm bánh kẹo, thao tác máy móc", "tin bị cắt giữa câu thì bỏ câu dở"); assert.equal(T.jobName(don({ title: "Chăm sóc cây trồng khu trải nghiệm… – Chương Hóa" })), "Chăm sóc cây trồng khu trải nghiệm");
});

test("Bản đồ có đủ mọi huyện mà web dùng, đúng miền", () => {
  const box = {}; vm.runInNewContext(`${read("ban-do.js")}\nglobalThis.B = BAN_DO;`, box);
  for (const [r, list] of Object.entries(REGIONS)) for (const c of list) assert.equal(box.B[c]?.r, r, c);
});

test("Trang chính là giao diện mới, có dấu phiên bản, tính lượt mở, không chứa số điện thoại; đường dẫn xem thử cũ về trang chính", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-")), sys = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} });
  const server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r)); const site = `http://127.0.0.1:${server.address().port}`;
  try {
    const r = await fetch(`${site}/`, { headers: { "user-agent": "Mozilla/5.0 (Linux; Android 11)" } }), t = await r.text();
    assert.equal(r.status, 200); assert.match(r.headers.get("content-security-policy"), /default-src 'self'/); assert.match(t, /<html lang="vi" data-web="[0-9a-f]{10}">/); assert.doesNotMatch(t, /noindex/);
    for (const f of ["khach.css", "khach-chung.js", "khach.js", "ban-do.js", "install.js"]) { const m = new RegExp(`"\\./${f.replace(".", "\\.")}\\?v=([0-9a-f]{10})"`).exec(t); assert.ok(m, f); assert.equal((await fetch(`${site}/${f}?v=${m[1]}`)).status, 200); }
    for (const f of ["chu-latin.woff2", "chu-viet.woff2"]) assert.equal((await fetch(`${site}/${f}`)).status, 200);
    const visits = () => sys.db.get("SELECT COALESCE(SUM(n),0) n FROM daily_counts WHERE name='visit'").n; assert.equal(visits(), 1);
    const old = await fetch(`${site}/moi.html`, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (Linux; Android 11)" } }); assert.deepEqual([old.status, old.headers.get("location")], [302, "/"]); assert.equal(visits(), 1, "chuyển trang không đếm thành hai lượt");
  } finally { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
  for (const f of ["index.html", "khach.js", "khach-chung.js", "chau-au.js"]) assert.doesNotMatch(read(f).replace(/<symbol[\s\S]*?<\/symbol>/g, ""), /(?<![\d.])0[35789]\d{8}(?!\d)/, f);
  assert.doesNotMatch(read("khach-chung.js"), /name="consent"[^>]*checked/, "ô đồng ý không được tích sẵn");
});
