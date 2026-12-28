$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local-settings.ps1"
if (!(Test-Path "$settingsFolder\owner-mail.dpapi") -or
    !(Test-Path "$settingsFolder\aavsar_runtime.dpapi") -or
    !(Test-Path "$settingsFolder\aavsar_platform.dpapi")) {
    & "$PSScriptRoot/configure-local.ps1"
}
function Start-AavsarService([int]$port, [string]$script) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        Write-Host "Port $port is already in use. Skipping startup."
        return
    }
    # Keep interactive consoles available for credential retries and Ctrl+C.
    $service = Start-Process powershell.exe -WindowStyle Minimized -PassThru -ArgumentList @(
        '-NoProfile','-NoExit','-ExecutionPolicy','Bypass','-File',('"' + $script + '"'))
    # Both Maven processes compile into the same target directory.
    if ($port -eq 8082) {
        for ($i = 0; $i -lt 30; $i++) {
            if ($service.HasExited -or (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { break }
            Start-Sleep -Seconds 1
        }
    }
}
Start-AavsarService 8082 "$PSScriptRoot\start-runtime.ps1"
Start-AavsarService 8083 "$PSScriptRoot\start-platform.ps1"
if (!(Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath 'npm.cmd' -ArgumentList 'run','dev' -WorkingDirectory "$PSScriptRoot\..\..\frontend" -WindowStyle Minimized
}
