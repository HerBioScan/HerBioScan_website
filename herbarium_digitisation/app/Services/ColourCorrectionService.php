<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use RuntimeException;

class ColourCorrectionService
{
    private string $baseUrl;

    public function __construct(
        private readonly UploadStorageService $uploadStorage,
    ) {
        $this->baseUrl = rtrim((string) config('services.colour_correction.url'), '/');
    }

    /**
     * Submit locally stored images to the colour-correction microservice for
     * asynchronous processing.
     *
     * @param  array<int, array{stored_path:string, original_filename:string}>  $images
     */
    public function submitStoredImages(string $externalJobId, array $images): array
    {
        $request = Http::timeout(60)
            ->asMultipart();

        $manifest = [];

        foreach ($images as $image) {
            $absolutePath = $this->uploadStorage->absolutePath($image['stored_path']);

            if (!file_exists($absolutePath)) {
                throw new RuntimeException("Stored image not found: {$absolutePath}");
            }

            $manifest[] = [
                'stored_path' => $image['stored_path'],
                'original_filename' => $image['original_filename'],
            ];

            $request = $request->attach(
                'images',
                fopen($absolutePath, 'rb'),
                $image['original_filename']
            );
        }

        $response = $request->post("{$this->baseUrl}/api/v1/jobs/upload", [
            'job_id' => $externalJobId,
            'image_manifest' => json_encode($manifest),
        ]);

        if (!$response->successful()) {
            throw new RuntimeException(
                "Colour correction submission failed [{$response->status()}]: {$response->body()}"
            );
        }

        return $response->json() ?? [];
    }

    /**
     * Pull a corrected image's bytes back from the microservice (it only has
     * the file on its own local disk) so Laravel can archive it to SeaweedFS.
     * Mirrors HerbascanService::downloadResultFile()'s pull pattern.
     */
    public function downloadCorrectedImage(string $correctedPath): string
    {
        $encodedPath = implode('/', array_map('rawurlencode', explode('/', str_replace('\\', '/', $correctedPath))));

        $response = Http::timeout(60)
            ->get("{$this->baseUrl}/api/v1/corrected/{$encodedPath}");

        if (!$response->successful()) {
            throw new RuntimeException(
                "Failed to download corrected image '{$correctedPath}' [{$response->status()}]"
            );
        }

        return $response->body();
    }
}
