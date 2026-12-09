<?php

use App\Models\HerbariumSheets;
use App\Models\User;
use App\Support\SheetLocation;
use Database\Seeders\FigureSpeciesSheetsSeeder;
use Database\Seeders\HerbariumSheetsSeeder;
use Database\Seeders\InstitutionsSeeder;
use Database\Seeders\PlantSpeciesSeeder;
use Illuminate\Support\Facades\DB;

it('gives the map each pin\'s region and whether its coordinates are only a centroid', function () {
    HerbariumSheets::create(['scientific_name' => 'Dipterocarpus oblongifolius', 'locality' => 'Pahang', 'country' => 'Malaysia', 'region' => 'Peninsular Malaysia', 'latitude' => 4.34, 'longitude' => 101.88, 'coordinates_approximate' => false]);
    HerbariumSheets::create(['scientific_name' => 'Dipterocarpus oblongifolius', 'locality' => 'Sarawak', 'country' => 'Malaysia', 'region' => 'Sarawak', 'latitude' => 2.93, 'longitude' => 113.67, 'coordinates_approximate' => true]);
    HerbariumSheets::create(['scientific_name' => 'Dipterocarpus alatus', 'locality' => 'nowhere']); // no coordinates: not a pin

    $pins = $this->actingAs(User::factory()->create())->getJson('/herbarium-sheets')->assertOk()->json();

    expect($pins)->toHaveCount(2)
        ->and(collect($pins)->pluck('region', 'location')->all())->toBe(['Pahang' => 'Peninsular Malaysia', 'Sarawak' => 'Sarawak'])
        ->and(collect($pins)->pluck('approximate', 'location')->all())->toBe(['Pahang' => false, 'Sarawak' => true]);
});

it('stores a region and the approximate flag for every seeded mock sheet', function () {
    // the mock sheets name species and institutions by id: start both id sequences from 1, as on a fresh database
    foreach (['plant_species' => 'plant_id', 'institutions' => 'institution_id'] as $table => $key) {
        DB::statement("select setval(pg_get_serial_sequence('{$table}', '{$key}'), 1, false)");
    }
    $this->seed([InstitutionsSeeder::class, PlantSpeciesSeeder::class, HerbariumSheetsSeeder::class]);

    $sheets = HerbariumSheets::query()->whereNotNull('latitude')->get();
    expect($sheets->count())->toBeGreaterThan(400)
        ->and($sheets->where('coordinates_approximate', true)->count())->toBeGreaterThan(0)
        ->and($sheets->whereNotNull('region')->count())->toBeGreaterThan(0)
        // the Malaysia-wide fallback (3.995139, 102.06181) is always flagged
        ->and($sheets->filter(fn ($s) => abs($s->latitude - 3.995139) < 1e-6 && abs($s->longitude - 102.06181) < 1e-6 && ! $s->coordinates_approximate))->toHaveCount(0);
    // the flag is exactly "shared by 8 or more sheets of the data set and near a country or state centroid"
    $centroids = SheetLocation::datasetCentroidKeys();
    expect($sheets->filter(fn ($s) => $s->coordinates_approximate !== SheetLocation::isApproximate((float) $s->latitude, (float) $s->longitude, $centroids)))->toHaveCount(0);

    // region is queryable (and indexed)
    expect(HerbariumSheets::where('region', 'Sarawak')->count())->toBe($sheets->where('region', 'Sarawak')->count())
        ->and(DB::selectOne("select count(*) c from pg_indexes where tablename = 'herbarium_sheets' and indexdef ilike '%(region)%'")->c)->toBeGreaterThan(0);
});

it('seeds every GBIF sheet of the figure species on top of the selected 500, once', function () {
    foreach (['plant_species' => 'plant_id', 'institutions' => 'institution_id'] as $table => $key) {
        DB::statement("select setval(pg_get_serial_sequence('{$table}', '{$key}'), 1, false)");
    }
    $this->seed([InstitutionsSeeder::class, PlantSpeciesSeeder::class, HerbariumSheetsSeeder::class, FigureSpeciesSheetsSeeder::class, FigureSpeciesSheetsSeeder::class]);

    $mock = collect(json_decode(file_get_contents(database_path('data/mock_data/herbarium_sheets.json')), true));
    foreach (FigureSpeciesSheetsSeeder::SPECIES as $species) {
        expect(HerbariumSheets::where('scientific_name', $species)->count())->toBe($mock->where('scientific_name', $species)->count());
    }
    // the 500 selected sheets of other species are still there
    expect(HerbariumSheets::count())->toBeGreaterThan(500);

    // every image found afterwards sits on exactly one sheet
    $images = FigureSpeciesSheetsSeeder::foundImages();
    expect(HerbariumSheets::whereIn('sheet_image_path', $images)->distinct()->count('sheet_image_path'))->toBe(count($images))
        ->and(HerbariumSheets::whereIn('sheet_image_path', $images)->count())->toBe(count($images));

    // a database seeded before the images were found gets them on the next run, with no new sheets
    $total = HerbariumSheets::count();
    $imageless = HerbariumSheets::whereNull('sheet_image_path')->count();
    HerbariumSheets::whereIn('sheet_image_path', $images)->update(['sheet_image_path' => null]);
    $this->seed(FigureSpeciesSheetsSeeder::class);

    expect(HerbariumSheets::count())->toBe($total)
        ->and(HerbariumSheets::whereNull('sheet_image_path')->count())->toBe($imageless)
        ->and(HerbariumSheets::whereIn('sheet_image_path', $images)->count())->toBe(count($images));
});

it('points a figure sheet at its stored image when the mapping lists its URL', function () {
    foreach (['plant_species' => 'plant_id', 'institutions' => 'institution_id'] as $table => $key) {
        DB::statement("select setval(pg_get_serial_sequence('{$table}', '{$key}'), 1, false)");
    }
    $url = head(FigureSpeciesSheetsSeeder::foundImages());
    // the mapping file is local and not in git: stand in for it
    $map = new ReflectionProperty(HerbariumSheetsSeeder::class, 'bucketImageMap');
    $before = $map->getValue();
    $map->setValue(null, ['sheet' => [$url => 'stored.jpg'], 'photo' => []]);

    try {
        $this->seed([InstitutionsSeeder::class, PlantSpeciesSeeder::class, FigureSpeciesSheetsSeeder::class]);
    } finally {
        $map->setValue(null, $before);
    }

    expect(HerbariumSheets::whereNotNull('sheet_original_path')->pluck('sheet_original_path', 'sheet_image_path')->all())
        ->toBe([$url => 'herbarium-sheets/originals/stored.jpg']);
});

it('recomputes the approximate flag of every sheet (shared and near a centroid), and again changes nothing', function () {
    $fallback = HerbariumSheets::create(['locality' => 'a', 'latitude' => 5.581778, 'longitude' => 117.179279, 'coordinates_approximate' => false]); // the Sabah fallback, flagged wrongly off
    $lambir = HerbariumSheets::create(['locality' => 'b', 'latitude' => 3.956248, 'longitude' => 113.853525, 'coordinates_approximate' => true]);    // shared but a real place, flagged wrongly on
    $lone = HerbariumSheets::create(['locality' => 'c', 'latitude' => 5.31115, 'longitude' => 117.095, 'coordinates_approximate' => true]);          // on the Sabah centroid but shared by no other sheet
    $none = HerbariumSheets::create(['locality' => 'd', 'coordinates_approximate' => true]);                                                         // no coordinates

    $migration = require database_path('migrations/2026_12_02_000000_recompute_approximate_coordinates.php');
    $migration->up();
    $migration->up();

    expect($fallback->refresh()->coordinates_approximate)->toBeTrue()
        ->and($lambir->refresh()->coordinates_approximate)->toBeFalse()
        ->and($lone->refresh()->coordinates_approximate)->toBeFalse()
        ->and($none->refresh()->coordinates_approximate)->toBeFalse();
});
