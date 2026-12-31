# Local evidence only. Build two reviewed Git revisions without starting either release.
param([Parameter(Mandatory)][string]$Candidate, [Parameter(Mandatory)][string]$Previous)
$ErrorActionPreference = 'Stop'
if ($MyInvocation.InvocationName -eq '.') { throw 'Use a dedicated PowerShell process.' }
if ($Candidate -cnotmatch '^[0-9a-f]{40}$' -or $Previous -cnotmatch '^[0-9a-f]{40}$' -or $Candidate -eq $Previous) {
    throw 'Supply two distinct reviewed commit IDs.'
}
$repo = (Resolve-Path "$PSScriptRoot\..\..\..").Path
Set-Location $repo
git merge-base --is-ancestor $Previous $Candidate
if ($LASTEXITCODE) { throw 'Expected a prior revision of this candidate.' }
Get-ChildItem Env: | Where-Object {
    $_.Name -match '^(PG|DB_|SPRING_|SERVER_|MANAGEMENT_|ZERNO_|AAVSAR_|FLYWAY_|LOGGING_|VITE_|NODE_OPTIONS|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS)'
} | ForEach-Object { Remove-Item -LiteralPath ('Env:' + $_.Name) }
$env:npm_config_offline = 'true'
$env:MAVEN_ARGS = '-o'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$target = (New-Item -ItemType Directory -Force -Path "$repo\backend\target").FullName
if ((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked target' }
$root = (New-Item -ItemType Directory -Path "$target\pair-$([guid]::NewGuid().ToString('N'))").FullName
try {
    foreach ($rev in $Candidate,$Previous) {
        Set-Location $repo
        $out = Join-Path $root $rev.Substring(0,10)
        $archive = "$out.zip"
        git -c core.autocrlf=false archive --format=zip "--output=$archive" $rev -- backend/.mvn backend/mvnw.cmd backend/pom.xml backend/src/main frontend
        if ($LASTEXITCODE) { throw 'Unable to export reviewed source' }
        [IO.Compression.ZipFile]::ExtractToDirectory($archive,$out)
        Set-Location "$out\backend"
        & .\mvnw.cmd -B -o -q '-DskipTests' package
        if ($LASTEXITCODE) { throw 'Backend packaging failed' }
        Set-Location "$out\frontend"
        & npm.cmd ci --offline --ignore-scripts --no-fund --no-audit
        if ($LASTEXITCODE) { throw 'Requires the reviewed npm cache' }
        & npm.cmd run build:check
        if ($LASTEXITCODE) { throw 'Web bundle checks failed' }
    }
    Set-Location $repo
    & node.exe "$PSScriptRoot\test-pair.mjs" $root $Candidate $Previous
    if ($LASTEXITCODE) { throw 'Artifact rollback checks failed' }
} finally {
    Set-Location $repo
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ($resolved -ne $root -or (Split-Path $resolved -Parent) -ne $target -or
        (Split-Path $resolved -Leaf) -cnotmatch '^pair-[0-9a-f]{32}$' -or
        ((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Refusing cleanup of unexpected path'
    }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
