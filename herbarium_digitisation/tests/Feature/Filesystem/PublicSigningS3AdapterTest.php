<?php

use Illuminate\Support\Facades\Storage;

function publicSigningDisk(?string $publicEndpoint): \Illuminate\Contracts\Filesystem\Filesystem
{
    return Storage::build([
        'driver' => 's3-public-signing',
        'key' => 'test-key',
        'secret' => 'test-secret',
        'region' => 'us-east-1',
        'bucket' => 'herbarium',
        'endpoint' => 'http://seaweedfs:8333',
        'public_endpoint' => $publicEndpoint,
        'use_path_style_endpoint' => true,
    ]);
}

it('signs temporary urls for the public endpoint, not the internal one', function () {
    $url = publicSigningDisk('http://203.0.113.10:8333')
        ->temporaryUrl('herbarium-sheets/thumbnails/a.jpg', now()->addMinutes(5));

    expect($url)->toStartWith('http://203.0.113.10:8333/herbarium/herbarium-sheets/thumbnails/a.jpg?')
        ->and($url)->not->toContain('seaweedfs');
});

it('keeps the internal endpoint for server-side client calls', function () {
    $client = publicSigningDisk('http://203.0.113.10:8333')->getClient();

    expect((string) $client->getEndpoint())->toBe('http://seaweedfs:8333');
});

it('falls back to the internal endpoint when no public endpoint is set', function () {
    $url = publicSigningDisk(null)
        ->temporaryUrl('a.jpg', now()->addMinutes(5));

    expect($url)->toStartWith('http://seaweedfs:8333/herbarium/a.jpg?');
});
