@echo off
cd /d "%~dp0"
title TaiwanWork - LINK INTERNET - giu cua so nay mo
call scripts\chuan-bi.bat
if errorlevel 1 (
  if not "%1"=="khong-mo-trinh-duyet" pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning scripts/mo-link.js %1
if not "%1"=="khong-mo-trinh-duyet" pause
