param([ValidateSet('Setup','Backup','Verify','VerifySaved','Recover','Status','Rotate',
        'RecoverSaved','EnableOneDrive','DisableOneDrive','TestAlert','ConnectMonitor','DisconnectMonitor',
        'PreviewRetention','EnableRetention','DisableRetention')][string]$Action='Backup',
      [string]$Archive)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\local-settings.ps1"
. "$PSScriptRoot\backup\operations.ps1"
. "$PSScriptRoot\backup\alerts.ps1"
$folder = Join-Path $settingsFolder 'Backups'
$taskName = 'Aavsar - verified daily backup'
$minimumSecretLength = 20

function Read-PrivateText([string]$label) {
    $value = Read-Host $label -AsSecureString
    try { return [Net.NetworkCredential]::new('', $value).Password }
    finally { $value.Dispose() }
}

function Read-NewSecret([string]$label) {
    $value = Read-PrivateText "$label (at least $minimumSecretLength characters)"
    if ($value.Trim().Length -lt $minimumSecretLength -or $value -match '[\r\n]') { throw 'Choose a longer single-line secret.' }
    if (![string]::Equals($value,(Read-PrivateText 'Repeat to confirm'),[StringComparison]::Ordinal)) { throw 'Entries did not match.' }
    return $value
}

function Install-BackupTask {
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $PSCommandPath + '" -Action Backup'
    $shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if (!(Test-Path -LiteralPath $shell)) { throw 'Windows PowerShell 5.1 missing.' }
    $job = New-ScheduledTaskAction -Execute $shell -Argument $arguments
    $daily = New-ScheduledTaskTrigger -Daily -At '20:00'
    $options = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 15)
    $existing = Get-ScheduledTask -TaskPath '\' -TaskName $taskName -ErrorAction SilentlyContinue
    if ($existing -and $existing.Actions.Arguments -ne $arguments) {
        throw 'A different task has the same name. Inspect Task Scheduler before continuing.'
    }
    if (!(Get-AavsarArchives $folder)) { throw 'Create a verified backup before installing the schedule.' }
    Register-ScheduledTask -TaskPath '\' -TaskName $taskName -Action $job -Trigger $daily -Settings $options -Principal $principal -Force | Out-Null
    Write-Host 'Daily backup scheduled at 8 PM local time for this signed-in Windows account.' -ForegroundColor Green
}

if ($Action -eq 'TestAlert') {
    Send-BackupAlert Test
    Write-Host 'Test email submitted. Check the saved ZERNO Gmail inbox and spam folder.'
    exit 0
}
if ($Action -eq 'Status') {
    Show-BackupAlertStatus
    Show-BackupMonitor
    if (Test-Path -LiteralPath "$settingsFolder\backup-retention.dpapi") {
        Write-Host 'Automatic OneDrive cleanup configured. Keep 30 days and at least 7. Press P for preview.'
    } else { Write-Host 'OneDrive cleanup is off. Press P in the menu for a preview.' }
    if (Test-Path -LiteralPath "$settingsFolder\backup-onedrive.dpapi") {
        $configured = Read-AavsarSetting 'backup-onedrive' | ConvertFrom-Json
        try {
            $active = Get-OneDriveBinding
            if ($configured.Account -ne $active.Account -or $configured.Root -ne $active.Root -or $configured.KeyId -ne $active.KeyId) {
                throw 'Binding changed'
            }
            Write-Host 'OneDrive copies enabled. Check the uploaded files online.'
        } catch { Write-Warning 'OneDrive copies paused. Check your account and repeat options 3 and 7.' }
    } else { Write-Host 'OneDrive copies are off.' }
    $task = Get-ScheduledTask -TaskPath '\' -TaskName $taskName -ErrorAction SilentlyContinue
    if ($task) {
        $info = $task | Get-ScheduledTaskInfo
        $info | Select-Object LastRunTime, LastTaskResult, NextRunTime | Format-List
    }
    else { Write-Warning 'Daily task is not installed.' }
    $latest = if (Test-Path -LiteralPath $folder) { Get-AavsarArchives $folder | Select-Object -First 1 }
    if ($latest) { Write-Host "Latest backup $($latest.FullName) saved $($latest.LastWriteTime)" }
    if (!$latest -or $latest.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddHours(-26)) {
        Write-Warning 'No recent backup. Check the scheduled task and run a backup now.'
        exit 1
    }
    if (!$task -or $task.State -eq 'Disabled') { Write-Warning 'Daily backup scheduling is inactive.'; exit 1 }
    if ($info.LastTaskResult -eq 267011) { Write-Host 'The scheduled task has not run yet.' }
    elseif ($task.State -eq 'Running') { Write-Host 'The scheduled backup is running.' }
    elseif ($info.LastTaskResult -ne 0) { Write-Warning 'The last scheduled run failed.'; exit 1 }
    exit 0
}

function Initialize-BackupFolder {
    if (!(Test-Path -LiteralPath $node) -or !(Test-Path -LiteralPath "$tools\pg_restore.exe")) {
        throw 'Install Node.js 24 and PostgreSQL 16 in their standard Program Files locations.'
    }
    if (!(Test-Path -LiteralPath $folder)) { New-PrivateDirectory $folder }
    if ((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Use a local backup directory without links.'
    }
}
if ($Action -in 'ConnectMonitor','DisconnectMonitor') {
    if (!(Set-BackupMonitor -Disable:($Action -eq 'DisconnectMonitor'))) { exit 0 }
    $Action = 'Backup'
}
if ($Action -eq 'Backup') {
    Invoke-MonitoredBackup {
        param($syncReceipt)
        Initialize-BackupFolder
        $login = Read-AavsarSetting 'aavsar_backup'
        Write-Host 'Creating encrypted archive and testing an isolated restore. Please wait...'
        Invoke-AavsarArchive -Folder $folder -BackupPassword $login -UseSettings -SyncReceipt $syncReceipt
    }
    exit 0
}
Initialize-BackupFolder
if ($Action -in 'PreviewRetention','EnableRetention','DisableRetention') {
    Invoke-OneDriveRetention -Folder $folder -Action ($Action -replace 'Retention$','')
    exit 0
}
if ($Action -in 'EnableOneDrive','DisableOneDrive') {
    Set-BackupOneDrive -Folder $folder -Disable:($Action -eq 'DisableOneDrive')
    exit 0
}
if ($Action -eq 'RecoverSaved') {
    $choices = @(Get-AavsarArchives $folder)
    if (!$choices.Count) { throw 'No local backups available.' }
    for ($i=0; $i -lt $choices.Count; $i++) { Write-Host "$($i+1). $($choices[$i].Name)" }
    $number = [int](Read-Host 'Choose a trusted local backup number, or press Enter to cancel')
    if ($number -lt 1 -or $number -gt $choices.Count) { exit 1 }
    $selected = $choices[$number-1]
    $phrase = Read-AavsarSetting (Get-ArchiveSetting $selected.Name)
    if (!$phrase) { throw 'The Windows setting for this archive is unavailable. Use option 4 with its original passphrase.' }
    $newPassword = Read-NewSecret 'New postgres password for the isolated recovery cluster'
    Invoke-AavsarArchive -Folder $folder -Phrase $phrase -Archive $selected.FullName -RecoveryPassword $newPassword
    exit 0
}
if ($Action -in 'Recover','Verify','VerifySaved') {
    $manualLatest = $Action -eq 'Verify' -and !$Archive
    if (!$Archive -and $Action -eq 'Recover') { $Archive = (Read-Host 'Full path of trusted Aavsar .avb backup').Trim('"') }
    if ($Action -eq 'VerifySaved' -and $Archive) { throw 'Windows verification is limited to the latest local backup.' }
    if ($Action -ne 'Recover' -and !$Archive) { $Archive = (Get-AavsarArchives $folder | Select-Object -First 1).FullName }
    if (!$Archive -or !(Test-Path -LiteralPath $Archive -PathType Leaf) -or $Archive -notlike '*.avb') {
        throw 'Select an existing encrypted .avb file.'
    }
    if ($Action -eq 'VerifySaved') {
        $phrase = Read-AavsarSetting (Get-ArchiveSetting (Split-Path $Archive -Leaf))
        if (!$phrase) { throw 'Windows could not unlock the saved passphrase. Use the original Windows account or option 3.' }
        Write-Host 'Testing the latest backup using the Windows-saved passphrase. This does not verify your separate copy.'
    } else {
        $prompt = "Enter the full backup recovery passphrase ($minimumSecretLength+ characters, input hidden), then press Enter"
        # CHOICE accepts a single digit. A following Enter can reach the first prompt.
        for ($attempt = 1; $attempt -le 2; $attempt++) {
            $phrase = Read-PrivateText $prompt
            if ([string]::IsNullOrWhiteSpace($phrase)) {
                Write-Warning 'No passphrase entered.'
            } elseif ($Action -eq 'Verify' -and $phrase.Trim().Length -lt $minimumSecretLength) {
                Write-Warning "This entry is too short. Setup required at least $minimumSecretLength characters. Check the original passphrase for missing characters."
            } else {
                break
            }
            if ($attempt -eq 2) {
                Write-Warning 'The archive was not tested. Run this option again when you have the full passphrase.'
                exit 1
            }
            Write-Host 'Try again here, or press Enter to cancel.' -ForegroundColor Yellow
        }
    }
    $newPassword = if ($Action -eq 'Recover') { Read-NewSecret 'New postgres password for the isolated recovery cluster' }
    Invoke-AavsarArchive -Folder $folder -Phrase $phrase -Archive (Resolve-Path -LiteralPath $Archive).Path -RecoveryPassword $newPassword -ManualCheck:$manualLatest
    exit 0
}

$env:PGHOST = '127.0.0.1'
$env:PGHOSTADDR = '127.0.0.1'
$env:PGCONNECT_TIMEOUT = '8'
Remove-Item Env:PGSERVICE,Env:PGOPTIONS -ErrorAction SilentlyContinue
$phrase = Read-AavsarSetting 'backup-recovery'
$login = Read-AavsarSetting 'aavsar_backup'
if ($Action -eq 'Setup') {
    Write-Host 'This configures a dedicated all-business backup reader on local aavsar_db.'
    Write-Host 'Daily 8 PM backups require this Windows user to be signed in. Keep 30 days and at least 7 archives.'
    if (!$phrase) {
        if ((Test-Path -LiteralPath "$settingsFolder\backup-recovery.dpapi") -or (Get-AavsarArchives $folder)) {
            throw 'Recovery setting missing or unreadable. Preserve older archives and their passphrase before reconfiguration.'
        }
        Write-Host 'Save a unique recovery passphrase in a separate password manager. You need it if this computer is lost.'
        $phrase = Read-NewSecret 'New backup recovery passphrase'
        Save-AavsarSetting 'backup-recovery' $phrase
    }
    if (!$login) {
        $admin = Read-PrivateText 'Existing local postgres administrator password (used once, never saved)'
        $login = Read-AavsarSetting 'backup-pending'
        if (!$login) {
            $login = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
            Save-AavsarSetting 'backup-pending' $login
        }
        try {
            New-BackupLogin 5432 $admin $login
        } catch {
            # Resume an interrupted setup only if our generated credentials actually work.
            $env:PGPASSWORD = $login
            try { Invoke-BackupTool psql @('-X','-w','-p','5432','-U','aavsar_backup','-d','aavsar_db','-c','SELECT 1') }
            catch { throw 'Could not set up aavsar_backup. Check the postgres password, database and existing role. No task installed.' }
            finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
        } finally { $admin = $null }
        Save-AavsarSetting 'aavsar_backup' $login
        Remove-Item -LiteralPath "$settingsFolder\backup-pending.dpapi" -ErrorAction SilentlyContinue
    }
}
if (!$phrase -or !$login) { throw 'Run Configure Aavsar Backup.cmd first. Use the same Windows account.' }
if ($Action -eq 'Rotate') {
    Write-Host 'Save a NEW unique passphrase in a password manager you can open on another device.'
    Write-Host 'This creates a fresh backup. Your existing archives and their Windows-protected keys will be kept.'
    Write-Host 'Press Ctrl+C to cancel before confirming.'
    $next = Read-NewSecret 'New backup recovery passphrase'
    Write-Host 'Creating and restoring a fresh backup before switching the scheduled passphrase...'
    Invoke-AavsarArchive -Folder $folder -Phrase $next -BackupPassword $login -UseSettings -Rotate
    exit 0
}
Write-Host 'Creating encrypted archive and testing an isolated restore. Please wait...'
Invoke-AavsarArchive -Folder $folder -BackupPassword $login -UseSettings
if ($Action -eq 'Setup') { Install-BackupTask }
