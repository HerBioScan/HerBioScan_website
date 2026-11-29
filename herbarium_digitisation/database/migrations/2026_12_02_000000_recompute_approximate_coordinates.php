<?php

use App\Support\SheetLocation;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * coordinates_approximate first flagged every coordinate pair shared by 8 or more sheets, which also
 * caught real, frequently collected localities. It now flags only such pairs that also lie within half a
 * degree of a country or state / province centroid (SheetLocation::centroidKeys). Recomputes the flag of
 * every sheet; running it twice changes nothing.
 */
return new class extends Migration
{
    public function up(): void
    {
        $centroids = SheetLocation::datasetCentroidKeys();

        DB::table('herbarium_sheets')->orderBy('sheet_id')->chunkById(500, function ($sheets) use ($centroids) {
            foreach ($sheets as $sheet) {
                $flag = SheetLocation::isApproximate(
                    $sheet->latitude === null ? null : (float) $sheet->latitude,
                    $sheet->longitude === null ? null : (float) $sheet->longitude,
                    $centroids,
                );
                if ((bool) $sheet->coordinates_approximate !== $flag) {
                    DB::table('herbarium_sheets')->where('sheet_id', $sheet->sheet_id)->update(['coordinates_approximate' => $flag]);
                }
            }
        }, 'sheet_id');
    }

    public function down(): void
    {
        // the previous flag (a coordinate shared by 8 or more sheets, near a centroid or not) is not worth rebuilding
    }
};
