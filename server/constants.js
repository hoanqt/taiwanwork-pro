const REGIONS = {
  "Đài Bắc": ["TP. Đài Bắc", "Tân Bắc", "Đào Viên", "Tân Trúc", "Cơ Long", "Nghi Lan", "Miêu Lật"],
  "Đài Trung": ["TP. Đài Trung", "Chương Hóa", "Nam Đầu", "Vân Lâm"],
  "Đài Nam": ["TP. Đài Nam", "TP. Cao Hùng", "Gia Nghĩa", "Bình Đông"],
  "Đông Đài Loan": ["Hoa Liên", "Đài Đông", "Bành Hồ"]
};

const INDUSTRIES = [
  "Công xưởng", "Điện tử", "CNC", "Cơ khí, thợ hàn", "Xây dựng, lắp đặt", "Dệt may",
  "Nông nghiệp", "Chăn nuôi", "Nấu ăn", "Hộ lý", "Giúp việc gia đình", "Đơn hàng khác"
];
/** Nhóm cho đơn không rõ thuộc ngành nào ở trên. */
const OTHER_INDUSTRY = "Đơn hàng khác";

const GENDERS = ["Nam", "Nữ", "Nam / Nữ"];

/** Đơn do ai tuyển. Chuỗi rỗng là chưa ai xác nhận. */
const SUPPLIERS = ["company", "other"];

function regionOfCounty(county) {
  return Object.keys(REGIONS).find(r => REGIONS[r].includes(county)) || null;
}

module.exports = { REGIONS, INDUSTRIES, OTHER_INDUSTRY, GENDERS, SUPPLIERS, regionOfCounty };
