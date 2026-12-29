# Standalone Windows PowerShell 5.1 regression test. No SMTP, database or OneDrive access.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\operations.ps1"
. "$PSScriptRoot\alerts.ps1"
$settingsFolder = Join-Path ([IO.Path]::GetTempPath()) ('qa-alerts-' + [guid]::NewGuid().ToString('N'))
$folder = "$settingsFolder\Backups"
$fixture = @{ mode='smtp'; sender='operator@example.test'; password='fixture-password' }
$messages = [Collections.Generic.List[string]]::new()
function Read-AavsarSetting([string]$key) {
    switch ($key) {
        'owner-mail' { return ($fixture | ConvertTo-Json -Compress) }
        'backup-recovery' { return 'fixture-recovery-secret' }
        'backup-onedrive' { return '{}' }
        default { throw 'Unexpected setting requested' }
    }
}
function Submit-BackupMail($mail, [string]$subject, [string]$body) {
    if ($mail.sender -ne 'operator@example.test') { throw 'Unexpected mailbox' }
    if ($offline) { throw 'Synthetic network failure' }
    $messages.Add("$subject $body")
}
function Invoke-BackupTool([string]$program,[string[]]$arguments) {
    if ($breakDump) { throw 'Synthetic pg_dump failure fixture-password' }
    [IO.File]::WriteAllText(($arguments[-1] -replace '^--file=',''),'fixture')
}
function Invoke-Archive($action,$source,$destination,$phrase) { [IO.File]::Copy($source,$destination) }
function Invoke-RestoreDrill { if ($breakRestore) { throw 'Synthetic restore failure' } }
function Copy-VerifiedToOneDrive($archive,$binding,$expectedHash) {
    if ($breakCopy) { throw 'Synthetic copy failure' }
    return $archive
}
function Test-OneDriveInSync([string]$path) {
    if ($path -eq 'fixture') { return $false }
    if ($breakSync) { throw 'Synthetic sync wait failure' }
    return $true
}
function Invoke-FixtureBackup {
    Invoke-MonitoredBackup { Invoke-AavsarArchive -Folder $folder -BackupPassword 'fake' -UseSettings }
}
function Assert-BackupFailure([string]$expected) {
    try { Invoke-FixtureBackup; throw 'Failure exit was lost' }
    catch { if ($_.Exception.Message -cne $expected) { throw } }
}
New-PrivateDirectory $settingsFolder
try {
    New-PrivateDirectory $folder
    Invoke-FixtureBackup
    if ($messages.Count) { throw 'Successful backup sent a failure notice' }
    $breakDump = $true
    Assert-BackupFailure 'Synthetic pg_dump failure fixture-password'
    $breakDump = $false
    if ($messages.Count -ne 1 -or $messages[0] -notmatch 'Database backup job failed' -or
        $messages[0] -match 'fixture|pg_dump|Synthetic') { throw 'Database alert content failed' }

    $breakRestore = $true
    $offline = $true
    Assert-BackupFailure 'Synthetic restore failure'
    $marker = "$settingsFolder\backup-alert-Database.pending"
    if (!(Test-Path $marker) -or $messages.Count -ne 1) { throw 'Missing pending notification' }
    $offline = $false
    $breakRestore = $false
    Invoke-FixtureBackup
    if ((Test-Path $marker) -or $messages.Count -ne 2) { throw 'Pending notification retry failed' }

    [IO.File]::WriteAllText("$settingsFolder\backup-onedrive.dpapi",'fixture')
    $breakCopy = $true
    Assert-BackupFailure 'Synthetic copy failure'
    $breakCopy = $false
    $breakSync = $true
    Assert-BackupFailure 'Synthetic sync wait failure'
    try { Wait-OneDriveSync 'fixture' 0; throw 'Sync timeout ignored' }
    catch { if ($_.Exception.Message -notlike 'OneDrive sync unconfirmed*') { throw } }
    $breakSync = $false
    Invoke-FixtureBackup
    if ($messages.Count -ne 4 -or $messages[2] -notmatch 'OneDrive replication' -or
        $messages[3] -notmatch 'OneDrive replication' -or @(Get-AavsarArchives $folder).Count -ne 5) {
        throw 'Replication classification or local retention failed'
    }
    Send-BackupAlert Test
    if ($messages.Count -ne 5 -or $messages[4] -notmatch 'TEST - Backup email alerts') { throw 'Test email label missing' }
    $fixture.mode='preview'
    try { Send-BackupAlert Test; throw 'Unexpected delivery in preview mode' }
    catch { if ($_.Exception.Message -notlike 'Configure Gmail*') { throw } }
    Write-Host 'Alert tests passed. Database, restore, delivery retry, copy, sync, preview and success paths.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $settingsFolder).Path
    if ($resolved -eq $settingsFolder -and (Split-Path $resolved -Leaf) -match '^qa-alerts-[a-f0-9]{32}$' -and
        !((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
