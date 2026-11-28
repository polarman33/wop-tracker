@echo off
REM Runs the Wop Tracker desktop app from source (no installer). Needs Node.js 18+.
setlocal
cd /d "%~dp0"
findstr /c:"\"cg-budgeting\"" package.json >nul || (echo This is not the Wop Tracker folder. & pause & exit /b 1)
if not exist node_modules call npm install || (pause & exit /b 1)
if not exist node_modules\electron\path.txt powershell -NoProfile -ExecutionPolicy Bypass -File tools\finish_electron.ps1 || (pause & exit /b 1)
call npm start
pause
