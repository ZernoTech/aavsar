# Names are UTC archive boundaries. Existing archives keep their original keys.
function Get-ArchiveSetting([string]$fileName) {
    if ($fileName -cnotmatch $archivePattern) { throw 'Choose an original Aavsar archive filename.' }
    $stamp = $fileName.Substring(7,19)
    $boundary = Get-ChildItem -LiteralPath $settingsFolder -File -Filter 'backup-before-*.dpapi' |
        Where-Object { $_.BaseName -cmatch '^backup-before-\d{8}T\d{9}Z$' -and $_.BaseName -gt "backup-before-$stamp" } |
        Sort-Object Name | Select-Object -First 1
    if ($boundary) { return $boundary.BaseName }
    return 'backup-recovery'
}

function Publish-RotatedBackup([string]$staged,[string]$final,[string]$stamp,[string]$phrase) {
    $current = Join-Path $settingsFolder 'backup-recovery.dpapi'
    $prior = Join-Path $settingsFolder "backup-before-$stamp.dpapi"
    $key = 'backup-next-' + [guid]::NewGuid().ToString('N')
    $pending = Join-Path $settingsFolder "$key.dpapi"
    if (Test-Path -LiteralPath $prior) { throw 'Recovery history already exists for this timestamp.' }
    try {
        Save-AavsarSetting $key $phrase
        if (![string]::Equals((Read-AavsarSetting $key), $phrase, [StringComparison]::Ordinal)) {
            throw 'Windows could not verify the new setting. The old passphrase is still active.'
        }
        # Replace on the same volume and preserve the previous DPAPI file in one operation.
        # A stopped process between replace and move still has both keys for recovery.
        [IO.File]::Replace($pending, $current, $prior)
        try { [IO.File]::Move($staged, $final) }
        catch {
            [IO.File]::Replace($prior, $current, $pending)
            throw 'Could not publish the new archive. The previous passphrase is still active.'
        }
    } finally {
        if (Test-Path -LiteralPath $pending) { Remove-Item -LiteralPath $pending }
    }
    Write-Host 'Passphrase changed. Keep your new copy safe. Verify it with option 3.' -ForegroundColor Green
    Write-Host 'Earlier local archives still use the previous passphrase. Option 9 can recover them on this account.'
}

function Get-BackupHash([string]$path) {
    return (Get-FileHash -LiteralPath $path -Algorithm SHA256 -ErrorAction Stop).Hash
}

function Get-OneDriveBinding {
    $account = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\OneDrive\Accounts\Personal' -ErrorAction SilentlyContinue
    if (!$account.cid -or !$account.UserFolder -or $account.UserFolder -ne $env:OneDriveConsumer -or
        !(Test-Path -LiteralPath $account.UserFolder -PathType Container)) {
        throw 'Check that personal OneDrive is signed in and linked to this Windows account.'
    }
    # Bind consent to one account, one directory and one generation of the encrypted setting.
    return @{
        Account = [string]$account.cid
        Root = [string]$account.UserFolder
        KeyId = Get-BackupHash "$settingsFolder\backup-recovery.dpapi"
    }
}

function Get-OneDriveBackupDirectory($binding, [switch]$Create) {
    $active = Get-OneDriveBinding
    if ($binding.Account -ne $active.Account -or $binding.Root -ne $active.Root -or $binding.KeyId -ne $active.KeyId) {
        throw 'OneDrive account, folder or passphrase changed. Check your settings and repeat options 3 and 7.'
    }
    $destination = $active.Root
    foreach ($part in '','ZERNO Technologies','Aavsar','Database Backups') {
        if ($part) { $destination = Join-Path $destination $part }
        if ($Create -and $part) { [IO.Directory]::CreateDirectory($destination) | Out-Null }
        $item = Get-Item -LiteralPath $destination -Force -ErrorAction Stop
        if (!$item.PSIsContainer -or $item.LinkType) { throw 'Linked backup folders are unsupported.' }
    }
    return $destination
}

function Copy-VerifiedToOneDrive([string]$archive, $binding, [string]$expectedHash) {
    $source = Get-Item -LiteralPath $archive -ErrorAction Stop
    if ($source.Name -cnotmatch $archivePattern -or $source.PSIsContainer -or
        ($source.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-BackupHash $source.FullName) -ne $expectedHash) { throw 'Only the verified encrypted archive can be copied.' }
    $destination = Get-OneDriveBackupDirectory $binding -Create
    $target = Join-Path $destination $source.Name
    if (!(Test-Path -LiteralPath $target)) {
        $temp = Join-Path $destination ([guid]::NewGuid().ToString('N') + '.partial')
        try {
            [IO.File]::Copy($source.FullName, $temp, $false)
            if ((Get-BackupHash $temp) -ne $expectedHash) { throw 'OneDrive copy did not match the verified archive.' }
            [IO.File]::Move($temp,$target)
        } finally {
            if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp }
        }
    }
    if ((Get-Item -LiteralPath $target -Force).LinkType -or (Get-BackupHash $target) -ne $expectedHash) {
        throw 'OneDrive file differs. No existing file was overwritten.'
    }
    Write-Host 'Encrypted file verified in the local OneDrive folder. Check OneDrive online to confirm upload.'
    return $target
}

function Set-BackupOneDrive([string]$folder,[switch]$Disable) {
    $lock = [IO.File]::Open("$folder\operation.lock",'OpenOrCreate','ReadWrite','None')
    try {
        $setting = "$settingsFolder\backup-onedrive.dpapi"
        if ($Disable) {
            Disable-OneDriveRetention
            if (Test-Path -LiteralPath $setting) { Remove-Item -LiteralPath $setting }
            Write-Host 'Future OneDrive copies disabled. Existing files are unchanged.'
            return
        }
        $binding = Get-OneDriveBinding
        $latest = Get-AavsarArchives $folder | Select-Object -First 1
        $proof = Read-AavsarSetting 'backup-verified'
        if (!$latest -or !$proof -or $proof -cne "$($binding.KeyId):$(Get-BackupHash $latest.FullName)") {
            throw 'First use option 3 to verify the latest backup with your own copy of the passphrase.'
        }
        Write-Host "Destination: $($binding.Root)\ZERNO Technologies\Aavsar\Database Backups"
        Write-Host 'Check that this personal OneDrive account and folder are private and approved for every business.'
        Write-Host 'This copies the latest and future verified backups. Reconnecting turns off automatic cleanup.'
        if ((Read-Host 'Type ENABLE to confirm, or press Enter to cancel') -cne 'ENABLE') {
            Write-Host 'Cancelled. No settings changed.'
            return
        }
        $null = Copy-VerifiedToOneDrive $latest.FullName $binding ($proof.Split(':')[1])
        Disable-OneDriveRetention
        Save-AavsarSetting 'backup-onedrive' ($binding | ConvertTo-Json -Compress)
        Write-Host 'OneDrive copies enabled.' -ForegroundColor Green
    } finally { $lock.Dispose() }
}
