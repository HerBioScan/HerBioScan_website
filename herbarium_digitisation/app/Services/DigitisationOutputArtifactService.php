<?php

namespace App\Services;

use App\Models\ExtractJob;
use App\Models\ExtractJobArtifact;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class DigitisationOutputArtifactService
{
    private string $disk;
    private string $basePrefix;

    public function __construct(
        private readonly HerbascanService $herbascan,
    ) {
        $configuredDisk = trim((string) config('services.digitisation_outputs.disk', ''));
        $this->disk = $configuredDisk !== ''
            ? $configuredDisk
            : (string) config('filesystems.default', 'local');

        $this->basePrefix = trim(
            (string) config('services.digitisation_outputs.prefix', 'digitisation/outputs'),
            '/'
        );
    }

    /**
     * Persist segmented-image artifacts for a completed job.
     *
     * @param  array<int, array<string, mixed>>  $resultArtifacts
     * @return array{stored:int,failed:int,skipped:int}
     */
    public function persistSegmentedImagesFromCallback(ExtractJob $job, array $resultArtifacts): array
    {
        $summary = [
            'stored' => 0,
            'failed' => 0,
            'skipped' => 0,
        ];

        foreach ($resultArtifacts as $artifact) {
            if (!$this->shouldPersistAsSegmentedImage($artifact)) {
                $summary['skipped']++;
                continue;
            }

            $sourcePath = trim((string) ($artifact['path'] ?? ''));
            if ($sourcePath === '') {
                $summary['skipped']++;
                continue;
            }

            $sourcePathHash = hash('sha256', $sourcePath);

            $record = ExtractJobArtifact::firstOrNew([
                'job_id' => $job->getKey(),
                'source_path_hash' => $sourcePathHash,
            ]);

            if ($record->exists && $record->source_path !== $sourcePath) {
                Log::warning('DigitisationOutputArtifactService: source path hash collision detected', [
                    'job_id' => $job->external_job_id,
                    'source_path' => $sourcePath,
                    'existing_source_path' => $record->source_path,
                ]);

                $summary['failed']++;
                continue;
            }

            $record->source_path = $sourcePath;

            $record->kind = $this->nullableString($artifact['kind'] ?? null);
            $record->media_type = $this->nullableString($artifact['media_type'] ?? null);
            $record->extension = $this->nullableString($artifact['extension'] ?? null);
            $record->mime_type = $this->nullableString($artifact['mime_type'] ?? null);
            $record->source_size_bytes = $this->nullableInt($artifact['size_bytes'] ?? null);

            if ($record->exists && $record->isStored() && $this->storageFileExists($record)) {
                if ($record->isDirty()) {
                    $record->save();
                }
                $summary['skipped']++;
                continue;
            }

            $record->storage_status = 'pending';
            $record->storage_error = null;
            $record->save();

            try {
                $response = $this->herbascan->downloadResultFile($job->external_job_id, $sourcePath);
                $binary = $response->body();

                $target = $this->nullableString($record->storage_path)
                    ?? $this->buildStoragePath($job, $record, $sourcePath);
                Storage::disk($this->disk)->put($target, $binary);

                $record->update([
                    'storage_disk' => $this->disk,
                    'storage_path' => $target,
                    'stored_size_bytes' => strlen($binary),
                    'storage_status' => 'stored',
                    'storage_error' => null,
                ]);

                $summary['stored']++;
            } catch (\Throwable $e) {
                $record->update([
                    'storage_status' => 'failed',
                    'storage_error' => Str::limit($e->getMessage(), 1000, '...'),
                ]);

                Log::warning('DigitisationOutputArtifactService: failed to persist artifact', [
                    'job_id' => $job->external_job_id,
                    'source_path' => $sourcePath,
                    'error' => $e->getMessage(),
                ]);

                $summary['failed']++;
            }
        }

        return $summary;
    }

    /**
     * Store a JPEG this app made itself (a component crop rebuilt after a review edit), as the
     * artifact HerbaScan's file of that path stands for. Replaces the file if the path exists.
     */
    public function storeGenerated(ExtractJob $job, string $sourcePath, string $binary): ExtractJobArtifact
    {
        $record = ExtractJobArtifact::firstOrNew([
            'job_id' => $job->getKey(),
            'source_path_hash' => hash('sha256', $sourcePath),
        ]);
        $record->fill([
            'source_path' => $sourcePath,
            'media_type' => 'image',
            'extension' => 'jpg',
            'mime_type' => 'image/jpeg',
            'source_size_bytes' => strlen($binary),
        ]);
        $record->save();

        $target = $this->nullableString($record->storage_path)
            ?? $this->buildStoragePath($job, $record, $sourcePath);
        Storage::disk($this->disk)->put($target, $binary);

        $record->update([
            'storage_disk' => $this->disk,
            'storage_path' => $target,
            'stored_size_bytes' => strlen($binary),
            'storage_status' => 'stored',
            'storage_error' => null,
        ]);

        return $record;
    }

    /** Drop an artifact and its stored file. */
    public function forget(ExtractJobArtifact $artifact): void
    {
        if ($artifact->isStored()) {
            Storage::disk((string) $artifact->storage_disk)->delete((string) $artifact->storage_path);
        }
        $artifact->delete();
    }

    /**
     * @param  array<string, mixed>  $artifact
     */
    private function shouldPersistAsSegmentedImage(array $artifact): bool
    {
        $path = strtolower(trim((string) ($artifact['path'] ?? '')));
        if ($path === '') {
            return false;
        }

        // Accept any output image (segmentation crops, Overlays/, etc.) — the
        // "segmentation" naming here is legacy, not a real content filter.
        $mediaType = strtolower(trim((string) ($artifact['media_type'] ?? '')));
        if ($mediaType !== '') {
            return str_starts_with($mediaType, 'image');
        }

        $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        return in_array($ext, ['png', 'jpg', 'jpeg'], true);
    }

    private function buildStoragePath(ExtractJob $job, ExtractJobArtifact $artifact, string $sourcePath): string
    {
        $basename = basename($sourcePath);
        $nameWithoutExt = pathinfo($basename, PATHINFO_FILENAME);
        $extension = pathinfo($basename, PATHINFO_EXTENSION);

        $safeName = Str::slug($nameWithoutExt, '_');
        $safeName = $safeName !== '' ? $safeName : 'artifact';

        $suffix = $extension !== '' ? '.' . strtolower($extension) : '';

        return trim($this->basePrefix . '/' . $job->external_job_id . '/' . $artifact->artifact_id . '_' . $safeName . $suffix, '/');
    }

    private function storageFileExists(ExtractJobArtifact $artifact): bool
    {
        if (!$artifact->isStored()) {
            return false;
        }

        return Storage::disk((string) $artifact->storage_disk)->exists((string) $artifact->storage_path);
    }

    private function nullableString(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $trimmed = trim($value);
        return $trimmed === '' ? null : $trimmed;
    }

    private function nullableInt(mixed $value): ?int
    {
        return is_numeric($value) ? (int) $value : null;
    }
}
