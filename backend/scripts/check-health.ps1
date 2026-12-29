param([switch]$Watch)
$ErrorActionPreference = 'Stop'

function Test-AavsarEndpoint([string]$name, [string]$url, [string]$kind) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $state = 'UNREACHABLE'
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 4 -MaximumRedirection 0
        $state = 'UNEXPECTED RESPONSE'
        if ($response.StatusCode -eq 200) {
            if ($kind -eq 'page') {
                if ($response.Content -match '<title>Aavsar' -and $response.Content -match 'id="root"') {
                    $state = 'UP'
                }
            } else {
                # Windows PowerShell 5.1 returns Actuator's vendor JSON as bytes.
                $content = $response.Content
                if ($content -is [byte[]]) { $content = [Text.Encoding]::UTF8.GetString($content) }
                $data = $content | ConvertFrom-Json
                if ($data.status -eq 'UP' -and ($kind -ne 'proxy' -or $data.application -eq 'Aavsar')) {
                    $state = 'UP'
                }
            }
        }
    } catch {
        if ($_.Exception.Response) { $state = "HTTP $([int]$_.Exception.Response.StatusCode)" }
    }
    $color = if ($state -eq 'UP') { 'Green' } else { 'Red' }
    Write-Host ('  {0,-30} {1,-22} {2,5} ms' -f $name, $state, $timer.ElapsedMilliseconds) -ForegroundColor $color
    return $state -eq 'UP'
}

do {
    Write-Host ("Aavsar local health check  " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
    $checks = @(
        Test-AavsarEndpoint 'Owner website' 'http://127.0.0.1:5173/' 'page'
        Test-AavsarEndpoint 'Website to owner API' 'http://127.0.0.1:5173/api/health' 'proxy'
        foreach ($service in @('Owner API', 'ZERNO Super Admin')) {
            $port = if ($service -eq 'Owner API') { 8082 } else { 8083 }
            $base = "http://127.0.0.1:$port/actuator/health"
            Test-AavsarEndpoint "$service live" "$base/liveness" 'probe'
            Test-AavsarEndpoint "$service ready" "$base/readiness" 'probe'
        }
    )
    if ($checks -contains $false) {
        Write-Host 'Check the service logs. If live is UP and ready stays down, check PostgreSQL and pool waits.' -ForegroundColor Yellow
    } else {
        Write-Host 'All six checks passed.' -ForegroundColor Green
    }
    if ($Watch) {
        Write-Host 'Checking again in 15 seconds. Press Ctrl+C to stop.'
        Start-Sleep -Seconds 15
    }
} while ($Watch)
if ($checks -contains $false) { exit 1 }
exit 0
