@echo off
cd /d "%~dp0"
title TaiwanWork - chay ngam
call scripts\chuan-bi.bat
if errorlevel 1 (
  if not "%1"=="khong-dung" pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning scripts/chay-ngam.js bat
if not "%1"=="khong-dung" pause
