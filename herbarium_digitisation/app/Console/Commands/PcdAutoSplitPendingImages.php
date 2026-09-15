<?php

namespace App\Console\Commands;

use App\Models\PcdImage;
use Illuminate\Console\Command;

class PcdAutoSplitPendingImages extends Command
{
    protected $signature = 'pcd:auto-split';

    protected $description = 'One-off backfill: assign train/val/test to any PCD images left unassigned from before splits were assigned automatically at upload time';

    public function handle(): int
    {
        $result = PcdImage::autoSplitPending();

        if ($result['assigned'] === 0) {
            $this->info('No unassigned images to split.');

            return self::SUCCESS;
        }

        $this->info(sprintf(
            'Auto-split %d image(s): %d train, %d val, %d test (existing assignments left untouched).',
            $result['assigned'],
            $result['train'],
            $result['val'],
            $result['test'],
        ));

        return self::SUCCESS;
    }
}
