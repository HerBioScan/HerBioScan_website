<?php

namespace App\Console\Commands;

use App\Models\SpeciesDistributionModel;
use App\Models\SpeciesFutureProjection;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

class PublishSdmOutputs extends Command
{
    protected $signature = 'sdm:publish
                            {species? : Only publish this species (matches its folder slug or binomial, case-insensitive)}
                            {--dry-run : List what would be published without uploading or writing to the database}
                            {--force : Re-upload files that already exist on the target disk}';

    protected $description = 'Publish sdm_pipeline web-export assets (stage 10 metadata + analytical .tif rasters) to storage and the database';

    // Website only renders the continuous suitability layer (SuitabilityMapLayer.tsx) --
    // the other Projections/ rasters (binary/uncertainty) aren't published to the web.
    // Maps the web-facing layer key to 08_project_current.R's Projections/ filename suffix.
    private const RASTER_LAYERS = ['continuous' => 'Current'];

    // Bucket layout mirrors sdm_pipeline/outputs/<slug>/ exactly (same
    // Projections/ folder, same <dotname>.<suffix>.tif filename) rather than
    // a web-specific renaming, so the published tree can be cross-referenced
    // 1:1 against the local pipeline output during debugging.

    public function handle(): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $force = (bool) $this->option('force');
        $onlySpecies = $this->argument('species');
        $disk = env('SDM_OUTPUTS_DISK', 'local');
        $prefix = trim(env('SDM_OUTPUTS_PREFIX', 'sdm'), '/');

        $outputsPath = $this->resolveOutputsPath();
        if ($outputsPath === null) {
            $this->error('SDM_PIPELINE_OUTPUT_PATH does not point to an existing directory.');

            return self::FAILURE;
        }

        $this->info($dryRun
            ? "Dry run — scanning {$outputsPath} (no uploads or database writes)."
            : "Publishing sdm_pipeline outputs from {$outputsPath} to disk '{$disk}'..."
        );

        $speciesDirs = collect(glob($outputsPath.DIRECTORY_SEPARATOR.'*', GLOB_ONLYDIR))
            ->filter(fn (string $dir) => file_exists($dir.'/web/species.json'));

        if ($onlySpecies !== null) {
            $needle = strtolower(str_replace(' ', '_', $onlySpecies));
            $speciesDirs = $speciesDirs->filter(fn (string $dir) => strtolower(basename($dir)) === $needle
                || strtolower(SpeciesDistributionModel::toBinomial(basename($dir))) === strtolower($onlySpecies));
        }

        if ($speciesDirs->isEmpty()) {
            $this->warn('No species with a web/ export folder found.');

            return self::SUCCESS;
        }

        $published = 0;
        $unmatched = 0;
        $failed = 0;

        foreach ($speciesDirs as $speciesDir) {
            try {
                $result = $this->publishSpecies($speciesDir, $disk, $prefix, $dryRun, $force);
                $published++;
                if (! $result['matched']) {
                    $unmatched++;
                }
            } catch (\Throwable $e) {
                $failed++;
                $this->error('  failed: '.basename($speciesDir).' — '.$e->getMessage());
            }
        }

        $this->newLine();
        $this->table(
            ['Metric', 'Count'],
            [
                ['Species scanned', $speciesDirs->count()],
                [$dryRun ? 'Would publish' : 'Published', $published],
                ['Unmatched to plant_species', $unmatched],
                ['Failed', $failed],
            ]
        );

        if ($failed > 0) {
            return self::FAILURE;
        }

        $this->info($dryRun ? 'Dry run complete.' : 'Publish complete.');

        return self::SUCCESS;
    }

    /**
     * @return array{matched: bool}
     */
    private function publishSpecies(string $speciesDir, string $disk, string $prefix, bool $dryRun, bool $force): array
    {
        $webDir = $speciesDir.'/web';
        $species = json_decode(file_get_contents($webDir.'/species.json'), true);
        $slug = $species['slug'];
        $binomial = $species['binomial'];
        $dotname = str_replace('_', '.', $slug);

        $bounds = file_exists($webDir.'/bounds.json')
            ? json_decode(file_get_contents($webDir.'/bounds.json'), true)
            : null;
        $metrics = file_exists($webDir.'/metrics.json')
            ? json_decode(file_get_contents($webDir.'/metrics.json'), true)
            : null;
        $occurrencePoints = file_exists($webDir.'/occurrence_points.json')
            ? json_decode(file_get_contents($webDir.'/occurrence_points.json'), true)
            : null;
        $futureScenarios = file_exists($webDir.'/future_scenarios.json')
            ? json_decode(file_get_contents($webDir.'/future_scenarios.json'), true)
            : [];

        $plant = SpeciesDistributionModel::findPlantForBinomial($binomial);
        $this->line(($plant ? '  ' : '  [unmatched] ')."{$binomial} ({$slug})".($plant ? '' : ' — no matching plant_species row'));

        $tifPaths = [];

        foreach (self::RASTER_LAYERS as $layer => $suffix) {
            $relativePath = "Projections/{$dotname}.{$suffix}.tif";
            $localTif = "{$speciesDir}/{$relativePath}";
            if (file_exists($localTif)) {
                $destPath = "{$prefix}/{$slug}/{$relativePath}";
                $this->uploadFile($localTif, $destPath, $disk, $dryRun, $force);
                $tifPaths[$layer] = $destPath;
            }
        }

        $scenarioTifPaths = [];

        foreach ($futureScenarios as $scenario) {
            $relativePath = "Projections/{$dotname}.{$scenario['scenario_name']}.tif";
            $localTif = "{$speciesDir}/{$relativePath}";
            if (file_exists($localTif)) {
                $destPath = "{$prefix}/{$slug}/{$relativePath}";
                $this->uploadFile($localTif, $destPath, $disk, $dryRun, $force);
                $scenarioTifPaths[$scenario['scenario_name']] = $destPath;
            }
        }

        if (! $dryRun) {
            $model = SpeciesDistributionModel::updateOrCreate(
                ['species_slug' => $slug],
                [
                    'plant_id' => $plant?->plant_id,
                    'species_binomial' => $binomial,
                    'bounds' => $bounds,
                    'occurrence_points' => $occurrencePoints,
                    'continuous_tif_path' => $tifPaths['continuous'] ?? null,
                    'binary_tss_tif_path' => $tifPaths['binary_tss'] ?? null,
                    'binary_roc_tif_path' => $tifPaths['binary_roc'] ?? null,
                    'uncertainty_tif_path' => $tifPaths['uncertainty'] ?? null,
                    'ensemble_auc' => $metrics['ensemble']['ensemble_auc'] ?? null,
                    'ensemble_tss' => $metrics['ensemble']['ensemble_tss'] ?? null,
                    'metrics' => $metrics,
                    'model_generated_at' => now(),
                ]
            );

            foreach ($futureScenarios as $scenario) {
                $destPath = $scenarioTifPaths[$scenario['scenario_name']] ?? null;
                if ($destPath === null) {
                    continue;
                }
                SpeciesFutureProjection::updateOrCreate(
                    [
                        'species_distribution_model_id' => $model->id,
                        'scenario_name' => $scenario['scenario_name'],
                    ],
                    [
                        'gcm' => $scenario['gcm'],
                        'ssp' => $scenario['ssp'],
                        'period' => $scenario['period'],
                        'continuous_tif_path' => $destPath,
                    ]
                );
            }
        }

        return ['matched' => $plant !== null];
    }

    private function uploadFile(string $localPath, string $destPath, string $disk, bool $dryRun, bool $force): void
    {
        if (! $force && Storage::disk($disk)->exists($destPath)) {
            return;
        }

        if ($dryRun) {
            $this->line("    would upload: {$destPath}");

            return;
        }

        $stream = fopen($localPath, 'r');
        // The s3 disk is configured with 'throw' => false, so a failed write
        // (e.g. SeaweedFS out of volume space) only returns false -- surface it.
        $written = Storage::disk($disk)->writeStream($destPath, $stream);
        if (is_resource($stream)) {
            fclose($stream);
        }
        if ($written === false) {
            throw new \RuntimeException("Upload failed: {$destPath}");
        }
    }

    private function resolveOutputsPath(): ?string
    {
        $configured = env('SDM_PIPELINE_OUTPUT_PATH', '../sdm_pipeline/outputs');
        $resolved = str_starts_with($configured, '/') || preg_match('/^[A-Za-z]:[\\\\\/]/', $configured)
            ? $configured
            : base_path($configured);

        $real = realpath($resolved);

        return ($real !== false && is_dir($real)) ? $real : null;
    }
}
