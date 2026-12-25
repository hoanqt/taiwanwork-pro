/** Chạy trên máy thử của GitHub: tạo tài khoản tại chỗ, chờ link rồi dùng web qua đúng link công khai. Không dùng với dữ liệu thật. */
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const root = path.join(__dirname, ".."), wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, fn, seconds) => { for (let i = 0; i < seconds; i++) { const v = await fn(); if (v) return v; await wait(1000); } throw new Error("Hết giờ chờ: " + what); };
const read = f => { try { return fs.readFileSync(path.join(root, f), "utf8"); } catch { return ""; } };
const pass = "thu-" + crypto.randomBytes(12).toString("hex") + "9";
async function call(base, method, url, body, token) {
  const r = await fetch(base + url, { method, headers: { ...(body ? { "content-type": "application/json", origin: base } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { status: r.status, d };
}
const must = (ok, msg) => { if (!ok) throw new Error("TRƯỢT: " + msg); console.log("ĐẠT: " + msg); };
(async () => {
  const code = (await until("mã thiết lập", () => /: (\d{8})/.exec(read("data/MA-THIET-LAP.txt")), 240))[1];
  await wait(3000); must(!read("LINK-NHAN-VIEN.txt"), "chưa có tài khoản quản trị thì chưa mở link");
  const local = "http://127.0.0.1:3000";
  must((await call(local, "POST", "/api/auth/setup", { code, name: "Giám Đốc Thử", phone: "0900000001", password: pass })).status < 300, "tạo Super Admin tại máy");
  const link = await until("link", () => (/https:\/\/\S+\.trycloudflare\.com/.exec(read("LINK-NHAN-VIEN.txt")) || [])[0], 240);
  console.log("LINK:", link); await wait(5000);
  must(String((await call(link, "GET", "/")).d).includes("TaiwanWork"), "trang công khai mở được qua internet");
  must((await call(link, "GET", "/admin.html")).status === 200, "trang quản trị mở được qua internet");
  must((await call(link, "GET", "/api/admin/orders")).status === 401, "người lạ không xem được dữ liệu quản trị");
  must((await call(link, "POST", "/api/public/applications", { name: "Cán Bộ Thử", phone: "0900000002", password: pass })).status === 200, "nhân viên gửi đăng ký");
  const t = (await call(link, "POST", "/api/auth/login", { phone: "0900000001", password: pass })).d.token; must(!!t, "đăng nhập qua internet");
  const a = (await call(link, "GET", "/api/admin/users", null, t)).d.applications.find(x => x.status === "pending");
  must((await call(link, "POST", `/api/admin/applications/${a.id}/approve`, { role: "recruiter" }, t)).status === 200, "duyệt nhân viên");
  const staff = (await call(link, "POST", "/api/auth/login", { phone: "0900000002", password: pass })).d.token; must(!!staff, "nhân viên đăng nhập");
  must((await call(link, "GET", "/api/admin/users", null, staff)).status === 403, "nhân viên không vào được mục tài khoản");
  must((await call(link, "POST", "/api/admin/orders", { title: "Đơn thử qua internet", region: "Đài Trung", industry: "CNC", total_slots: 3, base_salary_ntd: 31000, publish: true }, t)).status < 300, "đăng đơn");
  must((await call(link, "GET", "/api/public/orders")).d.count === 1, "đơn hiện trên trang công khai");
  must(!!(await call(link, "POST", "/api/agent", { message: "nam 25 tuổi muốn đi Đài Trung", history: [], context: {} })).d.reply, "trợ lý trả lời");
  const ips = (await call(link, "GET", "/api/admin/audit?page=1", null, t)).d.rows.map(r => r.ip).filter(Boolean);
  must(ips.some(x => !/^(::1|127\.|::ffff:127\.)/.test(x)), "nhận đúng địa chỉ mạng của từng người, không gộp chung một máy");
  const hold = Number(process.env.GIU_LINK_GIAY || 0); if (hold) { console.log(`Giữ link ${hold} giây`); await wait(hold * 1000); }
})().catch(e => { console.error(e.message); process.exit(1); });
