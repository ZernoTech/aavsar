# Run through database-backup.ps1 or test-local.ps1 in a dedicated PowerShell process.
$tools = Join-Path $env:ProgramFiles 'PostgreSQL\16\bin'
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
$archivePattern = '^aavsar-\d{8}T\d{9}Z\.avb$'
. "$PSScriptRoot\recovery-settings.ps1"
. "$PSScriptRoot\onedrive-sync.ps1"
. "$PSScriptRoot\onedrive-retention.ps1"

function New-PrivateDirectory([string]$path) {
    if (Test-Path -LiteralPath $path) { throw 'Expected a new private directory.' }
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        $sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
    [IO.Directory]::CreateDirectory($path, $acl) | Out-Null
}

function Invoke-BackupTool([string]$program, [string[]]$arguments) {
    # PostgreSQL error detail can include a COPY row. Never forward it to the scheduler log.
    if (!(Test-Path -LiteralPath "$tools\$program.exe" -PathType Leaf)) { throw "Missing PostgreSQL tool $program." }
    $ErrorActionPreference = 'Continue'
    & "$tools\$program.exe" @arguments > $null 2>&1
    if ($LASTEXITCODE -ne 0) { throw "$program failed ($LASTEXITCODE). Check disk space, login and database permissions." }
}

function New-BackupLogin([int]$port, [string]$adminPassword, [string]$backupPassword) {
    $env:PGPASSWORD = $adminPassword
    $env:AAVSAR_BACKUP_SECRET = $backupPassword
    try {
        Invoke-BackupTool psql @('-X','-w','-q','-U','postgres','-p',$port,'-d','aavsar_db',
            '-f',"$PSScriptRoot\provision.sql")
    } finally {
        Remove-Item Env:PGPASSWORD,Env:AAVSAR_BACKUP_SECRET -ErrorAction SilentlyContinue
    }
}

function Invoke-Archive([string]$action, [string]$source, [string]$destination, [string]$phrase) {
    $env:AAVSAR_RECOVERY = $phrase
    try {
        & $node "$PSScriptRoot\archive.mjs" $action $source $destination
        if ($LASTEXITCODE) { throw 'Archive encryption or authentication failed.' }
    } finally { Remove-Item Env:AAVSAR_RECOVERY -ErrorAction SilentlyContinue }
}

function Get-AavsarArchives([string]$folder) {
    Get-ChildItem -LiteralPath $folder -File | Where-Object {
        $_.Name -cmatch $archivePattern -and !($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
    } | Sort-Object Name -Descending
}

function Remove-ExpiredArchives([string]$folder) {
    $cutoff = [DateTime]::UtcNow.AddDays(-30).ToString("yyyyMMdd'T'HHmmssfff'Z'")
    Get-AavsarArchives $folder | Select-Object -Skip 7 | Where-Object {
        $_.Name -lt "aavsar-$cutoff.avb" -and $_.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddDays(-30)
    } | ForEach-Object { Remove-Item -LiteralPath $_.FullName -ErrorAction Stop }
}

function Invoke-RestoreDrill([string]$work, [string]$dump, [string]$newAdminPassword, [string]$fixtureCheck) {
    # Always use a fresh cluster, even when a working application database already exists.
    $socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $socket.Start()
    try { $port = $socket.LocalEndpoint.Port } finally { $socket.Stop() }
    if ($port -eq 5432) { throw 'Unsafe recovery port.' }
    $data = "$work\data"
    $env:PGPASSWORD = $newAdminPassword
    $connection = @('-h','127.0.0.1','-p',$port,'-U','postgres','-w')
    try {
        [IO.File]::WriteAllText("$work\init", $newAdminPassword, [Text.UTF8Encoding]::new($false))
        try {
            Invoke-BackupTool initdb @('-D',$data,'-U','postgres','-A','scram-sha-256','-E','UTF8',
                '--locale=C',"--pwfile=$work\init")
        } finally { Remove-Item -LiteralPath "$work\init" -ErrorAction SilentlyContinue }
        # Do not pipe stderr through PowerShell. The detached Windows server inherits it.
        & "$tools\pg_ctl.exe" -D $data -l "$work\restore.log" -o "-p $port -h 127.0.0.1" -w start
        if ($LASTEXITCODE) { throw 'Isolated PostgreSQL startup failed.' }
        $roles = 'CREATE ROLE aavsar_runtime NOLOGIN NOINHERIT; CREATE ROLE aavsar_platform NOLOGIN NOINHERIT; CREATE ROLE aavsar_backup NOLOGIN NOINHERIT;'
        Invoke-BackupTool psql ($connection + @('-X','-v','ON_ERROR_STOP=1','-d','postgres','-c',$roles))
        Invoke-BackupTool pg_restore ($connection + @('--exit-on-error','--create','-d','postgres',$dump))
        $check = $connection + @('-X','-v','ON_ERROR_STOP=1','-d','aavsar_db','-f')
        Invoke-BackupTool psql ($check + "$PSScriptRoot\check-restore.sql")
        if ($fixtureCheck) { Invoke-BackupTool psql ($check + $fixtureCheck) }
    } finally {
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath "$data\postmaster.pid") {
            Invoke-BackupTool pg_ctl @('-D',$data,'-m','fast','-w','stop')
        }
    }
}

function Invoke-AavsarArchive {
    param([string]$Folder, [string]$Phrase, [string]$BackupPassword, [int]$SourcePort=5432,
          [string]$Archive, [string]$RecoveryPassword, [string]$FixtureCheck,
          [switch]$UseSettings, [switch]$Rotate, [switch]$ManualCheck, [hashtable]$SyncReceipt)
    $env:PGHOST = '127.0.0.1'
    $env:PGHOSTADDR = '127.0.0.1'
    $env:PGCONNECT_TIMEOUT = '8'
    $env:PGCLIENTENCODING = 'UTF8'
    Remove-Item Env:PGSERVICE,Env:PGOPTIONS,Env:PGPASSWORD -ErrorAction SilentlyContinue
    if ($Rotate -and (!$UseSettings -or $Archive)) { throw 'Rotation requires a fresh backup with local settings.' }
    if (!$UseSettings -and [string]::IsNullOrWhiteSpace($Phrase)) { throw 'A recovery passphrase is required.' }
    if (!$Archive -and !$BackupPassword) { throw 'The database backup login is missing. Check backup setup.' }
    if ($RecoveryPassword -and !$Archive) { throw 'Choose an existing backup to recover.' }
    $folder = (Resolve-Path -LiteralPath $Folder).Path
    $work = Join-Path $folder ('work-' + [guid]::NewGuid().ToString('N'))
    $syncTarget = $null
    $lock = [IO.File]::Open("$folder\operation.lock",'OpenOrCreate','ReadWrite','None')
    try {
        New-PrivateDirectory $work
        $creating = !$Archive
        # Load the active key under the operation lock, including scheduled runs.
        if ($UseSettings) {
            $current = Read-AavsarSetting 'backup-recovery'
            if (!$current) { throw 'Windows could not open the current recovery setting.' }
            if ($Rotate) {
                if (!$Phrase -or $Phrase.Trim().Length -lt 20 -or [string]::Equals($Phrase,$current,[StringComparison]::Ordinal)) {
                    throw 'Choose a different passphrase of at least 20 characters.'
                }
            } else { $Phrase = $current }
        }
        if ($creating) {
            $stamp = [DateTime]::UtcNow.ToString("yyyyMMdd'T'HHmmssfff'Z'")
            $final = "$folder\aavsar-$stamp.avb"
            $last = Get-AavsarArchives $folder | Select-Object -First 1
            if ($last -and $last.Name -ge "aavsar-$stamp.avb") { throw 'Check the system clock before creating a backup.' }
            $archive = "$work\staged.avb"
            $env:PGPASSWORD = $BackupPassword
            try {
                Invoke-BackupTool psql @('-X','-w','-q','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',$SourcePort,'-U','aavsar_backup',
                    '-d','aavsar_db','-f',"$PSScriptRoot\check-login.sql")
                Invoke-BackupTool pg_dump @('-w','-h','127.0.0.1','-p',$SourcePort,'-U','aavsar_backup',
                    '-d','aavsar_db','--format=custom','--lock-wait-timeout=15s',"--file=$work\source.dump")
            } finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
            Invoke-Archive seal "$work\source.dump" $archive $Phrase
            Remove-Item -LiteralPath "$work\source.dump"
        }
        # Do not let pg_restore see any plaintext until GCM authentication succeeds.
        $syncEnabled = $UseSettings -and (Test-Path -LiteralPath "$settingsFolder\backup-onedrive.dpapi")
        if ($ManualCheck -or $syncEnabled) { $checkedHash = Get-BackupHash $archive }
        Invoke-Archive unseal $archive "$work\verified.dump" $Phrase
        $password = if ($RecoveryPassword) { $RecoveryPassword } else { [guid]::NewGuid().ToString('N') }
        Invoke-RestoreDrill $work "$work\verified.dump" $password $FixtureCheck
        Write-Host 'Isolated restore, schema and tenant access checks passed.' -ForegroundColor Green
        if ($ManualCheck -and [string]::Equals($Phrase,(Read-AavsarSetting 'backup-recovery'),[StringComparison]::Ordinal)) {
            $id = Get-BackupHash "$settingsFolder\backup-recovery.dpapi"
            Save-AavsarSetting 'backup-verified' ($id + ':' + $checkedHash)
            Write-Host 'Your separate passphrase works. Option 7 can now enable OneDrive copies.'
        }
        if ($creating) {
            if ($Rotate) { Publish-RotatedBackup $archive $final $stamp $Phrase }
            else { [IO.File]::Move($archive, $final) }
            Write-Host "Verified encrypted backup saved to $final"
            if (!$Rotate) { Remove-ExpiredArchives $folder }
            if ($syncEnabled) {
                if ($Rotate) {
                    Write-Warning 'OneDrive copies paused. Verify with option 3 and enable again with option 7.'
                } else {
                    try {
                        $binding = Read-AavsarSetting 'backup-onedrive' | ConvertFrom-Json
                        $syncTarget = Copy-VerifiedToOneDrive $final $binding $checkedHash
                    } catch {
                        $_.Exception.Data['AavsarFailure'] = 'OneDrive'
                        throw
                    }
                }
            }
        } elseif ($RecoveryPassword) {
            $destination = Join-Path $folder ('recovered-' + [guid]::NewGuid().ToString('N'))
            [IO.Directory]::Move("$work\data", $destination)
            Write-Host "Recovered PostgreSQL cluster is stopped at $destination"
        }
    } finally {
        $lock.Dispose()
        if (Test-Path -LiteralPath $work) {
            $resolved = (Resolve-Path -LiteralPath $work).Path
            if ((Split-Path $resolved -Parent) -eq $folder -and (Split-Path $resolved -Leaf) -match '^work-[a-f0-9]{32}$' -and
                !((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint) -and
                !(Test-Path -LiteralPath "$resolved\data\postmaster.pid")) {
                Remove-Item -LiteralPath $resolved -Recurse -Force
            } else { throw 'Recovery workspace retained. Check the isolated cluster before cleanup.' }
        }
    }
    # Clean up the plaintext recovery workspace and release the lock before polling.
    if ($syncTarget) {
        try { Wait-OneDriveSync $syncTarget }
        catch {
            $_.Exception.Data['AavsarFailure'] = 'OneDrive'
            throw
        }
        if ($null -ne $SyncReceipt) {
            $SyncReceipt.Folder = $folder
            $SyncReceipt.Target = $syncTarget
            $SyncReceipt.Hash = $checkedHash
        }
    }
}
