if ($env:OS -ne 'Windows_NT') { throw 'Local credentials require Windows.' }
Import-Module "$PSHOME\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1" -ErrorAction Stop
$settingsFolder = Join-Path $env:LOCALAPPDATA 'ZERNO\Aavsar'
New-Item -ItemType Directory -Force -Path $settingsFolder | Out-Null

function Save-AavsarSetting([string]$key, [string]$value) {
    $path = Join-Path $settingsFolder "$key.dpapi"
    $secureValue = ConvertTo-SecureString -String $value -AsPlainText -Force
    try {
        $encrypted = ConvertFrom-SecureString -SecureString $secureValue -ErrorAction Stop
        $temp = Join-Path $settingsFolder ([guid]::NewGuid().ToString('N'))
        [IO.File]::WriteAllText($temp, $encrypted, [Text.Encoding]::ASCII)
        Move-Item -LiteralPath $temp -Destination $path -Force
    } finally { $secureValue.Dispose() }
}

function Read-AavsarSetting([string]$key) {
    $path = Join-Path $settingsFolder "$key.dpapi"
    if (!(Test-Path -LiteralPath $path)) { return }
    try {
        $secureValue = ConvertTo-SecureString -String ([IO.File]::ReadAllText($path)) -ErrorAction Stop
        try { return [Net.NetworkCredential]::new('', $secureValue).Password }
        finally { $secureValue.Dispose() }
    } catch { Write-Warning "Cannot unlock $key. Please enter the settings again." }
}

function Get-AavsarDatabasePassword([ValidateSet('aavsar_platform','aavsar_runtime')][string]$role) {
    $psql = Join-Path $env:ProgramFiles 'PostgreSQL\16\bin\psql.exe'
    if (!(Test-Path -LiteralPath $psql)) { throw 'PostgreSQL 16 psql.exe is required for local setup.' }
    $candidate = Read-AavsarSetting $role
    $saved = !!$candidate
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        if (!$candidate) {
            $secret = Read-Host "Enter your existing $role database password" -AsSecureString
            try { $candidate = [Net.NetworkCredential]::new('', $secret).Password }
            finally { $secret.Dispose() }
        }
        if (!$candidate) { continue }
        $previous = $env:PGPASSWORD
        try {
            $env:PGPASSWORD = $candidate
            & $psql -X -w -h 127.0.0.1 -p 5432 -U $role -d aavsar_db -c 'SELECT 1' | Out-Null
            if ($LASTEXITCODE -eq 0) {
                if (!$saved) { Save-AavsarSetting $role $candidate }
                Write-Host "$role database login verified."
                return $candidate
            }
        } finally { $env:PGPASSWORD = $previous }
        $candidate = $null
        $saved = $false
    }
    throw "Could not verify $role. Check PostgreSQL and retry."
}
