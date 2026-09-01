# update-ip.ps1 - Patch selected .env keys with this machine's current LAN IP
# Usage: powershell -ExecutionPolicy Bypass -File .\update-ip.ps1
#        powershell -ExecutionPolicy Bypass -File .\update-ip.ps1 -DryRun

param(
    [switch]$DryRun
)

# ---- CONFIG: list the .env keys you want auto-updated to this machine's LAN IP ----
# Uncomment/add whichever keys apply to services YOU run locally.
$KeysToUpdate = @(
    "APP_URL",
    "REVERB_HOST",
    "OCR_PIPELINE_URL",
    "IDENTIFICATION_API_URL",
    "IQC_SERVICE_URL",
    "QWEN_SERVICE_URL",
    "GLM_SERVICE_URL"
    # "HERBASCAN_SERVICE_URL"
)

# Which .env file to patch
$EnvPath = Join-Path $PSScriptRoot "herbarium_digitisation\.env"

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

if (-not (Test-Path $EnvPath)) {
    throw ".env not found at $EnvPath"
}

$newIp = Get-LanIPv4
Write-Host "Detected LAN IP: $newIp" -ForegroundColor Cyan

$ipPattern = '\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}'
$lines = Get-Content $EnvPath
$changed = $false

$updated = for ($i = 0; $i -lt $lines.Count; $i++) {
    $line = $lines[$i]
    foreach ($key in $KeysToUpdate) {
        if ($line -match "^\s*$([regex]::Escape($key))\s*=") {
            $newLine = $line -replace $ipPattern, $newIp
            if ($newLine -ne $line) {
                Write-Host "  $key -> $newIp" -ForegroundColor Green
                $line = $newLine
                $changed = $true
            }
            break
        }
    }
    $line
}

if (-not $changed) {
    Write-Host "No lines needed updating (already at $newIp, or none of `$KeysToUpdate matched)." -ForegroundColor DarkGray
    exit 0
}

if ($DryRun) {
    Write-Host "Dry run - .env not written." -ForegroundColor Yellow
    exit 0
}

# Write back without a BOM (PHP dotenv chokes on one)
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllLines($EnvPath, $updated, $utf8NoBom)

Write-Host "Updated $EnvPath" -ForegroundColor Green
Write-Host "Restart affected services (php artisan serve / reverb:start) to pick up the change." -ForegroundColor Yellow
