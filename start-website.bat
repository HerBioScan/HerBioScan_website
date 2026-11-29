@echo off
setlocal EnableDelayedExpansion
REM start-website.bat - Launch the website (Laravel backend + Vite frontend +
REM SeaweedFS storage), with prompts to optionally also start the Colour
REM Correction service and/or the GLM-OCR pipeline.
REM Everything else (AI identification, IQC, HerbaScan, Ollama) is still
REM skipped - see start-dev.ps1 for the full stack.
REM Usage: double-click, or run "start-website.bat" from a terminal.
REM
REM Override the SeaweedFS folder (must contain weed.exe, s3.json, and a
REM data\ dir) by setting SEAWEED_PATH before running, e.g.:
REM   set SEAWEED_PATH=D:\seaweedfs
REM   start-website.bat
REM
REM Override the IP SeaweedFS advertises with SEAWEED_IP (default: host of
REM AWS_TEMPORARY_URL in herbarium_digitisation\.env, set by update-ip.ps1).

if not defined SEAWEED_PATH set SEAWEED_PATH=C:\seaweedfs

set ROOT=%~dp0
set APP=%ROOT%herbarium_digitisation

echo.
echo === Herbarium Digitisation - Website Only ===
echo.

REM Free ports 8000 (Laravel) and 5173 (Vite) if a previous session's php/node
REM is still holding them - otherwise artisan fails to bind and Vite silently
REM moves to another port. Only php/node processes are touched.
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8000,5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.Name -in 'php','node') { Write-Host ('  Stopping stale ' + $p.Name + ' (PID ' + $p.Id + ') on port ' + $_.LocalPort); Stop-Process -Id $p.Id -Force } }"

REM IP SeaweedFS advertises: SEAWEED_IP if set, else the host in AWS_TEMPORARY_URL
REM (written by update-ip.ps1). Only used if it's one of THIS machine's
REM addresses - otherwise weed auto-detects rather than advertise someone else's IP.
if not defined SEAWEED_IP (
    for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "$m = Select-String -Path '%APP%\.env' -Pattern '^\s*AWS_TEMPORARY_URL\s*=\s*https?://([^:/\s]+)'; if ($m) { $ip = $m[0].Matches[0].Groups[1].Value; if (@(Get-NetIPAddress -AddressFamily IPv4).IPAddress -contains $ip) { $ip } }"`) do set SEAWEED_IP=%%i
)
set WEED_IP_ARG=
if defined SEAWEED_IP set WEED_IP_ARG=-ip=%SEAWEED_IP%

echo [1/3] Laravel backend (port 8000)
start "Laravel" cmd /k "cd /d "%APP%" && php artisan serve --host 0.0.0.0 --port 8000"

echo [2/3] Vite + React frontend (port 5173)
start "Vite" cmd /k "cd /d "%APP%" && npm run dev"

echo [3/3] SeaweedFS object storage (S3 API :8333, filer UI :8888)
if exist "%SEAWEED_PATH%\weed.exe" (
    REM Kill any weed.exe left running from a previous session - otherwise it
    REM squats on the S3/filer/master ports and the new instance can't bind.
    REM -volume.max=20 below: weed's default of 8 volumes (30 GB each) fills up
    REM once the SDM rasters are published, and writes then fail silently.
    taskkill /F /IM weed.exe >nul 2>&1
    timeout /t 1 /nobreak >nul
    if defined SEAWEED_IP (echo   SeaweedFS advertised IP: %SEAWEED_IP%) else (echo   No local SeaweedFS IP found in AWS_TEMPORARY_URL - weed will auto-detect)
    start "SeaweedFS" cmd /k "cd /d "%SEAWEED_PATH%" && weed.exe server -filer -s3 %WEED_IP_ARG% -ip.bind=0.0.0.0 -s3.config=%SEAWEED_PATH%\s3.json -dir=%SEAWEED_PATH%\data -volume.port=8081 -master.port=9333 -filer.port=8888 -s3.port=8333 -volume.max=20"
) else (
    echo   weed.exe not found at %SEAWEED_PATH% - see README "SeaweedFS (Object Storage)"
    echo   ^(set SEAWEED_PATH before running this script to override^)
)

set CC_DIR=%ROOT%colour_correction
set CC_VENV=%CC_DIR%\.venv\Scripts\activate.bat

if exist "%CC_VENV%" (
    echo.
    echo [opt] Colour Correction service (port 9002)
    set START_CC=
    set /p START_CC="  Start it? (y/N): "
    if /i "!START_CC!"=="y" (
        start "Colour-Correction" cmd /k "cd /d "%CC_DIR%" && .venv\Scripts\activate.bat && uvicorn app.main:app --host 0.0.0.0 --port 9002 --reload"
        echo   Started: [Colour-Correction]
    )
) else (
    echo.
    echo [opt] Colour Correction service skipped - venv not found at %CC_VENV%
    echo   ^(see colour_correction\INTEGRATION_PLAN.md to set it up^)
)

set OCR_APP_DIR=%ROOT%digitisation_pipeline\app
set OCR_VENV=%ROOT%digitisation_pipeline\ocr-env\Scripts\activate.bat

if exist "%OCR_VENV%" (
    echo.
    echo [opt] OCR Pipeline - GLM-OCR (port 8002) - GPU required
    set START_OCR=
    set /p START_OCR="  Start it? (y/N): "
    if /i "!START_OCR!"=="y" (
        start "OCR" cmd /k "cd /d "%OCR_APP_DIR%" && ..\ocr-env\Scripts\activate.bat && python -m uvicorn app:app --reload --host 0.0.0.0 --port 8002"
        echo   Started: [OCR]
    )
) else (
    echo.
    echo [opt] OCR Pipeline skipped - venv not found at %OCR_VENV%
    echo   ^(see README "OCR Pipeline" to set it up^)
)

where docker >nul 2>&1
if %errorlevel%==0 (
    echo.
    echo [opt] Redis (Docker, port 6379)
    set START_REDIS=
    set /p START_REDIS="  Start it? (y/N): "
    if /i "!START_REDIS!"=="y" (
        docker info >nul 2>&1
        if errorlevel 1 (
            echo   Docker Desktop isn't running - skipping redis, continuing anyway
        ) else (
            docker compose --profile redis up -d redis
            if errorlevel 1 (
                echo   redis failed to start - skipping it, continuing anyway
            ) else (
                echo   Started: [Redis]
            )
        )
    )
) else (
    echo.
    echo [opt] Redis skipped - docker not found on PATH
)

echo.
echo Website launched. Check the opened windows for errors.
echo Visit http://localhost:8000 once all windows report ready.
echo.
