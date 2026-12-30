# Only for the disposable cluster created by check.ps1.
function Get-StagingPort {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $listener.Start()
    try {
        $port = $listener.LocalEndpoint.Port
        if ($port -in 5432,5173,5174,8080,8082,8083) { throw 'Reserved local port selected.' }
        return $port
    } finally { $listener.Stop() }
}

function Start-StagingDatabase {
    # Do not pipe pg_ctl output. The detached Windows server inherits its handles.
    & "$tools\pg_ctl.exe" -D "$root\data" -l "$root\postgres.log" -o "-p $env:PGPORT -h 127.0.0.1" -w start
    if ($LASTEXITCODE) { throw 'Temporary PostgreSQL startup failed.' }
}

function Stop-StagingDatabase {
    if (Test-Path -LiteralPath "$root\data\postmaster.pid") {
        & "$tools\pg_ctl.exe" -D "$root\data" -m fast -w stop
        if ($LASTEXITCODE) { throw 'Could not stop temporary PostgreSQL. Workspace retained.' }
    }
}

function Start-StagingService([string]$profile, [int]$port, [string]$password) {
    $env:SPRING_PROFILES_ACTIVE = $profile
    $env:SERVER_PORT = "$port"
    $env:DB_PASSWORD = $password
    $env:AAVSAR_METRICS_TOKEN = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $env:SERVER_SERVLET_SESSION_COOKIE_NAME = "STAGE$profile"
    $env:SERVER_SERVLET_SESSION_COOKIE_SECURE = if ($profile -eq 'runtime') { 'true' } else { 'false' }
    $env:LOCALAPPDATA = $root
    if ($profile -eq 'platform') { $env:ZERNO_SECRET = $operatorSecret }
    try {
        $process = Start-Process java.exe -ArgumentList '-jar','app.jar' -WorkingDirectory $root -PassThru -WindowStyle Hidden `
            -RedirectStandardOutput "$root\$profile.log" -RedirectStandardError "$root\$profile.err"
        return @{ Name=$profile; Port=$port; Process=$process; Token=$env:AAVSAR_METRICS_TOKEN }
    } finally {
        $env:LOCALAPPDATA = $originalAppData
        Remove-Item Env:DB_PASSWORD,Env:ZERNO_SECRET,Env:AAVSAR_METRICS_TOKEN -ErrorAction SilentlyContinue
    }
}

function Test-StagingProbe($service, [string]$probe, [int]$status) {
    $url = "http://127.0.0.1:$($service.Port)/actuator/health/$probe"
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $url -MaximumRedirection 0 -TimeoutSec 3
        $body = $response.Content
        if ($body -is [byte[]]) { $body = [Text.Encoding]::UTF8.GetString($body) }
        return $status -eq 200 -and $response.StatusCode -eq 200 -and ($body | ConvertFrom-Json).status -eq 'UP'
    } catch {
        return $status -eq 503 -and [int]$_.Exception.Response.StatusCode -eq 503
    }
}

function Wait-StagingHealth([int]$readiness) {
    $deadline = [DateTime]::UtcNow.AddSeconds(100)
    foreach ($service in $services) {
        do {
            if ($service.Process.HasExited) { throw "$($service.Name) service exited during the rehearsal." }
            if ((Test-StagingProbe $service 'readiness' $readiness) -and (Test-StagingProbe $service 'liveness' 200)) {
                Write-Host "  $($service.Name) liveness 200, readiness $readiness"
                break
            }
            if ([DateTime]::UtcNow -ge $deadline) { throw "$($service.Name) failed the health check." }
            Start-Sleep -Seconds 1
        } while ($true)
    }
}

function Test-StagingMetrics {
    foreach ($service in $services) {
        $url = "http://127.0.0.1:$($service.Port)/actuator/prometheus"
        $other = $services | Where-Object { $_.Name -ne $service.Name }
        foreach ($headers in @(@{}, @{Authorization="Bearer $($other.Token)"})) {
            try {
                Invoke-WebRequest -UseBasicParsing -Uri $url -Headers $headers -MaximumRedirection 0 -TimeoutSec 5 | Out-Null
                throw 'Metrics were accessible without the matching service token.'
            } catch {
                if ([int]$_.Exception.Response.StatusCode -ne 403) { throw }
            }
        }
        $metrics = Invoke-WebRequest -UseBasicParsing -Uri $url -Headers @{Authorization="Bearer $($service.Token)"} -MaximumRedirection 0 -TimeoutSec 5
        if ($metrics.Content -notmatch 'aavsar_database_ready[^{\r\n]*\{[^}]+\}\s+1(\.0)?\s') {
            throw "Missing database-ready metric for $($service.Name)."
        }
    }
    Write-Host '  Private metrics and separate service tokens passed.'
}
