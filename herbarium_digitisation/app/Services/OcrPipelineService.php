<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use RuntimeException;

class OcrPipelineService
{
    private string $baseUrl;

    public function __construct(
        private readonly UploadStorageService $uploadStorage,
    ) {
        $this->baseUrl = rtrim((string) config('services.ocr_pipeline.url'), '/');
    }

    /**
     * Submit accepted, already-stored images for OCR processing.
     *
     * @param  array<int, array{stored_path:string, original_filename:string}>  $images
     */
    public function submitStoredImages(
        string $jobId,
        array $images,
        ?string $engine = null,
        ?string $fallbackPolicy = null,
        ?string $callbackBaseUrl = null,
    ): array
    {
        $request = Http::timeout(120)
            ->asMultipart();

        $manifest = [];
        $attachedCount = 0;

        foreach ($images as $image) {
            $absolutePath = $this->uploadStorage->absolutePath($image['stored_path']);

            if (!file_exists($absolutePath)) {
                throw new RuntimeException("OCR submission file not found: {$absolutePath}");
            }

            $request = $request->attach(
                'images',
                fopen($absolutePath, 'rb'),
                $image['original_filename']
            );

            $entry = [
                'stored_path' => $image['stored_path'],
                'original_filename' => $image['original_filename'],
            ];

            if (isset($image['rotation']) && is_int($image['rotation'])) {
                $entry['rotation'] = $image['rotation'];
            }

            $manifest[] = $entry;

            $attachedCount++;
        }

        if ($attachedCount === 0) {
            throw new RuntimeException('OCR submission aborted: no files were attached.');
        }

        $payload = [
            'job_id' => $jobId,
            'image_manifest' => json_encode($manifest, JSON_THROW_ON_ERROR),
            'ocr_engine' => $engine ?: (string) config('services.ocr_pipeline.default_engine', 'tesseract'),
            'fallback_policy' => $fallbackPolicy ?: (string) config('services.ocr_pipeline.fallback_policy', 'per_image'),
        ];

        if (is_string($callbackBaseUrl) && trim($callbackBaseUrl) !== '') {
            $payload['callback_base_url'] = trim($callbackBaseUrl);
        }

        $response = $request->post("{$this->baseUrl}/api/v1/jobs/upload", $payload);

        if (!$response->successful()) {
            throw new RuntimeException(
                "OCR job submission failed [{$response->status()}]: {$response->body()}"
            );
        }

        return $response->json() ?? [];
    }
}
