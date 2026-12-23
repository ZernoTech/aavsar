$ErrorActionPreference = 'Stop'
$psql = Join-Path $env:ProgramFiles 'PostgreSQL\16\bin\psql.exe'
& $psql -X -P pager=off -h 127.0.0.1 -p 5432 -U postgres -d aavsar_db -W -f "$PSScriptRoot/invite-owner.sql"
if ($LASTEXITCODE) { throw 'Code issuance failed.' }
