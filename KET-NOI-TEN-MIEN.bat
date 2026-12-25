@echo off
cd /d "%~dp0"
title Noi ten mien vao web
call scripts\chuan-bi.bat
if errorlevel 1 (
  pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning scripts/ket-noi-ten-mien.js
pause
