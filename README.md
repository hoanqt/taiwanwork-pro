# TaiwanWork Pro — Web Tuyển Dụng Đài Loan & Hệ Thống Agent Tự Động

Hệ thống Full-stack gọn nhẹ, chạy mượt trên **Windows 11** (không cần biên dịch C++ / Visual Studio Build Tools), gồm đủ **4 module cốt lõi**:

1. **Module 1 — Web App & Quản lý Cán bộ / Đơn hàng (Express + SQLite `sql.js`):**
   - Đăng nhập & phân quyền **Admin** và **Cán bộ tuyển dụng**.
   - Hồ sơ cán bộ đầy đủ: Họ tên, SĐT/Zalo, Facebook, Khu vực phụ trách, Ảnh đại diện.
   - Bảo mật số điện thoại hiển thị dạng `09xxxxxxxx` (chỉ hiện số khi bấm Gọi trên điện thoại; trên máy tính điều hướng kết nối Zalo & Facebook).
   - Bộ lọc chuyên sâu Đài Loan: **Đài Bắc / Đài Trung / Đài Nam / Đông Đài Loan**, **18 huyện/TP**, **10 ngành nghề** (*Công xưởng, Điện tử, CNC, Xây dựng, Dệt may, Nông nghiệp, Chăn nuôi, Nấu ăn, Hộ lý, Giúp việc gia đình*), **Lấy hình xăm**, **Nhận thấp bé**, **Đơn cặp vợ chồng**, **Đi về rồi**, **Không yêu cầu kinh nghiệm**, tuổi, chiều cao, cân nặng, mức lương cơ bản & tổng thu nhập.
2. **Module 2 — 2 Background Agent tự động quét đơn (`agents/`):**
   - **Agent A (`agents/agent-local-folder.js`):** Quét thư mục máy tính định kỳ (mặc định 15 phút/lần), hỗ trợ `.txt`, `.md`, `.docx`, `.pdf`, ảnh; bóc tách JSON (Gemini/OpenAI API hoặc Offline NLP) rồi tự động `POST` lên Web API chống trùng lặp bằng SHA-256.
   - **Agent B (`agents/agent-zalo-watcher.js`):** Lắng nghe tin nhắn nhóm Zalo theo danh sách `group_id` và từ khóa đơn hàng trong `agents/config.json`, tự bóc tách JSON và đẩy lên Web ở trạng thái **Chờ duyệt (`pending`)** hoặc **Đã đăng (`open`)**.
3. **Module 3 — Triển khai thật & Tên miền miễn phí (`deploy/` + `vercel.json`):**
   - Script **Cloudflare Tunnel (`deploy/cloudflare-tunnel.ps1`)** public ngay từ Windows 11 ra link HTTPS miễn phí (`*.trycloudflare.com` hoặc tên miền riêng).
   - Cấu hình sẵn **Vercel (`vercel.json`)** và **Cloudflare Pages (`deploy/wrangler.toml`)**.
4. **Module 4 — AI Chatbot Tư vấn & Lọc đơn bằng giọng nói (Floating Widget):**
   - Khung chat AI nổi góc dưới bên phải trang Web.
   - Hỗ trợ **Function Calling / Tool Use** (Gemini API + Offline Vietnamese Tool-Calling Engine chạy không cần API key): tự hiểu câu tự nhiên như *"Nam 28 tuổi, cao 1m65, không có kinh nghiệm muốn tìm đơn Đài Trung lương trên 28.000 đài tệ"*, lọc SQLite và trả về thẻ đơn hàng ngay trong khung chat + nút đồng bộ bộ lọc ra màn hình chính.
   - Tích hợp nút **Micro (Voice-to-Text `vi-VN`)** qua Web Speech API miễn phí trên Chrome/Edge.

---

## Chạy 1 chạm trên Windows 11 PowerShell

### Yêu cầu duy nhất
- Cài **Node.js LTS (v20 hoặc v22)** tại [nodejs.org](https://nodejs.org).

### Khởi động nhanh (Copy-Paste vào PowerShell)
```powershell
# 1. Di chuyển vào thư mục dự án
cd taiwan-recruiter-pro

# 2. Chạy Web App ngay (tự tạo .env, cài npm nếu thiếu và mở trình duyệt)
.\start-windows.ps1
```

### Khởi động trọn bộ (Web + Agent A + Agent B + Public HTTPS Cloudflare Tunnel)
```powershell
.\start-windows.ps1 -WithAgents -WithTunnel
```

*(Nếu Windows PowerShell báo chặn script lần đầu, chạy lệnh này 1 lần trước: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`)*

---

## Tài khoản Demo mặc định (Đăng nhập bằng SĐT có đăng ký Zalo)

| Vai trò | SĐT đăng nhập (Zalo) | Mật khẩu | Quyền hạn |
| :--- | :--- | :--- | :--- |
| **Admin** | `0968267813` | `Dailoan@123` | Duyệt yêu cầu đăng ký Cán bộ, duyệt đơn từ Agent A/B, sửa/xóa mọi đơn, thêm tài khoản Cán bộ |
| **Cán bộ (Đài Bắc)** | `0985412668` | `Canbo@123` | Đăng nhập nick Zalo, chọn nhóm (tự quét đơn 3 ngày gần nhất), đăng/sửa đơn của mình |
| **Cán bộ (Đài Trung)** | `0973628119` | `Canbo@123` | Đăng/sửa đơn của mình, cập nhật hồ sơ |
| **Cán bộ (Đài Nam)** | `0918745332` | `Canbo@123` | Phụ trách đơn mẫu `MS 0053 — Hằng Diệu` |

---

## Cấu hình & Kiểm thử 2 Agent (Module 2)

Mở file `agents/config.json` để chỉnh sửa:
- `agentA.watchFolder`: Đường dẫn thư mục chứa đơn hàng trên máy bạn (VD trên Windows: `"C:\\DonHangDaiLoan\\Inbox"`).
- `agentA.intervalMinutes`: Chu kỳ quét tự động (mặc định `15` phút).
- `agentB.watchedGroups`: Danh sách `group_id` nhóm Zalo cần theo dõi và `defaultStatus` (`"pending"` để chờ Admin duyệt hoặc `"open"` để đăng ngay).
- `llm.geminiApiKey` / `llm.openaiApiKey`: *(Tùy chọn)* Nhập API key để đọc OCR từ ảnh/PDF và bật Gemini Function Calling; nếu để trống, hệ thống vẫn chạy tốt bằng bộ phân tích tiếng Việt tích hợp sẵn.

### Lệnh test nhanh từng phần
```powershell
# Test tự động API (Auth, CRUD SQLite, AI Chatbot lọc đơn)
npm run test:api

# Test Agent A quét 1 lượt thư mục agents/sample-inbox
npm run agent:local:once

# Test Agent B giả lập nhận 1 tin nhắn từ nhóm Zalo (đẩy lên trạng thái Chờ duyệt)
npm run agent:zalo:test

# Chạy nền liên tục Agent A (15 phút/lần) & Agent B (Webhook :3099/zalo-event)
npm run agent:local
npm run agent:zalo
```

---

## Public lên Internet & Tên miền miễn phí
Xem hướng dẫn copy-paste chi tiết tại [`deploy/DEPLOY_GUIDE.md`](./deploy/DEPLOY_GUIDE.md) (hỗ trợ cả **Cloudflare Tunnel `cloudflared`** và **Vercel**).
