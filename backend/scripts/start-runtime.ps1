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
    $psql = Join-Path $env:ProgramFiles 'PostgreSQL\16\bin\psql.exe'
    if (Test-Path $psql) {
        $previous = $env:PGPASSWORD
        try {
            for ($attempt=1; $attempt -le 3; $attempt++) {
                $env:PGPASSWORD = $env:DB_PASSWORD
                & $psql -X -w -h 127.0.0.1 -p 5432 -U aavsar_runtime -d aavsar_db -c 'SELECT current_user'
                if ($LASTEXITCODE -eq 0) { break }
                if ($attempt -eq 3) { throw 'Database connection failed. Owner server did not start.' }
                $secret.Dispose()
                $secret = Read-Host 'Retry the aavsar_runtime database password' -AsSecureString
                $env:DB_PASSWORD = [Net.NetworkCredential]::new('aavsar_runtime', $secret).Password
            }
        } finally {
            $env:PGPASSWORD = $previous
        }
    }
    & "$PSScriptRoot/mail-settings.ps1"
    .\mvnw.cmd -o spring-boot:run 2>&1 | Tee-Object -FilePath target/owner-runtime.log
} finally {
    Remove-Item Env:DB_PASSWORD,Env:ZERNO_MAIL_PASSWORD,Env:ZERNO_MAIL_USER,Env:ZERNO_MAIL_FROM,Env:ZERNO_MAIL_HOST,Env:ZERNO_MAIL_PORT,Env:ZERNO_MAIL_OWNER_URL,Env:ZERNO_MAIL_MODE -ErrorAction SilentlyContinue
    $secret.Dispose()
}
