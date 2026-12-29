@echo off
setlocal
set "mode="
if /i "%~1"=="--watch" set "mode=-Watch"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\scripts\check-health.ps1" %mode%
set "result=%errorlevel%"
if /i not "%~1"=="--no-pause" pause
exit /b %result%
