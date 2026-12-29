@echo off
title Sentai Studio - 3D Agent Workspace
cd /d "%~dp0"

echo ==========================================================
echo            SENTAI STUDIO - 3D AGENT WORKSPACE
echo   Path: %CD%
echo ==========================================================
echo [*] Checking Node.js runtime (^>=20.9^)...
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js is not found in PATH. Please install Node.js v20.9+.
    pause
    exit /b 1
)

node -e "const [maj,min]=process.versions.node.split('.').map(Number); if(maj<20||(maj===20&&min<9)){console.error('[ERROR] Node.js '+process.versions.node+' detected. Need >=20.9.'); process.exit(1);}"
if %ERRORLEVEL% NEQ 0 (
    pause
    exit /b 1
)

if not exist ".next\BUILD_ID" (
    echo [*] Production build not found. Building Next.js app...
    call npm run build
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Build failed.
        pause
        exit /b 1
    )
)

echo [*] Starting Sentai Studio on http://localhost:4320 ...
echo [*] Tip: Double-click "Sentai Studio.vbs" to run silently in the Windows System Tray.
echo [*] Press Ctrl+C in this window to stop the server.
echo.

set NODE_ENV=production
set SENTAI_PORT=4320
start /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i-lt 40;$i++){try{$r=Invoke-WebRequest -Uri 'http://127.0.0.1:4320/api/health' -UseBasicParsing -TimeoutSec 2;if($r.StatusCode -eq 200){Start-Process 'http://localhost:4320';break}}catch{};Start-Sleep -Milliseconds 500}"
node server/index.mjs

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Server exited with code %ERRORLEVEL%.
    echo [*] Tip: If you just moved this folder, try running "npm run build" once.
)

pause
