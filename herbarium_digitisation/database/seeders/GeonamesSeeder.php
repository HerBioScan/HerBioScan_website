<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Artisan;

class GeonamesSeeder extends Seeder
{
    public function run(): void
    {
        $exitCode = Artisan::call('geonames:import', [
            'path' => database_path('data/geonames/MY.txt.gz'),
        ]);

        $output = trim(Artisan::output());

        if ($exitCode !== 0) {
            throw new \RuntimeException("GeoNames import failed: {$output}");
        }

        $this->command?->info($output);
    }
}
