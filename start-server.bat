@echo off
title College Buddy Local Server
cd /d "%~dp0"
echo Starting College Buddy Local Server on http://127.0.0.1:5500 ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 5500
pause
