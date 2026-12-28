# Run from a dedicated PowerShell process. Never point fixture tests at the development database.
$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot\.."
$env:Path = "$env:ProgramFiles\PostgreSQL\16\bin;$env:Path"
$env:PGHOST = '127.0.0.1'
$env:PGHOSTADDR = '127.0.0.1'
$env:PGUSER = 'postgres'
$env:PGDATABASE = 'aavsar_db'
$env:PGPASSWORD = [guid]::NewGuid().ToString()
$env:DB_PASSWORD = [guid]::NewGuid().ToString()
$env:ZERNO_SECRET = [guid]::NewGuid().ToString()
$env:SERVER_ADDRESS = '127.0.0.1'
$env:ZERNO_MAIL_MODE = 'preview'
$env:SPRING_FLYWAY_ENABLED = 'false'
$probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$probe.Start()
try { $env:PGPORT = [string]$probe.LocalEndpoint.Port } finally { $probe.Stop() }
$env:DB_URL = "jdbc:postgresql://127.0.0.1:$($env:PGPORT)/aavsar_db"
$env:SPRING_DATASOURCE_URL = $env:DB_URL
$env:SPRING_DATASOURCE_PASSWORD = $env:DB_PASSWORD
$env:LOGGING_LEVEL_ROOT = 'WARN'
$target = (New-Item -ItemType Directory -Force -Path target).FullName
$root = Join-Path $target ("qa-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
$started = $false
function Assert-Step([string]$step) {
    if ($LASTEXITCODE -ne 0) { throw "$step failed ($LASTEXITCODE)" }
}
try {
    Set-Content -LiteralPath "$root\init" -Value $env:PGPASSWORD -Encoding ascii
    initdb.exe -N -D "$root\data" -U postgres -A scram-sha-256 --pwfile="$root\init" -E UTF8 --locale=C | Out-Null
    Assert-Step 'Initialize temporary PostgreSQL'
    Clear-Content -LiteralPath "$root\init"
    pg_ctl.exe -D "$root\data" -l "$root\postgres.log" -o "-p $env:PGPORT -F -h 127.0.0.1" -w start
    Assert-Step 'Start temporary PostgreSQL'
    $started = $true
    createdb.exe aavsar_db
    Assert-Step 'Create fixture database'
    $scripts = Get-ChildItem src/main/resources/db/migration/V*.sql | Sort-Object { [int]$_.Name.Split('_')[0].Substring(1) }
    foreach ($file in $scripts) {
        psql.exe -Xq -1 -v ON_ERROR_STOP=1 -f $file.FullName
        Assert-Step $file.Name
    }
    foreach ($role in 'platform','runtime') {
        $sql = Get-Content "scripts/create-$role.sql" -Raw
        $prompt = "\password aavsar_$role"
        if (!$sql.Contains($prompt)) { throw "Missing test role setup for $role" }
        $sql.Replace($prompt, "ALTER ROLE aavsar_$role PASSWORD '$env:DB_PASSWORD';") | psql.exe -Xq -w -v ON_ERROR_STOP=1
        Assert-Step "Create $role role"
    }
    $fixture = (Get-Content src/test/sql/tenant_isolation.sql -Raw) -split 'SET LOCAL ROLE'
    if ($fixture.Count -lt 2) { throw 'Missing tenant fixture boundary' }
    ($fixture[0] + "UPDATE tenants SET renewal_requested_at=now() WHERE name='Rose Hall'; COMMIT;") | psql.exe -Xq -w -v ON_ERROR_STOP=1
    Assert-Step 'Seed sample businesses'

    $env:SPRING_PROFILES_ACTIVE = 'platform'
    $env:SPRING_DATASOURCE_USERNAME = 'aavsar_platform'
    $env:AAVSAR_PLATFORM_FIXTURES = 'true'
    .\mvnw.cmd '-Dtest=PlatformTests' test
    $platformResult = $LASTEXITCODE

    $env:SPRING_PROFILES_ACTIVE = 'runtime'
    $env:SPRING_DATASOURCE_USERNAME = 'aavsar_runtime'
    $env:AAVSAR_PLATFORM_FIXTURES = 'false'
    $env:AAVSAR_TEST_FIXTURES = 'true'
    .\mvnw.cmd '-Dtest=!PlatformTests' test
    Assert-Step 'Runtime tests'
    if ($platformResult -ne 0) { throw 'Platform tests failed' }
} finally {
    if ($started) {
        pg_ctl.exe -D "$root\data" -m fast -w stop
        Assert-Step 'Stop temporary PostgreSQL'
    }
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ((Split-Path $resolved -Parent) -eq $target -and (Split-Path $resolved -Leaf) -match '^qa-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
