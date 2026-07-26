# start-dev.ps1 - Launch all herbarium digitisation services in separate windows
# Usage: powershell -ExecutionPolicy Bypass -File .\start-dev.ps1
# Optional flags:
#   -SkipOllama   Skip Ollama serve
#   -SkipOcr      Skip OCR pipeline (port 8002)
#   -SkipQwen     Skip Qwen OCR variant (port 8003) - requires GPU
#   -SkipLm2      Skip LeafMachine2 (port 9000)
#   -HerbascanPath Path to HerbaScan/LeafMachine2 repo (default: D:\Github\Herbascan)

param(
    [switch]$SkipOllama,
    [switch]$SkipOcr,
    [switch]$SkipQwen,
    [switch]$SkipLm2,
    [string]$HerbascanPath = "D:/Github/Herbascan"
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

# 1. Laravel backend
Write-Host "[1/9] Laravel backend (port 8000)" -ForegroundColor Yellow
Start-Service -Name "Laravel" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "php artisan serve --host 0.0.0.0 --port 8000"

# 2. Vite / React frontend
Write-Host "[2/9] Vite + React frontend (port 5173)" -ForegroundColor Yellow
Start-Service -Name "Vite" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "npm run dev"

# 3. Queue worker (IQC + default)
Write-Host "[3/9] Queue worker (iqc + default)" -ForegroundColor Yellow
Start-Service -Name "Queue" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "php artisan queue:work --queue=iqc,default"

# 4. Queue worker (identification)
Write-Host "[4/9] Queue worker (identification)" -ForegroundColor Yellow
Start-Service -Name "Queue-ID" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "php artisan queue:work identification_database --queue=identification"

# 5. Reverb WebSocket server
Write-Host "[5/9] Reverb WebSocket (port 8080)" -ForegroundColor Yellow
Start-Service -Name "Reverb" `
    -WorkDir "$Root\herbarium_digitisation" `
    -Command "php artisan reverb:start"

# 6. AI identification microservice
Write-Host "[6/9] AI identification (port 8001)" -ForegroundColor Yellow
Start-Service -Name "AI-ID" `
    -WorkDir "$Root\ai_service_identification" `
    -Command ".\.venv\Scripts\Activate.ps1; python -m uvicorn app.main:app --reload --port 8001"

# 7. IQC microservice
Write-Host "[7/9] Image quality check (port 9001)" -ForegroundColor Yellow
Start-Service -Name "IQC" `
    -WorkDir "$Root\image_quality_check" `
    -Command ".\.venv\Scripts\Activate.ps1; uvicorn app.main:app --host 0.0.0.0 --port 9001 --reload"

# 8. Ollama
if (-not $SkipOllama) {
    Write-Host "[8/9] Ollama serve" -ForegroundColor Yellow
    Start-Service -Name "Ollama" `
        -WorkDir "$Root" `
        -Command "ollama serve"
} else {
    Write-Host "[8/9] Ollama skipped (-SkipOllama)" -ForegroundColor DarkGray
}

# 9. OCR pipeline
if (-not $SkipOcr) {
    Write-Host "[9/9] OCR pipeline - Tesseract (port 8002)" -ForegroundColor Yellow
    Start-Service -Name "OCR" `
        -WorkDir "$Root\digitisation_pipeline\app" `
        -Command "..\.ocr-venv\Scripts\Activate.ps1; python -m uvicorn app:app --reload --host 0.0.0.0 --port 8002"
} else {
    Write-Host "[9/9] OCR pipeline skipped (-SkipOcr)" -ForegroundColor DarkGray
}

# 7b. Qwen OCR variant (optional, GPU)
if (-not $SkipQwen) {
    Write-Host "[opt]  Qwen OCR variant (port 8003) - GPU required" -ForegroundColor DarkYellow
    $choice = Read-Host "  Start Qwen? (y/N)"
    if ($choice -eq 'y') {
        Start-Service -Name "OCR-Qwen" `
            -WorkDir "$Root\digitisation_pipeline\app" `
            -Command "..\.ocr-venv\Scripts\Activate.ps1; python -m uvicorn qwen_app:app --reload --host 0.0.0.0 --port 8003"
    }
}

# LeafMachine2 (separate repo)
if (-not $SkipLm2) {
    Write-Host "[opt]  HerbaScan backend (port 9000)" -ForegroundColor DarkYellow
    if (Test-Path $HerbascanPath) {
        $choice = Read-Host "  Start HerbaScan (LeafMachine2)? (y/N)"
        if ($choice -eq 'y') {
            Start-Service -Name "HerbaScan" `
                -WorkDir $HerbascanPath `
                -Command ".\.venv\Scripts\Activate.ps1; uvicorn herbascan.api.main:app --reload --port 9000"
        }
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
