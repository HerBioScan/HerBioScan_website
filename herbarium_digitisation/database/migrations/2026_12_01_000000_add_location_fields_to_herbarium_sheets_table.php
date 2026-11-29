<?php

use App\Support\SheetLocation;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * region already exists (2026_10_07) but nothing filtered on it: index it. gbif_id ties a sheet to
 * its GBIF occurrence; coordinates_approximate marks a coordinate that is a country / state centroid
 * fallback rather than a collecting site (see SheetLocation), so the map can hide it.
 * Existing sheets are backfilled: a missing region is derived, the flag is set.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->string('gbif_id', 20)->nullable()->after('source_image_id')->index();
            $table->boolean('coordinates_approximate')->default(false)->after('longitude');
            $table->index('region');
        });

        if (! DB::table('herbarium_sheets')->exists()) {
            return;
        }

        // A centroid is a coordinate the whole data set shares; the mock-data file has all 6,365 sheets,
        // a seeded database only 500, so count in the file when it is there.
        $file = database_path('data/mock_data/herbarium_sheets.json');
        $centroids = SheetLocation::centroidKeys(
            is_file($file)
                ? json_decode(file_get_contents($file), true) ?? []
                : DB::table('herbarium_sheets')->get(['latitude', 'longitude'])->map(fn ($row) => (array) $row),
        );

        DB::table('herbarium_sheets')->orderBy('sheet_id')->chunkById(500, function ($sheets) use ($centroids) {
            foreach ($sheets as $sheet) {
                $latitude = $sheet->latitude === null ? null : (float) $sheet->latitude;
                $longitude = $sheet->longitude === null ? null : (float) $sheet->longitude;

                DB::table('herbarium_sheets')->where('sheet_id', $sheet->sheet_id)->update([
                    'region' => $sheet->region ?: SheetLocation::region($sheet->country, $latitude, $longitude, $sheet->locality),
                    'coordinates_approximate' => SheetLocation::isApproximate($latitude, $longitude, $centroids),
                ]);
            }
        }, 'sheet_id');
    }

    public function down(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropIndex(['region']);
            $table->dropIndex(['gbif_id']);
            $table->dropColumn(['gbif_id', 'coordinates_approximate']);
        });
    }
};
