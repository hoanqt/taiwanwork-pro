# ARCHITECTURE — TaiwanWork Pro (Web Tuyển Dụng Đài Loan & Hệ Thống Agent Tự Động)

## 1. Tổng quan Kiến trúc (Gọn nhẹ, chạy mượt trên Windows 11)
Hệ thống sử dụng kiến trúc **Full-stack Node.js thống nhất** (Express REST API + SQLite WebAssembly `sql.js` không cần biên dịch C++/node-gyp trên Windows 11 + Frontend SPA phản hồi nhanh + 2 Background Agent Workers), giúp cài đặt 1 chạm và triển khai linh hoạt lên **Cloudflare Tunnel**, **Vercel**, hoặc **Cloudflare Pages**.

```
taiwan-recruiter-pro/
├── ARCHITECTURE.md                 # Tài liệu kiến trúc hệ thống
├── README.md                       # Hướng dẫn chạy 1 chạm trên Windows 11 PowerShell & deploy
├── .env.example                    # Mẫu biến môi trường (Port, JWT secret, API Key LLM, Agent Token)
├── package.json                    # Scripts chạy Web, Agent A, Agent B, test & deploy
├── start-windows.ps1               # Script khởi động 1 chạm trên Windows 11 PowerShell
├── vercel.json                     # Cấu hình deploy nhanh lên Vercel (Frontend + Serverless API)
│
├── api/
│   └── index.js                    # Entrypoint cho Vercel Serverless Functions
│
├── server/
│   ├── app.js                      # Express App (Security headers, static UI, API routes)
│   ├── index.js                    # Khởi chạy HTTP server local (mặc định http://localhost:3000)
│   ├── db.js                       # SQLite (sql.js) persistence + schema + seed dữ liệu mẫu Đài Loan
│   ├── auth.js                     # Xác thực scrypt + HMAC-SHA256 Token & phân quyền (admin / officer)
│   ├── ai-chat.js                  # Module 4: AI Agent tư vấn & Tool-Calling lọc đơn (Gemini/OpenAI + Offline NLP)
│   └── data/                       # Thư mục tự sinh chứa taiwanwork.sqlite (gitignored)
│
├── public/
│   ├── index.html                  # Giao diện Web App chính (Portal công khai + Quản trị Cán bộ/Admin + Floating AI Chatbot)
│   └── app.js                      # Logic Frontend: Lọc đa tầng Đài Loan, Đăng nhập, Duyệt đơn, Chatbot Voice-to-Text
│
├── agents/
│   ├── config.example.json         # File mẫu cấu hình chung cho Agent A & Agent B
│   ├── config.json                 # File cấu hình thực tế (thư mục quét, chu kỳ phút, group_id Zalo, LLM key)
│   ├── parser.js                   # Bộ bóc tách đơn hàng chuẩn JSON (Gemini/OpenAI/Claude API + Offline NLP fallback)
│   ├── agent-local-folder.js       # Module 2 - Agent A: Quét thư mục máy tính (.docx, .pdf, .txt, ảnh) theo chu kỳ
│   ├── agent-zalo-watcher.js       # Module 2 - Agent B: Lắng nghe nhóm Zalo (Webhook / Bridge / zca-js adapter)
│   ├── sample-inbox/               # Thư mục mẫu chứa đơn .txt/.docx để test ngay Agent A
│   └── state/                      # Lưu hash file & tin nhắn đã đồng bộ (chống trùng lặp)
│
└── deploy/
    ├── cloudflare-tunnel.ps1       # Script bật Cloudflare Tunnel (*.trycloudflare.com hoặc tên miền riêng) trên Win 11
    ├── wrangler.toml               # Cấu hình Cloudflare Pages / Workers
    └── DEPLOY_GUIDE.md             # Hướng dẫn từng bước public web & trỏ tên miền miễn phí
```

## 2. Thiết kế Cơ sở Dữ liệu SQLite (`server/db.js`)
- **`users` (Cán bộ & Admin):** `id`, `email`, `password_hash`, `role` (`admin` | `officer`), `name`, `phone`, `zalo_url`, `facebook_url`, `regions`, `avatar_url`, `bio`, `working_hours`, `created_at`.
- **`orders` (Đơn hàng Đài Loan):** `id` (VD: `MS 0053`), `company_name`, `title`, `region` (`Đài Bắc`/`Đài Trung`/`Đài Nam`/`Đông Đài Loan`), `county` (18 huyện/TP), `location_detail`, `industry` (10 ngành), `status` (`open`/`urgent`/`closed`/`pending`), `gender`, `total_slots`, `remaining_slots`, `age_min`, `age_max`, `height_male`, `height_female`, `weight_male`, `weight_female`, `weight_note`, `accepts_tattoo`, `accepts_short`, `couple_friendly`, `accepts_returnee`, `experience_required`, `base_salary_ntd`, `total_income_min_ntd`, `total_income_max_ntd`, `overtime_text`, `exit_fee_text`, `housing_benefit`, `interview_type`, `fast_visa_tag`, `requirements_json`, `summary`, `officer_id`, `source` (`web` | `agent_local` | `agent_zalo`), `source_ref`, `created_at`.
- **`ingest_logs` (Nhật ký đồng bộ Agent):** `id`, `agent_type`, `source_ref`, `order_id`, `status`, `message`, `created_at`.

## 3. Luồng Dữ liệu 4 Module
1. **Module 1 (Web App & API):** Cán bộ/Admin đăng nhập tạo, sửa, duyệt đơn (`pending` → `open`); khách & CTV lọc đơn theo khu vực/huyện, ngành nghề, lấy xăm, thấp bé, tuổi/cao/nặng/lương và liên hệ trực tiếp người phụ trách (che SĐT `09xxxxxxxx`, gọi trên ĐT, chat Zalo & Facebook).
2. **Module 2 (Background Agents):**
   - **Agent A** quét thư mục local theo lịch (mặc định 15 phút) → trích xuất text/ảnh → `parser.js` chuyển thành JSON chuẩn → `POST /api/orders/ingest` (kèm `x-agent-key` & `officer_id`).
   - **Agent B** theo dõi danh sách `group_id` Zalo → lọc tin chứa từ khóa đơn hàng → `parser.js` bóc tách JSON → đẩy lên `/api/orders/ingest` ở trạng thái `pending` (Chờ duyệt) hoặc `open` (Đã đăng).
3. **Module 3 (Deploy & Tên miền miễn phí):** Hỗ trợ 2 hướng: (a) **Cloudflare Tunnel (`cloudflared`)** public trực tiếp từ Windows 11 ra HTTPS `*.trycloudflare.com` hoặc tên miền riêng trong 10 giây; (b) Deploy Serverless lên **Vercel / Cloudflare Pages**.
4. **Module 4 (AI Chatbot & Voice-to-Text):** Widget chat nổi góc dưới phải gửi câu hỏi tới `POST /api/chat` → AI gọi công cụ `search_taiwan_orders` (Function Calling thật qua Gemini/OpenAI hoặc Offline Vietnamese NLU fallback) → trả về thẻ đơn hàng tương tác ngay trong khung chat + nút đồng bộ bộ lọc lên trang chính + nhập giọng nói tiếng Việt qua Web Speech API.
