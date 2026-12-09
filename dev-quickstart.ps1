<#
Native dev one-command setup + launch -- the automated version of
handover/QUICKSTART-DEV.md's manual steps 1-10, update-ip.ps1, and
start-dev.ps1 all in one (see that doc for the full explanation of *why* each
setup step works the way it does, and native-specific troubleshooting).

By default this does everything: setup, then update-ip.ps1 (patches every
.env to this team's fixed Phyllis/Michael/Damian LAN-IP split -- see that
script's header), then start-dev.ps1 (opens a window per service). Pass
-SetupOnly to stop after setup instead, the way this script used to behave
unconditionally -- useful if you want to review/edit .env values, or run
update-ip.ps1/start-dev.ps1 yourself with non-default flags (e.g.
start-dev.ps1 -SkipHerbascan -SeaweedIp).

Usage:
  .\dev-quickstart.ps1                      # setup, then update-ip + start-dev automatically
  .\dev-quickstart.ps1 -Profiles id,dig      # also set up ai-identification / OCR pipeline venvs (+ launch them);
                                             #   dig also runs `ollama pull` for the OCR pipeline's LLM
  .\dev-quickstart.ps1 -Profiles herbascan   # also clone + set up the HerbaScan repo (see below) (+ launch it)
  .\dev-quickstart.ps1 -Profiles herbascan -HerbascanGpu   # same, with CUDA torch + onnxruntime-gpu instead of CPU
  .\dev-quickstart.ps1 -Redis                # also brings up the redis container + points cache/session/queue at it
  .\dev-quickstart.ps1 -Full                 # everything this script can set up: -Profiles id,dig,herbascan -Redis
  .\dev-quickstart.ps1 -SkipImages           # skip the ~2.1GB demo image set (homepage gallery stays empty)
  .\dev-quickstart.ps1 -SkipModels           # skip model weights + images entirely (HerbaScan's too)
  .\dev-quickstart.ps1 -SetupOnly            # stop after setup -- don't touch IPs, don't launch anything
  .\dev-quickstart.ps1 -Status               # read-only -- report what's missing/broken, change nothing

-Full is scoped to what this script can actually do -- it matches quickstart.ps1's
-Full except for SDM, which this script never covers (see below). It does not imply
-HerbascanGpu; pass that yourself on a CUDA machine.

-Profiles herbascan sets up HerbaScan (the separate HerBioScan-Segmentation repo,
a sibling folder of this one -- override with -HerbascanPath): clones it if missing,
creates its .venv, installs it (+ the ruler_match extra, + detectron2 cloned and built
if MSVC Build Tools are present), downloads its weights (~18GB, `herbascan
--download-weights`), and writes its herbascan\api\.env with the matching
HERBASCAN_API_KEY / callback token from herbarium_digitisation\.env. -SkipModels skips
the weights download only.

-Profiles dig also runs `ollama pull` (model from digitisation_pipeline\.env's LLM_MODEL,
default qwen2.5:7b-instruct), starting `ollama serve` just long enough for the pull if the
Ollama server isn't already up. Ollama itself must be installed (checked up front).

update-ip.ps1 always applies this team's fixed 3-machine IP table regardless
of -Profiles -- it's this team's normal day-to-day arrangement, not a
decoupled-mode opt-in. If you genuinely want a single-machine "everything on
localhost" run instead, use -SetupOnly and skip update-ip.ps1 yourself.

-Redis needs Docker Desktop even in this native setup -- Redis has no native
install path here, only the docker-compose.yml `redis` container (profile
`redis`), shared by native and Docker Laravel alike via its published
127.0.0.1:6379 port. It's left running after this script finishes (unlike the
temporary SeaweedFS instance below) since start-dev.ps1 never starts one.

Prerequisites this script checks for but does NOT install: PHP 8.2.35, Composer,
Node 20+, PostgreSQL (running, with an empty herbarium_db already created),
Python 3.11, plus Ollama for -Profiles dig and git for -Profiles herbascan (and,
for HerbaScan's detectron2 build, MSVC C++ Build Tools -- warned about, not
required). If any are missing it prints exactly which version, where to get
it, and what to do right after installing it (see $Prerequisites below) --
full detail in docs/INSTALLATION_MANUAL.md §3.1. PHP's own extensions/upload
limits ARE handled automatically (step 0a below), unlike the others.
The SDM pipeline is never set up by this script -- see handover/QUICKSTART.md's
SDM/WFO sections, run as-is from this checkout.

Safe to re-run: never regenerates APP_KEY/tokens that are already set, never
overwrites an existing s3.json, and never re-runs db:seed against a database
that already has rows.
#>
param(
    [string[]]$Profiles = @(),
    [switch]$Redis,
    [switch]$Full,
    [switch]$SkipImages,
    [switch]$SkipModels,
    [switch]$SetupOnly,
    [switch]$Status,
    [switch]$HerbascanGpu,
    # The HerbaScan repo (HerBioScan-Segmentation) -- a sibling folder of this one by default.
    [string]$HerbascanPath = (Join-Path (Split-Path $PSScriptRoot -Parent) 'HerBioScan-Segmentation')
)

if ($Full) {
    $Profiles = @($Profiles + @('id', 'dig', 'herbascan') | Select-Object -Unique)
    $Redis = $true
}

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

# Antivirus / indexers can hold a file for a moment right after it was written, and
# several values get written to the same file back to back -- retry instead of
# dying halfway through (which left .env with only some of its tokens).
function Write-LinesWithRetry {
    param([string]$Path, $Lines)
    # .NET rather than Set-Content: PowerShell 5.1's Set-Content also fails on a busy
    # file with "Stream was not readable". Same ANSI encoding as Set-Content used.
    # (.NET resolves relative paths against the process folder, not PowerShell's.)
    $full = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
    for ($attempt = 1; ; $attempt++) {
        try {
            [System.IO.File]::WriteAllLines($full, [string[]]@($Lines), [System.Text.Encoding]::Default)
            return
        } catch {
            if ($attempt -ge 20) { throw }
            Start-Sleep -Milliseconds 500
        }
    }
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
    Write-LinesWithRetry -Path $Path -Lines $lines
}

function Test-Tool {
    param([string]$Command)
    return [bool](Get-Command $Command -ErrorAction SilentlyContinue)
}

function Test-Port {
    param([int]$Port)
    return [bool](Test-NetConnection -ComputerName 127.0.0.1 -Port $Port -InformationLevel Quiet -WarningAction SilentlyContinue)
}

# ollama.exe is on PATH after a normal install, but a terminal opened before the
# install won't see it yet -- fall back to the installer's default location.
function Get-OllamaExe {
    $cmd = Get-Command ollama -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $default = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
    if (Test-Path $default) { return $default }
    return $null
}

# detectron2 compiles C++/CUDA ops with MSVC on Windows. pip finds the compiler
# itself via vswhere (no developer prompt needed), so "installed" is enough.
function Test-MsvcBuildTools {
    if (Test-Tool 'cl') { return $true }
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (-not (Test-Path $vswhere)) { return $false }
    $found = & $vswhere -products '*' -requires 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64' -property installationPath
    return [bool]$found
}

# Runs a native command that's allowed to fail, without tripping
# $ErrorActionPreference='Stop' on its stderr output. Returns the exit code.
function Invoke-Quiet {
    param([string]$Exe, [string[]]$Arguments)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & $Exe @Arguments 2>&1 | Out-Null
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    return $code
}

function Stop-OnFailure {
    param([string]$Description)
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[FAIL] $Description (exit code $LASTEXITCODE)" -ForegroundColor Red
        Pop-Location -ErrorAction SilentlyContinue
        exit 1
    }
}

# docs/INSTALLATION_MANUAL.md section 3.1's manual php.ini steps -- a stock
# php.ini-production/-development ships every extension commented out, and
# its upload/memory/timeout defaults are too small for high-res specimen
# photos. composer install and the app itself won't run without the
# extensions; php artisan serve (what start-dev.ps1 runs) needs the limits.
$RequiredPhpExtensions = @('curl', 'fileinfo', 'gd', 'mbstring', 'exif', 'openssl', 'pdo_pgsql', 'pgsql', 'zip')
$RequiredPhpIniValues = @{
    'upload_max_filesize' = '500M'
    'post_max_size'       = '500M'
    'memory_limit'        = '1024M'
    'max_execution_time'  = '300'
}

function ConvertTo-PhpIniBytes {
    param([string]$Raw)
    if ($Raw -match '^-1$') { return [int64]::MaxValue }
    if ($Raw -match '^(\d+)\s*([KMG]?)$') {
        $n = [int64]$Matches[1]
        switch ($Matches[2]) {
            'K' { return $n * 1KB }
            'M' { return $n * 1MB }
            'G' { return $n * 1GB }
            default { return $n }
        }
    }
    return 0
}

function Get-PhpIniPath {
    $loaded = (php --ini 2>&1 | Select-String '^Loaded Configuration File:\s*(.*)$' | Select-Object -First 1)
    if ($loaded) {
        $val = $loaded.Matches[0].Groups[1].Value.Trim()
        if ($val -and $val -ne '(none)') { return $val }
    }

    # No php.ini loaded at all -- find php.exe's own folder and bootstrap one
    # from whichever template ships there, same as the manual step.
    $phpExe = (Get-Command php -ErrorAction SilentlyContinue).Source
    if (-not $phpExe) { return $null }
    $phpDir = Split-Path $phpExe -Parent
    $template = Get-ChildItem $phpDir -Filter 'php.ini-production' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $template) { $template = Get-ChildItem $phpDir -Filter 'php.ini-development' -ErrorAction SilentlyContinue | Select-Object -First 1 }
    if (-not $template) { return $null }

    $iniPath = Join-Path $phpDir 'php.ini'
    Copy-Item $template.FullName $iniPath
    Write-Host "  Created: $iniPath (copied from $($template.Name))" -ForegroundColor Green
    return $iniPath
}

# Idempotent -- only uncomments/adds extensions and raises values that are
# too low, never lowers one an admin already set higher by hand.
function Set-PhpIniRequirements {
    $iniPath = Get-PhpIniPath
    if (-not $iniPath) {
        Write-Host "  Couldn't find or create a php.ini next to php.exe -- configure it by hand, see docs/INSTALLATION_MANUAL.md section 3.1." -ForegroundColor Red
        return
    }

    $lines = @(Get-Content $iniPath)
    $changed = $false

    foreach ($ext in $RequiredPhpExtensions) {
        $activePattern = "^\s*extension\s*=\s*$([regex]::Escape($ext))(\.dll)?\s*$"
        if ($lines | Where-Object { $_ -match $activePattern }) { continue }

        $commentedPattern = "^\s*;\s*extension\s*=\s*$([regex]::Escape($ext))(\.dll)?\s*$"
        $idx = -1
        for ($i = 0; $i -lt $lines.Count; $i++) {
            if ($lines[$i] -match $commentedPattern) { $idx = $i; break }
        }
        if ($idx -ge 0) {
            $lines[$idx] = $lines[$idx] -replace '^\s*;\s*', ''
            Write-Host "  Enabled: extension=$ext" -ForegroundColor Green
        } else {
            $lines += "extension=$ext"
            Write-Host "  Added: extension=$ext (no commented line found)" -ForegroundColor Green
        }
        $changed = $true
    }

    foreach ($key in $RequiredPhpIniValues.Keys) {
        $desired = $RequiredPhpIniValues[$key]
        $pattern = "^\s*;?\s*$key\s*=\s*(\S+)"
        $idx = -1
        for ($i = 0; $i -lt $lines.Count; $i++) {
            if ($lines[$i] -match $pattern) { $idx = $i; break }
        }
        if ($idx -ge 0) {
            $currentRaw = [regex]::Match($lines[$idx], $pattern).Groups[1].Value
            $satisfied = ($key -eq 'max_execution_time' -and $currentRaw -eq '0') -or
                         ($currentRaw -eq '-1') -or
                         ((ConvertTo-PhpIniBytes $currentRaw) -ge (ConvertTo-PhpIniBytes $desired))
            if ($satisfied) { continue }
            $lines[$idx] = "$key = $desired"
            Write-Host "  Raised: $key = $desired (was $currentRaw)" -ForegroundColor Green
        } else {
            $lines += "$key = $desired"
            Write-Host "  Added: $key = $desired" -ForegroundColor Green
        }
        $changed = $true
    }

    if ($changed) {
        Write-LinesWithRetry -Path $iniPath -Lines $lines
        Write-Host "  Updated: $iniPath" -ForegroundColor Green
    } else {
        Write-Host "  Skip (already configured): $iniPath" -ForegroundColor DarkGray
    }
}

# Full prerequisite detail (docs/INSTALLATION_MANUAL.md section 3.1 in full) --
# shown inline whenever one is missing, so the fix is on-screen instead of a
# bare pointer to go read another doc. Keyed by the PATH command checked for
# ('npm' reports under 'node', same install/no separate download).
$Prerequisites = [ordered]@{
    'php' = @{
        Name        = 'PHP'
        Required    = '8.2.35 exactly -- not just "8.2+" (fixes two unauthenticated RCEs; 8.2 itself reaches end-of-life 2026-12-31)'
        Url         = 'https://windows.php.net/downloads/releases/  (x64, Non Thread Safe zip, version 8.2.35)'
        PostInstall = 'Extract it, add the folder to your user PATH, open a new terminal, confirm with "php -v". Extensions + upload/memory/timeout limits are handled for you by this script (step 0a below) -- no php.ini editing needed by hand.'
    }
    'composer' = @{
        Name        = 'Composer'
        Required    = 'any current version'
        Url         = 'https://getcomposer.org/download/'
        PostInstall = 'Its Windows installer locates your PHP automatically. Confirm with "composer -V".'
    }
    'node' = @{
        Name        = 'Node.js + npm'
        Required    = '20 LTS or newer'
        Url         = 'https://nodejs.org/  (or: winget install -e --id OpenJS.NodeJS.LTS)'
        PostInstall = 'npm installs alongside it automatically. Confirm with "node -v" and "npm -v".'
    }
    'python' = @{
        Name        = 'Python'
        Required    = '3.11 recommended (this repo''s requirements.txt files also work on 3.10-3.13)'
        Url         = 'https://www.python.org/downloads/release/python-3119/'
        PostInstall = 'Tick "Add python.exe to PATH" during install -- easy to miss, and nothing later in setup works without it. Confirm with "python --version".'
    }
    'postgresql' = @{
        Name        = 'PostgreSQL'
        Required    = 'running, with an empty herbarium_db database already created'
        Url         = 'https://www.postgresql.org/download/windows/'
        PostInstall = 'During setup: set a password for the postgres superuser (write it down), keep the default port 5432, install pgAdmin 4 when offered. Then in pgAdmin 4: right-click Databases -> Create > Database, name it herbarium_db. It installs as a Windows service and starts automatically -- nothing to launch by hand. If your postgres password isn''t the default "postgres", edit DB_PASSWORD in herbarium_digitisation\.env after this script''s env step creates it.'
    }
    # Only required for -Profiles dig / herbascan respectively -- checked up front
    # so a missing one fails in seconds, not after hours of downloads.
    'ollama' = @{
        Name        = 'Ollama (required for -Profiles dig)'
        Required    = 'any current version; needs ~5GB free for the qwen2.5:7b-instruct pull'
        Url         = 'https://ollama.com/download/windows  (or: winget install -e --id Ollama.Ollama)'
        PostInstall = 'Its Windows installer starts the server in the tray automatically. Confirm with "ollama --version". This script runs the model pull itself.'
    }
    'git' = @{
        Name        = 'Git (required for -Profiles herbascan)'
        Required    = 'any current version'
        Url         = 'https://git-scm.com/download/win  (or: winget install -e --id Git.Git)'
        PostInstall = 'Open a new terminal afterwards and confirm with "git --version". Used to clone HerBioScan-Segmentation, detectron2 and (via pip) LightGlue.'
    }
}

function Show-PrerequisiteDetail {
    param([string]$Key, [string]$Color = 'DarkGray')
    $p = $Prerequisites[$Key]
    Write-Host "    Need:    $($p.Required)" -ForegroundColor $Color
    Write-Host "    Get it:  $($p.Url)" -ForegroundColor $Color
    Write-Host "    Then:    $($p.PostInstall)" -ForegroundColor $Color
}

function Get-ToolVersionLine {
    param([string]$Command, [string[]]$VersionArgs)
    try {
        $out = & $Command @VersionArgs 2>&1 | Select-Object -First 1
        return ($out | Out-String).Trim()
    } catch {
        return ''
    }
}

# ---------------------------------------------------------------------------
# HerbaScan (-Profiles herbascan) -- the separate HerBioScan-Segmentation repo.
# Same steps as that repo's own QUICKSTART.md, in the same order (the CUDA torch
# reinstall has to come before detectron2, which compiles against whatever torch
# is installed at the time).
# ---------------------------------------------------------------------------
function Initialize-Herbascan {
    $hsPy  = Join-Path $HerbascanPath '.venv\Scripts\python.exe'
    $hsExe = Join-Path $HerbascanPath '.venv\Scripts\herbascan.exe'
    $hsEnv = Join-Path $HerbascanPath 'herbascan\api\.env'

    # 1. Repo itself.
    if (Test-Path (Join-Path $HerbascanPath 'pyproject.toml')) {
        Write-Host "  Skip (already present): $HerbascanPath" -ForegroundColor DarkGray
    } else {
        if ((Test-Path $HerbascanPath) -and (Get-ChildItem $HerbascanPath -Force | Select-Object -First 1)) {
            Write-Host "[FAIL] $HerbascanPath exists, isn't empty and isn't the HerBioScan-Segmentation repo -- move it or pass -HerbascanPath" -ForegroundColor Red
            exit 1
        }
        Write-Host "  Cloning HerBioScan-Segmentation into $HerbascanPath ..." -ForegroundColor DarkGray
        git clone https://github.com/HerBioScan/HerBioScan-Segmentation.git $HerbascanPath
        Stop-OnFailure "git clone HerBioScan-Segmentation"
    }

    # 2. venv + package.
    if (-not (Test-Path $hsPy)) {
        python -m venv (Join-Path $HerbascanPath '.venv')
        Stop-OnFailure "python -m venv (HerbaScan)"
    }
    Push-Location $HerbascanPath
    $extra = if ($HerbascanGpu) { 'gpu' } else { 'cpu' }
    Write-Host "  pip install -e `".[dev,$extra]`" (+ ruler_match)..." -ForegroundColor DarkGray
    & $hsPy -m pip install -e ".[dev,$extra]"
    Stop-OnFailure "pip install -e .[dev,$extra] (HerbaScan)"
    & $hsPy -m pip install -e ".[ruler_match]"
    Stop-OnFailure "pip install -e .[ruler_match] (HerbaScan)"

    # 3. GPU only: plain `pip install torch` is always the CPU wheel.
    if ($HerbascanGpu) {
        Write-Host "  Reinstalling torch from the CUDA 12.8 index..." -ForegroundColor DarkGray
        & $hsPy -m pip uninstall -y torch torchvision torchaudio
        & $hsPy -m pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128
        Stop-OnFailure "pip install torch (cu128)"
        $cudaOut = (& $hsPy -c "import torch; print(torch.cuda.is_available())" | Out-String).Trim()
        if ($cudaOut -eq 'True') {
            Write-Host "  torch.cuda.is_available() = True" -ForegroundColor Green
        } else {
            Write-Host "  torch.cuda.is_available() = $cudaOut -- no usable GPU/driver for cu128 (match the index to nvidia-smi); HerbaScan will run on CPU" -ForegroundColor DarkYellow
        }
    }

    # 4. detectron2 -- the default leaf segmenter. Vendored (gitignored, not on PyPI),
    #    so clone it like quickstart.ps1 does. A failed/skipped build is not fatal:
    #    HerbaScan logs a warning and falls back to SAM-HQ masks.
    $d2Imported = (Invoke-Quiet $hsPy @('-c', 'import detectron2')) -eq 0
    if ($d2Imported) {
        Write-Host "  Skip (already installed): detectron2" -ForegroundColor DarkGray
    } elseif (-not (Test-MsvcBuildTools)) {
        Write-Host "  Skipping detectron2: MSVC C++ Build Tools not found (needed to compile it on Windows)." -ForegroundColor DarkYellow
        Write-Host "    Install 'Desktop development with C++' from https://visualstudio.microsoft.com/visual-cpp-build-tools/ and re-run -Profiles herbascan." -ForegroundColor DarkYellow
        Write-Host "    Until then HerbaScan falls back to SAM-HQ leaf masks -- works, but it isn't the intended setup." -ForegroundColor DarkYellow
    } else {
        if (-not (Test-Path 'detectron2\setup.py')) {
            Write-Host "  Cloning detectron2 into $HerbascanPath\detectron2 (one-off)..." -ForegroundColor DarkGray
            git clone --depth 1 https://github.com/facebookresearch/detectron2.git detectron2
            Stop-OnFailure "git clone detectron2"
        }
        Write-Host "  Building detectron2 (several minutes)..." -ForegroundColor DarkGray
        & $hsPy -m pip install -e detectron2/ --no-build-isolation
        if ($LASTEXITCODE -ne 0) {
            Write-Host "  detectron2 build failed (exit code $LASTEXITCODE) -- continuing; HerbaScan falls back to SAM-HQ leaf masks. See HerBioScan-Segmentation's README#detectron2." -ForegroundColor DarkYellow
        } else {
            Write-Host "  Installed: detectron2" -ForegroundColor Green
        }
    }

    # 5. Weights (~18GB) -- HerbaScan's own downloader, which also re-fetches any
    #    file whose size/hash changed upstream. Must run from the repo root (the
    #    config's weight paths are relative).
    if ($SkipModels) {
        Write-Host "  HerbaScan weights skipped (-SkipModels) -- run 'herbascan --download-weights' in $HerbascanPath later" -ForegroundColor DarkGray
    } else {
        Write-Host "  herbascan --download-weights (~18GB first time)..." -ForegroundColor DarkGray
        & $hsExe --download-weights
        Stop-OnFailure "herbascan --download-weights"
        & $hsExe --check-weights
    }

    # 6. herbascan\api\.env -- paths + callback URL only where still empty; the two
    #    shared secrets are copied from Laravel's .env (names differ for the callback token).
    if (-not (Test-Path $hsEnv)) {
        Copy-Item "$hsEnv.example" $hsEnv
        Write-Host "  Created: $hsEnv" -ForegroundColor Green
    }
    $uploads = Join-Path $HerbascanPath 'data\uploads'
    $outputs = Join-Path $HerbascanPath 'data\outputs'
    New-Item -ItemType Directory -Force $uploads, $outputs | Out-Null
    $hsDefaults = [ordered]@{
        'HERBASCAN_UPLOAD_DIR'  = $uploads
        'HERBASCAN_OUTPUT_DIR'  = $outputs
        'PORT'                  = '9000'
        # localhost here; update-ip.ps1 patches it to the Laravel host's LAN IP.
        'LARAVEL_CALLBACK_URL'  = 'http://localhost:8000/api/internal/herbascan/jobs'
    }
    foreach ($key in $hsDefaults.Keys) {
        if (Get-EnvValue -Path $hsEnv -Key $key) {
            Write-Host "  Skip (already set): $key" -ForegroundColor DarkGray
        } else {
            Set-EnvValue -Path $hsEnv -Key $key -Value $hsDefaults[$key]
            Write-Host "  Set: $key" -ForegroundColor Green
        }
    }
    $sharedSecrets = [ordered]@{ 'LARAVEL_CALLBACK_TOKEN' = 'HERBASCAN_CALLBACK_TOKEN'; 'HERBASCAN_API_KEY' = 'HERBASCAN_API_KEY' }
    foreach ($key in $sharedSecrets.Keys) {
        $laravelKey = $sharedSecrets[$key]
        $want = Get-EnvValue -Path $LaravelEnv -Key $laravelKey
        $have = Get-EnvValue -Path $hsEnv -Key $key
        if (-not $want) {
            Write-Host "  $LaravelEnv has no $laravelKey yet -- can't fill HerbaScan's $key" -ForegroundColor Red
        } elseif (-not $have) {
            Set-EnvValue -Path $hsEnv -Key $key -Value $want
            Write-Host "  Set: $key (= Laravel's $laravelKey)" -ForegroundColor Green
        } elseif ($have -ne $want) {
            Write-Host "  [warn] HerbaScan's $key differs from Laravel's $laravelKey -- left as is; they must match or callbacks/API calls get 401" -ForegroundColor DarkYellow
        } else {
            Write-Host "  Skip (already matches Laravel's $laravelKey): $key" -ForegroundColor DarkGray
        }
    }
    Pop-Location
}

# ---------------------------------------------------------------------------
# Ollama model (-Profiles dig) -- `ollama pull` for the OCR pipeline's LLM pass.
# Docker's ollama container fetches the same model (stock Qwen2.5 Modelfile, Q4_K_M)
# from the HF repo instead; a plain pull yields the same model under the same name.
# ---------------------------------------------------------------------------
function Initialize-OllamaModel {
    $ollama = Get-OllamaExe
    $model = Get-EnvValue -Path 'digitisation_pipeline\.env' -Key 'LLM_MODEL'
    if (-not $model) { $model = 'qwen2.5:7b-instruct' }

    # The tray app normally has the server up already; if not, run one just long
    # enough to pull, and stop it again (start-dev.ps1 launches its own later).
    $serveProc = $null
    if (-not (Test-Port 11434)) {
        Write-Host "  Ollama server isn't running -- starting it temporarily for the pull" -ForegroundColor DarkGray
        $serveProc = Start-Process -FilePath $ollama -ArgumentList 'serve' -WindowStyle Hidden -PassThru
        $waited = 0
        while (-not (Test-Port 11434) -and $waited -lt 30) { Start-Sleep -Seconds 1; $waited++ }
        if ($waited -ge 30) {
            Write-Host "  Ollama didn't come up on 11434 within 30s -- skipping the pull; run 'ollama pull $model' yourself later" -ForegroundColor DarkYellow
            if ($serveProc) { Stop-Process -Id $serveProc.Id -Force -ErrorAction SilentlyContinue }
            return
        }
    }

    $installed = (& $ollama list | Out-String)
    if ($installed -match "(?m)^$([regex]::Escape($model))\s") {
        Write-Host "  Skip (already pulled): $model" -ForegroundColor DarkGray
    } else {
        Write-Host "  ollama pull $model (~4.7GB first time)..." -ForegroundColor DarkGray
        & $ollama pull $model
        Stop-OnFailure "ollama pull $model"
        Write-Host "  Pulled: $model" -ForegroundColor Green
    }

    if ($serveProc) {
        Stop-Process -Id $serveProc.Id -Force -ErrorAction SilentlyContinue
    }
}

# ---------------------------------------------------------------------------
# -Status: read-only report, no changes, nothing started.
# ---------------------------------------------------------------------------
if ($Status) {
    Write-Host ""
    Write-Host "=== dev-quickstart.ps1 -Status ===" -ForegroundColor Cyan
    Write-Host ""

    $versionArgs = @{ 'php' = @('-v'); 'composer' = @('-V'); 'node' = @('-v'); 'npm' = @('-v') }
    foreach ($t in @('php', 'composer', 'node', 'npm')) {
        if (Test-Tool $t) {
            $ver = Get-ToolVersionLine -Command $t -VersionArgs $versionArgs[$t]
            Write-Host "[ok]   $t is on PATH ($ver)" -ForegroundColor Green
        } else {
            Write-Host "[fail] $t not found on PATH" -ForegroundColor Red
            $prereqKey = if ($t -eq 'npm') { 'node' } else { $t }
            Show-PrerequisiteDetail -Key $prereqKey -Color 'Red'
        }
    }
    if ((Test-Tool 'python') -or (Test-Tool 'py')) {
        $pyCmd = if (Test-Tool 'python') { 'python' } else { 'py' }
        $ver = Get-ToolVersionLine -Command $pyCmd -VersionArgs @('--version')
        Write-Host "[ok]   python/py is on PATH ($ver)" -ForegroundColor Green
    } else {
        Write-Host "[fail] python/py not found on PATH" -ForegroundColor Red
        Show-PrerequisiteDetail -Key 'python' -Color 'Red'
    }

    $pgListening = Test-NetConnection -ComputerName 127.0.0.1 -Port 5432 -InformationLevel Quiet -WarningAction SilentlyContinue
    if ($pgListening) {
        Write-Host "[ok]   Something is listening on 127.0.0.1:5432 (PostgreSQL, presumably)" -ForegroundColor Green
    } else {
        Write-Host "[warn] Nothing listening on 127.0.0.1:5432 -- PostgreSQL may not be installed/running" -ForegroundColor DarkYellow
        Show-PrerequisiteDetail -Key 'postgresql' -Color 'DarkYellow'
    }

    if (Test-Tool 'php') {
        $loadedModules = @(php -m 2>&1)
        $missingExt = @($RequiredPhpExtensions | Where-Object { $loadedModules -notcontains $_ })
        if ($missingExt.Count -eq 0) { Write-Host "[ok]   php.ini has all required extensions" -ForegroundColor Green }
        else { Write-Host "[fail] php.ini is missing: $($missingExt -join ', ') -- re-run dev-quickstart.ps1 to enable them" -ForegroundColor Red }

        foreach ($key in $RequiredPhpIniValues.Keys) {
            $desired = $RequiredPhpIniValues[$key]
            $currentRaw = (php -r "echo ini_get('$key');" 2>&1 | Out-String).Trim()
            $satisfied = ($key -eq 'max_execution_time' -and $currentRaw -eq '0') -or
                         ($currentRaw -eq '-1') -or
                         ((ConvertTo-PhpIniBytes $currentRaw) -ge (ConvertTo-PhpIniBytes $desired))
            if ($satisfied) { Write-Host "[ok]   php.ini $key = $currentRaw" -ForegroundColor Green }
            else { Write-Host "[fail] php.ini $key = $currentRaw (want >= $desired) -- re-run dev-quickstart.ps1 to raise it" -ForegroundColor Red }
        }
    }

    $envFiles = @('herbarium_digitisation\.env', 'image_quality_check\.env', 'colour_correction\.env')
    if ($Profiles -contains 'id') { $envFiles += 'ai_service_identification\.env' }
    if ($Profiles -contains 'dig') { $envFiles += 'digitisation_pipeline\.env' }
    foreach ($f in $envFiles) {
        if (Test-Path $f) { Write-Host "[ok]   $f exists" -ForegroundColor Green }
        else { Write-Host "[fail] $f missing -- run dev-quickstart.ps1 to create it" -ForegroundColor Red }
    }

    if (Test-Path $LaravelEnv) {
        $checks = @(
<<<<<<< Updated upstream
            'APP_KEY', 'HERBASCAN_CALLBACK_TOKEN', 'IQC_CALLBACK_TOKEN', 'CC_CALLBACK_TOKEN',
            'OCR_CALLBACK_TOKEN', 'OCR_API_KEY', 'IDENTIFICATION_API_KEY', 'REVERB_APP_ID', 'REVERB_APP_KEY', 'REVERB_APP_SECRET'
=======
            'APP_KEY', 'HERBASCAN_CALLBACK_TOKEN', 'HERBASCAN_API_KEY', 'IQC_CALLBACK_TOKEN', 'CC_CALLBACK_TOKEN',
            'OCR_CALLBACK_TOKEN', 'IDENTIFICATION_API_KEY', 'REVERB_APP_ID', 'REVERB_APP_KEY', 'REVERB_APP_SECRET'
>>>>>>> Stashed changes
        )
        foreach ($k in $checks) {
            if (Get-EnvValue -Path $LaravelEnv -Key $k) { Write-Host "[ok]   $LaravelEnv has $k" -ForegroundColor Green }
            else { Write-Host "[fail] $LaravelEnv is missing $k" -ForegroundColor Red }
        }

        $driverKeys = @('SESSION_DRIVER', 'CACHE_STORE', 'QUEUE_CONNECTION')
        $redisDrivers = @($driverKeys | Where-Object { (Get-EnvValue -Path $LaravelEnv -Key $_) -eq 'redis' })
        if ($redisDrivers.Count -gt 0) {
            Write-Host "[ok]   Using redis for: $($redisDrivers -join ', ')" -ForegroundColor Green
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

    if ($Profiles -contains 'dig') {
        $ollamaExe = Get-OllamaExe
        if (-not $ollamaExe) {
            Write-Host "[fail] ollama not installed" -ForegroundColor Red
            Show-PrerequisiteDetail -Key 'ollama' -Color 'Red'
        } else {
            Write-Host "[ok]   ollama installed ($ollamaExe)" -ForegroundColor Green
            $statusModel = Get-EnvValue -Path 'digitisation_pipeline\.env' -Key 'LLM_MODEL'
            if (-not $statusModel) { $statusModel = 'qwen2.5:7b-instruct' }
            if (Test-Port 11434) {
                $have = (& $ollamaExe list | Out-String)
                if ($have -match "(?m)^$([regex]::Escape($statusModel))\s") { Write-Host "[ok]   ollama model $statusModel pulled" -ForegroundColor Green }
                else { Write-Host "[fail] ollama model $statusModel not pulled -- re-run dev-quickstart.ps1 -Profiles dig (or: ollama pull $statusModel)" -ForegroundColor Red }
            } else {
                Write-Host "[warn] ollama server isn't running on 11434 -- can't check whether $statusModel is pulled" -ForegroundColor DarkYellow
            }
        }
    }

    if ($Profiles -contains 'herbascan') {
        $hsPy = Join-Path $HerbascanPath '.venv\Scripts\python.exe'
        $hsEnv = Join-Path $HerbascanPath 'herbascan\api\.env'
        if (Test-Path (Join-Path $HerbascanPath 'pyproject.toml')) { Write-Host "[ok]   HerbaScan repo present ($HerbascanPath)" -ForegroundColor Green }
        else { Write-Host "[fail] HerbaScan repo missing at $HerbascanPath -- run dev-quickstart.ps1 -Profiles herbascan to clone it" -ForegroundColor Red }
        if (Test-Path $hsPy) {
            Write-Host "[ok]   HerbaScan .venv exists" -ForegroundColor Green
            if ((Invoke-Quiet $hsPy @('-c', 'import detectron2')) -eq 0) { Write-Host "[ok]   detectron2 importable" -ForegroundColor Green }
            else { Write-Host "[warn] detectron2 not installed -- HerbaScan falls back to SAM-HQ leaf masks (needs MSVC Build Tools to build)" -ForegroundColor DarkYellow }
            Push-Location $HerbascanPath
            & (Join-Path $HerbascanPath '.venv\Scripts\herbascan.exe') --check-weights
            Pop-Location
        } else {
            Write-Host "[fail] HerbaScan .venv missing" -ForegroundColor Red
        }
        if (Test-Path $hsEnv) {
            foreach ($k in @('HERBASCAN_UPLOAD_DIR', 'HERBASCAN_OUTPUT_DIR', 'LARAVEL_CALLBACK_URL', 'LARAVEL_CALLBACK_TOKEN', 'HERBASCAN_API_KEY')) {
                if (Get-EnvValue -Path $hsEnv -Key $k) { Write-Host "[ok]   HerbaScan .env has $k" -ForegroundColor Green }
                else { Write-Host "[fail] HerbaScan .env is missing $k" -ForegroundColor Red }
            }
            $pairs = [ordered]@{ 'LARAVEL_CALLBACK_TOKEN' = 'HERBASCAN_CALLBACK_TOKEN'; 'HERBASCAN_API_KEY' = 'HERBASCAN_API_KEY' }
            foreach ($k in $pairs.Keys) {
                $a = Get-EnvValue -Path $hsEnv -Key $k; $b = Get-EnvValue -Path $LaravelEnv -Key $pairs[$k]
                if ($a -and $b -and $a -ne $b) { Write-Host "[fail] HerbaScan's $k doesn't match Laravel's $($pairs[$k]) -- 401s" -ForegroundColor Red }
            }
        } else {
            Write-Host "[fail] $hsEnv missing" -ForegroundColor Red
        }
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

# Gather every missing prerequisite in one pass (not just the first one hit)
# and print where to get it, which version, and what to do right after
# installing -- so there's one screen to act on instead of re-running this
# script once per missing tool.
$missingPrereqs = @()
foreach ($t in @('php', 'composer', 'node', 'npm')) {
    if (-not (Test-Tool $t)) { $missingPrereqs += $t }
}
if (-not ((Test-Tool 'python') -or (Test-Tool 'py'))) { $missingPrereqs += 'python' }
if (($Profiles -contains 'dig') -and -not (Get-OllamaExe)) { $missingPrereqs += 'ollama' }
if (($Profiles -contains 'herbascan') -and -not (Test-Tool 'git')) { $missingPrereqs += 'git' }

if ($missingPrereqs.Count -gt 0) {
    Write-Host "Missing prerequisite(s) -- install these first, then re-run this script:" -ForegroundColor Red
    Write-Host ""
    $shownKeys = @()
    foreach ($t in $missingPrereqs) {
        $key = if ($t -eq 'npm') { 'node' } else { $t }
        if ($shownKeys -contains $key) { continue }
        $shownKeys += $key
        Write-Host "  $($Prerequisites[$key].Name)" -ForegroundColor Red
        Show-PrerequisiteDetail -Key $key -Color 'DarkGray'
        Write-Host ""
    }
    Write-Host "Full detail: docs/INSTALLATION_MANUAL.md section 3.1." -ForegroundColor DarkGray
    exit 1
}

# PostgreSQL isn't on PATH as a named tool -- a port probe is the closest
# no-credentials-needed signal that it's actually running. Warn, don't
# block: this doesn't confirm herbarium_db exists, and migrate/seed below
# will fail with a clear error anyway if it's really not there.
$pgListening = Test-NetConnection -ComputerName 127.0.0.1 -Port 5432 -InformationLevel Quiet -WarningAction SilentlyContinue
if (-not $pgListening) {
    Write-Host "Nothing listening on 127.0.0.1:5432 -- PostgreSQL may not be installed/running yet:" -ForegroundColor DarkYellow
    Show-PrerequisiteDetail -Key 'postgresql' -Color 'DarkGray'
    Write-Host "  Continuing anyway -- a later step will fail clearly if it's really not there." -ForegroundColor DarkGray
    Write-Host ""
}

# 0a. php.ini -- enable the extensions composer/the app need and raise the
#     upload/memory/timeout limits, same as docs/INSTALLATION_MANUAL.md
#     section 3.1 step 3-4. No terminal restart needed afterwards -- every
#     new php process re-reads php.ini, it's only PATH changes that need one.
Write-Host "[0a] php.ini (extensions + upload/memory/timeout limits)" -ForegroundColor Yellow
Set-PhpIniRequirements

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
# herbascan is left out: Initialize-Herbascan below clones the repo and writes its
# own .env (setup-env.ps1's herbascan target is for Docker's decoupled mode, and
# would just warn here since the repo doesn't exist yet on a first run).
& ".\setup-env.ps1" -Profiles @($Profiles | Where-Object { $_ -ne 'herbascan' })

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
    docker info | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  Docker Desktop isn't running -- start it, then re-run with -Redis (or drop -Redis)." -ForegroundColor Red
        exit 1
    }
    docker compose --profile redis up -d --wait redis
    Stop-OnFailure "docker compose --profile redis up -d --wait redis"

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

# 4. Callback tokens + Reverb realtime credentials, 9 values in one go (same set
#    as quickstart.ps1). Native needs no "also paste into root .env" step --
#    VITE_REVERB_APP_KEY expands from REVERB_APP_KEY via .env.example's own
#    substitution line.
Write-Host "[4/10] Callback + Reverb tokens" -ForegroundColor Yellow
# Checked key by key: a run that died partway leaves only some of them set, so
# fill whatever is missing (never regenerating one that already has a value).
$tokenKeys = @(
    'HERBASCAN_CALLBACK_TOKEN', 'HERBASCAN_API_KEY', 'IQC_CALLBACK_TOKEN', 'CC_CALLBACK_TOKEN',
    'OCR_CALLBACK_TOKEN', 'IDENTIFICATION_API_KEY', 'REVERB_APP_ID', 'REVERB_APP_KEY', 'REVERB_APP_SECRET'
)
$missingTokens = @($tokenKeys | Where-Object { -not (Get-EnvValue -Path $LaravelEnv -Key $_) })
if ($missingTokens.Count -eq 0) {
    Write-Host "  Skip (already set): callback/Reverb tokens" -ForegroundColor DarkGray
} else {
<<<<<<< Updated upstream
    $tokenPhp = "echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'CC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_API_KEY='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32)), 'REVERB_APP_ID='.random_int(100000, 999999), 'REVERB_APP_KEY='.bin2hex(random_bytes(20)), 'REVERB_APP_SECRET='.bin2hex(random_bytes(20))]);"
=======
    $tokenPhp = "echo implode(PHP_EOL, ['HERBASCAN_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'HERBASCAN_API_KEY='.bin2hex(random_bytes(32)), 'IQC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'CC_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'OCR_CALLBACK_TOKEN='.bin2hex(random_bytes(32)), 'IDENTIFICATION_API_KEY='.bin2hex(random_bytes(32)), 'REVERB_APP_ID='.random_int(100000, 999999), 'REVERB_APP_KEY='.bin2hex(random_bytes(20)), 'REVERB_APP_SECRET='.bin2hex(random_bytes(20))]);"
>>>>>>> Stashed changes
    Push-Location herbarium_digitisation
    $tokenOutput = php artisan tinker --execute="$tokenPhp"
    Stop-OnFailure "php artisan tinker (token generation)"
    Pop-Location

    $tokens = @{}
    foreach ($line in $tokenOutput) {
        if ($line -match '^([A-Z0-9_]+)=(.+)$') { $tokens[$matches[1]] = $matches[2].Trim() }
    }
    foreach ($key in $missingTokens) {
        if (-not $tokens.ContainsKey($key)) {
            Write-Host "[FAIL] token generation returned no value for $key" -ForegroundColor Red
            exit 1
        }
        Set-EnvValue -Path $LaravelEnv -Key $key -Value $tokens[$key]
    }
    Write-Host "  Set: callback/Reverb tokens ($($missingTokens.Count))" -ForegroundColor Green
}

<<<<<<< Updated upstream
    # Propagate to the other services' own .env files -- same key names there.
    $propagate = @{
        'IQC_CALLBACK_TOKEN'     = 'image_quality_check\.env'
        'CC_CALLBACK_TOKEN'      = 'colour_correction\.env'
        'OCR_CALLBACK_TOKEN'     = 'digitisation_pipeline\.env'
        'OCR_API_KEY'            = 'digitisation_pipeline\.env'
        'IDENTIFICATION_API_KEY' = 'ai_service_identification\.env'
    }
    foreach ($key in $propagate.Keys) {
        $target = $propagate[$key]
        if ((Test-Path $target) -and $tokens.ContainsKey($key)) {
            Set-EnvValue -Path $target -Key $key -Value $tokens[$key]
        }
    }
    Write-Host "  Set: callback/Reverb tokens (9)" -ForegroundColor Green
=======
# Copy the shared ones into each service's own .env (same key names there). Runs
# every time, so a service .env created later (new profile) gets its value too.
$propagate = @{
    'IQC_CALLBACK_TOKEN'     = 'image_quality_check\.env'
    'CC_CALLBACK_TOKEN'      = 'colour_correction\.env'
    'OCR_CALLBACK_TOKEN'     = 'digitisation_pipeline\.env'
    'IDENTIFICATION_API_KEY' = 'ai_service_identification\.env'
}
foreach ($key in $propagate.Keys) {
    $target = $propagate[$key]
    $value = Get-EnvValue -Path $LaravelEnv -Key $key
    if ($value -and (Test-Path $target) -and ((Get-EnvValue -Path $target -Key $key) -ne $value)) {
        Set-EnvValue -Path $target -Key $key -Value $value
        Write-Host "  Copied: $key -> $target" -ForegroundColor Green
    }
}
if ($Profiles -notcontains 'herbascan') {
    Write-Host "  (HerbaScan's own .env is filled in by -Profiles herbascan)" -ForegroundColor DarkGray
>>>>>>> Stashed changes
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

    # Same fetch flags as quickstart.ps1 (minus --herbascan/--sdm, which this
    # script never covers).
    $fetchArgs = @()
    if (-not $SkipImages) { $fetchArgs += '--images' }
    # Real digitisation-job images; only once the seeder fixture is committed, so a missing HF zip can't fail setup.
    if (-not $SkipImages -and (Test-Path 'herbarium_digitisation\database\data\real_jobs\jobs.json')) { $fetchArgs += '--digitisation-samples' }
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
    # memory_limit=-1 matches docker-compose.yml's `migrate` service -- full-size
    # specimen scans can exceed even the 1024M php.ini limit set above.
    php -d memory_limit=-1 artisan herbarium:generate-thumbnails
    Stop-OnFailure "php artisan herbarium:generate-thumbnails"
}

# Reference-image thumbnails for the identification page's result cards --
# docker-compose.yml's `migrate` service runs this right after the one above;
# it was missing here. Outside the seed gate on purpose: it's idempotent (skips
# thumbnails that already exist), so an already-seeded machine picks it up too.
php -d memory_limit=-1 artisan sample:generate-thumbnails
Stop-OnFailure "php artisan sample:generate-thumbnails"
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
    Write-Host "  Note: -Profiles dig also needs an NVIDIA GPU (nothing here can provide that). The GLM-OCR weights in digitisation_pipeline\models\glm-ocr were fetched by step 8 unless -SkipModels." -ForegroundColor DarkGray

    Write-Host "[10a] Ollama model (ollama pull)" -ForegroundColor Yellow
    Initialize-OllamaModel
}

if ($Profiles -contains 'herbascan') {
    Write-Host "[10b] HerbaScan ($HerbascanPath)" -ForegroundColor Yellow
    Initialize-Herbascan
}

if ($SetupOnly) {
    Write-Host ""
    Write-Host "Setup done (-SetupOnly). Nothing is running yet." -ForegroundColor Green
    Write-Host ""
    Write-Host "Run update-ip.ps1 yourself first if you want this team's LAN-IP split applied:" -ForegroundColor Yellow
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\update-ip.ps1 -DryRun   # preview" -ForegroundColor DarkGray
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\update-ip.ps1" -ForegroundColor DarkGray
    Write-Host ""
    Write-Host "Then launch everything:" -ForegroundColor Yellow
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\start-dev.ps1" -ForegroundColor DarkGray
    Write-Host "  (add -SkipOcr -SkipOllama if you didn't set up the dig profile above)" -ForegroundColor DarkGray
    Write-Host ""
    Write-Host "Check anytime with: .\dev-quickstart.ps1 -Status" -ForegroundColor DarkGray
    Write-Host ""
    exit 0
}

# 11. update-ip.ps1 -- patches every service's .env (+ vite.config.ts) to this
#     team's fixed Phyllis/Michael/Damian LAN-IP split (see that script's own
#     header for the full key->owner table). Always run, not just for an
#     explicit "decoupled mode" -- that split IS this team's normal day-to-day
#     setup. Pass -SetupOnly above to skip this and keep .env.example's
#     localhost defaults instead.
Write-Host ""
Write-Host "[launch 1/2] update-ip.ps1 (this team's LAN-IP split)" -ForegroundColor Yellow
& ".\update-ip.ps1" -HerbascanPath $HerbascanPath
Stop-OnFailure "update-ip.ps1"

# 12. start-dev.ps1 -- opens one window per service. -SkipOcr/-SkipOllama
#     unless -Profiles included 'dig' above, since neither the OCR venv nor
#     the qwen2.5 model were set up in that case. HerbaScan is left
#     unskipped either way -- start-dev.ps1 already prints a harmless red
#     note and moves on if -HerbascanPath isn't there (i.e. -Profiles
#     herbascan was never run). Redis needs no flag here: start-dev.ps1 starts
#     the container by itself whenever .env points a driver at redis (-Redis).
#     Hashtable splat (not an array of '-Flag' strings) so each one binds as a
#     real named parameter.
Write-Host "[launch 2/2] start-dev.ps1" -ForegroundColor Yellow
$startDevArgs = @{ HerbascanPath = $HerbascanPath }
if ($Profiles -notcontains 'dig') { $startDevArgs['SkipOcr'] = $true; $startDevArgs['SkipOllama'] = $true }
& ".\start-dev.ps1" @startDevArgs

Write-Host ""
Write-Host "All services launching in separate windows -- check each for errors." -ForegroundColor Green
Write-Host "Pass -SetupOnly next time to stop after setup instead of auto-launching." -ForegroundColor DarkGray
Write-Host ""
