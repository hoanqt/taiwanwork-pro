@echo off
cd /d "%~dp0"
title TaiwanWork - tat web
node --disable-warning=ExperimentalWarning scripts/chay-ngam.js dung
if not "%1"=="khong-dung" pause
