@echo off
cd /d "%~dp0"
chcp 65001 >nul
title TaiwanWork - ban chay thu
call scripts\chuan-bi.bat
if errorlevel 1 (
  pause
  exit /b 1
)
start "" /min cmd /c "ping -n 5 127.0.0.1 >nul & start http://localhost:3100"
node --disable-warning=ExperimentalWarning scripts/chay-thu.js
pause
