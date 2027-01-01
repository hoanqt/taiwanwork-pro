/** Trang hướng dẫn cho cán bộ ở web hai tab: chữ trong hướng dẫn phải đúng tên nút thật, ảnh phải có và đúng cỡ. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), DIR = path.join(ROOT, "public-hai-ben"), read = f => fs.readFileSync(path.join(DIR, f), "utf8");

const load = me => { const window = {}; new Function("window", read("huong-dan.js"))(window); return window.TWHuongDan({ esc: x => x, act() {}, go() {}, me: () => me, side: () => me.side || "dai_loan", may: x => !(me.cant || []).includes(x), canOpen: id => !(me.no || []).includes(id) }); };
const shown = me => { const m = {}; load(me).page(m); return m.innerHTML; };

test("Hướng dẫn: mọi tên nút, tên mục có thật trong trang quản trị, trang mở ra có thật", () => {
  const html = read("admin.html"), files = [...html.matchAll(/src="\.\/([\w-]+\.js)"/g)].map(x => x[1]).filter(f => f !== "huong-dan.js"), code = files.map(read).join("\n"), { GUIDES, COMMON } = load({ role: "super_admin" });
  const pages = new Set([...read("admin.js").matchAll(/\["(\w+)", "[^"]+", "[\w.]+", "(?:dai_loan|chau_au|hai_ben)"/g)].map(x => x[1])); pages.add("me"); assert.ok(pages.size > 20);
  const roles = { super_admin: "super_admin", manager: "manager", recruiter: "recruiter", care: "care" }, seen = new Set(); assert.deepEqual(Object.keys(GUIDES), Object.keys(roles));
  for (const [role, [name, jobs]] of Object.entries(GUIDES)) for (const [title, steps, pic, to] of [...COMMON, ...jobs]) {
    const at = `${name}, ${title}`; assert.ok(steps.length >= 2 && steps.length <= 5, at); assert.ok(pages.has(to), `${at}: trang ${to}`);
    for (const b of steps.join(" ").matchAll(/<b>([^<]+)<\/b>/g)) assert.ok(code.includes(b[1]), `${at}: không có chữ "${b[1]}" trong trang quản trị`);
    assert.doesNotMatch(steps.join(" "), /\d{9,}/, at); if (pic) seen.add(pic);
  }
  const have = fs.readdirSync(path.join(DIR, "hd")).map(f => f.replace(/\.png$/, "")).sort(); assert.deepEqual([...seen].sort(), have, "ảnh thừa hay thiếu");
  const drawn = shown({ role: "super_admin" }) + Object.keys(GUIDES).map(k => shown({ role: k })).join(""); let total = 0;
  for (const p of have) { const b = fs.readFileSync(path.join(DIR, "hd", `${p}.png`)); total += b.length; assert.equal(b.readUInt32BE(16), 620, p); assert.ok(drawn.includes(`/hai-ben/hd/${p}.png" width="620" height="${b.readUInt32BE(20)}"`), `cỡ ảnh ${p}`); }
  assert.ok(total < 1.5e6, "ảnh nặng quá thì máy yếu mở chậm");
});

test("Hướng dẫn: cán bộ chỉ thấy bộ việc của mình, Super Admin và Quản lý xem được mọi bộ, không mời mở trang không vào được", () => {
  const tabs = html => [...html.matchAll(/data-act="vai"/g)].length;
  assert.equal(tabs(shown({ role: "super_admin" })), 4); assert.equal(tabs(shown({ role: "manager" })), 4); for (const role of ["recruiter", "care", "editor", "viewer", "web_admin"]) assert.equal(tabs(shown({ role })), 0, role);
  const care = shown({ role: "care", no: ["orders", "overview", "scan", "users", "settings"] }); assert.match(care, /Mẫu câu nhắn khách/); assert.doesNotMatch(care, /Bật khóa|Thêm nick Zalo/);
  const web = shown({ role: "web_admin", no: ["orders", "overview", "scan", "users"] }); assert.match(web, /Bảng phí/); assert.doesNotMatch(web, /Bật khóa|Thêm tài khoản/);
  assert.doesNotMatch(shown({ role: "viewer", cant: ["orders.create", "orders.edit_unpublished"] }), /Đưa đơn vào web|Bổ sung đơn/);
  assert.match(shown({ role: "recruiter", side: "chau_au" }), /data-to="euintake"/); assert.doesNotMatch(shown({ role: "recruiter", no: ["scan"] }), /data-to="scan"/);
});
