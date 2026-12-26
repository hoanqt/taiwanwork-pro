@echo off
cd /d "%~dp0"
title TaiwanWork - chuyen len may chu
call scripts\chuan-bi.bat
if errorlevel 1 (
  pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning scripts/chuyen-may-chu.js
pause
