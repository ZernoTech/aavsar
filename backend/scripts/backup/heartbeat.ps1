# The private URL identifies a single Healthchecks.io check. Never log it or
# accept an arbitrary destination, redirect, query string or action suffix.
function Test-BackupPingUrl([string]$url) {
    return $url -cmatch '\Ahttps://hc-ping\.com/[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}\z'
}

function Set-BackupMonitor([switch]$Disable) {
    $setting = Join-Path $settingsFolder 'backup-monitor.dpapi'
    $receipt = Join-Path $settingsFolder 'backup-monitor.ok'
    if ($Disable) {
        Write-Host 'Pause the check on Healthchecks.io first. Stopping local signals alone will trigger missed backup alerts.'
        if ((Read-Host 'Type DISABLE to remove the local connection') -ceq 'DISABLE') {
            foreach ($path in $setting,$receipt) {
                if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
            }
            Write-Host 'Local connection removed. The daily backup task is unchanged.'
        }
        return $false
    }
    Write-Host 'Create a Healthchecks.io check for 0 20 * * * in the Windows task time zone with 1 hour grace.'
    Write-Host 'Enable email notifications for the check. Keep the UUID ping URL private.'
    if (Test-Path -LiteralPath $setting) {
        Write-Warning 'Replacing a connection stops signals to the previous check. Pause the previous check if retiring it.'
    }
    $url = (Read-PrivateText 'Paste the HTTPS ping URL from hc-ping.com (hidden), or press Enter to cancel').Trim()
    if (!$url) { return $false }
    if (!(Test-BackupPingUrl $url)) { throw 'Use the full https://hc-ping.com/ UUID ping URL from the check.' }
    Write-Host 'This saves the connection for this Windows account and runs a real backup now.'
    Write-Host 'After each successful backup, Healthchecks.io receives an empty HTTPS request and can see the time and source IP.'
    if ((Read-Host 'Type ENABLE to continue, or press Enter to cancel') -cne 'ENABLE') { return $false }
    if (Test-Path -LiteralPath $receipt) { Remove-Item -LiteralPath $receipt }
    Save-AavsarSetting 'backup-monitor' $url
    Write-Host 'Connection saved. Check that the first backup appears as Up on Healthchecks.io.'
    return $true
}

function Show-BackupMonitor {
    if (!(Test-Path -LiteralPath "$settingsFolder\backup-monitor.dpapi")) {
        Write-Host 'Independent monitoring is off. Press B in the menu to connect Healthchecks.io.'
        return
    }
    if (!(Test-BackupPingUrl (Read-AavsarSetting 'backup-monitor'))) {
        Write-Warning 'The private monitor setting is unavailable. Reconnect with B.'
        return
    }
    $receipt = Get-Item -LiteralPath "$settingsFolder\backup-monitor.ok" -ErrorAction SilentlyContinue
    if (!$receipt) { Write-Warning 'No accepted backup signal recorded yet. Run option 2 and check Healthchecks.io.' }
    else {
        Write-Host "Last backup signal accepted by Healthchecks.io at $($receipt.LastWriteTime) local time."
        if ($receipt.LastWriteTimeUtc -lt [datetime]::UtcNow.AddHours(-25)) {
            Write-Warning 'No confirmed backup signal in over 25 hours. Check the task and Healthchecks.io.'
        }
    }
}

function New-BackupPingClient {
    Add-Type -AssemblyName System.Net.Http
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $handler.UseCookies = $false
    $client = [Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(8)
    $client.MaxResponseContentBufferSize = 1024
    return $client
}

function Submit-BackupPing([string]$url) {
    $client = New-BackupPingClient
    try {
        $response = $client.PostAsync($url, $null).GetAwaiter().GetResult()
        try {
            # Unknown or rate-limited checks can also return HTTP 200.
            return [int]$response.StatusCode -eq 200 -and $response.Content.ReadAsStringAsync().GetAwaiter().GetResult().Trim() -ceq 'OK'
        } finally { $response.Dispose() }
    } finally { $client.Dispose() }
}

function Send-BackupHeartbeat {
    if (!(Test-Path -LiteralPath "$settingsFolder\backup-monitor.dpapi")) { return }
    $url = Read-AavsarSetting 'backup-monitor'
    if (!(Test-BackupPingUrl $url)) { throw 'Cannot read the backup monitor connection. Reconnect with B.' }
    for ($attempt=1; $attempt -le 3; $attempt++) {
        # Suppress transport exceptions because they may contain the private address.
        try { $accepted = Submit-BackupPing $url } catch { $accepted = $false }
        if ($accepted) {
            Write-Host 'Healthchecks.io accepted the verified backup signal.' -ForegroundColor Green
            try { [IO.File]::WriteAllText("$settingsFolder\backup-monitor.ok",'') }
            catch { Write-Warning 'Unable to record the local confirmation time.' }
            return
        }
        if ($attempt -lt 3) { Start-Sleep -Seconds $attempt }
    }
    throw 'Backup completed but Healthchecks.io did not confirm the signal. Check the network and monitor settings.'
}
