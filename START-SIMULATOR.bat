@echo off
title PulseG2 - Even Realities G2 Full Stack Launcher
cd /d "%~dp0"

echo ============================================================
echo   PulseG2 v2.0 - AI, 16kHz Voice ^& Telegram HUD for Even G2
echo ============================================================
echo.
echo [1/2] Starting PulseG2 Backend API (:8787) + Vite Companion (:5173)...
start "PulseG2 Full-Stack Server" cmd /k "npm run dev"

echo Waiting 4 seconds for Backend API and Vite server to initialize...
timeout /t 4 /nobreak >nul

echo [2/2] Launching Even Realities G2 Desktop Simulator (Green Phosphor Glow)...
npx evenhub-simulator -g http://localhost:5173
