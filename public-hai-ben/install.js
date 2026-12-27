/**
 * Cài web thành app trên điện thoại, và giữ cho app đã cài luôn là bản mới. Bản của web hai tab (khách và quản trị), cùng cách làm với public/install.js.
 * Android có hộp cài của trình duyệt, iPhone thì hướng dẫn từng bước.
 */
(() => {
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const embedded = /Zalo|FBAN|FBAV|FB_IAB|Instagram|Messenger|TikTok|musical_ly/i.test(ua); // trình duyệt nằm trong app khác, không cài được
  const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  // Nhớ là máy này đã cài ("cai") hoặc khách đã bấm ẩn lời mời ("an"). App của khách và app quản lý nhớ riêng.
  const NOTE = `hb_da_cai${/admin\.html/.test(location.pathname) ? "_ql" : ""}`, noted = () => { try { return localStorage.getItem(NOTE) || ""; } catch { return ""; } }, note = v => { TWApp.done = !!v; try { if (v) localStorage.setItem(NOTE, v); else localStorage.removeItem(NOTE); } catch { /* máy chặn lưu thì lần sau hiện lại */ } tell(); };
  let ask = null; const subs = [], tell = () => subs.forEach(f => f());
  // Trình duyệt chỉ báo cài được khi máy chưa có app: đã cài rồi gỡ ra thì lời mời hiện lại.
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); ask = e; if (noted() === "cai") note(""); else tell(); });
  addEventListener("appinstalled", () => { ask = null; note("cai"); });

  const list = a => `<ol class="ins-steps">${a.map(x => `<li>${x}</li>`).join("")}</ol>`;
  const SHARE_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 6.500 12 3l4 3.500M6 11H5v10h14V11h-1"/></svg>';
  window.TWApp = {
    ios, embedded, installed, done: !!noted(), hide: () => note("an"),
    /** Tên app ngoài màn hình điện thoại, trùng với app.webmanifest. */
    name: "Đơn Hàng XKLĐ",
    /** Trang tự khai: đang làm dở thì trả true (không tự tải lại), và việc cần làm khi mở lại app sau lúc nghỉ lâu. */
    busy: () => false, refresh: () => {},
    phone: () => /Android/i.test(ua) || ios,
    /** Link mở app Zalo. Android: không mở được thì sang trang Zalo trên CH Play (có nút Mở), không im lặng như link zalo:// thường. */
    zalo: /Android/i.test(ua) ? `intent://zaloapp.com#Intent;scheme=zalo;package=com.zing.zalo;S.browser_fallback_url=${encodeURIComponent("https://play.google.com/store/apps/details?id=com.zing.zalo")};end` : "zalo://",
    onChange: f => subs.push(f),
    /** Trả về "xong" nếu trình duyệt tự cài, ngược lại là các bước bằng chữ để trang hiện ra. */
    async install() {
      if (ask) { const e = ask; ask = null; e.prompt(); const r = await e.userChoice; tell(); return r.outcome === "accepted" ? "xong" : "thoi"; }
      const open = embedded ? [`Trang đang mở bên trong ứng dụng khác. Bấm dấu ba chấm, chọn <strong>Mở bằng ${ios ? "Safari" : "Chrome"}</strong>.`] : [];
      if (ios) return list([...open, `Bấm nút <strong>Chia sẻ</strong> ${SHARE_ICON}. Không thấy thì bấm dấu ba chấm trước.`, "Kéo xuống, chọn <strong>Thêm vào Màn hình chính</strong> (có máy ghi là Thêm vào MH chính).", "Bấm <strong>Thêm</strong>. Biểu tượng app hiện trên màn hình điện thoại."]);
      return list([...open, "Bấm dấu ba chấm ở góc trên bên phải của Chrome.", "Chọn <strong>Thêm vào màn hình chính</strong>, rồi bấm <strong>Cài đặt</strong>.", "Mở app từ biểu tượng trên màn hình điện thoại."]);
    }
  };
  // ---------- Tự cập nhật ----------
  // App cài trên màn hình chính thường nằm chờ nhiều ngày. Mở lại, điện thoại đưa ra đúng trang cũ chứ không tải lại, nhất là trên iPhone.
  // Mở lại sau 5 phút: có bản mới thì tự tải, chưa có thì lấy lại số liệu. Đang mở hoặc đang làm dở thì chỉ hiện thanh mời cập nhật.
  const mine = document.documentElement.dataset.web, LONG = 5 * 60e3, EVERY = 10 * 60e3, TRIED = "hb_ban_da_tai";
  let awake = Date.now(), asked = Date.now(), skip = "";
  /** Có ô nào người dùng đã gõ hay đổi lựa chọn mà chưa gửi. */
  const typed = () => [...document.querySelectorAll("input, textarea, select")].some(e => e.type === "hidden" || !e.getClientRects().length ? false : e.type === "checkbox" || e.type === "radio" ? e.checked !== e.defaultChecked : e.tagName === "SELECT" ? e.selectedIndex !== Math.max(0, [...e.options].findIndex(o => o.defaultSelected)) : e.value !== e.defaultValue);
  const tried = v => { try { if (v) sessionStorage.setItem(TRIED, v); return sessionStorage.getItem(TRIED) || ""; } catch { return ""; } };
  const load = v => { tried(v); location.reload(); };
  function offer(v) {
    if (v === skip || document.querySelector(".new-ver")) return;
    const b = document.createElement("div"); b.className = "new-ver"; b.setAttribute("role", "status");
    b.innerHTML = '<span>Web vừa có bản mới</span><button type="button" class="nv-go">Cập nhật</button><button type="button" class="nv-x" aria-label="Để sau">×</button>';
    b.querySelector(".nv-go").onclick = () => load(v); b.querySelector(".nv-x").onclick = () => { skip = v; b.remove(); };
    document.body.append(b);
  }
  const latest = async () => { try { const r = await fetch("/hai-ben/api/public/app", { cache: "no-store" }); return r.ok ? (await r.json()).web : ""; } catch { return ""; } };
  async function wake() {
    if (document.hidden) return;
    const now = Date.now(), long = now - awake >= LONG; awake = now;
    if (!long && now - asked < EVERY) return;
    asked = now; const v = await latest();
    if (!v) { asked = now - EVERY + 60e3; return; } // máy chủ đang đổi bản hoặc mất mạng: một phút sau hỏi lại
    const free = long && !TWApp.busy() && !typed();
    if (v === mine) { if (free) TWApp.refresh(); return; }
    if (tried() === v) return; // vừa tải lại mà vẫn thấy khác: không tải đi tải lại
    if (free) load(v); else offer(v);
  }
  if (mine) {
    setInterval(wake, 30e3); document.addEventListener("visibilitychange", wake); ["pageshow", "focus", "online"].forEach(e => addEventListener(e, wake));
    TWApp.latest = async () => { const v = await latest(); return v ? v === mine : null; };
  }
  if ("serviceWorker" in navigator && isSecureContext && !location.hostname.endsWith("github.io")) navigator.serviceWorker.register("/hai-ben/sw.js", { scope: "/hai-ben" }).catch(() => { /* không có phần chạy nền thì web vẫn dùng bình thường */ });
})();
