/** Mở web hai tab thật trong thư mục tạm, có đủ tài khoản hai bên, Zalo giả. Dùng cho các bài thử đi qua đường dẫn thật. */
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createSystem } = require("../server/system");
const { createApp } = require("../server/app");
const { loadConfig } = require("../server/config");
const { FakeZalo } = require("./zalo-gia");
const { ocr } = require("./tep-mau");

const PASS = "mat-ma-thu-8642";
const PEOPLE = [["ql", "Quản Lý Đài", "0900000012", "manager", "dai_loan"], ["cb", "Cán Bộ Đài", "0900000011", "recruiter", "dai_loan"], ["xem", "Người Xem", "0900000013", "viewer", "dai_loan"], ["au", "Cán Bộ Âu", "0900000021", "recruiter", "chau_au"], ["auQL", "Quản Lý Âu", "0900000022", "manager", "chau_au"]];

async function moWeb(t, { allow = [], pushSend } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-mo-")), errors = [], zalo = new FakeZalo();
  const sys = createSystem({ ...loadConfig({ WEB: "hai-ben" }), dataDir: dir }, { adapter: zalo, model: null, ocr, env: {}, pushSend, log: (...a) => errors.push(a.map(String).join(" ")), zaloOptions: { pageDelayMs: 0, retryMs: [20] } });
  const server = createApp(sys).listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  const w = { sys, dir, zalo, tk: {}, u: {}, root: `http://127.0.0.1:${server.address().port}/hai-ben` };
  w.call = async (method, url, { as, body, raw, headers = {} } = {}) => {
    const r = await fetch(`${w.root}/api${url}`, { method, headers: { ...headers, ...(as ? { authorization: `Bearer ${w.tk[as]}` } : {}), ...(raw ? { "content-type": "application/octet-stream" } : body ? { "content-type": "application/json" } : {}) }, body: raw || (body ? JSON.stringify(body) : undefined) }), type = r.headers.get("content-type") || "";
    return { status: r.status, headers: r.headers, data: type.includes("json") ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  w.tk.sa = (await w.call("POST", "/auth/setup", { body: { code: sys.setup.code, name: "Giám Đốc Thử", phone: "0900000001", password: PASS } })).data.token;
  for (const [key, name, phone, role, market] of PEOPLE) {
    w.u[key] = (await w.call("POST", "/admin/users", { as: "sa", body: { name, phone, role, market, password: PASS } })).data.user; w.tk[key] = (await w.call("POST", "/auth/login", { body: { phone, password: PASS } })).data.token; await w.call("POST", "/auth/password", { as: key, body: { current: PASS, next: `${PASS}x` } });
  }
  w.login = async () => { await w.call("POST", "/admin/zalo/qr", { as: "sa" }); for (let i = 0; i < 100 && !sys.zalo.connected; i++) await new Promise(r => setTimeout(r, 10)); assert.ok(sys.zalo.connected); };
  w.send = (as, name, raw, base = "/admin") => w.call("POST", `${base}/files?name=${encodeURIComponent(name)}`, { as, raw });
  w.wait = async (ids, as = "ql", base = "/admin") => { for (let i = 0; i < 400; i++) { const r = (await w.call("GET", `${base}/files?ids=${ids}`, { as })).data; if (r.files.every(f => !["waiting", "reading"].includes(f.status))) return r.files; await new Promise(x => setTimeout(x, 25)); } throw new Error("đọc tệp quá lâu"); };
  t.after(async () => { server.close(); server.closeAllConnections(); await sys.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); assert.deepEqual(errors.filter(e => !allow.some(a => a.test(e))), []); });
  return w;
}
module.exports = { moWeb };
