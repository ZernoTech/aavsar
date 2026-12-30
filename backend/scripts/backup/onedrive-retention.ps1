# Local DPAPI inventory pins consent to the selected OneDrive configuration and
# archive hashes. An archive filename on its own never authorizes cloud deletion.
function Disable-OneDriveRetention {
    $path = "$settingsFolder\backup-retention.dpapi"
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -ErrorAction Stop }
}

function Test-RetentionArchive($file, [string]$hash) {
    return $file -and !$file.PSIsContainer -and !$file.LinkType -and $file.Length -gt 0 -and
        $file.Name -cmatch $archivePattern -and $hash -cmatch '^[A-F0-9]{64}$' -and
        (Test-OneDriveInSync $file.FullName) -and (Get-BackupHash $file.FullName) -ceq $hash
}

function Get-RetentionPlan([string]$directory, [hashtable]$inventory, [datetime]$now) {
    $cutoff = $now.AddDays(-30)
    $valid = 0
    foreach ($file in (Get-ChildItem -LiteralPath $directory -File -Filter 'aavsar-*.avb' | Sort-Object Name -Descending)) {
        if ($file.Name -cnotmatch $archivePattern -or !$inventory.ContainsKey($file.Name)) { continue }
        $stamp = [datetime]::MinValue
        if (![datetime]::TryParseExact($file.Name.Substring(7,19),"yyyyMMdd'T'HHmmssfff'Z'",
            [Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::AssumeUniversal -bor
            [Globalization.DateTimeStyles]::AdjustToUniversal,[ref]$stamp) -or $stamp -gt $now) { continue }
        # Only verified, synced copies count toward the seven protected backups.
        if (!(Test-RetentionArchive $file $inventory[$file.Name])) { continue }
        $valid++
        $expired = $valid -gt 7 -and $stamp -lt $cutoff -and $file.LastWriteTimeUtc -lt $cutoff
        [pscustomobject]@{ Name = $file.Name; Expired = $expired; Length = $file.Length }
    }
}

function Invoke-OneDriveRetention {
    param([Parameter(Mandatory)][ValidateSet('Preview','Enable','Disable','Apply')][string]$Action,
          [string]$Folder, [string]$Target, [string]$Hash)
    $enabledPath = "$settingsFolder\backup-retention.dpapi"
    if ($Action -eq 'Apply' -and !(Test-Path -LiteralPath $enabledPath)) { return }
    $lock = [IO.File]::Open("$Folder\operation.lock",'OpenOrCreate','ReadWrite','None')
    try {
        if ($Action -eq 'Disable') {
            Disable-OneDriveRetention
            Write-Host 'OneDrive cleanup is off. Backups and replication are unchanged.'
            return
        }
        $enabled = Test-Path -LiteralPath $enabledPath
        if ($Action -eq 'Apply' -and !$enabled) { return }
        $binding = Read-AavsarSetting 'backup-onedrive' | ConvertFrom-Json
        if (!$binding) { throw 'Enable OneDrive copies with option 7 first.' }
        $directory = Get-OneDriveBackupDirectory $binding
        $config = Get-BackupHash "$settingsFolder\backup-onedrive.dpapi"
        $inventory = @{}
        if ($enabled) {
            $state = Read-AavsarSetting 'backup-retention' | ConvertFrom-Json
            if (!$state -or $state.Version -ne 1 -or $state.Config -cne $config -or !$state.Files) {
                throw 'Retention settings changed or unreadable. Turn off cleanup and review a new preview.'
            }
            foreach ($entry in $state.Files.PSObject.Properties) {
                if ($entry.Name -cnotmatch $archivePattern -or $entry.Value -cnotmatch '^[A-F0-9]{64}$') {
                    throw 'Invalid backup inventory. Cleanup stopped.'
                }
                $inventory[$entry.Name] = $entry.Value
            }
        } else {
            # Enrollment considers only existing cloud files with a matching local archive.
            foreach ($local in (Get-AavsarArchives $Folder)) {
                $path = Join-Path $directory $local.Name
                if (Test-Path -LiteralPath $path -PathType Leaf) { $inventory[$local.Name] = Get-BackupHash $local.FullName }
            }
        }
        if ($Action -eq 'Apply') {
            $name = Split-Path -Leaf $Target
            if ($name -cnotmatch $archivePattern -or $Target -ne (Join-Path $directory $name) -or
                $Hash -cnotmatch '^[A-F0-9]{64}$') { throw 'Unexpected backup location or hash. Cleanup stopped.' }
            $inventory[$name] = $Hash
        }
        $now = [datetime]::UtcNow
        $plan = @(Get-RetentionPlan $directory $inventory $now)
        $expired = @($plan | Where-Object { $_.Expired })
        if ($Action -ne 'Apply') {
            Write-Host "OneDrive folder $directory"
            Write-Host 'Keep 30 days and at least the newest 7 matching, synced archives. Other files are ignored.'
            Write-Host "Matching archives $($plan.Count). Eligible for removal $($expired.Count). No files removed."
            foreach ($row in $plan) {
                $label = if ($row.Expired) { 'Would remove' } else { 'Keep' }
                Write-Host "$label  $($row.Name)"
            }
            if ($Action -eq 'Preview') { return }
            if ($enabled) { Write-Host 'Automatic OneDrive cleanup is already enabled.'; return }
            if (!$plan.Count) { throw 'No matching synced backups. Run option 2 and preview again.' }
            Write-Warning 'Deletions sync to OneDrive online and other devices. Local Aavsar backup retention is separate.'
            if ((Read-Host 'Type RETAIN to enable cleanup after future successful backups, or Enter to cancel') -cne 'RETAIN') {
                Write-Host 'Cancelled. No settings changed.'
                return
            }
            $matched = @{}
            foreach ($row in $plan) { $matched[$row.Name] = $inventory[$row.Name] }
            $inventory = $matched
        } else {
            if (!$plan.Count -or $plan[0].Name -cne $name) {
                throw 'Newest synced backup could not be confirmed. Cleanup stopped.'
            }
            foreach ($row in $expired) {
                # Recheck the bound folder, sync and bytes immediately before each removal.
                $checkedDir = Get-OneDriveBackupDirectory $binding
                $file = Get-Item -LiteralPath (Join-Path $checkedDir $row.Name) -Force -ErrorAction Stop
                if ($checkedDir -ne $directory -or $file.DirectoryName -ne $directory -or
                    $file.LastWriteTimeUtc -ge $now.AddDays(-30) -or !(Test-RetentionArchive $file $inventory[$row.Name])) {
                    throw 'A cleanup candidate changed. Cleanup stopped.'
                }
                Remove-Item -LiteralPath $file.FullName -ErrorAction Stop
                $inventory.Remove($row.Name)
                Write-Host "Removed expired OneDrive backup $($row.Name)"
            }
            Write-Host "OneDrive retention completed. Removed $($expired.Count) expired backups."
        }
        $record = @{ Version=1; Config=$config; Files=$inventory } | ConvertTo-Json -Depth 3 -Compress
        Save-AavsarSetting 'backup-retention' $record
        if ($Action -eq 'Enable') { Write-Host 'Automatic OneDrive cleanup enabled. No files removed today by setup.' }
    } finally { $lock.Dispose() }
}
