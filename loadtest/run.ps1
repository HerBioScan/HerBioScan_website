# Runs one k6 scenario inside the compose network and samples `docker stats` alongside.
# Usage: .\loadtest\run.ps1 -Scenario smoke
#        .\loadtest\run.ps1 -Scenario read_const -Rate 30 -Duration 5m -Label redis
param(
    [Parameter(Mandatory)][ValidateSet('smoke', 'read_ramp', 'read_const', 'identify', 'digitise', 'soak', 'users')]
    [string]$Scenario,
    [int]$Rate = 20,
    [int]$Users = 100,                              # users: peak concurrent users (5 steps)
    [int]$IdentifyPct = 1,                          # users: % of actions that submit an identification
    [int]$Vus = 0,                                  # identify peak VUs (default 5)
    [string]$Duration = '',
    [string]$Fixture = '',                          # file in loadtest/fixtures; default per scenario
    [string]$Label = 'db',                          # tag results, e.g. db | redis
    [string]$Network = 'herbascan_app_herbarium',
    [string]$BaseUrl = 'http://app:8000',
    [string]$K6Image = 'grafana/k6:1.0.0'
)

$ErrorActionPreference = 'Stop'
$ts = Get-Date -Format 'yyyyMMdd-HHmmss'
$name = "$Scenario-$Label-$ts"
$results = Join-Path $PSScriptRoot 'results'
New-Item -ItemType Directory -Force $results | Out-Null

$statsCsv = Join-Path $results "stats-$name.csv"
$sampler = Start-Job -ArgumentList $statsCsv -ScriptBlock {
    param($csv)
    'time,container,cpu,mem' | Set-Content $csv
    while ($true) {
        $t = Get-Date -Format 'HH:mm:ss'
        docker stats --no-stream --format "$t,{{.Name}},{{.CPUPerc}},{{.MemUsage}}" | Add-Content $csv
        Start-Sleep 3
    }
}

$envArgs = @('-e', "SCENARIO=$Scenario", '-e', "RATE=$Rate", '-e', "BASE_URL=$BaseUrl", '-e', "RUN_TAG=k6-$ts")
if ($Scenario -eq 'users') {
    $envArgs += @('-e', "USERS=$Users", '-e', "IDENT_PCT=$IdentifyPct")
    docker compose cp "$PSScriptRoot/seed-users.php" app:/tmp/seed-users.php
    docker compose exec -T app php /tmp/seed-users.php $Users
    if ($LASTEXITCODE) { throw 'seed-users failed' }
}
if ($Duration) { $envArgs += @('-e', "DURATION=$Duration") }
if ($Vus) { $envArgs += @('-e', "VUS=$Vus") }
if ($Fixture) { $envArgs += @('-e', "FIXTURE=$Fixture") }

try {
    $ErrorActionPreference = 'Continue'   # k6 writes progress/warnings to stderr; don't treat as failure
    docker run --rm -i --network $Network -v "$($PSScriptRoot):/work" $K6Image run @envArgs `
        --summary-export "/work/results/summary-$name.json" /work/herbascan.js
    $code = $LASTEXITCODE
}
finally {
    Stop-Job $sampler; Remove-Job $sampler
}

Write-Host "k6 exit code: $code  (0 = thresholds passed)"
Write-Host "summary: loadtest/results/summary-$name.json"
Write-Host "stats:   loadtest/results/stats-$name.csv"
Write-Host "Cleanup test data afterwards: see loadtest/README.md"
if ($Scenario -eq 'users') { Write-Host "Remove test accounts: docker compose exec -T app php /tmp/seed-users.php clean" }
exit $code
