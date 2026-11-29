# update-ip.ps1 - Patch each .env's IP-bearing keys with the correct dev's LAN IP,
# across EVERY service's own .env file (not just herbarium_digitisation's).
# Every key always belongs to the same person's machine (see $KeyOwners below,
# mirroring the "# X IP Section" comments already in the .env files) -- Phyllis
# always hosts Laravel, so APP_URL/REVERB_HOST are fixed to her too. Usage:
#   powershell -ExecutionPolicy Bypass -File .\update-ip.ps1
#   powershell -ExecutionPolicy Bypass -File .\update-ip.ps1 -DryRun

param(
    [switch]$DryRun
)

# ---- CONFIG: update these whenever a dev's LAN IP changes ----
$PhyllisIp = "172.17.121.83"
$MichaelIp = "172.17.121.83"
$DamianIp  = "172.17.99.111"

$DevIps = @{
    "Phyllis" = $PhyllisIp
    "Michael" = $MichaelIp
    "Damian"  = $DamianIp
}

# ---- CONFIG: fixed key -> owner mapping (that key always gets this person's IP) ----
$KeyOwners = @{
    "APP_URL"                = "Phyllis"
    "REVERB_HOST"            = "Phyllis"
    "AWS_ENDPOINT"           = "Phyllis"
    "HERBASCAN_SERVICE_URL"  = "Damian"
    "IQC_SERVICE_URL"        = "Michael"
    "IDENTIFICATION_API_URL" = "Phyllis"
    "IQC_CALLBACK_URL"       = "Phyllis"
    "OCR_CALLBACK_URL"       = "Phyllis"
    "CC_CALLBACK_URL"        = "Phyllis"
    "LARAVEL_CALLBACK_URL"   = "Phyllis"
    "OCR_PIPELINE_URL"       = "Michael"
    "QWEN_SERVICE_URL"       = "Michael"
    "GLM_SERVICE_URL"        = "Michael"
    "CC_SERVICE_URL"         = "Michael"
    # SeaweedFS (S3) host: signed image URLs Laravel hands to browsers use this,
    # so it must be the IP of whoever runs weed.exe. start-dev.ps1 reads it back
    # to pass -ip to weed.exe.
    "AWS_TEMPORARY_URL"      = "Phyllis"
}

# Combine into one key -> target IP map for this run.
$KeyToIp = @{}
foreach ($key in $KeyOwners.Keys) { $KeyToIp[$key] = $DevIps[$KeyOwners[$key]] }

# redis (optional cache/session/queue backend) is published loopback-only in
# docker-compose.yml (127.0.0.1:6379:6379) on every machine, including
# whoever's "Phyllis" this run -- nothing ever listens on her LAN IP, only
# 127.0.0.1. Pinned to that literal, not looked up in $DevIps, so this never
# gets patched to a LAN IP that would make Predis fail with "connection
# refused" even on Phyllis's own machine.
$KeyToIp["REDIS_HOST"] = "127.0.0.1"

# Every service's own .env -- each is a separate file read by a separate
# process, so the IP has to be patched into each one individually. Missing
# files (e.g. a service you don't run locally) are skipped, not an error.
$EnvPaths = @(
    "herbarium_digitisation\.env",
    "image_quality_check\.env",
    "colour_correction\.env",
    "digitisation_pipeline\.env",
    "ai_service_identification\.env"
) | ForEach-Object { Join-Path $PSScriptRoot $_ }

# Herbascan lives in a separate cloned repo outside this one -- absolute path.
$EnvPaths += "D:\Github\Herbascan\herbascan\api\.env"

$existingPaths = $EnvPaths | Where-Object { Test-Path $_ }
$missingPaths = $EnvPaths | Where-Object { -not (Test-Path $_) }

if ($existingPaths.Count -eq 0) {
    throw "None of the expected .env files were found. Checked: $($EnvPaths -join ', ')"
}

foreach ($missing in $missingPaths) {
    Write-Host "Skipping (not present): $missing" -ForegroundColor DarkGray
}

$ipPattern = '(localhost|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})'
$anyChanged = $false
$touchedFiles = @()

# AWS_TEMPORARY_URL isn't in older .env files - add it (as localhost, patched
# to the SeaweedFS host's IP by the loop below) so the key exists to be updated.
$laravelEnv = Join-Path $PSScriptRoot "herbarium_digitisation\.env"
if ((Test-Path $laravelEnv) -and -not $DryRun) {
    if (-not (Select-String -Path $laravelEnv -Pattern '^\s*AWS_TEMPORARY_URL\s*=' -Quiet)) {
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        $withKey = @(Get-Content $laravelEnv) + "AWS_TEMPORARY_URL=http://localhost:8333"
        [System.IO.File]::WriteAllLines($laravelEnv, $withKey, $utf8NoBom)
        Write-Host "  [$laravelEnv] added AWS_TEMPORARY_URL" -ForegroundColor Green
    }
}

foreach ($envPath in $existingPaths) {
    $lines = Get-Content $envPath
    $fileChanged = $false

    $updated = for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        foreach ($key in $KeyToIp.Keys) {
            if ($line -match "^\s*$([regex]::Escape($key))\s*=") {
                $targetIp = $KeyToIp[$key]
                $newLine = $line -replace $ipPattern, $targetIp
                if ($newLine -ne $line) {
                    Write-Host "  [$envPath] $key -> $targetIp" -ForegroundColor Green
                    $line = $newLine
                    $fileChanged = $true
                    $anyChanged = $true
                }
                break
            }
        }
        $line
    }

    if (-not $fileChanged) {
        continue
    }

    if ($DryRun) {
        continue
    }

    # Write back without a BOM (PHP dotenv chokes on one)
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllLines($envPath, $updated, $utf8NoBom)
    $touchedFiles += $envPath
}

# vite.config.ts isn't KEY=value, so it's patched separately -- only
# server.origin and hmr.host follow the Laravel host (Phyllis); server.host
# ('0.0.0.0') must stay put, it's the dev-server bind address, not a target IP.
$vitePath = Join-Path $PSScriptRoot "herbarium_digitisation\vite.config.ts"
if (Test-Path $vitePath) {
    $targetIp = $KeyToIp["APP_URL"]
    $viteLines = Get-Content $vitePath
    $viteChanged = $false
    $inHmr = $false

    $updatedVite = for ($i = 0; $i -lt $viteLines.Count; $i++) {
        $line = $viteLines[$i]
        if ($line -match 'hmr\s*:\s*\{') { $inHmr = $true }

        if ($line -match "origin\s*:\s*'http://") {
            $newLine = $line -replace $ipPattern, $targetIp
            if ($newLine -ne $line) {
                Write-Host "  [$vitePath] server.origin -> $targetIp" -ForegroundColor Green
                $line = $newLine
                $viteChanged = $true
                $anyChanged = $true
            }
        } elseif ($inHmr -and $line -match "host\s*:\s*'") {
            $newLine = $line -replace $ipPattern, $targetIp
            if ($newLine -ne $line) {
                Write-Host "  [$vitePath] hmr.host -> $targetIp" -ForegroundColor Green
                $line = $newLine
                $viteChanged = $true
                $anyChanged = $true
            }
        }

        if ($inHmr -and $line -match '\}') { $inHmr = $false }
        $line
    }

    if ($viteChanged -and -not $DryRun) {
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllLines($vitePath, $updatedVite, $utf8NoBom)
        $touchedFiles += $vitePath
    }
}

if (-not $anyChanged) {
    Write-Host "No lines needed updating in any .env (already correct, or none of the mapped keys were present)." -ForegroundColor DarkGray
    exit 0
}

if ($DryRun) {
    Write-Host "Dry run - no files written." -ForegroundColor Yellow
    exit 0
}

Write-Host ""
Write-Host "Updated: $($touchedFiles -join ', ')" -ForegroundColor Green
Write-Host "Restart every affected service (php artisan serve / reverb:start / each microservice's uvicorn process) to pick up the change." -ForegroundColor Yellow
