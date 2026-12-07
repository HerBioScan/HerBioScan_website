<#
Docker one-command setup -- the automated version of handover/QUICKSTART.md's
manual steps 1-5 (see that doc for the full explanation of *why* each step
works the way it does, SDM/WFO setup, decoupled mode, and troubleshooting).

Usage (see docs/INSTALLATION_MANUAL.md section 2 for the full list of
variations with their download sizes):
  .\quickstart.ps1                      # base stack: herbarium_digitisation + iqc + cc
  .\quickstart.ps1 -Profiles id,dig      # also bring up ai-identification / digitisation-pipeline
  .\quickstart.ps1 -Profiles herbascan   # also HerbaScan (~18GB weights, clones ../HerBioScan-Segmentation/detectron2)
  .\quickstart.ps1 -Sdm                  # also species-distribution maps (~13.6GB, needs a seeded DB)
  .\quickstart.ps1 -Redis                # also brings up redis + points cache/session/queue at it
  .\quickstart.ps1 -Full                 # everything above at once: id + dig + herbascan + SDM + redis
  .\quickstart.ps1 -SkipImages           # skip the ~2.1GB demo image set (homepage gallery stays empty)
  .\quickstart.ps1 -SkipModels           # skip model weights + images entirely
  .\quickstart.ps1 -RotateS3Secret       # replace the default SeaweedFS secret before first boot
  .\quickstart.ps1 -Status               # read-only -- report what's missing/broken, change nothing

Safe to re-run: never regenerates a token/APP_KEY that's already set, and never
re-seeds a database that already has rows (db:seed isn't safe to re-run).

If -Sdm's pip install still fails for some other reason (network, disk, etc.):
passed explicitly, that's a hard error. Implied by -Full instead, it's a soft
skip -- the rest of -Full (id/dig/herbascan) still completes, with a note that
-Sdm can be added later on its own.

If you already hit this (fixed 2026-11-23): a run from before this date could
have corrupted herbarium_digitisation\.env's APP_KEY or AWS_SECRET_ACCESS_KEY
line with extra text like "Waiting for PostgreSQL..." / "PostgreSQL is ready!"
baked into the value -- see Get-LastNonEmptyLine below for why. Symptom: Compose
refuses to start with `failed to read ...\.env: line N: unexpected character
"!" in variable name "PostgreSQL is ready!..."`. Fix: open that .env, delete
the corrupted APP_KEY/AWS_SECRET_ACCESS_KEY line entirely (including any extra
wrapped lines under it that aren't their own KEY=VALUE pair), then re-run this
script -- it will regenerate just that missing value cleanly.

If herbascan-api's build fails with `E: Unable to locate package python3.12`
after several minutes of apt retries: that build installs Python 3.12 from
`ppa:deadsnakes/ppa` (Ubuntu 22.04's own repos only ship 3.10), and that PPA is
a third-party Launchpad mirror outside this repo's control. It does have
outages (confirmed via `503 Service Unavailable` on every mirror, reproduced
directly against the PPA, 2026-11-23) -- there's no local workaround for an
unreachable upstream apt source. Check
https://launchpad.net/~deadsnakes/+archive/ubuntu/ppa for status, then just
re-run with `-Profiles herbascan` (or `-Full`) once it's back; nothing else
from this run needs redoing.
#>
param(
    [string[]]$Profiles = @(),
    [switch]$Sdm,
    [switch]$Redis,
    [switch]$Full,
    [switch]$SkipImages,
    [switch]$SkipModels,
    [switch]$RotateS3Secret,
    [switch]$Status
)

# Whether -Sdm was asked for directly (hard-fail if unsatisfiable) vs. only
# implied by -Full (soft-skip instead -- -Full means "everything this machine
# can actually do", not "crash if one optional piece can't run here").
$SdmExplicit = $Sdm.IsPresent

if ($Full) {
    $Profiles = @($Profiles + @('id', 'dig', 'herbascan') | Select-Object -Unique)
    $Sdm = $true
    $Redis = $true
}

# redis is a standalone compose profile (no .env of its own, no dependencies
# either way) -- folding it into $Profiles reuses the existing --profile
# passthrough below instead of needing its own up/down handling. Normalized
# both ways so `-Profiles redis` alone also flips the three driver env vars
# below, not just the container.
if ($Redis) {
    $Profiles = @($Profiles + 'redis' | Select-Object -Unique)
}
if ($Profiles -contains 'redis') {
    $Redis = $true
}

if ($Sdm -and $SkipModels) {
    Write-Host "-Sdm needs the model-fetching venv/steps that -SkipModels turns off -- pass one or the other, not both." -ForegroundColor Red
    exit 1
}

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

function Stop-OnFailure {
    param([string]$Description)
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[FAIL] $Description (exit code $LASTEXITCODE)" -ForegroundColor Red
        exit 1
    }
}

# docker/app/entrypoint.sh echoes "Waiting for PostgreSQL..."/"PostgreSQL is
# ready!" to stdout before exec'ing the real command, so `docker compose run`
# output always has that boilerplate ahead of the actual result -- the real
# value is reliably the last non-blank line.
function Get-LastNonEmptyLine {
    param($Output)
    $last = $Output | Where-Object { $_.Trim() } | Select-Object -Last 1
    if ($last) { return $last.Trim() }
    return ''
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
            'CC_CALLBACK_TOKEN', 'OCR_CALLBACK_TOKEN', 'OCR_API_KEY', 'IDENTIFICATION_API_KEY',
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

        $driverKeys = @('SESSION_DRIVER', 'CACHE_STORE', 'QUEUE_CONNECTION')
        $redisDrivers = @($driverKeys | Where-Object { (Get-EnvValue -Path $LaravelEnv -Key $_) -eq 'redis' })
        if ($redisDrivers.Count -gt 0) {
            Write-Host "[ok]   Using redis for: $($redisDrivers -join ', ')" -ForegroundColor Green
            if ($Profiles -notcontains 'redis') {
                Write-Host "[warn] ...but -Redis/-Profiles redis wasn't passed this run -- the redis container may not be up" -ForegroundColor DarkYellow
            }
            # config/database.php defaults REDIS_CLIENT to 'phpredis' (the
            # native PECL extension, not installed here) when this key is
            # missing -- an .env from before it existed in .env.example hits
            # "Class 'Redis' not found" the instant a driver above is redis.
            $redisClient = Get-EnvValue -Path $LaravelEnv -Key 'REDIS_CLIENT'
            if ($redisClient -eq 'predis') {
                Write-Host "[ok]   REDIS_CLIENT=predis" -ForegroundColor Green
            } else {
                Write-Host "[fail] REDIS_CLIENT is '$redisClient', not 'predis' -- will crash with `"Class 'Redis' not found`" the moment a request touches it; re-run with -Redis to fix" -ForegroundColor Red
            }
        } else {
            Write-Host "[ok]   $($driverKeys -join ', ') are all on database (redis not in use) -- pass -Redis to switch" -ForegroundColor DarkGray
        }
    }

    if (Test-Path '.venv\Scripts\python.exe') {
        Write-Host "[ok]   .venv exists -- checking model weights/images (read-only, reports herbascan/sdm too)" -ForegroundColor Green
        & '.venv\Scripts\python.exe' fetch_models.py --check-only
    } else {
        Write-Host "[fail] .venv doesn't exist yet -- run quickstart.ps1 to fetch model weights" -ForegroundColor Red
    }

    if ($Profiles -contains 'herbascan') {
        if (Test-Path '..\HerBioScan-Segmentation\detectron2\setup.py') { Write-Host "[ok]   ..\HerBioScan-Segmentation\detectron2 present" -ForegroundColor Green }
        else { Write-Host "[fail] ..\HerBioScan-Segmentation\detectron2 missing -- re-run with -Profiles herbascan to clone it" -ForegroundColor Red }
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
            if ($Sdm) {
                $sdmCount = docker compose exec -T pgsql psql -U postgres -d herbarium_db -t -c "select count(*) from species_distribution_models;"
                if ($LASTEXITCODE -eq 0) {
                    $sn = ($sdmCount | Out-String).Trim()
                    if ($sn -match '^\d+$' -and [int]$sn -gt 0) {
                        Write-Host "[ok]   SDM published ($sn species_distribution_models rows)" -ForegroundColor Green
                    } else {
                        Write-Host "[warn] SDM not published yet (0 species_distribution_models rows)" -ForegroundColor DarkYellow
                    }
                }
            }
        } else {
            Write-Host "[warn] pgsql container isn't running -- stack hasn't been brought up yet" -ForegroundColor DarkYellow
        }
        if ($Profiles -contains 'redis') {
            if ($pgslRunning -contains 'redis') { Write-Host "[ok]   redis container is running" -ForegroundColor Green }
            else { Write-Host "[warn] redis container isn't running -- re-run with -Redis to start it" -ForegroundColor DarkYellow }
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
Stop-OnFailure "docker compose up -d --wait pgsql"

$appKey = Get-EnvValue -Path $LaravelEnv -Key 'APP_KEY'
if ($appKey) {
    Write-Host "  Skip (already set): APP_KEY" -ForegroundColor DarkGray
} else {
    Write-Host "  Generating APP_KEY (first run here builds the app image -- 10-20+ min)..." -ForegroundColor DarkGray
    $appKeyRaw = docker compose run --rm --no-deps app php artisan key:generate --show
    Stop-OnFailure "docker compose run app php artisan key:generate"
    $appKey = Get-LastNonEmptyLine $appKeyRaw
    Set-EnvValue -Path $LaravelEnv -Key 'APP_KEY' -Value $appKey
    Write-Host "  Set: APP_KEY" -ForegroundColor Green
}

$herbascanToken = Get-EnvValue -Path $LaravelEnv -Key 'HERBASCAN_CALLBACK_TOKEN'
if ($herbascanToken) {
    Write-Host "  Skip (already set): callback/Reverb tokens" -ForegroundColor DarkGray
} else {
    $tokenPhp = "echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'HERBASCAN_API_KEY='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'CC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_API_KEY='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32)), 'REVERB_APP_ID='.random_int(100000, 999999), 'REVERB_APP_KEY='.bin2hex(random_bytes(20)), 'REVERB_APP_SECRET='.bin2hex(random_bytes(20))]);"
    $tokenOutput = docker compose run --rm --no-deps -e HOME=/tmp -e XDG_CONFIG_HOME=/tmp app php artisan tinker --execute="$tokenPhp"
    Stop-OnFailure "docker compose run app php artisan tinker (token generation)"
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
        'OCR_API_KEY'              = 'digitisation_pipeline\.env'
        'IDENTIFICATION_API_KEY'   = 'ai_service_identification\.env'
        'HERBASCAN_API_KEY'        = '..\HerBioScan-Segmentation\herbascan\api\.env'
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
    Write-Host "  Set: callback/Reverb tokens (10)" -ForegroundColor Green
}

# 2b. Optional -- replace the default SeaweedFS secret. Must happen before
#     the first `docker compose up -d` below, since it's baked into
#     seaweedfs's s3.json at container start.
if ($RotateS3Secret) {
    Write-Host "  Rotating AWS_SECRET_ACCESS_KEY..." -ForegroundColor DarkGray
    $newSecretRaw = docker compose run --rm --no-deps -e HOME=/tmp app php -r "echo bin2hex(random_bytes(24));"
    Stop-OnFailure "docker compose run app php -r (S3 secret rotation)"
    $newSecret = Get-LastNonEmptyLine $newSecretRaw
    Set-EnvValue -Path $LaravelEnv -Key 'AWS_SECRET_ACCESS_KEY' -Value $newSecret
    $running = docker compose ps --status running --format '{{.Service}}'
    if ($running -contains 'seaweedfs') {
        Write-Host "  Stack already up -- recreating seaweedfs + app containers with the new secret..." -ForegroundColor DarkGray
        docker compose up -d --force-recreate seaweedfs app queue-default queue-identification reverb scheduler
    }
    Write-Host "  Set: AWS_SECRET_ACCESS_KEY (rotated)" -ForegroundColor Green
}

# 2c. Optional -- point cache/session/queue at the redis container ('redis'
#     is already in $Profiles by now, so step 4 below brings the container up
#     itself). Flipping SESSION_DRIVER logs out everyone currently signed in
#     (old sessions live in Postgres, redis starts empty) -- only flip once.
if ($Redis) {
    Write-Host "  Pointing cache/session/queue at redis..." -ForegroundColor DarkGray

    # REDIS_CLIENT defaults to 'phpredis' (config/database.php) when absent --
    # the native PECL extension, not installed here (predis, a pure-PHP client
    # already a hard composer dependency, is what's actually used). An .env
    # from before this key existed in .env.example is missing it, so the
    # moment SESSION_DRIVER/etc below flip to redis, Laravel tries to
    # instantiate the native \Redis class and dies with "Class 'Redis' not
    # found". Set these BEFORE flipping the drivers, never overwriting a
    # value that's already there.
    $redisDefaults = [ordered]@{ 'REDIS_HOST' = '127.0.0.1'; 'REDIS_PORT' = '6379'; 'REDIS_CLIENT' = 'predis' }
    foreach ($key in $redisDefaults.Keys) {
        if (Get-EnvValue -Path $LaravelEnv -Key $key) {
            Write-Host "  Skip (already set): $key" -ForegroundColor DarkGray
        } else {
            Set-EnvValue -Path $LaravelEnv -Key $key -Value $redisDefaults[$key]
            Write-Host "  Set: $key=$($redisDefaults[$key])" -ForegroundColor Green
        }
    }

    foreach ($key in @('SESSION_DRIVER', 'CACHE_STORE', 'QUEUE_CONNECTION')) {
        if ((Get-EnvValue -Path $LaravelEnv -Key $key) -eq 'redis') {
            Write-Host "  Skip (already redis): $key" -ForegroundColor DarkGray
        } else {
            Set-EnvValue -Path $LaravelEnv -Key $key -Value 'redis'
            Write-Host "  Set: $key=redis" -ForegroundColor Green
        }
    }
}

# 3. Model weights + seeded images (+ --herbascan/--sdm if requested) -- one
#    venv at the repo root for every Python-only step here, including the SDM
#    export scripts below. rasterio/numpy (sdm_pipeline\requirements.txt) are
#    only installed when -Sdm is actually requested -- fetch_models.py itself
#    only needs huggingface_hub, so a plain run works on any Python 3.x.
if ($SkipModels) {
    Write-Host "[3/5] Model weights skipped (-SkipModels)" -ForegroundColor DarkGray
} else {
    Write-Host "[3/5] Model weights + seeded images" -ForegroundColor Yellow
    if (-not (Test-Path '.venv\Scripts\python.exe')) {
        py -m venv .venv
    }

    & '.venv\Scripts\python.exe' -m pip install huggingface_hub
    Stop-OnFailure "pip install huggingface_hub"

    if ($Sdm) {
        & '.venv\Scripts\python.exe' -m pip install -r sdm_pipeline\requirements.txt
        if ($LASTEXITCODE -ne 0) {
            if ($SdmExplicit) {
                Write-Host "[FAIL] pip install -r sdm_pipeline\requirements.txt (exit code $LASTEXITCODE)" -ForegroundColor Red
                exit 1
            }
            Write-Host "  Skipping SDM (-Full): pip install -r sdm_pipeline\requirements.txt failed (exit code $LASTEXITCODE). Fix whatever it reported and re-run with -Sdm to add it on its own." -ForegroundColor DarkYellow
            $Sdm = $false
        }
    }

    & '.venv\Scripts\python.exe' fetch_models.py --check-only

    $fetchArgs = @()
    if (-not $SkipImages) { $fetchArgs += '--images' }
    # Real digitisation-job images; only once the seeder fixture is committed, so a missing HF zip can't fail setup.
    if (-not $SkipImages -and (Test-Path 'herbarium_digitisation\database\data\real_jobs\jobs.json')) { $fetchArgs += '--digitisation-samples' }
    if ($Profiles -contains 'herbascan') { $fetchArgs += '--herbascan' }   # ~18GB
    if ($Sdm) { $fetchArgs += '--sdm' }                                     # ~13.6GB
    & '.venv\Scripts\python.exe' fetch_models.py @fetchArgs
    Stop-OnFailure "fetch_models.py $fetchArgs"

    if ($SkipImages) {
        Write-Host "  Seeded images skipped (-SkipImages) -- homepage gallery will be empty" -ForegroundColor DarkGray
    } else {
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

# 3b. HerbaScan needs its detectron2 CUDA ops compiled from source before the
#     first build -- the image build runs `pip install detectron2/` itself,
#     but ../HerBioScan-Segmentation/detectron2 is gitignored, so a fresh clone doesn't have
#     it and the build fails with "File 'detectron2/' does not exist".
if ($Profiles -contains 'herbascan') {
    if (-not (Test-Path '..\HerBioScan-Segmentation')) {
        Write-Host "  ..\HerBioScan-Segmentation sibling repo not found -- clone it first, then re-run with -Profiles herbascan" -ForegroundColor Red
        exit 1
    }
    if (-not (Test-Path '..\HerBioScan-Segmentation\detectron2\setup.py')) {
        Write-Host "  Cloning detectron2 into ..\HerBioScan-Segmentation\detectron2 (one-off, needed before the herbascan-api build)..." -ForegroundColor DarkGray
        git clone --depth 1 https://github.com/facebookresearch/detectron2.git '..\HerBioScan-Segmentation\detectron2'
        Stop-OnFailure "git clone detectron2"
    } else {
        Write-Host "  Skip (already present): ..\HerBioScan-Segmentation\detectron2" -ForegroundColor DarkGray
    }
}

# 4. Bring the whole base stack (+ requested profiles) up. One command
#    orders everything correctly via depends_on, and does the first build
#    of `app`, which bakes in VITE_REVERB_APP_KEY from step 2.
#    herbascan is brought up separately, naming herbascan-api explicitly --
#    its profile also covers herbascan-cli, a one-off batch CLI tool that
#    isn't meant to be started via `up -d` (no restart policy, exits
#    immediately with no real work to do).
Write-Host "[4/5] Bringing the stack up" -ForegroundColor Yellow
$profileArgs = @()
foreach ($p in ($Profiles | Where-Object { $_ -ne 'herbascan' })) { $profileArgs += @('--profile', $p) }
docker compose @profileArgs up -d --build
Stop-OnFailure "docker compose up -d --build"

if ($Profiles -contains 'herbascan') {
    Write-Host "  Building herbascan-api (long first build -- compiles detectron2's CUDA ops)..." -ForegroundColor DarkGray
    docker compose --profile herbascan up -d --build herbascan-api
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  If that failed with 'E: Unable to locate package python3.12' -- the" -ForegroundColor Yellow
        Write-Host "  ppa:deadsnakes/ppa Launchpad mirror the build pulls Python 3.12 from is" -ForegroundColor Yellow
        Write-Host "  down (503), not a bug here. See quickstart.ps1's header comment. Retry" -ForegroundColor Yellow
        Write-Host "  this build later once it's back." -ForegroundColor Yellow
    }
    Stop-OnFailure "docker compose --profile herbascan up -d --build herbascan-api"
}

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
    Stop-OnFailure "docker compose up migrate (SEED_DATA=true)"
    Remove-Item Env:SEED_DATA
}

# 6. SDM (species distribution maps) -- optional, needs the seeded DB from
#    step 5 so plant_species has the matching species rows. export_web_rasters
#    shrinks each raster ~35-40x; export_env_lookup builds the map-click grid.
#    Re-running sdm:publish (no --force) is safe -- it skips files already
#    published on the target disk.
if ($Sdm) {
    Write-Host "[SDM] Species distribution maps" -ForegroundColor Yellow
    & '.venv\Scripts\python.exe' sdm_pipeline\scripts\export_web_rasters.py
    Stop-OnFailure "sdm_pipeline\scripts\export_web_rasters.py"
    & '.venv\Scripts\python.exe' sdm_pipeline\scripts\export_env_lookup.py
    Stop-OnFailure "sdm_pipeline\scripts\export_env_lookup.py"
    docker compose exec app php artisan sdm:publish --dry-run
    docker compose exec app php artisan sdm:publish
    Stop-OnFailure "docker compose exec app php artisan sdm:publish"
}

Write-Host ""
Write-Host "Done: http://localhost:8000" -ForegroundColor Green
Write-Host "  login test@example.com / 1234  (or admin123@gmail.com / Admin123!)" -ForegroundColor Green
Write-Host ""
Write-Host "Check anytime with: .\quickstart.ps1 -Status" -ForegroundColor DarkGray
Write-Host "For WFO data, decoupled mode and troubleshooting, see handover\QUICKSTART.md" -ForegroundColor DarkGray
Write-Host ""
