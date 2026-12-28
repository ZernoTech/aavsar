@echo off
setlocal
pushd "%~dp0frontend" || exit /b 1
echo [1/3] Building the owner website...
call npm.cmd run build
if errorlevel 1 goto failed
echo [2/3] Running browser checks...
call npm.cmd test
if errorlevel 1 goto failed
echo [3/3] Running platform and runtime checks on temporary PostgreSQL...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\scripts\test-local.ps1"
if errorlevel 1 goto failed
popd
echo All checks passed.
if /i not "%~1"=="--no-pause" pause
exit /b 0
:failed
popd
echo Checks failed. Review the output above.
if /i not "%~1"=="--no-pause" pause
exit /b 1
