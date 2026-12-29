@echo off
setlocal
pushd "%~dp0backend" || exit /b 1
if not exist target mkdir target
set "scope="
set "users=2, 6 and 12"
if /i "%~1"=="--extended" (
    set "scope=-Extended"
    set "users=25 and 50"
    shift
)
echo Testing %users% concurrent owners on a temporary local database.
echo The test uses generated accounts. No passwords or email settings are required.
echo Please wait while the database starts and the tests run.
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ".\scripts\test-local.ps1" -ConcurrentOnly %scope% > "target\load-check.log" 2>&1
if errorlevel 1 goto failed
findstr /B /C:"LOAD " "target\load-check.log"
if errorlevel 1 goto failed
echo Concurrent workspace checks passed.
popd
if /i not "%~1"=="--no-pause" pause
exit /b 0
:failed
echo Check failed. See backend\target\load-check.log for details.
popd
if /i not "%~1"=="--no-pause" pause
exit /b 1
