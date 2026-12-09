<?php

namespace App\Services;

use App\Support\ServiceToken;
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
     * Submit accepted, already-stored images for OCR processing. Always
     * reads the original upload - colour correction's output is for
     * display/the herbarium record only and is never sent to OCR.
     *
     * @param  array<int, array{stored_path:string, original_filename:string}>  $images
     */
    public function submitStoredImages(
        string $jobId,
        array $images,
        ?string $callbackBaseUrl = null,
    ): array
    {
        $request = Http::timeout(120)
            ->asMultipart()
            ->withHeaders(ServiceToken::headers('ocr_pipeline'));

        $manifest = [];
        $attachedCount = 0;

        foreach ($images as $image) {
            // file_path is the upright copy when the sheet was rotated; stored_path stays the callback key.
            $absolutePath = $this->uploadStorage->absolutePath($image['file_path'] ?? $image['stored_path']);

            if (!file_exists($absolutePath)) {
                throw new RuntimeException("OCR submission file not found: {$absolutePath}");
            }

            $content = fopen($absolutePath, 'rb');

            $request = $request->attach(
                'images',
                $content,
                $image['original_filename']
            );

            $entry = [
                'stored_path' => $image['stored_path'],
                'original_filename' => $image['original_filename'],
            ];

            $manifest[] = $entry;

            $attachedCount++;
        }

        if ($attachedCount === 0) {
            throw new RuntimeException('OCR submission aborted: no files were attached.');
        }

        $payload = [
            'job_id' => $jobId,
            'image_manifest' => json_encode($manifest, JSON_THROW_ON_ERROR),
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
