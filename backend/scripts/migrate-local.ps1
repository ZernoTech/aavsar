# Run in a separate PowerShell process. Only the context test runs (no fixture data).
param([switch]$SetupPlatform)
$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
$env:SPRING_PROFILES_ACTIVE = 'migration'
$env:DB_URL = 'jdbc:postgresql://127.0.0.1:5432/aavsar_db'
$env:DB_USERNAME = 'postgres'
New-Item -ItemType Directory -Force target | Out-Null
$secret = Read-Host 'Enter the postgres administrator password for local Aavsar migrations' -AsSecureString
try {
    $env:DB_PASSWORD = [Net.NetworkCredential]::new('postgres', $secret).Password
    if ($SetupPlatform) {
        $psql = Join-Path $env:ProgramFiles 'PostgreSQL\16\bin\psql.exe'
        $env:PGPASSWORD = $env:DB_PASSWORD
        try {
            & $psql -X -w -h 127.0.0.1 -U postgres -d aavsar_db -c 'SELECT current_user'
            if ($LASTEXITCODE) { throw 'Administrator connection failed. No migration started.' }
        } finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
    }
    .\mvnw.cmd -o "-Dtest=AavsarApplicationTests" test *> target/local-migration.log
    if ($LASTEXITCODE) { throw 'Migration check failed. See backend/target/local-migration.log.' }
    Write-Host 'Database migrations checked successfully.' -ForegroundColor Green
    if ($SetupPlatform) {
        $env:PGPASSWORD = $env:DB_PASSWORD
        try {
            Write-Host 'Create a NEW aavsar_platform database password. Enter it twice.'
            & $psql -X -w -h 127.0.0.1 -U postgres -d aavsar_db -f scripts/create-platform.sql
            if ($LASTEXITCODE) { throw 'Platform database setup failed.' }
        } finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
    }
} finally {
    Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue
    $secret.Dispose()
}
