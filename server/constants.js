const REGIONS = {
  "Đài Bắc": ["TP. Đài Bắc", "Tân Bắc", "Đào Viên", "Tân Trúc", "Cơ Long", "Nghi Lan", "Miêu Lật"],
  "Đài Trung": ["TP. Đài Trung", "Chương Hóa", "Nam Đầu", "Vân Lâm"],
  "Đài Nam": ["TP. Đài Nam", "TP. Cao Hùng", "Gia Nghĩa", "Bình Đông"],
  "Đông Đài Loan": ["Hoa Liên", "Đài Đông", "Bành Hồ"]
};

const INDUSTRIES = [
  "Công xưởng", "Điện tử", "CNC", "Xây dựng", "Dệt may",
  "Nông nghiệp", "Chăn nuôi", "Nấu ăn", "Hộ lý", "Giúp việc gia đình"
];

const GENDERS = ["Nam", "Nữ", "Nam / Nữ"];

function regionOfCounty(county) {
  return Object.keys(REGIONS).find(r => REGIONS[r].includes(county)) || null;
}

module.exports = { REGIONS, INDUSTRIES, GENDERS, regionOfCounty };
