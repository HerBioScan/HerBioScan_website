@echo off
rem Starts or stops the whole Docker stack (all profiles) and its Tailscale HTTPS ports.
rem   start-docker-services.bat          asks what to do
rem   start-docker-services.bat start    start everything
rem   start-docker-services.bat stop     remove containers and unpublish the HTTPS ports
rem   start-docker-services.bat down     same as stop, then disconnect Tailscale (tailscale up to undo)
rem Stop uses compose down: containers and network go, images and volumes stay. Setup: README_MASTER.md,
rem "Sharing the Docker site over Tailscale (HTTPS)".
cd /d "%~dp0"

set "action=%~1"
if not defined action (
  echo 1 = Start everything, with HTTPS
  echo 2 = Stop everything: remove containers and Tailscale HTTPS ports
  echo 3 = Stop everything and disconnect Tailscale
  choice /c 123 /n /m "Choose 1, 2 or 3: "
  if errorlevel 3 (set "action=down") else if errorlevel 2 (set "action=stop") else (set "action=start")
)

docker info >nul 2>&1
if errorlevel 1 (
  echo Docker is not running. Start Docker Desktop, then run this again.
  exit /b 1
)

where tailscale >nul 2>&1
set "has_ts=%errorlevel%"

if /i "%action%"=="start" (
  if "%has_ts%"=="0" (
    echo Publishing Tailscale HTTPS ports: 443 app, 8443 S3, 10000 Reverb...
    tailscale serve --bg --https=443 http://127.0.0.1:8000
    tailscale serve --bg --https=8443 http://127.0.0.1:8333
    tailscale serve --bg --https=10000 http://127.0.0.1:8080
  ) else (
    echo WARNING: tailscale not found, skipping the HTTPS ports.
  )
  echo.
  echo Starting containers...
  rem herbascan-cli is a one-shot batch job (run it with: docker compose --profile herbascan run --rm herbascan-cli), so keep it out of up.
  docker compose --profile id --profile dig --profile herbascan --profile redis up -d --scale herbascan-cli=0
  if errorlevel 1 (
    echo docker compose failed.
    exit /b 1
  )
  echo.
  docker compose --profile id --profile dig --profile herbascan --profile redis ps --format "table {{.Service}}\t{{.Status}}"
  echo.
  if "%has_ts%"=="0" tailscale serve status
  exit /b 0
)

if /i "%action%"=="stop" set "stop_ok=1"
if /i "%action%"=="down" set "stop_ok=1"
if defined stop_ok (
  echo Removing containers...
  docker compose --profile "*" down
  if "%has_ts%"=="0" (
    echo Removing Tailscale HTTPS ports...
    tailscale serve reset
    if /i "%action%"=="down" (
      echo Disconnecting Tailscale...
      tailscale down
    )
  )
  echo Done. Images and data volumes are kept.
  exit /b 0
)

echo Unknown option "%action%". Use start, stop or down.
exit /b 1
