@echo off
title Text Transfer - Launcher
cd /d "%~dp0"

echo ============================================
echo   Text Transfer - one click start
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed.
  echo Please install Node.js 20+ from https://nodejs.org
  echo Then double-click this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/4] Installing dependencies, please wait...
  call npm install
  echo.
)

echo [2/4] Ensuring the Windows Next.js binary is present...
pushd frontend
call npm install @next/swc-win32-x64-msvc@14.2.35 --no-save
popd
echo.

if not exist ".env" (
  echo [3/4] Creating .env for demo mode ^(no MySQL/Redis needed^)...
  (
    echo PORT=4000
    echo NODE_ENV=development
    echo CORS_ORIGIN=http://localhost:3000
    echo MYSQL_DATABASE_URL=
    echo REDIS_URL=
    echo STUN_SERVER_URL=stun:stun.l.google.com:19302
    echo TURN_SERVER_URL=
    echo TURN_USERNAME=
    echo TURN_PASSWORD=
    echo MAX_TEXT_CHARS=50000
    echo DEFAULT_TTL_SECONDS=600
  ) > .env
  echo.
)

echo [4/4] Starting backend and frontend...
start "TextTransfer BACKEND :4000" /D "%~dp0backend" cmd /k "npm run dev"
timeout /t 4 >nul
start "TextTransfer FRONTEND :3000" /D "%~dp0frontend" cmd /k "npm run dev"

echo.
echo Two windows opened. Wait about 20-30 seconds the FIRST time (Next.js compiles).
echo The app will open in your browser. If not, go to: http://localhost:3000
echo.
timeout /t 25 >nul
start "" "http://localhost:3000"
