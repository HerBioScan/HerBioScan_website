# update-ip.ps1 - Patch selected .env keys with this machine's current LAN IP,
# across EVERY service's own .env file (not just herbarium_digitisation's).
# Run this on whichever machine is currently hosting Laravel -- it points every
# microservice's callback URL (and Laravel's own outbound URLs) back at this
# machine's LAN IP. Usage:
#   powershell -ExecutionPolicy Bypass -File .\update-ip.ps1
#   powershell -ExecutionPolicy Bypass -File .\update-ip.ps1 -DryRun

param(
    [switch]$DryRun
)

# ---- CONFIG: list the .env keys you want auto-updated to this machine's LAN IP ----
# Uncomment/add whichever keys apply to services YOU run locally. Keys are
# searched for across ALL of $EnvPaths below, so it doesn't matter which file
# a given key actually lives in.
$KeysToUpdate = @(
    "APP_URL",
    "REVERB_HOST",
    "OCR_PIPELINE_URL",
    "IDENTIFICATION_API_URL",
    "IQC_SERVICE_URL",
    "CC_SERVICE_URL",
    "QWEN_SERVICE_URL",
    "GLM_SERVICE_URL",
    "IQC_CALLBACK_URL",
    "OCR_CALLBACK_URL",
    "CC_CALLBACK_URL"
    # "HERBASCAN_SERVICE_URL"
)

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

function Get-LanIPv4 {
    $candidate = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -ne "127.0.0.1" -and
            $_.IPAddress -notlike "169.254.*" -and
            $_.PrefixOrigin -in @("Dhcp", "Manual")
        } |
        Sort-Object -Property @{Expression = { $_.InterfaceAlias -match "Wi-Fi|Ethernet" }; Descending = $true } |
        Select-Object -First 1 -ExpandProperty IPAddress

    if (-not $candidate) {
        throw "Could not detect a LAN IPv4 address. Check your network connection."
    }
    return $candidate
}

$existingPaths = $EnvPaths | Where-Object { Test-Path $_ }
$missingPaths = $EnvPaths | Where-Object { -not (Test-Path $_) }

if ($existingPaths.Count -eq 0) {
    throw "None of the expected .env files were found. Checked: $($EnvPaths -join ', ')"
}

foreach ($missing in $missingPaths) {
    Write-Host "Skipping (not present): $missing" -ForegroundColor DarkGray
}

$newIp = Get-LanIPv4
Write-Host "Detected LAN IP: $newIp" -ForegroundColor Cyan

$ipPattern = '\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}'
$anyChanged = $false
$touchedFiles = @()

foreach ($envPath in $existingPaths) {
    $lines = Get-Content $envPath
    $fileChanged = $false

    $updated = for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        foreach ($key in $KeysToUpdate) {
            if ($line -match "^\s*$([regex]::Escape($key))\s*=") {
                $newLine = $line -replace $ipPattern, $newIp
                if ($newLine -ne $line) {
                    Write-Host "  [$envPath] $key -> $newIp" -ForegroundColor Green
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

if (-not $anyChanged) {
    Write-Host "No lines needed updating in any .env (already at $newIp, or none of `$KeysToUpdate matched)." -ForegroundColor DarkGray
    exit 0
}

if ($DryRun) {
    Write-Host "Dry run - no files written." -ForegroundColor Yellow
    exit 0
}

Write-Host ""
Write-Host "Updated: $($touchedFiles -join ', ')" -ForegroundColor Green
Write-Host "Restart every affected service (php artisan serve / reverb:start / each microservice's uvicorn process) to pick up the change." -ForegroundColor Yellow
