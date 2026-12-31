/** Chia sẻ tin, ảnh từ Zalo sang app quản trị trên cùng một điện thoại: phần chạy nền sw.js giữ đồ lại, nap-don.js đọc ra. Không cần nối nick Zalo. */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path"), vm = require("vm");
const WEB = [["public", "https://web.thu"], ["public-hai-ben", "https://web.thu/hai-ben"]], read = (d, f) => fs.readFileSync(path.join(__dirname, "..", d, f), "utf8");

/** Mở sw.js với kho giữ tệp trong bộ nhớ; trả về hàm gửi một lần chia sẻ, giống Android gửi biểu mẫu vào trang quản trị. */
function phone(dir) {
  const on = {}, kept = new Map(); let now = 1e12;
  const caches = { open: async name => ({ put: async (k, res) => { kept.set(`${name} ${k}`, res); } }) };
  // Response.redirect của trình duyệt nhận địa chỉ đầy đủ, giống Node.
  vm.runInNewContext(read(dir, "sw.js"), { URL, Response, Request, FormData, encodeURIComponent, caches, fetch: async () => new Response("trang"), Date: { now: () => (now += 5) }, self: { location: { origin: "https://web.thu" }, addEventListener: (e, f) => { on[e] = f; }, skipWaiting() {}, clients: {}, registration: {} } });
  const send = async (url, fill, { method = "POST", mode = "navigate" } = {}) => {
    const f = new FormData(); fill(f); const q = new Request(url, { method, ...(method === "POST" ? { body: f } : {}) }); Object.defineProperty(q, "mode", { value: mode });
    let out = null; on.fetch({ request: q, preloadResponse: null, respondWith: p => { out = p; } }); return out && (await out);
  };
  return { send, kept };
}
const photo = (name, size = 3, type = "image/jpeg") => new File([new Uint8Array(size)], name, { type });

test("Chia sẻ từ Zalo: tin chữ và nhiều ảnh được gom lại, đúng web, rồi mở trang Lấy đơn", async () => {
  for (const [dir, base] of WEB) {
    const { send, kept } = phone(dir);
    const r = await send(`${base}/admin.html`, f => { f.set("text", "Đơn nhà máy cần 6 nam"); });
    assert.equal(r.status, 303); assert.equal(r.headers.get("location"), `${base}/admin.html#chia-se`, dir); assert.equal(kept.size, 1);
    // Chia sẻ thêm ảnh thì cộng dồn với tin chữ trước đó, không đè lên.
    await send(`${base}/admin.html`, f => { f.append("tep", photo("Đơn 1.jpg")); f.append("tep", photo("đơn 2.jpg", 5)); f.append("tep", photo("rong.jpg", 0)); });
    const keys = [...kept.keys()]; assert.equal(keys.length, 3, "một tin, hai ảnh; tệp rỗng thì bỏ"); assert.ok(keys.every(k => k.startsWith(`tin-chia-se ${base}/chia-se/`)), "đồ của web nào nằm ở địa chỉ web đó");
    assert.equal(await kept.get(keys[0]).text(), "Đơn nhà máy cần 6 nam"); assert.equal(decodeURIComponent(kept.get(keys[1]).headers.get("x-ten")), "Đơn 1.jpg"); assert.equal(kept.get(keys[1]).headers.get("content-type"), "image/jpeg"); assert.equal((await kept.get(keys[2]).arrayBuffer()).byteLength, 5);
    // Zalo gửi liên kết riêng ở ô url: ghép vào tin. Chia sẻ trống vẫn mở trang để báo là chưa nhận được gì.
    await send(`${base}/admin.html`, f => { f.set("title", ""); f.set("text", "Tin"); f.set("url", "https://vi.du/don"); }); assert.equal(await [...kept.values()].at(-1).text(), "Tin\nhttps://vi.du/don");
    assert.equal((await send(`${base}/admin.html`, () => {})).status, 303); assert.equal(kept.size, 4);
    const many = phone(dir); await many.send(`${base}/admin.html`, f => { for (let i = 0; i < 25; i++) f.append("tep", photo(`${i}.jpg`)); }); assert.equal(many.kept.size, 20, "một lần nhận tối đa 20 tệp");
  }
});

test("Chia sẻ từ Zalo: chỉ trang quản trị nhận, đường dẫn API và trang khách không bị chặn lại", async () => {
  const { send, kept } = phone("public");
  assert.equal(await send("https://web.thu/api/admin/intake/paste", f => f.set("text", "x")), null); assert.equal(await send("https://web.thu/", f => f.set("text", "x")), null);
  assert.equal(await send("https://web.thu/admin.html", f => f.set("text", "x"), { mode: "cors" }), null, "chỉ nhận khi máy mở trang, không nhận lệnh gọi ngầm"); assert.equal(kept.size, 0);
});

test("App quản trị của hai web khai báo nhận tin, ảnh, PDF, Word, Excel; app của khách thì không", () => {
  for (const [dir] of WEB) {
    const s = JSON.parse(read(dir, "quan-ly.webmanifest")).share_target; assert.equal(s.action, "./admin.html"); assert.equal(s.method, "POST"); assert.equal(s.enctype, "multipart/form-data"); assert.equal(s.params.text, "text");
    assert.equal(s.params.files.length, 1); const { name, accept } = s.params.files[0]; assert.equal(name, "tep"); for (const t of ["image/*", "application/pdf", ".docx", ".xlsx"]) assert.ok(accept.includes(t), `${dir} thiếu ${t}`);
    // Có text/plain ở đây thì Android đưa tin chữ vào dạng tệp, trang quản trị không đọc ra.
    assert.ok(!accept.some(t => t.startsWith("text/")), "tin chữ phải đi theo ô text");
    assert.equal(JSON.parse(read(dir, "app.webmanifest")).share_target, undefined);
    // Tên trong lời hướng dẫn lấy từ thẻ này, phải trùng tên app người dùng thấy trong bảng chia sẻ.
    assert.ok(read(dir, "admin.html").includes(`name="apple-mobile-web-app-title" content="${JSON.parse(read(dir, "quan-ly.webmanifest")).short_name}"`), dir);
  }
});
