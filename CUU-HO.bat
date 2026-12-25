@echo off
cd /d "%~dp0"
chcp 65001 >nul
node --disable-warning=ExperimentalWarning scripts/quan-tri.js
pause
