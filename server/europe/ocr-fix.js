/**
 * Sửa lỗi chính tả do máy đọc chữ trong ảnh: "giây tờ cân thiết", "cắm xuất cảnh", "Hộchiêu", "7 curo", "850 USD,tháng".
 * Cách làm: so từng cụm quen dùng trong thông báo tuyển dụng sau khi bỏ dấu, bỏ khoảng trắng; trùng thì viết lại đúng cụm đó.
 * Chỉ sửa cụm từ hai chữ trở lên và đơn vị đi liền con số, không động vào tên riêng và bản thân con số.
 */
const { normalizeVi } = require("../parser");

const PHRASES = `
thông báo|tuyển lao động|tuyển dụng|lao động|người lao động|đi làm việc tại|thông tin tuyển dụng|thông tin tổng quan|thông tin lương|các chế độ|hạng mục|nội dung|địa điểm làm việc|nơi làm việc|cộng hòa
ngành nghề|số lượng|mức lương và yêu cầu|mức lương|lương cơ bản|lương theo giờ|lương trước thuế|sau thuế|trước thuế|thu nhập|tổng thu nhập|thu nhập dự kiến|dự kiến|tổng cộng
đối tượng|tiêu chuẩn tuyển dụng|tiêu chuẩn|yêu cầu công việc|yêu cầu khác|yêu cầu|điều kiện|độ tuổi|nam tuổi từ|tuổi từ|tuổi đến|sức khỏe tốt|có sức khỏe tốt|không mắc|các bệnh truyền nhiễm|bệnh truyền nhiễm|viêm gan|giang mai
chưa từng|bất hợp pháp|bị từ chối visa|bị từ chối|đi châu Âu trước đó|châu Âu trước đó|tại châu Âu|châu Âu|có án tích|không bị cấm|cấm xuất cảnh|khỏi Việt Nam|tiền án, tiền sự|không có tiền án|không tiền án|hình xăm|hút thuốc|hôn nhân|tay thuận|thị lực|thể lực|không mù màu|mù màu|không yêu cầu|không hút thuốc|cấp 2 trở lên|cấp 3 trở lên|trình độ học vấn|trình độ
có kinh nghiệm|kinh nghiệm làm việc|kinh nghiệm|trong lĩnh vực liên quan|lĩnh vực liên quan|là lợi thế|ngoại ngữ|ưu tiên lao động|ưu tiên ứng viên|ưu tiên|biết tiếng Anh|tiếng Anh cơ bản|tiếng Anh giao tiếp|giao tiếp cơ bản|giao tiếp tiếng Anh|tiếng Pháp|nếu chưa biết|nếu chưa có|khóa đào tạo|đào tạo tay nghề|tay nghề|trước khi xuất cảnh|quá trình chờ bay|lái xe ô tô|nếu có thể làm hết|nếu chỉ làm được|các công đoạn|công đoạn
chăm chỉ, chịu khó|chăm chỉ|chịu khó|nhanh nhẹn|nghiêm túc|sẵn sàng làm thêm|sẵn sàng|làm thêm giờ|có ý thức|ý thức làm việc tốt|chấp hành nội quy|nội quy công ty|cam kết|không vi phạm|vi phạm pháp luật|pháp luật nước sở tại|nước sở tại
thời hạn hợp đồng|hợp đồng làm việc|hợp đồng|và gia hạn|có gia hạn|có thể gia hạn|gia hạn|dài hạn|định cư|gia đình|đủ điều kiện|tối thiểu|ít nhất
thời gian làm việc cơ bản|thời gian làm việc|thời gian thử việc|thời gian cơ bản|thời gian|giờ làm thêm|giờ làm việc|làm thêm|được tính giờ|ngày thường|ngày cuối tuần|cuối tuần|theo luật lao động|theo luật|luật lao động|luật hiện hành|quy định bởi chính phủ|theo quy định|quy định|hiện hành|được hưởng|căn cứ tính lương|tiêu chuẩn làm căn cứ|sản lượng|từng vị trí|vị trí phù hợp|quyết định
quyền lợi|phúc lợi|chế độ|cung cấp chỗ ở|cung cấp chỗ ăn|cung cấp nơi ở|cung cấp nhà ở|cung cấp|chỗ ăn, ở|chỗ ở và ăn uống|chỗ ở miễn phí|chỗ ở|nơi ở|nhà ở|miễn phí|tự túc|tự chi phí|chi trả|tự chi trả|điện nước|chi phí ăn uống|chi phí đi lại|chi phí|ăn uống|ăn tự túc|bữa ăn trưa|bữa ăn|các bữa ăn|phiếu ăn|trị giá|tiền ăn được|khoản tiền ăn|phụ cấp tiền ăn|phụ cấp|phụ phí|đánh bóng|phiếu lương|căng tin|phương tiện đi lại|phương tiện|đi lại|xe đạp|chủ sử dụng|chủ hỗ trợ|hỗ trợ|hỗ trợ vé máy bay|vé máy bay|chiều đi|chiều về|vé chiều về|y tế và bảo hiểm|thuế và bảo hiểm|bảo hiểm|an sinh xã hội|điều trị y tế|y tế miễn phí|khi cần thiết|nghỉ phép|có lương|tăng lương|thưởng|tùy theo năng lực|năng lực|đã trừ thuế|được khấu trừ|khấu trừ
hình thức tuyển chọn|hình thức tuyển|hình thức|tuyển chọn|gửi cv ứng tuyển|cv ứng tuyển|ứng tuyển|gửi form|quay video|video tay nghề|phỏng vấn trực tiếp|phỏng vấn online|phỏng vấn|thi tuyển trực tiếp|thi tuyển|tuyển trực tiếp|tuyển qua form|khi đủ ứng viên|ứng viên|trúng tuyển|tuyển gấp|cần tuyển|cần gấp
thời gian nhận hồ sơ|thời gian chốt hồ sơ|chốt hồ sơ|dừng nhận hồ sơ|nhận hồ sơ|hạn nộp hồ sơ|nộp hồ sơ|hoàn thiện hồ sơ|hồ sơ sức khỏe|bộ hồ sơ|hồ sơ|đến hết ngày|hết ngày|thời gian xuất cảnh|thời gian dự kiến|dự kiến xuất cảnh|xuất cảnh|kể từ ngày|trở lên
giấy tờ cần thiết|giấy tờ|cần thiết khi tham gia|khi tham gia|đơn hàng|hộ chiếu|mặt hộ chiếu|còn hạn|sơ yếu lý lịch|lý lịch tư pháp|sở tư pháp|có dấu xác nhận|xác nhận|của địa phương|địa phương|nơi cư trú|cư trú|song ngữ|bệnh viện chỉ định|bệnh viện|chỉ định cấp|chỉ định|căn cước công dân|cccd công chứng|công chứng|giấy xác nhận|giấy khai sinh|khai sinh|bản sao có màu|bản sao|trích lục|kết hôn|tình trạng hôn nhân|tình trạng|bằng cấp, chứng chỉ|bằng cấp|chứng chỉ liên quan|chứng chỉ|chuyên môn|bản gốc|hộ chiếu gốc|giấy khám sức khỏe|khám sức khỏe|theo mẫu|ảnh thẻ|nền trắng|phông nền|áo sẫm màu|sẫm màu|áo màu|file ảnh|ít nhất|lịch nộp visa
công nhân|nhân viên|trang trại|nhà máy|chế biến thực phẩm|chế biến|thực phẩm|thịt lợn|thịt gà|thịt bò|xúc xích|cắt lọc|cắt lọc thịt|cắt lọc xương|lọc xương|giết mổ|đóng gói|pha lọc|thao tác|dây chuyền|vệ sinh|phân loại|niêm phong|dán tem|hút chân không|khay hàng|khu vực làm việc|bảo hộ lao động|xử lý
đốc công xây dựng|đốc công điện|đốc công cơ khí|đốc công|xây dựng|cơ khí|thợ cốt thép|cốt thép|thợ bê tông|bê tông|thợ mộc cốp pha|thợ mộc|cốp pha|thợ ốp lát|ốp lát|gạch men|gạch sứ|thợ sơn|trát vữa|thợ thạch cao|thạch cao|thợ điện|thợ ống nước|ống nước|thợ hàn|hàn xì|hàn tig|kết hợp đánh bóng|kết hợp|thợ may|máy chuyên dụng|vận hành các loại máy|đứng máy|nhựa/thủy tinh|lốp cao su|cao su|phụ bếp nhà hàng|phụ bếp|đầu bếp|nhà hàng|khách sạn|làm sushi|nông nghiệp|thu hoạch|trồng trọt|nông sản
Hy Lạp|Ba Lan|Bồ Đào Nha|Tây Ban Nha|Hà Lan|Phần Lan|Thụy Điển|Đan Mạch|đại diện|trân trọng|triển khai|chiến dịch|quy mô lớn|cao điểm|chương trình|giai đoạn học việc|giai đoạn ổn định|giai đoạn|ổn định|tăng dần|lộ trình tăng lương|dao động|trong ca làm việc|pháp lý|sẵn có|chưa bao gồm|học tiếng|lệ phí|tiến độ thanh toán|hoàn tất|số tiền còn lại|kết quả visa|luyện phỏng vấn|ký hợp đồng|chỗ làm|trưởng nhóm|triệu/tháng|xem xét|ngày/tuần|khi trúng tuyển
`.trim().split(/[|\n]+/).map(s => s.trim()).filter(Boolean);

/** Bỏ dấu, mỗi chữ vẫn là một ký tự. Các chữ máy hay lẫn (c, e, o và i, l, 1) coi như nhau khi cụm đủ dài để không nhầm sang cụm khác. */
const bare = s => String(s).replace(/[\s\S]/g, c => { const n = normalizeVi(c); return n.length === 1 ? n : " "; });
const same = c => ("ceo".includes(c) ? "o" : "il1|j".includes(c) ? "i" : c);
const keyOf = s => s.replace(/\s+/g, ""), blur = s => s.replace(/[\s\S]/g, same);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const table = (list, key) => { const map = new Map(); for (const p of list) { const k = keyOf(key(bare(p))); if (!map.has(k)) map.set(k, p); } return map; };
const rule = (map, key, list) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...new Set(list.map(p => key(bare(p)).split(/\s+/).map(esc).join("\\s*")))].sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}\\p{N}])`, "gu");
const LONG = PHRASES.filter(p => keyOf(p).length >= 8), EXACT = table(PHRASES, s => s), LOOSE = table(LONG, blur), EXACT_RE = rule(EXACT, s => s, PHRASES), LOOSE_RE = rule(LOOSE, blur, LONG);
/** Viết lại cụm cho đúng dấu, giữ chữ hoa chữ thường từng chữ như trong ảnh. */
function respell(text, view, re, map) {
  let out = "", at = 0;
  for (const m of view(text).matchAll(re)) {
    const src = text.slice(m.index, m.index + m[0].length), right = map.get(keyOf(m[0])); if (!right) continue;
    const from = src.replace(/\s+/g, ""); let k = 0;
    // Từng chữ một: "CCCD" giữ hoa cả chữ, "Hộ" giữ hoa chữ đầu.
    out += text.slice(at, m.index) + right.replace(/\S+/g, w => { const f = from.slice(k, k += w.length).replace(/[^\p{L}]/gu, ""), big = f.length > 1 && f === f.toUpperCase() && f !== f.toLowerCase(); return big ? w.toUpperCase() : /^\p{Lu}/u.test(f) ? w.replace(/\p{L}/u, c => c.toUpperCase()) : w; }); at = m.index + m[0].length;
  }
  return out + text.slice(at);
}

const UNIT = "usd|eur|euro|giờ|ngày|triệu|tr";
const NUMBERS = [
  [/(?<![\p{L}])[ce]{1,2}ur[oe0](?!\p{L})/giu, "euro"], [/(\d)[ce]{1,2}ur[oe0](?!\p{L})/giu, "$1 euro"], [/(\d)\s?(euros?|eur|usd|nam|nữ|năm|giờ|tháng|ngày|triệu|người|công nhân)(?!\p{L})/giu, "$1 $2"], [/(?<=^|[\s-])[ÏIl|]{1,2}\s?năm(?=\s)/gmu, "1 năm"], [/(?<=[\s,;/])(Nam|Nữ|nam|nữ)\s*\/{2,}\s*(?=\p{L})/gu, "$1/"],
  // "08 giờ ngày", "850 USD,tháng", "25 ngày: năm": mất dấu gạch chéo. "9 giờ ngày 15/1" là giờ hẹn nên không đụng tới.
  [new RegExp(`(\\d\\s*(?:${UNIT}))\\s*[,:;.]?\\s*(tháng|ngày|tuần|năm)(?!\\p{L})(?!\\s*\\d)`, "giu"), (all, a, b) => (/^\p{Lu}/u.test(b) && b !== b.toUpperCase() ? all : `${a}/${b}`)], [new RegExp(`(\\d\\s*(?:${UNIT}))\\s+\\/\\s*(?=(?:tháng|ngày|tuần|năm))`, "giu"), "$1/"],
  [/(?<!\d)([1-6]\d)\s*[—–-]?\s+([2-6]\d)[.\s]*(?=tuổi)/gu, (all, a, b) => (Number(a) < Number(b) ? `${a}-${b} ` : all)], [/(?<![\d.,])(\d{2,3}|\d\.\d{3})\s+(\d{2,3}|\d\.\d{3})(?=\s*(?:giờ|euro|eur|usd)(?!\p{L}))/giu, (all, a, b) => (Number(a.replace(".", "")) < Number(b.replace(".", "")) && a.length === b.length ? `${a}-${b}` : all)],
  [/(\d)x[óốồôöO](?=\s*cm)/gu, "$1x6"], [/(\d)xóc\s?m/gu, "$1x6cm"], [/4x6\s?[eco]m/gu, "4x6cm"], [/(\d)[óô](?=\s+ảnh)/gu, "$1"], [/3[,.]5\s?x\s?4[\s.](?=5\s?cm)/gu, "3,5x4,"], [/S[6ô]\s*l[ưu][ợo]ng/gu, "Số lượng"], [/(?<!\p{L})V tế(?!\p{L})/gu, "Y tế"], [/lọc thị(?!\p{L})/giu, m => `${m}t`], [/[ ]\.\s?(?=\p{Ll})/gu, " "], [/\.(?=;|\s*\))/g, ""], [/(?<!\p{L})(trong|các|của|và|được|theo|tại|là|tháng|tiếng)\s+\1(?!\p{L})/gu, "$1"], [/(?<=^|\t)[~≈=^]\s*(?=\d)/g, ""], [/(\d)\s*ngay(?!\p{L})/gu, "$1 ngày"], [/(\d)\s*[—–]\s*(?=\d)/g, "$1-"], [/(\d\s?h\/tuần)\s+(\d[^()\n]*)\)/gu, "$1 ($2)"], [/^Làm xong nhà máy|(?<=\(\s?)Làm xong nhà máy/gu, "Làm trong nhà máy"], [/tiền\.\s*sự/gu, "tiền sự"], [/(^\W*)[Tt]iên (?=lao động|ứng viên)/gu, "$1Ưu tiên "], [/(?<!\p{L})nêu(?=\s+(?:có|sức|chưa|chỉ|lao động|đủ|được|làm)(?!\p{L}))/gu, "nếu"], [/(?<=^|\t|[.;]\s?)[seo©®¢»]\s(?=\p{Lu}\p{Ll})/gu, "- "], [/(?<=[\p{Ll}\d)]|Anh) (?=(?:Có thể|Nếu|Ưu tiên|Không được)(?!\p{L}))/gu, ". "], [/(?<!\p{L})HTV(?=,)/gu, "HIV"], [/H[ộệ]c?\s*chi[êếề]u/gu, "Hộ chiếu"], [/h[ộệ]c?\s*chi[êếề]u/gu, "hộ chiếu"]
];

/** Chữ lấy từ ảnh thành chữ đúng chính tả. Giữ nguyên xuống dòng, tab và chỗ sang trang. */
function fixSpelling(text) {
  return String(text || "").normalize("NFC").split(/([\n\t\f])/).map(part => {
    if (part.length < 3) return part; let t = part; for (const [re, to] of NUMBERS) t = t.replace(re, to);
    return respell(respell(t, bare, EXACT_RE, EXACT), s => blur(bare(s)), LOOSE_RE, LOOSE);
  }).join("");
}

module.exports = { fixSpelling };
