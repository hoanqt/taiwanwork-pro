@echo off
cd /d "%~dp0"
title TaiwanWork - giu cua so nay mo khi dang dung web
call scripts\chuan-bi.bat
if errorlevel 1 (
  if not "%1"=="khong-mo-trinh-duyet" pause
  exit /b 1
)
if not "%1"=="khong-mo-trinh-duyet" start "" /min cmd /c "ping -n 4 127.0.0.1 >nul & start http://localhost:3000/admin.html"
node --disable-warning=ExperimentalWarning server/index.js
if not "%1"=="khong-mo-trinh-duyet" pause
