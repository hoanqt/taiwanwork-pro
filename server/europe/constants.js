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
/** Tên nơi làm hay gặp, dùng khi tin không ghi tên nước. */
const CITY_KEYS = {
  "Hy Lạp": ["athens", "thessaloniki", "ierapetra", "crete", "heraklion", "kalamata", "santorini", "mykonos", "rhodes"], "Ba Lan": ["warszawa", "warsaw", "vacsava", "vac-sa-va", "krakow", "poznan", "gdansk", "wroclaw", "lodz", "lublin", "katowice", "szczecin", "bydgoszcz", "torun", "rzeszow"], Hungary: ["budapest", "debrecen", "szeged", "gyor", "miskolc", "komarom"], Romania: ["bucharest", "bucuresti", "cluj", "timisoara", "constanta", "brasov", "ploiesti"],
  "Đức": ["berlin", "munich", "munchen", "hamburg", "frankfurt", "leipzig", "dresden"], "Séc": ["praha", "prague", "brno", "plzen", "ostrava", "pardubice"], Slovakia: ["bratislava", "kosice", "zilina", "nitra", "trnava"], Croatia: ["zagreb", "rijeka", "zadar", "dubrovnik"], Serbia: ["belgrade", "beograd", "novi sad"], Bulgaria: ["sofia", "plovdiv", "varna", "burgas"], "Bồ Đào Nha": ["lisbon", "lisboa", "porto", "beja", "odemira"], "Tây Ban Nha": ["madrid", "barcelona", "valencia", "almeria", "huelva"], Litva: ["vilnius", "kaunas", "klaipeda"], Latvia: ["riga"], Estonia: ["tallinn"], "Phần Lan": ["helsinki"], Malta: ["valletta"], "Síp": ["nicosia", "limassol", "larnaca"]
};
const INDUSTRIES = ["Nông nghiệp", "Chăn nuôi", "Chế biến thực phẩm", "Công xưởng", "Cơ khí, thợ hàn", "Xây dựng", "May mặc", "Lái xe, kho vận", "Nhà hàng, khách sạn", "Chăm sóc người già", "Đơn hàng khác"];
const INDUSTRY_KEYS = {
  "Chăn nuôi": ["chan nuoi", "trang trai bo", "trang trai ga", "trang trai lon", "trang trai heo", "vat sua", "bo sua", "nuoi ga", "nuoi lon", "nuoi bo"], "Nông nghiệp": ["nong nghiep", "trong trot", "thu hoach", "nha kinh", "hai qua", "hai trai cay", "hai dau", "hai tao", "hai nho", "hai cam", "hai rau", "hai oliu", "dau tay", "hoa qua", "trong rau", "trong nam", "hai nam", "lam vuon", "nong san", "nong trai"], "Chế biến thực phẩm": ["thuc pham", "che bien thit", "che bien ca", "thit ga", "thit lon", "thit bo", "giet mo", "lo mo", "pha loc", "thuy san", "banh keo", "lam banh"], "Cơ khí, thợ hàn": ["co khi", "tho han", "han xi", "han mig", "han tig", "han mag", "tien phay", "cnc", "ket cau thep"], "Xây dựng": ["xay dung", "tho ho", "gian giao", "sat thep", "tho xay", "cop pha", "cot pha", "tho son", "op lat", "tho dien", "dien nuoc", "cong truong"],
  "May mặc": ["may mac", "tho may", "det may", "cong nhan may", "may cong nghiep"], "Lái xe, kho vận": ["lai xe", "tai xe", "kho van", "xe nang", "kho hang", "nhan vien kho", "boc xep", "logistics"], "Nhà hàng, khách sạn": ["nha hang", "khach san", "dau bep", "phu bep", "buong phong", "le tan", "phuc vu ban"], "Chăm sóc người già": ["cham soc nguoi gia", "cham nguoi gia", "dieu duong", "ho ly", "vien duong lao"], "Công xưởng": ["cong xuong", "nha may", "lap rap", "san xuat", "dien tu", "linh kien", "o to", "nhua", "go noi that", "dong goi", "cong nhan"]
};
const CURRENCIES = ["EUR", "PLN", "HUF", "RON", "CZK", "RSD", "USD"];

module.exports = { COUNTRIES, COUNTRY_KEYS, CITY_KEYS, INDUSTRIES, INDUSTRY_KEYS, CURRENCIES };
