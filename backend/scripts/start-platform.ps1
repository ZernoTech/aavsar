param([switch]$ChangePassword, [switch]$SetupOnly)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'This local launcher requires Windows DPAPI.' }
# Load the security cmdlets from this shell even when launched from PowerShell 7.
Import-Module "$PSHOME\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1" -ErrorAction Stop
$folder = Join-Path $env:LOCALAPPDATA 'ZERNO\Aavsar'
$file = Join-Path $folder 'platform-login.dpapi'
if ($ChangePassword -or !(Test-Path -LiteralPath $file)) {
    New-Item -ItemType Directory -Force -Path $folder | Out-Null
    while ($true) {
        $first = Read-Host 'Choose a new ZERNO browser password (8+ characters)' -AsSecureString
        try {
            if ($first.Length -lt 8 -or [string]::IsNullOrWhiteSpace([Net.NetworkCredential]::new('', $first).Password)) {
                Write-Warning 'Use at least 8 characters.'
                continue
            }
            $second = Read-Host 'Repeat the new ZERNO browser password' -AsSecureString
            try {
                if (![string]::Equals([Net.NetworkCredential]::new('', $first).Password, [Net.NetworkCredential]::new('', $second).Password, [StringComparison]::Ordinal)) {
                    Write-Warning 'Passwords differ. Try again.'
                    continue
                }
                $encrypted = ConvertFrom-SecureString $first -ErrorAction Stop
                Set-Content -LiteralPath $file -Value $encrypted -Encoding ASCII
                Write-Host 'Password saved for zerno. Takes effect on the next server start.'
                break
            } finally { $second.Dispose() }
        } finally { $first.Dispose() }
    }
}
if ($SetupOnly) { return }
Set-Location "$PSScriptRoot/.."
$env:SPRING_PROFILES_ACTIVE = 'platform'
$env:DB_URL = 'jdbc:postgresql://127.0.0.1:5432/aavsar_db'
$env:SERVER_ADDRESS = '127.0.0.1'
$env:ZERNO_LOCAL_LOGIN = "true"
$env:SERVER_PORT = '8083'
& "$PSScriptRoot/mail-settings.ps1"
$psql = Join-Path $env:ProgramFiles 'PostgreSQL\16\bin\psql.exe'
for ($attempt = 1; $attempt -le 3; $attempt++) {
    $secret = Read-Host 'Database password for aavsar_platform (separate from zerno and postgres)' -AsSecureString
    if (!(Test-Path $psql)) { break }
    try {
        $env:PGPASSWORD = [Net.NetworkCredential]::new('', $secret).Password
        & $psql -X -w -h 127.0.0.1 -p 5432 -U aavsar_platform -d aavsar_db -c 'SELECT 1' | Out-Null
        if ($LASTEXITCODE -eq 0) { break }
    } finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
    $secret.Dispose()
    if ($attempt -eq 3) { throw 'Platform database login failed. Server not started.' }
    Write-Warning 'Database connection failed. Check the error above and try again.'
}
try {
    $env:DB_PASSWORD = [Net.NetworkCredential]::new('', $secret).Password
    $login = ConvertTo-SecureString (Get-Content -LiteralPath $file -Raw).Trim()
    try { $env:ZERNO_SECRET = [Net.NetworkCredential]::new('', $login).Password }
    finally { $login.Dispose() }
    Write-Host 'Local dashboard http://127.0.0.1:8083/   Username: zerno   Use your saved browser password.' -ForegroundColor Cyan
    .\mvnw.cmd -o spring-boot:run *> target/platform.log
    if ($LASTEXITCODE) { throw 'See backend/target/platform.log' }
} finally {
    Remove-Item Env:ZERNO_LOCAL_LOGIN,Env:DB_PASSWORD,Env:ZERNO_SECRET,Env:ZERNO_MAIL_PASSWORD,Env:ZERNO_MAIL_USER,Env:ZERNO_MAIL_FROM,Env:ZERNO_MAIL_HOST,Env:ZERNO_MAIL_PORT,Env:ZERNO_MAIL_OWNER_URL,Env:ZERNO_MAIL_MODE -ErrorAction SilentlyContinue
    $secret.Dispose()
}
