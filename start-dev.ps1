# start-dev.ps1 - Launch all herbarium digitisation services in separate windows
# Usage: powershell -ExecutionPolicy Bypass -File .\start-dev.ps1
# Optional flags:
#   -SkipOllama        Skip Ollama serve
#   -SkipOcr           Skip GLM-OCR pipeline (port 8002) - requires GPU
#   -SkipHerbascan     Skip Herbascan (port 9000)
#   -SkipSeaweed       Skip SeaweedFS object storage (ports 8333/8888/9333)
<<<<<<< Updated upstream
#   -SkipLaravel       Skip starting `php artisan serve` for the Laravel backend - use this
#                       if Apache/XAMPP is already serving port 8000 instead (artisan serve
#                       is single-worker only on Windows; Apache+mod_php gives real concurrency).
#                       Start/stop Apache yourself via the XAMPP Control Panel.
#   -Redis             Start the Docker redis container too (opt-in - skipped by default). Only
#                       useful if SESSION_DRIVER/CACHE_STORE/QUEUE_CONNECTION=redis in .env
#                       (set that up with dev-quickstart.ps1 -Redis). If Docker isn't running or
#                       the container fails to start, this is skipped with a warning and
#                       everything else still launches.
=======
#   -Redis             Start the Docker redis container too. Started automatically
#                       (no flag needed) whenever SESSION_DRIVER/CACHE_STORE/QUEUE_CONNECTION=redis
#                       in herbarium_digitisation\.env (set that up with dev-quickstart.ps1 -Redis);
#                       the flag forces it on regardless. If Docker isn't running or the container
#                       fails to start, this is skipped with a warning and everything else still launches.
>>>>>>> Stashed changes
#   -UsePostgresDocker Start PostgreSQL via docker/postgres (skip if using a local install - it auto-starts as a Windows service)
#   -HerbascanPath     Path to the HerbaScan repo (default: the sibling folder ..\HerBioScan-Segmentation)
#   -SeaweedPath       Folder containing weed.exe, s3.json, and a data/ dir (default: C:\seaweedfs)
#   -SeaweedIp         IP weed.exe advertises (default: host of AWS_TEMPORARY_URL in herbarium_digitisation\.env, set by update-ip.ps1)

param(
    [switch]$SkipOllama,
    [switch]$SkipOcr,
    [switch]$SkipHerbascan,
    [switch]$SkipSeaweed,
    [switch]$SkipLaravel,
    [switch]$Redis,
    [switch]$UsePostgresDocker,
    [string]$HerbascanPath = (Join-Path (Split-Path $PSScriptRoot -Parent) 'HerBioScan-Segmentation'),
    [string]$SeaweedPath = "C:/seaweedfs",
    [string]$SeaweedIp = ""
)

$Root = $PSScriptRoot

function Start-Service {
    param(
        [string]$Name,
        [string]$WorkDir,
        [string]$Command
    )
    $full = "`$Host.UI.RawUI.WindowTitle = '$Name'; Write-Host ''; Write-Host '=== $Name ===' -ForegroundColor Cyan; Write-Host ''; cd '$WorkDir'; $Command; Write-Host 'Press any key to exit...'; `$null = `$Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", $full -WindowStyle Normal -WorkingDirectory $WorkDir
    Write-Host "  Started: [$Name]"
}

Write-Host ""
Write-Host "=== Herbarium Digitisation - Dev Stack ===" -ForegroundColor Cyan
Write-Host ""

# 0. PostgreSQL (Docker option only - a local install runs as a Windows
#    service and starts automatically, nothing to launch here)
if ($UsePostgresDocker) {
    Write-Host "[db]   PostgreSQL via Docker (port 5433)" -ForegroundColor Yellow
    $postgresDir = "$Root\docker\postgres"
    if (Test-Path $postgresDir) {
        Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$postgresDir'; docker-compose up" -WindowStyle Normal -WorkingDirectory $postgresDir
        Write-Host "  Started: [Postgres-Docker]"
    } else {
        Write-Host "  docker/postgres not found at $postgresDir - see README 'Option B - Docker'" -ForegroundColor Red
    }
} else {
    Write-Host "[db]   PostgreSQL: assumed running (local install auto-starts as a Windows service)" -ForegroundColor DarkGray
    Write-Host "         pass -UsePostgresDocker if you use the Docker option instead" -ForegroundColor DarkGray
}

# 0b. Redis (opt-in, Docker) - no native install path, same standalone `redis`
#     compose profile dev-quickstart.ps1 -Redis uses. Only starts the
#     container here; env (SESSION_DRIVER/CACHE_STORE/QUEUE_CONNECTION/
#     REDIS_CLIENT) is still dev-quickstart.ps1 -Redis's job. Docker missing,
#     not running, or the container failing to start is never fatal here -
#     warn and keep launching everything else.
#     Starts automatically when the .env actually points a driver at redis -
#     otherwise a plain relaunch after a reboot would leave every request that
#     touches sessions/cache/queue failing with "connection refused".
$redisInUse = $false
$laravelEnvForRedis = "$Root\herbarium_digitisation\.env"
if (Test-Path $laravelEnvForRedis) {
    $redisInUse = [bool](Select-String -Path $laravelEnvForRedis -Pattern '^\s*(SESSION_DRIVER|CACHE_STORE|QUEUE_CONNECTION)\s*=\s*redis\s*$' -Quiet)
}
if ($Redis -or $redisInUse) {
    Write-Host "[redis] Redis (Docker, port 6379)" -ForegroundColor Yellow
    $dockerOk = $false
    if (Get-Command docker -ErrorAction SilentlyContinue) {
        docker info 2>&1 | Out-Null
        $dockerOk = ($LASTEXITCODE -eq 0)
    }
    if (-not $dockerOk) {
        Write-Host "  Docker isn't available - skipping redis, continuing with everything else" -ForegroundColor DarkYellow
    } else {
        Push-Location $Root
        docker compose --profile redis up -d redis
        $redisExit = $LASTEXITCODE
        Pop-Location
        if ($redisExit -eq 0) {
            Write-Host "  Started: [redis]" -ForegroundColor Green
        } else {
            Write-Host "  redis failed to start (exit code $redisExit) - skipping it, continuing with everything else" -ForegroundColor DarkYellow
        }
    }
} else {
    Write-Host "[redis] Redis skipped (not in use per .env; pass -Redis to start it anyway)" -ForegroundColor DarkGray
}

# 1. Laravel backend
if (-not $SkipLaravel) {
    Write-Host "[1/10] Laravel backend (port 8000)" -ForegroundColor Yellow
    Start-Service -Name "Laravel" `
        -WorkDir "$Root\herbarium_digitisation" `
        -Command "php artisan serve --host 0.0.0.0 --port 8000"
} else {
    Write-Host "[1/10] Laravel backend skipped (-SkipLaravel) - make sure Apache is running on port 8000" -ForegroundColor DarkGray
}

# 2. Vite / React frontend
Write-Host "[2/10] Vite + React frontend (port 5173)" -ForegroundColor Yellow
Start-Service -Name "Vite" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "npm run dev"

# 3. Queue worker (IQC + CC + default)
Write-Host "[3/10] Queue worker (iqc + cc + default)" -ForegroundColor Yellow
Start-Service -Name "Queue" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "php artisan queue:work --queue=iqc,cc,default"

# 4. Queue worker (identification)
Write-Host "[4/10] Queue worker (identification)" -ForegroundColor Yellow
Start-Service -Name "Queue-ID" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "php artisan queue:work identification_database --queue=identification"

# 5. Reverb WebSocket server
Write-Host "[5/10] Reverb WebSocket (port 8080)" -ForegroundColor Yellow
Start-Service -Name "Reverb" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "php artisan reverb:start"

# 5b. Scheduler (hourly PCD auto-retrain threshold check)
Write-Host "[5b] Scheduler (schedule:work)" -ForegroundColor Yellow
Start-Service -Name "Scheduler" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "php artisan schedule:work"

# 6. SeaweedFS object storage
if (-not $SkipSeaweed) {
    Write-Host "[6/10] SeaweedFS object storage (S3 API :8333, filer UI :8888)" -ForegroundColor Yellow
    $weedExe = "$SeaweedPath/weed.exe"
    if (Test-Path $weedExe) {
        # weed.exe does not create its -dir itself - it fails fast
        # ("Check Meta Folder ... Writable: ... cannot find the file specified")
        # if the directory doesn't already exist, and does so inside its own
        # window, which opens and closes within about a second - easy to miss,
        # making the rest of this script look like it started SeaweedFS when
        # it actually crashed immediately. -Force makes this a no-op once the
        # directory already exists.
        New-Item -ItemType Directory -Force -Path "$SeaweedPath\data" | Out-Null

        # Kill any weed.exe left running from a previous session - otherwise it
        # squats on the S3/filer/master ports and the new instance below can't bind.
        $staleWeed = Get-Process -Name "weed" -ErrorAction SilentlyContinue
        if ($staleWeed) {
            Write-Host "  Stopping stale weed.exe from a previous session (PID $($staleWeed.Id -join ', '))" -ForegroundColor DarkGray
            $staleWeed | Stop-Process -Force
            Start-Sleep -Seconds 1
        }

        # Launched directly via Start-Process -ArgumentList (array), not the
        # shared Start-Service helper's inline '&' invocation - Windows
        # PowerShell 5.1's native command-line builder mis-tokenizes
        # "-flag.sub=value" args (e.g. -volume.port=8081) when run through '&',
        # silently splitting them into "-volume" + ".port=8081" and dropping
        # the intended port/config. Start-Process -ArgumentList bypasses that
        # broken code path and passes the array through untouched.
        # Advertised IP: -SeaweedIp if given, else the host in AWS_TEMPORARY_URL
        # (written by update-ip.ps1). Only used if it's one of THIS machine's
        # addresses - otherwise weed would advertise someone else's IP.
        if (-not $SeaweedIp) {
            $laravelEnv = "$Root\herbarium_digitisation\.env"
            if (Test-Path $laravelEnv) {
                $m = Select-String -Path $laravelEnv -Pattern '^\s*AWS_TEMPORARY_URL\s*=\s*https?://([^:/\s]+)' | Select-Object -First 1
                if ($m) { $SeaweedIp = $m.Matches[0].Groups[1].Value }
            }
        }
        $localIps = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { $_.IPAddress })
        $ipArgs = @()
        if ($SeaweedIp -and ($localIps -contains $SeaweedIp)) {
            $ipArgs = @("-ip=$SeaweedIp")
            Write-Host "  SeaweedFS advertised IP: $SeaweedIp" -ForegroundColor DarkGray
        } else {
            Write-Host "  SeaweedFS IP '$SeaweedIp' isn't on this machine - weed will auto-detect (pass -SeaweedIp <your IP> to pin)" -ForegroundColor DarkYellow
        }

        # Newer SeaweedFS releases always initialise an internal IAM/STS module
        # for the S3 server, even for plain static-key auth like s3.json's
        # identity - if it can't find a signing key for that module, IAM fails
        # to load entirely and every S3 request gets rejected ("no signing key
        # found for STS service" in weed_err.log). Setting this makes
        # SeaweedFS derive that signing key automatically; reusing the
        # Laravel app's own AWS_SECRET_ACCESS_KEY means there's nothing new to
        # configure. Start-Process below inherits this from the environment.
        $laravelEnvForSse = "$Root\herbarium_digitisation\.env"
        if (Test-Path $laravelEnvForSse) {
            $sseMatch = Select-String -Path $laravelEnvForSse -Pattern '^\s*AWS_SECRET_ACCESS_KEY\s*=\s*(.+)$' | Select-Object -First 1
            if ($sseMatch) { $env:WEED_S3_SSE_KEK_PASSPHRASE = $sseMatch.Matches[0].Groups[1].Value.Trim() }
        }

        $weedArgs = @(
            "server", "-filer", "-s3"
        ) + $ipArgs + @(
            "-ip.bind=0.0.0.0",
            "-s3.config=$SeaweedPath\s3.json",
            "-dir=$SeaweedPath\data",
            "-volume.port=8081",
            "-master.port=9333",
            "-filer.port=8888",
            "-s3.port=8333",
            # weed's default of 8 volumes (30 GB each) fills up once the SDM
            # rasters are published - writes then fail silently. Raise the cap.
            "-volume.max=20"
        )
        Start-Process -FilePath $weedExe -ArgumentList $weedArgs -WorkingDirectory $SeaweedPath -WindowStyle Normal
        Write-Host "  Started: [SeaweedFS]"
    } else {
        Write-Host "  weed.exe not found at $weedExe - see README 'SeaweedFS (Object Storage)'" -ForegroundColor Red
        Write-Host "  (pass -SeaweedPath to override, or -SkipSeaweed if not using S3 storage locally)" -ForegroundColor Red
    }
} else {
    Write-Host "[6/10] SeaweedFS skipped (-SkipSeaweed)" -ForegroundColor DarkGray
}

# 7. AI identification microservice
Write-Host "[7/10] AI identification (port 8001)" -ForegroundColor Yellow
Start-Service -Name "AI-ID" `
    -WorkDir "$Root\ai_service_identification" `
    -Command ".\.venv\Scripts\Activate.ps1; python -m uvicorn app.main:app --host 0.0.0.0 --reload --port 8001"

# 8. IQC microservice
Write-Host "[8/10] Image quality check (port 9001)" -ForegroundColor Yellow
Start-Service -Name "IQC" `
    -WorkDir "$Root\image_quality_check" `
    -Command ".\.venv\Scripts\Activate.ps1; python -m uvicorn app.main:app --host 0.0.0.0 --port 9001 --reload"

# 8b. Colour correction microservice
Write-Host "[8b] Colour correction (port 9002)" -ForegroundColor Yellow
Start-Service -Name "CC" `
    -WorkDir "$Root\colour_correction" `
    -Command ".\.venv\Scripts\Activate.ps1; python -m uvicorn app.main:app --host 0.0.0.0 --port 9002 --reload"

# 9. Ollama
if (-not $SkipOllama) {
    Write-Host "[9/10] Ollama serve" -ForegroundColor Yellow
    # The Windows Ollama installer's tray app already serves on 11434 at login;
    # a second `ollama serve` would just die with "address already in use".
    if (Test-NetConnection -ComputerName 127.0.0.1 -Port 11434 -InformationLevel Quiet -WarningAction SilentlyContinue) {
        Write-Host "  Ollama already listening on 11434 - not starting another" -ForegroundColor DarkGray
    } else {
        Start-Service -Name "Ollama" `
            -WorkDir "$Root" `
            -Command "ollama serve"
    }
} else {
    Write-Host "[9/10] Ollama skipped (-SkipOllama)" -ForegroundColor DarkGray
}

# 10. OCR pipeline
if (-not $SkipOcr) {
    Write-Host "[10/10] OCR pipeline - GLM-OCR (port 8002) - GPU required" -ForegroundColor Yellow
    Start-Service -Name "OCR" `
        -WorkDir "$Root\digitisation_pipeline\app" `
        -Command "..\ocr-env\Scripts\Activate.ps1; python -m uvicorn app:app --reload --host 0.0.0.0 --port 8002"
} else {
    Write-Host "[10/10] OCR pipeline skipped (-SkipOcr)" -ForegroundColor DarkGray
}

# Herbascan (separate repo)
if (-not $SkipHerbascan) {
    Write-Host "[opt]  HerbaScan backend (port 9000)" -ForegroundColor Yellow
    if (Test-Path $HerbascanPath) {
        Start-Service -Name "HerbaScan" `
            -WorkDir $HerbascanPath `
            -Command ".\.venv\Scripts\Activate.ps1; python -m uvicorn herbascan.api.main:app --host 0.0.0.0 --reload --port 9000"
    } else {
        Write-Host "  HerbascanPath not found: $HerbascanPath (pass -HerbascanPath to override)" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "All services launched. Check individual windows for errors." -ForegroundColor Green
Write-Host ""
Write-Host "Note: mobile QR scan needs APP_URL set to your LAN IP (not localhost)" -ForegroundColor DarkGray
Write-Host "  and an inbound firewall rule for port 8000. See README 'Mobile Phone-Scan Upload'." -ForegroundColor DarkGray
Write-Host ""
