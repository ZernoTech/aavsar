@echo off
setlocal
set "script=%~dp0backend\scripts\database-backup.ps1"
echo 1. Show backup status
echo 2. Back up and verify now
echo 3. Test the latest archive with your recovery passphrase
echo 4. Recover a trusted archive into a separate stopped cluster
echo 5. Test the latest local backup using the saved Windows passphrase
echo 6. Change recovery passphrase and create a new verified backup
echo 7. Enable OneDrive copies after testing your saved copy with option 3
echo 8. Turn off future OneDrive copies
echo 9. Recover an older local backup with this Windows account
echo A. Send a test alert to the saved ZERNO Gmail inbox
echo B. Connect Healthchecks.io to monitor missed backups and run a backup now
echo D. Disconnect local monitoring after pausing the online check
echo P. Preview OneDrive retention without deleting files
echo R. Review and enable automatic OneDrive retention
echo X. Turn off OneDrive cleanup and keep copying backups
choice /c 123456789ABDPRX /n /m "Press 1-9, A, B, D, P, R or X. No Enter needed: "
set "selection=%errorlevel%"
set "mode="
if "%selection%"=="1" set "mode=Status"
if "%selection%"=="2" set "mode=Backup"
if "%selection%"=="3" set "mode=Verify"
if "%selection%"=="4" set "mode=Recover"
if "%selection%"=="5" set "mode=VerifySaved"
if "%selection%"=="6" set "mode=Rotate"
if "%selection%"=="7" set "mode=EnableOneDrive"
if "%selection%"=="8" set "mode=DisableOneDrive"
if "%selection%"=="9" set "mode=RecoverSaved"
if "%selection%"=="10" set "mode=TestAlert"
if "%selection%"=="11" set "mode=ConnectMonitor"
if "%selection%"=="12" set "mode=DisconnectMonitor"
if "%selection%"=="13" set "mode=PreviewRetention"
if "%selection%"=="14" set "mode=EnableRetention"
if "%selection%"=="15" set "mode=DisableRetention"
if not defined mode exit /b 1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%script%" -Action %mode%
if errorlevel 1 echo Review the warning or error above.
pause
