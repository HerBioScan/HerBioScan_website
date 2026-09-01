<?php

namespace App\Services;

use App\Jobs\DispatchColourCorrectionJob;
use App\Jobs\DispatchImageQualityCheckJob;
use App\Models\ExtractJob;
use Illuminate\Support\Str;

class DigitisationIngestionService
{
    public function __construct(
        private readonly UploadStorageService $uploadStorage,
        private readonly DigitisationJobStateService $jobState,
    ) {
    }

    public function createJob(
        ?string $runName,
        array $configOverrides,
        string $defaultOcrEngine,
        ?int $userId = null,
    ): ExtractJob {
        $job = ExtractJob::create([
            'user_id'          => $userId,
            'external_job_id'  => (string) Str::uuid(),
            'job_name'         => $runName,
            'status'           => 'pending',
            'iqc_status'       => 'pending',
            'ocr_engine'       => $defaultOcrEngine,
            'progress_step'    => 'upload_received',
            'config_overrides' => $configOverrides ?: null,
        ]);

        $this->jobState->notifyUser($job);

        return $job;
    }

    /**
     * @param iterable<\Illuminate\Http\UploadedFile> $files
     */
    public function ingestFilesIntoJob(ExtractJob $job, iterable $files): void
    {
        foreach ($files as $file) {
            $originalFilename = $this->uploadStorage->sanitizeOriginalFilename($file->getClientOriginalName());
            $mimeType = $file->getMimeType();
            $fileSize = $file->getSize();

            $stored = $this->uploadStorage->storeUploadedFile($file, $job->external_job_id, (string) $job->job_name);
            $storedPath = $stored['stored_path'];

            [$width, $height] = @getimagesize($stored['absolute_path']) ?: [null, null];

            $job->images()->create([
                'original_filename'  => $originalFilename,
                'stored_path'        => $storedPath,
                'thumbnail_path'     => $stored['thumbnail_path'] ?? null,
                'mime_type'          => $mimeType,
                'file_size'          => $fileSize,
                'width'              => $width,
                'height'             => $height,
                'iqc_status'         => 'pending',
            ]);
        }

        DispatchImageQualityCheckJob::dispatch($job->getKey())
            ->onQueue('iqc');

        $job->update([
            'iqc_status'     => 'queued',
            'iqc_started_at' => now(),
            'progress_step'  => 'quality_check_queued',
        ]);
    }

    /**
     * Dispatch colour correction for a job. This is the single seam between
     * IQC and CC: today it's called from ImageQualityCheckStateService once
     * IQC accepts a job's images. If IQC is ever removed, this is the one
     * call site that moves (e.g. into ingestFilesIntoJob() above) -- the CC
     * job/service/controller themselves have no IQC dependency.
     */
    public function dispatchColourCorrection(ExtractJob $job): void
    {
        DispatchColourCorrectionJob::dispatch($job->getKey())
            ->onQueue('cc');
    }
}
