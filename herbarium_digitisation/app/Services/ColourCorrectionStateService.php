<?php

namespace App\Services;

use App\Models\ExtractJob;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Throwable;

class ColourCorrectionStateService
{
    private const STORAGE_PREFIX = 'digitisation/corrected';

    public function __construct(
        private readonly ColourCorrectionService $cc,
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
     * Persist per-image colour-correction outcomes. Unlike IQC, CC is an
     * enrichment step, not a gate: it never touches the job's overall
     * status/progress_step, so a CC failure (or a job with IQC removed and
     * no CC dispatch at all) can never block digitisation or submission.
     *
     * @param  array{status:string,images?:array<int,array<string,mixed>>,summary?:array<string,mixed>,message?:string}  $payload
     */
    public function applyCallback(ExtractJob $job, array $payload): void
    {
        $internalStatus = $this->normalizeStatus($payload['status']);

        if ($job->cc_status === 'completed' && $internalStatus === 'completed') {
            // Duplicate completion callback: keep state unchanged.
            return;
        }

        if ($internalStatus === null) {
            Log::warning('ColourCorrectionStateService: unrecognized status in callback', [
                'job_id' => $job->external_job_id,
                'status' => $payload['status'],
            ]);
            return;
        }

        if ($internalStatus === 'running') {
            $job->update([
                'cc_status' => 'running',
                'cc_started_at' => $job->cc_started_at ?? now(),
            ]);
            return;
        }

        if ($internalStatus === 'failed') {
            Log::warning('ColourCorrectionStateService: colour correction failed', [
                'job_id' => $job->external_job_id,
                'message' => $payload['message'] ?? null,
            ]);

            $job->update([
                'cc_status' => 'failed',
                'cc_failed_at' => now(),
                'cc_summary' => $payload['summary'] ?? null,
            ]);
            return;
        }

        $images = collect($payload['images'] ?? []);

        $this->applyImageDecisions($job, $images);

        $job->update([
            'cc_status' => 'completed',
            'cc_completed_at' => now(),
            'corrected_images_count' => $job->images()->where('cc_decision', 'corrected')->count(),
            'skipped_images_count' => $job->images()->where('cc_decision', 'skipped')->count(),
            'failed_images_count' => $job->images()->where('cc_decision', 'failed')->count(),
            'cc_summary' => $payload['summary'] ?? null,
        ]);

        Log::info('ColourCorrectionStateService: colour correction completed', [
            'job_id' => $job->external_job_id,
            'summary' => $payload['summary'] ?? null,
        ]);
    }

    /**
     * @param  Collection<int, array<string,mixed>>  $images
     */
    private function applyImageDecisions(ExtractJob $job, Collection $images): void
    {
        foreach ($images as $result) {
            $storedPath = $result['stored_path'] ?? null;

            if (!is_string($storedPath) || $storedPath === '') {
                continue;
            }

            $status = strtolower((string) ($result['status'] ?? 'completed'));
            $decision = strtolower((string) ($result['decision'] ?? 'failed'));
            $reasons = is_array($result['reasons'] ?? null) ? $result['reasons'] : [];
            $archivedPath = null;

            if ($decision === 'corrected' && is_string($result['corrected_path'] ?? null) && $result['corrected_path'] !== '') {
                try {
                    $archivedPath = $this->archiveCorrectedImage($job, $result['corrected_path']);
                } catch (Throwable $e) {
                    Log::warning('ColourCorrectionStateService: failed to archive corrected image to SeaweedFS', [
                        'job_id' => $job->external_job_id,
                        'stored_path' => $storedPath,
                        'error' => $e->getMessage(),
                    ]);

                    // Without an archived copy there is nothing downstream can use --
                    // don't report a decision the data path can't actually act on.
                    $decision = 'failed';
                    $reasons[] = ['code' => 'storage_archive_failed', 'message' => 'Could not archive corrected image: ' . $e->getMessage()];
                }
            }

            $updated = $job->images()
                ->where('stored_path', $storedPath)
                ->update([
                    'cc_status' => $status,
                    'cc_decision' => $decision,
                    'cc_reasons' => $reasons,
                    'cc_metrics' => $result['metrics'] ?? null,
                    'cc_payload' => $result,
                    'cc_checked_at' => now(),
                    // SeaweedFS key, not the CC microservice's local path -- this is
                    // what UploadStorageService/Storage::disk('s3') can actually resolve.
                    'corrected_path' => $archivedPath,
                ]);

            if ($updated === 0) {
                Log::warning('ColourCorrectionStateService: callback image not found for path', [
                    'job_id' => $job->external_job_id,
                    'stored_path' => $storedPath,
                ]);
            }
        }
    }

    /**
     * Pull the corrected file off the CC microservice's local disk and put it
     * on SeaweedFS under a job-scoped prefix. Returns the storage key.
     */
    private function archiveCorrectedImage(ExtractJob $job, string $correctedPath): string
    {
        $bytes = $this->cc->downloadCorrectedImage($correctedPath);

        $storageKey = self::STORAGE_PREFIX . '/' . $job->external_job_id . '/' . basename($correctedPath);

        if (!Storage::disk('s3')->put($storageKey, $bytes)) {
            throw new \RuntimeException("Storage::put returned false for '{$storageKey}'");
        }

        return $storageKey;
    }
}
