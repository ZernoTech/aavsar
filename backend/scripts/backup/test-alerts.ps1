# Standalone Windows PowerShell 5.1 regression test. No SMTP, HTTP, database or OneDrive access.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\operations.ps1"
. "$PSScriptRoot\alerts.ps1"
$settingsFolder = Join-Path ([IO.Path]::GetTempPath()) ('qa-alerts-' + [guid]::NewGuid().ToString('N'))
$folder = "$settingsFolder\Backups"
$fixture = @{ mode='smtp'; sender='operator@example.test'; password='fixture-password' }
$messages = [Collections.Generic.List[string]]::new()
$pingUrl = 'https://hc-ping.com/' + [guid]::NewGuid().ToString()
# Exercise the real HttpClient POST and response checks entirely in memory.
Add-Type -ReferencedAssemblies 'System.Net.Http' -TypeDefinition @'
using System;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
public class FixturePing : HttpMessageHandler {
    public static int Count;
    public static string Response = "OK";
    public static string Expected;
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage message, CancellationToken token) {
        Count++;
        if (message.Method != HttpMethod.Post || message.RequestUri.AbsoluteUri != Expected ||
            (message.Content != null && message.Content.Headers.ContentLength != 0))
            throw new InvalidOperationException("Unexpected ping");
        if (Response == null) throw new HttpRequestException(Expected);
        return Task.FromResult(new HttpResponseMessage { Content = new StringContent(Response) });
    }
}
'@
[FixturePing]::Expected = $pingUrl
function New-BackupPingClient { return [Net.Http.HttpClient]::new([FixturePing]::new()) }
function Read-AavsarSetting([string]$key) {
    switch ($key) {
        'owner-mail' { return ($fixture | ConvertTo-Json -Compress) }
        'backup-recovery' { return 'fixture-recovery-secret' }
        'backup-onedrive' { return '{}' }
        'backup-monitor' { return $pingUrl }
        default { throw 'Unexpected setting requested' }
    }
}
function Submit-BackupMail($mail, [string]$subject, [string]$body) {
    if ($mail.sender -ne 'operator@example.test') { throw 'Unexpected mailbox' }
    if ($offline) { throw 'Synthetic network failure' }
    $messages.Add("$subject $body")
}
function Invoke-BackupTool([string]$program,[string[]]$arguments) {
    if ($program -eq 'psql' -and $arguments[-2] -eq '-f' -and $arguments[-1] -eq "$PSScriptRoot\check-login.sql") {
        if ($breakCheck) { throw 'Synthetic preflight failure' }
        return
    }
    if ($program -ne 'pg_dump' -or $arguments[-1] -notmatch '^--file=') { throw 'Unexpected backup tool call' }
    $target = [IO.Path]::GetFullPath($arguments[-1].Substring(7))
    if ($target -notmatch ('^' + [regex]::Escape($folder) + '\\work-[0-9a-f]{32}\\source\.dump$')) {
        throw 'Expected a disposable dump path'
    }
    if ($breakDump) { throw 'Synthetic pg_dump failure fixture-password' }
    [IO.File]::WriteAllText($target,'fixture')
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
$cleanup = @{ Calls=0 }
function Invoke-OneDriveRetention($action,$folder,$target,$hash) {
    $cleanup.Calls++
    if ($action -ne 'Apply' -or !(Test-Path $target) -or $hash -ne (Get-BackupHash $target)) {
        throw 'Unexpected retention handoff'
    }
    if ($breakCleanup) { throw 'Synthetic cleanup failure' }
}
function Invoke-FixtureBackup {
    Invoke-MonitoredBackup {
        param($receipt)
        Invoke-AavsarArchive -Folder $folder -Phrase 'fixture' -BackupPassword 'fake' -UseSettings -SyncReceipt $receipt
    }
}
function Assert-BackupFailure([string]$expected) {
    try { Invoke-FixtureBackup; throw 'Failure exit was lost' }
    catch { if ($_.Exception.Message -cne $expected) { throw } }
}
New-PrivateDirectory $settingsFolder
try {
    New-PrivateDirectory $folder
    $breakCheck = $true
    Assert-BackupFailure 'Synthetic preflight failure'
    $breakCheck = $false
    if ($messages.Count -ne 1 -or (Get-AavsarArchives $folder)) { throw 'Unexpected preflight failure handling' }
    $messages.Clear()
    Invoke-FixtureBackup
    if ($messages.Count -or [FixturePing]::Count) { throw 'Unexpected alert or unconfigured ping' }
    foreach ($invalid in "$pingUrl/start","$pingUrl?secret=1",$pingUrl.Replace('https:','http:'),
        $pingUrl.Replace('hc-ping.com','hc-ping.com.example.org')) {
        if (Test-BackupPingUrl $invalid) { throw 'Accepted an unexpected URL' }
    }
    [IO.File]::WriteAllText("$settingsFolder\backup-monitor.dpapi",'fixture')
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
    if ([FixturePing]::Count) { throw 'A failed database job checked in' }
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
    if ([FixturePing]::Count -ne 1) { throw 'A failed replication checked in' }
    Invoke-FixtureBackup
    if ($messages.Count -ne 4 -or $messages[2] -notmatch 'OneDrive replication' -or
        $messages[3] -notmatch 'OneDrive replication' -or @(Get-AavsarArchives $folder).Count -ne 5) {
        throw 'Replication classification or local retention failed'
    }
    Send-BackupAlert Test
    if ($messages.Count -ne 5 -or $messages[4] -notmatch 'TEST - Backup email alerts') { throw 'Test email label missing' }
    $receipt = "$settingsFolder\backup-monitor.ok"
    if ([FixturePing]::Count -ne 2 -or !(Test-Path $receipt)) { throw 'Expected two verified backup signals' }
    [FixturePing]::Response = 'OK (not found)'
    if (Submit-BackupPing $pingUrl) { throw 'Accepted a rejected ping' }
    $lastSuccess = (Get-Item $receipt).LastWriteTimeUtc
    [FixturePing]::Response = $null
    Assert-BackupFailure 'Backup completed but Healthchecks.io did not confirm the signal. Check the network and monitor settings.'
    if ([FixturePing]::Count -ne 6 -or $messages.Count -ne 6 -or $messages[5] -notmatch 'monitoring signal failed' -or
        $messages[5].Contains($pingUrl) -or (Get-Item $receipt).LastWriteTimeUtc -ne $lastSuccess) {
        throw 'Check retry, classification, redaction or confirmation timestamp failed'
    }
    if ($cleanup.Calls -ne 1) { throw 'Cleanup ran without a successful synced backup and signal' }
    [FixturePing]::Response = 'OK'
    $breakCleanup = $true
    Assert-BackupFailure 'Synthetic cleanup failure'
    if ([FixturePing]::Count -ne 7 -or $messages.Count -ne 7 -or $messages[6] -notmatch 'cleanup needs attention') {
        throw 'Expected the backup signal and a separate retention failure alert'
    }
    $fixture.mode='preview'
    try { Send-BackupAlert Test; throw 'Unexpected delivery in preview mode' }
    catch { if ($_.Exception.Message -notlike 'Configure Gmail*') { throw } }
    Write-Host 'Alert tests passed. Database, restore, delivery retry, copy, sync, preview and independent monitoring.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $settingsFolder).Path
    if ($resolved -eq $settingsFolder -and (Split-Path $resolved -Leaf) -match '^qa-alerts-[a-f0-9]{32}$' -and
        !((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
