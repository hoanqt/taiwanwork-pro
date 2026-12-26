@echo off
cd /d "%~dp0"
chcp 65001 >nul
title TaiwanWork - dua ban sua len web
call scripts\chuan-bi.bat
if errorlevel 1 (
  pause
  exit /b 1
)
node scripts/dong-bo.js len-web "Sua tu may tinh"
pause
