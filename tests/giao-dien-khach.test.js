/** Trang của khách ở cả hai bản web: public/ (link chính) và public-hai-ben/ (link /hai-ben, có tab Châu Âu). */
const nodeTest = require("node:test"), test = nodeTest, assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), vm = require("vm");
const { createSystem } = require("../server/system"), { createApp } = require("../server/app"), { loadConfig } = require("../server/config"), { forward } = require("../server/webs"), { REGIONS, INDUSTRIES } = require("../server/constants");
const { FakeZalo } = require("./zalo-gia");
/** Hai web tách riêng, mỗi web một thư mục, một link. Phần đọc đơn, tìm, so điều kiện phải đúng ở cả hai. */
const SITES = [{ dir: "public", base: "", parts: [["khach.js", "// ===== Bản đồ chọn nơi làm"]] }, { dir: "public-hai-ben", base: "/hai-ben", parts: [["hieu-cau.js", ""], ["khach-chung.js", "// ===== Bản đồ ====="], ["tim-hop.js", ""], ["khach.js", "// ===== Bản đồ chọn nơi làm"]] }];
const reader = site => f => fs.readFileSync(path.join(__dirname, "..", site.dir, f), "utf8");

/** Chạy phần đầu của các tệp trang khách (đọc đơn, so điều kiện, tìm, lọc), không cần trình duyệt. */
const loader = site => (orders, me = {}) => {
  const code = site.parts.map(([f, mark]) => { const t = reader(site)(f), cut = mark ? t.indexOf(mark) : t.length; assert.ok(cut > 0, f); return t.slice(0, cut); }).join("\n");
  const kept = { [site.base ? "hb_toi" : "tw_toi"]: JSON.stringify(me) }, box = { matchMedia: () => ({ matches: true }), location: { hostname: "x", protocol: "https:" }, addEventListener() {}, document: { documentElement: { dataset: {} }, addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] }, localStorage: { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } } };
  box.window = box; vm.runInNewContext(`${code}\nglobalThis.T = { S, tidy, cap, jobName, placeText, checks, fits, fitLine, whichOrder, overtimeShort, pick, sorted, start(r, i, o) { REGIONS = r; INDUSTRIES = i; ORDERS = o; }, me(m) { ME = m; } };`, box);
  box.T.start(REGIONS, INDUSTRIES, orders); return box.T;
};
const don = x => ({ id: 1, status: "open", title: "Đơn thử", region: "Đài Trung", county: "Chương Hóa", industry: "Công xưởng", published_at: "2026-12-26T00:00:00Z", ...x });

for (const site of SITES) {
  const load = loader(site), read = reader(site), test = (name, fn) => nodeTest(`${name} (${site.dir})`, fn);

  test("Tìm đơn: tên huyện là một cụm, có dấu hay không dấu ra như nhau, cách gọi vùng miền vẫn ra", () => {
    const list = [don({ id: 1, title: "Đóng gói – TP. Đài Nam", region: "Đài Nam", county: "TP. Đài Nam" }), don({ id: 2, title: "Đóng gói – TP. Đài Trung", county: "TP. Đài Trung", summary: "Tuyển nam, đài thọ bữa trưa" }), don({ id: 3, title: "Vận hành máy – Cao Hùng", region: "Đài Nam", county: "Cao Hùng" }), don({ id: 4, title: "Nuôi lợn", industry: "Chăn nuôi" }), don({ id: 5, title: "Thợ hàn", industry: "Cơ khí, thợ hàn" }), don({ id: 6, title: "Kiểm hàng", region: "Đài Nam", county: "" })];
    const T = load(list), ids = q => { T.S.q = q; return [...T.pick()].map(o => o.id).join(); };
    assert.equal(ids("đài nam"), "1,6", "không ra đơn ở Đài Trung có chữ nam, đơn chưa rõ huyện của vùng Đài Nam vẫn giữ"); assert.equal(ids("dai nam"), ids("đài nam")); assert.equal(ids("ĐÀI NAM"), ids("đài nam"));
    assert.equal(ids("miền nam"), "1,3,6"); assert.equal(ids("nuôi heo"), "4"); assert.equal(ids("hàn"), "5", "hàn không ra kiểm hàng"); assert.equal(ids("đóng gói đài trung"), "2"); assert.equal(ids("khongco"), ""); assert.equal(ids(""), "1,2,3,4,5,6");
  });

  test("App cài ra màn hình tên là Đơn Hàng XKLĐ; lời mời nằm sẵn trên thanh dưới, ẩn khi là máy tính, đã cài hoặc khách bấm ẩn", () => {
    const m = JSON.parse(read("app.webmanifest")), html = read("index.html"), main = read(site.base ? "khach-chung.js" : "khach.js"), NAME = "Đơn Hàng XKLĐ"; assert.deepEqual([m.name, m.short_name], [NAME, NAME]); assert.ok(html.includes(`apple-mobile-web-app-title" content="${NAME}"`));
    const bar = html.slice(html.indexOf('<nav class="day"'), html.indexOf("</nav>", html.indexOf('<nav class="day"'))); assert.match(bar, /class="cai-moi hidden" onclick="installApp\(\)"/, "ẩn sẵn, chỉ hiện khi máy cài được"); assert.match(main, /\nshowInstall\(\);/);
    /** Mở trang trên một máy: trả về phần cài app và hàm báo sự kiện của trình duyệt. */
    const open = (ua, kept = {}, standalone = false, path = "/") => { const on = {}, box = { navigator: { userAgent: ua, platform: "", maxTouchPoints: 0 }, location: { hostname: "x", pathname: path }, matchMedia: () => ({ matches: standalone }), document: { documentElement: { dataset: {} } }, localStorage: { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: k => { delete kept[k]; } }, addEventListener: (n, f) => { on[n] = f; }, isSecureContext: false }; box.window = box; vm.runInNewContext(read("install.js"), box); return { app: box.TWApp, fire: (n, e = {}) => on[n]({ preventDefault() {}, ...e }), shown: () => box.TWApp.phone() && !box.TWApp.installed() && !box.TWApp.done }; };
    const AND = "Mozilla/5.0 (Linux; Android 11) Chrome/140 Mobile", kept = {}; assert.equal(open(AND).app.name, NAME); assert.equal(open(AND).shown(), true); assert.equal(open("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)").shown(), true); assert.equal(open("Mozilla/5.0 (Windows NT 10.0)").shown(), false); assert.equal(open(AND, {}, true).shown(), false, "đang mở trong app");
    let w = open(AND, kept); w.fire("appinstalled"); assert.equal(w.shown(), false); assert.equal(open(AND, kept).shown(), false, "đã cài thì lần sau không mời nữa"); assert.equal(open(AND, kept, false, "/admin.html").shown(), true, "app quản lý nhớ riêng");
    w = open(AND, kept); w.fire("beforeinstallprompt"); assert.equal(w.shown(), true, "đã gỡ app thì mời lại"); w.app.hide(); w = open(AND, kept); w.fire("beforeinstallprompt"); assert.equal(w.shown(), false, "khách đã bấm ẩn thì thôi");
  });

  test("So điều kiện: đơn không ghi thì báo hỏi cán bộ, không đoán là đạt hay không đạt", () => {
    const T = load([]), o = don({ gender: "Nam", age_min: 20, age_max: 40, height_male: 165 }), st = (x, me) => Object.fromEntries([...T.checks(x, me)].map(r => [r.name, r.state]));
    assert.deepEqual(st(o, { who: "Nam", age: 30, height: 168, weight: 60 }), { "Nam, nữ": "ok", "Tuổi": "ok", "Chiều cao": "ok", "Cân nặng": "ask" });
    assert.equal(T.fits(o, { who: "Nam", age: 30, weight: 60 }), true, "chưa rõ cân nặng thì vẫn giữ đơn"); assert.equal(T.fits(o, { who: "Nữ" }), false); assert.equal(T.fits(o, { age: 41 }), false); assert.equal(T.fits(o, { who: "Nam", height: 160 }), false);
    assert.equal(T.fits(don({ gender: "Nam / Nữ" }), { who: "Nữ" }), true); assert.equal(T.fits(don({ couple_friendly: true }), { who: "couple" }), true); assert.equal(T.fits(don({ gender: "Nữ" }), { who: "couple" }), false); assert.equal(T.fits(don({ accepts_tattoo: false }), { tattoo: true }), false); assert.equal(st(don({ accepts_tattoo: null }), { tattoo: true })["Hình xăm"], "ask");
    T.me({ who: "Nam", age: 30 }); assert.match(T.fitLine(o), site.base ? /Đạt 2 điều kiện đơn ghi/ : /Nhận nam, hợp tuổi/); T.me({ who: "Nữ", age: 50 }); assert.match(T.fitLine(o), site.base ? /Chưa hợp: nam, nữ \(.*\), tuổi \(/ : /Không nhận nữ, chưa hợp tuổi/); T.me({}); assert.equal(T.fitLine(o), "");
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
}

test("Hai link, hai thư mục: trang chính như cũ không có tab, link /hai-ben có hai tab và chỉ dùng tệp của thư mục riêng", async () => {
  const on = [], run = async (WEB, other) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-")), sys = createSystem({ ...loadConfig({ WEB }), dataDir: dir }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} }), server = createApp(sys, { other }).listen(0, "127.0.0.1"); on.push({ dir, sys, server }); await new Promise(r => server.once("listening", r)); return { sys, port: server.address().port }; };
  const eu = await run("hai-ben"), { sys, port } = await run("", { handle: forward(eu.port), running: true }), site = `http://127.0.0.1:${port}`, phone = { "user-agent": "Mozilla/5.0 (Linux; Android 11)" };
  const visits = () => [sys, eu.sys].map(s => s.db.get("SELECT COALESCE(SUM(n),0) n FROM daily_counts WHERE name='visit'").n).join();
  try {
    const open = async (u, files, at) => {
      const r = await fetch(site + u, { headers: phone }), t = await r.text(); assert.equal(r.status, 200); assert.match(r.headers.get("content-security-policy"), /default-src 'self'/); assert.doesNotMatch(t, /noindex/);
      for (const f of files) { const m = new RegExp(`"${at}/${f.replace(".", "\\.")}\\?v=([0-9a-f]{10})"`).exec(t); assert.ok(m, `${u}: ${f}`); const x = await fetch(`${site}${at}/${f}?v=${m[1]}`); assert.equal(x.status, 200); assert.match(x.headers.get("cache-control"), /immutable/); }
      return { t, web: /<html lang="vi"[^>]* data-web="([0-9a-f]{10})"/.exec(t)[1] };
    };
    const a = await open("/", ["khach.css", "khach.js", "ban-do.js", "install.js"], ""); assert.equal(visits(), "1,0");
    assert.doesNotMatch(a.t, /hai-ben|chau-au|Châu Âu/, "trang chính không có dấu vết của bản hai tab");
    const b = await open("/hai-ben", ["khach.css", "khach-chung.js", "khach.js", "ban-do.js", "install.js"], "/hai-ben"), c = await open("/hai-ben/chau-au", ["khach.css", "khach-chung.js", "chau-au.js", "ban-do-au.js"], "/hai-ben"); assert.equal(visits(), "1,2", "mỗi web đếm khách của mình");
    assert.match(b.t, /<a href="\/hai-ben" aria-current="page">Đài Loan<\/a><a href="\/hai-ben\/chau-au">Châu Âu<\/a>/); assert.match(c.t, /<a href="\/hai-ben">Đài Loan<\/a><a href="\/hai-ben\/chau-au" aria-current="page">/);
    for (const x of [b, c]) { assert.match(x.t, /id="du-lieu"/); assert.doesNotMatch(x.t.replace(/<script type="application\/json"[\s\S]*?<\/script>/, ""), /(?:src|href)="\.\//, "mọi tệp phải có địa chỉ đầy đủ"); assert.match(x.t, /href="\/hai-ben\/admin\.html" class="login-link"/); }
    // Mỗi web một dấu: sửa web này thì app cài từ web kia không phải tải lại.
    const web = async at => (await (await fetch(`${site}${at}/api/public/app`)).json()).web; assert.notEqual(a.web, b.web); assert.deepEqual([await web(""), await web("/hai-ben")], [a.web, b.web]); assert.match(reader(SITES[1])("install.js"), /\/hai-ben\/api\/public\/app/);
    for (const f of ["chu-latin.woff2", "chu-viet.woff2", "app-192.png"]) for (const at of ["", "/hai-ben"]) assert.equal((await fetch(`${site}${at}/${f}`)).status, 200, at + f);
    const m = await (await fetch(`${site}/hai-ben/app.webmanifest`)).json(); assert.deepEqual([m.id, m.start_url, m.scope], ["/hai-ben", "/hai-ben", "/hai-ben"], "cài thành app riêng, không đè app cũ"); for (const enc of ["gzip", "identity"]) assert.equal((await fetch(`${site}/hai-ben/sw.js`, { headers: { "accept-encoding": enc } })).headers.get("service-worker-allowed"), "/hai-ben", enc);
    const old = await fetch(`${site}/moi.html`, { redirect: "manual", headers: phone }); assert.deepEqual([old.status, old.headers.get("location")], [302, "/"]); assert.equal(visits(), "1,2", "chuyển trang không đếm thành hai lượt");
    // Tắt trong Cài đặt: link hai tab về trang chính, trang chính không đổi gì.
    eu.sys.settings.update({ eu_enabled: false }); for (const u of ["/hai-ben", "/hai-ben/chau-au", "/hai-ben/don/1"]) { const r = await fetch(site + u, { redirect: "manual" }); assert.deepEqual([r.status, r.headers.get("location")], [302, "/"], u); }
    assert.equal((await fetch(`${site}/hai-ben/api/public/eu/orders`)).status, 404); assert.equal((await fetch(`${site}/hai-ben/admin.html`)).status, 200, "cán bộ vẫn vào quản trị để bật lại"); assert.equal((await open("/", ["khach.js"], "")).web, a.web);
  } finally { for (const { dir, sys, server } of on) { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } }
  for (const s of SITES) for (const f of fs.readdirSync(path.join(__dirname, "..", s.dir)).filter(f => /^(index\.html|khach.*\.js|chau-au\.js)$/.test(f))) { const t = reader(s)(f); assert.doesNotMatch(t.replace(/<symbol[\s\S]*?<\/symbol>/g, ""), /(?<![\d.])0[35789]\d{8}(?!\d)/, `${s.dir}/${f}`); assert.doesNotMatch(t, /name="consent"[^>]*checked/, "ô đồng ý không được tích sẵn"); }
});
