# Offline cold-cache regression. Supply the exact ZIP after verifying the Apache release.
param([Parameter(Mandatory)][string]$DistributionZip, [string]$GitBash)
$ErrorActionPreference = 'Stop'
if ($MyInvocation.InvocationName -eq '.') { throw 'Run in a dedicated PowerShell process.' }
$backend = (Resolve-Path "$PSScriptRoot\..").Path
$zip = Get-Item -LiteralPath $DistributionZip
$properties = Get-Content -Raw -LiteralPath "$backend\.mvn\wrapper\maven-wrapper.properties"
$config = ConvertFrom-StringData $properties
if ($config.distributionUrl -cnotmatch '^https://repo\.maven\.apache\.org/maven2/org/apache/maven/apache-maven/([0-9.]+)/apache-maven-\1-bin\.zip$') {
    throw 'Review the Maven distribution URL.'
}
$version = $Matches[1]
$pin = $config.distributionSha256Sum
if ($pin -cnotmatch '^[0-9a-f]{64}$' -or $zip.Name -cne "apache-maven-$version-bin.zip" -or
    (Get-FileHash -Algorithm SHA256 -LiteralPath $zip.FullName).Hash -ne $pin) {
    throw 'Expected a verified Maven ZIP matching the repository pin.'
}
$target = (New-Item -ItemType Directory -Force -Path "$backend\target").FullName
if ((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked build directory.' }
$root = Join-Path $target ("wrapper-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
try {
    New-Item -ItemType Directory -Path "$root\.mvn\wrapper" -Force | Out-Null
    Copy-Item -LiteralPath "$backend\mvnw.cmd","$backend\mvnw" -Destination $root
    Get-ChildItem Env: | Where-Object { $_.Name -match '^(MVNW_|MAVEN_|BASH_ENV$)' } |
        ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
    $env:MAVEN_SKIP_RC = 'true'
    $local = $properties.Replace($config.distributionUrl, ([uri]$zip.FullName).AbsoluteUri)
    $wrappers = @('mvnw.cmd')
    if ($GitBash) { $GitBash = (Resolve-Path -LiteralPath $GitBash).Path; $wrappers += 'mvnw' }
    Push-Location -LiteralPath $root
    try {
        foreach ($wrapper in $wrappers) {
            foreach ($mode in 'invalid','valid') {
                $env:MAVEN_USER_HOME = "$root\$wrapper-$mode".Replace('\','/')
                $copy = if ($mode -eq 'valid') { $local } else { $local.Replace($pin,('0' * 64)) }
                Set-Content -LiteralPath '.mvn\wrapper\maven-wrapper.properties' -Value $copy -Encoding ascii
                $ErrorActionPreference = 'Continue'
                if ($wrapper -eq 'mvnw.cmd') { $output = & .\mvnw.cmd --version 2>&1 }
                else { $output = & $GitBash --noprofile --norc ./mvnw --version 2>&1 }
                $exitCode = $LASTEXITCODE
                $ErrorActionPreference = 'Stop'
                $result = $output -join ' '
                $installed = @(Get-ChildItem -LiteralPath $env:MAVEN_USER_HOME -Recurse -File -Filter mvn.cmd)
                if ($mode -eq 'invalid') {
                    if (!$exitCode -or $result -notmatch 'Failed to validate Maven distribution SHA-256' -or $installed.Count) {
                        throw "$wrapper did not reject the invalid pin before installation."
                    }
                } elseif ($exitCode -or !$result.Contains("Apache Maven $version") -or $installed.Count -ne 1) {
                    throw "$wrapper could not start the verified distribution."
                }
                Write-Host "$wrapper $mode pin test passed in a fresh cache."
            }
        }
    } finally { Pop-Location }
} finally {
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ((Split-Path $resolved -Parent) -eq $target -and (Split-Path $resolved -Leaf) -match '^wrapper-[a-f0-9]{32}$' -and
        !((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
