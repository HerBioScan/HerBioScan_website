<?php

use App\Models\HerbariumSheets;
use App\Models\User;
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

    // region is queryable (and indexed)
    expect(HerbariumSheets::where('region', 'Sarawak')->count())->toBe($sheets->where('region', 'Sarawak')->count())
        ->and(DB::selectOne("select count(*) c from pg_indexes where tablename = 'herbarium_sheets' and indexdef ilike '%(region)%'")->c)->toBeGreaterThan(0);
});
