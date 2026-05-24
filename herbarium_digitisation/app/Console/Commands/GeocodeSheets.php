<?php

namespace App\Console\Commands;

use App\Jobs\GeocodeHerbariumSheetJob;
use App\Models\HerbariumSheets;
use Illuminate\Console\Command;

class GeocodeSheets extends Command
{
    protected $signature = 'herbarium:geocode-sheets
                            {--limit=0 : Max sheets to queue (0 = all)}
                            {--sync : Run synchronously instead of queueing}';

    protected $description = 'Queue geocoding for herbarium sheets that have locality but no coordinates';

    public function handle(): int
    {
        $query = HerbariumSheets::whereNotNull('locality')
            ->where('locality', '!=', '')
            ->where(function ($q) {
                $q->whereNull('latitude')->orWhereNull('longitude');
            });

        $limit = (int) $this->option('limit');
        if ($limit > 0) {
            $query->limit($limit);
        }

        $count = (clone $query)->count();

        if ($count === 0) {
            $this->info('No sheets need geocoding.');
            return 0;
        }

        $sync = $this->option('sync');
        $this->info(($sync ? 'Geocoding' : 'Queueing geocode jobs for') . " {$count} sheet(s)...");

        $bar = $this->output->createProgressBar($count);
        $bar->start();

        $query->select('sheet_id')->each(function ($sheet) use ($sync, $bar) {
            $job = new GeocodeHerbariumSheetJob($sheet->sheet_id);

            if ($sync) {
                dispatch_sync($job);
            } else {
                dispatch($job);
            }

            $bar->advance();
        });

        $bar->finish();
        $this->newLine();

        if (! $sync) {
            $this->info("Done. Process the queue: php artisan queue:work");
        } else {
            $this->info('Done.');
        }

        return 0;
    }
}
