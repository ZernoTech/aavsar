$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local-settings.ps1"
Write-Host 'Save local startup settings for this Windows account. Use the existing database passwords.'
Get-AavsarDatabasePassword aavsar_runtime | Out-Null
Get-AavsarDatabasePassword aavsar_platform | Out-Null
try {
    & "$PSScriptRoot/mail-settings.ps1" -Configure
    Write-Host 'Setup complete. Saved settings apply at the next startup.' -ForegroundColor Green
} finally {
    Remove-Item Env:ZERNO_MAIL_PASSWORD,Env:ZERNO_MAIL_USER,Env:ZERNO_MAIL_FROM,Env:ZERNO_MAIL_MODE,Env:ZERNO_MAIL_HOST,Env:ZERNO_MAIL_PORT,Env:ZERNO_MAIL_OWNER_URL -ErrorAction SilentlyContinue
}
