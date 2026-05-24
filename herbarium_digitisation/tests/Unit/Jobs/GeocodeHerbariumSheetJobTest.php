<?php

use App\Jobs\GeocodeHerbariumSheetJob;
use App\Models\HerbariumSheets;
use App\Services\GeocodingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;

uses(Tests\TestCase::class, RefreshDatabase::class);

afterEach(fn () => Mockery::close());

describe('GeocodeHerbariumSheetJob', function () {
    beforeEach(function () {
        DB::table('plant_species')->insert(['plant_id' => 1]);
        DB::table('institutions')->insert(['institution_id' => 1]);
    });

    it('can be instantiated', function () {
        expect(new GeocodeHerbariumSheetJob(1))->toBeInstanceOf(GeocodeHerbariumSheetJob::class);
    });

    it('has tries set to 2', function () {
        expect((new GeocodeHerbariumSheetJob(1))->tries)->toBe(2);
    });

    it('has backoff set to 5', function () {
        expect((new GeocodeHerbariumSheetJob(1))->backoff)->toBe(5);
    });

    it('skips gracefully when sheet not found', function () {
        $geo = Mockery::mock(GeocodingService::class);
        $geo->shouldNotReceive('geocode');

        (new GeocodeHerbariumSheetJob(99999))->handle($geo);

        expect(true)->toBeTrue();
    });

    it('skips when sheet already has both coordinates', function () {
        $id = DB::table('herbarium_sheets')->insertGetId([
            'plant_id'       => 1,
            'institution_id' => 1,
            'locality'       => 'Kinabalu',
            'country'        => 'Malaysia',
            'latitude'       => 6.05,
            'longitude'      => 116.55,
            'created_at'     => now(),
            'updated_at'     => now(),
        ]);

        $geo = Mockery::mock(GeocodingService::class);
        $geo->shouldNotReceive('geocode');

        (new GeocodeHerbariumSheetJob($id))->handle($geo);

        expect(true)->toBeTrue();
    });

    it('skips when sheet has no locality', function () {
        $id = DB::table('herbarium_sheets')->insertGetId([
            'plant_id'       => 1,
            'institution_id' => 1,
            'locality'       => null,
            'country'        => 'Malaysia',
            'created_at'     => now(),
            'updated_at'     => now(),
        ]);

        $geo = Mockery::mock(GeocodingService::class);
        $geo->shouldNotReceive('geocode');

        (new GeocodeHerbariumSheetJob($id))->handle($geo);

        expect(true)->toBeTrue();
    });

    it('skips when sheet has empty locality string', function () {
        $id = DB::table('herbarium_sheets')->insertGetId([
            'plant_id'       => 1,
            'institution_id' => 1,
            'locality'       => '',
            'country'        => 'Malaysia',
            'created_at'     => now(),
            'updated_at'     => now(),
        ]);

        $geo = Mockery::mock(GeocodingService::class);
        $geo->shouldNotReceive('geocode');

        (new GeocodeHerbariumSheetJob($id))->handle($geo);

        expect(true)->toBeTrue();
    });

    it('does not update sheet when geocode returns null', function () {
        $id = DB::table('herbarium_sheets')->insertGetId([
            'plant_id'       => 1,
            'institution_id' => 1,
            'locality'       => 'Unknown Place',
            'country'        => 'AU',
            'created_at'     => now(),
            'updated_at'     => now(),
        ]);

        $geo = Mockery::mock(GeocodingService::class);
        $geo->shouldReceive('geocode')->once()->andReturn(null);

        (new GeocodeHerbariumSheetJob($id))->handle($geo);

        $row = DB::table('herbarium_sheets')->where('sheet_id', $id)->first();
        expect($row->latitude)->toBeNull();
        expect($row->longitude)->toBeNull();
    });

    it('saves lat/lon when geocode returns coordinates', function () {
        $id = DB::table('herbarium_sheets')->insertGetId([
            'plant_id'       => 1,
            'institution_id' => 1,
            'locality'       => 'Danum Valley',
            'country'        => 'Malaysia',
            'created_at'     => now(),
            'updated_at'     => now(),
        ]);

        $geo = Mockery::mock(GeocodingService::class);
        $geo->shouldReceive('geocode')
            ->once()
            ->with('Danum Valley', 'Malaysia')
            ->andReturn(['lat' => 4.9567, 'lon' => 117.8011]);

        (new GeocodeHerbariumSheetJob($id))->handle($geo);

        $sheet = HerbariumSheets::find($id);
        expect((float) $sheet->latitude)->toBe(4.9567);
        expect((float) $sheet->longitude)->toBe(117.8011);
    });

    it('passes null country to geocode when sheet has no country', function () {
        $id = DB::table('herbarium_sheets')->insertGetId([
            'plant_id'       => 1,
            'institution_id' => 1,
            'locality'       => 'Kinabalu',
            'country'        => null,
            'created_at'     => now(),
            'updated_at'     => now(),
        ]);

        $geo = Mockery::mock(GeocodingService::class);
        $geo->shouldReceive('geocode')
            ->once()
            ->with('Kinabalu', null)
            ->andReturn(null);

        (new GeocodeHerbariumSheetJob($id))->handle($geo);

        expect(true)->toBeTrue();
    });
});
