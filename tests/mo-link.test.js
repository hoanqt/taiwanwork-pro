const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { findLink, getTool, messageFor, TOOLS } = require("../scripts/mo-link");

test("Mở link: lấy đúng link từ nhật ký, không nhầm địa chỉ dịch vụ", () => {
  assert.equal(findLink('ERR failed Post "https://api.trycloudflare.com/tunnel"'), "");
  assert.equal(findLink("INF |  https://red-blue-green-xyz.trycloudflare.com      |"), "https://red-blue-green-xyz.trycloudflare.com");
  assert.match(messageFor("https://a-b.trycloudflare.com"), /https:\/\/a-b\.trycloudflare\.com\/admin\.html/);
});
test("Mở link: công cụ tải về sai mã thì bị bỏ, không được lưu", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-cc-"));
  await assert.rejects(getTool(dir, async () => new Response("giả mạo"), "win32-x64"), /không đúng bản gốc/);
  assert.deepEqual(fs.readdirSync(dir), []);
  await assert.rejects(getTool(dir, async () => new Response("", { status: 404 }), "win32-x64"), /404/);
  await assert.rejects(getTool(dir, fetch, "may-la"), /chưa được hỗ trợ/);
  for (const [, h] of Object.values(TOOLS)) assert.match(h, /^[0-9a-f]{64}$/);
  fs.rmSync(dir, { recursive: true });
});
const { cleanDomain, setEnv, domainState, connect } = require("../scripts/ket-noi-ten-mien");
const UUID = "6ff42ae2-765d-4adf-8112-31c55c1551ef";

test("Tên miền: nhận link dán nguyên, không ghi đè cài đặt khác", () => {
  assert.equal(cleanDomain(" https://DonHangXKLD.dpdns.org/admin.html "), "donhangxkld.dpdns.org");
  for (const bad of ["", "localhost", "ten mien.vn", "a..vn", "-a.vn"]) assert.equal(cleanDomain(bad), "", bad);
  assert.equal(setEnv("SECRET_KEY=abc\r\nTEN_MIEN=cu.vn", { TEN_MIEN: "moi.vn", KHAC: "x$&y" }), "SECRET_KEY=abc\nTEN_MIEN=moi.vn\nKHAC=x$&y\n");
});
test("Tên miền: phân biệt chưa đăng ký, chưa trỏ, đã sẵn sàng", async () => {
  const dns = table => async n => { if (table[n]) return table[n]; throw Object.assign(new Error("x"), { code: table.loi || "ENOTFOUND" }); };
  const parent = { "dpdns.org": ["ns1.dpdns.org"] }, cf = ["ana.ns.cloudflare.com", "bob.ns.cloudflare.com"], d = "vi-du.dpdns.org";
  assert.equal((await domainState(d, dns(parent))).state, "chua_dang_ky");
  assert.equal((await domainState(d, dns({ ...parent, [d]: ["ns1.khac.net"] }))).state, "chua_tro");
  assert.equal((await domainState(d, dns({ ...parent, [d]: cf }))).state, "san_sang");
  assert.deepEqual(await domainState("web.vi-du.com.vn", dns({ "vi-du.com.vn": cf })), { state: "san_sang", zone: "vi-du.com.vn" });
  assert.equal((await domainState(d, dns({ loi: "ETIMEOUT" }))).state, "khong_tra_duoc");
});
test("Tên miền: tạo đường hầm một lần, chọn nhầm tên miền thì báo, không tự ghi đè", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-tm-")), calls = []; let cert = false, route = { code: 0, out: `INF Added CNAME vi-du.dpdns.org which will route to this tunnel tunnelID=${UUID}` }, yes = false;
  const run = async a => {
    calls.push(a.join(" "));
    if (a[1] === "login") { cert = true; return { code: 0, out: "" }; }
    if (a[1] === "create") { fs.writeFileSync(a[3], JSON.stringify({ TunnelID: UUID })); return { code: 0, out: `Created tunnel ${a[4]} with id ${UUID}` }; }
    if (a.includes("--overwrite-dns")) return { code: 0, out: "INF Added CNAME vi-du.dpdns.org which will route to this tunnel" };
    return route;
  };
  const go = () => connect({ domain: "vi-du.dpdns.org", dir, port: 3000, run, hasCert: () => cert, confirm: async () => yes });
  const r = await go(); assert.equal(r.id, UUID);
  assert.match(fs.readFileSync(r.conf, "utf8"), new RegExp(`tunnel: ${UUID}\\ncredentials-file: ".*duong-ham.json"\\nurl: http://127.0.0.1:3000`));
  await go(); assert.equal(calls.filter(c => c.includes("tunnel create")).length, 1); assert.equal(calls.filter(c => c.includes("login")).length, 1);
  route = { code: 0, out: "INF Added CNAME vi-du.dpdns.org.khac.com which will route to this tunnel" }; await assert.rejects(go(), /chọn nhầm tên miền/);
  route = { code: 1, out: "An A, AAAA, or CNAME record with that host already exists." }; await assert.rejects(go(), /chưa thay đổi gì/);
  assert.ok(!calls.some(c => c.includes("--overwrite-dns"))); yes = true; await go(); assert.ok(calls.some(c => c.includes("--overwrite-dns")));
  fs.rmSync(dir, { recursive: true });
});
