@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\scripts\configure-local.ps1"
pause
