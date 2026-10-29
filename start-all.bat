@echo off
rem Starts the whole Docker stack (all profiles) and publishes it over Tailscale HTTPS.
rem Run from anywhere; it switches to this folder first. Setup: README_MASTER.md,
rem "Sharing the Docker site over Tailscale (HTTPS)".
cd /d "%~dp0"

docker info >nul 2>&1
if errorlevel 1 (
  echo Docker is not running. Start Docker Desktop, then run this again.
  exit /b 1
)

where tailscale >nul 2>&1
if errorlevel 1 (
  echo WARNING: tailscale not found, skipping the HTTPS ports.
) else (
  echo Publishing Tailscale HTTPS ports: 443 app, 8443 S3, 10000 Reverb...
  tailscale serve --bg --https=443 http://127.0.0.1:8000
  tailscale serve --bg --https=8443 http://127.0.0.1:8333
  tailscale serve --bg --https=10000 http://127.0.0.1:8080
)

echo.
echo Starting containers...
docker compose --profile id --profile dig --profile herbascan up -d
if errorlevel 1 (
  echo docker compose failed.
  exit /b 1
)

echo.
docker compose --profile id --profile dig --profile herbascan ps --format "table {{.Service}}\t{{.Status}}"
echo.
where tailscale >nul 2>&1
if not errorlevel 1 tailscale serve status
