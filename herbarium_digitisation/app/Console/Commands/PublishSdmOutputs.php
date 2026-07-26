<?php

namespace App\Console\Commands;

use App\Models\SpeciesDistributionModel;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

class PublishSdmOutputs extends Command
{
    protected $signature = 'sdm:publish
                            {species? : Only publish this species (matches its folder slug or binomial, case-insensitive)}
                            {--dry-run : List what would be published without uploading or writing to the database}
                            {--force : Re-upload files that already exist on the target disk}';

    protected $description = 'Publish sdm_pipeline web-export assets (stage 09 metadata + analytical .tif rasters) to storage and the database';

    private const RASTER_LAYERS = ['continuous', 'binary_tss', 'binary_roc', 'uncertainty'];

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

        $bounds = file_exists($webDir.'/bounds.json')
            ? json_decode(file_get_contents($webDir.'/bounds.json'), true)
            : null;
        $metrics = file_exists($webDir.'/metrics.json')
            ? json_decode(file_get_contents($webDir.'/metrics.json'), true)
            : null;

        $plant = SpeciesDistributionModel::findPlantForBinomial($binomial);
        $this->line(($plant ? '  ' : '  [unmatched] ')."{$binomial} ({$slug})".($plant ? '' : ' — no matching plant_species row'));

        $tifPaths = [];

        foreach (self::RASTER_LAYERS as $layer) {
            $rawTifName = 'suitability_'.$layer.'.tif';
            $localTif = "{$speciesDir}/{$rawTifName}";
            if (file_exists($localTif)) {
                $destPath = "{$prefix}/{$slug}/raw/{$rawTifName}";
                $this->uploadFile($localTif, $destPath, $disk, $dryRun, $force);
                $tifPaths[$layer] = $destPath;
            }
        }

        if (! $dryRun) {
            SpeciesDistributionModel::updateOrCreate(
                ['species_slug' => $slug],
                [
                    'plant_id' => $plant?->plant_id,
                    'species_binomial' => $binomial,
                    'bounds' => $bounds,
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
        Storage::disk($disk)->writeStream($destPath, $stream);
        if (is_resource($stream)) {
            fclose($stream);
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
