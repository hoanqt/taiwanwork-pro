/**
 * Kiểm thử tổng (lần 12, chỉ web hai tab): đi qua MỌI đường dẫn của máy chủ thay mặt từng vai trò.
 * - Ai vào được đường nào phải khớp bảng tests/bang-quyen.json. Đổi quyền có chủ ý thì chạy `GHI_BANG_QUYEN=1 node --test tests/tong-the.test.js` rồi đọc kỹ chỗ khác trong git trước khi lưu.
 * - Gửi dữ liệu sai kiểu vào mọi đường dẫn: máy chủ phải từ chối gọn, không được báo lỗi 500.
 */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { moWeb } = require("./mo-web"), { createApp } = require("../server/app");

const PASS = "mat-ma-thu-8642", FILE = path.join(__dirname, "bang-quyen.json"), ok = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };
const AI = { khach: "Khách", sa: "Super Admin", ql: "Quản lý Đài Loan", auQL: "Quản lý Châu Âu", cb: "Tuyển dụng Đài Loan", au: "Tuyển dụng Châu Âu", cs: "Chăm sóc", bt: "Biên tập", web: "Quản trị web", xem: "Chỉ xem" };
/** Gọi các đường này là mất phiên hay đổi mật khẩu của người đang thử. */
const BO = /^(POST \/auth\/(logout|password)|POST \/admin\/users\/:id\/reset-password)$/;

async function dung(t) {
  const w = await moWeb(t); for (const [k, name, phone, role] of [["cs", "Chăm Sóc", "0900000014", "care"], ["bt", "Biên Tập", "0900000015", "editor"], ["web", "Quản Trị Web", "0900000016", "web_admin"]]) {
    ok(await w.call("POST", "/admin/users", { as: "sa", body: { name, phone, role, market: "dai_loan", password: PASS } })); w.tk[k] = ok(await w.call("POST", "/auth/login", { body: { phone, password: PASS } })).token; ok(await w.call("POST", "/auth/password", { as: k, body: { current: PASS, next: `${PASS}x` } }));
  }
  w.routes = createApp(w.sys).locals.routes.map(r => ({ ...r, url: r.url.replace(/^\/api/, "") })).filter(r => !BO.test(`${r.method} ${r.url}`)); return w;
}
const goi = (w, r, as, id, body) => w.call(r.method, r.url.replace(/:[a-z]+/g, id), { as: as === "khach" ? undefined : as, body: r.method === "GET" || r.method === "DELETE" ? undefined : body });

test("Ai vào được đường dẫn nào: đúng bảng quyền, từng vai trò, cả hai bên", async t => {
  const w = await dung(t), bang = {};
  for (const r of w.routes) { const vao = []; for (const k of Object.keys(AI)) { const y = await goi(w, r, k, "999999", {}); const code = (y.data && y.data.code) || ""; if (!["UNAUTHENTICATED", "FORBIDDEN", "OTHER_SIDE"].includes(code)) vao.push(k); } bang[`${r.method} ${r.url}`] = vao.join(" "); }
  if (process.env.GHI_BANG_QUYEN) fs.writeFileSync(FILE, `${JSON.stringify(bang, null, 1)}\n`);
  assert.deepEqual(bang, JSON.parse(fs.readFileSync(FILE, "utf8")));
});

test("Gửi dữ liệu sai kiểu, quá dài vào mọi đường dẫn: máy chủ từ chối gọn, không hỏng", async t => {
  const w = await dung(t), loi = [], KEYS = ["id", "ids", "name", "title", "text", "message", "phone", "note", "status", "query", "q", "items", "officer_id", "action", "subscription", "market", "side", "page", "role", "password", "kind", "step", "order_id", "reason", "body", "detail", "rows", "list", "n", "papers", "dates", "key", "value", "code", "token", "lead_id", "context", "history", "fee_text", "total_slots", "country", "data", "at", "when", "due_at", "consent", "templates", "sections", "logo", "colors"];
  const sai = [{ a: 1 }, ["x"], 7, null, false], than = [...sai.map((_v, i) => Object.fromEntries(KEYS.map((k, j) => [k, sai[(i + j) % sai.length]]))), Object.fromEntries(KEYS.map(k => [k, "x".repeat(3000)])), ["a"], {}];
  for (const r of w.routes) for (const k of ["khach", "sa", "cb", "auQL"]) for (const id of /:/.test(r.url) ? ["abc", "-1", "%2e%2e%2f", "1e9"] : [""]) for (const b of r.method === "GET" || r.method === "DELETE" ? [0] : id && id !== "abc" ? than.slice(0, 1) : than) { const y = await goi(w, r, k, id, b); if (y.status >= 500 && y.status !== 503) loi.push(`${k} ${r.method} ${r.url} ${id} ${JSON.stringify(b).slice(0, 60)}: ${y.status}`); }
  for (const r of w.routes.filter(x => x.method === "GET")) for (const q of ["?page=-1&size=abc&status[]=x&q[a]=1", "?days=1e99&from=2020-99-99&to=x&side=zzz&market=zzz", "?ids=a,b,,&all=&size=99999999&page=99999999"]) { const y = await w.call("GET", r.url.replace(/:[a-z]+/g, "1") + q, { as: "sa" }); if (y.status >= 500 && y.status !== 503) loi.push(`GET ${r.url}${q}: ${y.status}`); }
  assert.deepEqual([...new Set(loi)], []);
});
