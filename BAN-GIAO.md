# Bàn giao dự án "website XKLĐ"

Cập nhật 01/01/2027. `AGENTS.md` là quy tắc cố định; tệp này là hiện trạng và việc còn dở. Xong việc nào thì sửa lại tệp này.

## Hiện trạng
- Web thật có hai web tách riêng: web chính https://donhangxkld.dpdns.org và web hai tab https://donhangxkld.dpdns.org/hai-ben, trang quản trị của mỗi web thêm `/admin.html`. Xem mục Bên Châu Âu và link web hai tab.
- Web chạy trên **điện thoại Android cũ của chủ dự án** (Xiaomi Mi 9T Pro, MIUI 12.5.2, ứng dụng Termux) từ 12:12 ngày 26/12/2026, ra internet qua Cloudflare Tunnel. Điện thoại mất điện, mất Wi-Fi hoặc MIUI tắt Termux là web tắt (Error 1033 hoặc 530). Cách bật lại: mở Termux trên điện thoại đó.
- Máy Windows đã nghỉ: `data/DA-CHUYEN-MAY-CHU.txt` chặn không cho web chạy lại ở đó. Dữ liệu trên máy Windows là bản cũ từ lúc chuyển. **Không xóa tệp chặn khi điện thoại còn chạy web.**
- Nhánh đang dùng: `claude/he-thong-that`. Nhánh `main` là bản cũ chạy GitHub Pages; chủ dự án chưa đồng ý gộp hay thay.
- Dữ liệu nằm trên điện thoại, trong `~/taiwanwork` của Termux: `data/taiwanwork.sqlite`, sao lưu hằng ngày `data/sao-luu`, khóa `.env`, `data/secret.key`, `data/cloudflare/`. Máy Windows bật lên là tự chép thêm một bản về `data/sao-luu` của nó, mỗi ngày và sau mỗi lần web đổi bản, giữ 30 bản.

## Đưa bản sửa lên web thật
**Đẩy lên nhánh `claude/he-thong-that` là lên web thật.** Điện thoại hỏi GitHub 2 phút một lần, chỉ lấy commit đạt cả hai mục kiểm thử (Ubuntu và Windows), sao lưu trước, bản mới không chạy được thì tự quay về bản cũ. Phiên trên mây làm được trọn vẹn, chủ dự án chỉ cần nhắn từ điện thoại.
1. Lấy bản mới: `node scripts/dong-bo.js lay`. Sửa, thêm ca kiểm thử. Chưa chắc thì sửa trên nhánh khác.
2. Đổi phần chạy trên điện thoại (`scripts/`, `server/move.js`) thì đẩy nhánh thử trước, chờ mục "Thử điện thoại Android" đạt.
3. `node scripts/dong-bo.js len-web "mô tả bản sửa"`: tự chép `docs/`, chặn số điện thoại và khóa, ghép với bản sửa từ máy khác, kiểm thử, đẩy lên rồi chờ web thật chạy đúng bản đó. Xem thêm https://donhangxkld.dpdns.org/api/health: `zalo` và `hai_ben` phải là `true`.
4. `version` không đổi: bản đó chưa đạt kiểm thử, hoặc đã bị quay về. Nhờ chủ dự án vào Cài đặt → Máy đang chạy web → **Chép nhật ký gửi Claude**.

- Sửa ở máy Windows (Claude Code, Antigravity) hay từ điện thoại (Claude) đều dùng đúng các bước trên. GitHub là nơi hai bên gặp nhau, web thật chỉ lấy từ GitHub. Hai bên cùng sửa một chỗ thì lệnh dừng lại, giữ nguyên cả hai và báo tên tệp.
- Chỉ code đi qua GitHub. Đơn hàng, tài khoản được chép về máy Windows làm bản dự phòng, không bao giờ lên GitHub và không chép ngược từ máy Windows lên web.
- **Phần tự đồng bộ trên máy Windows** (`scripts/tu-dong-bo.js`) chạy ngầm, tự bật khi mở máy (tệp `TaiwanWork-dong-bo.bat` trong thư mục Startup) hoặc khi mở Claude Code: 3 phút lấy bản mới một lần, tệp sửa để yên 10 phút thì tự kiểm thử và đưa lên web. Nhật ký `data/nhat-ky-dong-bo.txt`. Xem: `node scripts/tu-dong-bo.js tinh-trang`; tắt: `tat`; bật lại: `bat`. Bản sửa bị kẹt được gửi sang nhánh `claude/cho-xu-ly-...`, cách xử lý ở `AGENTS.md`.
- Không chạy web ở thư mục trên máy Windows nữa, mở lên là bị chặn. Muốn xem thử bản đang sửa: bấm đúp `CHAY-THU.bat`.
- Không vào thẳng được điện thoại từ xa. Việc cần gõ trong Termux thì phải nhờ chủ dự án.
- 12:43 ngày 26/12/2026: đưa thử bản sửa đầu tiên từ máy Windows lên web thật bằng `len-web`. 13:58 cùng ngày: bật phần tự đồng bộ ngầm trên máy này; câu này được sửa rồi để yên, chính phần ngầm tự đưa lên.

## Bản lưu để quay về
Bản lưu là nhánh `claude/ban-luu-NĂM-THÁNG-NGÀY` trên GitHub, giữ nguyên bản web thật đã chạy tốt. Chỉ có code, không có dữ liệu. Không sửa, không đẩy thêm vào các nhánh này. (Dùng nhánh chứ không dùng nhãn vì phiên Claude trên mây không đẩy được nhãn.)
- Mỗi ngày, trước lần đưa lên đầu tiên, `len-web` tự lưu bản đang chạy. Lưu thêm bằng tay: `node scripts/dong-bo.js luu`. Xem danh sách, kèm 15 bản gần nhất: `node scripts/dong-bo.js ds`.
- Quay về: `node scripts/dong-bo.js quay-ve TÊN`, TÊN là tên bản lưu hoặc 7 ký tự của một bản gần đây. Bản có trước phần tự đồng bộ thì lệnh từ chối. Lệnh tạo một bản sửa mới có nội dung như bản lưu nên không mất lịch sử, dữ liệu trên web giữ nguyên. Từ lúc lưu mà `MIGRATIONS` trong `server/db.js` đã đổi thì lệnh từ chối, vì bản cũ không mở được dữ liệu mới.

## Điện thoại giữ web bị hỏng hoặc mất
Bản dữ liệu mới nhất nằm trong `data/sao-luu` trên máy Windows. Chắc chắn điện thoại không còn chạy web rồi mới làm: chạy `CUU-HO.bat`, chọn khôi phục bản mới nhất; xóa `data/DA-CHUYEN-MAY-CHU.txt`; bấm đúp `CHAY-NGAM.bat`. Web hai tab tự lấy lại dữ liệu từ `data/hai-ben/sao-luu`. Tên miền, tài khoản giữ nguyên. Cách này chưa thử trên máy thật.

## Nối thư mục trên máy Windows với GitHub (đã làm)
Thư mục đó được chép bằng tệp nén nên có thể chưa có `.git`. Kiểm tra bằng `git status`; nếu chưa có thì chạy lần lượt, cách này giữ nguyên mọi tệp đang có, kể cả `data/` và `.env`:

```
git init
git remote add origin https://github.com/hoanqt/taiwanwork-pro.git
git fetch origin claude/he-thong-that
git symbolic-ref HEAD refs/heads/claude/he-thong-that
git reset --mixed FETCH_HEAD
git branch --set-upstream-to=origin/claude/he-thong-that
git status
```

`git status` phải sạch. Có tệp khác thì xem khác gì và hỏi chủ dự án, **không** dùng `git checkout .`, `git reset --hard` hay `git clean` ở đây: các lệnh đó có thể xóa dữ liệu thật.

## Những điều chủ dự án đã quyết
- Đăng ký dịch vụ với tư cách cá nhân, không dùng công ty.
- 26/12/2026: tin không ghi lương cơ bản thì để 30.900 Đài tệ; trồng cây, chăm cây, thu hoạch vào Nông nghiệp; nuôi gà, nuôi lợn, chăn nuôi vào Chăn nuôi; có nhóm "Xây dựng, lắp đặt" và "Cơ khí, thợ hàn" trong bộ lọc; không rõ thì vào "Đơn hàng khác". Đơn đăng quá 15 ngày tự sang Hết hạn. Hai con số 30.900 và 15 đổi được ở Cài đặt.
- Hotline chỉ một số, nằm trong Cài đặt. Thông tin đơn chỉ hiện tên cán bộ phụ trách, bấm Liên hệ mới ra số.
- Mã đơn chỉ admin và cán bộ đã đăng nhập thấy.
- Chỉ quét nhóm Zalo đã thêm. "Nguồn lấy đơn - cán bộ" tự điền tên Zalo của người đăng.
- Trợ lý nổi ở góc dưới, đi theo đơn đang xem, có nói và gõ. Chạy được không cần khóa API.
- Giao diện ưu tiên điện thoại: gọn, dễ lọc.
- Trả lời chủ dự án bằng tiếng Việt, ngắn, nói rõ cái gì chưa thử.

## Đã xong
Máy chủ và phân quyền, trang quản trị, quét nhóm Zalo có tiến độ và báo cáo trùng, trợ lý AI, tên miền, chạy ngầm, app cài điện thoại (người lao động và cán bộ), đọc số lượng và giới tính kiểu "1.nam, 2-nữ, 3,- nữ", ẩn mã đơn với khách, bộ giải mã tin cũ theo bản Zalo tháng 12/2026.

## Nâng cấp theo giai đoạn (bắt đầu 26/12/2026)
Chủ dự án đã duyệt làm giai đoạn 1, 2, 3 liền nhau.
1. **An toàn và lòng tin (đã lên web 26/12/2026, bản 3b9744b):** tên đơn theo mẫu "Việc – Nơi", ô thiếu ghi "Đang cập nhật", nhắc lương thấp hơn mức tối thiểu ngay trên đơn, ẩn mã phí nội bộ, tách tin gộp thành từng đơn, tên công ty và giấy phép ở đầu và chân trang, dòng "Đơn vị tuyển" trong từng đơn. Số điện thoại cán bộ trong trang quản trị chỉ quản lý thấy đủ.
   Chờ chủ dự án: chọn từng nhóm Zalo là của công ty hay đơn vị khác (Quản trị → Nhóm Zalo); địa chỉ, người đại diện, giờ làm việc; bảng chi phí. Số giấy phép ghi đúng theo chủ dự án cung cấp.
   Thêm theo yêu cầu ngày 26/12/2026: lương tạm ghi, nhóm đơn mới, tự hết hạn sau 15 ngày (bản 41e140e); trang **Nguồn đơn** cho cán bộ: đơn của nhóm Zalo nào, ai đăng tin, ai thêm nhóm, ai lấy về web. Trang Đơn hàng tìm được theo tên người, tên nhóm, gõ không dấu và không cần đúng thứ tự từ.
2. **Thu khách (nút Tư Vấn Miễn Phí bật từ 26/12/2026):** biểu mẫu Tư Vấn Miễn Phí, trang Khách hàng, chia khách lần lượt cho người bật "Nhận khách mới từ web", nhắc khi quá giờ gọi, xuất Excel cho quản lý. Mỗi đơn có đường dẫn `/don/SỐ` để gửi Zalo, Facebook. Cán bộ sửa được đơn đang đăng mà mình phụ trách.
   Chủ dự án quyết ngày 26/12/2026: 1 tháng không liên hệ thì xóa hẳn thông tin khách. Mỗi lần cán bộ ghi kết quả gọi hoặc ghi chú là tính lại từ đầu, có hẹn thì tính từ ngày hẹn, báo trước 7 ngày. Bản sao lưu trên điện thoại xóa theo trong vòng 1 giờ; bản trên máy Windows xóa theo ở lần chép kế tiếp, nên máy tắt lâu thì còn giữ tới khi bật lại.
   Chưa thử với khách thật. Cán bộ chỉ biết có khách mới khi đang mở trang quản trị, chưa có thông báo đẩy về điện thoại.
3. **Khách hỏi gì, đề xuất cải thiện (làm ngày 26/12/2026):** trang **Khách hỏi gì** cho quản lý: khách và cộng tác viên hỏi chủ đề nào, trợ lý chưa giúp được bao nhiêu phần trăm, tìm mà không có đơn, đơn nào được hỏi nhiều, số lượt mở trang, bấm Liên hệ, gửi Tư Vấn Miễn Phí từng ngày.
   Web tự đề xuất khi một chủ đề chưa có câu trả lời được hỏi từ 3 lần trong 7 ngày, tìm không có đơn từ 3 lần, đơn thiếu cùng một thông tin bị hỏi từ 5 lần. Super Admin bấm Duyệt thì mới có thay đổi; duyệt câu trả lời thì trợ lý dùng ngay. Quản lý chỉ xem.
   Claude chạy theo lịch đọc báo cáo đã che và gửi thêm đề xuất. Hai công tắc ở Cài đặt → Trợ lý AI. Trợ lý vẫn trả lời theo luật, không tự học khi chưa ai duyệt.
   Đo kết quả bằng con số "Trợ lý chưa giúp được": giảm dần là tốt.

## Giao diện mới cho người lao động (thành trang chính từ tối 26/12/2026)
Chủ dự án đã xem thử rồi yêu cầu áp dụng cho web và app đang chạy. Đường dẫn xem thử `/moi.html` nay chuyển về trang chính. Có: tìm bằng bản đồ Đài Loan, nhập tuổi và chiều cao một lần rồi xem đơn hợp với mình, lưu đơn, đơn vừa xem, đơn tương tự, đơn mới từ lần trước, thanh dưới ba mục Tìm việc, Của tôi, Công ty; thanh trợ lý ghi rõ đang hỏi về đơn nào (`whichOrder`, `drawChatOrder` trong `khach.js`). "Top 10" của trang cũ được thay bằng nhóm Tuyển gấp, Mới đăng. Lối "Cán bộ đăng nhập" nằm cuối mục Công ty.
Tốc độ, đo trên máy giả lập điện thoại yếu và mạng 4G thường: mở web 1,8 giây còn 1,0; mở lần sau 1,4 còn 0,7; tìm 0,58 còn 0,15; lọc miền 0,40 còn 0,07.
Muốn về giao diện trước: `node scripts/dong-bo.js quay-ve ban-luu-2026-12-26-7`.
Đã xem được trên Android của chủ dự án (bản xem thử). Chưa thử trên iPhone; phần nói bằng micro chưa thử trên máy thật.

## Bên Châu Âu và link web hai tab (đưa lên web thật tối 26/12/2026)
Chủ dự án yêu cầu 26/12/2026: đơn châu Âu có tab riêng, phía cán bộ tách hai bên; tối cùng ngày yêu cầu chạy thật ở một link khác, "riêng 2 links 2 bản web lưu ở 2 thư mục khác nhau".
- 23:27 ngày 26/12/2026 chủ dự án chọn trên thẻ: **tách hẳn thành hai web**, chấp nhận nhập đơn hai nơi, để bản này lỗi thì bản kia vẫn chạy.
- **Web chính** https://donhangxkld.dpdns.org, quản trị `/admin.html`, giao diện `public/`, dữ liệu `data/`: chỉ đơn Đài Loan.
- **Web hai tab** https://donhangxkld.dpdns.org/hai-ben, quản trị `/hai-ben/admin.html` (màu xanh tím), giao diện `public-hai-ben/`, dữ liệu `data/hai-ben/`: đơn Đài Loan và Châu Âu.
- Cả hai chạy trên cùng điện thoại, không tốn thêm tiền. Web chính mở web hai tab như chương trình con; web hai tab tắt thì khách thấy trang "Web đang mở lại" và nó tự bật lại sau 2, 5, 15 rồi 60 giây, web chính không bị ảnh hưởng. Web chính tắt hoặc điện thoại tắt thì cả hai link đều tắt, vì chung một điện thoại và một đường ra internet.
- Lúc tách, web hai tab chép một lần từ web chính: đơn hàng, tài khoản kèm mật khẩu, nhóm Zalo, cài đặt, nhật ký, tệp đơn. Không chép: khách để lại số, phiên đăng nhập, phiên Zalo, tin Zalo, câu hỏi, số lượt xem. Từ đó đơn, tài khoản, mật khẩu, cài đặt của hai web đi riêng; đơn mới nhập ở web nào chỉ hiện ở web đó, hai đơn khác nhau ở hai web có thể trùng mã tự đánh.
- Khách hỏi đơn châu Âu trước lúc tách vẫn nằm ở web chính, Super Admin thấy. Cán bộ bên Châu Âu chỉ đăng nhập được ở web hai tab.
- (Từ 31/12/2026 thay bằng nhiều nick dùng chung, xem mục Nhiều nick Zalo cùng quét đơn.) 05:20 ngày 27/12/2026 chủ dự án yêu cầu **một nick Zalo dùng cho cả hai web, dữ liệu vẫn tách riêng**. Đã làm: chỉ nối Zalo ở web chính, web hai tab tự dùng chung, không phải quét gì. Mỗi web tự chọn nhóm ở mục Nguồn đơn, tự quét, tự lưu tin và đơn; nhóm thêm ở cả hai web thì đơn ra ở cả hai, mỗi nơi một bản riêng. Các nhóm Đài Loan đã được chép sang web hai tab lúc tách nên web đó cũng quét các nhóm này; không muốn thì tạm dừng nhóm ở Nguồn đơn của web hai tab. Zalo ở web chính rớt hay bị khóa thì cả hai web cùng không có tin mới; muốn tránh thì web hai tab vẫn nối được Zalo riêng.
- Lấy tin cũ từ điện thoại: mỗi lần một web, web nào hỏi thì chỉ xin tin nhóm của web đó. Tự quét của web hai tab lệch 3 phút so với web chính. Mới thử với Zalo giả, chưa thử lâu với Zalo thật.
- Chép về máy Windows, chuyển sang máy khác và sao lưu trước khi cập nhật đều làm cho cả hai web. Bản sao của web hai tab trên máy Windows nằm ở `data/hai-ben/sao-luu`. Báo cáo Khách hỏi gì mà Claude đọc hằng ngày mới chỉ có web chính.
- Kiểm tra từ xa: `/api/health` có thêm `hai_ben` (web hai tab đang chạy hay không); `/hai-ben/api/health` là của web hai tab. Quay về bản trước khi tách: `node scripts/dong-bo.js quay-ve ban-luu-2026-12-27-2`; link `/hai-ben` khi đó lại dùng chung dữ liệu với web chính, dữ liệu riêng vẫn còn trong `data/hai-ben` để dùng khi tách lại.
- Khách: hai tab Đài Loan, Châu Âu; bản đồ châu Âu, lọc theo nước, trang đơn `/hai-ben/chau-au/don/SỐ`, trợ lý trả lời theo ghi chú của đơn.
- Cán bộ: đơn, khách, nhật ký của hai bên tách riêng; mục Đơn hàng có ghi chú gửi cộng tác viên và nút soạn tin; mục Quy trình đóng phí phải bấm Tôi đã đọc.
- Nạp đơn (yêu cầu tối 26/12/2026): mục **Nạp đơn** nhận ảnh, PDF, Word, Excel bằng cách kéo thả, chọn tệp, dán ảnh hoặc dán chữ; khung Trợ lý AI cũng đính kèm được. Nhóm Zalo riêng của bên Châu Âu: quét chữ và tải ảnh, tệp trong nhóm về đọc. Trợ lý tách từng đơn, xếp nước, ngành, số lượng, độ tuổi, lương, giấy tờ hồ sơ; đơn nào cũng chờ người duyệt. Đơn có mục **Giấy tờ hồ sơ yêu cầu**, hiện cho khách, cộng tác viên và trợ lý dùng để trả lời.
  Đã thử với tệp mẫu tự làm và Zalo giả. Chưa thử: ảnh, tệp trong nhóm Zalo thật; thời gian đọc ảnh trên Mi 9T Pro; iPhone.
  Từ 01/01/2027 web hai tab đọc được bảng nhiều cột, mỗi hàng một đơn, nằm trong **ảnh**, và tệp `.xls` cũ. Web chính thì chưa: dùng PDF, Word hoặc `.xlsx`.
- Lúc mới lên chưa có đơn châu Âu nào. Mọi tài khoản đang có đều thuộc bên Đài Loan; Super Admin chọn bên cho cán bộ châu Âu và chọn một Quản lý web ở mục Tài khoản của web hai tab.
- Quay về bản cũ sau khi đã có cán bộ châu Âu: bản cũ không biết hai bên nên các tài khoản đó sẽ thấy đơn Đài Loan. Khóa các tài khoản đó trước khi quay về.
- Lần lên web đầu tiên điện thoại phải tải thêm thư viện đọc ảnh, PDF (khoảng 70 MB trên đĩa), nên chờ lâu hơn thường lệ. Đẩy nhánh thử trước để mục "Thử điện thoại Android" chạy.
- (Khách hỏi gì có bên Châu Âu từ 01/01/2027, xem mục Số liệu, tự cải tiến.) Chưa có: thông báo đẩy về điện thoại khi có quy trình phí mới. Tên cán bộ phụ trách vẫn hiện trên trang khách như bên Đài Loan, nên người bên kia mở trang khách vẫn đọc được tên đó.

## Trang quản trị mới (tối 26/12/2026)
Chủ dự án yêu cầu 23:24 ngày 26/12/2026: phần nạp đơn qua nhóm Zalo, nạp đơn bằng tệp, mở đơn để sửa bố trí chưa khoa học, khó dùng; làm lại cho dễ lấy đơn, đăng đơn, sửa đơn, quản lý nguồn đơn, cán bộ phụ trách, phí. Đã làm cho cả hai bên:
- Menu chia ba nhóm; trên điện thoại có thanh dưới Tổng quan, Lấy đơn, Đơn hàng, Khách hàng, Thêm. Mục Nhóm Zalo gộp vào **Nguồn đơn**, địa chỉ cũ `#groups` vẫn mở được.
- **Lấy đơn**: một trang ba tab Nhóm Zalo, Ảnh tệp, Dán tin; đơn chờ duyệt nằm ngay dưới, nút Duyệt lần lượt mở từng đơn, đăng xong tự sang đơn kế. Bên Đài Loan nay cũng nạp được ảnh, PDF, Word, Excel.
- **Đơn hàng**: mỗi đơn một dòng, có nguồn, người đăng, cán bộ phụ trách, phí; bấm vào là sửa nhanh. Chọn nhiều đơn để giao cán bộ, ghi phí, đăng, lưu trữ. Dòng "Cần bổ sung" lọc đơn chưa giao ai, chưa ghi phí, chưa rõ đơn vị tuyển, nghi trùng, thiếu thông tin.
- **Sửa đơn**: cả màn hình thay cho hộp thoại; thẻ Quản lý đơn trên cùng, tin gốc và ảnh gốc bên cạnh, so với đơn giống, hỏi khi chưa lưu.
- Phí tách hai ô: phí nội bộ (khách không thấy) và phí báo cho khách. Mã phí cũ dạng "49 + pp" tự chuyển sang ô nội bộ khi web đọc lại tin.
- Đã thử bằng trình duyệt ở khổ 390 và 1280 với Zalo giả, đủ vai trò. Chưa thử: điện thoại thật, nhóm Zalo thật.

## Đọc đơn đúng ô, xem như khách, đơn trùng 95% (27/12/2026)
Chủ dự án yêu cầu sáng 27/12/2026: đọc tin và tệp vào các ô còn sai, gửi 19 ảnh đơn thật để dạy; hiện tệp gốc; xem đơn như khách xem trước khi đăng; nhiều nghề giữ một đơn; hướng dẫn cán bộ quét Zalo và gọi hộp đồng bộ nhanh hơn; đơn trùng từ 95% phải so sánh và chờ duyệt. Đã làm cho cả hai web:
- **Đọc đơn:** bộ đọc ảnh nhận bảng, chữ hai cột, sửa chữ đọc nhầm; Word có ô gộp, PDF có bảng. 14 ảnh đơn châu Âu thật đọc ra đủ nước, nghề, số lượng, lương; 96 đơn Đài Loan đang có đã được đọc lại để so trước khi đưa lên. Đơn quét từ nhóm Zalo bên Đài Loan được web tự đọc lại, ô người đã sửa thì giữ. Đơn nạp từ tệp và đơn bên Châu Âu thì mở đơn, bấm **Đọc lại từ tệp gốc**, xem rồi Lưu.
- **Như khách xem:** trong màn hình sửa đơn, xem cả trang đơn và thẻ trong danh sách, bấm dòng nào thì tới ô đó, gõ là khung đổi theo. Trên điện thoại nút là "Xem trước và đăng".
- **Tệp gốc:** Word, Excel, PDF, ảnh xem ngay trong trang quản trị, không cần tải về.
- **Đơn trùng từ 95%:** không tự đăng, nằm ở mục so đơn trùng (Lấy đơn, Tổng quan), hiện hai đơn cạnh nhau, ở nguồn nào, ai đăng; cán bộ chọn giữ đơn cũ và bỏ đơn trùng, sửa rồi đăng, hoặc vẫn đăng đơn này.
- **Zalo:** hướng dẫn từng bước ở Lấy đơn, Nguồn đơn, Kết nối Zalo; bấm Quét là gọi hộp đồng bộ ngay, im 10 giây thì gọi lại, có nút Gọi lại ngay. Hộp này của Zalo chỉ hiện trên điện thoại, không hiện trên Zalo máy tính.
- Đã thử bằng trình duyệt khổ 390, 1280, 1680 và Zalo giả. Chưa thử: Zalo thật, điện thoại thật, tốc độ đọc ảnh trên Mi 9T Pro. Chữ trong ảnh chụp mờ, nghiêng vẫn có thể đọc nhầm số, nên luôn so với tệp gốc trước khi đăng.

## Khách tab Châu Âu xem cả chữ và ảnh, PDF của đơn (27/12/2026)
Chủ dự án yêu cầu 07:24 ngày 27/12/2026: "hiện cả thông tin đơn hàng text và file ảnh thông tin đơn hàng trên web Châu Âu cho khách hàng xem... Có hiệu ứng chuyển để xem file ảnh, pdf". Lúc đó chỉ làm ở tab Châu Âu; từ chiều cùng ngày đơn Đài Loan ở cả hai web cũng có, xem mục Lấy đơn từ nhóm Zalo làm lại.
- **Khách, điện thoại:** đầu trang đơn có hai nút Thông tin, Ảnh đơn hàng; bấm hoặc vuốt ngang là chuyển. Thẻ đơn ngoài danh sách có ảnh nhỏ, bấm là vào thẳng phần ảnh. Bấm ảnh thì xem toàn màn hình: vuốt sang trang, chụm hai ngón hay chạm hai lần để phóng to, vuốt xuống để đóng, lưu ảnh về máy. **Máy tính:** chữ bên trái, ảnh bên phải, thấy cùng lúc.
- Phần chữ gọn lại: ô nào tin chưa nêu thì gom vào một dòng "Đang cập nhật" ở cuối.
- **Cán bộ:** mở đơn, cột Tin gốc, ảnh: mỗi tệp ghi rõ khách có đang xem được không, có nút Cho khách xem, Ẩn với khách, Bỏ khỏi đơn, và nút Đính kèm ảnh, PDF cho đơn nhập tay. Khung Như khách xem hiện đúng cả phần ảnh.
- Tệp có phí, tiền cọc, hoa hồng, số điện thoại lạ, tên công ty khác, chữ mờ, hoặc chứa nhiều đơn thì web giữ lại, chờ cán bộ xem. Web không nhận ra logo. Word, Excel thì khách không xem được, phải lưu thành PDF.
- Đơn đang đăng từ trước: sau khi lên bản mới, web tự làm ảnh lần lượt, phải đọc lại chữ trong từng tệp nên trên Mi 9T Pro có thể mất vài phút mỗi tệp.
- Sửa kèm: bảng có cột số thứ tự (đơn Slovakia) trước đây đọc ra tên "4 Nội dung công việc"; nay đọc đúng, đơn cũ phải mở ra bấm Đọc lại từ tệp gốc.
- Đã thử bằng trình duyệt khổ 320, 390, 768, 1366, 1500 với ảnh đơn thật. Chưa thử: điện thoại thật, iPhone.

## Đã tuyển xong và đơn nước khác, bên Châu Âu (27/12/2026)
Chủ dự án yêu cầu 08:43 ngày 27/12/2026: "bổ sung thêm phần đơn đã tuyển xong để cán bộ có thể loại đơn đó trên website. Mở rộng để đăng đơn hàng Châu Âu và các nước khác. nhưng bản đồ chọn trên web vẫn chỉ để châu âu". Chỉ làm ở bên Châu Âu của web hai tab; web chính và bên Đài Loan giữ nguyên, trừ trang quản trị trên điện thoại: nút của từng đơn nay nằm hàng dưới để tên đơn đủ chỗ.
- **Đã tuyển xong:** nút Tuyển xong ở từng dòng đơn, trong màn hình sửa đơn, và khi chọn nhiều đơn. Đơn rời web khách ngay, nằm ở mục Đã tuyển xong, ghi ai gỡ, lúc nào. Khách mở link cũ thì được báo đơn đã đủ người và thấy các đơn đang tuyển. Nhân viên tuyển dụng gỡ được đơn mình phụ trách (chủ dự án chọn 08:47 cùng ngày); quản lý, biên tập gỡ và đăng lại được mọi đơn.
- **Nước khác:** chọn trong danh sách 40 nước châu Âu, 24 nước khác, hoặc tự gõ tên nước. Loại tiền đổi theo nước (yên, won, đô la Úc...). Web đọc được tin và tệp tuyển đi các nước này, vẫn vào Chờ duyệt; tin Đài Loan trong nhóm bên Châu Âu vẫn bỏ qua.
- **Khách:** bản đồ vẫn chỉ có châu Âu; dưới bản đồ có mục Nước khác khi có đơn. Khi đó tên tab là "Châu Âu, nước khác".
- Đã thử bằng trình duyệt khổ 320, 390, 1366 và tin tự đặt. Chưa thử: điện thoại thật, tin tuyển nước khác thật.

## Lấy đơn từ nhóm Zalo làm lại, một đơn nhiều ảnh (chiều 27/12/2026)
Chủ dự án yêu cầu 12:34 ngày 27/12/2026: phần thoát, đăng nhập Zalo mới và đồng bộ để lấy đơn "vẫn phức tạp và khó quản lý"; thiết kế lại cho đơn giản, quản lý được nguồn đơn, so được đơn trùng, một đơn thêm được nhiều ảnh. 12:35: ảnh "Khách cũng xem được". Làm cho **cả hai web**.
- **Vì sao trước đây rắc rối:** tự quét tắt sẵn nên phải bấm Quét rồi chờ hộp đồng bộ trên điện thoại; đổi nick thì mã nhóm đổi, web coi như nhóm lạ, phải thêm lại; Zalo, nhóm, quét nằm ở ba trang.
- **Nay:** trang Lấy đơn có đủ. Khung Zalo: đèn xanh, đỏ, tên nick và 3 số cuối, nút Đổi Zalo, Thoát, danh sách nick đã dùng để đổi qua lại không phải quét mã. Đổi nick thì nick cũ chạy tới khi nick mới vào xong; nhóm, đơn, cán bộ phụ trách giữ nguyên. Nhóm nào nick mới không có thì hiện đỏ, kèm việc cần làm.
- **Tự lấy đơn** mặc định bật: nhóm có tin mới thì chừng 20 giây sau web tự đọc, mỗi giờ vét lại một lượt. Đang bật cả Tự động đăng thì đơn chữ đủ thông tin, không trùng, lên web ngay không chờ ai. Đơn từ ảnh và đơn trùng từ 95% luôn chờ duyệt.
- **Ảnh trong nhóm bên Đài Loan** nay tự tải về đọc như bên Châu Âu: ảnh gửi kèm tin chữ vào đúng đơn đó, ảnh tờ đơn ra đơn riêng.
- **Đơn trùng:** từng cặp cạnh nhau, có nguồn, người đăng, ngày, người phụ trách, ảnh, và chỉ các chỗ khác nhau.
- **Một đơn nhiều ảnh** (tối đa 20): chọn nhiều ảnh một lần, kéo thả, dán; mỗi ảnh ghi khách có thấy không. Khách xem được ở web chính, tab Đài Loan và tab Châu Âu. Ảnh có phí, số lạ, tên công ty khác, mã đơn, hoặc không có chữ thì giữ lại chờ bấm Cho khách xem; danh sách đơn ghi rõ đơn nào còn ảnh chờ.
- Sửa kèm: ảnh bảng rõ nét có tựa đề phía trên trước đây đọc ra rỗng, nay đọc đủ; hai đơn khác số lượng, tuổi hay hạn không còn ghi giống 100%.
- Đã thử bằng trình duyệt khổ 320, 390, 1366 với Zalo giả, cả hai web. **Chưa thử:** Zalo thật, đổi giữa hai nick thật (mã chung của nhóm lấy từ Zalo chưa thấy ngoài thực tế), ảnh trong nhóm thật, tốc độ trên Mi 9T Pro.
- Quay về bản trước: `node scripts/dong-bo.js quay-ve ban-luu-2026-12-27-6`.

## Đăng nhập Zalo mới từ điện thoại (chiều 27/12/2026)
Chủ dự án báo 14:02 ngày 27/12/2026: thoát Zalo cũ rồi không đăng nhập được Zalo mới trên điện thoại; 14:11 yêu cầu "giảm bớt các yêu cầu đăng nhập phức tạp". Từ lúc đó cả hai web không nối Zalo nào.
- **Nguyên nhân:** hướng dẫn cũ bảo lưu ảnh mã QR rồi chọn ảnh có sẵn trong Zalo. Zalo từ chối cách này: "QR đăng nhập trên máy tính cần được quét trực tiếp bằng camera điện thoại. (18020)". Đăng nhập trong app Zalo cũng không tự nối sang web.
- **Đã sửa, cả hai web:** bỏ nút lưu ảnh. Khung Zalo trên điện thoại hiện địa chỉ `/ma` và 6 số; mở trên máy tính hay điện thoại khác, nhập số là có mã QR lớn để quét, máy đó không cần đăng nhập. Mã hết hạn thì tự đổi. Thoát vẫn nhớ nick, vào lại chỉ bấm "Dùng nick này"; nhớ tối đa 5 nick.
- Chưa làm được: nick Zalo có "thiết bị tin cậy" thì Zalo đòi quét thêm mã thứ hai, `zca-js` 2.4.0 không có bước này. Web báo rõ và mời dùng nick khác.
- Đã thử bằng trình duyệt khổ 320, 360, 390, 1366 với Zalo giả, cả hai web. **Chưa thử:** quét bằng Zalo thật, điện thoại thật.

## Nối Zalo chỉ bằng một điện thoại (chiều 27/12/2026)
Chủ dự án yêu cầu 14:46 ngày 27/12/2026: "Tìm mọi cách để Tôi kết nối zalo vào tài khoản quản lý trên web và app này ở trên chính điện thoại của tôi mà không phải nhờ máy khác". Làm cho cả hai web.
- **Cách làm:** Lấy đơn → khung Zalo → Nối Zalo → **Chỉ dùng điện thoại này**. Năm bước: cài Firefox và tiện ích Cookie-Editor, bật trang cho máy tính, vào `chat.zalo.me` đăng nhập bằng mật khẩu, bấm Export dạng JSON, quay lại bấm Dán và nối Zalo. Mỗi nick làm một lần. Web nhớ đang làm dở trong 2 giờ, phòng khi máy tắt app giữa chừng. Chỉ có trên Android; iPhone không gắn được tiện ích này nên vẫn phải quét mã bằng máy thứ hai.
- **Đã tra và loại:** nút "Gửi yêu cầu đăng nhập" (Zalo đã bỏ); bot chính thức của Zalo (trong nhóm chỉ thấy tin nhắc tên bot); nhập mật khẩu Zalo ngay trên web này (Zalo bắt giải câu đố trên trang của họ, và web phải cầm mật khẩu); mở thẳng mã QR trong app hay mượn nút đăng nhập qua app của trang Zalo khác (đi vòng lớp bảo vệ của Zalo, dễ mất nick).
- Không nối được nick nào thì vẫn lấy đơn bằng tab Dán tin và Ảnh, tệp.
- Đã thử bằng trình duyệt khổ 320, 390, 1366 với Zalo giả, cả hai web. **Chưa thử:** Zalo thật, Firefox trên điện thoại thật. Zalo từ chối phiên thì nghi trước tiên mã máy (`imei` trong `pasted.js`): web tự tạo mã mới, còn trình duyệt đã đăng nhập có mã riêng `z_uuid` mà Cookie-Editor không xuất ra.

Từ khoảng 16:18 đến 16:39 ngày 27/12/2026 đã có một nick nối được vào web thật và tự nối lại sau khi web đổi bản; chưa rõ chủ dự án nối bằng cách nào.

**Kết quả trên máy thật, 16:15 ngày 27/12/2026: Zalo từ chối.** Nhập đúng số và mật khẩu, Zalo báo "Vì lý do bảo mật, vui lòng đăng nhập bằng QR Code". Câu này do máy chủ Zalo trả về, không có trong mã trang của Zalo, nên sửa web không đổi được. Chưa rõ nick khác có bị vậy không. Cách này nay nằm ở mục "Cách khác", kèm lời báo trước.

## Chia sẻ tin, ảnh từ Zalo sang app quản trị (chiều tối 27/12/2026)
Chủ dự án yêu cầu 16:17 ngày 27/12/2026: phải tìm cách khác làm trực tiếp trên điện thoại đang cài app. Chưa tìm được cách đăng nhập nào khác mà Zalo cho phép trên cùng một máy, nên làm cách **không cần đăng nhập Zalo vào web**. Có ở cả hai web.
- **Cách dùng, Android:** trong Zalo nhấn giữ tin hoặc ảnh → Chuyển tiếp → App khác → TW Quản lý (web hai tab: QL Đài Âu). App mở mục **Vừa nhận**, xem lại rồi bấm Lấy đơn; đơn vào Chờ duyệt. Chia sẻ nhiều lần thì gom lại. Có nút Đính ảnh vào đơn đang có. Chưa đăng nhập quản trị thì đồ vẫn được giữ, đăng nhập xong là thấy; để quá 24 giờ thì xóa.
- **App đã cài từ trước** chỉ nhận được tin chữ cho tới khi Chrome tự cập nhật khai báo; muốn nhận ảnh ngay thì gỡ app quản trị ra cài lại một lần.
- **iPhone** không nhận chia sẻ vào app web: sao chép tin rồi dùng Dán tin, lưu ảnh rồi dùng Ảnh, tệp.
- Cách này không tự lấy đơn. Muốn web tự lấy thì vẫn phải quét mã QR một lần từ màn hình khác; máy tính của chủ dự án hoặc chính điện thoại Mi 9T Pro đang giữ web (mở Chrome, vào `/ma`) đều làm được. Đừng xóa hết ứng dụng đang chạy trên máy đó; web tắt thì mở Termux.
- Đã thử bằng trình duyệt khổ 320, 390, cả hai web, gửi đúng kiểu Android gửi. **Chưa thử:** bảng chia sẻ của Zalo thật trên điện thoại thật, mở Chrome trên Mi 9T Pro khi đang giữ web.

## Nhiều nick Zalo cùng quét đơn (31/12/2026)
Chủ dự án yêu cầu 18:02 ngày 27/12/2026: "cho nhiều tài khoản zalo đăng nhập để quét nhiều nhóm zalo group để lấy thêm đơn hàng", admin thêm, khóa, loại bỏ được tài khoản Zalo, phần quản lý tài khoản giống nhau ở hai web, Super Admin quản lý được hai bên. 18:06 chọn cách thêm nick: 6 số, trang `/ma`, quét bằng camera. Làm cho **cả hai web**.
- **Lấy đơn → khung Tài khoản Zalo:** danh sách nick, mỗi nick ghi đang chạy hay vướng gì, đọc mấy nhóm, tin gần nhất. Bấm **Thêm nick Zalo** là ra 6 số ngay. Nick mới vào không đụng tới nick đang chạy. Tối đa 10 nick, Claude chọn con số này.
- **Khóa:** web ngừng đọc qua nick đó, mở lại khỏi quét mã. **Loại bỏ:** xóa phiên, muốn dùng lại phải quét mã. Đơn và nhóm luôn còn.
- Một danh sách dùng chung hai web, làm ở web nào cũng được. Nhóm thì mỗi web tự chọn.
- Hai nick cùng ở một nhóm: một nick đọc, đơn không bị lặp; nick đó rớt thì nick kia đọc thay.
- **Super Admin** bấm Sang quản trị web kia, hoặc nút trong trang Tài khoản, là vào thẳng, không đăng nhập lại. Tài khoản cán bộ của hai web vẫn riêng.
- Chỉ Super Admin thêm, khóa, loại bỏ nick. Vai trò Quản lý chỉ xem; chủ dự án muốn mở thêm thì đổi quyền `zalo.connect`.
- Nick đang nối và các nick đã nhớ ở bản trước tự chuyển sang danh sách mới; nick đã nhớ thì ở trạng thái khóa, bấm Mở lại.
- Đã thử bằng trình duyệt khổ 320, 390, 1366 với Zalo giả, cả hai web. **Chưa thử:** hai nick Zalo thật chạy cùng lúc; đổi nick trong app Zalo trên điện thoại có làm web mất nick trước không; nhiều nick cùng một mạng có bị Zalo để ý không; sức máy Mi 9T Pro khi giữ nhiều nick.
- Quay về bản trước: `node scripts/dong-bo.js quay-ve ban-luu-2026-12-31`. Bản đó chỉ giữ một nick (nick đang chạy đầu danh sách).

## Chỉ giữ hai Super Admin ở web hai tab (31/12/2026)
Chủ dự án yêu cầu 18:43, 18:49 và 18:50 ngày 31/12/2026: chỉ hai tài khoản do chủ dự án nêu là Super Admin, các tài khoản còn lại hạ xuống cán bộ bên Đài Loan, nhờ Claude tự sửa.
- `server/role-request.js` làm một lần trên máy đang giữ web, chỉ ở web hai tab: hạ một tài khoản ngay; tài khoản còn lại chờ tới khi một trong hai Super Admin được giữ đăng nhập được, để không ai bị khóa ngoài. Quá 14 ngày thì thôi. Không có tên hay số điện thoại trong mã. Xong việc thì xóa tệp này và ca thử của nó.
- Claude hiểu "cán bộ" là Nhân viên tuyển dụng. Đổi lại ở mục Tài khoản lúc nào cũng được, có ghi nhật ký.
- Sửa kèm, cả hai web dùng chung mã: hạ một Super Admin xuống vai trò khác trong trang Tài khoản trước đây bị từ chối vì không có ô chọn bên làm việc; nay đổi vai trò là hiện ô đó.
- Không nhìn được từ xa là đã hạ xong chưa: chủ dự án xem trong mục Tài khoản. Tài khoản web chính là danh sách riêng, chưa đụng tới.

## Khóa nguồn đơn theo cán bộ, web hai tab (31/12/2026)
Lần 1 trong loạt nâng cấp web hai tab. Chủ dự án duyệt 18:28 ngày 31/12/2026: "Mỗi cán bộ chỉ xem nhóm Zalo, người gửi, tin gốc, tệp gốc của đơn mình"; đơn trùng với người khác chỉ báo có khả năng trùng; đơn chưa giao ai chỉ Super Admin và quản lý được cấp quyền xem nguồn; khách vẫn thấy tên cán bộ và nhà máy. **Lên web với khóa để tắt**; chỉ bật khi đã giao người cho các đơn chưa ai phụ trách và chủ dự án đồng ý. Các lần sau phải hỏi lại, xem `AGENTS.md`.
- **Có tác dụng ngay, không chờ bật khóa:** nhân viên, biên tập không tự nhận đơn của người khác hay đơn chưa giao, không gỡ tệp gốc của đơn người khác. Nhân viên không sửa được đơn chờ duyệt đã có người phụ trách.
- **Khung Khóa nguồn đơn** (làm lại theo yêu cầu 21:07 ngày 31/12/2026, để admin vào là thấy): nằm đầu trang Tổng quan của cả hai bên và đầu trang Cài đặt, chỉ Super Admin thấy. Đang tắt thì nền vàng, nút Bật khóa lớn; đang bật thì nền xanh, nút Tắt khóa. Bấm xong ở lại đúng trang đang xem.
- **Chỉ khi bật khóa** (nút Bật khóa ở đầu trang Tổng quan): đơn của người khác hiện "Thuộc cán bộ khác", đơn chưa có chủ hiện "Chưa giao cho ai"; phần tuyển dụng như khách thấy, kèm mã đơn. Tìm, lọc, đếm, Excel, trợ lý, nhật ký cũng bị che theo. Phí nội bộ và ghi chú nội bộ của đơn người khác cũng ẩn (Claude chọn).
- **Giao người phụ trách** (menu Quản trị, chỉ Super Admin): danh sách đơn và nhóm Zalo chưa có chủ, chọn nhiều rồi giao một lần. Giao nhóm thì đơn của nhóm chưa giao riêng cũng thuộc người đó, trang khách không đổi.
- **Tài khoản:** hai ô mới là Xem nguồn đơn của mọi cán bộ, và Xem tên, số điện thoại khách của mọi cán bộ. Đổi vai trò thì hai ô này tự tắt.
- **Nhật ký:** ghi ai mở nguồn đơn nào, mở hay tải tệp gốc nào, ai bị từ chối.
- Super Admin luôn thấy hết, nên khi mọi tài khoản đều là Super Admin thì khóa không che ai.
- Người tự nhập hay tải đơn lên mà đơn chưa giao ai thì đơn đó tính là của họ. Quản lý chưa được cấp Xem nguồn thì khi bật khóa không thêm, nối lại nhóm Zalo và không quyết định đơn trùng giữa hai cán bộ khác.
- Web chính giữ nguyên: không có khóa, không có mục Giao người phụ trách.
- Đã thử: `tests/khoa-nguon.test.js` với ba cán bộ, đủ hai bên, và trình duyệt khổ 390, 1366. **Chưa thử:** dữ liệu và tài khoản thật, vì phiên trên mây không đăng nhập được web thật.
- Có vướng: tắt công tắc khóa là trở lại như trước.

## Tài khoản, quyền riêng, nhật ký, web hai tab (31/12/2026)
Lần 2 trong loạt nâng cấp web hai tab. Chủ dự án duyệt 21:27 ngày 31/12/2026, đủ năm việc dưới đây. Web chính, đơn hàng, khách, kết nối Zalo không đổi; tài khoản đang có giữ đúng quyền cũ (`tests/quyen-cu.json` là bảng quyền trước khi nâng cấp, có ca thử so lại).
- **Quyền riêng từng người:** Tài khoản → Quyền: bật, tắt từng việc. Bấm Xem trước là thấy người đó được thêm gì, mất gì, xem được gì, làm được gì; bấm Lưu mới có tác dụng, và có ngay cả khi người đó đang mở web. Quản lý tài khoản, khóa nguồn đơn, nick Zalo, sao lưu, máy chạy web, duyệt đề xuất thì không cấp riêng được.
- **Hai vai trò mới:** Quản trị web (đổi Cài đặt, xem Khách hỏi gì; không thấy đơn, khách, tài khoản, nguồn đơn) và Cán bộ chăm sóc (chỉ khách được giao). Năm vai trò cũ giữ nguyên.
- **Nhập từ Excel:** Tài khoản → Nhập từ Excel, có tệp mẫu. Web cho xem lại từng dòng, dòng sai ghi rõ vì sao. Không tạo Super Admin bằng tệp, không ghi mật khẩu trong tệp.
- **Link đặt mật khẩu:** dùng một lần, sống 72 giờ, tạo link mới thì link cũ hết tác dụng. Web chỉ hiện link một lần để cán bộ quản lý tự gửi, web không tự gửi đi đâu. Người quên mật khẩu cũng dùng được link này.
- **Nhật ký** ghi thêm đăng nhập sai (không ghi số người lạ gõ), đăng xuất, đổi quyền trước và sau.
- **Máy lạ:** máy đầu tiên của mỗi người thì web tự nhớ, từ máy thứ hai chưa gặp thì báo Super Admin ở Tổng quan và trang Tài khoản. Bấm Đúng người là nhớ máy đó; Không phải thì khóa tài khoản đó, nếu là của chính mình thì thoát mọi máy khác. Chỉ thấy khi mở trang quản trị, chưa có thông báo đẩy. Trình duyệt ẩn danh hay xóa dữ liệu trình duyệt thì tính là máy mới.
- **Mã 6 số khi đăng nhập:** chỉ Super Admin, tắt sẵn, tự bật ở Tài khoản của tôi, cần một ứng dụng xác thực miễn phí trên điện thoại. Bật xong có 10 mã dự phòng. Mất điện thoại và hết mã: Super Admin khác tắt giúp ở trang Tài khoản, hoặc dùng `CUU-HO.bat` hay `scripts/quan-tri.js` đặt lại mật khẩu trên máy giữ web. Đang bật mã thì từ web chính sang phải đăng nhập lại.
- Chưa chia phòng ban, vì chưa có danh sách phòng của công ty.
- Đã thử: `tests/tai-khoan.test.js`, và trình duyệt khổ 320, 390, 1366. **Chưa thử:** tài khoản thật, ứng dụng xác thực thật, điện thoại thật, tệp Excel thật của công ty.

## Yêu cầu phối hợp giữa các cán bộ, web hai tab (31/12/2026)
Lần 3 trong loạt nâng cấp web hai tab. Chủ dự án chọn trên thẻ lúc 22:24 ngày 31/12/2026 bản **"Chỉ hỏi và trả lời"**: bỏ phần chia sẻ nguồn có hạn và mã nguồn. Web chính, đơn, khách, kết nối Zalo không đổi.
- **Chỉ có tác dụng khi Khóa nguồn đơn đang bật.** Khóa tắt thì cán bộ cùng bên đã xem được nguồn của nhau nên không có nút hỏi; câu đang chờ từ trước vẫn trả lời được.
- **Hỏi:** nút Yêu cầu phối hợp ở đầu đơn của người khác và ở cảnh báo có khả năng trùng (câu hỏi được gợi ý sẵn). Đánh dấu được Cần trả lời gấp. Mỗi người một câu đang chờ cho mỗi đơn, tối đa 30 câu đang chờ (Claude chọn con số này); bỏ được câu của mình.
- **Câu hỏi tới ai:** người phụ trách đơn; đơn chưa có người phụ trách, hoặc người đó đã nghỉ, thì tới Super Admin. Đơn giao sang người khác thì câu đang chờ sang theo. Chỉ hỏi trong cùng một bên.
- **Người nhận:** Trả lời, Chuyển quản lý (kèm lời nhắn riêng cho quản lý, chỉ chuyển một lần), hoặc Từ chối phải ghi lý do. Người hỏi chỉ thấy chữ người nhận viết, không xem thêm được nguồn đơn.
- **Tổng quan:** mục Yêu cầu phối hợp có Chờ tôi trả lời và Tôi đã hỏi; có việc thì nằm trên bảng số liệu, con số hiện cạnh mục Tổng quan. Câu đã xong còn xem lại được 30 ngày.
- Chỉ báo trong trang quản trị, mỗi phút xem một lần khi đang mở. Chưa báo về điện thoại.
- Đã thử: `tests/phoi-hop.test.js` đủ hai bên, và trình duyệt khổ 320, 390, 1366. **Chưa thử:** tài khoản và đơn thật, điện thoại thật.

## Zalo theo từng cán bộ, web hai tab (31/12/2026)
Lần 4 trong loạt nâng cấp web hai tab. Chủ dự án chọn trên thẻ lúc 22:53 ngày 31/12/2026 bản **"Làm đủ"**. Màn hình web chính, đơn, khách, nick đang nối không đổi, không phải quét lại mã nào.
- **Ai giữ nick nào:** Lấy đơn → Tài khoản Zalo, dưới mỗi nick có Chọn cán bộ (chỉ Super Admin). Nick đó đang đọc nhóm chưa ai phụ trách thì web hỏi có giao luôn các nhóm đó cho người này không; không bấm thì không giao.
- **Cán bộ tự nối nick:** Tài khoản → Quyền → Tự nối nick Zalo. Lúc đầu tắt với mọi người; từ chiều 01/01/2027 bật sẵn cho Nhân viên tuyển dụng, xem mục Nhân viên tuyển dụng tự nối Zalo. Người đó vào Lấy đơn, bấm Nối nick của tôi, làm như cũ: 6 số, trang `/hai-ben/ma` ở màn hình khác, quét bằng camera. Mỗi người một nick, chỉ thấy và quản lý nick của mình.
- **Tự thêm nhóm:** chỉ các nhóm nick của mình đang ở trong, và đơn của nhóm thuộc về mình. Tạm dừng, lấy trở lại được; gỡ nhóm, đổi người phụ trách là việc của quản lý. Nhóm đã có trong web thì phải nhờ Super Admin giao, để không ai tự nhận đơn cũ của nhóm.
- **Hai người cùng một nhóm:** một nick đọc, ra một đơn, người thêm trước phụ trách. Người sau được báo đã có cán bộ khác, không nói ai. Super Admin thấy cả hai.
- **Cán bộ nghỉ việc:** bấm Khóa ở Tài khoản thì web cho xem người đó đang giữ mấy nick, nhóm, đơn. Khóa xong, nick khóa theo (cả hai web ngừng đọc qua nick đó), nhóm và đơn vào mục Giao người phụ trách, kèm tên người trước. Không xóa gì. Mở lại tài khoản không tự mở nick.
- Đơn từ nhóm cán bộ tự thêm theo công tắc Tự động đăng như mọi nhóm khác: đang bật thì đơn chữ đủ thông tin, không trùng sẽ lên web ngay.
- Khóa nguồn đơn đang tắt thì cán bộ cùng bên vẫn thấy tên nhóm của nhau như trước; bật khóa thì mới ẩn.
- Tối đa 10 nick cho cả hai web, tính cả nick cán bộ tự nối.
- Đã thử: `tests/nick-can-bo.test.js` đủ hai bên với Zalo giả, và trình duyệt khổ 320, 390, 1366. **Chưa thử:** nick Zalo thật, tài khoản thật, điện thoại thật; máy Mi 9T Pro giữ được bao nhiêu nick; Zalo có để ý nhiều nick chung một mạng không. Nên nối một nick phụ, theo dõi vài ngày rồi mới cấp quyền cho nhiều người.
- Có vướng: tắt quyền Tự nối nick Zalo là người đó không thêm được gì nữa, nick và nhóm đã có vẫn chạy cho Super Admin quản lý.

## Đơn đủ thông tin, bảng phí, đọc ảnh bảng và Excel cũ, web hai tab (01/01/2027)
Lần 5 trong loạt nâng cấp web hai tab. Chủ dự án chọn trên thẻ lúc 23:52 ngày 31/12/2026: **"Chỉ phần bổ sung"**. Phần gốc của lần 5 (12 trạng thái đơn, ai xác minh, ngày xác minh, danh sách công ty, đầu mối) **chưa duyệt, chưa làm**. Web chính, trang khách, nick Zalo, Khóa nguồn đơn không đổi.
- **Đủ mấy trên 7:** mỗi đơn ghi "Đủ 5/7, còn thiếu: phí, hạn nộp/lịch thi". Bảy thông tin: nước, nghề, lương, phí, tuổi, sức khỏe, hạn nộp hoặc lịch thi. Đơn thiếu vẫn đăng được. Trang Đơn hàng có hàng lọc "7 thông tin"; mở đơn thì bấm vào mục thiếu là tới ô đó; Tổng quan có bảng đếm, bấm là ra danh sách đơn thiếu. Người được xem mọi đơn thấy thêm bảng theo từng cán bộ.
- **Ô Sức khỏe:** web tự gom từ tin (thị lực, mù màu, viêm gan B, hình xăm...). Đơn đã có được điền một lần khi lên bản này, có ghi nhật ký. Trợ lý dùng để trả lời; trang khách chưa có dòng riêng.
- **Bảng phí:** Cài đặt → Bảng phí báo cho khách (chỉ người giữ Cài đặt). Đang **trống**, chờ chủ dự án đưa số. Có số rồi: Đơn hàng → chọn nhiều đơn → Điền theo bảng phí, xem trước, bấm Điền. Chỉ điền ô đang trống.
- **Đọc thêm được:** ảnh chụp bảng nhiều đơn không kẻ ô, tệp Excel cũ `.xls`. Đơn vẫn vào Chờ duyệt.
- **Đo:** 41 đơn mẫu tự đặt (23 tin chữ, 10 hàng trong hai tệp `.xls`, 8 hàng trong hai ảnh chụp bảng), 11 ô mỗi đơn: trước đúng 54%, sau đúng 99,8%. Tin chữ trước đây đã đọc gần đúng hết; phần tăng là nhờ 18 đơn trong bảng, trước đây không đọc ra đơn nào. Mẫu tự đặt, ảnh sạch, nên ngoài thực tế sẽ thấp hơn.
- Sửa kèm: đơn Síp ghi "ĐƠN HÀNG SÍP" trước đây không ra tên nước. Trợ lý ở cả hai web hỏi "sức khỏe" thì trước đây trả lời nhầm là đơn nước khác.
- Đã thử: `tests/don-chuan.test.js`, bộ đọc ảnh thật với ảnh tự vẽ, trình duyệt khổ 320, 390, 1366 cả hai web. **Chưa thử:** ảnh, tệp thật của công ty dạng bảng; tốc độ đọc ảnh bảng trên Mi 9T Pro (đọc thêm một lượt nên chậm hơn ảnh thường); điện thoại thật; tài khoản thật.

## Lịch sử đơn, đơn trùng, tìm đơn bằng tin và ảnh, khớp hồ sơ, web hai tab (01/01/2027)
Lần 6 trong loạt nâng cấp web hai tab. Chủ dự án duyệt "Làm cả hai phần" lúc 00:28 ngày 01/01/2027; 00:35 yêu cầu thêm "Lao động hoặc ctv copy text chữ hoặc ảnh dán vào ô tìm kiếm hoặc trợ lý AI đơn cũng sẽ tìm ra đơn để liên hệ cán bộ phụ trách", cán bộ cũng vậy; 00:38 chọn "Làm đủ, khách dán cả ảnh". Web chính, nick Zalo không đổi.
- **Khách, cộng tác viên:** chép tin hoặc ảnh đơn ở Zalo, Facebook rồi dán vào ô tìm kiếm, hoặc bấm hình bức ảnh trong ô tìm kiếm, trong khung trợ lý. Ra đúng đơn đang tuyển, tên cán bộ phụ trách, nút Liên hệ. Tìm được cả đơn ở tab bên kia. Không chắc thì web nói "Nhiều khả năng", không có thì mời gặp cán bộ. Mỗi người 8 ảnh trong 10 phút, cả web 60 ảnh một giờ (Claude chọn hai con số này).
- **Cán bộ:** dán tin, ảnh vào ô tìm ở trang Đơn hàng, vào Trợ lý AI, hay mục mới **Tìm đơn, khớp hồ sơ**. Ra cả đơn chờ duyệt, hết hạn, kèm người phụ trách và nút Yêu cầu phối hợp. Chưa có thì bấm tạo đơn mới.
- **Khóa nguồn đơn đang bật:** cán bộ thấy tên người phụ trách đơn của người khác, kể cả phụ trách qua nhóm Zalo. Tên nhóm, người gửi, tin gốc, phí nội bộ vẫn ẩn.
- **Mở đơn, cột Tin gốc, ảnh:** thẻ Căn cứ từng ô (lấy từ câu nào, tệp nào, nên xem lại ô nào), Lịch sử đơn (ai sửa gì, xem lại đơn ở từng lần, bản đọc đầu tiên), nút So một tệp với đơn này. Ảnh đính thêm ghi số khác với đơn thì báo ngay trên đơn và ở Tổng quan, người duyệt chọn.
- **Đơn trùng:** có thêm nhãn sáu loại, ô ghi lý do, nút Đưa số liệu mới vào đơn cũ, sổ đơn trùng đã xử lý 30 ngày. Sửa đơn thành giống đơn khác cũng bị giữ lại để so.
- **Khớp hồ sơ:** thả CV hoặc điền tay, ra đơn hợp, kèm điều phải hỏi thêm. Web không lưu hồ sơ.
- **Tự chép tệp gốc về máy Windows:** phần đồng bộ chạy ngầm tự làm, 6 giờ một lần, chỉ tệp của web hai tab, để trong `data/hai-ben/tep-dai-loan`, `tep-chau-au`. Xem lần chép gần nhất ở Cài đặt → Máy đang chạy web.
- **Đo:** 23 đơn mẫu, 69 lượt dán chữ, Word, ảnh giả đều ra đúng đơn; 115 lượt dán tin đã bị sửa đi hay cắt bớt thì 114 đúng, không lượt nào nói nhầm đơn khác là đúng đơn này. 14 ảnh đơn thật, thu nhỏ và nén lại, đọc bằng bộ đọc ảnh thật: 14 đúng. Lịch sử 225 đơn nặng thêm 0,24 MB, mỗi lần sửa thêm chừng 0,3 KB.
- Đã thử: `tests/soi-don.test.js`, `tests/chep-tep.test.js`, trình duyệt khổ 320, 390, 1366 cả hai web. **Chưa thử:** điện thoại thật, iPhone; thời gian đọc một ảnh trên Mi 9T Pro (trên máy thử từ 1 đến 10 giây, máy đó sẽ lâu hơn; cán bộ thấy số giây sau mỗi lần đọc); máy Windows thật nhận tệp.
- Quay về bản trước được, lịch sử và sổ đơn trùng vẫn nằm lại trong dữ liệu.

## Tìm việc bằng câu nói, so sánh đơn, đếm lượt xem, web hai tab (01/01/2027)
Lần 7 trong loạt nâng cấp web hai tab. Chủ dự án duyệt "Làm cả hai phần" lúc 01:22 ngày 01/01/2027. Web chính, nick Zalo không đổi.
- **Khách gõ như nói:** "nữ 38 tuổi cao m52 muốn làm nông" là ra đơn, kèm các ý web đã hiểu, bấm X để bỏ từng ý. Nói bằng giọng thì hiện câu nghe được để sửa trước khi tìm. Trợ lý hiểu cùng cách.
- **Mỗi đơn** ghi đạt mấy điều kiện, chưa hợp vì sao, điều gì đơn chưa ghi. Hai nút Đăng ký tư vấn, Nhắn Zalo ngay trên thẻ. So sánh 2 đến 3 đơn. Lọc thêm chi phí, học vấn, lịch thi, ngày bay. Tin đăng quá 10 ngày thì nhắc hỏi lại cán bộ.
- **Bay nhanh** tách khỏi **Tuyển gấp**; đơn cũ được sửa một lần, có ghi nhật ký.
- **Quá 600 đơn** vẫn xem hết. **Google:** trang `/hai-ben/danh-sach`, `/hai-ben/chau-au/danh-sach` và `/hai-ben/sitemap.xml`. Chủ dự án muốn Google tìm nhanh hơn thì tự gửi địa chỉ sitemap trong Google Search Console, việc này cần tài khoản Google của công ty.
- **Lượt xem, liên hệ** (quản trị, mục Khách hàng, ai có quyền xem Khách hỏi gì): đơn nào xem nhiều, đơn nào nhiều người xem mà chưa ai liên hệ, khách hay lọc gì. Chỉ là con số, không biết ai xem.
- **Gửi Phản ánh, khiếu nại và nút Chụp tờ rơi:** chủ dự án duyệt từng chữ và cho bật lúc 07:26 ngày 01/01/2027. Đo trên web thật một ảnh giả tờ rơi: 12 giây kể cả gửi ảnh, ra đúng đơn.
- Nhãn "đã xác minh" không làm vì cần phần gốc của lần 5.
- **Đo:** 102 câu mẫu tự đặt, đúng cả 102; câu ngoài thực tế sẽ thấp hơn. Máy giả lập điện thoại yếu, mạng 4G: mở trang 0,51 giây (trước 0,50), mở lại 0,26 (trước 0,26), tìm 0,19 (trước 0,15), lọc như cũ.
- Đã thử: `tests/hieu-cau.test.js`, `tests/tim-viec.test.js`, trình duyệt khổ 320, 390, 1366 và chữ to. **Chưa thử:** điện thoại thật, iPhone, giọng nói thật, camera thật.

## Chăm sóc khách, phiếu hỗ trợ, báo về điện thoại, web hai tab (01/01/2027)
Lần 8 trong loạt nâng cấp web hai tab. Chủ dự án duyệt "Làm cả hai phần" lúc 01:32 ngày 01/01/2027. Web chính, nick Zalo, đơn hàng không đổi.
- **Việc hôm nay** (quản trị, mục Khách hàng): khách tới giờ gọi, phiếu được giao, việc đã đặt nhắc, xếp theo giờ; quản lý thấy thêm bảng từng cán bộ đang giữ mấy việc, trễ mấy việc. Tổng quan có một dòng đếm.
- **Mở một khách:** mẫu câu điền sẵn tên khách rồi chép sang Zalo, ghi kết quả, hẹn giờ, nhắc việc, mở phiếu, bình luận nội bộ. Chọn nhiều khách để giao, ghi chú, dừng một lượt.
- **Phiếu hỗ trợ:** có mã, 12 loại, ba mức độ (khẩn cấp 2 giờ, cần sớm 1 ngày, thường 2 ngày; Claude chọn), người xử lý, hạn, kết quả, lịch sử; quá hạn thì báo đỏ và báo quản lý.
- **Báo về điện thoại:** mỗi cán bộ tự bật ở Việc hôm nay hoặc Tài khoản của tôi. Khách mới, sắp trễ giờ gọi, câu hỏi phối hợp, phiếu, việc nhắc. Câu báo không có tên, số khách. 21h30 đến 7h máy không kêu. iPhone phải cài app ra màn hình chính trước.
- **Khách gửi xong** thấy tên cán bộ phụ trách và nút Nhắn Zalo cho đúng người đó.
- **Lượt xem, liên hệ** có thêm bảng khách dừng ở bước nào trong form đăng ký.
- **Trợ lý** ở cả hai bên chuyển người thật khi khách nói tới nguy hiểm, kiện cáo, tranh chấp hợp đồng, tiền đã nộp.
- **Đã bật theo lời duyệt từng chữ lúc 07:26 ngày 01/01/2027** (tắt lại ở Cài đặt → Phần chờ duyệt câu chữ): form ngắn chỉ hỏi tên, số, Số này có Zalo; cán bộ nhập khách thay; khách gửi phản ánh trên web; nút Chụp tờ rơi.
- Đã thử: `tests/cham-soc.test.js`, trọn luồng trên trình duyệt ở cả hai bên từ lúc khách gửi số tới lúc cán bộ ghi đã gọi, khổ 320, 390, 1366; câu báo đúng mẫu mã hóa RFC 8291 và hiện được trên Chromium. **Chưa thử:** báo tới điện thoại Android thật, iPhone; tài khoản và khách thật.
- Sau hai tuần xem lại bảng khách dừng ở bước nào, để có số mốc so sánh.

## Bài đăng, ảnh giới thiệu đơn, kho mẫu, web hai tab (01/01/2027)
Lần 10 trong loạt nâng cấp web hai tab. Chủ dự án chọn **"Cho cán bộ trước"** lúc 07:33 ngày 01/01/2027. Phần cộng tác viên (link giới thiệu, cổng riêng, hoa hồng) chờ luật sư, chưa làm. Lần 9 chủ dự án chọn "Để sau". Web chính không đổi.
- **Bài đăng:** mở một đơn đang đăng, bấm **Bài đăng, ảnh** (hoặc nút ba chấm ở dòng đơn). Có sẵn 4 bản Facebook, 3 bản Zalo, 3 kịch bản TikTok, điền số liệu của đơn, kèm tên và Zalo của người đang đăng nhập. Sửa được rồi chép hoặc chia sẻ. Gõ thêm số lạ, câu hứa chắc hay hoa hồng thì web cảnh báo.
- **Ảnh:** 4 kiểu, mỗi kiểu có cỡ vuông, dọc, ngang; có bản đồ nơi làm, mã QR mở đúng đơn. Tải về hoặc chia sẻ thẳng.
- **Kho mẫu:** Quản trị → Mẫu bài đăng, ảnh (người giữ Cài đặt): logo, hai màu công ty, thêm, sửa, tắt mẫu, xem thử. Đang dùng màu của web, chưa có logo; chờ chủ dự án đưa.
- **Khách** bấm đường dẫn trong bài thì mở đúng đơn và form Tư Vấn Miễn Phí.
- Đơn chưa ghi gì thì bài viết "liên hệ để biết". Web không tự đăng bài.
- Đã thử: `tests/bai-dang.test.js` (so mọi con số trong bài, ảnh với đơn, hai bên), đơn thật đang đăng, tên đơn 140 chữ, đọc lại mã QR từ ảnh, trình duyệt khổ 320, 390, 1366. **Chưa thử:** điện thoại thật, chia sẻ thẳng sang Zalo, Facebook, quét QR bằng camera thật.

## Hồ sơ người lao động, trang riêng, tỷ lệ chốt, web hai tab (01/01/2027)
Lần 9 trong loạt nâng cấp web hai tab. Chủ dự án duyệt "Làm cả hai phần" lúc 07:59 ngày 01/01/2027. Web chính, đơn hàng, nick Zalo không đổi.
- **Hồ sơ đang BẬT:** chủ dự án duyệt từng chữ câu xin đồng ý giữ hồ sơ 5 năm lúc 09:36 ngày 01/01/2027. Tắt lại ở Cài đặt → Phần chờ duyệt câu chữ. Phần cho người giới thiệu xem tiến độ tắt tới khi luật sư trả lời. Trang hướng dẫn chuẩn bị đi chưa hiện mục nào cho khách: bản nháp 7 mục mỗi bên chờ Super Admin duyệt ở Hồ sơ người lao động → Trang hướng dẫn.
- **Cán bộ** (mục Khách hàng → Hồ sơ người lao động): mở một khách, bấm Lập hồ sơ đi làm, chép link gửi cho đúng người đó; hoặc ghi là đã ký giấy. Trong hồ sơ: 12 bước từ Tìm đơn tới Yêu cầu hỗ trợ, giấy tờ theo đơn, lịch phỏng vấn, xuất cảnh, ghi chú, lịch sử, phiếu. Việc hôm nay có thêm lịch, giấy sắp hết hạn, hồ sơ 14 ngày chưa cập nhật.
- **Người lao động** mở link, nhập 4 số cuối điện thoại, đọc và tự tích đồng ý, rồi thấy hồ sơ của mình: đang ở bước nào, lịch, giấy còn thiếu, gọi cán bộ, xin sửa, xin xóa. Bật được nhắc lịch trên máy mình: trước 1 ngày, trước 3 giờ, khi đổi lịch. Tối đa 3 máy.
- **Không lưu** ảnh, số giấy tờ, kết quả khám sức khỏe. Hết 5 năm kể từ lần cập nhật cuối thì tự xóa, cả trong bản sao lưu. Hộ chiếu nhắc trước 180 ngày, giấy khác 30 ngày (Claude chọn).
- **Tỷ lệ chốt:** theo từng bước, từng đơn, từng cán bộ; chọn được từ 30 ngày qua tới từ trước tới nay.
- Đã thử: `tests/ho-so.test.js`, trọn luồng trên trình duyệt khổ 320, 390, 1366 từ lúc lập hồ sơ tới lúc người lao động thấy lịch; câu báo hiện được trên Chromium. **Chưa thử:** điện thoại thật, iPhone, người lao động thật, báo thật qua Google, Apple.
- Có vướng: tắt công tắc là không lập mới, người lao động không mở được; hồ sơ đã có vẫn nằm trong quản trị và vẫn tự xóa đúng hạn. Quay về bản trước lần 9 thì hồ sơ nằm lại trong dữ liệu mà không ai tự xóa.

## Số liệu, tự cải tiến, hỏi lại nơi gửi đơn, tìm tất cả, web hai tab (01/01/2027)
Lần 11 trong loạt nâng cấp web hai tab. Chủ dự án duyệt "Làm cả hai phần" lúc 07:41 ngày 01/01/2027. Web chính, nick Zalo, dữ liệu đơn không đổi. Không dùng AI trả tiền.
- **Số liệu, báo cáo** (nhóm Số liệu): đơn đang tuyển, chờ duyệt, đủ 7 thông tin, khách mới, gọi đúng hẹn, phiếu, hồ sơ; phễu từ xem đơn tới xuất cảnh; so với kỳ liền trước. Lọc theo ngày, cán bộ, nhóm, công ty, ngành, trạng thái; lưu được bộ lọc. Ba báo cáo: đơn hàng, cán bộ, người lao động, tải về Excel, CSV (Super Admin, Quản lý). Trang Cách tính ghi rõ từng con số.
- **Khách hỏi gì, cải tiến:** có thêm bên Châu Âu, xem theo ngày, tuần, tháng. Web tự đề xuất hằng ngày từ tìm không ra đơn, form bị bỏ dở, chỗ bấm lỗi, đơn nhiều người xem mà không ai hỏi; **Điểm tuần** (bộ đề 40 câu, trợ lý chưa giúp được, đọc đơn đúng) và **Lộ trình tháng** theo vai trò. Không đề xuất nào tự áp dụng.
- **Góp ý cải tiến:** mọi cán bộ gửi được, thấy kết quả; chỉ Super Admin duyệt.
- **Hỏi lại nơi gửi đơn:** gom đơn thiếu gì, khách đã hỏi gì, theo từng nhóm hoặc công ty; soạn sẵn tin để cán bộ chép đi hỏi; ghi lại câu trả lời rồi tự điền vào đơn.
- **Tìm tất cả:** nút kính lúp trên cùng, tìm đơn, khách, hồ sơ, phiếu, người một lượt, theo đúng quyền.
- **Trợ lý** giải thích lương cơ bản và thu nhập, chuẩn bị hồ sơ, phỏng vấn, ngày bay (chỉ nội dung đã duyệt ở Trang hướng dẫn). Không trả lời được thì mời để lại số một lần.
- Chưa có: báo cáo cộng tác viên (chờ luật sư). Chưa đặt chỉ tiêu vì chưa có số nền; xem lại sau hai tuần.
- Đã thử: `tests/so-lieu.test.js`, `tests/cai-tien.test.js`, bộ đề 40 câu trên đơn thật đang đăng, trình duyệt khổ 320, 390, 1366. **Chưa thử:** điện thoại thật, tài khoản và khách thật, Excel mở trên máy tính công ty.

## Kiểm thử tổng, diễn tập khôi phục, hướng dẫn có ảnh, web hai tab (01/01/2027)
Lần 12 trong loạt nâng cấp web hai tab. Chủ dự án duyệt "Làm cả hai phần" lúc 08:59 ngày 01/01/2027. Màn hình cũ, đơn, khách, tài khoản, nick Zalo không đổi.
- **Hướng dẫn dùng web:** quản trị → Thêm → Hướng dẫn dùng web (ngay dưới Tài khoản của tôi). Mỗi người thấy bộ việc của mình, có ảnh; Super Admin và Quản lý xem được cả bốn bộ để chỉ cho người khác. Hướng dẫn cộng tác viên chưa có, chờ luật sư.
- **Soát quyền:** 297 đường dẫn nhân với 10 loại người, khớp bảng phân quyền đã duyệt. 13 tình huống khóa nguồn đơn đạt ở cả hai bên. Mở 251 lượt trang quản trị ở khổ 320, 390, 1366: không lỗi.
- **Diễn tập trên dữ liệu thử** (298 đơn, 9 khách, 5 hồ sơ, 4 phiếu, 6 tệp): làm hỏng tệp dữ liệu, xóa hẳn tệp, khôi phục bằng lệnh, quay về ba bản cũ rồi tiến lại. Sau mỗi bước so từng bảng, từng tệp: khớp hết.
- **Lỗi tìm ra, đã sửa:** dữ liệu web hai tab hỏng thì trước đây web chết đi sống lại mãi, nay tự lấy bản sao lưu mới nhất sau vài giây; lệnh khôi phục không chạy được đúng lúc tệp đang có đã hỏng; gửi mã cán bộ sai kiểu khi tạo đơn làm máy chủ báo lỗi chung.
- Mất tối đa phần nhập từ lần sao lưu gần nhất, tức chưa tới một ngày. Tệp hỏng được cất 7 ngày để cứu thêm.
- **Đo lúc 09:07 ngày 01/01/2027, trên web thật, từ máy chủ ở nước ngoài:** mở trang khách chừng 1 giây kể cả đường truyền, 20 người mở cùng lúc chậm nhất 2,3 giây. Máy giả lập điện thoại yếu, mạng 4G: mở 0,39 giây, mở lại 0,19, tìm 0,15. Hai web cùng dùng chừng 220 MB bộ nhớ, lúc đọc ảnh chừng 430 MB (đo trên máy thử).
- **Khi nào nên đổi máy giữ web** (Claude đề xuất): web tắt quá 2 lần một tuần; mở trang quá 3 giây vào giờ đông; bộ nhớ trống dưới 1.000 MB hay ổ đĩa dưới 5.000 MB (xem trong nhật ký máy); pin nóng trên 45 độ hoặc phồng. Pin thì web không tự đo được.
- **Đủ 7 thông tin:** 0 trên 225 đơn đang tuyển (đếm theo phần khách thấy). Thiếu nhiều nhất là phí (0 đơn có) và hạn nộp hoặc lịch thi (13 đơn có).

## Tỷ lệ giống đơn, ảnh chụp tin chữ, mức báo trùng theo Cài đặt, web hai tab (01/01/2027)
Chủ dự án yêu cầu lúc 11:55 và 12:02 ngày 01/01/2027. Web chính, bên Châu Âu (trừ mức báo trùng và tỷ lệ giống), nick Zalo không đổi.
- **Tìm đơn bằng tin, ảnh:** mỗi kết quả ghi "giống N%", cho khách, cộng tác viên và cán bộ. Gõ câu tìm việc thường thì vẫn ghi đạt mấy điều kiện. Dán lại chính ảnh web chụp cũng ra đúng đơn: thử với chữ của 183 đơn đang đăng, 176 đơn ra "Đúng đơn này", 7 đơn ra "Nhiều khả năng", không đơn nào ra sai; 23 ảnh thu nhỏ, nén như gửi qua Zalo thì đọc ra giống từ 89 đến 100%.
- **Ảnh chụp tin chữ:** đơn Đài Loan lấy từ tin chữ nhóm Zalo hoặc dán tay thì web tự vẽ cả tin thành một ảnh, đính vào đơn, có cả chữ Hoa. Đã bỏ mã (ms, tw, p, pp), số thứ tự, phí, số điện thoại. Khách xem ở mục Ảnh đơn hàng của đơn; cán bộ xem ở Tin gốc, ảnh, ẩn hoặc cho xem được. Đơn đang có cũng được làm, lần lượt ở nền. Ảnh còn nghi có phí, mã, tên công ty khác, tin rao nhiều đơn một lúc, hay ghi khác với đơn đã sửa thì chờ cán bộ bấm Cho khách xem. Tin dán hai lần thì chỉ chụp một lần.
- **Mức báo trùng:** Cài đặt → Lấy và đăng đơn → Giống đơn đang có từ bao nhiêu %. Lưu là dùng ngay cho cán bộ bấm Đăng, web tự đăng, đơn đang chờ. Đặt được từ 60 đến 95; từ 95% luôn phải so. Càng thấp càng nhiều đơn phải so: trên 200 đơn Đài Loan đang đăng, mức 95 có 8 đơn giống đơn khác, 90 có 10, 85 có 12, 80 có 22, 75 có 68, 70 có 118.
- Phí báo cho khách ở phần chữ của trang đơn vẫn hiện như cũ; chỉ ảnh là không có phí.
- Đã thử: `tests/anh-tin-chu.test.js`, `tests/don-trung.test.js`, trình duyệt khổ 320, 390, 1366. **Chưa thử:** điện thoại thật, iPhone, tài khoản và nhóm Zalo thật.

## Nhân viên tuyển dụng tự nối Zalo, tự đăng đơn, web hai tab (01/01/2027)
Chủ dự án yêu cầu lúc 16:36 và 16:40 ngày 01/01/2027. Web chính, khách, nick đang nối không đổi.
- **Tự nối Zalo:** mọi Nhân viên tuyển dụng vào Lấy đơn, bấm **Nối nick của tôi**, mã QR hiện ngay trong khung đó; lấy điện thoại có nick, mở Zalo, quét bằng camera. Nick nằm ngay trên máy đang cầm thì mở mã ở máy khác bằng địa chỉ `/hai-ben/ma` và 6 số ghi dưới mã, vì Zalo không nhận ảnh chụp mã. Mỗi người một nick, mỗi lúc một người nối; ai lấy mã rồi bỏ đó quá 3 phút thì người khác được vào.
- **Tự thêm nhóm:** bấm **Thêm nhóm của tôi**. Đơn chữ trong nhóm đủ các trường bắt buộc ở Cài đặt và không giống đơn nào thì tự lên web, đứng tên người đó, không chờ ai duyệt. Áp dụng cho cả nhóm Super Admin đã giao người đó phụ trách, cả bên Châu Âu. Đơn thiếu thông tin, đơn đọc từ ảnh, tệp, tin dán, nhập tay thì chờ chính người đó xem rồi bấm Đăng.
- **Đơn giống đơn đang đăng:** web không bao giờ tự đăng. Người có đơn mới thấy giống bao nhiêu phần trăm, ai phụ trách, và chọn **Liên hệ** (gọi, Zalo kèm câu soạn sẵn, hỏi trong web), **Đăng đơn của tôi**, Sửa rồi đăng, hoặc Bỏ đơn của tôi. Đơn cũ luôn giữ nguyên. Ai đã bật báo về điện thoại thì được báo.
- **Super Admin tắt được:** từng người ở Tài khoản → Quyền (Tự nối nick Zalo; Tự đăng đơn mình phụ trách), hoặc cả phần tự lên web ở Cài đặt → Lấy và đăng đơn → Đơn từ nhóm Zalo của nhân viên tuyển dụng thì tự lên web.
- Không đổi: lưu trữ đơn, đăng lại đơn đã đánh dấu tuyển xong vẫn là việc của quản lý, biên tập. Tối đa 10 nick cho cả hai web.
- Đã thử: `tests/tu-dang-don.test.js` đủ hai bên với Zalo giả, trình duyệt khổ 320, 390, 1366. **Chưa thử:** nick Zalo thật của nhân viên, tài khoản thật, điện thoại thật; Mi 9T Pro giữ được bao nhiêu nick; Zalo có để ý nhiều nick chung một mạng không. Nên cho một người nối nick phụ trước, theo dõi vài ngày.

## Tăng tốc web hai tab (tối 01/01/2027)
Chủ dự án yêu cầu lúc 17:08 ngày 01/01/2027: tối ưu thời gian vào web, tìm kiếm bằng ảnh, báo đơn trùng, rồi sắp xếp lại cho người lao động, cộng tác viên, cán bộ, admin dễ dùng. Đây là phần tốc độ. Web chính không đổi.
- **Mở trang quản trị:** đo trên máy giả lập điện thoại yếu, mạng có độ trễ 150 phần nghìn giây: lần đầu 1,7 giây còn 0,9; mở lại 0,76 còn 0,42. Số lượt tải từ 41 còn 17.
- **Tìm bằng ảnh, khách và cán bộ:** ảnh đã có trên web thì ra đơn sau chưa tới nửa giây trên máy thử, không phải đọc chữ. Ảnh lạ vẫn phải đọc chữ, nhanh gấp 3 trước đây trên máy thử.
- **Lấy đơn từ ảnh:** chọn ảnh đã có trên web thì báo ngay "Ảnh này đã có trên web", kèm đơn nào, ai phụ trách; cán bộ chọn Mở đơn đó, Vẫn lấy đơn, hoặc Bỏ ảnh.
- Đơn đang có được lấy vân tay ảnh lần lượt ở nền sau khi lên bản mới, chừng vài phút.
- Lên web thật 18:50 ngày 01/01/2027, bản 5bc1bcc. Đo trên web thật từ máy ở nước ngoài: ảnh đã có trên web ra đơn sau 1,1 giây; ảnh lạ 6,6 giây, trước đó chừng 12 giây.
- Quay về trước phần này: `node scripts/dong-bo.js quay-ve ban-luu-2027-01-01-14`.
- Đã thử: `tests/mo-nhanh.test.js`, `tests/van-anh.test.js`, trình duyệt khổ 390, 1366. **Chưa thử:** điện thoại thật, iPhone.

## Sắp xếp lại web hai tab cho dễ dùng (tối 01/01/2027)
Phần còn lại của yêu cầu 17:08. Chủ dự án xem ảnh ba phương án, chọn **"Làm đủ cho mọi người"** lúc 18:43. Web chính, đơn, khách, tài khoản, quyền, nick Zalo không đổi.
- **Cán bộ, admin:** mở web là trang **Hôm nay**: nút làm nhanh, khung Cần làm ngay, khách phải gọi. Menu từ hơn 20 mục còn 8 nhóm. Một ô tìm luôn nằm trên cùng cho mọi thứ.
- **Tư vấn khách:** gõ điều khách nói ("nữ 38 tuổi cao m52 muốn làm nông") là ra đơn hợp, ghi hợp điều gì, đơn chưa ghi điều gì; tích tối đa 5 đơn, web soạn sẵn tin kèm link để chép sang Zalo.
- **Đăng nhập bằng vân tay, khuôn mặt:** mỗi người tự bật ở Tài khoản của tôi; trên điện thoại chưa bật thì trang Hôm nay có lời mời, bấm Để sau là thôi hiện. Máy Android dùng tài khoản Google thì khóa này có thể được Google đồng bộ sang máy khác của chính người đó.
- **Lao động, cộng tác viên:** trên trang khách có nút Tìm cho tôi, Tìm cho người khác. Chọn Tìm cho người khác thì nhập tuổi, chiều cao của ứng viên, không lẫn với của mình; trên điện thoại có thêm nút Copy tin ở từng đơn.
- **Hướng dẫn dùng web** sửa theo màn hình mới, thêm hai bài, chụp lại 13 ảnh.
- Đã thử: `tests/sap-xep.test.js`; mở mọi trang với 8 vai trò ở khổ 390, với Super Admin và nhân viên tuyển dụng ở khổ 320, với Super Admin và Cán bộ chăm sóc ở khổ 1366: không lỗi; vân tay thử bằng máy giả lập của trình duyệt. **Chưa thử:** vân tay, khuôn mặt trên điện thoại thật, iPhone; cán bộ và cộng tác viên thật dùng.

Lên web thật 19:19 ngày 01/01/2027, bản da7faff. Quay về trước phần này: `node scripts/dong-bo.js quay-ve ban-luu-2027-01-01-15`.

## Đăng nhập một lần làm được hai bên, đơn nào đăng đúng bên đó, tìm bằng ảnh có tiến trình, web hai tab (tối 01/01/2027)
Chủ dự án yêu cầu lúc 19:36, 19:57, 19:58 và 20:15 ngày 01/01/2027. Web chính không đổi.
- **Tìm bằng ảnh (lao động, cộng tác viên):** gắn ảnh xong là ô tìm hiện ngay đang làm gì: so với ảnh đã có, gửi lên bao nhiêu phần trăm, còn mấy ảnh đứng trước, đang đọc chữ, đã mấy giây; có nút Dừng. Xong thì ghi thấy mấy đơn, bấm để xem. Khung trợ lý cũng vậy.
- **Đơn nước khác không đăng được ở bên Đài Loan, đơn Đài Loan không đăng được ở bên Châu Âu, nước khác**, kể cả web tự đăng. Đơn nước khác lỡ nằm bên Đài Loan: bấm **Chuyển sang Châu Âu**, chuyển được nhiều đơn một lúc; đơn sang Chờ duyệt bên kia, bản cũ vào Lưu trữ. Dán tin Đài Loan ở bên Châu Âu thì web mời sang bên Đài Loan, chữ giữ nguyên.
- **Đăng nhập một lần:** mọi cán bộ đăng được đơn đổi bên bằng hai nút Đài Loan, Châu Âu ở trên cùng. Ở bên kia chỉ thấy đơn, nhóm Zalo, khách của mình; lấy đơn, đăng đơn, tự nối nhóm Zalo như bên mình. Đơn của người khác không hiện. Trùng đơn của ai thì thấy tên người đó, bấm Liên hệ để gọi, nhắn Zalo hoặc hỏi trong web.
- **Trong cùng một bên** vẫn theo công tắc Khóa nguồn đơn như cũ: tắt thì đồng nghiệp cùng bên vẫn thấy nguồn của nhau, kể cả nguồn của người bên kia sang đăng.
- **Tắt từng người:** Tài khoản → Quyền → Đăng đơn ở cả hai bên.
- Đã thử: `tests/hai-ben-dang-don.test.js`, trình duyệt khổ 320, 390, 1366 với nhân viên, quản lý, biên tập, Super Admin. **Chưa thử:** tài khoản cán bộ thật, nhóm Zalo thật ở hai bên, điện thoại thật.

### Còn lại, chưa xong
1. Chưa ai thử trên điện thoại Android thật, iPhone, tài khoản cán bộ thật, nhóm Zalo thật: báo về điện thoại, quét mã QR, chia sẻ từ Zalo, camera, micro.
2. Chờ chủ dự án: duyệt trang hướng dẫn chuẩn bị đi; số cho bảng phí; logo và hai màu; bật khóa nguồn đơn khi đã giao hết người phụ trách.
3. Chờ luật sư: cộng tác viên, hoa hồng, người giới thiệu xem tiến độ.
4. Chưa duyệt nên chưa làm: phần gốc lần 5 (12 trạng thái đơn, ai xác minh, danh sách công ty).
5. Cả hai web nằm trên một điện thoại: điện thoại tắt là cả hai cùng tắt. Chưa có máy dự phòng.
6. Tìm đơn bằng ảnh lạ (chưa có trên web) mất chừng 6 đến 7 giây trên điện thoại giữ web (trước tối 01/01/2027 là chừng 12 giây); ảnh đã có trên web thì chừng 1 giây. Đọc ảnh chạy trên máy nên phụ thuộc sức máy.
7. `server/role-request.js` chỉ dùng một lần; chủ dự án xác nhận hai tài khoản đã hạ thì xóa.

## App cài trên điện thoại
"App" là web gắn lên màn hình chính, không có bản trên App Store hay CH Play: **Đơn Hàng XKLĐ** (khách, cài từ trang chủ; tên do chủ dự án đặt 15:12 ngày 27/12/2026, dùng cho cả hai web) và **TW Quản lý** (cán bộ, cài từ `/admin.html`; ở web hai tab là QL Đài Âu).
Lời mời cài app của khách, theo yêu cầu cùng lúc đó ("tránh hiện như quảng cáo mà fix cứng"): một ô **Cài app** trên thanh dưới của trang khách, và một dòng cuối trang Của tôi. Không tự bật lên, không che đơn. Máy tính, app đã cài hoặc khách bấm "Đã cài rồi, ẩn mục Cài app" thì không hiện. Mọi thay đổi trên web là có trong app, không phải làm bản riêng.
Từ 26/12/2026 app tự nhận bản mới khi mở lại. App đang mở từ trước ngày đó phải đóng hẳn rồi mở lại một lần. Cán bộ xem được bản đang dùng ở Tài khoản của tôi. Tên và biểu tượng app trên iPhone chỉ đổi khi cài lại. Chưa thử phần tự nhận bản mới trên iPhone, Android thật.

## Chưa xác nhận trên thật
- **Lấy tin cũ 1-3 ngày từ điện thoại:** bộ giải mã đã chạy được, nhưng chưa lần nào đồng bộ trọn vẹn. Lần 1 điện thoại chưa bấm kịp, lần 2 Zalo không đáp (`Request timed out (cmd 590)`), lần 3 (12:29 ngày 26/12) điện thoại im lặng hết 3 phút. Lần 3 bấm trên máy Mi 9T Pro; nhiều khả năng Zalo đang nối với web nằm trên điện thoại khác, chưa xác nhận được. Đã sửa: hiện tên Zalo đang nối, im 25 giây thì gọi lại (tổng khoảng 4 phút), nối Zalo khác ngay ở trang Quét đơn. Cách thử: Quản trị → Lấy đơn → Lấy thêm tin của những ngày trước, mở đúng Zalo đang nối rồi bấm **Đồng bộ ngay**. Phần này nay không bắt buộc, web tự lấy tin mới. Lỗi thì nhật ký ghi `đã gọi N lần, điện thoại báo: ...`: "không gì cả" là không tới được điện thoại, có `transfer_status:2` là Zalo chạy ngầm, `:3` là đã hiện hộp hỏi.
- Nút mở Zalo trên Android dạng `intent://`: trên máy thật ngày 27/12/2026 nhảy sang Google Play; đã đổi cách ghi địa chỉ, chưa thử lại. Nút này nay chỉ còn ở phần lấy tin cũ.
- Tự lấy tin cũ ngay lúc quét mã QR đăng nhập Zalo.
- Micro của trợ lý và việc cài app trên iPhone, Android thật.

## Việc còn dở
1. Thử lại mục lấy tin cũ ở trên, còn lỗi thì sửa tiếp trong `server/zalo/zca-adapter.js`.
2. Theo dõi web trên điện thoại vài ngày đầu: MIUI có thể tự tắt Termux sau vài giờ tắt màn hình, chưa có số liệu thật. Chưa thử khởi động lại điện thoại thật.
   Phương án dự phòng, đang để đó: đăng ký Oracle Cloud bị từ chối ở bước cuối dù thẻ đã xác minh; chủ dự án đang nhờ Oracle hỗ trợ. Không tạo thêm tài khoản Oracle khác. Chủ dự án chỉ dùng cách miễn phí; Google Cloud e2-micro tính tiền địa chỉ mạng nên đã loại.
3. Theo dõi phần tự lấy đơn với Zalo thật vài ngày đầu: đơn có ra đúng nhóm, ảnh có vào đúng đơn, đổi nick có giữ nhóm không.

## Rủi ro cần nhớ
- `zca-js` không phải kênh chính thức của Zalo, tài khoản có thể bị khóa. Nên dùng Zalo phụ để quét.
- Tự động đăng có thể đang bật: đơn đủ thông tin lên web ngay, không chờ duyệt.
- Một lúc chỉ để một trợ lý (Claude Code hoặc Antigravity) sửa thư mục này.
- Đăng nhập, mật khẩu, mã xác minh, thẻ: chủ dự án tự nhập. Không hỏi qua chat.
