@echo off
cd /d "%~dp0"
title TaiwanWork - dung dong cua so nay khi dang dung web
where node >nul 2>nul
if errorlevel 1 (
  echo Chua cai Node.js. Trinh duyet se mo trang tai, chon ban LTS, cai xong chay lai file nay.
  start "" https://nodejs.org
  pause
  exit /b 1
)
fc /b package-lock.json node_modules\.tw-lock >nul 2>nul
if errorlevel 1 (
  echo Dang cai thu vien, can mang Internet, mat khoang 1-3 phut...
  call npm ci --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo Cai thu vien khong thanh cong. Kiem tra mang roi chay lai.
    pause
    exit /b 1
  )
  copy /y package-lock.json node_modules\.tw-lock >nul
)
if not "%1"=="khong-mo-trinh-duyet" start "" /min cmd /c "ping -n 4 127.0.0.1 >nul & start http://localhost:3000/admin.html"
node --disable-warning=ExperimentalWarning server/index.js
if not "%1"=="khong-mo-trinh-duyet" pause
