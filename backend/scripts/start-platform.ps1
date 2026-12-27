$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
$env:SPRING_PROFILES_ACTIVE = 'platform'
$env:DB_URL = 'jdbc:postgresql://127.0.0.1:5432/aavsar_db'
$env:SERVER_ADDRESS = '127.0.0.1'
$env:SERVER_PORT = '8083'
$secret = Read-Host 'Enter the aavsar_platform database password' -AsSecureString
try {
    $env:DB_PASSWORD = [Net.NetworkCredential]::new('', $secret).Password
    $env:ZERNO_SECRET = [guid]::NewGuid().ToString('N')
    Write-Host "Local dashboard http://127.0.0.1:8083/   Username: zerno   Password for this run: $env:ZERNO_SECRET" -ForegroundColor Cyan
    .\mvnw.cmd -o spring-boot:run *> target/platform.log
    if ($LASTEXITCODE) { throw 'See backend/target/platform.log' }
} finally {
    Remove-Item Env:DB_PASSWORD,Env:ZERNO_SECRET -ErrorAction SilentlyContinue
    $secret.Dispose()
}
