// Riêng của từng web: apiBase là địa chỉ máy chủ, luu là tên đầu của những gì lưu trong máy khách (hai web chung tên miền nên phải khác nhau),
// ten và webKia để trang quản trị nói rõ đang ở web nào, xls là web này đọc được tệp Excel đời cũ. Bản trên GitHub Pages dùng tệp docs/config.js riêng.
window.TW_CONFIG = { apiBase: "/hai-ben", luu: "hb_", ten: "Web hai tab", xls: true, webKia: { ten: "web chính", luu: "tw_", url: "/admin.html" } };
