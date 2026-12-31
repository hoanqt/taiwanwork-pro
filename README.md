# TaiwanWork: web tuyển dụng đi Đài Loan

Gồm trang công khai cho người lao động và cộng tác viên, trang quản trị (`/admin.html`), bộ quét đơn từ nhóm Zalo và trợ lý.

## Chạy thử trên máy tính Windows (khoảng 5 phút)

1. Cài Node.js bản LTS tại https://nodejs.org (cần từ 22.13).
2. Mở thư mục này, bấm đúp **CHAY-WEB.bat**. Lần đầu máy tự tải thư viện.
3. Cửa sổ đen hiện **mã thiết lập 8 số**. Trình duyệt tự mở trang quản trị, nhập mã để tạo tài khoản Super Admin.
4. Vào **Cài đặt**, điền số hotline (được 2 số). Trên đơn chỉ hiện tên cán bộ phụ trách. Khách bấm **Liên hệ** mới thấy số của người đó; đơn không chọn cán bộ thì là hotline.
5. Vào **Lấy đơn**, khung **Tài khoản Zalo**, bấm Thêm nick Zalo rồi quét mã QR bằng ứng dụng Zalo trên điện thoại. **Dùng số Zalo phụ.**
6. Vào **Nhóm Zalo**, chọn đúng những nhóm muốn lấy đơn.
7. Vào **Quét đơn**, bấm **Bắt đầu quét**. Quét xong, duyệt đơn trong mục **Đơn hàng**.

Đóng cửa sổ đen là web dừng. Chạy trên máy tính cá nhân thì chỉ máy đó xem được. Muốn mọi người xem, cần máy chủ (phần dưới).

## Đưa link cho nhân viên dùng thử qua internet

Bấm đúp **MO-LINK-INTERNET.bat** (thay cho CHAY-WEB.bat). Lần đầu, tạo tài khoản Super Admin xong thì link hiện ra, kèm tệp `LINK-NHAN-VIEN.txt` soạn sẵn tin nhắn để gửi nhóm.

- Không cần tài khoản, không mất phí. Link có dạng `https://ten-ngau-nhien.trycloudflare.com`.
- Link sống khi cửa sổ còn mở. Mở lại là link mới. Tắt chế độ ngủ: Cài đặt Windows → Hệ thống → Nguồn.
- Nhân viên bấm "Đăng ký làm cán bộ", anh duyệt trong mục Tài khoản.
- Cloudflare ghi rõ kiểu link này chỉ để thử, không cam kết luôn chạy.

## Tên miền cố định miễn phí: donhangxkld.dpdns.org

Đăng ký bằng email cá nhân, không cần giấy tờ công ty. Làm trên điện thoại hay máy tính đều được, trừ bước 4 và 5.

1. **Cloudflare:** tạo tài khoản tại https://dash.cloudflare.com/sign-up, xác nhận email. Bấm **Add a domain**, nhập `donhangxkld.dpdns.org`, chọn gói **Free**. Chép hai địa chỉ nameserver (dạng `ten.ns.cloudflare.com`).
2. **DigitalPlat:** tạo tài khoản tại https://dash.domain.digitalplat.org, xác nhận email. Nếu được hỏi xác minh, liên kết tài khoản GitHub.
3. Vào **Register**, nhập `donhangxkld`, chọn `.dpdns.org`, dán hai địa chỉ ở bước 1 vào NS1 và NS2 (các ô NS còn lại để trống, giữ "External nameservers only"), chọn **Use Free Slot** rồi bấm **Register**. Quay lại Cloudflare chờ trạng thái **Active**, thường vài phút, lâu nhất khoảng một ngày.
4. Trên máy Windows, bấm đúp **KET-NOI-TEN-MIEN.bat**. Tệp tự kiểm tra hai bước trên đã xong chưa và chỉ ra chỗ còn thiếu. Khi trình duyệt mở, đăng nhập Cloudflare, chọn tên miền, bấm **Authorize**. Phần còn lại tự làm và web mở luôn tại https://donhangxkld.dpdns.org
5. Từ đó bấm đúp **CHAY-NGAM.bat** một lần: web chạy trong nền, không cần giữ cửa sổ, tự bật lại mỗi khi đăng nhập Windows. Tắt hẳn bằng **DUNG-WEB.bat**.

Cần nhớ:
- Tên miền hết hạn ngày **25/12/2027**. Gia hạn miễn phí trong trang DigitalPlat khi còn dưới 120 ngày (từ khoảng 27/8/2027).
- Nhà cung cấp không cam kết giữ tên miền này lâu dài và khuyên không dùng làm địa chỉ chính thức duy nhất. Khi có khách thật, nên có thêm tên miền của công ty.
- Tên miền khác (kể cả tên miền phụ của công ty) cũng nối được, miễn là đang do Cloudflare quản lý: mở `KET-NOI-TEN-MIEN.bat` bằng Notepad, thay tên miền ở dòng có `ket-noi-ten-mien.js`.
- Tắt máy hoặc để máy ngủ là web dừng. Muốn chạy cả ngày đêm, xem phần "Chạy 24/7 trên máy chủ".

## Điều cần biết trước khi dùng thật

- **App điện thoại:** có hai app cài thẳng từ web, không qua App Store hay Google Play. Cán bộ mở `/admin.html` trên điện thoại, bấm **Cài app** để có **TW Quản lý** (quét đơn, dán tin Zalo, duyệt đơn). Người lao động và cộng tác viên mở trang chủ, bấm **Cài app** ở cuối trang. App cần máy chủ đang chạy. Không app nào đọc trực tiếp được tin trong ứng dụng Zalo, nên việc quét vẫn đi qua phiên đăng nhập bằng mã QR và bước bấm đồng ý trên Zalo.
- **Rủi ro Zalo:** phần đọc nhóm dùng thư viện không chính thức `zca-js`, mô phỏng Zalo Web. Zalo có thể khóa tài khoản. Không dùng số hotline của công ty. Hệ thống chỉ đọc tin, không gửi tin.
- Zalo chỉ trả tin nhóm từ lúc quét mã QR trở đi, nên hãy để máy chủ chạy liên tục.
- Tin đăng trước đó: vào **Quét đơn**, mục **Lấy tin cũ từ điện thoại**, chọn số ngày (1 đến 14), rồi mở Zalo trên chính điện thoại đó và bấm đồng ý. Máy chủ chỉ tải nội dung của các nhóm đang dùng, không tải chat riêng, và tự quét khi nhận xong. Đơn chỉ có ảnh, không có chữ thì không đọc được.
- Tin chỉ có ảnh không đọc được tự động. Báo cáo quét ghi số ảnh để người xem tay.
- Mặc định đơn quét được nằm ở **Chờ duyệt**, không tự lên web. Bật tự đăng trong Cài đặt khi đã tin kết quả.
- Trợ lý không trả lời về chi phí, visa, hồ sơ… cho đến khi công ty duyệt nội dung (danh sách trong mục Cài đặt, tệp `server/agent/knowledge.js`).

## Chạy 24/7 trên máy chủ, sửa web từ điện thoại

GitHub chỉ cất code, không chạy được web này (web cần máy chủ và dữ liệu). Muốn tắt máy tính mà web vẫn sống thì thuê hoặc xin một máy chủ Ubuntu 22.04/24.04 có từ 1 GB RAM (Oracle Cloud miễn phí hoặc VPS Việt Nam).

1. Trên máy đang chạy web, bấm đúp **CHUYEN-LEN-MAY-CHU.bat**, gõ `DONG Y`. Web trên máy dừng, nội dung cài đặt được chép sẵn vào bộ nhớ tạm và lưu ở `KHOI-TAO-MAY-CHU.txt`.
2. Trang tạo máy chủ có ô "cloud-init", "user data" hoặc "startup script" (Oracle: **Show advanced options → Management → Paste cloud-init script**): dán vào đó rồi tạo máy. Không cần mở cổng.
3. Chờ khoảng 5 đến 10 phút, mở lại web. Tên miền, tài khoản và đơn hàng giữ nguyên.
4. Chạy tốt thì xóa `KHOI-TAO-MAY-CHU.txt`. Tệp này chứa khóa bí mật và toàn bộ dữ liệu, **không gửi cho ai**.

Từ đó, code đẩy lên nhánh `claude/he-thong-that` và đạt kiểm thử thì máy chủ tự lấy về (hỏi GitHub 2 phút một lần), sao lưu dữ liệu trước, bản mới không chạy được thì tự quay về bản cũ. Nhật ký trên máy chủ: `/var/lib/taiwanwork/nhat-ky-cap-nhat.txt`.

Không chạy web ở máy cá nhân và máy chủ cùng lúc: hai nơi sẽ có hai dữ liệu khác nhau. Muốn quay về máy cá nhân: tắt máy chủ trước, rồi xóa `data/DA-CHUYEN-MAY-CHU.txt`.

## Chạy 24/7 trên điện thoại Android cũ, miễn phí

Điện thoại cắm sạc, nối Wi-Fi sẽ giữ web thay máy tính. Không cần thẻ, không cần máy chủ thuê. Cần Android 7 trở lên; iPhone không dùng được.

**Chuẩn bị điện thoại**
1. Cài **Termux** và **Termux:Boot** từ f-droid.org (không dùng bản Google Play). Mở Termux:Boot một lần.
2. Trong cài đặt máy, cho hai ứng dụng này tự khởi chạy và tắt tiết kiệm pin (Xiaomi: Cài đặt → Ứng dụng → Quản lý ứng dụng → Termux → bật **Tự khởi chạy**, **Tiết kiệm pin** chọn **Không hạn chế**). Trong danh sách ứng dụng gần đây, giữ vào Termux và bấm ổ khóa. Hãng máy tự tắt ứng dụng nền là nguyên nhân hay gặp nhất làm web tắt.
3. Android 12 trở lên còn tự tắt tiến trình con: xem `settings_enable_monitor_phantom_procs`. Android 11 trở xuống không bị.

**Chuyển web sang**
1. Trên chính điện thoại đó, mở `/admin.html`, đăng nhập Super Admin, vào **Cài đặt → Máy đang chạy web → Chuyển web sang điện thoại Android**, nhập lại mật khẩu.
2. Bấm **Chép**, mở Termux, giữ ngón tay trên màn hình, chọn **Paste**, bấm Enter. Chờ đến khi hiện **XONG** (khoảng 5 đến 15 phút tùy mạng).

Web ở máy cũ chỉ dừng khi điện thoại đã mở thử được dữ liệu. Điện thoại không lên được web thì máy cũ tự chạy lại sau khoảng 10 phút. Lệnh chứa mã dùng một lần, hết hạn sau 30 phút: **không gửi cho ai**, ai có nó lấy được toàn bộ dữ liệu.

Từ đó code đẩy lên nhánh `claude/he-thong-that` và đạt kiểm thử thì điện thoại tự lấy về (2 phút hỏi một lần), sao lưu trước, bản mới không chạy được thì tự quay về. Mục **Máy đang chạy web** cho biết máy nào đang giữ web, bản đang chạy, lần cập nhật gần nhất, và có nút chép nhật ký (đã che số điện thoại, khóa) để gửi người sửa lỗi.

- Web tắt: mở Termux trên điện thoại đó, web tự chạy lại sau nửa phút.
- Mất điện hoặc mất Wi-Fi thì web tắt theo. Cắm sạc liên tục có thể làm phồng pin, để máy nơi thoáng và nhìn qua mỗi tháng.
- Đưa web về máy tính: tạo mã chuyển như trên, rồi trên máy tính chạy `node scripts/nhan-chuyen.js https://TEN-MIEN MA-CHUYEN` (mã là cụm cuối của dòng lệnh). Dữ liệu cũ trên máy tính được đổi tên và giữ lại. Chiều này chưa thử trên Windows thật.
- Máy tính cũ tự chép dữ liệu về mỗi ngày nó được bật. Lâu không bật máy tính thì tải một bản sao lưu về nơi khác, vì điện thoại hỏng là mất dữ liệu từ lần chép cuối.

## Đưa lên máy chủ bằng Docker (cho người có kỹ thuật)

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
| Trang báo **Error 1033** hoặc 502 | Web trên máy đang tắt hoặc máy đang ngủ. Bấm đúp **CHAY-NGAM.bat**, chờ nửa phút rồi tải lại trang. Vẫn lỗi thì gửi tệp `data/nhat-ky-chay-ngam.txt` cho người hỗ trợ |
| Zalo báo hết phiên | Vào Lấy đơn, khung Tài khoản Zalo, bấm Quét lại mã |
| Quét xong mà 0 tin | Tin đăng trước lúc kết nối Zalo. Dùng **Lấy tin cũ từ điện thoại** ở trang Quét đơn |
| "Cổng 3000 đang có chương trình khác dùng" | Web đã mở ở cửa sổ khác, dùng cửa sổ đó |

Toàn bộ dữ liệu nằm trong thư mục `data/` (Docker: ổ `tw-data`). Hệ thống tự sao lưu mỗi ngày, giữ 14 bản trong `data/sao-luu`. Mỗi tuần nên tải một bản về nơi khác.

## Sửa web từ máy tính hoặc điện thoại

Chỉ cần ra lệnh, không phải bấm gì thêm:

- **Từ điện thoại:** nhắn Claude trong dự án này. Sửa xong web tự lên bản mới, máy tính tự nhận bản đó.
- **Từ máy tính:** nhắn Claude Code hoặc Antigravity trong thư mục này. Sửa xong trợ lý tự đưa lên web. Trợ lý quên thì 10 phút sau máy tính tự làm.
- **Sao lưu:** mỗi ngày có sửa, bản web đang chạy tốt được lưu trước trên GitHub. Đơn hàng và tài khoản được chép về máy tính mỗi ngày máy tính có bật.
- **Quay về bản cũ:** nhắn "quay về bản hôm qua". Đơn hàng, tài khoản giữ nguyên.

Hai nơi cùng sửa một chỗ thì không bên nào bị ghi đè, bản từ máy tính được gửi riêng để Claude ghép lại. Bản sửa hỏng không lên được web vì phải qua kiểm thử trước.

Muốn xem thử trước khi lên web: bấm đúp **CHAY-THU.bat** (dữ liệu chép, không nối Zalo, chỉ máy đó xem được). Tạm tắt phần tự động trên máy tính: `node scripts/tu-dong-bo.js tat`.

## Cho người sửa code

Đọc `AGENTS.md` (quy tắc) và `BAN-GIAO.md` (hiện trạng, việc còn dở). Chạy kiểm thử: `npm test`. Sửa giao diện xong: `npm run dong-bo-docs`.
