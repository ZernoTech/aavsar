@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\scripts\database-backup.ps1" -Action Setup
if errorlevel 1 (echo Setup incomplete. Review the message above.) else (echo Backup setup complete.)
pause
