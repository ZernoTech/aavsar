param([string]$Root, [string]$PostgresBin)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\operations.ps1"
if ($PostgresBin) { $tools = (Resolve-Path -LiteralPath $PostgresBin).Path }
if (!$env:PGPORT -or $env:PGPORT -eq '5432' -or $Root -notmatch '\\qa-[a-f0-9]{32}$') { throw 'Expected disposable QA cluster' }
$originalAppData = $env:LOCALAPPDATA
try {
    $env:LOCALAPPDATA = $Root
    . "$PSScriptRoot\..\local-settings.ps1"
} finally { $env:LOCALAPPDATA = $originalAppData }
if ($settingsFolder -ne "$Root\ZERNO\Aavsar") { throw 'Expected disposable settings' }
function Get-OneDriveBinding {
    return @{ Account = 'fixture'; Root = "$Root\fake-sync"; KeyId = Get-BackupHash "$settingsFolder\backup-recovery.dpapi" }
}
[IO.Directory]::CreateDirectory("$Root\fake-sync") | Out-Null
function Read-Host { return $choice }
$choice = 'ENABLE'
function Test-OneDriveInSync([string]$path) {
    if (!(Test-Path -LiteralPath $path) -or !$path.StartsWith("$Root\fake-sync\")) { throw 'Unexpected sync path' }
    if (Test-Path "$folder\work-*") { throw 'Plaintext retained while polling for sync' }
    return $true
}
$folder = "$Root\archives"
New-PrivateDirectory $folder
$login = [guid]::NewGuid().ToString('N')
$phrase = [guid]::NewGuid().ToString('N')
$fixtureAdmin = $env:PGPASSWORD
New-BackupLogin $env:PGPORT $fixtureAdmin $login
try {
    $env:PGPASSWORD = $fixtureAdmin
    Invoke-BackupTool psql @('-X','-w','-q','-U','postgres','-p',$env:PGPORT,'-d','aavsar_db',
        '-c','GRANT UPDATE ON public.tenants TO aavsar_backup')
    try {
        Invoke-AavsarArchive -Folder $folder -Phrase $phrase -BackupPassword $login -SourcePort $env:PGPORT
        throw 'Backup accepted an excessive grant.'
    } catch {
        if ($_.Exception.Message -notlike 'psql failed*') { throw }
    }
    if (Get-AavsarArchives $folder) { throw 'Archive created with an unsafe backup role.' }
} finally {
    $env:PGPASSWORD = $fixtureAdmin
    try {
        Invoke-BackupTool psql @('-X','-w','-q','-U','postgres','-p',$env:PGPORT,'-d','aavsar_db',
            '-c','REVOKE UPDATE ON public.tenants FROM aavsar_backup')
    } finally {
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
        $fixtureAdmin = $null
    }
}
Write-Host 'Backup login rejected excessive grants before dump.'
$check = "$PSScriptRoot\..\..\src\test\sql\check_recovered_tenants.sql"
Invoke-AavsarArchive -Folder $folder -Phrase $phrase -BackupPassword $login -SourcePort $env:PGPORT -FixtureCheck $check
$file = (Get-AavsarArchives $folder).FullName
if (!$file) { throw 'No verified archive produced' }
Invoke-AavsarArchive -Folder $folder -Phrase $phrase -Archive $file -FixtureCheck $check -RecoveryPassword ([guid]::NewGuid().ToString('N'))
if (!(Test-Path "$folder\recovered-*\PG_VERSION") -or (Test-Path "$folder\recovered-*\postmaster.pid")) {
    throw 'Expected a stopped recovered cluster'
}
Save-AavsarSetting 'backup-recovery' $phrase
$newPhrase = [guid]::NewGuid().ToString('N')
$originalHash = Get-BackupHash $file
$backupArgs = @{ Folder = $folder; BackupPassword = $login; SourcePort = $env:PGPORT; FixtureCheck = $check; UseSettings = $true }
# A failed archive move must also roll back the setting.
try {
    Publish-RotatedBackup "$folder\missing" "$folder\unpublished" '20000101T000000000Z' $newPhrase
    throw 'Expected publication failure'
} catch {
    if ($_.Exception.Message -notlike 'Could not publish the new archive*') { throw }
}
if ((Read-AavsarSetting 'backup-recovery') -cne $phrase) { throw 'Failed rotation changed the active key' }
Invoke-AavsarArchive @backupArgs -Phrase $newPhrase -Rotate
$latest = Get-AavsarArchives $folder | Select-Object -First 1
if ((Read-AavsarSetting (Get-ArchiveSetting (Split-Path $file -Leaf))) -cne $phrase -or
    (Read-AavsarSetting (Get-ArchiveSetting $latest.Name)) -cne $newPhrase -or
    (Get-BackupHash $file) -ne $originalHash) { throw 'Rotation did not preserve archive and key history' }
try {
    Set-BackupOneDrive -Folder $folder
    throw 'Sync accepted without a manual restore drill'
} catch {
    if ($_.Exception.Message -notlike 'First use option 3*') { throw }
}
Invoke-AavsarArchive -Folder $folder -Phrase $newPhrase -Archive $latest.FullName -FixtureCheck $check -ManualCheck
Set-BackupOneDrive -Folder $folder
$sync = "$Root\fake-sync\ZERNO Technologies\Aavsar\Database Backups"
if (@(Get-ChildItem -LiteralPath $sync -File).Count -ne 1 -or
    (Get-BackupHash "$sync\$($latest.Name)") -ne (Get-BackupHash $latest.FullName)) { throw 'Unexpected initial copy' }
$choice = 'RETAIN'
Invoke-OneDriveRetention -Action Enable -Folder $folder
if (!(Test-Path "$settingsFolder\backup-retention.dpapi")) { throw 'Retention was not enabled' }
$replica = @{}
Invoke-AavsarArchive @backupArgs -SyncReceipt $replica
if (!$replica.Target) { throw 'Missing verified copy details' }
Invoke-OneDriveRetention -Action Apply @replica
$inventory = Read-AavsarSetting 'backup-retention' | ConvertFrom-Json
if (@($inventory.Files.PSObject.Properties).Count -ne 2) { throw 'Expected two protected replicas' }
$scheduled = Get-AavsarArchives $folder | Select-Object -First 1
if ($scheduled.Name -eq $latest.Name -or (Get-BackupHash "$sync\$($scheduled.Name)") -ne (Get-BackupHash $scheduled.FullName)) {
    throw 'Future archive copy failed'
}
Set-BackupOneDrive -Folder $folder -Disable
if ((Test-Path "$settingsFolder\backup-onedrive.dpapi") -or (Test-Path "$settingsFolder\backup-retention.dpapi") -or
    @(Get-ChildItem -LiteralPath $sync -File).Count -ne 2) {
    throw 'Disable did not preserve copies'
}
Write-Host 'Rotation, rollback, key history, manual verification and simulated OneDrive checks passed.'
function Assert-RejectedArchive([string]$password) {
    try {
        Invoke-AavsarArchive -Folder $folder -Phrase $password -Archive $file
        throw 'Invalid archive was accepted'
    } catch {
        if ($_.Exception.Message -ne 'Archive encryption or authentication failed.') { throw }
    }
    if (Test-Path "$folder\work-*") { throw 'Unverified plaintext retained' }
}
Assert-RejectedArchive 'wrong password'
$bytes = [IO.File]::ReadAllBytes($file)
$bytes[128] = $bytes[128] -bxor 1
[IO.File]::WriteAllBytes($file,$bytes)
Assert-RejectedArchive $phrase
foreach ($i in 1..9) {
    $date = [DateTime]::UtcNow.AddDays(-40-$i)
    $item = New-Item -ItemType File -Path ("$folder\aavsar-" + $date.ToString("yyyyMMdd'T'HHmmssfff'Z'") + '.avb')
    $item.LastWriteTimeUtc = $date
}
$other = New-Item -ItemType File -Path "$folder\unrelated.avb"
$other.LastWriteTimeUtc = [DateTime]::UtcNow.AddDays(-90)
Remove-ExpiredArchives $folder
if (@(Get-AavsarArchives $folder).Count -ne 7 -or !(Test-Path -LiteralPath $other.FullName)) { throw 'Retention failed' }
Write-Host 'Backup tests passed. Two isolated tenants, 12000 bookings, payment totals, recovery, wrong key, tamper and retention.'
