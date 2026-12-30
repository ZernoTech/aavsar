. "$PSScriptRoot\heartbeat.ps1"

# Task Scheduler runs without the web services. Reuse the Windows-protected
# ZERNO mail profile without prompting or putting credentials in child processes.
function Get-BackupMailProfile {
    try {
        $profileData = Read-AavsarSetting 'owner-mail' | ConvertFrom-Json -ErrorAction Stop
        if ($profileData.mode -eq 'smtp' -and $profileData.password.Length -eq 16 -and
            $profileData.sender -match '^[^@\s<>;,]+@[^@\s<>;,]+\.[a-z]{2,}$') {
            return $profileData
        }
    } catch { return }
}

function Submit-BackupMail($mail, [string]$subject, [string]$body) {
    $client = [Net.Mail.SmtpClient]::new('smtp.gmail.com',587)
    $message = [Net.Mail.MailMessage]::new()
    try {
        $client.DeliveryMethod = [Net.Mail.SmtpDeliveryMethod]::Network
        $client.EnableSsl = $true
        $client.Timeout = 20000
        $client.Credentials = [Net.NetworkCredential]::new($mail.sender, $mail.password)
        $message.From = [Net.Mail.MailAddress]::new($mail.sender,'ZERNO Technologies')
        $message.To.Add($message.From)
        $message.Subject = $subject
        $message.Body = $body
        $client.Send($message)
    } finally {
        $message.Dispose()
        $client.Dispose()
    }
}

function Send-BackupAlert([ValidateSet('Database','OneDrive','Monitor','Retention','Test')] [string]$kind,
                          [datetime]$occurred = [DateTime]::UtcNow) {
    $mail = Get-BackupMailProfile
    if (!$mail) { throw 'Configure Gmail in Aavsar local settings for this Windows account. Preview mode cannot send alerts.' }
    # Only fixed text and a timestamp leave the machine. Never include raw exceptions.
    switch ($kind) {
        'Database' {
            $subject = 'Database backup job failed'
            $body = 'Check PostgreSQL, disk space and backup settings. Open Aavsar Backup.cmd and press 1 for status, then 2 to retry the backup and restore checks.'
        }
        'OneDrive' {
            $subject = 'OneDrive replication failed or sync unconfirmed'
            $body = 'The local backup passed its restore checks. Check the OneDrive account, sync status, available storage and latest file online. Open Aavsar Backup.cmd and press 1 for status, then 2 to retry.'
        }
        'Monitor' {
            $subject = 'Backup completed but monitoring signal failed'
            $body = 'Check connectivity and the private check settings on Healthchecks.io. Open Aavsar Backup.cmd and press 1 for status. Use option 2 for a fresh backup and signal.'
        }
        'Retention' {
            $subject = 'OneDrive backup cleanup needs attention'
            $body = 'The backup succeeded. Check the OneDrive folder and run the retention preview in Aavsar Backup.cmd with P before retrying.'
        }
        'Test' {
            $subject = 'TEST - Backup email alerts'
            $body = 'This is a delivery test for database backup and OneDrive failure alerts. No backup or restore was performed by this test.'
        }
    }
    $when = $occurred.ToUniversalTime().ToString('u')
    try { Submit-BackupMail $mail "[ZERNO Aavsar] $subject" ("$subject at $when" + [Environment]::NewLine + $body) }
    catch { throw 'ZERNO email could not be submitted. Check connectivity and the saved Gmail app password.' }
}

function Show-BackupAlertStatus {
    if (Get-BackupMailProfile) { Write-Host 'Failure alerts use the saved ZERNO Gmail inbox. Press A in the menu to test delivery.' }
    else { Write-Warning 'Failure email unavailable. Check saved Gmail settings.' }
    foreach ($kind in 'Database','OneDrive','Monitor','Retention') {
        if (Test-Path -LiteralPath "$settingsFolder\backup-alert-$kind.pending") {
            Write-Warning "$kind alert awaiting email delivery. The next backup will retry."
        }
    }
}

function Update-BackupAlerts([string]$failure) {
    # Coalesce unsent alerts by type. Empty marker files contain no error details.
    foreach ($kind in 'Database','OneDrive','Monitor','Retention') {
        $path = "$settingsFolder\backup-alert-$kind.pending"
        $when = [DateTime]::UtcNow
        try {
            if (Test-Path -LiteralPath $path) { $when = (Get-Item -LiteralPath $path).LastWriteTimeUtc }
            elseif ($failure -eq $kind) { [IO.File]::Open($path,'CreateNew','Write','None').Dispose() }
            else { continue }
        } catch {
            Write-Warning "Unable to maintain the $kind alert marker."
            if ($failure -ne $kind) { continue }
        }
        try { Send-BackupAlert $kind $when }
        catch {
            Write-Warning "$kind failure email could not be sent. Check the saved ZERNO Gmail settings and network."
            continue
        }
        Write-Host "Submitted $kind alert to ZERNO."
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -ErrorAction SilentlyContinue }
    }
}

function Invoke-MonitoredBackup([scriptblock]$operation) {
    $failure = $null
    $stage = 'Database'
    try {
        $replica = @{}
        & $operation $replica
        # Report only fresh backups that passed restore and any enabled sync checks.
        $stage = 'Monitor'
        Send-BackupHeartbeat
        # Retention is maintenance. A cleanup failure must not hide a healthy backup.
        if ($replica.Target) {
            $stage = 'Retention'
            Invoke-OneDriveRetention -Action Apply @replica
        }
    }
    catch {
        $failure = if ($_.Exception.Data['AavsarFailure'] -eq 'OneDrive') { 'OneDrive' } else { $stage }
        throw
    } finally {
        # Delivery issues must never mask the original exception or change the task result.
        try { Update-BackupAlerts $failure }
        catch { Write-Warning 'Could not process backup alerts. Check Aavsar backup status.' }
    }
}
