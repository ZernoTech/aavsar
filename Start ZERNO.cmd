@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\scripts\start-platform.ps1"
if errorlevel 1 pause
