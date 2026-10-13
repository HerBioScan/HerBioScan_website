<?php

namespace App\Services;

use App\Jobs\DispatchColourCorrectionJob;
use App\Jobs\DispatchImageQualityCheckJob;
use App\Models\ExtractJob;
use App\Models\PipelineSetting;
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
        ?int $userId = null,
    ): ExtractJob {
        $job = ExtractJob::create([
            'user_id'          => $userId,
            'external_job_id'  => (string) Str::uuid(),
            'job_name'         => $runName,
            'status'           => 'pending',
            'iqc_status'       => 'pending',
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
        $this->startPipeline($job, $this->storeFiles($job, $files));
    }

    /**
     * Store files and create their image rows without starting IQC, so a
     * large batch can arrive over several requests before the pipeline runs.
     *
     * @param  iterable<\Illuminate\Http\UploadedFile>  $files
     * @return array<int, \App\Models\ExtractJobImage>
     */
    public function storeFiles(ExtractJob $job, iterable $files): array
    {
        $images = [];

        foreach ($files as $file) {
            $originalFilename = $this->uploadStorage->sanitizeOriginalFilename($file->getClientOriginalName());
            $mimeType = $file->getMimeType();
            $fileSize = $file->getSize();

            $stored = $this->uploadStorage->storeUploadedFile($file, $job->external_job_id, (string) $job->job_name);
            $storedPath = $stored['stored_path'];

            [$width, $height] = @getimagesize($stored['absolute_path']) ?: [null, null];

            $images[] = $job->images()->create([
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

        return $images;
    }

    /**
     * @param  array<int, \App\Models\ExtractJobImage>  $images
     */
    public function startPipeline(ExtractJob $job, array $images): void
    {
        if (PipelineSetting::iqcEnabled()) {
            DispatchImageQualityCheckJob::dispatch($job->getKey())
                ->onQueue('iqc');

            $job->update([
                'iqc_status'     => 'queued',
                'iqc_started_at' => now(),
                'progress_step'  => 'quality_check_queued',
            ]);

            return;
        }

        $this->autoAcceptWithoutIqc($job, $images);
    }

    /**
     * IQC is disabled: mark every image as accepted (using the same
     * 'accept' decision value the real IQC callback writes -- see
     * digitisation.tsx's case-insensitive 'accept' check) and advance the
     * job the same way ImageQualityCheckStateService's success branch does,
     * then hand off to colour correction via the same seam it uses.
     *
     * @param  array<int, \App\Models\ExtractJobImage>  $images
     */
    private function autoAcceptWithoutIqc(ExtractJob $job, array $images): void
    {
        foreach ($images as $image) {
            $image->update([
                'iqc_status'               => 'completed',
                'iqc_decision'             => 'accept',
                'accepted_for_submission'  => true,
                'iqc_reasons'              => ['note' => 'IQC disabled by admin'],
            ]);
        }

        $job->update([
            'iqc_status'             => 'completed',
            'iqc_started_at'         => now(),
            'iqc_completed_at'       => now(),
            'accepted_images_count'  => count($images),
            'rejected_images_count'  => 0,
            'status'                 => 'accepted',
            'accepted_at'            => now(),
            'progress_step'          => 'quality_check_pass_waiting_submission',
        ]);

        $this->dispatchColourCorrection($job);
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
        if (!PipelineSetting::ccEnabled()) {
            $job->update(['cc_status' => 'skipped']);
            $job->images()->update(['cc_status' => 'skipped']);

            return;
        }

        DispatchColourCorrectionJob::dispatch($job->getKey())
            ->onQueue('cc');
    }
}
