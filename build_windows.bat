@echo off
REM ============================================================
REM  Wop Tracker - double-click to build the Windows installer on this PC:
REM    Wop-Tracker-Setup-VERSION.exe (in the dist folder)
REM  You normally don't need this: PUSH_UPDATE.bat builds the installer online (GitHub > Releases).
REM  Needs (install once): Node.js LTS
REM ============================================================
setlocal
cd /d "%~dp0"
title Building Wop Tracker installer

findstr /c:"\"cg-budgeting\"" package.json >nul 2>&1 || ( echo This is not the Wop Tracker folder. & goto :fail )

REM --- Windows blocks build tools in Downloads / Desktop / Documents / OneDrive. Build from a plain folder instead.
if not "%CG_MOVED%"=="1" (
  echo %CD% | findstr /i /c:"\Downloads" /c:"\Desktop" /c:"\Documents" /c:"OneDrive" >nul && (
    echo Copying the project to %LOCALAPPDATA%\CGBudgetingBuild so Windows does not block the build...
    robocopy "%CD%" "%LOCALAPPDATA%\CGBudgetingBuild" /E /XD node_modules dist .git /NFL /NDL /NJH /NJS /NP >nul
    if errorlevel 8 goto :fail
    set CG_MOVED=1
    cd /d "%LOCALAPPDATA%\CGBudgetingBuild"
    call build_windows.bat
    exit /b %errorlevel%
  )
)

where node >nul 2>&1 || (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org/ then run this again.
  start https://nodejs.org/
  goto :fail
)
powershell -NoProfile -Command "Get-ChildItem -Recurse -File '%CD%' | Unblock-File" >nul 2>&1

echo [1/3] Installing Electron (first time takes a few minutes)...
call npm install || goto :fail
node tools\set_repo.js

if not exist "%CD%\.tmp" mkdir "%CD%\.tmp"
set "TEMP=%CD%\.tmp"
set "TMP=%CD%\.tmp"

echo [2/3] Checking the app...
call npm test || goto :fail

echo [3/3] Building the installer...
call npm run dist:win || goto :fail

echo.
echo ============================================================
echo  Done! Opening the folder with your installer...
echo ============================================================
explorer "%CD%\dist"
pause
exit /b 0

:fail
echo.
echo Build stopped - read the message above. Copy it to Claude if you need help.
pause
exit /b 1
