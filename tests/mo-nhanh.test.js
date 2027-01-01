/** Mở trang quản trị web hai tab nhanh: gộp tệp khi gửi đi, hỏi máy chủ trước một lượt mà không lẫn người, không nhớ nội dung. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), vm = require("vm"), zlib = require("zlib");
const { moWeb } = require("./mo-web");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { FakeZalo } = require("./zalo-gia");

const DIR = path.join(__dirname, "..", "public-hai-ben"), scripts = html => [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);

test("Trang quản trị web hai tab chỉ tải một tệp .js gộp, đủ mọi tệp đúng thứ tự, máy giữ lại được", async t => {
  const w = await moWeb(t), html = await (await fetch(`${w.root}/admin.html`)).text(), got = scripts(html), want = scripts(fs.readFileSync(path.join(DIR, "admin.html"), "utf8")).map(f => f.slice(2)).filter(f => f !== "mo-nhanh.js");
  assert.equal(got.length, 2); assert.match(got[0], /^\/hai-ben\/mo-nhanh\.js\?v=\w{10}$/); assert.match(got[1], /^\/hai-ben\/gop-quan-tri\.js\?v=\w{10}$/); assert.ok(want.length > 20); assert.equal(want.at(-1), "admin.js");
  const at = w.root.replace("/hai-ben", ""), r = await fetch(at + got[1]), body = await r.text(); assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /javascript/); assert.match(r.headers.get("cache-control"), /max-age=31536000/); assert.match(r.headers.get("vary"), /Accept-Encoding/i);
  let from = 0; for (const f of want) { const i = body.indexOf(`/* ${f} */\n${fs.readFileSync(path.join(DIR, f), "utf8")}`, from); assert.ok(i >= from, `thiếu hoặc sai thứ tự: ${f}`); from = i + 1; } new vm.Script(body, { filename: "gop-quan-tri.js" });
  assert.match((await fetch(`${at}/hai-ben/gop-quan-tri.js?v=cu`)).headers.get("cache-control"), /no-cache/, "dấu cũ thì phải hỏi lại"); const plain = await fetch(at + got[1], { headers: { "accept-encoding": "identity" } }); assert.equal(plain.headers.get("content-encoding"), null); assert.equal(await plain.text(), body);
  assert.ok(zlib.gzipSync(body).length < 300e3, "gộp lại mà quá nặng thì phải tách phần ít dùng");
});

test("Web chính giữ nguyên cách tải từng tệp", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-mn-")), sys = createSystem({ ...loadConfig({}), dataDir: dir }, { adapter: new FakeZalo(), model: null, env: {}, log: () => {} }), server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }); const at = `http://127.0.0.1:${server.address().port}`, got = scripts(await (await fetch(`${at}/admin.html`)).text());
  assert.ok(got.length > 8 && got.every(s => !/gop-quan-tri|mo-nhanh/.test(s))); assert.equal((await fetch(`${at}/gop-quan-tri.js`)).status, 404);
});

/** Chạy mo-nhanh.js như trong trình duyệt. kho là localStorage, hoi là các câu đã gửi đi. */
function mo({ kho = {}, hash = "", loi = false } = {}) {
  const hoi = [], on = {}, hen = [], box = { location: { hash }, localStorage: { getItem: k => kho[k] ?? null, setItem: (k, v) => { kho[k] = v; }, removeItem: k => { delete kho[k]; } }, addEventListener: (e, f) => { on[e] = f; }, setTimeout: f => hen.push(f), clearTimeout() {}, Date, Map, JSON, Object, Array, Promise,
    fetch: (url, o) => { hoi.push([url.replace("/hai-ben/api", ""), o.headers.Authorization]); return loi ? Promise.reject(new Error("mất mạng")) : Promise.resolve({ url }); } };
  box.window = box; vm.runInNewContext(fs.readFileSync(path.join(DIR, "mo-nhanh.js"), "utf8"), box); return { A: box.TWAhead, hoi, kho, on, xong: () => hen.at(-1) && hen.at(-1)() };
}

test("Hỏi trước: nhớ địa chỉ câu hỏi của lần trước, mỗi câu dùng một lần, đúng người mới được dùng", async () => {
  const kho = { hb_phien: "A" }, m = mo({ kho }); assert.deepEqual(m.hoi, [["/auth/me", "Bearer A"], ["/admin/meta", "Bearer A"]]);
  for (const u of ["/admin/overview", "/admin/orders?status=published&size=1", "/admin/orders?q=nguyen+van", "/admin/find-all?q=x", "/admin/leads?tu=0900000001", "/auth/device", "/admin/overview"]) m.A.saw(u); m.xong();
  assert.deepEqual(JSON.parse(kho.hb_mo_nhanh), { "": ["/admin/overview", "/admin/orders?status=published&size=1"] }, "không ghi chữ người dùng gõ để tìm"); m.A.saw("/admin/users"); m.on.pagehide(); assert.ok(!kho.hb_mo_nhanh.includes("users"), "mở xong thì thôi ghi");
  const n = mo({ kho }); assert.deepEqual(n.hoi.map(x => x[0]), ["/auth/me", "/admin/meta", "/admin/overview", "/admin/orders?status=published&size=1"]); assert.ok(await n.A.take("/admin/overview", "A")); assert.equal(n.A.take("/admin/overview", "A"), null, "lần hai phải hỏi máy chủ"); assert.equal(n.A.take("/admin/meta", "B"), null, "người khác không dùng được");
  n.A.forget(); assert.equal(kho.hb_mo_nhanh, undefined); assert.equal(n.A.take("/auth/me", "A"), null);
});

test("Chưa đăng nhập thì không hỏi gì; link đặt mật khẩu không bị ghi lại; mất mạng thì để trang tự hỏi lại", async () => {
  assert.deepEqual(mo().hoi, []); const kho = { hb_phien: "A" }, m = mo({ kho, hash: "#dat-mat-khau=Ab3_bi-mat-90" }); assert.deepEqual(m.hoi, []); m.A.saw("/admin/overview"); m.on.pagehide(); assert.equal(kho.hb_mo_nhanh, undefined);
  const x = mo({ kho: { hb_phien: "A" }, loi: true }); await assert.rejects(x.A.take("/auth/me", "A")); const y = mo(); y.A.entered("C"); assert.deepEqual(y.hoi, [["/admin/meta", "Bearer C"]]);
});
