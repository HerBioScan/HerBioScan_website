<?php

use App\Jobs\ProcessIdentificationJob;
use App\Models\IdentificationRequest;
use App\Support\ServiceToken;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

/*
 * ProcessIdentificationJob sends X-Service-Token to the AI identification
 * service when a key is configured, and omits it when not (so an unconfigured
 * dev stack still works).
 */

beforeEach(function () {
    Storage::fake('s3');
    Storage::disk('s3')->put('identification_pipeline/uploads/test.jpg', 'fake-image-bytes');

    config()->set('services.identification_pipeline.url', 'http://id.test');
    Http::fake([
        'http://id.test/predict' => Http::response(['predictions' => [['species' => 'Nepenthes rafflesiana', 'confidence' => 0.9]]]),
        'http://id.test/heatmap' => Http::response(['heatmap' => null]),
    ]);

    $this->identificationRequest = IdentificationRequest::create([
        'image_path' => 'identification_pipeline/uploads/test.jpg',
        'status' => 'pending',
    ]);
});

it('sends the service token on predict and heatmap when a key is configured', function () {
    config()->set('services.identification_pipeline.api_key', 'id-secret');

    (new ProcessIdentificationJob($this->identificationRequest->id))->handle();

    Http::assertSentCount(2);
    Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/predict') && $request->hasHeader(ServiceToken::HEADER, 'id-secret'));
    Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/heatmap') && $request->hasHeader(ServiceToken::HEADER, 'id-secret'));
    expect($this->identificationRequest->fresh()->status)->toBe('completed');
});

it('omits the service token when no key is configured', function () {
    config()->set('services.identification_pipeline.api_key', null);

    (new ProcessIdentificationJob($this->identificationRequest->id))->handle();

    Http::assertSentCount(2);
    Http::assertNotSent(fn (Request $request) => $request->hasHeader(ServiceToken::HEADER));
});

it('builds the header only for a non-empty key', function () {
    config()->set('services.identification_pipeline.api_key', '  abc  ');
    expect(ServiceToken::headers('identification_pipeline'))->toBe([ServiceToken::HEADER => 'abc']);

    config()->set('services.identification_pipeline.api_key', '');
    expect(ServiceToken::headers('identification_pipeline'))->toBe([]);
});
