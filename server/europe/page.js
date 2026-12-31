/**
 * Trang khách bên Châu Âu dùng lại public-hai-ben/index.html của bên Đài Loan, chỉ đổi những chữ dưới đây, bản đồ và tệp riêng của trang.
 * Nhờ vậy hai bên luôn cùng một giao diện. Sửa index.html mà mất một trong các đoạn này thì tests/chau-au.test.js báo ngay.
 */
/** Đường link của bản web hai tab, tệp nằm trong thư mục public-hai-ben. */
const HAI_BEN = "/hai-ben";
const SWAP = [
  ['<html lang="vi"', '<html lang="vi" data-ben="chau_au"'],
  ["<title>TaiwanWork – Đơn hàng đi làm việc tại Đài Loan</title>", "<title>Đơn hàng đi làm việc tại châu Âu</title>"],
  ['content="Tìm đơn hàng đi làm việc tại Đài Loan theo giới tính, tuổi, chiều cao, khu vực và ngành nghề. Lương ghi đúng theo tin tuyển dụng."', 'content="Tìm đơn hàng đi làm việc tại châu Âu theo nước, ngành nghề, tuổi và chiều cao. Lương ghi đúng theo tin tuyển dụng."'],
  ['<small id="brand-sub">Đơn hàng đi Đài Loan</small>', '<small id="brand-sub">Đơn hàng đi châu Âu</small>'],
  ['data-tien="ntd" onclick="setCurrency(\'ntd\')">Đài tệ<', 'data-tien="eur" onclick="setCurrency(\'eur\')">Euro<'],
  ['<div class="tien-doi"', '<div class="tien-doi hidden"'],
  ['placeholder="Ví dụ: nam 28 tuổi, điện tử"', 'placeholder="Ví dụ: nam 30 tuổi, Hy Lạp"'],
  ['viewBox="50 62 172 316"', 'viewBox="4 34 352 290"'],
  ['<option value="pay">Thu nhập cao trước</option><option value="ot">Tăng ca nhiều trước</option>', '<option value="pay">Lương cao trước</option>'],
  ['aria-label="Trợ lý tư vấn đơn hàng Đài Loan"', 'aria-label="Trợ lý tư vấn đơn hàng châu Âu"'],
  ['href="./danh-sach"', 'href="./chau-au/danh-sach"'],
  ['src="./ban-do.js"', 'src="./ban-do-au.js"'],
  ['src="./khach.js"', 'src="./chau-au.js"']
];
const euPage = html => SWAP.reduce((h, [from, to]) => h.replace(from, () => to), html);
module.exports = { euPage, SWAP, HAI_BEN };
