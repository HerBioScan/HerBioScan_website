<#
Copies each service's .env.example to .env, for first-time setup. Never
overwrites a .env that already exists (so it's safe to re-run after adding a
profile later -- it only fills in what's missing).

Usage:
  .\setup-env.ps1                         # base stack only (root + herbarium_digitisation + iqc + cc)
  .\setup-env.ps1 -Profiles id,dig        # also ai_service_identification / digitisation_pipeline
  .\setup-env.ps1 -Profiles herbascan     # also sibling ..\HerBioScan-Segmentation .env (decoupled mode only)
#>
param(
    [string[]]$Profiles = @()
)

$targets = @(
    @{ Example = '.env.example'; Target = '.env' },
    @{ Example = 'herbarium_digitisation\.env.example'; Target = 'herbarium_digitisation\.env' },
    @{ Example = 'image_quality_check\.env.example'; Target = 'image_quality_check\.env' },
    @{ Example = 'colour_correction\.env.example'; Target = 'colour_correction\.env' }
)
if ($Profiles -contains 'id') {
    $targets += @{ Example = 'ai_service_identification\.env.example'; Target = 'ai_service_identification\.env' }
}
if ($Profiles -contains 'dig') {
    $targets += @{ Example = 'digitisation_pipeline\.env.example'; Target = 'digitisation_pipeline\.env' }
}
if ($Profiles -contains 'herbascan') {
    # Decoupled mode only -- in local mode compose sets HerbaScan's config itself.
    $targets += @{ Example = '..\HerBioScan-Segmentation\herbascan\api\.env.example'; Target = '..\HerBioScan-Segmentation\herbascan\api\.env' }
}

foreach ($t in $targets) {
    if (-not (Test-Path $t.Example)) {
        Write-Warning "Missing $($t.Example) -- skipping"
        continue
    }
    if (Test-Path $t.Target) {
        Write-Host "Skip (already exists): $($t.Target)"
    } else {
        Copy-Item $t.Example $t.Target
        Write-Host "Created: $($t.Target)"
    }
}
