@echo off
cd /d "%~dp0"
title TaiwanWork - NOI TEN MIEN - giu cua so nay mo
call scripts\chuan-bi.bat
if errorlevel 1 (
  pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning scripts/ket-noi-ten-mien.js donhangxkld.dpdns.org
if errorlevel 1 (
  pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning scripts/mo-link.js
pause
