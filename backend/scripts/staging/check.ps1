# Run in a dedicated Windows PowerShell process via Check Aavsar Staging.cmd.
# No host, credentials or backup paths are accepted from the operator.
param([string]$PostgresBin)
$ErrorActionPreference = 'Stop'
if ($MyInvocation.InvocationName -eq '.') { throw 'Run the staging launcher in a separate process.' }
$backend = (Resolve-Path "$PSScriptRoot\..\..").Path
$frontend = (Resolve-Path "$backend\..\frontend").Path
$originalAppData = $env:LOCALAPPDATA
Get-ChildItem Env: | Where-Object {
    $_.Name -match '^(PG|DB_|SPRING_|SERVER_|MANAGEMENT_|ZERNO_|AAVSAR_|FLYWAY_|LOGGING_|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS)'
} | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
. "$backend\scripts\backup\operations.ps1"
if ($PostgresBin) { $tools = (Resolve-Path -LiteralPath $PostgresBin).Path }
. "$PSScriptRoot\services.ps1"
foreach ($program in 'java.exe','keytool.exe','npm.cmd',$node,"$tools\pg_ctl.exe","$tools\psql.exe") {
    Get-Command $program -ErrorAction Stop | Out-Null
}
$target = (New-Item -ItemType Directory -Force -Path "$backend\target").FullName
if ((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked build directory.' }
$root = Join-Path $target ('stage-' + [guid]::NewGuid().ToString('N'))
$services = @()
New-PrivateDirectory $root
try {
    Write-Host '[1/6] Building the owner website and checking bundle sizes...'
    Set-Location $frontend
    & npm.cmd run build:check | Where-Object { $_ -notmatch '^dist/' }
    if ($LASTEXITCODE) { throw 'Website build failed.' }

    Write-Host '[2/6] Creating isolated PostgreSQL and running Flyway with the application build...'
    $env:PGHOST = '127.0.0.1'
    $env:PGHOSTADDR = '127.0.0.1'
    $env:PGPORT = [string](Get-StagingPort)
    $env:PGUSER = 'postgres'
    $env:PGDATABASE = 'aavsar_db'
    $env:PGCONNECT_TIMEOUT = '5'
    $admin = [guid]::NewGuid().ToString('N')
    $runtime = [guid]::NewGuid().ToString('N')
    $platform = [guid]::NewGuid().ToString('N')
    $operatorSecret = [guid]::NewGuid().ToString('N')
    $backup = [guid]::NewGuid().ToString('N')
    [IO.File]::WriteAllText("$root\init", $admin, [Text.UTF8Encoding]::new($false))
    Invoke-BackupTool initdb @('-D',"$root\data",'-U','postgres','-A','scram-sha-256','-E','UTF8','--locale=C',"--pwfile=$root\init")
    Remove-Item -LiteralPath "$root\init"
    Start-StagingDatabase
    $env:PGPASSWORD = $admin
    Invoke-BackupTool createdb @('-w','aavsar_db')
    $actual = & "$tools\psql.exe" -XAtw -c 'SHOW data_directory'
    if ($LASTEXITCODE -or !$actual -or [IO.Path]::GetFullPath($actual) -ne "$root\data") {
        throw 'Unexpected PostgreSQL data directory.'
    }
    Remove-Item Env:PGPASSWORD
    $env:SERVER_ADDRESS = '127.0.0.1'
    $env:AAVSAR_DEPLOYMENT = 'local'
    $env:ZERNO_MAIL_MODE = 'preview'
    $env:DB_URL = "jdbc:postgresql://127.0.0.1:$($env:PGPORT)/aavsar_db"
    $env:SPRING_PROFILES_ACTIVE = 'migration'
    $env:DB_PASSWORD = $admin
    # Package from fresh sources without cleaning or modifying a running development build.
    New-Item -ItemType Directory -Path "$root\backend","$root\frontend\public" -Force | Out-Null
    Copy-Item -LiteralPath "$backend\.mvn","$backend\mvnw.cmd","$backend\pom.xml","$backend\src" -Destination "$root\backend" -Recurse
    Copy-Item -LiteralPath "$frontend\public\aavsar-logo.webp" -Destination "$root\frontend\public"
    # Mark only the disposable build. The release JAR rejects local mode.
    New-Item -ItemType File -Path "$root\backend\src\main\resources\aavsar-rehearsal-only" | Out-Null
    Set-Location "$root\backend"
    & .\mvnw.cmd -o -q '-Dtest=AavsarApplicationTests' '-Dlogging.level.root=WARN' package
    if ($LASTEXITCODE) { throw 'Flyway or packaging failed. Check the Maven output and offline cache.' }
    Remove-Item Env:DB_PASSWORD
    $jar = @(Get-ChildItem -LiteralPath target -Filter 'aavsar-*.jar' -File)
    if ($jar.Count -ne 1) { throw 'Expected one Spring Boot release JAR.' }
    Copy-Item -LiteralPath $jar[0].FullName -Destination "$root\app.jar"
    Set-Location $backend
    $env:PGPASSWORD = $admin
    $applied = & "$tools\psql.exe" -XAtw -c 'SELECT count(*) FROM flyway_schema_history WHERE success AND version IS NOT NULL'
    $expected = @(Get-ChildItem -LiteralPath "$root\backend\src\main\resources\db\migration" -Filter 'V*.sql').Count
    if ($LASTEXITCODE -or !$expected -or [int]$applied -ne $expected) { throw 'Incomplete Flyway history.' }
    Write-Host "  Verified $applied migrations."
    foreach ($role in 'runtime','platform') {
        $sql = Get-Content "$backend\scripts\create-$role.sql" -Raw
        $prompt = "\password aavsar_$role"
        if (!$sql.Contains($prompt)) { throw "Missing $role password step." }
        $secret = if ($role -eq 'runtime') { $runtime } else { $platform }
        # psql resolves \ir relative to the working directory for piped scripts.
        Push-Location -LiteralPath "$backend\scripts"
        try {
            $sql.Replace($prompt, "ALTER ROLE aavsar_$role PASSWORD '$secret';") | & "$tools\psql.exe" -Xqw -v ON_ERROR_STOP=1 | Out-Null
        } finally { Pop-Location }
        if ($LASTEXITCODE) { throw "Staging role setup failed for $role." }
    }
    New-BackupLogin $env:PGPORT $admin $backup

    Write-Host '[3/6] Starting the packaged owner API and private ZERNO console...'
    $ports = @(Get-StagingPort; Get-StagingPort; Get-StagingPort)
    if (@($ports | Sort-Object -Unique).Count -ne 3) { throw 'Temporary ports collided. Run the check again.' }
    $env:ZERNO_MAIL_OWNER_URL = "https://127.0.0.1:$($ports[2])/"
    $services += Start-StagingService 'runtime' $ports[0] $runtime
    $services += Start-StagingService 'platform' $ports[1] $platform
    Wait-StagingHealth 200
    Test-StagingMetrics

    Write-Host '[4/6] Running HTTPS, registration, two-business isolation and ZERNO checks in Edge...'
    $env:AAVSAR_STAGE_OPERATOR = $operatorSecret
    Set-Location $frontend
    & $node scripts/staging.mjs $root $ports[0] $ports[1] $ports[2]
    if ($LASTEXITCODE) { throw 'Staging browser checks failed.' }
    Remove-Item Env:AAVSAR_STAGE_OPERATOR

    Write-Host '[5/6] Backing up synthetic records and restoring them into another temporary cluster...'
    New-PrivateDirectory "$root\backups"
    Invoke-AavsarArchive -Folder "$root\backups" -Phrase ([guid]::NewGuid().ToString('N')) -BackupPassword $backup -SourcePort $env:PGPORT -FixtureCheck "$PSScriptRoot\verify-restore.sql"

    Write-Host '[6/6] Rehearsing an outage and recovery of the temporary database...'
    Stop-StagingDatabase
    Wait-StagingHealth 503
    Start-StagingDatabase
    Wait-StagingHealth 200
    Test-StagingMetrics
} finally {
    Set-Location $backend
    try {
        foreach ($service in $services) {
            $process = $service.Process
            if (!$process.HasExited) { $process.Kill() }
            if (!$process.WaitForExit(10000)) { throw 'Staging service did not exit.' }
            $process.Dispose()
        }
    } finally { Stop-StagingDatabase }
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ($resolved -ne $root -or (Split-Path $resolved -Parent) -ne $target -or
        (Split-Path $resolved -Leaf) -notmatch '^stage-[a-f0-9]{32}$' -or
        ((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-ChildItem -LiteralPath $resolved -Recurse -Force -Filter postmaster.pid -File)) {
        throw 'Unexpected staging directory or running PostgreSQL. Workspace retained.'
    }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
Write-Host 'Private staging rehearsal passed. Temporary services and data removed.' -ForegroundColor Green
