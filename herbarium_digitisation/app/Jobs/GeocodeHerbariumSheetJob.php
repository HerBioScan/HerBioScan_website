<?php

namespace App\Jobs;

use App\Models\HerbariumSheets;
use App\Services\GeocodingService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

class GeocodeHerbariumSheetJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 2;

    public int $backoff = 5;

    public function __construct(
        private readonly int $sheetId,
    ) {
    }

    public function handle(GeocodingService $geocoding): void
    {
        $sheet = HerbariumSheets::find($this->sheetId);

        if (! $sheet) {
            return;
        }

        if (! empty($sheet->latitude) && ! empty($sheet->longitude)) {
            return;
        }

        $locality = $sheet->locality;
        if (empty($locality)) {
            return;
        }

        $coords = $geocoding->geocode($locality, $sheet->country ?? null);

        if ($coords === null) {
            return;
        }

        $sheet->latitude  = $coords['lat'];
        $sheet->longitude = $coords['lon'];
        $sheet->saveQuietly();
    }

    private function console(string $message): void
    {
        if (defined('STDOUT')) {
            fwrite(STDOUT, '[Geocode] ' . $message . PHP_EOL);
        }
    }
}
