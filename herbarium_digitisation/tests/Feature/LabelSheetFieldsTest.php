<?php

use App\Models\HerbariumSheets;
use App\Models\User;

it('reduces a year-precision collection date back to a bare year for the label editor', function () {
    $user = User::factory()->create();
    $sheet = HerbariumSheets::factory()->create([
        'collection_date' => '1955-01-01',
        'collection_date_precision' => 'year',
    ]);

    $response = $this->actingAs($user)->getJson("/api/labels/sheets/{$sheet->sheet_id}");

    $response->assertOk();
    expect($response->json('collection_date'))->toBe('1955');
});

it('reduces a month-precision collection date back to year-month for the label editor', function () {
    $user = User::factory()->create();
    $sheet = HerbariumSheets::factory()->create([
        'collection_date' => '1985-06-01',
        'collection_date_precision' => 'month',
    ]);

    $response = $this->actingAs($user)->getJson("/api/labels/sheets/{$sheet->sheet_id}");

    $response->assertOk();
    expect($response->json('collection_date'))->toBe('1985-06');
});

it('keeps a full collection date as-is for the label editor when precision is day or unset', function () {
    $user = User::factory()->create();
    $sheet = HerbariumSheets::factory()->create([
        'collection_date' => '1985-06-19',
        'collection_date_precision' => 'day',
    ]);
    $legacySheet = HerbariumSheets::factory()->create([
        'collection_date' => '1992-03-04',
        'collection_date_precision' => null,
    ]);

    expect($this->actingAs($user)->getJson("/api/labels/sheets/{$sheet->sheet_id}")->json('collection_date'))
        ->toBe('1985-06-19');
    expect($this->actingAs($user)->getJson("/api/labels/sheets/{$legacySheet->sheet_id}")->json('collection_date'))
        ->toBe('1992-03-04');
});
