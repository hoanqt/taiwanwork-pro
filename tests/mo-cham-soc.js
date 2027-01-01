/** Web hai tab có đủ người hai bên, vài đơn đang đăng và điện thoại giả nhận câu báo. Dùng chung cho ca thử chăm sóc khách và hồ sơ người lao động. */
const assert = require("node:assert/strict"), crypto = require("crypto");
const { moWeb } = require("./mo-web");

const PASS = "mat-ma-thu-8642", DAY = 86400e3, u64 = s => Buffer.from(s, "base64url");
const good = r => { assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
/** Điện thoại giả: có khóa riêng, giải mã được câu báo như máy thật. */
function dienThoai(name) {
  const ec = crypto.createECDH("prime256v1"), auth = crypto.randomBytes(16), p256dh = ec.generateKeys(); const sub = { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: p256dh.toString("base64url"), auth: auth.toString("base64url") } };
  const open = b => {
    const salt = b.subarray(0, 16), as = b.subarray(21, 86), h = (k, s, i, n) => Buffer.from(crypto.hkdfSync("sha256", k, s, i, n)), ikm = h(ec.computeSecret(as), auth, Buffer.concat([Buffer.from("WebPush: info\0"), p256dh, as]), 32);
    const d = crypto.createDecipheriv("aes-128-gcm", h(ikm, salt, "Content-Encoding: aes128gcm\0", 16), h(ikm, salt, "Content-Encoding: nonce\0", 12)); d.setAuthTag(b.subarray(-16)); const out = Buffer.concat([d.update(b.subarray(86, -16)), d.final()]); assert.equal(out.at(-1), 2); return JSON.parse(out.subarray(0, -1));
  };
  return { sub, open };
}
/** Web có đủ người hai bên, thêm một Cán bộ chăm sóc, vài đơn đang đăng, và mỗi người bật báo trên một máy. */
async function mo(t, { v2 = true, on = ["sa", "ql", "cb", "cs", "au", "auQL"] } = {}) {
  const sent = [], phones = {}, w = await moWeb(t, { pushSend: async (url, o) => { const k = url.split("/").pop(); sent.push({ to: k, headers: o.headers, ...phones[k].open(o.body) }); return { status: w.dead === k ? 410 : 201 }; } }); w.sent = sent;
  good(await w.call("PATCH", "/admin/settings", { as: "sa", body: { hotline_phone: "0900000009", company_name: "Công ty Thử", lead_form_enabled: true } })); if (v2) w.sys.settings.update({ lead_v2: true });
  w.u.cs = good(await w.call("POST", "/admin/users", { as: "sa", body: { name: "Chăm Sóc Đài", phone: "0900000014", role: "care", market: "dai_loan", password: PASS } })).user; w.tk.cs = good(await w.call("POST", "/auth/login", { body: { phone: "0900000014", password: PASS } })).token; good(await w.call("POST", "/auth/password", { as: "cs", body: { current: PASS, next: `${PASS}x` } })); w.u.sa = good(await w.call("GET", "/auth/me", { as: "sa" })).user;
  const add = async (at, as, body, officer) => { const o = good(await w.call("POST", at, { as, body: { ...body, officer_id: officer } })).order; good(await w.call("POST", `${at}/${o.id}/publish`, { as })); return o.id; };
  w.don = await add("/admin/orders", "ql", { title: "Đóng gói – Đài Trung", company_name: "Xưởng Mai", industry: "Công xưởng", region: "Đài Trung", county: "Chương Hóa", total_slots: 3, base_salary_ntd: 31000 }, w.u.cb.id);
  w.donAu = await add("/admin/eu/orders", "auQL", { title: "Hái cà chua – Hy Lạp", country: "Hy Lạp", industry: "Nông nghiệp", employer: "Trại Thử", total_slots: 4, salary_min: 950, currency: "EUR" }, w.u.au.id);
  w.bat = async k => { phones[k] = dienThoai(k); good(await w.call("POST", "/admin/push", { as: k, body: { subscription: phones[k].sub, name: `Máy ${k}` } })); }; for (const k of on) await w.bat(k);
  w.may = k => (phones[k] = dienThoai(k)).sub; w.rung = async () => { await w.sys.push.busy; return sent.splice(0).map(m => `${m.to}:${m.tag}`).sort(); };
  w.gui = (b = {}) => w.call("POST", "/public/leads", { body: { name: "Lê Khách Thử", phone: "0900000041", order_id: w.don, source: "order", consent: true, consent_version: v2 ? 2 : 1, has_zalo: true, ...b } });
  w.lead = () => w.sys.db.get("SELECT * FROM leads ORDER BY id DESC LIMIT 1"); return w;
}
const at = (w, ms) => { for (const k of ["leads", "tickets", "care", "workers", "push"]) w.sys[k].now = () => ms; }, later = ms => new Date(Date.now() + ms).toISOString();

module.exports = { PASS, DAY, u64, good, dienThoai, mo, at, later };
