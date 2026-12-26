/** Danh mục riêng của bên Châu Âu. Tên nước phải khớp tên trong public/ban-do-au.js để tô được bản đồ. */
const COUNTRIES = [
  "Hy Lạp", "Ba Lan", "Hungary", "Romania", "Đức", "Séc", "Slovakia", "Croatia", "Serbia", "Bulgaria", "Bồ Đào Nha", "Tây Ban Nha", "Ý", "Pháp", "Hà Lan", "Bỉ",
  "Áo", "Slovenia", "Litva", "Latvia", "Estonia", "Phần Lan", "Thụy Điển", "Na Uy", "Đan Mạch", "Síp", "Malta"
];
/** Cách gọi khác của cùng một nước, đã bỏ dấu. */
const COUNTRY_KEYS = {
  "Hy Lạp": ["hy lap", "greece", "hi lap", "crete", "ierapetra"], "Ba Lan": ["ba lan", "poland"], Hungary: ["hungary", "hung ga ri", "hungari"], Romania: ["romania", "ru ma ni", "rumani"], "Đức": ["duc", "germany"], "Séc": ["sec", "tiep", "czech"], Slovakia: ["slovakia", "xlovakia"],
  Croatia: ["croatia"], Serbia: ["serbia", "xec bi"], Bulgaria: ["bulgaria", "bun ga ri", "bungari"], "Bồ Đào Nha": ["bo dao nha", "portugal"], "Tây Ban Nha": ["tay ban nha", "spain"], "Ý": ["nuoc y", "italia", "italy"], "Pháp": ["nuoc phap", "france"], "Hà Lan": ["ha lan", "netherlands"], "Bỉ": ["nuoc bi", "belgium"],
  "Áo": ["nuoc ao", "austria"], Slovenia: ["slovenia"], Litva: ["litva", "lithuania"], Latvia: ["latvia"], Estonia: ["estonia"], "Phần Lan": ["phan lan", "finland"], "Thụy Điển": ["thuy dien", "sweden"], "Na Uy": ["na uy", "norway"], "Đan Mạch": ["dan mach", "denmark"], "Síp": ["dao sip", "nuoc sip", "cyprus"], Malta: ["malta"]
};
const INDUSTRIES = ["Nông nghiệp", "Chăn nuôi", "Chế biến thực phẩm", "Công xưởng", "Cơ khí, thợ hàn", "Xây dựng", "May mặc", "Lái xe, kho vận", "Nhà hàng, khách sạn", "Chăm sóc người già", "Đơn hàng khác"];
const INDUSTRY_KEYS = {
  "Chăn nuôi": ["chan nuoi", "trang trai bo", "trang trai ga", "trang trai lon", "vat sua"], "Nông nghiệp": ["nong nghiep", "trong trot", "thu hoach", "nha kinh", "hai qua", "trong rau", "lam vuon"], "Chế biến thực phẩm": ["thuc pham", "che bien thit", "giet mo", "dong goi"], "Cơ khí, thợ hàn": ["co khi", "tho han", "han xi", "tien phay", "cnc"], "Xây dựng": ["xay dung", "tho ho", "gian giao", "sat thep"],
  "May mặc": ["may mac", "tho may", "det may"], "Lái xe, kho vận": ["lai xe", "kho van", "xe nang", "kho hang"], "Nhà hàng, khách sạn": ["nha hang", "khach san", "dau bep", "phu bep", "buong phong"], "Chăm sóc người già": ["cham soc nguoi gia", "dieu duong", "ho ly"], "Công xưởng": ["cong xuong", "nha may", "lap rap", "san xuat"]
};
const CURRENCIES = ["EUR", "PLN", "HUF", "RON", "CZK", "RSD"];

module.exports = { COUNTRIES, COUNTRY_KEYS, INDUSTRIES, INDUSTRY_KEYS, CURRENCIES };
