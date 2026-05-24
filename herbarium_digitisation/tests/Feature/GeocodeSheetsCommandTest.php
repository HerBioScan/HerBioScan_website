<?php

use App\Jobs\GeocodeHerbariumSheetJob;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;

beforeEach(function () {
    DB::table('plant_species')->insert(['plant_id' => 1]);
    DB::table('institutions')->insert(['institution_id' => 1]);
});

it('outputs no-sheets message when nothing needs geocoding', function () {
    $this->artisan('herbarium:geocode-sheets')
        ->expectsOutput('No sheets need geocoding.')
        ->assertExitCode(0);
});

it('skips sheets that already have coordinates', function () {
    Queue::fake();
    DB::table('herbarium_sheets')->insert([
        'plant_id' => 1, 'institution_id' => 1,
        'locality' => 'Kinabalu', 'latitude' => 6.05, 'longitude' => 116.55,
        'created_at' => now(), 'updated_at' => now(),
    ]);

    $this->artisan('herbarium:geocode-sheets')
        ->expectsOutput('No sheets need geocoding.')
        ->assertExitCode(0);

    Queue::assertNothingPushed();
});

it('skips sheets with null locality', function () {
    Queue::fake();
    DB::table('herbarium_sheets')->insert([
        'plant_id' => 1, 'institution_id' => 1,
        'locality' => null, 'created_at' => now(), 'updated_at' => now(),
    ]);

    $this->artisan('herbarium:geocode-sheets')
        ->expectsOutput('No sheets need geocoding.')
        ->assertExitCode(0);

    Queue::assertNothingPushed();
});

it('skips sheets with empty locality string', function () {
    Queue::fake();
    DB::table('herbarium_sheets')->insert([
        'plant_id' => 1, 'institution_id' => 1,
        'locality' => '', 'created_at' => now(), 'updated_at' => now(),
    ]);

    $this->artisan('herbarium:geocode-sheets')
        ->expectsOutput('No sheets need geocoding.')
        ->assertExitCode(0);

    Queue::assertNothingPushed();
});

it('queues a geocode job for each eligible sheet', function () {
    Queue::fake();
    DB::table('herbarium_sheets')->insert([
        ['plant_id' => 1, 'institution_id' => 1, 'locality' => 'Kinabalu',     'latitude' => null, 'longitude' => null, 'created_at' => now(), 'updated_at' => now()],
        ['plant_id' => 1, 'institution_id' => 1, 'locality' => 'Danum Valley', 'latitude' => null, 'longitude' => null, 'created_at' => now(), 'updated_at' => now()],
    ]);

    $this->artisan('herbarium:geocode-sheets')->assertExitCode(0);

    Queue::assertPushed(GeocodeHerbariumSheetJob::class, 2);
});

it('accepts --limit option without error', function () {
    Queue::fake();
    DB::table('herbarium_sheets')->insert([
        ['plant_id' => 1, 'institution_id' => 1, 'locality' => 'Place A', 'latitude' => null, 'longitude' => null, 'created_at' => now(), 'updated_at' => now()],
        ['plant_id' => 1, 'institution_id' => 1, 'locality' => 'Place B', 'latitude' => null, 'longitude' => null, 'created_at' => now(), 'updated_at' => now()],
        ['plant_id' => 1, 'institution_id' => 1, 'locality' => 'Place C', 'latitude' => null, 'longitude' => null, 'created_at' => now(), 'updated_at' => now()],
    ]);

    $this->artisan('herbarium:geocode-sheets', ['--limit' => 2])->assertExitCode(0);
});

it('runs jobs synchronously with --sync option', function () {
    DB::table('herbarium_sheets')->insert([
        'plant_id' => 1, 'institution_id' => 1,
        'locality' => 'Test Place', 'latitude' => null, 'longitude' => null,
        'created_at' => now(), 'updated_at' => now(),
    ]);

    $this->artisan('herbarium:geocode-sheets', ['--sync' => true])->assertExitCode(0);

    $sheet = DB::table('herbarium_sheets')->where('locality', 'Test Place')->first();
    expect($sheet->latitude)->toBeNull();
});
