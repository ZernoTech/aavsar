# Run from a dedicated PowerShell process. Never point fixture tests at the development database.
param([switch]$PerformanceOnly, [switch]$ConcurrentOnly, [switch]$ProfileSql, [switch]$BackupOnly,
      [switch]$Extended, [switch]$HostedOnly, [ValidateRange(1,32)][int]$PoolSize,
      [string]$PostgresBin = "$env:ProgramFiles\PostgreSQL\16\bin")
$ErrorActionPreference = 'Stop'
if ($HostedOnly -and ($PerformanceOnly -or $ConcurrentOnly -or $BackupOnly)) { throw 'Run the hosted JAR test separately.' }
if ($BackupOnly -and ($PerformanceOnly -or $ConcurrentOnly)) { throw 'Run the backup drill separately.' }
if ($PerformanceOnly -and $ConcurrentOnly) { throw 'Choose one performance suite per run.' }
if ($ProfileSql -and !$PerformanceOnly) { throw 'Use -ProfileSql with -PerformanceOnly.' }
if (($Extended -or $PoolSize) -and !$ConcurrentOnly) { throw 'Use -Extended or -PoolSize with -ConcurrentOnly.' }
if ($MyInvocation.InvocationName -eq '.') { throw 'Run the test launcher in a separate process.' }
Get-ChildItem Env: | Where-Object {
    $_.Name -match '^(PG|DB_|SPRING_|SERVER_|MANAGEMENT_|ZERNO_|AAVSAR_|FLYWAY_|LOGGING_|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS)'
} | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
Set-Location "$PSScriptRoot\.."
$PostgresBin = (Resolve-Path -LiteralPath $PostgresBin).Path
foreach ($program in 'postgres','psql','pg_ctl','initdb','createdb','pg_dump','pg_restore') {
    if (!(Test-Path -LiteralPath "$PostgresBin\$program.exe" -PathType Leaf)) { throw "Missing fixture tool $program." }
}
$env:Path = "$PostgresBin;$env:Path"
$env:AAVSAR_DEPLOYMENT = 'local'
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
function Assert-SchemaRefused([string]$role, [string]$case, [string]$change, [string]$expected) {
    # Edit only this transaction in the disposable cluster. Disconnect rolls it back on error.
    $sql = Get-Content -Raw -LiteralPath "$PSScriptRoot\create-$role.sql"
    $sql = $sql.Replace('BEGIN;', "BEGIN; $change").Replace("\password aavsar_$role", 'SELECT 1/0;')
    Push-Location -LiteralPath $PSScriptRoot
    try {
        $ErrorActionPreference = 'Continue'
        $output = $sql | psql.exe -Xqw -v ON_ERROR_STOP=1 2>&1
        $exitCode = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
        if ($exitCode -ne 3 -or !($output -join ' ').Contains($expected)) {
            throw "Expected $role preflight refusal for $case."
        }
        $count = psql.exe -XAtw -c "SELECT count(*) FROM pg_roles WHERE rolname IN ('aavsar_runtime','aavsar_platform')"
        if ($LASTEXITCODE -or $count -ne '0') { throw 'Unexpected role after failed setup.' }
        Write-Host "Schema refusal passed for $role ($case)."
    } finally { Pop-Location }
}
try {
    Set-Content -LiteralPath "$root\init" -Value $env:PGPASSWORD -Encoding ascii
    initdb.exe -N -D "$root\data" -U postgres -A scram-sha-256 --pwfile="$root\init" -E UTF8 --locale=C | Out-Null
    Assert-Step 'Initialize temporary PostgreSQL'
    Clear-Content -LiteralPath "$root\init"
    $serverOptions = "-p $env:PGPORT -h 127.0.0.1"
    if ($ProfileSql) { $serverOptions += ' -c shared_preload_libraries=pg_stat_statements' }
    # Keep normal write durability during the concurrent booking race.
    if (!$ConcurrentOnly) { $serverOptions += ' -F' }
    pg_ctl.exe -D "$root\data" -l "$root\postgres.log" -o $serverOptions -w start
    Assert-Step 'Start temporary PostgreSQL'
    $started = $true
    createdb.exe aavsar_db
    Assert-Step 'Create fixture database'
    $data = psql.exe -XAtw -c 'SHOW data_directory'
    if ($LASTEXITCODE -or !$data -or [IO.Path]::GetFullPath($data) -ne "$root\data") {
        throw 'Unexpected fixture PostgreSQL directory.'
    }
    Assert-SchemaRefused 'runtime' 'no history' '' 'Missing Aavsar Flyway history'
    # Use the same migration path as staging. Never synthesize a successful history.
    $env:SPRING_PROFILES_ACTIVE = 'migration'
    $env:SPRING_FLYWAY_ENABLED = 'true'
    $env:SPRING_DATASOURCE_USERNAME = 'postgres'
    $env:SPRING_DATASOURCE_PASSWORD = $env:PGPASSWORD
    try {
        .\mvnw.cmd -o -q '-Dtest=AavsarApplicationTests' test
        Assert-Step 'Migrate the fixture with Flyway'
    } finally {
        $env:SPRING_FLYWAY_ENABLED = 'false'
        $env:SPRING_DATASOURCE_PASSWORD = $env:DB_PASSWORD
        Remove-Item Env:SPRING_DATASOURCE_USERNAME,Env:SPRING_PROFILES_ACTIVE
    }
    $reason = 'Unexpected Aavsar schema'
    Assert-SchemaRefused 'runtime' 'previous version' "DELETE FROM public.flyway_schema_history WHERE version='37';" $reason
    Assert-SchemaRefused 'platform' 'missing version' "DELETE FROM public.flyway_schema_history WHERE version='32';" $reason
    Assert-SchemaRefused 'runtime' 'failed migration' "UPDATE public.flyway_schema_history SET success=false WHERE version='36';" $reason
    Assert-SchemaRefused 'platform' 'different release' "UPDATE public.flyway_schema_history SET version='38' WHERE version='37';" $reason
    Assert-SchemaRefused 'runtime' 'missing object' 'ALTER TABLE public.owner_auth_history RENAME TO hidden_for_test;' $reason
    foreach ($role in 'platform','runtime') {
        $sql = Get-Content "scripts/create-$role.sql" -Raw
        $prompt = "\password aavsar_$role"
        if (!$sql.Contains($prompt)) { throw "Missing test role setup for $role" }
        Push-Location -LiteralPath $PSScriptRoot
        try {
            $sql.Replace($prompt, "ALTER ROLE aavsar_$role PASSWORD '$env:DB_PASSWORD';") | psql.exe -Xq -w -v ON_ERROR_STOP=1
        } finally { Pop-Location }
        Assert-Step "Create $role role"
    }
    Write-Host 'Successful Flyway revision accepted for both roles.'
    # Exercise the reader assertions and ROLLBACK before using the seed for HTTP tests.
    psql.exe -Xq -w -v ON_ERROR_STOP=1 -f src/test/sql/tenant_isolation.sql
    Assert-Step 'Check membership isolation'
    $fixture = (Get-Content src/test/sql/tenant_isolation.sql -Raw) -split 'SET LOCAL ROLE'
    if ($fixture.Count -lt 2) { throw 'Missing tenant fixture boundary' }
    ($fixture[0] + "UPDATE tenants SET renewal_requested_at=now() WHERE name='Rose Hall'; COMMIT;") | psql.exe -Xq -w -v ON_ERROR_STOP=1
    Assert-Step 'Seed sample businesses'
    psql.exe -Xq -w -v ON_ERROR_STOP=1 -f src/test/sql/authorization.sql
    Assert-Step 'Check service grants and runtime tenant isolation'
    Write-Host 'Membership, service grants, row isolation and reused connection checks passed.'

    if ($HostedOnly) {
        .\mvnw.cmd -o -B '-DskipTests' package
        Assert-Step 'Package the release JAR'
        $env:AAVSAR_HOSTED_CHECK = 'true'
        $env:AAVSAR_HOSTED_ROOT = $root
        .\mvnw.cmd -o -B '-Dtest=HostedServiceTests' test
        Assert-Step 'Test the release JAR on loopback'
        return
    }

    if ($PerformanceOnly -or $ConcurrentOnly -or $BackupOnly) {
        psql.exe -Xq -w -1 -v ON_ERROR_STOP=1 -f src/test/sql/report_load.sql
        Assert-Step 'Seed performance fixtures'
        if ($BackupOnly) {
            psql.exe -Xq -w -1 -v ON_ERROR_STOP=1 -f src/test/sql/seed_recovery_privacy.sql
            Assert-Step 'Seed synthetic credentials for offline closure replay'
            psql.exe -Xq -w -v ON_ERROR_STOP=1 -c 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM aavsar_test_reader; REVOKE USAGE ON SCHEMA public FROM aavsar_test_reader;'
            Assert-Step 'Exclude test grants from the restore'
            & "$PSScriptRoot\backup\test-backup.ps1" -Root $root -PostgresBin $PostgresBin
            return
        }
        $env:SPRING_PROFILES_ACTIVE = 'runtime'
        $env:SPRING_DATASOURCE_USERNAME = 'aavsar_runtime'
        if ($ConcurrentOnly) {
            $env:AAVSAR_LOAD_USERS = if ($Extended) { '50' } else { '12' }
            if ($PoolSize) { $env:SPRING_DATASOURCE_HIKARI_MAXIMUM_POOL_SIZE = "$PoolSize" }
            psql.exe -Xq -w -1 -v ON_ERROR_STOP=1 -v "users=$env:AAVSAR_LOAD_USERS" -f src/test/sql/concurrent_load.sql
            Assert-Step 'Seed concurrent users and competing enquiries'
            $env:AAVSAR_CONCURRENT_FIXTURES = 'true'
            .\mvnw.cmd -o '-Dtest=ConcurrentWorkspaceTests' test
        } else {
            if ($ProfileSql) {
                psql.exe -Xq -w -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION pg_stat_statements'
                Assert-Step 'Enable statement timing on temporary PostgreSQL'
            }
            $env:AAVSAR_PERFORMANCE_FIXTURES = 'true'
            .\mvnw.cmd -o '-Dtest=ReportPerformanceTests' test
        }
        Assert-Step 'Performance checks'
        if ($ProfileSql) {
            @'
SELECT calls, round(mean_exec_time::numeric,2) AS mean_ms, round(total_exec_time::numeric,2) AS total_ms,
       shared_blks_hit / calls AS hits_per_call, left(regexp_replace(query,'\s+', ' ', 'g'),80) AS statement
FROM pg_stat_statements
WHERE userid='aavsar_runtime'::regrole AND calls >= 5
ORDER BY total_exec_time DESC LIMIT 18;
'@ | psql.exe -X -w -v ON_ERROR_STOP=1
            Assert-Step 'Read statement timing'
        }
        return
    }

    $env:SPRING_PROFILES_ACTIVE = 'platform'
    $env:SPRING_DATASOURCE_USERNAME = 'aavsar_platform'
    $env:AAVSAR_PLATFORM_FIXTURES = 'true'
    .\mvnw.cmd '-Dtest=PlatformTests' test
    $platformResult = $LASTEXITCODE

    $env:SPRING_PROFILES_ACTIVE = 'runtime'
    $env:SPRING_DATASOURCE_USERNAME = 'aavsar_runtime'
    $env:AAVSAR_PLATFORM_FIXTURES = 'false'
    $env:AAVSAR_TEST_FIXTURES = 'true'
    .\mvnw.cmd '-Dtest=!PlatformTests,!HostedServiceTests' test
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
