@echo off
rem Kiem tra Node.js va thu vien. Duoc goi tu CHAY-WEB.bat va MO-LINK-INTERNET.bat
where node >nul 2>nul
if errorlevel 1 (
  echo Chua cai Node.js. Trinh duyet se mo trang tai, chon ban LTS, cai xong chay lai file nay.
  start "" https://nodejs.org
  exit /b 1
)
fc /b package-lock.json node_modules\.tw-lock >nul 2>nul
if not errorlevel 1 exit /b 0
echo Dang cai thu vien, can mang Internet, mat khoang 1-3 phut...
call npm ci --omit=dev --no-audit --no-fund
if errorlevel 1 (
  echo Cai thu vien khong thanh cong. Kiem tra mang roi chay lai.
  exit /b 1
)
copy /y package-lock.json node_modules\.tw-lock >nul
exit /b 0
