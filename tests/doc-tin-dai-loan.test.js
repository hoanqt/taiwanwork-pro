/** Đọc tin tuyển dụng Đài Loan vào đúng từng ô. Mẫu viết theo cách nhóm Zalo hay viết, tên và số đã đổi. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseOrder, splitOrders } = require("../server/parser");

const REF = Date.UTC(2026, 11, 20);
const read = text => parseOrder(text, { refTs: REF });

test("Tin viết liền một dòng, nhãn hai thứ tiếng, vẫn vào đúng ô", () => {
  const o = read("Sẵn Quota- BAY NGAY. • CHỦ SỬ DỤNG: CÔNG TY HẢI VÂN 海雲工業有限公司 • 地址/Địa điểm: KHU BÁT LÝ- TP TÂN BẮC 新北市八里區 • 合約期間/Hợp đồng: 3 -12 năm • 人數/Số lượng: 02 nam • 工作內容/ND công việc: Cty sản xuất các sản phẩm ngũ kim. Thao tác máy móc, Gia công và xử lý các sản phẩm khí nén. • 年齡/Tuổi: từ 20 -35 • 身高/Cao: 165 trở lên • 體重/Nặng: Cân đối • 婚姻/Hôn nhân: Không yêu cầu • 學歷/Học lực: không yêu cầu • 視力/Thị lực: 10/10 • 基本薪資/Lương CB: 30.900 đài tệ • 住宿/Ăn ở: 2500 đài tệ • 加班/Tăng ca: có tăng ca • 甄選方式/Hình thức: Gửi form+ Line");
  assert.equal(o.company_name, "Hải Vân 海雲工業有限公司");
  assert.equal(o.location_detail, "Khu Bát Lý - TP. Tân Bắc 新北市八里區");
  assert.equal(o.county, "Tân Bắc"); assert.equal(o.contract_text, "3-12 năm");
  assert.equal(o.total_slots, 2); assert.equal(o.gender, "Nam"); assert.deepEqual([o.age_min, o.age_max, o.height_male], [20, 35, 165]);
  assert.equal(o.base_salary_ntd, 30900); assert.equal(o.housing_text, "2.500 Đài tệ");
  assert.equal(o.overtime_text, "Có tăng ca"); assert.equal(o.overtime_hours, null);
  assert.equal(o.interview_type, "Gửi form, phỏng vấn qua Line"); assert.equal(o.interview_date, null, "thị lực 10/10 không phải ngày thi");
  assert.equal(o.requirements, "Thị lực 10/10");
  assert.match(o.summary, /^Công ty sản xuất các sản phẩm ngũ kim\. Thao tác máy móc, gia công/); assert.doesNotMatch(o.summary, /Tuổi|Lương|Quota/);
});

test("Nhà máy làm ra gì không bị ghi thành tên nhà máy; chữ HOA và viết tắt được viết lại", () => {
  const o = read(`TUYỂN GẤP 1 NAM
Nhà máy: cửa chống cháy, cửa đồng
Địa điểm: 台中市大雅區
Nội dung công việc: thao tác máy và các công việc khác theo sự sắp xếp của chủ
Lương cơ bản: 30.900
Làm thêm: làm thêm tùy vào tình hình nhà máy khoảng 50-80h/tháng
Ăn ở: 2500 đài tệ/tháng, KÍ TÚC XÁ BÊN TRONG NHÀ MÁY
Yêu cầu: 01 NAM, 20-35 tuổi, cao 1m65 trở lên, CÓ KN CƠ KHÍ,BIẾT THAY KHUÔN, ko hút thuốc
Hợp đồng: 03 NĂM
Hình thức: GỬI FORM + PV LINE. QUOTA SẴN BAY LUÔN`);
  assert.equal(o.company_name, "");
  assert.equal(o.title, "Thao tác máy sản xuất cửa chống cháy, cửa đồng – Đài Trung");
  assert.equal(o.summary, "Nhà máy sản xuất cửa chống cháy, cửa đồng\nThao tác máy và các công việc khác theo sự sắp xếp của chủ\nQuota sẵn bay luôn");
  assert.equal(o.overtime_text, "Tùy vào tình hình nhà máy, khoảng 50-80h/tháng"); assert.equal(o.overtime_hours, 65);
  assert.equal(o.housing_text, "2.500 Đài tệ/tháng, ký túc xá bên trong nhà máy");
  assert.equal(o.requirements, "Có kinh nghiệm cơ khí, biết thay khuôn, không hút thuốc", "số lượng, tuổi, chiều cao đã có ô riêng nên không nhắc lại");
  assert.equal(o.contract_text, "3 năm"); assert.equal(o.interview_type, "Gửi form, phỏng vấn qua Line");
});

test("Nhiều việc trong một tin: giữ một đơn, đúng thứ tự từ trên xuống", () => {
  const text = `Công ty: SAO MAI 曉星
Địa điểm: XƯỞNG OANH CA, TÂN BẮC
Số lượng: 7 nam
Công việc:
1. Trộn keo, điều chỉnh phun keo
2. Cán trộn cắt dán tấm
3. Thao tác đưa thép cứng ra vào lò
Lương: 30.900 đài tệ
Tăng ca: 46-80h/ tháng
Thu nhập bình quân: 45.000
sơ tuyển 28/12`;
  assert.equal(splitOrders(text).length, 1);
  const o = read(text);
  assert.equal(o.summary, "1. Trộn keo, điều chỉnh phun keo\n2. Cán trộn cắt dán tấm\n3. Thao tác đưa thép cứng ra vào lò");
  assert.equal(o.total_slots, 7); assert.equal(o.interview_date, "2026-12-28"); assert.equal(o.total_income_min_ntd, 45000);
  // Viết liền một dòng cũng tách đúng.
  assert.equal(read(text.replace(/Công việc:\n1\. (.*)\n2\. (.*)\n3\. (.*)\n/, "Công việc: 1. $1, 2. $2, 3. $3\n")).summary, o.summary);
  // Các ý ngắn viết từng dòng thì gộp một câu, vẫn đúng thứ tự.
  assert.equal(read("Nội dung công việc:\n- Vận hành máy\n- Đóng gói\n- Kiểm hàng\nLương: 30.900\nKhu vực: Đài Trung\nSố lượng: 2 nam").summary, "Vận hành máy, đóng gói, kiểm hàng");
});

test("Mỗi việc ghi riêng số người: giữ một đơn, đủ mọi việc, cộng đúng tổng số", () => {
  const rows = [
    ["Công việc:\n1. Vận hành máy: 2 nam\n2. Đóng gói: 3 nữ", 5, "Vận hành máy: 2 nam\nĐóng gói: 3 nữ", "Vận hành máy, đóng gói"],
    ["Tuyển 2 nam vận hành máy, 3 nữ đóng gói", 5, "Vận hành máy: 2 nam\nĐóng gói: 3 nữ", "Vận hành máy, đóng gói"],
    ["Vị trí 1: đứng máy, 4 nam\nVị trí 2: kiểm hàng, 2 nữ", 6, "Đứng máy: 4 nam\nKiểm hàng: 2 nữ", "Đứng máy, kiểm hàng"],
    ["Vị trí tuyển:\n- Phụ bếp: 2 nữ, lương 31.000\n- Bốc xếp: 3 nam, tăng ca nhiều", 5, "Phụ bếp: 2 nữ, lương 31.000\nBốc xếp: 3 nam, tăng ca nhiều", "Phụ bếp, bốc xếp"],
    ["Tuyển: 1 nam hàn, 1 nam tiện", 2, "Hàn: 1 nam\nTiện: 1 nam", "Hàn, tiện"]
  ];
  for (const [text, slots, summary, title] of rows) { const full = `Công ty: Xưởng A\n${text}\nLương: 29500`, o = read(full); assert.ok(splitOrders(`${full}\nĐộ tuổi: 20-40`).length <= 1, text); assert.deepEqual([o.total_slots, o.summary, o.title], [slots, summary, title], text); }
  // Số người không gắn với việc thì không bịa ra danh sách việc.
  assert.equal(read("Công ty: Xưởng A\nCông việc: đứng máy CNC\nSố lượng: 2 nam, 3 nữ").summary, "Đứng máy CNC"); assert.equal(read("Công ty: Xưởng A\nYêu cầu:\n1. Nam cao từ 1m65\n2. Sức khỏe tốt").summary, "");
});

test("Chữ thừa, chữ tắt trong tin thật: không lọt vào tên đơn, không lặp ý, không để nguyên chữ tắt khó hiểu", () => {
  const p = t => read(`Công ty: Xưởng A\n${t}\nLương: 29500`);
  assert.equal(p("Công việc: Làm sản xuất chế tạo nhựa (thao tác máy nghiền, ép, đóng gói). Tăng ca bình quân 70-90h/tháng, thứ 7 cần phối hợp tăng ca khi cần").title, "Làm sản xuất chế tạo nhựa");
  const a = p("Công việc: phân phối nguyên liệu và các các việc khác theo sự sắp xếp của chủ quản\nHôn nhân: kyc\nTrình độ: Kyc\nYêu cầu: không hút thuốc"); assert.deepEqual([a.title, a.summary, a.requirements], ["Phân phối nguyên liệu", "Phân phối nguyên liệu và các việc khác theo sự sắp xếp của chủ quản", "Không hút thuốc"]);
  assert.equal(p("Công việc: Mô tả công việc Sản xuất tấm bản mạch: thao tác máy, đóng gói").summary, "Sản xuất tấm bản mạch: thao tác máy, đóng gói");
  assert.doesNotMatch(p("Nội dung công việc:\n- Lắp ráp linh kiện công tắc\n- Test thử nghiệm, đóng gói\nSố giờ tăng ca Tăng ca tuỳ theo đơn hàng").summary, /tăng ca/i);
  assert.equal(p("Công việc: nấu ăn\nTăng ca: tính từ 13:00").overtime_text, "Tăng ca tính từ 13:00"); assert.equal(p("Sản phẩm: sản phẩm kim loại\nCông việc: xử lý bề mặt").summary, "Sản phẩm: kim loại\nXử lý bề mặt");
  assert.equal(p("Công việc: đóng gói\nYêu cầu: Lấy cả LĐ mới và LĐ đi về rồi\nLấy cả lao động mới và lao động đi về rồi\n6.biết tính toán").requirements, "Lấy cả lao động mới và lao động đi về rồi. Biết tính toán");
});

test("Tăng ca, ăn ở không nuốt mục sau và không tính nhầm giờ", () => {
  const o = read("Số lượng: 1 nam\nCông việc: thực phẩm thịt lợn\nKhu vực: Nam Đầu\nLương: 30.900\nTăng ca: 1-3h/ ngày theo sắp xếp của chủ. 3. Chi phí ăn ở: 3000 đài tệ , ăn 3 bữa.. 🇼🇸 🇼🇸 FOM + LINE");
  assert.equal(o.overtime_text, "1-3h/ngày theo sắp xếp của chủ"); assert.equal(o.housing_text, "3.000 Đài tệ, ăn 3 bữa"); assert.equal(o.interview_type, "Gửi form, phỏng vấn qua Line");
  const hours = t => { const x = read(`Số lượng: 1 nam\nCông việc: lắp ráp giàn giáo\nKhu vực: Vân Lâm\nLương: 30.900\n${t}`); return [x.overtime_text, x.overtime_hours]; };
  assert.deepEqual(hours("Tăng ca tính 175nt 1 tiếng"), ["Tăng ca tính 175 Đài tệ 1 tiếng", null], "175 Đài tệ một tiếng là tiền, không phải số giờ");
  assert.deepEqual(hours("TCA"), ["Có tăng ca", null]);
  assert.deepEqual(hours("TCA CỐ ĐỊNH T7"), ["Cố định thứ 7", null]);
  assert.deepEqual(hours("TĂNG CA 4H/ NGÀY"), ["4h/ngày", 96]);
  assert.equal(read("Tuyển 2 nam\nCông việc: đóng gói\nKhu vực: Đài Nam\nLương 30.900\nĂn ở: trừ 2500 đài tệ\nKTX: bên ngoài nhà máy").housing_text, "Trừ 2.500 Đài tệ. KTX bên ngoài nhà máy");
});

test("Điều kiện viết ở dòng riêng vẫn vào mục yêu cầu, theo thứ tự trong tin", () => {
  const o = read("Số lượng: 02 nữ\nCông việc: may công nghiệp\nKhu vực: Đào Viên\nLương: 30.900\nHôn nhân: đã kết hôn\nYêu cầu: chăm chỉ, chịu khó\nKHÔNG LẤY XĂM\nƯu tiên biết tiếng trung");
  assert.equal(o.requirements, "Đã kết hôn. Chăm chỉ, chịu khó. Không lấy xăm. Ưu tiên biết tiếng Trung"); assert.equal(o.accepts_tattoo, false);
});
