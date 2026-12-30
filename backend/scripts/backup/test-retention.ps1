# Run in a dedicated Windows PowerShell process. Never use a real OneDrive folder.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\operations.ps1"
$root = Join-Path ([IO.Path]::GetTempPath()) ('qa-retention-' + [guid]::NewGuid().ToString('N'))
New-PrivateDirectory $root
$env:LOCALAPPDATA = $root
. "$PSScriptRoot\..\local-settings.ps1"
$folder = Join-Path $root 'archives'
$fake = Join-Path $root 'fake-drive'
function Get-OneDriveBinding { return @{ Root=$fake; Account=$account; KeyId='fixture' } }
function Test-OneDriveInSync([string]$path) {
    if (!$path.StartsWith("$fake\")) { throw 'Outside test directory' }
    return $path -ne $unsynced
}
function Read-Host { return $choice }
function New-FixtureArchive([datetime]$date) {
    $name = 'aavsar-' + $date.ToString("yyyyMMdd'T'HHmmssfff'Z'") + '.avb'
    [IO.File]::WriteAllText("$folder\$name",[guid]::NewGuid().ToString())
    [IO.File]::Copy("$folder\$name","$dir\$name")
    [IO.File]::SetLastWriteTimeUtc("$dir\$name",$date)
    return "$dir\$name"
}
try {
    if ($settingsFolder -ne "$root\ZERNO\Aavsar") { throw 'Unexpected settings directory' }
    New-PrivateDirectory $folder
    New-PrivateDirectory $fake
    $account = 'fixture'
    $binding = Get-OneDriveBinding
    Save-AavsarSetting 'backup-onedrive' ($binding | ConvertTo-Json -Compress)
    $dir = Get-OneDriveBackupDirectory $binding -Create
    $now = [datetime]::UtcNow
    $old = @(1..10 | ForEach-Object { New-FixtureArchive $now.AddDays(-40-$_) })
    $setting = "$settingsFolder\backup-retention.dpapi"
    Invoke-OneDriveRetention -Action Preview -Folder $folder
    $choice = ''
    Invoke-OneDriveRetention -Action Enable -Folder $folder
    if ((Test-Path $setting) -or @(Get-ChildItem $dir).Count -ne 10) { throw 'Preview or cancel made changes' }
    $choice = 'RETAIN'
    Invoke-OneDriveRetention -Action Enable -Folder $folder
    if (!(Test-Path $setting) -or @(Get-ChildItem $dir).Count -ne 10) { throw 'Unsafe enrollment' }

    # Two unusable copies cannot count toward the minimum. A recent edit also protects an old file.
    [IO.File]::WriteAllText($old[1],'modified')
    [IO.File]::SetLastWriteTimeUtc($old[1],$now.AddDays(-42))
    $unsynced = $old[2]
    [IO.File]::SetLastWriteTimeUtc($old[9],$now)
    $other = New-FixtureArchive $now.AddDays(-80)
    [IO.File]::WriteAllText("$dir\unrelated.avb",'unrelated')
    $fresh = New-FixtureArchive $now.AddSeconds(-1)
    $hash = Get-BackupHash $fresh
    $apply = @{ Action='Apply'; Folder=$folder; Target=$fresh; Hash=$hash }
    $account = 'changed'
    try { Invoke-OneDriveRetention @apply; throw 'Account change accepted' }
    catch { if ($_.Exception.Message -notlike 'OneDrive account*') { throw } }
    $account = 'fixture'
    try { Invoke-OneDriveRetention -Action Apply -Folder $folder -Target $fresh -Hash ('0'*64); throw 'Wrong hash accepted' }
    catch { if ($_.Exception.Message -notlike 'Newest synced backup*') { throw } }
    if (!(Test-Path $old[8])) { throw 'Removal before successful verification' }
    Invoke-OneDriveRetention @apply
    if ((Test-Path $old[8]) -or !(Test-Path $other) -or !(Test-Path "$dir\unrelated.avb") -or
        @(Get-ChildItem $dir).Count -ne 12 -or @(Get-AavsarArchives $folder).Count -ne 12) {
        throw 'Expected exactly one expired cloud file to be removed'
    }
    Invoke-OneDriveRetention -Action Disable -Folder $folder
    Invoke-OneDriveRetention @apply
    if ((Test-Path $setting) -or !(Test-Path "$settingsFolder\backup-onedrive.dpapi") -or
        @(Get-ChildItem $dir).Count -ne 12) { throw 'Disable changed backups or replication' }
    Write-Host 'OneDrive retention tests passed. Preview, consent, account, hashes, sync, age, minimum, unrelated files and disable.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ($resolved -eq $root -and (Split-Path $resolved -Leaf) -match '^qa-retention-[a-f0-9]{32}$' -and
        !((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
