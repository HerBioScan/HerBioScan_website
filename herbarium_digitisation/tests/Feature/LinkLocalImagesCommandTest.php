<?php

use Illuminate\Support\Facades\DB;

beforeEach(function () {
    DB::table('plant_species')->insert(['plant_id' => 1]);
    DB::table('institutions')->insert(['institution_id' => 1]);
});

it('outputs zeros when no sheets have an image path', function () {
    DB::table('herbarium_sheets')->insert([
        'plant_id' => 1, 'institution_id' => 1,
        'sheet_image_path' => null, 'created_at' => now(), 'updated_at' => now(),
    ]);

    $this->artisan('herbarium:link-local-images')
        ->expectsOutput('Linked: 0, No local file found: 0')
        ->assertExitCode(0);
});

it('counts as missing when no local file exists for the image path', function () {
    DB::table('herbarium_sheets')->insert([
        'plant_id' => 1, 'institution_id' => 1,
        'sheet_image_path' => 'path/to/missing_' . uniqid() . '.jpg',
        'created_at' => now(), 'updated_at' => now(),
    ]);

    $this->artisan('herbarium:link-local-images')
        ->expectsOutput('Linked: 0, No local file found: 1')
        ->assertExitCode(0);
});

it('counts as missing when redirect-style URL has no CSV mapping', function () {
    DB::table('herbarium_sheets')->insert([
        'plant_id' => 1, 'institution_id' => 1,
        'sheet_image_path' => 'http://example.com/specimen/123456',
        'created_at' => now(), 'updated_at' => now(),
    ]);

    $this->artisan('herbarium:link-local-images')
        ->expectsOutput('Linked: 0, No local file found: 1')
        ->assertExitCode(0);
});

it('links sheet and sets sheet_original_path when original file exists on disk', function () {
    $filename = 'test_orig_' . uniqid() . '.jpg';
    $sheetId  = DB::table('herbarium_sheets')->insertGetId([
        'plant_id' => 1, 'institution_id' => 1,
        'sheet_image_path' => 'remote/path/' . $filename,
        'created_at' => now(), 'updated_at' => now(),
    ]);

    $dir = public_path('storage/herbarium-sheets/originals');
    @mkdir($dir, 0777, true);
    file_put_contents($dir . '/' . $filename, 'fake');

    try {
        $this->artisan('herbarium:link-local-images')
            ->expectsOutput('Linked: 1, No local file found: 0')
            ->assertExitCode(0);

        $sheet = DB::table('herbarium_sheets')->where('sheet_id', $sheetId)->first();
        expect($sheet->sheet_original_path)->toBe('herbarium-sheets/originals/' . $filename);
        expect($sheet->sheet_thumbnail_path)->toBeNull();
    } finally {
        @unlink($dir . '/' . $filename);
    }
});

it('links sheet and sets sheet_thumbnail_path when only thumbnail exists on disk', function () {
    $filename = 'test_thumb_' . uniqid() . '.jpg';
    $sheetId  = DB::table('herbarium_sheets')->insertGetId([
        'plant_id' => 1, 'institution_id' => 1,
        'sheet_image_path' => 'remote/path/' . $filename,
        'created_at' => now(), 'updated_at' => now(),
    ]);

    $dir = public_path('storage/herbarium-sheets/thumbnails');
    @mkdir($dir, 0777, true);
    file_put_contents($dir . '/' . $filename, 'fake');

    try {
        $this->artisan('herbarium:link-local-images')
            ->expectsOutput('Linked: 1, No local file found: 0')
            ->assertExitCode(0);

        $sheet = DB::table('herbarium_sheets')->where('sheet_id', $sheetId)->first();
        expect($sheet->sheet_thumbnail_path)->toBe('herbarium-sheets/thumbnails/' . $filename);
        expect($sheet->sheet_original_path)->toBeNull();
    } finally {
        @unlink($dir . '/' . $filename);
    }
});

it('resolves filename via CSV mapping for redirect-style URLs', function () {
    $filename = 'mapped_' . uniqid() . '.jpg';
    $url      = 'http://redirect.example.com/no-ext/' . uniqid();

    $sheetId = DB::table('herbarium_sheets')->insertGetId([
        'plant_id' => 1, 'institution_id' => 1,
        'sheet_image_path' => $url,
        'created_at' => now(), 'updated_at' => now(),
    ]);

    $csvDir  = base_path('app/Console/util');
    $csvPath = $csvDir . '/image_mapping.csv';
    @mkdir($csvDir, 0777, true);
    file_put_contents($csvPath, "sheet_id,original_url,final_url,filename\n1,{$url},,{$filename}\n");

    $imgDir = public_path('storage/herbarium-sheets/originals');
    @mkdir($imgDir, 0777, true);
    file_put_contents($imgDir . '/' . $filename, 'fake');

    try {
        $this->artisan('herbarium:link-local-images')
            ->expectsOutput('Linked: 1, No local file found: 0')
            ->assertExitCode(0);

        $sheet = DB::table('herbarium_sheets')->where('sheet_id', $sheetId)->first();
        expect($sheet->sheet_original_path)->toBe('herbarium-sheets/originals/' . $filename);
    } finally {
        @unlink($csvPath);
        @unlink($imgDir . '/' . $filename);
    }
});
