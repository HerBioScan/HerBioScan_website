<?php

namespace App\Services;

use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

class HerbascanService
{
    private string $baseUrl;

    public function __construct(
        private readonly UploadStorageService $uploadStorage,
    ) {
        $this->baseUrl = rtrim(config('services.herbascan.url'), '/');
    }

    /**
     * Submit a digitisation job to the microservice via multipart upload.
     *
     * @param  string  $jobId          UUID that will identify this job externally
     * @param  string  $runName        Human-readable batch name
     * @param  array   $files          Uploaded file instances (Illuminate\Http\UploadedFile[])
     * @param  array   $configOverrides Optional HerbaScan config overrides (admin only)
     * @return array                   Decoded JSON response body from the microservice
     *
     * @throws RuntimeException when the microservice returns a non-2xx status
     */
    public function submitJob(
        string $jobId,
        string $runName,
        array $files,
        array $configOverrides = []
    ): array {
        $request = Http::timeout(30)
            ->asMultipart();

        // Attach each uploaded file as a separate 'files' part
        foreach ($files as $file) {
            $request = $request->attach(
                'files',
                fopen($file->getRealPath(), 'rb'),
                $file->getClientOriginalName()
            );
        }

        $payload = ['job_id' => $jobId, 'run_name' => $runName];

        if (!empty($configOverrides)) {
            $payload['config_overrides'] = json_encode($configOverrides);
        }

        $response = $request->post("{$this->baseUrl}/api/v1/jobs/upload", $payload);

        if (!$response->successful()) {
            throw new RuntimeException(
                "HerbaScan job submission failed [{$response->status()}]: {$response->body()}"
            );
        }

        return $response->json();
    }

    /**
     * Submit images that are already stored on disk. When an image carries a
     * corrected_storage_path (colour correction succeeded and was archived to
     * SeaweedFS), that corrected copy is sent instead of the original upload.
     *
     * @param  array<int, array{stored_path:string, original_filename:string, corrected_storage_path?:string}> $images
     */
    public function submitStoredImages(
        string $jobId,
        string $runName,
        array $images,
        array $configOverrides = []
    ): array {
        $request = Http::timeout(30)
            ->asMultipart();

        $attachedCount = 0;

        foreach ($images as $image) {
            $correctedStoragePath = $image['corrected_storage_path'] ?? null;

            if ($correctedStoragePath && Storage::disk('s3')->exists($correctedStoragePath)) {
                $content = Storage::disk('s3')->get($correctedStoragePath);
            } else {
                $absolutePath = $this->uploadStorage->absolutePath($image['stored_path']);

                if (!file_exists($absolutePath)) {
                    throw new RuntimeException("HerbaScan submission file not found: {$absolutePath}");
                }

                $content = fopen($absolutePath, 'rb');
            }

            $request = $request->attach(
                'files',
                $content,
                $image['original_filename']
            );

            $attachedCount++;
        }

        if ($attachedCount === 0) {
            throw new RuntimeException('HerbaScan submission aborted: no files were attached.');
        }

        $payload = ['job_id' => $jobId, 'run_name' => $runName];

        if (!empty($configOverrides)) {
            $payload['config_overrides'] = json_encode($configOverrides);
        }

        $response = $request->post("{$this->baseUrl}/api/v1/jobs/upload", $payload);

        if (!$response->successful()) {
            throw new RuntimeException(
                "HerbaScan stored-image submission failed [{$response->status()}]: {$response->body()}"
            );
        }

        return $response->json();
    }

    /**
     * Download a result file from the microservice and return the raw response
     * so the caller can stream it directly to the browser.
     *
     * @param  string  $jobId     The external job identifier
     * @param  string  $filename  Filename as reported in result_files (e.g. "Measurements__batch_0.csv")
     * @return Response           Raw Illuminate HTTP response for streaming
     *
     * @throws RuntimeException when the file cannot be retrieved
     */
    public function downloadResultFile(string $jobId, string $filename): Response
    {
        $normalized = str_replace('\\', '/', $filename);
        $encodedFilename = implode('/', array_map('rawurlencode', explode('/', $normalized)));

        $response = Http::timeout(120)
            ->get("{$this->baseUrl}/api/v1/jobs/{$jobId}/results/{$encodedFilename}");

        if (!$response->successful()) {
            throw new RuntimeException(
                "Failed to download result file '{$filename}' for job '{$jobId}' [{$response->status()}]"
            );
        }

        return $response;
    }
}
