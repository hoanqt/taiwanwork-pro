# Hướng dẫn Triển khai Chạy Thật & Tên Miền Miễn Phí (Module 3)

Hệ thống hỗ trợ 2 cách public lên Internet nhanh nhất, miễn phí 100%, phù hợp cho máy tính **Windows 11**:

---

## Cách 1 (Khuyên dùng): Cloudflare Tunnel (`cloudflared`) — Chạy trực tiếp từ Windows 11 ra HTTPS miễn phí

Ưu điểm: Giữ nguyên database SQLite ngay trên máy tính + Agent A (quét thư mục local) và Agent B (nhóm Zalo) chạy đồng bộ tức thì, **không cần thuê server hay mở port modem**.

### A. Lấy link test miễn phí ngay trong 10 giây (`*.trycloudflare.com`)
Mở **Windows PowerShell** tại thư mục `taiwan-recruiter-pro` và copy-paste:

```powershell
# Bước 1: Chạy Web + 2 Agent nền
.\start-windows.ps1 -WithAgents

# Bước 2: Mở 1 cửa sổ PowerShell thứ hai để public ra Internet
.\deploy\cloudflare-tunnel.ps1
```

Cloudflare sẽ cấp ngay link HTTPS công khai (VD: `https://taiwan-jobs-demo.trycloudflare.com`). Gửi link này cho CTV và người lao động mở trên điện thoại test trực tiếp!

### B. Gắn tên miền riêng cố định miễn phí trên Cloudflare (`[TÊN_MIỀN_MUỐN_ĐẶT]`)
1. Đăng ký tài khoản miễn phí tại [dash.cloudflare.com](https://dash.cloudflare.com) và thêm tên miền của bạn (hoặc dùng tên miền giá rẻ trỏ NS về Cloudflare).
2. Vào **Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared**.
3. Đặt tên tunnel (VD: `taiwanwork-win11`), copy chuỗi `<CLOUDFLARE_TUNNEL_TOKEN>`.
4. Ở tab **Public Hostname**, trỏ:
   - Subdomain/Domain: `[TÊN_MIỀN_MUỐN_ĐẶT]` (VD: `donhang.tenmiencuaban.com`)
   - Service: `HTTP` → `localhost:3000`
5. Chạy lệnh sau trên PowerShell:
```powershell
.\deploy\cloudflare-tunnel.ps1 -TunnelToken "<CLOUDFLARE_TUNNEL_TOKEN>"
```

---

## Cách 2: Deploy Serverless 1 chạm lên Vercel (`*.vercel.app`)

Phù hợp khi bạn muốn Web chạy 24/7 trên cloud mà không cần bật máy tính:

```powershell
# Cài Vercel CLI (chỉ cần chạy 1 lần)
npm install -g vercel

# Đăng nhập & deploy ngay
vercel login
vercel --prod
```

- File `vercel.json` và `api/index.js` đã được cấu hình sẵn:
  - Frontend chạy tĩnh siêu nhanh từ `public/`.
  - API (`/api/*`) chạy trên Vercel Serverless Functions.
- Vào **Vercel Dashboard → Project → Settings → Environment Variables**, thêm:
  - `AUTH_SECRET` (chuỗi bí mật ngẫu nhiên)
  - `AGENT_API_KEY` (khớp với `agents/config.json`)
  - `GEMINI_API_KEY` (tùy chọn, bật AI Chatbot Gemini & đọc ảnh đơn hàng)
- Sau khi có link `https://<ten-du-an>.vercel.app`, cập nhật `"webApiUrl"` trong `agents/config.json` để Agent A & Agent B trên máy Windows 11 tự đẩy đơn lên Web Vercel!
- *Lưu ý về Database trên Vercel:* SQLite trong `/tmp` phù hợp để demo/test. Khi lên quy mô nhiều cán bộ sử dụng đồng thời 24/7 trên Vercel, bạn có thể nối thêm **Supabase PostgreSQL miễn phí** (1 database miễn phí 500MB).
