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
test("Nối tên miền: nhận link dán nguyên, lấy đúng mã từ câu lệnh, không ghi đè cài đặt khác", () => {
  const { cleanDomain, cleanToken, setEnv } = require("../scripts/ket-noi-ten-mien");
  assert.equal(cleanDomain(" https://DaiLoan.vi-du.com.vn/admin.html "), "dailoan.vi-du.com.vn");
  for (const bad of ["", "localhost", "ten mien.vn", "a..vn", "-a.vn"]) assert.equal(cleanDomain(bad), "", bad);
  const token = Buffer.from(JSON.stringify({ a: "0".repeat(32), t: "00000000-0000-0000-0000-000000000000", s: "dGh1" })).toString("base64");
  assert.equal(cleanToken(`cloudflared.exe service install ${token}`), token);
  assert.equal(cleanToken("eyJ" + "x".repeat(60)), ""); assert.equal(cleanToken("mật khẩu"), "");
  const env = setEnv("SECRET_KEY=abc\r\nTEN_MIEN=cu.vn", { TEN_MIEN: "moi.vn", TUNNEL_TOKEN: "x$&y" });
  assert.equal(env, "SECRET_KEY=abc\nTEN_MIEN=moi.vn\nTUNNEL_TOKEN=x$&y\n");
});
