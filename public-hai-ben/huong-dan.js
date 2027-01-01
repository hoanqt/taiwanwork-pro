/**
 * Trang Hướng dẫn dùng web cho cán bộ, chỉ có ở web hai tab (lần 12). Nạp trước admin.js.
 * Mỗi vai trò một bộ việc ngắn, có ảnh chụp từ dữ liệu thử (thư mục hd/, tên và số trong ảnh đều tự đặt). Đổi tên nút hay cách làm ở màn hình nào thì sửa luôn chữ ở đây;
 * ca thử tests/huong-dan.test.js kiểm tra chữ trong <b> có thật trong trang quản trị.
 */
window.TWHuongDan = T => {
  const { esc, act, go, may } = T, SIZE = { "bai-dang": 1431, bao: 385, "bo-sung": 1272, "cho-duyet": 754, "dan-tin": 1113, "dang-don": 1208, "don-trung": 1836, giao: 1272, "ho-so": 1208, khach: 1590, khoa: 661, nick: 1017, "noi-nick": 1113, phieu: 1272, quyen: 1113, "so-lieu": 1017, "tim-don": 731, "tong-quan": 1017, "tu-van": 1017, "van-tay": 302, viec: 854, "viec-can-bo": 867 };
  /** Mỗi việc: [tên việc, các bước, ảnh, trang mở ra, quyền cần có nếu không phải ai trong vai trò gần đó cũng làm được]. Chữ trong <b> là tên nút, tên mục đúng như trên màn hình. */
  const START = ["Bắt đầu trên điện thoại", [
    "Mở link quản trị, đăng nhập bằng số điện thoại và mật khẩu được cấp. Gõ xong muốn xem lại thì bấm <b>Hiện mật khẩu</b>. Lần đầu web bắt đặt mật khẩu mới.",
    "Bấm <b>Thêm</b> ở góc dưới, vào <b>Tài khoản của tôi</b>. Thấy nút <b>Cài app</b> thì bấm để có biểu tượng ngoài màn hình.",
    "Bấm <b>Bật trên máy này</b> rồi <b>Báo thử</b> để có khách mới là điện thoại báo. iPhone phải cài app trước.",
    "Quên mật khẩu thì nhờ Super Admin gửi link đặt lại. Link dùng một lần, trong 72 giờ.",
    "Cần tìm gì, gõ hoặc dán vào ô tìm luôn nằm trên cùng. Mỗi mục trong menu có một dãy tab ngay dưới ô tìm."
  ], "bao", "me"];
  const LOGIN = ["Đăng nhập bằng vân tay, khuôn mặt", [
    "Vào <b>Tài khoản của tôi</b>, khung <b>Đăng nhập bằng vân tay, khuôn mặt</b>, bấm <b>Bật trên máy này</b>. Nhập lại mật khẩu rồi chạm vân tay hoặc nhìn vào máy.",
    "Lần sau mở web chỉ bấm nút <b>Đăng nhập bằng vân tay, khuôn mặt</b>. Mật khẩu vẫn dùng được. Ai đã bật mã 6 số thì vẫn nhập mã đó.",
    "Chỉ bật trên máy của riêng mình. Mất máy thì mở khung này ở máy khác, bấm <b>Bỏ máy này</b>."
  ], "van-tay", "me"];
  const ADVISE = ["Tìm đơn cho khách, soạn sẵn tin gửi", [
    "Gõ điều khách nói vào ô tìm trên cùng, ví dụ: nữ 38 tuổi cao m52 muốn làm nông. Ở trang <b>Hôm nay</b> có nút <b>Tìm đơn cho khách</b> dẫn tới đúng chỗ này.",
    "Mỗi đơn ghi rõ hợp điều gì, đơn chưa ghi điều gì, ai phụ trách. Điều đơn chưa ghi thì hỏi người phụ trách trước khi hứa với khách.",
    "Tích từ 1 đến 5 đơn, bấm <b>Soạn tin gửi khách</b>, sửa nếu cần rồi bấm <b>Chép tin</b>. Web không tự gửi, anh/chị dán vào Zalo.",
    "Cộng tác viên không có tài khoản thì tìm ở trang của khách: bấm Tìm cho người khác, nhập tuổi, chiều cao của ứng viên."
  ], "tu-van", "timhet", "orders.view"];
  const WORKER = ["Hồ sơ người lao động", [
    "Mở khách ở mục <b>Khách hàng</b>, bấm <b>Lập hồ sơ đi làm</b>. Chép link, tự gửi cho đúng người đó; họ đọc và tự bấm đồng ý.",
    "Xong một bước thì bấm <b>Xong, sang bước</b>. Có lịch phỏng vấn, xuất cảnh thì bấm <b>Thêm lịch</b>, web nhắc trước 1 ngày và 3 giờ.",
    "Giấy tờ chỉ tích đã có và ghi hạn. Không ghi số hộ chiếu, căn cước, tên bệnh.",
    "Chưa thấy nút lập hồ sơ là công ty chưa bật phần này."
  ], "ho-so", "hoso"];
  const BOTH = ["Lấy đơn, đăng đơn ở bên kia", ["Bấm <b>Đài Loan</b> hoặc <b>Châu Âu</b> ở trên cùng để đổi bên, không phải đăng nhập lại.", "Ở bên kia làm như bên mình: <b>Lấy đơn</b>, thêm nhóm Zalo, bấm Đăng. Chỉ hiện đơn của anh/chị; báo trùng với đơn của ai thì bấm <b>Liên hệ</b>.", "Đơn châu Âu, nước khác lỡ nằm ở bên Đài Loan: bấm <b>Chuyển sang Châu Âu</b> rồi đăng ở đó.", "Đơn Đài Loan thì chỉ lấy và đăng ở bên Đài Loan."], "", "orders", "orders.both"];
  const COMMON = [START, LOGIN], GUIDES = {
    super_admin: ["Super Admin", [
      ["Mỗi sáng", ["Mở web là thấy <b>Hôm nay</b>. Khung <b>Cần làm ngay</b>: làm từ trên xuống, số đỏ làm trước.", "Máy lạ: đúng người nhà thì bấm <b>Đúng người</b>, không thì bấm <b>Không phải</b>, tài khoản đó bị khóa ngay.", "Đổi <b>Đài Loan</b>, <b>Châu Âu</b> ngay dưới ô tìm để xem từng bên."], "tong-quan", "overview"],
      ["Khóa nguồn đơn theo cán bộ", ["Vào <b>Quản trị</b>, tab <b>Giao người phụ trách</b> trước, giao hết đơn và nhóm Zalo chưa có chủ.", "Về <b>Hôm nay</b>, bấm <b>Bật khóa</b>. Từ đó mỗi người chỉ xem được nhóm, người gửi, tin gốc của đơn mình.", "Có vướng thì bấm <b>Tắt khóa</b>, mọi thứ như trước."], "khoa", "overview"],
      ["Thêm cán bộ, cấp quyền, cho nghỉ", ["<b>Tài khoản</b>, bấm <b>Thêm tài khoản</b>, chọn vai trò và bên làm việc.", "<b>Đặt mật khẩu</b>, chọn Người đó tự đặt bằng link, chép lời nhắn rồi tự gửi.", "Thêm hay bớt một việc: bấm <b>Quyền</b>, gạt công tắc, bấm <b>Xem trước</b>, đọc rồi mới Lưu.", "Nghỉ việc: bấm <b>Khóa</b>. Nick Zalo của người đó khóa theo, đơn và nhóm chờ ở <b>Giao người phụ trách</b>."], "quyen", "users"],
      ["Nick Zalo và nhóm", ["<b>Lấy đơn</b>, bấm <b>Thêm nick Zalo</b>, mã QR hiện ngay ở đó. Dùng điện thoại có nick, mở Zalo, quét mã bằng camera.", "Zalo nằm ngay trên máy đang cầm thì mở địa chỉ ghi dưới mã ở một máy khác, nhập 6 số, rồi cầm máy này quét.", "Chọn các nhóm có đơn. Dưới mỗi nick, bấm <b>Chọn cán bộ</b> để biết nick của ai.", "Nên dùng nick phụ, vì Zalo có thể khóa nick."], "nick", "scan"],
      ["Duyệt câu chữ, bảng phí, đề xuất", ["<b>Cài đặt</b>, khung <b>Phần chờ duyệt câu chữ</b>: đọc đúng câu khách sẽ thấy rồi mới bấm bật.", "Khung <b>Bảng phí báo cho khách</b>: nhập số một lần, sau đó điền hàng loạt vào đơn còn trống.", "<b>Số liệu</b>, tab <b>Khách hỏi gì</b>: đề xuất nào bấm <b>Duyệt</b> thì mới có thay đổi.", "Khung <b>Lấy và đăng đơn</b>: đặt giống từ bao nhiêu % thì báo trùng. Bấm Lưu là dùng ngay, đặt thấp thì nhiều đơn phải so hơn."], "cho-duyet", "settings"],
      ["Xem số liệu, tải báo cáo", ["<b>Số liệu</b>, tab <b>Báo cáo</b>: chọn số ngày, bấm <b>Lọc</b> để xem theo cán bộ, nhóm, ngành.", "Mở Đơn hàng, Cán bộ hay Người lao động rồi bấm <b>Tải Excel</b>.", "Không hiểu một con số thì mở Cách tính."], "so-lieu", "solieu"],
      ["Khi web tắt hay có lỗi", ["Cả hai link đều không mở được: mở ứng dụng Termux trên điện thoại giữ web, chờ một phút.", "<b>Cài đặt</b>, bấm <b>Sao lưu ngay</b> trước khi làm việc lớn.", "Web tự sao lưu mỗi ngày. Dữ liệu web hai tab hỏng thì web tự lấy bản gần nhất, và ghi một dòng trong <b>Nhật ký</b>.", "Cần Claude xem giúp: <b>Cài đặt</b>, bấm <b>Chép nhật ký gửi Claude</b>."], "", "settings"]
    ]],
    manager: ["Quản lý", [
      ["Mỗi sáng", ["Mở web là thấy <b>Hôm nay</b>. Khung <b>Cần làm ngay</b> gom đơn chờ duyệt, khách quá giờ, phiếu, câu hỏi phối hợp.", "Bấm nút ở từng dòng, từ trên xuống, cho tới khi hết. Số đỏ làm trước."], "tong-quan", "overview"],
      ["Duyệt và đăng đơn", ["Bấm <b>Duyệt lần lượt</b>. Màn hình hiện đúng trang khách sẽ thấy.", "Thấy dòng nào sai thì bấm vào dòng đó để sửa. So với <b>Tin gốc, ảnh</b> nhất là lương, số lượng, tuổi.", "Đúng rồi thì bấm <b>Đăng lên web</b>, web tự sang đơn kế tiếp.", "Đơn báo trùng thì bấm <b>So hai đơn</b> rồi chọn giữ đơn nào.", "Đơn Đài Loan lấy từ tin chữ có sẵn <b>Ảnh chụp từ tin chữ</b>. Ảnh nào web giữ lại thì xem kỹ rồi bấm <b>Cho khách xem</b>."], "dang-don", "orders"],
      BOTH,
      ADVISE,
      ["Giao đơn, ghi phí nhiều đơn một lúc", ["<b>Đơn hàng</b>, tích các đơn.", "Bấm <b>Giao cán bộ</b> hoặc <b>Ghi phí</b> ở thanh dưới.", "Phí nội bộ và phí báo cho khách là hai ô riêng. Khách chỉ thấy ô thứ hai."], "giao", "orders"],
      ["Chia khách, xem ai đang trễ việc", ["<b>Hôm nay</b>, bấm <b>Chia khách</b> cho khách chưa có người chăm sóc.", "Kéo xuống bảng <b>Từng cán bộ</b>: mỗi người giữ mấy khách, mấy phiếu, trễ mấy việc."], "viec-can-bo", "overview"],
      ["Phiếu hỗ trợ, phản ánh của khách", ["<b>Khách hàng</b>, tab <b>Phiếu hỗ trợ</b>: phiếu khách gửi chỉ quản lý thấy cho tới khi giao người.", "Mở phiếu, giao người và đặt hạn ở <b>Đổi người, mức độ, hạn</b>.", "Khẩn cấp xử lý trong 2 giờ, cần sớm 1 ngày, thường 2 ngày."], "phieu", "phieu"],
      ["Báo cáo", ["<b>Số liệu</b>, tab <b>Báo cáo</b>: chọn số ngày, mở từng báo cáo, bấm <b>Tải Excel</b>.", "Tệp không có tên, số điện thoại khách nên gửi đi họp được."], "so-lieu", "solieu"]
    ]],
    recruiter: ["Cán bộ tuyển dụng", [
      ADVISE,
      ["Nối Zalo của mình, thêm nhóm có đơn", ["<b>Lấy đơn</b>, tab <b>Nhóm Zalo</b>, bấm <b>Nối nick của tôi</b>. Mã QR hiện ngay ở đó.", "Dùng điện thoại có nick, mở Zalo, bấm quét mã QR, đưa camera vào mã rồi bấm Đăng nhập. Zalo nằm ngay trên máy đang cầm thì mở mã ở máy khác bằng địa chỉ và 6 số ghi dưới mã.", "Bấm <b>Thêm nhóm của tôi</b>, chọn các nhóm có đơn. Đơn của nhóm do mình phụ trách.", "Đơn chữ đủ thông tin tự lên web. Đơn còn thiếu, hay đọc từ ảnh, nằm ở <b>Đơn của tôi chờ đăng</b>."], "noi-nick", "scan", "zalo.own"],
      ["Đơn giống đơn đang đăng", ["Web không tự đăng đơn giống. <b>Lấy đơn</b>, khung <b>Đơn trùng cần so</b>: web ghi giống bao nhiêu phần trăm, ai phụ trách đơn đang đăng, khác nhau chỗ nào.", "Nghi là cùng một đơn thì bấm <b>Liên hệ</b> kèm tên người đó, để gọi hoặc nhắn Zalo.", "Là đơn của mình thì bấm <b>Đăng đơn của tôi</b>. Đơn cũ giữ nguyên."], "don-trung", "scan", "orders.publish_own"],
      ["Đưa đơn vào web", ["Trong Zalo, nhấn giữ tin, chọn Sao chép.", "<b>Lấy đơn</b>, tab <b>Dán tin</b>, bấm <b>Dán tin vừa sao chép từ Zalo</b> rồi <b>Đọc tin</b>.", "Ảnh, Word, PDF, Excel thì dùng tab <b>Ảnh, tệp</b>.", "Đơn nằm ở <b>Đơn của tôi chờ đăng</b>. Xem lại với tin gốc rồi bấm <b>Xem và đăng</b>."], "dan-tin", "scan", "orders.create"],
      BOTH,
      ["Bổ sung đơn của mình", ["Mở đơn, xem dòng Đủ mấy trên 7 thông tin.", "Bấm vào mục còn thiếu là tới đúng ô cần điền, xong bấm <b>Lưu</b>.", "Không biết thì hỏi lại nơi gửi đơn, đừng đoán. Tab <b>Hỏi lại nơi gửi</b> trong <b>Lấy đơn</b> soạn sẵn tin hỏi."], "bo-sung", "orders", "orders.edit_unpublished"],
      ["Khách gửi tin hay ảnh, hỏi còn đơn không", ["Chép tin khách gửi rồi dán vào ô tìm trên cùng. Có ảnh thì bấm hình bức ảnh ở cuối ô đó rồi chọn ảnh.", "Web cho biết đơn còn tuyển không, giống bao nhiêu phần trăm, ai phụ trách.", "Word, PDF, hồ sơ ứng viên thì mở tab <b>Khớp hồ sơ</b>, bấm <b>Chọn ảnh, tệp</b>."], "tim-don", "timhet"],
      ["Đơn do người khác phụ trách", ["Mở đơn, bấm <b>Yêu cầu phối hợp</b>, viết câu hỏi. Nút này có khi công ty bật khóa nguồn đơn.", "Người phụ trách trả lời ở <b>Hôm nay</b>. Có ai hỏi mình thì cũng trả lời ở đó."], "", "overview"],
      ["Bài đăng Facebook, Zalo, TikTok", ["Mở đơn đang đăng, bấm <b>Bài đăng, ảnh</b>.", "Chọn nơi đăng và kiểu bài, sửa nếu cần, bấm <b>Chép bài</b>. Mở <b>Ảnh</b> để tải ảnh có mã QR.", "Web không tự đăng. Đừng thêm câu hứa chắc đậu, chắc bay."], "bai-dang", "orders"],
      ["Gọi khách đúng giờ", ["<b>Hôm nay</b>, khung <b>Gọi khách</b>: khách xếp theo giờ phải gọi.", "Gọi xong bấm <b>Ghi kết quả</b>. Không nghe máy thì bấm <b>Gọi chưa được</b>.", "Khách 1 tháng không liên hệ thì web tự xóa."], "viec", "overview"],
      WORKER
    ]],
    care: ["Cán bộ chăm sóc", [
      ["Việc hôm nay", ["Mở web là thấy <b>Việc hôm nay</b>. Làm từ trên xuống, chữ đỏ Quá giờ làm trước.", "Bấm <b>Gọi</b> hoặc <b>Zalo</b>, xong bấm <b>Ghi kết quả</b>."], "viec", "viec"],
      ["Mở một khách", ["Chưa biết nói gì thì mở <b>Mẫu câu nhắn khách</b>, chọn câu, chép sang Zalo.", "Chọn kết quả: <b>Đã gọi</b>, <b>Hẹn gọi lại</b>, <b>Nộp hồ sơ</b>, <b>Dừng</b>. Ghi chú ngắn rồi <b>Lưu</b>.", "Việc chưa xong thì bấm <b>Nhắc tôi việc này</b>."], "khach", "leads"],
      ["Khách gọi tới hoặc gặp trực tiếp", ["Bấm <b>Nhập khách</b>, ghi tên và số điện thoại.", "Đọc cho khách nghe câu đồng ý trong khung vàng. Khách đồng ý thì mới tích và lưu. Khách không đồng ý thì không lưu."], "", "viec"],
      ["Phiếu hỗ trợ", ["Khách cần giúp mà một cuộc gọi chưa xong: mở khách, bấm <b>Mở phiếu hỗ trợ</b>.", "Đang làm thì chọn <b>Đang xử lý</b>, xong thì chọn <b>Đã xong</b> và ghi kết quả.", "Khách nói tới nguy hiểm, kiện cáo, giữ giấy tờ: báo quản lý ngay."], "phieu", "phieu"],
      WORKER
    ]]
  };
  /** Vai trò khác đọc bộ gần việc của mình nhất. */
  const NEAR = { editor: "manager", web_admin: "super_admin", viewer: "recruiter" }, EU = { overview: "euoverview", orders: "euorders", scan: "euintake" };
  let tab = "";
  function page(m) {
    const role = T.me().role, own = GUIDES[role] ? role : NEAR[role] || "recruiter", all = ["super_admin", "manager"].includes(role) ? Object.keys(GUIDES) : [own]; if (!all.includes(tab)) tab = own;
    const place = id => (T.side() === "chau_au" && EU[id]) || id, can = id => id === "me" || !!T.canOpen(place(id));
    const list = [...COMMON, ...GUIDES[tab][1]].filter(x => tab !== own || GUIDES[role] || (can(x[3]) && (!x[4] || may(x[4]))));
    const job = ([name, steps, pic, to], i) => `<details class="panel hdd" ${i === COMMON.length ? "open" : ""}><summary><b>${esc(name)}</b></summary><div class="hdd-b"><div><ol>${steps.map(s => `<li>${s}</li>`).join("")}</ol>${can(to) ? `<button type="button" class="btn btn-outline btn-sm" data-act="mo" data-to="${place(to)}">Mở trang này</button>` : ""}</div>${pic ? `<img src="/hai-ben/hd/${pic}.png" width="620" height="${SIZE[pic]}" loading="lazy" alt="Ảnh màn hình: ${esc(name)}">` : ""}</div></details>`;
    m.innerHTML = `<div class="hl"><div class="head"><h1>Hướng dẫn dùng web</h1></div>${all.length > 1 ? `<div class="chips" role="group" aria-label="Vai trò">${all.map(k => `<button type="button" class="chip" data-act="vai" data-k="${k}" aria-pressed="${k === tab}">${GUIDES[k][0]}</button>`).join("")}</div>` : ""}
      <p class="muted">Bấm vào từng việc để xem các bước. Khung đỏ trong ảnh là chỗ cần bấm. Tên và số trong ảnh là dữ liệu thử.</p>${list.map(job).join("")}</div>`;
    act(m, { vai: d => { tab = d.k; page(m); }, mo: d => go(d.to) });
  }
  return { page, GUIDES, COMMON };
};
