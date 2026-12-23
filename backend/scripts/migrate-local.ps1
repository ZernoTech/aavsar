# Run in a separate PowerShell process. Only the context test runs (no fixture data).
$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
$env:SPRING_PROFILES_ACTIVE = 'migration'
$env:DB_URL = 'jdbc:postgresql://127.0.0.1:5432/aavsar_db'
$env:DB_USERNAME = 'postgres'
New-Item -ItemType Directory -Force target | Out-Null
$secret = Read-Host 'Enter the postgres administrator password for local Aavsar migrations' -AsSecureString
try {
    $env:DB_PASSWORD = [Net.NetworkCredential]::new('postgres', $secret).Password
    .\mvnw.cmd -o "-Dtest=AavsarApplicationTests" test *> target/local-migration.log
    if ($LASTEXITCODE) { throw 'Migration check failed. See backend/target/local-migration.log.' }
    Write-Host 'Database migrations checked successfully.' -ForegroundColor Green
} finally {
    Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue
    $secret.Dispose()
}
