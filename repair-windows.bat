@echo off
title Text Transfer - Repair / Fresh Install
cd /d "%~dp0"

echo ============================================
echo   Repair: clean install (fixes SWC binary)
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js 20+ from https://nodejs.org
  pause
  exit /b 1
)

echo Node version:
node -v
echo Node architecture (should say x64):
node -p process.arch
echo.

echo [1/2] Removing old node_modules and lockfile...
if exist "node_modules" rmdir /s /q node_modules
if exist "frontend\node_modules" rmdir /s /q "frontend\node_modules"
if exist "backend\node_modules" rmdir /s /q "backend\node_modules"
if exist "package-lock.json" del /q package-lock.json

echo [2/2] Reinstalling everything fresh (this can take 1-3 minutes)...
call npm install
if errorlevel 1 (
  echo.
  echo [ERROR] npm install failed. Check your internet connection and try again.
  pause
  exit /b 1
)

echo.
echo [+] Making sure the Windows SWC binary is present...
cd frontend
call npm install @next/swc-win32-x64-msvc@14.2.35 --no-save
cd ..

echo.
echo ============================================
echo   Repair done! Now run  start-windows.bat
echo ============================================
pause
