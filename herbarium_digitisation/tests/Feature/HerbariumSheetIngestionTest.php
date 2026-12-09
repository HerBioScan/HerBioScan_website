<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheetEdit;
use App\Models\HerbariumSheets;
use App\Models\PlantSpecies;
use Illuminate\Support\Facades\DB;
use App\Models\User;

// The digitisation routes require a signed-in user. Ownership is not checked on them, so any user will do.
beforeEach(fn () => $this->actingAs(User::factory()->create(['role' => 'senior_botanist'])));

function createIngestionTestImage(string $externalJobId, array $overrides = []): ExtractJobImage
{
    $job = ExtractJob::create([
        'external_job_id' => $externalJobId,
        'job_name' => 'Herbarium Ingestion Test',
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'progress_step' => 'quality_check_completed',
    ]);

    return $job->images()->create(array_merge([
        'original_filename' => 'leaf_1.png',
        'stored_path' => "{$externalJobId}/leaf_1.png",
        'thumbnail_path' => "digitisation/thumbnails/{$externalJobId}/leaf_1.jpg",
        'iqc_status' => 'completed',
        'iqc_decision' => 'accept',
        'accepted_for_submission' => true,
    ], $overrides));
}

it('creates a herbarium sheet linked to the image when the species resolves', function () {
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $image = createIngestionTestImage('job-sheet-create-001');

    $response = $this->postJson(
        "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'species' => 'Rosa chinensis',
                'family' => 'Rosaceae',
                'country' => 'Australia',
                'region' => 'Victoria',
                'locality' => 'Near the river',
                'collector' => 'J. Smith',
                'institution' => 'Swinburne Herbarium',
                'coordinates' => '-37.8136, 144.9631',
                'collection_date' => '2020-05-14',
            ],
        ],
    );

    $response->assertOk();
    expect($response->json('sheet_warning'))->toBeNull();
    expect($response->json('herbarium_sheet_id'))->not->toBeNull();

    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->first();

    expect($sheet)->not->toBeNull();
    expect($sheet->scientific_name)->toBe('Rosa chinensis Jacq.');
    expect($sheet->family_name)->toBe('Rosaceae');
    expect($sheet->country)->toBe('Australia');
    expect($sheet->locality)->toBe('Near the river, Victoria');
    expect($sheet->collector_name)->toBe('J. Smith');
    expect($sheet->institution_name)->toBe('Swinburne Herbarium');
    expect($sheet->institution_id)->toBeNull();
    expect((float) $sheet->latitude)->toBe(-37.8136);
    expect((float) $sheet->longitude)->toBe(144.9631);
    expect($sheet->collection_date?->format('Y-m-d'))->toBe('2020-05-14');
    expect($sheet->sheet_thumbnail_path)->toBe($image->thumbnail_path);
});

it('updates the same sheet row on a second save instead of creating a duplicate', function () {
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $image = createIngestionTestImage('job-sheet-update-001');
    $url = "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details";

    $first = $this->postJson($url, [
        'editable_details' => ['species' => 'Rosa chinensis', 'country' => 'Australia'],
    ]);
    $firstSheetId = $first->json('herbarium_sheet_id');

    $second = $this->postJson($url, [
        'editable_details' => ['species' => 'Rosa chinensis', 'country' => 'New Zealand'],
    ]);
    $secondSheetId = $second->json('herbarium_sheet_id');

    expect($secondSheetId)->toBe($firstSheetId);
    expect(HerbariumSheets::where('source_image_id', $image->image_id)->count())->toBe(1);
    expect(HerbariumSheets::find($secondSheetId)->country)->toBe('New Zealand');
});

it('still saves the sheet without a plant and returns a warning when the species is unrecognized', function () {
    $image = createIngestionTestImage('job-sheet-unknown-species-001');

    $response = $this->postJson(
        "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'species' => 'Totally Madeupus Nonexistus',
                'country' => 'Australia',
            ],
        ],
    );

    $response->assertOk();
    expect($response->json('herbarium_sheet_id'))->not->toBeNull();
    expect($response->json('sheet_warning'))->toContain('not recognised');
    expect(HerbariumSheets::where('source_image_id', $image->image_id)->first()->plant_id)->toBeNull();

    // The OCR edit itself is still saved regardless of sheet publishing.
    expect($image->refresh()->ocr_llm_verified['edited_details']['species'])
        ->toBe('Totally Madeupus Nonexistus');
});

it('falls back to a geonames hard-match for coordinates when the OCR text has none', function () {
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    DB::table('geonames')->insert([
        'geoname_id' => 9999001,
        'name' => 'Testopolis',
        'ascii_name' => 'Testopolis',
        'latitude' => 1.5533000,
        'longitude' => 110.3592000,
        'country_code' => 'MY',
    ]);

    $image = createIngestionTestImage('job-sheet-geoname-fallback-001');

    $response = $this->postJson(
        "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'species' => 'Rosa chinensis',
                'locality' => 'Testopolis',
                // No 'coordinates' field - this is exactly when the fallback must run.
            ],
        ],
    );

    $response->assertOk();
    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->first();

    expect($sheet)->not->toBeNull();
    expect((float) $sheet->latitude)->toBe(1.5533);
    expect((float) $sheet->longitude)->toBe(110.3592);
});

it('prefers region over locality when both are present and both hard-match', function () {
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    DB::table('geonames')->insert([
        'geoname_id' => 9999003,
        'name' => 'Region Place',
        'ascii_name' => 'Region Place',
        'latitude' => 3.1000000,
        'longitude' => 113.1000000,
        'country_code' => 'MY',
    ]);
    DB::table('geonames')->insert([
        'geoname_id' => 9999004,
        'name' => 'Locality Place',
        'ascii_name' => 'Locality Place',
        'latitude' => 4.2000000,
        'longitude' => 114.2000000,
        'country_code' => 'MY',
    ]);

    $image = createIngestionTestImage('job-sheet-region-priority-001');

    $response = $this->postJson(
        "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'species' => 'Rosa chinensis',
                'region' => 'Region Place',
                'locality' => 'Locality Place',
            ],
        ],
    );

    $response->assertOk();
    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->first();

    expect((float) $sheet->latitude)->toBe(3.1);
    expect((float) $sheet->longitude)->toBe(113.1);
});

it('does not use the geonames fuzzy fallback when resolving coordinates automatically', function () {
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    DB::table('geonames')->insert([
        'geoname_id' => 9999002,
        'name' => 'Langkawi',
        'ascii_name' => 'Langkawi',
        'latitude' => 6.3500000,
        'longitude' => 99.8000000,
        'country_code' => 'MY',
    ]);

    $image = createIngestionTestImage('job-sheet-geoname-no-fuzzy-001');

    $response = $this->postJson(
        "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'species' => 'Rosa chinensis',
                // Misspelled on purpose: close enough for the fuzzy tier, but
                // this automatic path must only accept an exact match.
                'locality' => 'Larigkawi',
            ],
        ],
    );

    $response->assertOk();
    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->first();

    expect($sheet)->not->toBeNull();
    expect($sheet->latitude)->toBeNull();
    expect($sheet->longitude)->toBeNull();
});

it('removes a herbarium sheet without touching the underlying OCR data', function () {
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $image = createIngestionTestImage('job-sheet-remove-001');
    $baseUrl = "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}";

    $this->postJson("{$baseUrl}/details", [
        'editable_details' => ['species' => 'Rosa chinensis', 'country' => 'Australia'],
    ])->assertOk();

    expect(HerbariumSheets::where('source_image_id', $image->image_id)->exists())->toBeTrue();

    $response = $this->deleteJson("{$baseUrl}/herbarium-sheet");

    $response->assertOk();
    expect($response->json('removed'))->toBeTrue();
    expect(HerbariumSheets::where('source_image_id', $image->image_id)->exists())->toBeFalse();

    // Underlying OCR edit data is untouched by removal.
    expect($image->refresh()->ocr_llm_verified['edited_details']['country'])->toBe('Australia');
});

it('logs an edit history entry when a field is corrected on a sheet that already exists', function () {
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $image = createIngestionTestImage('job-sheet-history-001');
    $url = "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details";

    // First save creates the sheet - same as AnnotationController's own
    // first-save-creates-the-sheet path, this isn't logged as an edit.
    $this->postJson($url, [
        'editable_details' => ['species' => 'Rosa chinensis', 'country' => 'Australia', 'genus' => 'Rosa'],
    ])->assertOk();
    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->first();

    expect($sheet->genus)->toBe('Rosa');
    expect(HerbariumSheetEdit::where('sheet_id', $sheet->sheet_id)->exists())->toBeFalse();

    // Second save actually corrects a field - this is a real edit.
    $this->postJson($url, [
        'editable_details' => ['species' => 'Rosa chinensis', 'country' => 'New Zealand', 'genus' => 'Rosa'],
    ])->assertOk();

    $edit = HerbariumSheetEdit::where('sheet_id', $sheet->sheet_id)->first();
    expect($edit)->not->toBeNull();
    expect($edit->edited_by)->toBe(auth()->id());
    expect($edit->changes)->toEqual(['country' => ['old' => 'Australia', 'new' => 'New Zealand']]);

    expect($sheet->refresh()->last_annotated_by)->toBe(auth()->id());
});

it('does not log a no-op save that only resaves the same values', function () {
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $image = createIngestionTestImage('job-sheet-history-noop-001');
    $url = "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details";

    $this->postJson($url, [
        'editable_details' => ['species' => 'Rosa chinensis', 'country' => 'Australia'],
    ])->assertOk();
    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->first();

    $this->postJson($url, [
        'editable_details' => ['species' => 'Rosa chinensis', 'country' => 'Australia'],
    ])->assertOk();

    expect(HerbariumSheetEdit::where('sheet_id', $sheet->sheet_id)->exists())->toBeFalse();
});

it('links to the exact catalog row named by species_plant_id instead of re-resolving from text', function () {
    $wrongMatch = PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);
    $picked = PlantSpecies::create(['scientific_name' => 'Rosa chinensis var. minima']);

    $image = createIngestionTestImage('job-sheet-species-plant-id-001');

    // Free-text resolution (the old behaviour) would have matched
    // $wrongMatch first, since both rows share the "Rosa chinensis"
    // binomial - species_plant_id must win instead.
    $response = $this->postJson(
        "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details",
        [
            'editable_details' => [
                'species' => 'Rosa chinensis var. minima',
                'species_plant_id' => (string) $picked->plant_id,
            ],
        ],
    );

    $response->assertOk();
    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->first();

    expect($sheet->plant_id)->toBe($picked->plant_id);
    expect($sheet->plant_id)->not->toBe($wrongMatch->plant_id);
    expect($sheet->scientific_name)->toBe('Rosa chinensis var. minima');
});

it('updates scientific_name (not just plant_id) when re-picking a different species on a second save', function () {
    $first = PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);
    $second = PlantSpecies::create(['scientific_name' => 'Hibiscus rosa-sinensis L.']);

    $image = createIngestionTestImage('job-sheet-relink-001');
    $url = "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details";

    $this->postJson($url, [
        'editable_details' => [
            'species' => $first->scientific_name,
            'species_plant_id' => (string) $first->plant_id,
        ],
    ])->assertOk();
    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->first();
    expect($sheet->plant_id)->toBe($first->plant_id);
    expect($sheet->scientific_name)->toBe($first->scientific_name);

    $this->postJson($url, [
        'editable_details' => [
            'species' => $second->scientific_name,
            'species_plant_id' => (string) $second->plant_id,
        ],
    ])->assertOk();
    $sheet->refresh();

    expect($sheet->plant_id)->toBe($second->plant_id);
    expect($sheet->scientific_name)->toBe($second->scientific_name);
});

it('falls back to free-text species resolution when species_plant_id is absent', function () {
    PlantSpecies::create(['scientific_name' => 'Rosa chinensis Jacq.']);

    $image = createIngestionTestImage('job-sheet-species-fallback-001');

    $response = $this->postJson(
        "/api/digitisation/jobs/{$image->job->external_job_id}/images/{$image->image_id}/details",
        ['editable_details' => ['species' => 'Rosa chinensis']],
    );

    $response->assertOk();
    $sheet = HerbariumSheets::where('source_image_id', $image->image_id)->first();

    expect($sheet->scientific_name)->toBe('Rosa chinensis Jacq.');
});
