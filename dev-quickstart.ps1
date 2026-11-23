<#
Native dev one-command SETUP -- the automated version of
handover/QUICKSTART-DEV.md's manual steps 1-10 (see that doc for the full
explanation of *why* each step works the way it does, and native-specific
troubleshooting).

This is setup only -- it deliberately does NOT launch anything and does NOT
touch IPs. After it finishes:
  - Decoupled mode (services split across machines): run update-ip.ps1 first.
  - Then: powershell -ExecutionPolicy Bypass -File .\start-dev.ps1

Usage:
  .\dev-quickstart.ps1                      # base stack: herbarium_digitisation + iqc + cc
  .\dev-quickstart.ps1 -Profiles id,dig      # also set up ai-identification / OCR pipeline venvs
  .\dev-quickstart.ps1 -Redis                # also brings up the redis container + points cache/session/queue at it
  .\dev-quickstart.ps1 -SkipImages           # skip the ~2.1GB demo image set (homepage gallery stays empty)
  .\dev-quickstart.ps1 -SkipModels           # skip model weights + images entirely
  .\dev-quickstart.ps1 -Status               # read-only -- report what's missing/broken, change nothing

-Redis needs Docker Desktop even in this native setup -- Redis has no native
install path here, only the docker-compose.yml `redis` container (profile
`redis`), shared by native and Docker Laravel alike via its published
127.0.0.1:6379 port. It's left running after this script finishes (unlike the
temporary SeaweedFS instance below) since start-dev.ps1 never starts one.

Prerequisites this script checks for but does NOT install: PHP 8.2.35 (with
extensions enabled), Composer, Node 20+, PostgreSQL (running, with an empty
herbarium_db already created), Python 3.11. See docs/INSTALLATION_MANUAL.md
§3.1. HerbaScan and the SDM pipeline are never set up by this script either --
see handover/QUICKSTART.md's SDM/WFO sections, run as-is from this checkout.

Safe to re-run: never regenerates APP_KEY/tokens that are already set, never
overwrites an existing s3.json, and never re-runs db:seed against a database
that already has rows.
#>
param(
    [string[]]$Profiles = @(),
    [switch]$Redis,
    [switch]$SkipImages,
    [switch]$SkipModels,
    [switch]$Status
)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
Set-Location $Root

$LaravelEnv = 'herbarium_digitisation\.env'
$SeaweedPath = 'C:\seaweedfs'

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

function Test-Tool {
    param([string]$Command)
    return [bool](Get-Command $Command -ErrorAction SilentlyContinue)
}

function Stop-OnFailure {
    param([string]$Description)
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[FAIL] $Description (exit code $LASTEXITCODE)" -ForegroundColor Red
        Pop-Location -ErrorAction SilentlyContinue
        exit 1
    }
}


# ---------------------------------------------------------------------------
# -Status: read-only report, no changes, nothing started.
# ---------------------------------------------------------------------------
if ($Status) {
    Write-Host ""
    Write-Host "=== dev-quickstart.ps1 -Status ===" -ForegroundColor Cyan
    Write-Host ""

    foreach ($t in @('php', 'composer', 'node', 'npm')) {
        if (Test-Tool $t) { Write-Host "[ok]   $t is on PATH" -ForegroundColor Green }
        else { Write-Host "[fail] $t not found on PATH -- see docs/INSTALLATION_MANUAL.md section 3.1" -ForegroundColor Red }
    }
    if ((Test-Tool 'python') -or (Test-Tool 'py')) { Write-Host "[ok]   python/py is on PATH" -ForegroundColor Green }
    else { Write-Host "[fail] python/py not found on PATH" -ForegroundColor Red }

    $envFiles = @('herbarium_digitisation\.env', 'image_quality_check\.env', 'colour_correction\.env')
    if ($Profiles -contains 'id') { $envFiles += 'ai_service_identification\.env' }
    if ($Profiles -contains 'dig') { $envFiles += 'digitisation_pipeline\.env' }
    foreach ($f in $envFiles) {
        if (Test-Path $f) { Write-Host "[ok]   $f exists" -ForegroundColor Green }
        else { Write-Host "[fail] $f missing -- run dev-quickstart.ps1 to create it" -ForegroundColor Red }
    }

    if (Test-Path $LaravelEnv) {
        $checks = @(
            'APP_KEY', 'HERBASCAN_CALLBACK_TOKEN', 'IQC_CALLBACK_TOKEN', 'CC_CALLBACK_TOKEN',
            'OCR_CALLBACK_TOKEN', 'IDENTIFICATION_API_KEY', 'REVERB_APP_ID', 'REVERB_APP_KEY', 'REVERB_APP_SECRET'
        )
        foreach ($k in $checks) {
            if (Get-EnvValue -Path $LaravelEnv -Key $k) { Write-Host "[ok]   $LaravelEnv has $k" -ForegroundColor Green }
            else { Write-Host "[fail] $LaravelEnv is missing $k" -ForegroundColor Red }
        }

        $driverKeys = @('SESSION_DRIVER', 'CACHE_STORE', 'QUEUE_CONNECTION')
        $redisDrivers = @($driverKeys | Where-Object { (Get-EnvValue -Path $LaravelEnv -Key $_) -eq 'redis' })
        if ($redisDrivers.Count -gt 0) {
            Write-Host "[ok]   Using redis for: $($redisDrivers -join ', ')" -ForegroundColor Green
        } else {
            Write-Host "[ok]   $($driverKeys -join ', ') are all on database (redis not in use) -- pass -Redis to switch" -ForegroundColor DarkGray
        }
    }

    if (Test-Tool 'docker') {
        docker info | Out-Null
        if ($LASTEXITCODE -eq 0) {
            $redisRunning = docker compose ps --status running --format '{{.Service}}'
            if ($redisRunning -contains 'redis') { Write-Host "[ok]   redis container is running" -ForegroundColor Green }
            else { Write-Host "[warn] redis container isn't running -- re-run with -Redis to start it" -ForegroundColor DarkYellow }
        }
    }

    if (Test-Path "$SeaweedPath\weed.exe") { Write-Host "[ok]   $SeaweedPath\weed.exe exists" -ForegroundColor Green }
    else { Write-Host "[fail] $SeaweedPath\weed.exe missing" -ForegroundColor Red }
    if (Test-Path "$SeaweedPath\s3.json") { Write-Host "[ok]   $SeaweedPath\s3.json exists" -ForegroundColor Green }
    else { Write-Host "[fail] $SeaweedPath\s3.json missing" -ForegroundColor Red }

    if (Test-Path 'herbarium_digitisation\vendor') { Write-Host "[ok]   composer dependencies installed" -ForegroundColor Green }
    else { Write-Host "[fail] herbarium_digitisation\vendor missing -- composer install hasn't run" -ForegroundColor Red }
    if (Test-Path 'herbarium_digitisation\node_modules') { Write-Host "[ok]   npm dependencies installed" -ForegroundColor Green }
    else { Write-Host "[fail] herbarium_digitisation\node_modules missing -- npm install hasn't run" -ForegroundColor Red }

    if (Test-Path '.venv\Scripts\python.exe') {
        Write-Host "[ok]   .venv exists -- checking model weights/images (read-only)" -ForegroundColor Green
        & '.venv\Scripts\python.exe' fetch_models.py --check-only
    } else {
        Write-Host "[fail] .venv doesn't exist yet -- run dev-quickstart.ps1 to fetch model weights" -ForegroundColor Red
    }

    $venvChecks = @{
        'image_quality_check\.venv\Scripts\python.exe' = 'image_quality_check'
        'colour_correction\.venv\Scripts\python.exe'    = 'colour_correction'
    }
    if ($Profiles -contains 'id') { $venvChecks['ai_service_identification\.venv\Scripts\python.exe'] = 'ai_service_identification' }
    if ($Profiles -contains 'dig') { $venvChecks['digitisation_pipeline\ocr-env\Scripts\python.exe'] = 'digitisation_pipeline (ocr-env)' }
    foreach ($path in $venvChecks.Keys) {
        if (Test-Path $path) { Write-Host "[ok]   $($venvChecks[$path]) venv exists" -ForegroundColor Green }
        else { Write-Host "[fail] $($venvChecks[$path]) venv missing" -ForegroundColor Red }
    }

    if ((Test-Tool 'php') -and (Test-Path $LaravelEnv)) {
        Push-Location herbarium_digitisation
        $countOut = php artisan tinker --execute="echo \App\Models\HerbariumSheets::count();" 2>&1
        Pop-Location
        $n = ($countOut | Out-String).Trim()
        if ($n -match '^\d+$' -and [int]$n -gt 0) {
            Write-Host "[ok]   Database seeded ($n herbarium_sheets rows)" -ForegroundColor Green
        } else {
            Write-Host "[warn] Database not seeded yet, or not reachable -- check DB_* in $LaravelEnv" -ForegroundColor DarkYellow
        }
    }

    Write-Host ""
    exit 0
}

# ---------------------------------------------------------------------------
# Full setup.
# ---------------------------------------------------------------------------
Write-Host ""
Write-Host "=== Herbarium Digitisation - Native Dev Setup ===" -ForegroundColor Cyan
Write-Host ""

foreach ($t in @('php', 'composer', 'node', 'npm')) {
    if (-not (Test-Tool $t)) {
        Write-Host "$t isn't on PATH. Install it first -- see docs/INSTALLATION_MANUAL.md section 3.1." -ForegroundColor Red
        exit 1
    }
}
if (-not ((Test-Tool 'python') -or (Test-Tool 'py'))) {
    Write-Host "python/py isn't on PATH. Install Python 3.11 first -- see docs/INSTALLATION_MANUAL.md section 3.1." -ForegroundColor Red
    exit 1
}

# 0. If Docker containers are already running, stop them first -- native
#    SeaweedFS (8333), php artisan serve (8000) and the Docker versions of
#    both publish the same ports and can't share them. redis is spared --
#    it has no native equivalent, native Laravel uses this same container.
if (Test-Tool 'docker') {
    docker info | Out-Null
    if ($LASTEXITCODE -eq 0) {
        $dockerRunning = @(docker compose ps --status running --format '{{.Service}}' | Where-Object { $_ -ne 'redis' })
        if ($dockerRunning) {
            Write-Host "[0/10] Stopping running Docker containers (port conflicts)..." -ForegroundColor Yellow
            docker compose stop @dockerRunning
        }
    }
}

# 1. Env files -- never overwrites one that already exists.
Write-Host "[1/10] Env files" -ForegroundColor Yellow
& ".\setup-env.ps1" -Profiles $Profiles

# 1b. Optional -- bring up the redis container (no native install path for
#     it) and point cache/session/queue at it. Left running when this script
#     finishes, unlike the temporary SeaweedFS instance below -- start-dev.ps1
#     never starts a redis of its own. Flipping SESSION_DRIVER logs out
#     everyone currently signed in (old sessions live in Postgres, redis
#     starts empty) -- only flip once.
if ($Redis) {
    Write-Host "[1b] redis" -ForegroundColor Yellow
    if (-not (Test-Tool 'docker')) {
        Write-Host "  docker isn't on PATH -- redis has no native install path here, only the docker-compose.yml container. Install Docker Desktop, or drop -Redis." -ForegroundColor Red
        exit 1
    }
    docker compose --profile redis up -d redis
    Stop-OnFailure "docker compose --profile redis up -d redis"
    foreach ($key in @('SESSION_DRIVER', 'CACHE_STORE', 'QUEUE_CONNECTION')) {
        if ((Get-EnvValue -Path $LaravelEnv -Key $key) -eq 'redis') {
            Write-Host "  Skip (already redis): $key" -ForegroundColor DarkGray
        } else {
            Set-EnvValue -Path $LaravelEnv -Key $key -Value 'redis'
            Write-Host "  Set: $key=redis" -ForegroundColor Green
        }
    }
}

# 2. Composer + npm installs.
Write-Host "[2/10] Composer + npm installs" -ForegroundColor Yellow
Push-Location herbarium_digitisation
composer install
Stop-OnFailure "composer install"
npm install
Stop-OnFailure "npm install"
Pop-Location

# 3. APP_KEY -- the .env file already exists on disk (step 1), so the plain
#    command works and writes straight into it.
Write-Host "[3/10] APP_KEY" -ForegroundColor Yellow
if (Get-EnvValue -Path $LaravelEnv -Key 'APP_KEY') {
    Write-Host "  Skip (already set): APP_KEY" -ForegroundColor DarkGray
} else {
    Push-Location herbarium_digitisation
    php artisan key:generate
    Stop-OnFailure "php artisan key:generate"
    Pop-Location
    Write-Host "  Set: APP_KEY" -ForegroundColor Green
}

# 4. Callback tokens + Reverb realtime credentials, 8 values in one go.
#    Native needs no "also paste into root .env" step -- VITE_REVERB_APP_KEY
#    expands from REVERB_APP_KEY via .env.example's own substitution line.
Write-Host "[4/10] Callback + Reverb tokens" -ForegroundColor Yellow
if (Get-EnvValue -Path $LaravelEnv -Key 'HERBASCAN_CALLBACK_TOKEN') {
    Write-Host "  Skip (already set): callback/Reverb tokens" -ForegroundColor DarkGray
} else {
    $tokenPhp = "echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'CC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32)), 'REVERB_APP_ID='.random_int(100000, 999999), 'REVERB_APP_KEY='.bin2hex(random_bytes(20)), 'REVERB_APP_SECRET='.bin2hex(random_bytes(20))]);"
    Push-Location herbarium_digitisation
    $tokenOutput = php artisan tinker --execute="$tokenPhp"
    Stop-OnFailure "php artisan tinker (token generation)"
    Pop-Location

    $tokens = @{}
    foreach ($line in $tokenOutput) {
        if ($line -match '^([A-Z0-9_]+)=(.+)$') { $tokens[$matches[1]] = $matches[2].Trim() }
    }
    foreach ($key in $tokens.Keys) {
        Set-EnvValue -Path $LaravelEnv -Key $key -Value $tokens[$key]
    }

    # Propagate to the other services' own .env files -- same key names there.
    $propagate = @{
        'IQC_CALLBACK_TOKEN'     = 'image_quality_check\.env'
        'CC_CALLBACK_TOKEN'      = 'colour_correction\.env'
        'OCR_CALLBACK_TOKEN'     = 'digitisation_pipeline\.env'
        'IDENTIFICATION_API_KEY' = 'ai_service_identification\.env'
    }
    foreach ($key in $propagate.Keys) {
        $target = $propagate[$key]
        if ((Test-Path $target) -and $tokens.ContainsKey($key)) {
            Set-EnvValue -Path $target -Key $key -Value $tokens[$key]
        }
    }
    Write-Host "  Set: callback/Reverb tokens (8)" -ForegroundColor Green
}

# 5. SeaweedFS binary -- a plain executable, not a system install.
Write-Host "[5/10] SeaweedFS binary" -ForegroundColor Yellow
if (Test-Path "$SeaweedPath\weed.exe") {
    Write-Host "  Skip (already present): $SeaweedPath\weed.exe" -ForegroundColor DarkGray
} else {
    $assetUrl = (Invoke-RestMethod "https://api.github.com/repos/seaweedfs/seaweedfs/releases/latest").assets |
        Where-Object { $_.name -ieq 'windows_amd64.zip' } | Select-Object -First 1 -ExpandProperty browser_download_url
    Invoke-WebRequest -Uri $assetUrl -OutFile "$env:TEMP\weed.zip"
    Expand-Archive -Path "$env:TEMP\weed.zip" -DestinationPath "$env:TEMP\weed-extract" -Force
    New-Item -ItemType Directory -Force $SeaweedPath | Out-Null
    Copy-Item (Get-ChildItem "$env:TEMP\weed-extract" -Filter weed.exe -Recurse | Select-Object -First 1).FullName "$SeaweedPath\weed.exe"
    Write-Host "  Downloaded: $SeaweedPath\weed.exe" -ForegroundColor Green
}
New-Item -ItemType Directory -Force "$SeaweedPath\data" | Out-Null

# 5b. Default s3.json -- never overwritten once it exists, so a secret
#     already rotated by hand survives a re-run.
if (Test-Path "$SeaweedPath\s3.json") {
    Write-Host "  Skip (already present): $SeaweedPath\s3.json" -ForegroundColor DarkGray
} else {
@'
{
    "identities": [
        {
            "name": "herbarium",
            "credentials": [
                { "accessKey": "herbarium_access", "secretKey": "herbarium_secret_key_change_this" }
            ],
            "actions": ["Admin", "Read", "Write"]
        }
    ]
}
'@ | Set-Content "$SeaweedPath\s3.json"
    Write-Host "  Created: $SeaweedPath\s3.json (default secret -- change it by hand before anything beyond a local test)" -ForegroundColor Green
}

# 6. Start SeaweedFS just long enough to create its bucket and push the
#    fetched images into it (steps 7/9 below) -- stopped again at the end of
#    step 9. If something's already listening on 8333, reuse it and leave it
#    exactly as found instead of taking it over.
Write-Host "[6/10] SeaweedFS (temporary, for setup only)" -ForegroundColor Yellow
$weedAlreadyUp = (Test-NetConnection -ComputerName 127.0.0.1 -Port 8333 -InformationLevel Quiet -WarningAction SilentlyContinue)
$weedProcess = $null
if ($weedAlreadyUp) {
    Write-Host "  Something's already listening on 8333 -- reusing it" -ForegroundColor DarkGray
} else {
    # Newer SeaweedFS releases need a signing key for their internal IAM/STS
    # module even for plain static-key auth -- reuse the app's own secret so
    # there's nothing extra to configure (see start-dev.ps1's SeaweedFS block).
    $sseSecret = Get-EnvValue -Path $LaravelEnv -Key 'AWS_SECRET_ACCESS_KEY'
    if ($sseSecret) { $env:WEED_S3_SSE_KEK_PASSPHRASE = $sseSecret }

    $weedArgs = @(
        "server", "-filer", "-s3", "-ip.bind=0.0.0.0",
        "-s3.config=$SeaweedPath\s3.json", "-dir=$SeaweedPath\data",
        "-volume.port=8081", "-master.port=9333", "-filer.port=8888", "-s3.port=8333",
        "-volume.max=20"
    )
    $weedProcess = Start-Process -FilePath "$SeaweedPath\weed.exe" -ArgumentList $weedArgs -WorkingDirectory $SeaweedPath -WindowStyle Hidden -PassThru

    $waited = 0
    while (-not (Test-NetConnection -ComputerName 127.0.0.1 -Port 8333 -InformationLevel Quiet -WarningAction SilentlyContinue) -and $waited -lt 15) {
        Start-Sleep -Seconds 1
        $waited++
    }
    if ($waited -ge 15) {
        Write-Host "  SeaweedFS didn't come up on 8333 within 15s -- continuing anyway, the next step will fail clearly if it's really not up" -ForegroundColor DarkYellow
    } else {
        Write-Host "  Started SeaweedFS (PID $($weedProcess.Id))" -ForegroundColor Green
    }
}

# 7. Create its storage bucket (idempotent -- BucketAlreadyOwnedByYou/
#    BucketAlreadyExists are treated as success by the PHP itself).
Write-Host "[7/10] SeaweedFS storage bucket" -ForegroundColor Yellow
Push-Location herbarium_digitisation
$bucketResult = php artisan tinker --execute="try { Storage::disk('s3')->getClient()->createBucket(['Bucket' => 'herbarium']); echo 'created'; } catch (\Throwable `$e) { echo str_contains(`$e->getMessage(), 'BucketAlreadyOwnedByYou') || str_contains(`$e->getMessage(), 'BucketAlreadyExists') ? 'exists' : 'FAIL: '.`$e->getMessage(); }"
Pop-Location
$bucketText = ($bucketResult | Out-String).Trim()
if ($bucketText -match 'FAIL') {
    Write-Host "[FAIL] Bucket creation: $bucketText" -ForegroundColor Red
    if ($weedProcess) { Stop-Process -Id $weedProcess.Id -Force -ErrorAction SilentlyContinue }
    exit 1
}
Write-Host "  Bucket: $bucketText" -ForegroundColor Green

# 8. Model weights -- same fetch_models.py as Docker, one venv at the repo
#    root reused by the SDM section in handover/QUICKSTART.md (not run here).
if ($SkipModels) {
    Write-Host "[8/10] Model weights skipped (-SkipModels)" -ForegroundColor DarkGray
} else {
    Write-Host "[8/10] Model weights + seeded images" -ForegroundColor Yellow
    if (-not (Test-Path '.venv\Scripts\python.exe')) {
        py -m venv .venv
    }
    & '.venv\Scripts\python.exe' -m pip install huggingface_hub
    Stop-OnFailure "pip install huggingface_hub"
    & '.venv\Scripts\python.exe' fetch_models.py --check-only

    if ($SkipImages) {
        & '.venv\Scripts\python.exe' fetch_models.py
        Stop-OnFailure "fetch_models.py"
        Write-Host "  Seeded images skipped (-SkipImages) -- homepage gallery will be empty" -ForegroundColor DarkGray
    } else {
        & '.venv\Scripts\python.exe' fetch_models.py --images
        Stop-OnFailure "fetch_models.py --images"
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

# 9. Push fetched images into SeaweedFS, migrate, and seed -- once only.
#    No SEED_DATA gate here (that's Docker-only); db:seed still isn't safe to
#    re-run, so check first.
Write-Host "[9/10] Migrate + seed" -ForegroundColor Yellow
Push-Location herbarium_digitisation
php artisan migrate --force
Stop-OnFailure "php artisan migrate"

$countOutput = php artisan tinker --execute="echo \App\Models\HerbariumSheets::count();"
$n = ($countOutput | Out-String).Trim()
if ($n -match '^\d+$' -and [int]$n -gt 0) {
    Write-Host "  Skip (already seeded): $n herbarium_sheets rows" -ForegroundColor DarkGray
} else {
    Write-Host "  Seeding demo accounts/sheets/thumbnails..." -ForegroundColor DarkGray
    php artisan storage:migrate-to-s3
    Stop-OnFailure "php artisan storage:migrate-to-s3"
    php artisan db:seed --force
    Stop-OnFailure "php artisan db:seed"
    php artisan herbarium:generate-thumbnails
    Stop-OnFailure "php artisan herbarium:generate-thumbnails"
}
Pop-Location

if ($weedProcess) {
    Write-Host "  Stopping the temporary SeaweedFS instance (start-dev.ps1 starts its own later)..." -ForegroundColor DarkGray
    Stop-Process -Id $weedProcess.Id -Force -ErrorAction SilentlyContinue
}

# 10. Microservice Python environments -- one venv per service, independent
#     of the root .venv above (that one's for model-fetching + SDM only).
Write-Host "[10/10] Microservice Python environments" -ForegroundColor Yellow
if (-not (Test-Path 'image_quality_check\.venv\Scripts\python.exe')) {
    python -m venv image_quality_check\.venv
}
& 'image_quality_check\.venv\Scripts\python.exe' -m pip install -r image_quality_check\requirements.txt
Stop-OnFailure "pip install -r image_quality_check\requirements.txt"

if (-not (Test-Path 'colour_correction\.venv\Scripts\python.exe')) {
    python -m venv colour_correction\.venv
}
& 'colour_correction\.venv\Scripts\python.exe' -m pip install -r colour_correction\requirements.txt
Stop-OnFailure "pip install -r colour_correction\requirements.txt"
Write-Host "  Note: Colour Correction's first-ever run prompts 'trust this repository?' in its own window (a torch.hub download) -- answer y there once." -ForegroundColor DarkGray

if ($Profiles -contains 'id') {
    if (-not (Test-Path 'ai_service_identification\.venv\Scripts\python.exe')) {
        python -m venv ai_service_identification\.venv
    }
    & 'ai_service_identification\.venv\Scripts\python.exe' -m pip install -r ai_service_identification\requirements.txt
    Stop-OnFailure "pip install -r ai_service_identification\requirements.txt"
}
if ($Profiles -contains 'dig') {
    if (-not (Test-Path 'digitisation_pipeline\ocr-env\Scripts\python.exe')) {
        python -m venv digitisation_pipeline\ocr-env
    }
    & 'digitisation_pipeline\ocr-env\Scripts\python.exe' -m pip install -r digitisation_pipeline\requirements.txt
    Stop-OnFailure "pip install -r digitisation_pipeline\requirements.txt"
    Write-Host "  Note: --Profiles dig also needs an NVIDIA GPU, GLM-OCR weights placed by hand in digitisation_pipeline\models\glm-ocr, and Ollama running with 'ollama pull qwen2.5:7b-instruct' -- none of that is fetched here." -ForegroundColor DarkGray
}

Write-Host ""
Write-Host "Setup done. Nothing is running yet." -ForegroundColor Green
Write-Host ""
Write-Host "If this is a decoupled-mode setup (services split across machines), run update-ip.ps1 first:" -ForegroundColor Yellow
Write-Host "  powershell -ExecutionPolicy Bypass -File .\update-ip.ps1 -DryRun   # preview" -ForegroundColor DarkGray
Write-Host "  powershell -ExecutionPolicy Bypass -File .\update-ip.ps1" -ForegroundColor DarkGray
Write-Host ""
Write-Host "Then launch everything:" -ForegroundColor Yellow
Write-Host "  powershell -ExecutionPolicy Bypass -File .\start-dev.ps1" -ForegroundColor DarkGray
Write-Host "  (add -SkipOcr -SkipOllama if you didn't set up the dig profile above)" -ForegroundColor DarkGray
Write-Host ""
Write-Host "Check anytime with: .\dev-quickstart.ps1 -Status" -ForegroundColor DarkGray
Write-Host ""
