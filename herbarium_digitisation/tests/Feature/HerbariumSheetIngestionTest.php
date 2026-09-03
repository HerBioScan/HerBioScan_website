<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\PlantSpecies;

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

it('does not create a sheet and returns a warning when the species is unrecognized', function () {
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
    expect($response->json('herbarium_sheet_id'))->toBeNull();
    expect($response->json('sheet_warning'))->not->toBeNull();
    expect(HerbariumSheets::where('source_image_id', $image->image_id)->exists())->toBeFalse();

    // The OCR edit itself is still saved regardless of sheet publishing.
    expect($image->refresh()->ocr_llm_verified['edited_details']['species'])
        ->toBe('Totally Madeupus Nonexistus');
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
