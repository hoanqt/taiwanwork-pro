/** Cài web thành app trên điện thoại. Android có hộp cài của trình duyệt, iPhone thì hướng dẫn từng bước. Dùng chung cho trang công khai và trang quản trị. */
(() => {
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const embedded = /Zalo|FBAN|FBAV|FB_IAB|Instagram|Messenger|TikTok|musical_ly/i.test(ua); // trình duyệt nằm trong app khác, không cài được
  const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let ask = null; const subs = [], tell = () => subs.forEach(f => f());
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); ask = e; tell(); });
  addEventListener("appinstalled", () => { ask = null; TWApp.done = true; tell(); });

  const list = a => `<ol class="ins-steps">${a.map(x => `<li>${x}</li>`).join("")}</ol>`;
  const SHARE_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 6.500 12 3l4 3.500M6 11H5v10h14V11h-1"/></svg>';
  window.TWApp = {
    ios, embedded, installed, done: false,
    phone: () => /Android/i.test(ua) || ios,
    /** Link mở app Zalo. Android: không mở được thì sang trang Zalo trên CH Play (có nút Mở), không im lặng như link zalo:// thường. */
    zalo: /Android/i.test(ua) ? `intent://#Intent;scheme=zalo;package=com.zing.zalo;S.browser_fallback_url=${encodeURIComponent("https://play.google.com/store/apps/details?id=com.zing.zalo")};end` : "zalo://",
    onChange: f => subs.push(f),
    /** Trả về "xong" nếu trình duyệt tự cài, ngược lại là các bước bằng chữ để trang hiện ra. */
    async install() {
      if (ask) { const e = ask; ask = null; e.prompt(); const r = await e.userChoice; tell(); return r.outcome === "accepted" ? "xong" : "thoi"; }
      const open = embedded ? [`Trang đang mở bên trong ứng dụng khác. Bấm dấu ba chấm, chọn <strong>Mở bằng ${ios ? "Safari" : "Chrome"}</strong>.`] : [];
      if (ios) return list([...open, `Bấm nút <strong>Chia sẻ</strong> ${SHARE_ICON}. Không thấy thì bấm dấu ba chấm trước.`, "Kéo xuống, chọn <strong>Thêm vào Màn hình chính</strong> (có máy ghi là Thêm vào MH chính).", "Bấm <strong>Thêm</strong>. Biểu tượng app hiện trên màn hình điện thoại."]);
      return list([...open, "Bấm dấu ba chấm ở góc trên bên phải của Chrome.", "Chọn <strong>Thêm vào màn hình chính</strong>, rồi bấm <strong>Cài đặt</strong>.", "Mở app từ biểu tượng trên màn hình điện thoại."]);
    }
  };
  if ("serviceWorker" in navigator && isSecureContext && !location.hostname.endsWith("github.io")) navigator.serviceWorker.register("./sw.js").catch(() => { /* không có phần chạy nền thì web vẫn dùng bình thường */ });
})();
