<?php

namespace App\Services;

use App\Events\OcrJobStatusUpdated;
use App\Models\ExtractJob;

class OcrJobStateService
{
    public function __construct(
        private readonly GeonamePlaceLookupService $geonameLookup,
    ) {
    }

    public function normalizeStatus(string $rawStatus): ?string
    {
        return match (strtolower(trim($rawStatus))) {
            'pending', 'queued', 'running' => 'running',
            'completed', 'complete', 'done' => 'completed',
            'failed', 'error' => 'failed',
            default => null,
        };
    }

    /**
     * @param  array{status:string,images?:array<int,array<string,mixed>>,progress_step?:string,error_message?:string}  $payload
     */
    public function applyCallback(ExtractJob $job, array $payload): void
    {
        $internalStatus = $this->normalizeStatus($payload['status']);

        if ($internalStatus === null) {
            return;
        }

        if ($internalStatus === 'running') {
            $job->update([
                'ocr_status' => 'running',
                'ocr_progress_step' => $payload['progress_step'] ?? 'ocr_running',
                'ocr_started_at' => $job->ocr_started_at ?? now(),
            ]);
            event(new OcrJobStatusUpdated($job));
            return;
        }

        if ($internalStatus === 'failed') {
            $job->update([
                'ocr_status' => 'failed',
                'ocr_progress_step' => $payload['progress_step'] ?? 'ocr_failed',
                'ocr_error_message' => $payload['error_message'] ?? 'OCR pipeline failed.',
                'ocr_failed_at' => now(),
            ]);
            event(new OcrJobStatusUpdated($job));
            return;
        }

        foreach (($payload['images'] ?? []) as $imageResult) {
            $storedPath = $imageResult['stored_path'] ?? null;
            $filename = $imageResult['original_filename'] ?? null;

            $query = $job->images();

            if (is_string($storedPath) && $storedPath !== '') {
                $query->where('stored_path', $storedPath);
            } elseif (is_string($filename) && $filename !== '') {
                $query->where('original_filename', $filename);
            } else {
                continue;
            }

            $nerOutput = is_array($imageResult['ner_output'] ?? null) ? $imageResult['ner_output'] : null;

            // Geocode as soon as inference fills in ner_output - region then
            // locality, hard search only. See GeonamePlaceLookupService for why
            // the raw OCR text itself is never used as the search query.
            $resolved = $this->geonameLookup->resolveCoordinatesFromFields($nerOutput ?? []);

            $query->update([
                'ocr_status' => 'completed',
                'ocr_payload' => $imageResult,
                'ocr_text' => is_string($imageResult['ocr_text'] ?? null) ? $imageResult['ocr_text'] : null,
                'ner_output' => $nerOutput,
                'ocr_llm_verified' => is_array($imageResult['llm_verified'] ?? null) ? $imageResult['llm_verified'] : null,
                'llm_corrected_text' => is_string($imageResult['llm_corrected_text'] ?? null) ? $imageResult['llm_corrected_text'] : null,
                'ocr_processed_at' => now(),
                'resolved_latitude' => $resolved['latitude'],
                'resolved_longitude' => $resolved['longitude'],
                'resolved_location_source' => $resolved['source'],
            ]);
        }

        $job->update([
            'ocr_status' => 'completed',
            'ocr_progress_step' => $payload['progress_step'] ?? 'ocr_completed',
            'ocr_error_message' => null,
            'ocr_completed_at' => now(),
        ]);
        event(new OcrJobStatusUpdated($job));
    }
}
