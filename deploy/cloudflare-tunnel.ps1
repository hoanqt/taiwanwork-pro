<#
.SYNOPSIS
  Public TaiwanWork Pro từ máy tính Windows 11 ra Internet HTTPS miễn phí bằng Cloudflare Tunnel (cloudflared).
.EXAMPLE
  .\deploy\cloudflare-tunnel.ps1
  .\deploy\cloudflare-tunnel.ps1 -Port 3000 -TunnelToken "<CLOUDFLARE_TUNNEL_TOKEN>"
#>
param(
  [int]$Port = 3000,
  [string]$TunnelToken = ""
)

$ErrorActionPreference = "Stop"
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  TaiwanWork Pro — Cloudflare Tunnel Public HTTPS" -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan

# 1. Kiểm tra cloudflared đã cài trên Windows 11 chưa
if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
  Write-Host "[!] Chưa tìm thấy 'cloudflared'. Đang cài đặt tự động qua winget..." -ForegroundColor Yellow
  winget install --id Cloudflare.cloudflared --accept-source-agreements --accept-package-agreements
  Write-Host "[✓] Đã cài xong cloudflared! Nếu lệnh chưa nhận, hãy đóng & mở lại PowerShell rồi chạy lại script này." -ForegroundColor Green
}

# 2. Chạy Tunnel
if ($TunnelToken -ne "") {
  Write-Host "[*] Đang khởi chạy Named Tunnel gắn tên miền riêng trên Cloudflare..." -ForegroundColor Green
  cloudflared tunnel run --token $TunnelToken
} else {
  Write-Host "[*] Đang tạo đường link HTTPS miễn phí (*.trycloudflare.com) trỏ tới http://localhost:$Port ..." -ForegroundColor Green
  Write-Host "[*] Copy đường link https://xxxx.trycloudflare.com hiện ra bên dưới để gửi cho CTV & khách test ngay!" -ForegroundColor Yellow
  cloudflared tunnel --url "http://localhost:$Port"
}
