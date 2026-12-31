const { normalizeVi } = require("../parser");

/** Danh mục riêng của bên Châu Âu. Tên trong EUROPE phải khớp tên trong public-hai-ben/ban-do-au.js để tô được bản đồ. */
const EUROPE = [
  "Hy Lạp", "Ba Lan", "Hungary", "Romania", "Đức", "Séc", "Slovakia", "Croatia", "Serbia", "Bulgaria", "Bồ Đào Nha", "Tây Ban Nha", "Ý", "Pháp", "Hà Lan", "Bỉ",
  "Áo", "Slovenia", "Litva", "Latvia", "Estonia", "Phần Lan", "Thụy Điển", "Na Uy", "Đan Mạch", "Síp", "Malta", "Georgia", "Nga",
  "Anh", "Ireland", "Thụy Sĩ", "Luxembourg", "Albania", "Bosnia", "Bắc Macedonia", "Montenegro", "Moldova", "Belarus", "Ukraine"
];
/**
 * Nước ngoài châu Âu (chủ dự án yêu cầu ngày 27/12/2026): đăng chung ở tab này, bản đồ của khách vẫn chỉ vẽ châu Âu nên khách chọn các nước này ở danh sách dưới bản đồ.
 * Nước chưa có tên ở đây thì cán bộ gõ thẳng tên vào, xem countryName(). Đơn Đài Loan có tab riêng.
 */
const OTHERS = ["Nhật Bản", "Hàn Quốc", "Úc", "New Zealand", "Canada", "Mỹ", "Singapore", "Malaysia", "Thái Lan", "Lào", "Brunei", "Hồng Kông", "Macau", "Trung Quốc", "UAE", "Ả Rập Xê Út", "Qatar", "Kuwait", "Oman", "Bahrain", "Israel", "Thổ Nhĩ Kỳ", "Algeria", "Angola"];
const COUNTRIES = [...EUROPE, ...OTHERS];
/** Cách gọi khác của cùng một nước, đã bỏ dấu. Tên ngắn dễ lẫn với chữ thường ("anh", "my", "lao") thì phải kèm chữ đứng trước. */
const COUNTRY_KEYS = {
  "Hy Lạp": ["hy lap", "greece", "hi lap", "crete", "ierapetra"], "Ba Lan": ["ba lan", "poland"], Hungary: ["hungary", "hung ga ri", "hungari"], Romania: ["romania", "ru ma ni", "rumani"], "Đức": ["duc", "germany"], "Séc": ["sec", "tiep", "czech"], Slovakia: ["slovakia", "xlovakia"],
  Croatia: ["croatia"], Serbia: ["serbia", "xec bi"], Bulgaria: ["bulgaria", "bun ga ri", "bungari"], "Bồ Đào Nha": ["bo dao nha", "portugal"], "Tây Ban Nha": ["tay ban nha", "spain"], "Ý": ["nuoc y", "italia", "italy"], "Pháp": ["nuoc phap", "france"], "Hà Lan": ["ha lan", "netherlands"], "Bỉ": ["nuoc bi", "belgium"],
  "Áo": ["nuoc ao", "austria"], Slovenia: ["slovenia"], Litva: ["litva", "lithuania"], Latvia: ["latvia"], Estonia: ["estonia"], "Phần Lan": ["phan lan", "finland"], "Thụy Điển": ["thuy dien", "sweden"], "Na Uy": ["na uy", "norway"], "Đan Mạch": ["dan mach", "denmark"], "Síp": ["dao sip", "nuoc sip", "cyprus"], Malta: ["malta"], Georgia: ["georgia", "gruzia", "grudia"], Nga: ["nuoc nga", "lien bang nga", "lb nga", "russia"],
  Anh: ["nuoc anh", "vuong quoc anh", "england", "united kingdom"], Ireland: ["ireland"], "Thụy Sĩ": ["thuy si", "thuy sy", "switzerland"], Luxembourg: ["luxembourg", "luc xam bua"], Albania: ["albania"], Bosnia: ["bosnia"], "Bắc Macedonia": ["bac macedonia", "macedonia"], Montenegro: ["montenegro"], Moldova: ["moldova"], Belarus: ["belarus", "bach nga"], Ukraine: ["ukraine", "ukraina"],
  "Nhật Bản": ["nhat ban", "nuoc nhat", "di nhat", "japan"], "Hàn Quốc": ["han quoc", "nuoc han", "korea"], "Úc": ["nuoc uc", "di uc", "sang uc", "australia"], "New Zealand": ["new zealand", "niu di lan"], Canada: ["canada"], "Mỹ": ["nuoc my", "hoa ky", "di my", "sang my", "usa"], Singapore: ["singapore", "xinh ga po", "singapo"], Malaysia: ["malaysia", "ma lai xi a"], "Thái Lan": ["thai lan", "thailand"], "Lào": ["nuoc lao", "laos"], Brunei: ["brunei"],
  "Hồng Kông": ["hong kong", "hong cong"], Macau: ["macau", "macao"], "Trung Quốc": ["trung quoc", "china"], UAE: ["uae", "dubai", "abu dhabi", "tieu vuong quoc a rap"], "Ả Rập Xê Út": ["a rap xe ut", "a rap saudi", "a rap xe-ut", "saudi arabia", "saudi"], Qatar: ["qatar"], Kuwait: ["kuwait"], Oman: ["oman"], Bahrain: ["bahrain"], Israel: ["israel", "ixraen"], "Thổ Nhĩ Kỳ": ["tho nhi ky", "turkey", "turkiye"], Algeria: ["algeria", "an gie ri"], Angola: ["angola"]
};
/** Tên nơi làm hay gặp, dùng khi tin không ghi tên nước. */
const CITY_KEYS = {
  "Hy Lạp": ["athens", "thessaloniki", "ierapetra", "crete", "heraklion", "kalamata", "santorini", "mykonos", "rhodes"], "Ba Lan": ["warszawa", "warsaw", "vacsava", "vac-sa-va", "krakow", "poznan", "gdansk", "wroclaw", "lodz", "lublin", "katowice", "szczecin", "bydgoszcz", "torun", "rzeszow"], Hungary: ["budapest", "debrecen", "szeged", "gyor", "miskolc", "komarom"], Romania: ["bucharest", "bucuresti", "cluj", "timisoara", "constanta", "brasov", "ploiesti"],
  "Đức": ["berlin", "munich", "munchen", "hamburg", "frankfurt", "leipzig", "dresden"], "Séc": ["praha", "prague", "brno", "plzen", "ostrava", "pardubice"], Slovakia: ["bratislava", "kosice", "zilina", "nitra", "trnava"], Croatia: ["zagreb", "rijeka", "zadar", "dubrovnik"], Serbia: ["belgrade", "beograd", "novi sad"], Bulgaria: ["sofia", "plovdiv", "varna", "burgas"], "Bồ Đào Nha": ["lisbon", "lisboa", "porto", "beja", "odemira"], "Tây Ban Nha": ["madrid", "barcelona", "valencia", "almeria", "huelva"], Litva: ["vilnius", "kaunas", "klaipeda"], Latvia: ["riga"], Estonia: ["tallinn"], "Phần Lan": ["helsinki"], Malta: ["valletta"], Georgia: ["batumi", "tbilisi", "kutaisi"], Nga: ["moscow", "moskva", "mat-xco-va", "saint petersburg", "vladivostok"], "Síp": ["nicosia", "limassol", "larnaca"],
  Anh: ["london", "manchester", "birmingham"], Ireland: ["dublin"], "Thụy Sĩ": ["zurich", "geneva"], "Nhật Bản": ["tokyo", "osaka", "nagoya", "hokkaido", "fukuoka", "kyoto", "chiba", "saitama", "kanagawa", "hiroshima", "ibaraki", "gunma", "tochigi", "shizuoka", "aichi", "gifu", "hyogo", "okayama", "kagoshima", "kumamoto", "nagano", "niigata", "miyagi", "okinawa", "yokohama", "sapporo", "nagasaki"], "Hàn Quốc": ["seoul", "busan", "incheon", "ulsan", "geoje", "gyeonggi"], "Úc": ["sydney", "melbourne", "brisbane", "perth", "adelaide"], "New Zealand": ["auckland", "wellington"], Canada: ["toronto", "vancouver", "alberta", "ontario", "quebec"], UAE: ["dubai", "abu dhabi", "sharjah"], "Ả Rập Xê Út": ["riyadh", "jeddah", "dammam"], Qatar: ["doha"], Israel: ["tel aviv"], "Thổ Nhĩ Kỳ": ["istanbul", "ankara", "izmir"], Malaysia: ["kuala lumpur", "penang", "johor"]
};
const INDUSTRIES = ["Nông nghiệp", "Chăn nuôi", "Chế biến thực phẩm", "Công xưởng", "Cơ khí, thợ hàn", "Xây dựng", "May mặc", "Lái xe, kho vận", "Nhà hàng, khách sạn", "Chăm sóc người già", "Đơn hàng khác"];
const INDUSTRY_KEYS = {
  "Chăn nuôi": ["chan nuoi", "trang trai bo", "trang trai ga", "trang trai lon", "trang trai heo", "vat sua", "bo sua", "nuoi ga", "nuoi lon", "nuoi bo"], "Nông nghiệp": ["nong nghiep", "trong trot", "thu hoach", "nha kinh", "hai qua", "hai trai cay", "hai dau", "hai tao", "hai nho", "hai cam", "hai rau", "hai ca chua", "hai ot", "hai oliu", "dau tay", "hoa qua", "trong rau", "trong nam", "hai nam", "lam vuon", "nong san", "nong trai"], "Nhà hàng, khách sạn": ["nha hang", "khach san", "dau bep", "phu bep", "sushi", "lam bep", "buong phong", "le tan", "phuc vu ban"], "Chế biến thực phẩm": ["thuc pham", "che bien thit", "xuc xich", "loc thit", "cat loc", "loc xuong", "che bien ca", "thit ga", "thit lon", "thit bo", "giet mo", "lo mo", "pha loc", "thuy san", "banh keo", "lam banh"], "Cơ khí, thợ hàn": ["co khi", "tho han", "han xi", "han mig", "han tig", "han mag", "tien phay", "cnc", "ket cau thep"], "Xây dựng": ["xay dung", "tho ho", "gian giao", "sat thep", "tho xay", "cop pha", "cot pha", "cot thep", "be tong", "op lat", "thach cao", "trat vua", "ong nuoc", "hvac", "doc cong xay dung", "doc cong dien", "tho son", "op lat", "tho dien", "dien nuoc", "cong truong"],
  "May mặc": ["may mac", "tho may", "det may", "cong nhan may", "may cong nghiep"], "Lái xe, kho vận": ["lai xe", "tai xe", "kho van", "xe nang", "kho hang", "nhan vien kho", "boc xep", "logistics"], "Chăm sóc người già": ["cham soc nguoi gia", "cham nguoi gia", "dieu duong", "ho ly", "vien duong lao"], "Công xưởng": ["cong xuong", "nha may", "lap rap", "san xuat", "dien tu", "linh kien", "o to", "nhua", "go noi that", "dong goi", "cong nhan"]
};
/** Mã tiền và tên gọi. Tên là chữ khách thấy sau con số; để trống thì khách thấy mã. Đồng tiền tiêu ở nước nào thì khai ở MONEY_OF, chọn nước là tự điền. */
const MONEY_NAMES = {
  EUR: "euro", PLN: "", HUF: "", RON: "", CZK: "", RSD: "", USD: "", GBP: "bảng Anh", CHF: "franc Thụy Sĩ", SEK: "", NOK: "", DKK: "", JPY: "yên", KRW: "won", AUD: "đô la Úc", NZD: "đô la New Zealand", CAD: "đô la Canada", SGD: "đô la Singapore", MYR: "ringgit", THB: "baht", CNY: "nhân dân tệ", HKD: "đô la Hồng Kông", MOP: "", AED: "dirham", SAR: "riyal", QAR: "riyal Qatar", KWD: "dinar Kuwait", ILS: "shekel", TRY: "lira"
};
const CURRENCIES = Object.keys(MONEY_NAMES), moneyName = c => MONEY_NAMES[c] || c;
const MONEY_OF = { "Nhật Bản": "JPY", "Hàn Quốc": "KRW", "Úc": "AUD", "New Zealand": "NZD", Canada: "CAD", "Mỹ": "USD", Singapore: "SGD", Malaysia: "MYR", "Thái Lan": "THB", "Hồng Kông": "HKD", Macau: "MOP", "Trung Quốc": "CNY", UAE: "AED", "Ả Rập Xê Út": "SAR", Qatar: "QAR", Kuwait: "KWD", Israel: "ILS", "Thổ Nhĩ Kỳ": "TRY", Anh: "GBP", "Thụy Sĩ": "CHF" };

/** Cách gọi ngắn, chỉ dùng khi cán bộ gõ đúng ô Nước; trong tin thì dễ lẫn với chữ thường. */
const SHORT_NAMES = { nhat: "Nhật Bản", han: "Hàn Quốc", "ai len": "Ireland", "anh quoc": "Anh", "ma cao": "Macau", "tieu vuong quoc a rap thong nhat": "UAE", "cac tieu vuong quoc a rap thong nhat": "UAE", "a rap": "Ả Rập Xê Út", "chlb duc": "Đức", italia: "Ý" };
const inEurope = c => EUROPE.includes(c), TAIWAN = /^(?:dai loan|taiwan)$/;
/** Tên nước cán bộ gõ tay: trùng một nước đã biết thì về đúng tên chuẩn, lạ thì giữ nguyên chữ. Trả về "" khi không giống tên nước. */
function countryName(text) {
  const t = String(text || "").normalize("NFC").replace(/\s+/g, " ").trim(), n = normalizeVi(t); if (COUNTRIES.includes(t)) return t; if (TAIWAN.test(n)) return "";
  const hit = SHORT_NAMES[n] || COUNTRIES.find(c => normalizeVi(c) === n || COUNTRY_KEYS[c].includes(n)); if (hit) return hit;
  return /^\p{L}[\p{L} .'()-]{1,38}[\p{L})]$/u.test(t) ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}

module.exports = { EUROPE, OTHERS, COUNTRIES, COUNTRY_KEYS, CITY_KEYS, INDUSTRIES, INDUSTRY_KEYS, CURRENCIES, MONEY_NAMES, MONEY_OF, moneyName, inEurope, countryName };
