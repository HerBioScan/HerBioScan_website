<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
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
     * Submit images that are already stored on disk. Always reads the
     * original upload - colour correction's output is for display/the
     * herbarium record only and is never sent to HerbaScan, since its
     * detection boxes need to be computed against the same image orientation
     * the rotation metadata (passed alongside stored_path) assumes.
     *
     * @param  array<int, array{stored_path:string, original_filename:string}> $images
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
            $absolutePath = $this->uploadStorage->absolutePath($image['stored_path']);

            if (!file_exists($absolutePath)) {
                throw new RuntimeException("HerbaScan submission file not found: {$absolutePath}");
            }

            $content = fopen($absolutePath, 'rb');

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

        // Opt-in: HerbaScan pauses each image after YOLO detection, posts the
        // boxes to DigitisationDetectionReviewController, and waits for
        // resumeDetectionReview(). It needs Laravel's image ids to address
        // those callbacks (it only knows filenames).
        if (config('services.herbascan.detection_review')) {
            $payload['detection_review'] = '1';
            $payload['image_ids'] = json_encode(
                collect($images)->pluck('image_id', 'original_filename')->all()
            );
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
     * Resume a digitisation image's pipeline after human review of its YOLO
     * detections — Herbascan pauses each image after detection and before
     * segmentation, waits for this call, then runs segmentation/measurement
     * using the accepted/corrected boxes instead of its raw YOLO output.
     *
     * Not yet implemented on the Herbascan side (Stage 2) — calls will
     * fail with a RuntimeException until that endpoint exists. Callers must
     * treat that failure as non-fatal: the accepted boxes are still valid
     * local PCD training data either way.
     *
     * @param  array<int, array{class_id:int, x1:float, y1:float, x2:float, y2:float}>  $boxes  Absolute pixel coords.
     *
     * @throws RuntimeException when the microservice returns a non-2xx status
     */
    public function resumeDetectionReview(string $jobId, string $imageId, array $boxes): void
    {
        $response = Http::timeout(30)
            ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
            ->post("{$this->baseUrl}/api/v1/digitisation/{$jobId}/images/{$imageId}/resume", [
                'boxes' => $boxes,
            ]);

        if (!$response->successful()) {
            throw new RuntimeException(
                "Herbascan detection-review resume failed [{$response->status()}]: {$response->body()}"
            );
        }
    }

    /**
     * Resume every image of a paused job that still awaits detection review,
     * using HerbaScan's own raw YOLO boxes — the escape hatch for a review
     * nobody is going to finish.
     *
     * @throws RuntimeException when the microservice returns a non-2xx status
     */
    public function resumeRemainingDetections(string $jobId): void
    {
        $response = Http::timeout(30)
            ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
            ->post("{$this->baseUrl}/api/v1/digitisation/{$jobId}/resume-remaining");

        if (!$response->successful()) {
            throw new RuntimeException(
                "Herbascan resume-remaining failed [{$response->status()}]: {$response->body()}"
            );
        }
    }

    /**
     * Geometry of one polygon (pixels, and cm when the sheet has a scale), computed by the same
     * code the pipeline uses so an edited outline is measured exactly like a model one.
     *
     * @param  array<int, array{0: float, 1: float}>  $polygon  points in the analysed frame
     * @return array<string, mixed>  area_px, perimeter_px, long_px, short_px, aspect_ratio, rotate_angle, *_cm
     *
     * @throws RuntimeException code 422 when Herbascan rejects the polygon (message is for the user),
     *                          502 when Herbascan cannot be reached or fails
     */
    public function measure(array $polygon, ?float $pxPerCm): array
    {
        try {
            $response = Http::timeout(30)
                ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
                ->post("{$this->baseUrl}/api/v1/measure", array_filter([
                    'polygon' => $polygon,
                    'px_per_cm' => $pxPerCm,
                ], static fn ($value) => $value !== null));
        } catch (ConnectionException $e) {
            throw new RuntimeException('HerbaScan could not be reached, try again shortly.', 502, $e);
        }

        if ($response->status() === 422) {
            // `detail` is a string for geometry problems and a list for request-shape problems.
            $detail = $response->json('detail');
            $message = is_array($detail)
                ? collect($detail)->map(fn ($item) => is_array($item) ? ($item['msg'] ?? null) : $item)->filter()->implode('; ')
                : (string) $detail;

            throw new RuntimeException($message !== '' ? $message : 'HerbaScan rejected the outline.', 422);
        }

        if (! $response->successful()) {
            throw new RuntimeException("HerbaScan measure failed [{$response->status()}]", 502);
        }

        return $response->json();
    }

    /**
     * Ask Herbascan to segment only the given boxes on one or more sheets of a finished job, in a
     * single run. It answers 202 at once and reports to the resegment callback when done.
     *
     * @param  array<int, array{stored_path:string, original_filename:string}>  $images  the sheets' original files
     * @param  array<string, array<int, array{class_id:int, x1:float, y1:float, x2:float, y2:float}>>  $boxesByFile  keyed by original_filename
     *
     * @throws RuntimeException when a file is missing or Herbascan refuses or cannot be reached
     */
    public function resegment(string $jobId, string $requestId, array $images, array $boxesByFile): void
    {
        $request = Http::timeout(60)
            ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
            ->asMultipart();

        foreach ($images as $image) {
            $absolutePath = $this->uploadStorage->absolutePath($image['stored_path']);

            if (! file_exists($absolutePath)) {
                throw new RuntimeException("Re-segmentation file not found: {$absolutePath}");
            }

            $request = $request->attach('files', fopen($absolutePath, 'rb'), $image['original_filename']);
        }

        try {
            $response = $request->post("{$this->baseUrl}/api/v1/digitisation/{$jobId}/resegment", [
                'request_id' => $requestId,
                'boxes' => json_encode($boxesByFile),
            ]);
        } catch (ConnectionException $e) {
            throw new RuntimeException('HerbaScan could not be reached, try again shortly.', 502, $e);
        }

        if (! $response->successful()) {
            throw new RuntimeException("HerbaScan re-segmentation failed [{$response->status()}]: {$response->body()}", $response->status());
        }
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
