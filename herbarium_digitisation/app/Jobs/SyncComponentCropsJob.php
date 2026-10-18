<?php

namespace App\Jobs;

use App\Models\ExtractJobImage;
use App\Services\ComponentCropService;
use Illuminate\Contracts\Queue\ShouldBeUniqueUntilProcessing;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/**
 * Rebuilds a sheet's component crops after a review edit (see ComponentCropService). Decoding a
 * full-size sheet is slow and memory-heavy, so a burst of edits is folded into one run: the job is
 * delayed a few seconds, and only one can wait per sheet. It reads the sheet's state when it runs,
 * so an edit made while an earlier run is in flight still gets its own run afterwards.
 */
class SyncComponentCropsJob implements ShouldBeUniqueUntilProcessing, ShouldQueue
{
    use Queueable;

    public int $tries = 2;

    public int $backoff = 60;

    public int $timeout = 600;

    public function __construct(private readonly int $imageId)
    {
        // wait for the surrounding transaction (a merge) to commit before queueing
        $this->afterCommit();
    }

    public static function queueFor(int $imageId): void
    {
        static::dispatch($imageId)->delay(now()->addSeconds(5));
    }

    public function uniqueId(): string
    {
        return (string) $this->imageId;
    }

    public function handle(ComponentCropService $crops): void
    {
        $image = ExtractJobImage::find($this->imageId);

        if ($image) {
            $crops->sync($image);
        }
    }
}
