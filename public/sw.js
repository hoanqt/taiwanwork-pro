/**
 * Chạy nền cho app cài trên điện thoại. Chỉ làm ba việc:
 * 1. Mất mạng hoặc máy chủ tắt thì hiện trang báo dễ hiểu thay cho trang lỗi.
 * 2. Nhận tin, ảnh, tệp được chia sẻ từ Zalo hay ứng dụng khác (Android) rồi chuyển cho trang quản trị.
 * 3. Hiện câu báo việc cho cán bộ đã bật báo về điện thoại (chỉ web hai tab gửi, xem server/push.js). Câu báo không có tên hay số khách.
 * Không lưu trang, đơn hàng hay thông tin đăng nhập, nên app luôn là bản mới nhất.
 */
const SHARE = "tin-chia-se", MAX_SHARE = 20;
self.addEventListener("install", () => self.skipWaiting());
// navigationPreload: hỏi máy chủ ngay lúc mở app, không chờ phần chạy nền này khởi động xong.
self.addEventListener("activate", e => e.waitUntil((async () => { try { await self.registration.navigationPreload.enable(); } catch { /* máy chưa có thì vẫn chạy như thường */ } await self.clients.claim(); })()));

self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (u.origin !== self.location.origin || r.mode !== "navigate" || u.pathname.includes("/api/")) return;
  if (r.method === "POST" && u.pathname.endsWith("/admin.html")) e.respondWith(takeShare(r));
  else if (r.method === "GET") e.respondWith(openPage(r, e.preloadResponse));
});

self.addEventListener("push", e => {
  let m; try { m = e.data.json(); } catch { m = { title: "Có việc mới", text: "Mở app để xem.", page: "overview" }; }
  e.waitUntil(self.registration.showNotification(String(m.title), { body: String(m.text || ""), icon: new URL(m.page === "hosotoi" ? "./app-192.png" : "./ql-192.png", self.location).href, badge: new URL("./ql-192.png", self.location).href, tag: String(m.tag || "viec"), renotify: !m.quiet, silent: m.quiet === true, data: { page: String(m.page || ""), side: String(m.side || "") } }));
});
/** Bấm vào câu báo thì mở đúng mục. App đang mở sẵn thì chuyển sang, không mở thêm cửa sổ, và để trang tự hỏi nếu đang có chữ gõ dở. */
self.addEventListener("notificationclick", e => {
  e.notification.close(); const { page, side } = e.notification.data || {}, mine = page === "hosotoi", home = new URL(mine ? "./ho-so" : "./admin.html", self.location), url = mine ? home.href : `${home.href}#${/^[a-z]{1,20}$/.test(page) ? page : "overview"}`; // hosotoi: trang riêng của người lao động
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find(c => new URL(c.url).pathname === home.pathname);
    if (open) { open.postMessage({ mo: page, ben: side }); return open.focus(); } return self.clients.openWindow(url);
  })());
});

async function openPage(r, early) {
  try {
    const res = (await early) || await fetch(r);
    // 502, 504 và 52x, 530: Cloudflare không tới được máy đang chạy web.
    return res.status === 502 || res.status === 504 || (res.status >= 520 && res.status <= 530) ? notice("Web đang tạm nghỉ", "Có thể web đang đổi sang bản mới, thường dưới một phút. Trang này tự thử lại. Chờ lâu chưa được thì báo người quản trị xem máy đang chạy web.") : res;
  } catch { return notice("Chưa có mạng", "Kiểm tra Wi-Fi hoặc 4G. Có mạng lại thì trang này tự mở."); }
}

/**
 * Giữ những gì vừa được chia sẻ ngay trên máy này, trang quản trị (nap-don.js) hiện ra cho người dùng xem rồi mới gửi đi. Chia sẻ thêm lần nữa thì
 * cộng dồn, để gom tin chữ và các ảnh của cùng một đơn. Hai web chung tên miền nên địa chỉ lưu phải tính từ trang nhận.
 */
async function takeShare(r) {
  try {
    const f = await r.formData(), box = await caches.open(SHARE), at = Date.now(), text = ["title", "text", "url"].map(k => f.get(k)).filter(x => typeof x === "string" && x.trim()).map(x => x.trim()).join("\n").slice(0, 20000);
    const keep = (n, body, headers) => box.put(new URL(`./chia-se/${at}-${n}`, r.url).href, new Response(body, { headers }));
    if (text) await keep(0, text, { "Content-Type": "text/plain; charset=utf-8" });
    for (const [i, x] of f.getAll("tep").filter(x => x && x.size).slice(0, MAX_SHARE).entries()) await keep(i + 1, x, { "Content-Type": x.type || "application/octet-stream", "X-Ten": encodeURIComponent(x.name || "Ảnh chia sẻ") });
  } catch { /* không đọc được thì trang quản trị báo là chưa nhận được gì */ }
  return Response.redirect(new URL("./admin.html#chia-se", r.url).href, 303);
}

const notice = (title, text) => new Response(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#072830;color:#fff;font:17px/1.55 system-ui,sans-serif}main{max-width:22em}h1{font-size:24px;margin:0 0 8px}p{margin:0 0 22px;color:#c3dde1}a{display:inline-block;padding:13px 26px;border-radius:13px;background:#b45309;color:#fff;font-weight:700;text-decoration:none}</style></head><body><main><h1>${title}</h1><p>${text}</p><a href="">Thử lại</a></main><script>addEventListener("online",()=>location.reload());setTimeout(()=>location.reload(),15000)</script></body></html>`, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
