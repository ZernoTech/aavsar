$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
$env:SPRING_PROFILES_ACTIVE = 'runtime'
$env:DB_URL = 'jdbc:postgresql://127.0.0.1:5432/aavsar_db'
$env:DB_USERNAME = 'aavsar_runtime'
$env:SERVER_PORT = '8082'
$env:SERVER_ADDRESS = '127.0.0.1'
New-Item -ItemType Directory -Force target | Out-Null
$env:SPRING_DEVTOOLS_RESTART_ENABLED = 'false'
$secret = Read-Host 'Enter your existing aavsar_runtime database password' -AsSecureString
try {
    $env:DB_PASSWORD = [Net.NetworkCredential]::new('aavsar_runtime', $secret).Password
    .\mvnw.cmd -o spring-boot:run 2>&1 | Tee-Object -FilePath target/owner-runtime.log
} finally {
    Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue
    $secret.Dispose()
}
