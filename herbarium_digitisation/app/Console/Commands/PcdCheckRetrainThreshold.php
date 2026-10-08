<?php

namespace App\Console\Commands;

use App\Models\PcdImage;
use App\Models\PcdRetrainRun;
use App\Models\PipelineSetting;
use App\Services\PcdRetrainService;
use Illuminate\Console\Command;
use RuntimeException;

class PcdCheckRetrainThreshold extends Command
{
    protected $signature = 'pcd:check-retrain-threshold';

    protected $description = 'Auto-start a PCD retrain run once enough newly-verified images have accumulated since the last run';

    public function handle(PcdRetrainService $retrainService): int
    {
        $threshold = PipelineSetting::pcdRetrainThreshold();

        if ($threshold <= 0) {
            $this->info('Auto-retrain threshold disabled, nothing to do.');
            return self::SUCCESS;
        }

        $current = PcdImage::whereNotNull('verified_at')->count();
        $baseline = (int) (PcdRetrainRun::latest()->value('dataset_image_count_at_trigger') ?? 0);

        if ($current - $baseline < $threshold) {
            $this->info("Verified image count {$current} is below the next threshold trigger (baseline {$baseline} + {$threshold}).");
            return self::SUCCESS;
        }

        // Herbascan refuses to train without at least one image in every
        // split. Starting a run it will reject would only burn the baseline
        // (the failed run still records its snapshot), so wait instead.
        $splitsCovered = PcdImage::whereNotNull('verified_at')->distinct()->pluck('split')->filter()->all();
        $missing = array_values(array_diff(['train', 'val', 'test'], $splitsCovered));
        if ($missing !== []) {
            $this->info('Threshold crossed, but no verified images yet in split(s): '.implode(', ', $missing).' — waiting.');
            return self::SUCCESS;
        }

        try {
            $run = $retrainService->startRun(triggeredBy: null);
        } catch (RuntimeException $e) {
            // A manual run is already in progress — expected, not an error.
            $this->info("Threshold crossed but a run is already active: {$e->getMessage()}");
            return self::SUCCESS;
        }

        $this->info("Threshold crossed ({$current} - {$baseline} >= {$threshold}) — started run #{$run->id}.");
        return self::SUCCESS;
    }
}
