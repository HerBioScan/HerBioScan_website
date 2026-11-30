# Rebuild Docker images and recreate the containers.
#   .\rebuild-docker.ps1              default services (app, queues, reverb, iqc, cc, ...)
#   .\rebuild-docker.ps1 -All         also the id, dig and herbascan profiles (big, GPU stack)
#   .\rebuild-docker.ps1 -NoCache     ignore the layer cache
#   .\rebuild-docker.ps1 -BuildOnly   build, do not restart containers
param(
    [switch]$All,
    [switch]$NoCache,
    [switch]$BuildOnly
)

# Docker writes progress to stderr; with 'Stop' Windows PowerShell 5.1 treats that as an error.
# Exit codes are checked by hand below.
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot

$profiles = if ($All) { '--profile', 'id', '--profile', 'dig', '--profile', 'herbascan' } else { @() }
$build = @('build')
if ($NoCache) { $build += '--no-cache' }

docker compose @profiles @build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (-not $BuildOnly) {
    docker compose @profiles up -d
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    docker compose @profiles ps --format 'table {{.Service}}\t{{.Status}}'
}
