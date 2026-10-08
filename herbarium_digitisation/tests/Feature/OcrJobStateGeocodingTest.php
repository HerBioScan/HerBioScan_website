<?php

use App\Models\ExtractJob;
use App\Services\OcrJobStateService;
use Illuminate\Support\Facades\DB;

function makeGeocodingTestJobWithImage(string $externalJobId): array
{
    $job = ExtractJob::create([
        'external_job_id' => $externalJobId,
        'job_name' => 'Geocoding Callback Test',
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'ocr_status' => 'running',
        'progress_step' => 'quality_check_completed',
    ]);

    $image = $job->images()->create([
        'original_filename' => 'leaf_1.png',
        'stored_path' => "{$externalJobId}/leaf_1.png",
        'iqc_status' => 'completed',
        'iqc_decision' => 'accept',
        'accepted_for_submission' => true,
    ]);

    return [$job, $image];
}

it('resolves coordinates from region as soon as the OCR callback fills in ner_output', function () {
    DB::table('geonames')->insert([
        'geoname_id' => 9999101,
        'name' => 'Kuching Region',
        'ascii_name' => 'Kuching Region',
        'latitude' => 1.5533000,
        'longitude' => 110.3592000,
        'country_code' => 'MY',
    ]);

    [$job, $image] = makeGeocodingTestJobWithImage('ocr-callback-geocode-001');

    app(OcrJobStateService::class)->applyCallback($job, [
        'status' => 'completed',
        'images' => [[
            'stored_path' => $image->stored_path,
            'original_filename' => $image->original_filename,
            'ocr_text' => 'raw ocr text',
            'ner_output' => [
                'region' => 'Kuching Region',
                'locality' => 'Somewhere else entirely',
            ],
            'llm_verified' => ['field_validation' => [], 'confidence' => 0.9],
        ]],
    ]);

    $image->refresh();

    expect((float) $image->resolved_latitude)->toBe(1.5533);
    expect((float) $image->resolved_longitude)->toBe(110.3592);
    expect($image->resolved_location_source)->toBe('region');
});

it('falls back to locality when region is blank or unmatched', function () {
    DB::table('geonames')->insert([
        'geoname_id' => 9999102,
        'name' => 'Only Locality Match',
        'ascii_name' => 'Only Locality Match',
        'latitude' => 2.2000000,
        'longitude' => 111.1000000,
        'country_code' => 'MY',
    ]);

    [$job, $image] = makeGeocodingTestJobWithImage('ocr-callback-geocode-002');

    app(OcrJobStateService::class)->applyCallback($job, [
        'status' => 'completed',
        'images' => [[
            'stored_path' => $image->stored_path,
            'ner_output' => [
                'region' => '',
                'locality' => 'Only Locality Match',
            ],
        ]],
    ]);

    $image->refresh();

    expect((float) $image->resolved_latitude)->toBe(2.2);
    expect((float) $image->resolved_longitude)->toBe(111.1);
    expect($image->resolved_location_source)->toBe('locality');
});

it('leaves resolved coordinates null when neither region nor locality hard-matches', function () {
    [$job, $image] = makeGeocodingTestJobWithImage('ocr-callback-geocode-003');

    app(OcrJobStateService::class)->applyCallback($job, [
        'status' => 'completed',
        'images' => [[
            'stored_path' => $image->stored_path,
            'ner_output' => [
                'region' => 'Nowhere Registered',
                'locality' => '',
            ],
        ]],
    ]);

    $image->refresh();

    expect($image->resolved_latitude)->toBeNull();
    expect($image->resolved_longitude)->toBeNull();
    expect($image->resolved_location_source)->toBeNull();
});
