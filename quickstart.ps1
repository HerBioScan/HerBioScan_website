<#
Docker one-command setup -- the automated version of handover/QUICKSTART.md's
manual steps 1-5 (see that doc for the full explanation of *why* each step
works the way it does, SDM/WFO setup, decoupled mode, and troubleshooting).

Usage:
  .\quickstart.ps1                      # base stack: herbarium_digitisation + iqc + cc
  .\quickstart.ps1 -Profiles id,dig      # also bring up ai-identification / digitisation-pipeline
  .\quickstart.ps1 -Profiles herbascan   # also HerbaScan (decoupled mode's .env; local mode needs no extra .env)
  .\quickstart.ps1 -SkipImages           # skip the ~2.1GB demo image set (homepage gallery stays empty)
  .\quickstart.ps1 -SkipModels           # skip model weights + images entirely
  .\quickstart.ps1 -RotateS3Secret       # replace the default SeaweedFS secret before first boot
  .\quickstart.ps1 -Status               # read-only -- report what's missing/broken, change nothing

Safe to re-run: never regenerates a token/APP_KEY that's already set, and never
re-seeds a database that already has rows (db:seed isn't safe to re-run).
#>
param(
    [string[]]$Profiles = @(),
    [switch]$SkipImages,
    [switch]$SkipModels,
    [switch]$RotateS3Secret,
    [switch]$Status
)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
Set-Location $Root

$LaravelEnv = 'herbarium_digitisation\.env'
$RootEnv = '.env'

function Get-EnvValue {
    param([string]$Path, [string]$Key)
    if (-not (Test-Path $Path)) { return $null }
    $m = Select-String -Path $Path -Pattern "^\s*$Key\s*=\s*(.*)$" | Select-Object -First 1
    if ($m) { return $m.Matches[0].Groups[1].Value.Trim() }
    return $null
}

function Set-EnvValue {
    param([string]$Path, [string]$Key, [string]$Value)
    if (-not (Test-Path $Path)) {
        Write-Host "  Skip: $Path doesn't exist, can't set $Key" -ForegroundColor DarkGray
        return
    }
    $pattern = "^\s*$Key\s*="
    $found = $false
    $lines = Get-Content $Path | ForEach-Object {
        if ($_ -match $pattern) { $found = $true; "$Key=$Value" } else { $_ }
    }
    if (-not $found) { $lines += "$Key=$Value" }
    Set-Content -Path $Path -Value $lines
}

function Test-DockerRunning {
    docker info | Out-Null
    return ($LASTEXITCODE -eq 0)
}

# ---------------------------------------------------------------------------
# -Status: read-only report, no changes, no containers started.
# ---------------------------------------------------------------------------
if ($Status) {
    Write-Host ""
    Write-Host "=== quickstart.ps1 -Status ===" -ForegroundColor Cyan
    Write-Host ""

    if (Test-DockerRunning) {
        Write-Host "[ok]   Docker Desktop is running" -ForegroundColor Green
    } else {
        Write-Host "[fail] Docker Desktop isn't running (or isn't installed) -- start it first" -ForegroundColor Red
    }

    $envFiles = @('.env', 'herbarium_digitisation\.env', 'image_quality_check\.env', 'colour_correction\.env')
    if ($Profiles -contains 'id') { $envFiles += 'ai_service_identification\.env' }
    if ($Profiles -contains 'dig') { $envFiles += 'digitisation_pipeline\.env' }
    foreach ($f in $envFiles) {
        if (Test-Path $f) { Write-Host "[ok]   $f exists" -ForegroundColor Green }
        else { Write-Host "[fail] $f missing -- run quickstart.ps1 (no flags needed) to create it" -ForegroundColor Red }
    }

    if (Test-Path $LaravelEnv) {
        $checks = @(
            'APP_KEY', 'HERBASCAN_CALLBACK_TOKEN', 'HERBASCAN_API_KEY', 'IQC_CALLBACK_TOKEN',
            'CC_CALLBACK_TOKEN', 'OCR_CALLBACK_TOKEN', 'IDENTIFICATION_API_KEY',
            'REVERB_APP_ID', 'REVERB_APP_KEY', 'REVERB_APP_SECRET'
        )
        foreach ($k in $checks) {
            $v = Get-EnvValue -Path $LaravelEnv -Key $k
            if ($v) { Write-Host "[ok]   $LaravelEnv has $k" -ForegroundColor Green }
            else { Write-Host "[fail] $LaravelEnv is missing $k" -ForegroundColor Red }
        }
        $awsSecret = Get-EnvValue -Path $LaravelEnv -Key 'AWS_SECRET_ACCESS_KEY'
        if ($awsSecret -eq 'herbarium_secret_key_change_this') {
            Write-Host "[warn] AWS_SECRET_ACCESS_KEY is still the default -- re-run with -RotateS3Secret before going beyond a local test" -ForegroundColor DarkYellow
        }
        $reverbKey = Get-EnvValue -Path $LaravelEnv -Key 'REVERB_APP_KEY'
        $viteKey = Get-EnvValue -Path $RootEnv -Key 'VITE_REVERB_APP_KEY'
        if ($reverbKey -and $viteKey -and ($reverbKey -eq $viteKey)) {
            Write-Host "[ok]   root .env's VITE_REVERB_APP_KEY matches REVERB_APP_KEY" -ForegroundColor Green
        } else {
            Write-Host "[fail] root .env's VITE_REVERB_APP_KEY doesn't match -- realtime (Reverb) will stay off" -ForegroundColor Red
        }
    }

    if (Test-Path '.venv\Scripts\python.exe') {
        Write-Host "[ok]   .venv exists -- checking model weights/images (read-only)" -ForegroundColor Green
        & '.venv\Scripts\python.exe' fetch_models.py --check-only
    } else {
        Write-Host "[fail] .venv doesn't exist yet -- run quickstart.ps1 to fetch model weights" -ForegroundColor Red
    }

    if (Test-DockerRunning) {
        $pgslRunning = docker compose ps --status running --format '{{.Service}}'
        if ($pgslRunning -contains 'pgsql') {
            $count = docker compose exec -T pgsql psql -U postgres -d herbarium_db -t -c "select count(*) from herbarium_sheets;"
            if ($LASTEXITCODE -eq 0) {
                $n = ($count | Out-String).Trim()
                if ($n -match '^\d+$' -and [int]$n -gt 0) {
                    Write-Host "[ok]   Database seeded ($n herbarium_sheets rows)" -ForegroundColor Green
                } else {
                    Write-Host "[warn] Database not seeded yet (0 herbarium_sheets rows)" -ForegroundColor DarkYellow
                }
            } else {
                Write-Host "[warn] Couldn't query herbarium_sheets -- migrations may not have run yet" -ForegroundColor DarkYellow
            }
        } else {
            Write-Host "[warn] pgsql container isn't running -- stack hasn't been brought up yet" -ForegroundColor DarkYellow
        }
        Write-Host ""
        Write-Host "Container status:" -ForegroundColor Cyan
        docker compose ps
    }

    Write-Host ""
    exit 0
}

# ---------------------------------------------------------------------------
# Full setup.
# ---------------------------------------------------------------------------
Write-Host ""
Write-Host "=== Herbarium Digitisation - Docker Quickstart ===" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-DockerRunning)) {
    Write-Host "Docker Desktop isn't running. Start it, then re-run this script." -ForegroundColor Red
    exit 1
}

# 1. Env files -- never overwrites one that already exists.
Write-Host "[1/5] Env files" -ForegroundColor Yellow
& ".\setup-env.ps1" -Profiles $Profiles

# 2. APP_KEY + callback/Reverb tokens -- pgsql has to be up first, every
#    Laravel container's entrypoint waits for it. --wait blocks until it
#    reports healthy instead of racing the key:generate call below.
Write-Host "[2/5] APP_KEY + tokens" -ForegroundColor Yellow
docker compose up -d --wait pgsql

$appKey = Get-EnvValue -Path $LaravelEnv -Key 'APP_KEY'
if ($appKey) {
    Write-Host "  Skip (already set): APP_KEY" -ForegroundColor DarkGray
} else {
    Write-Host "  Generating APP_KEY (first run here builds the app image -- 10-20+ min)..." -ForegroundColor DarkGray
    $appKey = (docker compose run --rm --no-deps app php artisan key:generate --show | Out-String).Trim()
    Set-EnvValue -Path $LaravelEnv -Key 'APP_KEY' -Value $appKey
    Write-Host "  Set: APP_KEY" -ForegroundColor Green
}

$herbascanToken = Get-EnvValue -Path $LaravelEnv -Key 'HERBASCAN_CALLBACK_TOKEN'
if ($herbascanToken) {
    Write-Host "  Skip (already set): callback/Reverb tokens" -ForegroundColor DarkGray
} else {
    $tokenPhp = "echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'HERBASCAN_API_KEY='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'CC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32)), 'REVERB_APP_ID='.random_int(100000, 999999), 'REVERB_APP_KEY='.bin2hex(random_bytes(20)), 'REVERB_APP_SECRET='.bin2hex(random_bytes(20))]);"
    $tokenOutput = docker compose run --rm --no-deps -e HOME=/tmp -e XDG_CONFIG_HOME=/tmp app php artisan tinker --execute="$tokenPhp"
    $tokens = @{}
    foreach ($line in $tokenOutput) {
        if ($line -match '^([A-Z0-9_]+)=(.+)$') { $tokens[$matches[1]] = $matches[2].Trim() }
    }

    foreach ($key in $tokens.Keys) {
        Set-EnvValue -Path $LaravelEnv -Key $key -Value $tokens[$key]
    }

    # Propagate to the other services' own .env files -- same key names there.
    $propagate = @{
        'IQC_CALLBACK_TOKEN'       = 'image_quality_check\.env'
        'CC_CALLBACK_TOKEN'        = 'colour_correction\.env'
        'OCR_CALLBACK_TOKEN'       = 'digitisation_pipeline\.env'
        'IDENTIFICATION_API_KEY'   = 'ai_service_identification\.env'
        'HERBASCAN_API_KEY'        = '..\HerbaScan\herbascan\api\.env'
    }
    foreach ($key in $propagate.Keys) {
        $target = $propagate[$key]
        if ((Test-Path $target) -and $tokens.ContainsKey($key)) {
            Set-EnvValue -Path $target -Key $key -Value $tokens[$key]
        }
    }

    # HERBASCAN_CALLBACK_TOKEN and VITE_REVERB_APP_KEY also go in the root
    # .env -- Compose substitution can't reach into another service's env_file.
    if ($tokens.ContainsKey('HERBASCAN_CALLBACK_TOKEN')) {
        Set-EnvValue -Path $RootEnv -Key 'HERBASCAN_CALLBACK_TOKEN' -Value $tokens['HERBASCAN_CALLBACK_TOKEN']
    }
    if ($tokens.ContainsKey('REVERB_APP_KEY')) {
        Set-EnvValue -Path $RootEnv -Key 'VITE_REVERB_APP_KEY' -Value $tokens['REVERB_APP_KEY']
    }
    Write-Host "  Set: callback/Reverb tokens (9)" -ForegroundColor Green
}

# 2b. Optional -- replace the default SeaweedFS secret. Must happen before
#     the first `docker compose up -d` below, since it's baked into
#     seaweedfs's s3.json at container start.
if ($RotateS3Secret) {
    Write-Host "  Rotating AWS_SECRET_ACCESS_KEY..." -ForegroundColor DarkGray
    $newSecret = (docker compose run --rm --no-deps -e HOME=/tmp app php -r "echo bin2hex(random_bytes(24));" | Out-String).Trim()
    Set-EnvValue -Path $LaravelEnv -Key 'AWS_SECRET_ACCESS_KEY' -Value $newSecret
    $running = docker compose ps --status running --format '{{.Service}}'
    if ($running -contains 'seaweedfs') {
        Write-Host "  Stack already up -- recreating seaweedfs + app containers with the new secret..." -ForegroundColor DarkGray
        docker compose up -d --force-recreate seaweedfs app queue-default queue-identification reverb scheduler
    }
    Write-Host "  Set: AWS_SECRET_ACCESS_KEY (rotated)" -ForegroundColor Green
}

# 3. Model weights + seeded images -- one venv at the repo root for every
#    Python-only step here (also reused by the SDM section in
#    handover/QUICKSTART.md, not run by this script).
if ($SkipModels) {
    Write-Host "[3/5] Model weights skipped (-SkipModels)" -ForegroundColor DarkGray
} else {
    Write-Host "[3/5] Model weights + seeded images" -ForegroundColor Yellow
    if (-not (Test-Path '.venv\Scripts\python.exe')) {
        py -m venv .venv
    }
    & '.venv\Scripts\python.exe' -m pip install --quiet huggingface_hub -r sdm_pipeline\requirements.txt
    & '.venv\Scripts\python.exe' fetch_models.py --check-only

    if ($SkipImages) {
        & '.venv\Scripts\python.exe' fetch_models.py
        Write-Host "  Seeded images skipped (-SkipImages) -- homepage gallery will be empty" -ForegroundColor DarkGray
    } else {
        & '.venv\Scripts\python.exe' fetch_models.py --images
        New-Item -ItemType Directory -Force herbarium_digitisation\app\Console\util | Out-Null
        $csvPath = 'herbarium_digitisation\app\Console\util\seeder_image_mapping.csv'
        if (-not (Test-Path $csvPath)) {
            & '.venv\Scripts\python.exe' -c "from huggingface_hub import hf_hub_download; import shutil; shutil.copy(hf_hub_download('BlueSR/HerbaScan_Weights', 'seeder_image_mapping.csv'), r'$csvPath')"
        }
        if (-not (Test-Path $csvPath)) {
            Write-Host "  FAILED to fetch seeder_image_mapping.csv -- sheets will seed with no image path" -ForegroundColor Red
        }
    }
}

# 4. Bring the whole base stack (+ requested profiles) up. One command
#    orders everything correctly via depends_on, and does the first build
#    of `app`, which bakes in VITE_REVERB_APP_KEY from step 2.
Write-Host "[4/5] Bringing the stack up" -ForegroundColor Yellow
$profileArgs = @()
foreach ($p in $Profiles) { $profileArgs += @('--profile', $p) }
docker compose @profileArgs up -d --build

# 5. First time only -- seed demo accounts/sheets/thumbnails. db:seed isn't
#    safe to re-run, so only do it when herbarium_sheets is still empty.
Write-Host "[5/5] Database seed" -ForegroundColor Yellow
$count = docker compose exec -T pgsql psql -U postgres -d herbarium_db -t -c "select count(*) from herbarium_sheets;"
$n = ($count | Out-String).Trim()
if ($n -match '^\d+$' -and [int]$n -gt 0) {
    Write-Host "  Skip (already seeded): $n herbarium_sheets rows" -ForegroundColor DarkGray
} else {
    Write-Host "  Seeding demo accounts/sheets/thumbnails..." -ForegroundColor DarkGray
    $env:SEED_DATA = 'true'
    docker compose up migrate
    Remove-Item Env:SEED_DATA
}

Write-Host ""
Write-Host "Done: http://localhost:8000" -ForegroundColor Green
Write-Host "  login test@example.com / 1234  (or admin123@gmail.com / Admin123!)" -ForegroundColor Green
Write-Host ""
Write-Host "Check anytime with: .\quickstart.ps1 -Status" -ForegroundColor DarkGray
Write-Host "For SDM setup, WFO data, decoupled mode and troubleshooting, see handover\QUICKSTART.md" -ForegroundColor DarkGray
Write-Host ""
