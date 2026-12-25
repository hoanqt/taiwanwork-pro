<#
.SYNOPSIS
  Khởi động 1 chạm TaiwanWork Pro trên Windows 11 PowerShell (Web + Agent A + Agent B + tùy chọn Cloudflare Tunnel).
.EXAMPLE
  .\start-windows.ps1
  .\start-windows.ps1 -WithAgents -WithTunnel
#>
param(
  [switch]$WithAgents,
  [switch]$WithTunnel
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  TAIWANWORK PRO — KHỞI ĐỘNG 1 CHẠM TRÊN WINDOWS 11" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

# 1. Kiểm tra Node.js
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "[X] Chưa cài Node.js! Hãy tải Node.js LTS (v20/22) tại https://nodejs.org rồi chạy lại." -ForegroundColor Red
  exit 1
}
Write-Host "[✓] Node.js: $(node -v)" -ForegroundColor Green

# 2. Tạo .env nếu chưa có
if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
  Write-Host "[✓] Đã tạo file .env từ .env.example" -ForegroundColor Green
}

# 3. Tạo agents/config.json nếu chưa có
if (-not (Test-Path "agents\config.json")) {
  Copy-Item "agents\config.example.json" "agents\config.json"
  Write-Host "[✓] Đã tạo agents\config.json từ mẫu" -ForegroundColor Green
}

# 4. Cài đặt thư viện nếu chưa có node_modules
if (-not (Test-Path "node_modules")) {
  Write-Host "[*] Đang cài đặt dependencies (npm install)..." -ForegroundColor Yellow
  npm install
}

# 5. Khởi động Agent A & Agent B trong cửa sổ riêng nếu bật -WithAgents
if ($WithAgents) {
  Write-Host "[*] Khởi chạy Agent A (Quét thư mục) & Agent B (Lắng nghe nhóm Zalo)..." -ForegroundColor Yellow
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$PSScriptRoot'; npm run agent:local"
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$PSScriptRoot'; npm run agent:zalo"
}

# 6. Bật Cloudflare Tunnel nếu chọn -WithTunnel
if ($WithTunnel) {
  Write-Host "[*] Mở Cloudflare Tunnel ra Internet HTTPS miễn phí..." -ForegroundColor Yellow
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$PSScriptRoot'; .\deploy\cloudflare-tunnel.ps1"
}

# 7. Mở trình duyệt sau 2 giây và chạy Web Server chính
Start-Job -ScriptBlock { Start-Sleep -Seconds 2; Start-Process "http://localhost:3000" } | Out-Null
Write-Host "[*] Khởi động Web Server tại http://localhost:3000 ..." -ForegroundColor Green
npm start
