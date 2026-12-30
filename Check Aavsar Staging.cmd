@echo off
setlocal
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0backend\scripts\staging\check.ps1"
set "result=%errorlevel%"
if not "%result%"=="0" echo Staging checks failed. Review the first failed step above.
if /i not "%~1"=="--no-pause" pause
exit /b %result%
