$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
$env:SPRING_PROFILES_ACTIVE = 'runtime'
$env:AAVSAR_DEPLOYMENT = 'local'
$env:DB_URL = 'jdbc:postgresql://127.0.0.1:5432/aavsar_db'
$env:DB_USERNAME = 'aavsar_runtime'
$env:SERVER_PORT = '8082'
$env:SERVER_ADDRESS = '127.0.0.1'
New-Item -ItemType Directory -Force target | Out-Null
$env:SPRING_DEVTOOLS_RESTART_ENABLED = 'false'
. "$PSScriptRoot/local-settings.ps1"
try {
    $env:DB_PASSWORD = Get-AavsarDatabasePassword aavsar_runtime
    & "$PSScriptRoot/mail-settings.ps1"
    .\mvnw.cmd -o spring-boot:run 2>&1 | Tee-Object -FilePath target/owner-runtime.log
} finally {
    Remove-Item Env:DB_PASSWORD,Env:ZERNO_MAIL_PASSWORD,Env:ZERNO_MAIL_USER,Env:ZERNO_MAIL_FROM,Env:ZERNO_MAIL_HOST,Env:ZERNO_MAIL_PORT,Env:ZERNO_MAIL_OWNER_URL,Env:ZERNO_MAIL_MODE -ErrorAction SilentlyContinue

}
