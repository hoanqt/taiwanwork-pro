# TaiwanWork: web tuyển dụng đi Đài Loan

Gồm trang công khai cho người lao động và cộng tác viên, trang quản trị (`/admin.html`), bộ quét đơn từ nhóm Zalo và trợ lý.

## Chạy thử trên máy tính Windows (khoảng 5 phút)

1. Cài Node.js bản LTS tại https://nodejs.org (cần từ 22.13).
2. Mở thư mục này, bấm đúp **CHAY-WEB.bat**. Lần đầu máy tự tải thư viện.
3. Cửa sổ đen hiện **mã thiết lập 8 số**. Trình duyệt tự mở trang quản trị, nhập mã để tạo tài khoản Super Admin.
4. Vào **Cài đặt**, điền số hotline.
5. Vào **Kết nối Zalo**, lấy mã QR và quét bằng ứng dụng Zalo trên điện thoại. **Dùng số Zalo phụ.**
6. Vào **Nhóm Zalo**, chọn đúng những nhóm muốn lấy đơn.
7. Vào **Quét đơn**, bấm **Bắt đầu quét**. Quét xong, duyệt đơn trong mục **Đơn hàng**.

Đóng cửa sổ đen là web dừng. Chạy trên máy tính cá nhân thì chỉ máy đó xem được. Muốn mọi người xem, cần máy chủ (phần dưới).

## Đưa link cho nhân viên dùng thử qua internet

Bấm đúp **MO-LINK-INTERNET.bat** (thay cho CHAY-WEB.bat). Lần đầu, tạo tài khoản Super Admin xong thì link hiện ra, kèm tệp `LINK-NHAN-VIEN.txt` soạn sẵn tin nhắn để gửi nhóm.

- Không cần tài khoản, không mất phí. Link có dạng `https://ten-ngau-nhien.trycloudflare.com`.
- Link sống khi cửa sổ còn mở. Mở lại là link mới. Tắt chế độ ngủ: Cài đặt Windows → Hệ thống → Nguồn.
- Nhân viên bấm "Đăng ký làm cán bộ", anh duyệt trong mục Tài khoản.
- Cloudflare ghi rõ kiểu link này chỉ để thử, không cam kết luôn chạy.

## Tên miền cố định, chạy trên máy của mình

1. Tạo tài khoản miễn phí tại https://dash.cloudflare.com và thêm tên miền của công ty (gói Free).
2. Kiểm tra Cloudflare đã chép đủ bản ghi của web cũ, rồi đổi máy chủ tên miền (nameserver) tại nhà đăng ký theo hai địa chỉ Cloudflare đưa ra. Chờ trạng thái Active.
3. Trong Cloudflare: **Networking → Tunnels → Create Tunnel**, đặt tên, chép câu lệnh có mã bắt đầu bằng `eyJ`. Mã này như mật khẩu, không gửi cho ai.
4. Trong đường hầm vừa tạo: **Add route → Published application**, chọn tên miền phụ (ví dụ `dailoan`), Service URL điền `http://localhost:3000`.
5. Bấm đúp **KET-NOI-TEN-MIEN.bat**, nhập tên miền và dán mã.
6. Từ đó bấm **MO-LINK-INTERNET.bat** là web luôn chạy tại đúng tên miền.

Muốn web chạy cả khi tắt máy, dùng máy chủ ở phần "Đưa lên máy chủ thật".

## Điều cần biết trước khi dùng thật

- **Rủi ro Zalo:** phần đọc nhóm dùng thư viện không chính thức `zca-js`, mô phỏng Zalo Web. Zalo có thể khóa tài khoản. Không dùng số hotline của công ty. Hệ thống chỉ đọc tin, không gửi tin.
- Zalo chỉ cho lấy lại một phần tin cũ. Tin nhận đầy đủ nhất là từ lúc kết nối trở đi, nên hãy để máy chủ chạy liên tục.
- Tin chỉ có ảnh không đọc được tự động. Báo cáo quét ghi số ảnh để người xem tay.
- Mặc định đơn quét được nằm ở **Chờ duyệt**, không tự lên web. Bật tự đăng trong Cài đặt khi đã tin kết quả.
- Trợ lý không trả lời về chi phí, visa, hồ sơ… cho đến khi công ty duyệt nội dung (danh sách trong mục Cài đặt, tệp `server/agent/knowledge.js`).

## Đưa lên máy chủ thật

Cần một máy chủ (VPS) Ubuntu đã cài Docker và một tên miền trỏ về máy chủ đó. Mức khởi điểm: 2 GB RAM. Chạy thêm AI tại chỗ thì nên có thêm khoảng 8 GB.

```bash
git clone -b claude/he-thong-that https://github.com/hoanqt/taiwanwork-pro.git
cd taiwanwork-pro
cp .env.example .env
nano .env                       # điền DOMAIN
docker compose up -d --build
docker compose logs web         # xem mã thiết lập
```

Mở `https://TEN-MIEN/admin.html`. Chứng chỉ HTTPS được cấp tự động.

Muốn trang https://hoanqt.github.io/taiwanwork-pro/ dùng chung dữ liệu: điền `https://TEN-MIEN` vào `docs/config.js`. Khi tệp này còn trống, trang đó chỉ báo đang nâng cấp.

## Trợ lý AI: ba cách chạy

| Cách | Khóa API | Chi phí | Mức thông minh |
|---|---|---|---|
| Theo luật (mặc định) | Không | Không | Lọc đơn, soạn tin, đọc tin tuyển dụng, trả lời theo nội dung đã duyệt |
| Ollama trên máy chủ | Không | Máy chủ mạnh hơn | Hiểu câu nói tự do hơn, chậm nếu không có card đồ họa |
| Claude API | Có | Theo lượt dùng | Hiểu tốt nhất |

Ollama: điền `LOCAL_AI_MODEL=qwen3:8b` vào `.env`, rồi:

```bash
docker compose --profile ai up -d
docker compose exec ollama ollama pull qwen3:8b
```

AI chỉ được đọc dữ liệu. Nó lỗi hoặc nói số liệu không có trong đơn thì hệ thống tự quay về trả lời theo luật.

## Sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Quên mật khẩu Super Admin | Bấm đúp **CUU-HO.bat**, chọn 1. Trên máy chủ: `docker compose exec web node scripts/quan-tri.js dat-lai-mat-khau SO_DIEN_THOAI` |
| Lỡ xóa, hỏng dữ liệu | Tắt web, bấm **CUU-HO.bat**, chọn 3. Trên máy chủ: `docker compose stop web`, rồi `docker compose run --rm web node scripts/quan-tri.js khoi-phuc TEN_BAN`, rồi `docker compose start web` |
| Zalo báo hết phiên | Vào Kết nối Zalo, quét lại mã QR |
| "Cổng 3000 đang có chương trình khác dùng" | Web đã mở ở cửa sổ khác, dùng cửa sổ đó |

Toàn bộ dữ liệu nằm trong thư mục `data/` (Docker: ổ `tw-data`). Hệ thống tự sao lưu mỗi ngày, giữ 14 bản trong `data/sao-luu`. Mỗi tuần nên tải một bản về nơi khác.

## Cho người sửa code

Đọc `AGENTS.md`. Chạy kiểm thử: `npm test`. Sửa giao diện xong: `npm run dong-bo-docs`.
