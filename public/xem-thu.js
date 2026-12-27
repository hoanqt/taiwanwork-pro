/**
 * Chạy trước trang khách, chỉ trong khung "Xem như khách" của trang quản trị (đường dẫn /xem-thu). Khung dùng đúng trang khách nên cán bộ thấy y như khách sẽ thấy.
 * Khung này không ghi nhớ gì trên máy, không gọi máy chủ, không đổi lịch sử trình duyệt. Đơn đang sửa do trang quản trị đưa vào qua xemThu.show().
 */
(() => {
  const S = Storage.prototype; S.getItem = () => null; S.setItem = S.removeItem = S.clear = () => {};
  window.fetch = () => Promise.reject(new TypeError("Khung xem thử không gọi máy chủ"));
  const H = History.prototype; H.pushState = H.replaceState = H.back = H.forward = H.go = () => {};
  const css = document.createElement("style");
  css.textContent = `
    body.xt { padding: 0 !important; } .xt .dau, .xt main, .xt .day, .xt #dock, .xt #site-notice, .xt #toast { display: none !important; }
    .xt-the { display: none; padding: 14px 12px 24px; } .xt[data-xem="the"] .xt-the { display: block; } .xt-the .ds { display: block; }
    .xt [data-o] { cursor: pointer; border-radius: 6px; } .xt a, .xt button, .xt [onclick] { cursor: default; }
    @media (hover: hover) { .xt [data-o]:hover { outline: 2px solid #0b5c74; outline-offset: 3px; } }`;
  document.head.append(css);
  const $ = id => document.getElementById(id);
  window.xemThu = {
    /** Trang quản trị gán vào: bấm dòng nào thì nhận tên ô của dòng đó. */
    pick: null,
    /** Ảnh của đơn, do trang quản trị tải sẵn: "số tệp/trang" là khóa. Khung này không tự gọi máy chủ được. */
    pics: {},
    /** kind: "don" là trang chi tiết đơn, "the" là thẻ của đơn trong danh sách. */
    show(o, kind, pics) {
      const b = document.body, body = $("ct-body"), at = body.scrollTop; this.pics = pics || {};
      if (!b.classList.contains("xt")) { b.classList.add("xt"); const w = document.createElement("div"); w.className = "xt-the"; w.append($("orders-grid")); b.append(w); }
      b.dataset.xem = kind; ORDERS = [o]; hay.clear(); DETAIL.length = 0;
      if (kind === "the") { $("detail").classList.add("hidden"); draw(); return; }
      DETAIL.push(o.id); drawDetail(); $("detail").classList.remove("hidden"); body.scrollTop = at;
    }
  };
  // Trong khung này không nút nào chạy: bấm vào dòng nào thì trang quản trị đưa cán bộ tới đúng ô để sửa.
  // Riêng hai nút Thông tin, Ảnh đơn của bên Châu Âu thì chuyển qua lại được, để cán bộ xem đủ cả hai phần.
  addEventListener("click", e => { if (e.target.closest("summary, .ct-doi, .sang-anh")) return; e.preventDefault(); e.stopImmediatePropagation(); const x = e.target.closest("[data-o]"); if (window.xemThu.pick) window.xemThu.pick(x ? x.dataset.o : ""); }, true);
  addEventListener("submit", e => { e.preventDefault(); e.stopImmediatePropagation(); }, true);
})();
