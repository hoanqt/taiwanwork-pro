# Bàn giao dự án "website XKLĐ"

Cập nhật 26/12/2026. `AGENTS.md` là quy tắc cố định; tệp này là hiện trạng và việc còn dở. Xong việc nào thì sửa lại tệp này.

## Hiện trạng
- Web thật: https://donhangxkld.dpdns.org, trang quản trị thêm `/admin.html`.
- Web đang chạy ngầm trên máy Windows của chủ dự án, trong chính thư mục này, ra internet qua Cloudflare Tunnel. **Máy tắt hoặc ngủ là web tắt (Error 1033).**
- Nhánh đang dùng: `claude/he-thong-that`. Nhánh `main` là bản cũ chạy GitHub Pages; chủ dự án chưa đồng ý gộp hay thay.
- Dữ liệu: `data/taiwanwork.sqlite`. Bản sao lưu hằng ngày: `data/sao-luu`. Khóa: `.env`, `data/secret.key`, `data/cloudflare/`.

## Đưa bản sửa lên web thật (máy Windows này)
Máy này KHÔNG tự lấy code từ GitHub. Sửa ngay trong thư mục này là sửa web thật, nên thứ tự phải là:
1. Sửa, thêm ca kiểm thử, chạy `npm test` (dùng thư mục tạm, không đụng `data/`). Sửa `public/` thì chạy thêm `npm run dong-bo-docs`.
2. Tệp trong `public/` có hiệu lực ngay khi lưu. Tệp trong `server/`, `scripts/` cần khởi động lại: tạo tệp rỗng `data/KHOI-DONG-LAI.txt`, chờ 30-60 giây.
3. Đọc cuối `data/nhat-ky-chay-ngam.txt`. Tốt là có "Đã kết nối Zalo" và "Bộ giải mã tin cũ: dùng được". Mở web thật kiểm tra.
4. Commit, đẩy lên `claude/he-thong-that`, chờ GitHub Actions đạt.

- Đổi `scripts/chay-ngam.js` hoặc thư viện: `DUNG-WEB.bat` rồi `CHAY-NGAM.bat`, tạo `KHOI-DONG-LAI.txt` là không đủ.
- Không chạy `npm start` khi web đang chạy ngầm: trùng cổng 3000 và Zalo bị đăng nhập hai nơi.
- Không ghi thẳng vào tệp SQLite khi web đang chạy. Cần đổi cài đặt thì sửa trong trang quản trị.
- Muốn thử bản dở mà không ảnh hưởng web thật: chép code sang thư mục khác, chạy với `PORT` và `DATA_DIR` khác, không kết nối Zalo.
- Phiên chạy trên mây (cloud) sửa được code và đẩy nhánh, nhưng không đưa lên web thật được. Bước 2-3 phải làm bằng phiên mở trong thư mục này trên máy tính.

## Lần đầu mở bằng Claude Code: nối thư mục với GitHub
Thư mục này được chép bằng tệp nén nên có thể chưa có `.git`. Kiểm tra bằng `git status`; nếu chưa có thì chạy lần lượt, cách này giữ nguyên mọi tệp đang có, kể cả `data/` và `.env`:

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
- Hotline chỉ một số, nằm trong Cài đặt. Thông tin đơn chỉ hiện tên cán bộ phụ trách, bấm Liên hệ mới ra số.
- Mã đơn chỉ admin và cán bộ đã đăng nhập thấy.
- Chỉ quét nhóm Zalo đã thêm. "Nguồn lấy đơn - cán bộ" tự điền tên Zalo của người đăng.
- Trợ lý nổi ở góc dưới, đi theo đơn đang xem, có nói và gõ. Chạy được không cần khóa API.
- Giao diện ưu tiên điện thoại: gọn, dễ lọc.
- Trả lời chủ dự án bằng tiếng Việt, ngắn, nói rõ cái gì chưa thử.

## Đã xong
Máy chủ và phân quyền, trang quản trị, quét nhóm Zalo có tiến độ và báo cáo trùng, trợ lý AI, tên miền, chạy ngầm, app cài điện thoại (người lao động và cán bộ), đọc số lượng và giới tính kiểu "1.nam, 2-nữ, 3,- nữ", ẩn mã đơn với khách, bộ giải mã tin cũ theo bản Zalo tháng 12/2026.

## Chưa xác nhận trên thật
- **Lấy tin cũ 1-3 ngày từ điện thoại:** bộ giải mã đã chạy được, nhưng chưa lần nào đồng bộ trọn vẹn. Lần 1 điện thoại chưa bấm kịp, lần 2 Zalo không đáp (`Request timed out (cmd 590)`), đã thêm tự thử lại. Cách thử: Quản trị → Quét đơn → Quét đơn trong Zalo, chọn 3 ngày, rồi trong 3 phút mở Zalo trên điện thoại bấm **Đồng bộ ngay**. Xem kết quả trong nhật ký.
- Tự lấy tin cũ ngay lúc quét mã QR đăng nhập Zalo.
- Micro của trợ lý và việc cài app trên iPhone, Android thật.

## Việc còn dở
1. Thử lại mục lấy tin cũ ở trên, còn lỗi thì sửa tiếp trong `server/zalo/zca-adapter.js`.
2. Chuyển web sang điện thoại Android cũ (chủ dự án chọn ngày 26/12/2026, chỉ dùng cách miễn phí): Xiaomi Mi 9T Pro, MIUI 12.5.2, RAM 8 GB. Bộ cài đã xong, đã thử trên Termux trong Docker, **chưa thử trên điện thoại thật**. Cách làm ở README, mục "Chạy 24/7 trên điện thoại Android cũ". Trước khi chuyển, máy Windows phải đang chạy bản có mục "Máy đang chạy web". Chuyển xong thì sửa lại phần Hiện trạng và "Đưa bản sửa lên web thật" ở trên: từ lúc đó đẩy nhánh này là lên web thật.
   Phương án khác, đang để đó: đăng ký Oracle Cloud bị từ chối ở bước cuối dù thẻ đã xác minh; chủ dự án đang nhờ Oracle hỗ trợ. Không tạo thêm tài khoản Oracle khác. Dự phòng: Google Cloud e2-micro (chưa thử web trên máy này; máy đặt ở Mỹ nên Zalo có thể đòi xác minh lại). Có máy chủ rồi thì dùng `CHUYEN-LEN-MAY-CHU.bat`, xem README.
3. Tin tuyển dụng chỉ có ảnh: chưa đọc được chữ trong ảnh.
4. Trước mắt nên đặt Windows không ngủ khi cắm điện.

## Rủi ro cần nhớ
- `zca-js` không phải kênh chính thức của Zalo, tài khoản có thể bị khóa. Nên dùng Zalo phụ để quét.
- Tự động đăng có thể đang bật: đơn đủ thông tin lên web ngay, không chờ duyệt.
- Một lúc chỉ để một trợ lý (Claude Code hoặc Antigravity) sửa thư mục này.
- Đăng nhập, mật khẩu, mã xác minh, thẻ: chủ dự án tự nhập. Không hỏi qua chat.
