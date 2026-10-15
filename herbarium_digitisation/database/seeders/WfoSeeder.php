<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

class WfoSeeder extends Seeder
{
    public function run(): void
    {
        // wfo:import is a full replace (TRUNCATE ... CASCADE), so never run it over
        // data an admin already loaded, e.g. the full WFO dump via the import page.
        if (DB::table('wfo_names')->exists()) {
            $this->command?->info('WFO tables already populated, skipping.');
            return;
        }

        $exitCode = Artisan::call('wfo:import', [
            'directory' => database_path('data/filtered_Dipterocarpus'),
        ]);

        $output = trim(Artisan::output());

        if ($exitCode !== 0) {
            throw new \RuntimeException("WFO import failed: {$output}");
        }

        $this->command?->info($output);
    }
}
