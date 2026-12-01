<?php

namespace App\Http\Controllers;

use App\Concerns\SignsS3Urls;
use App\Http\Requests\SubmitDigitisationJobRequest;
use App\Models\ExtractJob;
use App\Models\ExtractJobArtifact;
use App\Models\ExtractJobComponent;
use App\Models\PipelineSetting;
use App\Services\DigitisationIngestionService;
use App\Services\DigitisationJobStateService;
use App\Services\HerbariumSheetIngestionService;
use App\Services\HerbascanService;
use App\Services\OcrPipelineService;
use App\Services\UploadStorageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

class DigitisationController extends Controller
{
    use SignsS3Urls;

    // No callback received while actively submitted for this long → treat as stuck.
    private const STUCK_AFTER_MINUTES = 15;

    // SQL twin of jobStage() in resources/js/lib/workflow-progress.ts — keep in sync.
    // Order matters: failed, then OCR + measurement done (completed only when every accepted sheet
    // is saved to the catalogue and none still needs a segmentation review, else in review), then
    // pending start, else in progress.
    private const JOB_CATEGORIES = ['pending_start', 'in_progress', 'in_review', 'completed', 'failed'];

    public const JOB_CATEGORY_SQL = "CASE
        WHEN iqc_status = 'failed' OR ocr_status = 'failed' OR status = 'failed' THEN 'failed'
        WHEN ocr_status IN ('completed', 'skipped') AND status IN ('completed', 'skipped') THEN
            CASE
                WHEN EXISTS (SELECT 1 FROM extract_job_images i
                        WHERE i.job_id = extract_jobs.job_id AND i.accepted_for_submission = true)
                    AND NOT EXISTS (SELECT 1 FROM extract_job_images i
                        WHERE i.job_id = extract_jobs.job_id AND i.accepted_for_submission = true
                        AND NOT EXISTS (SELECT 1 FROM herbarium_sheets h WHERE h.source_image_id = i.image_id))
                    AND NOT EXISTS (SELECT 1 FROM extract_job_images i
                        WHERE i.job_id = extract_jobs.job_id
                        AND i.review_status IN ('pending', 'needs_resegment', 'resegmenting'))
                THEN 'completed'
                ELSE 'in_review'
            END
        WHEN iqc_status = 'completed' AND (ocr_status IS NULL OR ocr_status = 'pending')
            AND (progress_step IS NULL OR progress_step NOT LIKE '%submitted%') THEN 'pending_start'
        ELSE 'in_progress'
    END";

    public function __construct(
        private readonly UploadStorageService $uploadStorage,
        private readonly HerbascanService $herbascan,
        private readonly OcrPipelineService $ocr,
        private readonly DigitisationJobStateService $stateService,
        private readonly DigitisationIngestionService $ingestion,
        private readonly HerbariumSheetIngestionService $herbariumSheets,
    ) {
    }

    /**
     * Show the digitisation dashboard with the current user's job history.
     */
    public function index(): Response
    {
        $jobs = ExtractJob::visibleTo(auth()->user())->orderByDesc('created_at')
            ->paginate(15)
            ->through(fn($job) => [
                'id'                  => $job->getKey(),
                'job_id'              => $job->external_job_id,
                'run_name'            => $job->job_name,
                'status'              => $job->status,
                'iqc_status'          => $job->iqc_status,
                'progress_step'       => $job->progress_step,
                'error_message'       => $job->error_message,
                'result_files'        => $job->result_files,
                'accepted_images_count' => $job->accepted_images_count,
                'rejected_images_count' => $job->rejected_images_count,
                'created_at'          => $job->created_at->toIso8601String(),
                'completed_at'        => $job->completed_at?->toIso8601String(),
                'failed_at'           => $job->failed_at?->toIso8601String(),
                'has_imported_results' => $job->hasPublishedSheets(),
            ]);

        return Inertia::render('user/digitisation', [
            'jobs'    => $jobs,
            'pipelineSettings' => [
                'iqc_enabled' => PipelineSetting::iqcEnabled(),
                'cc_enabled' => PipelineSetting::ccEnabled(),
                'ocr_enabled' => PipelineSetting::ocrEnabled(),
                'herbascan_enabled' => PipelineSetting::herbascanEnabled(),
            ],
            'isAdmin' => false,
            'userId'  => 0,
        ]);
    }

    /**
     * Return recent digitisation jobs for the Job page cards.
     */
    public function jobsSummary(Request $request): JsonResponse
    {
        $perPage = (int) $request->integer('per_page', 12);
        $perPage = min(max($perPage, 1), 200);

        // Jobs that have left the upload stage and belong on the Jobs page.
        $visible = function ($query) {
            $query->where(function ($query) {
                $query->whereNotNull('ocr_progress_step')
                    ->orWhere(function ($statusQuery) {
                        $statusQuery->whereNotNull('ocr_status')
                            ->where('ocr_status', '!=', 'pending');
                    })
                    ->orWhere('progress_step', 'like', '%submitted%')
                    ->orWhere('iqc_status', '!=', 'pending');
            });
        };

        // Per-category totals for the filter pills, independent of the active
        // filter and page size (otherwise old failed jobs vanish behind 24
        // newer completed ones).
        $counts = array_merge(
            ['pending_start' => 0, 'in_progress' => 0, 'in_review' => 0, 'completed' => 0, 'failed' => 0],
            ExtractJob::query()->visibleTo(auth()->user())
                ->tap($visible)
                ->selectRaw(self::JOB_CATEGORY_SQL.' as category, count(*) as total')
                ->groupBy('category')
                ->pluck('total', 'category')
                ->map(fn($total) => (int) $total)
                ->all()
        );
        $counts['all'] = array_sum($counts);

        $filter = (string) $request->query('filter', 'all');

        $jobs = ExtractJob::visibleTo(auth()->user())->with([
            'images' => fn($query) => $query
                ->select(['image_id', 'job_id', 'accepted_for_submission', 'manual_rotation', 'thumbnail_path'])
                ->orderBy('image_id'),
        ])
            ->withCount(['images as segmentation_unreviewed_count' => fn($query) => $query
                ->whereIn('review_status', ExtractJob::UNREVIEWED_STATUSES)])
            ->withCount(['images as saved_sheets_count' => fn($query) => $query
                ->where('accepted_for_submission', true)
                ->whereHas('herbariumSheet')])
            ->tap($visible)
            ->when(
                in_array($filter, self::JOB_CATEGORIES, true),
                fn($query) => $query->whereRaw('('.self::JOB_CATEGORY_SQL.') = ?', [$filter])
            )
            // Newest first; the page groups into sections itself. (The old
            // completed-first SQL ordering pushed in-progress/failed jobs off page 1.)
            ->orderByDesc('created_at')
            ->orderByDesc('job_id')
            ->paginate($perPage);

        $items = $jobs->getCollection()->map(function (ExtractJob $job) use ($request) {
            $previewImage = $job->images->firstWhere('accepted_for_submission', true)
                ?? $job->images->first();

            // The thumbnail already has EXIF applied, so only the user's rotation is added on top.
            $previewRotation = $previewImage
                ? ($previewImage->effectiveRotation() % 360 + 360) % 360
                : 0;

            $herbascanStatus = strtolower((string) ($job->status ?? 'pending'));
            $ocrStatus = strtolower((string) ($job->ocr_status ?? 'pending'));
            $herbascanTerminal = in_array($herbascanStatus, ['completed', 'failed', 'skipped'], true);
            $ocrTerminal = in_array($ocrStatus, ['completed', 'failed', 'skipped'], true);

            // A job is "pending review" when IQC is done but the batch has not
            // yet been submitted to OCR/Herbascan (no ocr_status set yet).
            $isPendingReview = in_array($job->iqc_status, ['completed'], true)
                && ($job->ocr_status === null || $job->ocr_status === 'pending')
                && !str_contains((string) $job->progress_step, 'submitted');

            return [
                'job_id' => $job->external_job_id,
                'run_name' => $job->job_name,
                'iqc_status' => $job->iqc_status ?? 'pending',
                'ocr_status' => $job->ocr_status ?? 'pending',
                'ocr_progress_step' => $job->ocr_progress_step,
                'ocr_error_message' => $job->ocr_error_message,
                'herbascan_status' => $job->status ?? 'pending',
                'herbascan_progress_step' => $job->progress_step,
                'error_message' => $job->error_message,
                'uploaded_images_count' => $job->images->count(),
                'accepted_images_count' => (int) ($job->accepted_images_count ?? 0),
                'rejected_images_count' => (int) ($job->rejected_images_count ?? 0),
                'cc_status' => $job->cc_status,
                'corrected_images_count' => (int) ($job->corrected_images_count ?? 0),
                'skipped_images_count' => (int) ($job->skipped_images_count ?? 0),
                'failed_images_count' => (int) ($job->failed_images_count ?? 0),
                'created_at' => $job->created_at?->toIso8601String(),
                'updated_at' => $job->updated_at?->toIso8601String(),
                'is_active' => !($herbascanTerminal && $ocrTerminal),
                'is_stuck' => $this->isJobStuck($job),
                // Sheets whose segmentation nobody has looked at yet. Not the same thing as
                // pending_review below, which is the pre-submission quality-check state.
                'segmentation_unreviewed_count' => (int) ($job->segmentation_unreviewed_count ?? 0),
                'segmentation_review_url' => $this->segmentationReviewUrl($job, $request),
                // Accepted sheets whose metadata is saved to the catalogue (accepted_images_count is the total).
                'saved_sheets_count' => (int) ($job->saved_sheets_count ?? 0),
                'pending_review' => $isPendingReview,
                'has_imported_results' => $job->hasPublishedSheets(),
                'preview_url' => $previewImage
                    ? ($previewImage->thumbnail_path
                        ? $this->signedUrl($previewImage->thumbnail_path)
                        : route('digitisation.jobs.images.preview', [
                            'externalJobId' => $job->external_job_id,
                            'imageId' => $previewImage->image_id,
                        ]))
                    : null,
                'preview_rotation' => $previewRotation,
            ];
        })->values();

        return response()->json([
            'data' => $items,
            'meta' => [
                'current_page' => $jobs->currentPage(),
                'last_page' => $jobs->lastPage(),
                'per_page' => $jobs->perPage(),
                'total' => $jobs->total(),
            ],
            'counts' => $counts,
        ]);
    }

    /**
     * Receive a validated job submission, forward it to the microservice,
     * and persist the initial job record.
     */
    public function store(SubmitDigitisationJobRequest $request): RedirectResponse|JsonResponse
    {
        $userId = $request->user()?->getKey();

        if ($request->filled('job_id')) {
            // Later chunk of a batch: append to the job, but only while the
            // pipeline hasn't started and only to the caller's own job.
            $job = ExtractJob::where('external_job_id', $request->input('job_id'))
                ->where('user_id', $userId)
                ->where('iqc_status', 'pending')
                ->firstOrFail();
        } else {
            // Create the local record immediately so we can track IQC and downstream states.
            $job = $this->ingestion->createJob(
                $request->input('run_name'),
                $request->sanitizedConfigOverrides(),
                $userId,
            );
        }

        try {
            $this->ingestion->storeFiles($job, $request->file('files'));

            // finalize defaults to true so a plain single POST behaves as before.
            if ($request->boolean('finalize', true)) {
                $this->ingestion->startPipeline($job, $job->images()->get()->all());
            }
        } catch (Throwable $e) {
            $job->update([
                'status'        => 'failed',
                'iqc_status'    => 'failed',
                'success'       => 'FAILED',
                'error_message' => $e->getMessage(),
                'iqc_failed_at' => now(),
                'failed_at'     => now(),
            ]);

            $message = 'Upload processing failed: ' . $e->getMessage();

            if ($request->expectsJson()) {
                return response()->json([
                    'message' => $message,
                ], 422);
            }

            return redirect()->route('digitisation')
                ->with('error', $message);
        }

        if ($request->expectsJson()) {
            return response()->json([
                'message' => __("Upload received for ':name'. Quality check is in progress.", ['name' => $job->job_name]),
                'job_id' => $job->external_job_id,
            ]);
        }

        return redirect()->route('digitisation')
            ->with('success', __("Upload received for ':name'. Quality check is in progress.", ['name' => $job->job_name]));
    }

    /**
     * Return a compact IQC status payload for polling from the upload page.
     */
    public function status(string $externalJobId, Request $request): JsonResponse
    {
        $job = ExtractJob::visibleTo(auth()->user())->with(['images' => fn($query) => $query->orderBy('image_id')])
            ->where('external_job_id', $externalJobId)
            ->first();

        if (!$job) {
            return response()->json([
                'message' => __('Digitisation job not found.'),
            ], 404);
        }

        return response()->json([
            'job_id' => $job->external_job_id,
            'status' => $job->status,
            'herbascan_status' => $job->status,
            'pipeline_settings' => [
                'iqc_enabled' => PipelineSetting::iqcEnabled(),
                'cc_enabled' => PipelineSetting::ccEnabled(),
                'ocr_enabled' => PipelineSetting::ocrEnabled(),
                'herbascan_enabled' => PipelineSetting::herbascanEnabled(),
            ],
            'iqc_status' => $job->iqc_status,
            'ocr_status' => $job->ocr_status,
            'ocr_progress_step' => $job->ocr_progress_step,
            'ocr_error_message' => $job->ocr_error_message,
            'progress_step' => $job->progress_step,
            'herbascan_progress_step' => $job->progress_step,
            'accepted_images_count' => $job->accepted_images_count ?? 0,
            'rejected_images_count' => $job->rejected_images_count ?? 0,
            'uploaded_images_count' => $job->images->count(),
            'error_message' => $job->error_message,
            'cc_status' => $job->cc_status,
            'corrected_images_count' => $job->corrected_images_count ?? 0,
            'skipped_images_count' => $job->skipped_images_count ?? 0,
            'failed_images_count' => $job->failed_images_count ?? 0,
            'has_imported_results' => $job->hasPublishedSheets(),
            'segmentation_unreviewed_count' => $job->unreviewedSheetCount(),
            'images' => $job->images->map(fn($image) => [
                'image_id' => $image->image_id,
                'original_filename' => $image->original_filename,
                'stored_path' => $image->stored_path,
                'iqc_status' => $image->iqc_status,
                'iqc_decision' => $image->iqc_decision,
                'accepted_for_submission' => (bool) $image->accepted_for_submission,
                'iqc_reasons' => $image->iqc_reasons ?? [],
                'iqc_metrics' => $image->iqc_metrics,
                'exif_orientation' => $image->exif_orientation,
                'normalized_rotation' => $image->normalized_rotation,
                'manual_rotation' => $image->manual_rotation,
                'user_override_decision' => $image->user_override_decision,
                'effective_rotation' => $image->effectiveRotation(),
                'cc_status' => $image->cc_status,
                'cc_decision' => $image->cc_decision,
                'cc_reasons' => $image->cc_reasons ?? [],
                'corrected_path' => $image->corrected_path,
            ])->values(),
        ]);
    }

    /**
     * Submit only accepted IQC images to downstream services as one batch.
     */
    /**
     * A job is "stuck" when it was submitted to OCR or HerbaScan but neither
     * service has reported a terminal status, and nothing has updated the row
     * in a while — e.g. the microservice process died without ever posting a
     * failure callback (see HerbaScan OOM-kill: dies silently, mid-batch).
     */
    private function isJobStuck(ExtractJob $job): bool
    {
        return $this->isOcrStuck($job) || $this->isHerbascanStuck($job);
    }

    private function isOcrStuck(ExtractJob $job): bool
    {
        if (!in_array($job->ocr_status, ['queued', 'running'], true)) {
            return false;
        }

        return $job->updated_at !== null
            && $job->updated_at->lt(now()->subMinutes(self::STUCK_AFTER_MINUTES));
    }

    private function isHerbascanStuck(ExtractJob $job): bool
    {
        if (!in_array($job->status, ['accepted', 'running'], true)) {
            return false;
        }

        return $job->updated_at !== null
            && $job->updated_at->lt(now()->subMinutes(self::STUCK_AFTER_MINUTES));
    }

    /**
     * Discard a job that finished IQC but was never submitted to OCR/HerbaScan.
     * Image, artifact and measurement rows go with it via ON DELETE CASCADE;
     * stored files are cleaned up best-effort.
     */
    public function destroyPendingReview(string $externalJobId): JsonResponse
    {
        $job = ExtractJob::visibleTo(auth()->user())->where('external_job_id', $externalJobId)->first();

        if (!$job) {
            return response()->json(['message' => __('Digitisation job not found.')], 404);
        }

        $isPendingReview = $job->iqc_status === 'completed'
            && in_array($job->ocr_status, [null, 'pending'], true)
            && !str_contains((string) $job->progress_step, 'submitted');

        if (!$isPendingReview) {
            return response()->json(['message' => __('Only jobs pending review can be removed.')], 422);
        }

        $images = $job->images()->get(['stored_path', 'upright_path', 'thumbnail_path', 'corrected_path']);

        $job->delete();

        foreach ($images as $image) {
            try {
                $remote = array_filter([$image->thumbnail_path, $image->corrected_path]);
                if ($remote !== []) {
                    Storage::disk('s3')->delete($remote);
                }
                if ($image->stored_path) {
                    File::delete($this->uploadStorage->absolutePath($image->stored_path));
                }
                if ($image->upright_path) {
                    File::delete($this->uploadStorage->absolutePath($image->upright_path));
                }
            } catch (Throwable $e) {
                Log::warning('destroyPendingReview: file cleanup failed', [
                    'job_id' => $externalJobId,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        return response()->json(['message' => __('Job removed.')]);
    }

    /**
     * Reset a failed job's OCR/HerbaScan state and resubmit its already-accepted
     * images. Reuses submitAcceptedBatch — the images and IQC decisions are
     * untouched, only the downstream processing state is cleared.
     */
    public function retryFailedJob(string $externalJobId, Request $request): JsonResponse
    {
        $job = ExtractJob::visibleTo(auth()->user())->where('external_job_id', $externalJobId)->first();

        if (!$job) {
            return response()->json([
                'message' => __('Digitisation job not found.'),
            ], 404);
        }

        $retryOcr = $job->ocr_status === 'failed' || $this->isOcrStuck($job);
        $retryHerbascan = $job->status === 'failed' || $this->isHerbascanStuck($job);

        if (!$retryOcr && !$retryHerbascan) {
            return response()->json([
                'message' => __('Only failed or stuck jobs can be retried.'),
            ], 422);
        }

        // progress_step is the shared "batch submitted" marker checked by
        // submitAcceptedBatch's already-submitted guard — always clear it so a
        // partial retry (only one side failed) isn't blocked by the side that
        // already succeeded. It's rewritten before this request returns.
        $updates = ['progress_step' => null];

        if ($retryOcr) {
            $updates += [
                'ocr_status' => null,
                'ocr_progress_step' => null,
                'ocr_error_message' => null,
                'ocr_started_at' => null,
                'ocr_completed_at' => null,
                'ocr_failed_at' => null,
            ];
        }

        if ($retryHerbascan) {
            $updates += [
                'status' => 'pending',
                'error_message' => null,
                'success' => null,
                'accepted_at' => null,
                'started_at' => null,
                'completed_at' => null,
                'failed_at' => null,
            ];
        }

        if ($retryHerbascan) {
            // The HerbaScan stage restarts, so its new run supersedes any earlier components.
            $job->resetSegmentationComponents();
        }

        $job->update($updates);

        return $this->submitAcceptedBatch($externalJobId, $request, $retryOcr, $retryHerbascan);
    }

    public function submitAcceptedBatch(
        string $externalJobId,
        Request $request,
        bool $submitOcr = true,
        bool $submitHerbascan = true,
    ): JsonResponse {
        set_time_limit(300);

        // Lets a caller (e.g. manual testing when HerbaScan isn't available
        // locally) opt out of one leg of the dual submission via the request
        // body, without changing default behaviour for the normal UI submit.
        $ocrRequested = $submitOcr && $request->boolean('submit_ocr', true);
        $herbascanRequested = $submitHerbascan && $request->boolean('submit_herbascan', true);

        $job = ExtractJob::visibleTo(auth()->user())->with('images')
            ->where('external_job_id', $externalJobId)
            ->first();

        if (!$job) {
            return response()->json([
                'message' => __('Digitisation job not found.'),
            ], 404);
        }

        if ($job->iqc_status !== 'completed') {
            return response()->json([
                'message' => __('Quality check is not completed yet.'),
            ], 422);
        }

        if (str_contains((string) $job->progress_step, 'submitted')) {
            return response()->json([
                'message' => __('This batch has already been submitted.'),
            ], 200);
        }

        $warnings = [];

        $acceptedImages = $job->images
            ->filter(fn($image) => $image->effectivelyAccepted())
            ->each(function ($image) use (&$warnings) {
                // Bake EXIF + the user's rotation into a copy, once. If that fails the original goes out
                // unrotated; upright_path is left as it was so an earlier copy HerbaScan relies on survives.
                try {
                    $uprightPath = $this->uploadStorage->writeUprightCopy($image);
                    if ($uprightPath !== null && $uprightPath !== $image->upright_path) {
                        $image->update(['upright_path' => $uprightPath]);
                    }
                } catch (Throwable $e) {
                    Log::warning('submitAcceptedBatch: rotation could not be applied', [
                        'image_id' => $image->image_id,
                        'error' => $e->getMessage(),
                    ]);
                    $warnings[] = "Rotation could not be applied to {$image->original_filename}: {$e->getMessage()}";
                }
            })
            ->map(fn($image) => array_filter([
                'image_id' => $image->image_id,
                // stored_path stays the key the OCR callback matches on; file_path is what is read and sent.
                'stored_path' => $image->stored_path,
                'file_path' => $image->analysedPath(),
                'original_filename' => $image->original_filename,
                // Colour correction's output is for display/the herbarium record
                // only - OCR and HerbaScan read the original upload or its
                // upright copy, never the corrected copy.
            ], fn($value) => $value !== null))
            ->filter(fn(array $image) => $this->uploadStorage->exists($image['file_path']))
            ->values()
            ->all();

        if ($acceptedImages === []) {
            return response()->json([
                'message' => __('No accepted images are available for submission.'),
            ], 422);
        }

        $rejectedNames = $job->images
            ->filter(fn($image) => !$image->effectivelyAccepted())
            ->pluck('original_filename')
            ->filter(fn($name) => is_string($name) && $name !== '')
            ->values()
            ->all();

        $runName = trim((string) $request->input('run_name', ''));
        if ($runName !== '') {
            $job->update(['job_name' => $runName]);
        }

        // OCR and HerbaScan run inline (no queue), so a downed/disabled service
        // must never fail the whole request -- each leg is independent, and a
        // problem with one is reported as a non-blocking warning rather than
        // rejecting a submission the other leg may have already accepted.
        $callbackBaseUrl = $this->resolveOcrCallbackBaseUrl($request);

        $ocrEnabled = PipelineSetting::ocrEnabled();
        $herbascanEnabled = PipelineSetting::herbascanEnabled();

        $ocrSubmitted = false;
        if ($ocrRequested && !$ocrEnabled) {
            $job->update([
                'ocr_status' => 'skipped',
                'ocr_progress_step' => null,
                'ocr_error_message' => null,
            ]);
        } elseif ($ocrRequested) {
            try {
                $this->ocr->submitStoredImages(
                    $job->external_job_id,
                    $acceptedImages,
                    $callbackBaseUrl,
                );

                $job->update([
                    'ocr_status' => 'queued',
                    'ocr_progress_step' => 'ocr_queued',
                    'ocr_error_message' => null,
                    'ocr_started_at' => $job->ocr_started_at ?? now(),
                ]);

                $ocrSubmitted = true;
            } catch (Throwable $e) {
                $warnings[] = 'OCR submission failed: ' . $e->getMessage();

                $job->update([
                    'ocr_status' => 'failed',
                    'ocr_progress_step' => 'ocr_submission_failed',
                    'ocr_error_message' => $e->getMessage(),
                    'ocr_failed_at' => now(),
                ]);
            }
        }

        $herbascanSubmitted = false;
        if ($herbascanRequested && !$herbascanEnabled) {
            if (!$job->isTerminal()) {
                $job->update(['status' => 'skipped']);
            }
        } elseif ($herbascanRequested) {
            try {
                $this->herbascan->submitStoredImages(
                    $job->external_job_id,
                    $job->job_name ?? 'Digitisation Run',
                    $acceptedImages,
                    $job->config_overrides ?? []
                );

                // HerbaScan's 202 response is synchronous and is never echoed back as a
                // callback — its first callback is always "running". Transition to
                // "accepted" here so that callback lands on a legal accepted->running move.
                $this->stateService->transition($job, 'accepted');

                $herbascanSubmitted = true;
            } catch (Throwable $e) {
                $warnings[] = 'HerbaScan submission failed: ' . $e->getMessage();
            }
        }

        $job->update([
            'progress_step' => $rejectedNames !== []
                ? 'quality_check_partial_pass_dual_submitted'
                : 'quality_check_pass_dual_submitted',
        ]);

        $submittedTo = implode(' and ', array_filter([
            $ocrSubmitted ? 'OCR' : null,
            $herbascanSubmitted ? 'HerbaScan' : null,
        ]));

        $message = $submittedTo !== ''
            ? "Accepted images submitted to {$submittedTo}."
            : 'No downstream services are currently available for this submission.';

        return response()->json([
            'message' => $message,
            'submitted_images_count' => count($acceptedImages),
            'rejected_images' => $rejectedNames,
            'warnings' => $warnings,
        ]);
    }

    /**
     * Return OCR-specific result payload for the digitisation1 page.
     */
    public function ocrResults(string $externalJobId): JsonResponse
    {
        $job = ExtractJob::visibleTo(auth()->user())->with([
            'images' => fn($query) => $query->orderBy('image_id'),
            'images.herbariumSheet',
        ])
            ->where('external_job_id', $externalJobId)
            ->first();

        if (!$job) {
            return response()->json([
                'message' => __('Digitisation job not found.'),
            ], 404);
        }

        $images = $job->images
            ->filter(fn($image) => $image->effectivelyAccepted())
            ->map(fn($image) => [
                'image_id' => $image->image_id,
                'original_filename' => $image->original_filename,
                'stored_path' => $image->stored_path,
                'preview_url' => $image->thumbnail_path
                    ? $this->signedUrl($image->thumbnail_path)
                    : route('digitisation.jobs.images.preview', [
                        'externalJobId' => $job->external_job_id,
                        'imageId' => $image->image_id,
                    ]),
                'full_url' => route('digitisation.jobs.images.preview', [
                    'externalJobId' => $job->external_job_id,
                    'imageId' => $image->image_id,
                ]),
                'cc_status' => $image->cc_status,
                'cc_decision' => $image->cc_decision,
                // A presigned SeaweedFS URL lets the browser fetch this directly
                // instead of proxying every byte through this PHP process (the
                // old corrected-preview route), and signedUrl()'s short cache
                // keeps the URL - and so the browser's HTTP cache - stable
                // across reloads of the compare dialog.
                'corrected_preview_url' => $image->cc_decision === 'corrected' && is_string($image->corrected_path) && $image->corrected_path !== ''
                    ? $this->signedUrl($image->corrected_path)
                    : null,
                'ocr_status' => $image->ocr_status ?? 'pending',
                // ocr_text is the raw string produced by GLM-OCR before the multistage classifier runs.
                // It is stored separately from ocr_llm_verified so it survives partial-parse failures.
                'ocr_text' => $image->ocr_text,
                'llm_verified' => $image->ocr_llm_verified ?? [],
                'editable_details' => $this->extractEditableDetails(is_array($image->ocr_llm_verified) ? $image->ocr_llm_verified : []),
                'exif_orientation' => $image->exif_orientation,
                'normalized_rotation' => $image->normalized_rotation,
                'manual_rotation' => $image->manual_rotation,
                'effective_rotation' => $image->effectiveRotation(),
                'herbarium_sheet_id' => $image->herbariumSheet?->sheet_id,
            ])
            ->values();

        return response()->json([
            'job_id' => $job->external_job_id,
            'status' => $job->status,
            'iqc_status' => $job->iqc_status ?? 'pending',
            'ocr_status' => $job->ocr_status ?? 'pending',
            'ocr_progress_step' => $job->ocr_progress_step,
            'ocr_error_message' => $job->ocr_error_message,
            'ocr_started_at' => $job->ocr_started_at?->toIso8601String(),
            'ocr_completed_at' => $job->ocr_completed_at?->toIso8601String(),
            'ocr_failed_at' => $job->ocr_failed_at?->toIso8601String(),
            'herbascan_status' => $job->status ?? 'pending',
            'herbascan_progress_step' => $job->progress_step,
            'uploaded_images_count' => $job->images->count(),
            'accepted_images_count' => (int) ($job->accepted_images_count ?? 0),
            'rejected_images_count' => (int) ($job->rejected_images_count ?? 0),
            'herbascan_started_at' => $job->started_at?->toIso8601String(),
            'herbascan_completed_at' => $job->completed_at?->toIso8601String(),
            'herbascan_failed_at' => $job->failed_at?->toIso8601String(),
            'has_imported_results' => $job->hasPublishedSheets(),
            'segmentation_unreviewed_count' => $job->unreviewedSheetCount(),
            'images' => $images,
        ]);
    }

    /** Link to the segmentation review page, only for someone allowed to open it (owner or admin). */
    private function segmentationReviewUrl(ExtractJob $job, Request $request): ?string
    {
        return $job->isViewableBy($request->user())
            ? route('segmentation.review', ['externalJobId' => $job->external_job_id])
            : null;
    }

    /**
     * Return persisted outputs (measurements + segmented artifacts) for display.
     */
    public function outputs(string $externalJobId, Request $request): JsonResponse
    {
        $job = ExtractJob::visibleTo(auth()->user())->with(['measurements', 'artifacts' => fn($query) => $query->orderBy('artifact_id')])
            ->where('external_job_id', $externalJobId)
            ->first();

        if (!$job) {
            return response()->json([
                'message' => __('Digitisation job not found.'),
            ], 404);
        }

        $resultsData = [];
        if (is_array($job->callback_payload ?? null) && is_array($job->callback_payload['results_data'] ?? null)) {
            $resultsData = array_values(
                array_filter($job->callback_payload['results_data'], fn($entry) => is_array($entry))
            );
        }

        $reviewSheets = $job->images()
            ->whereNotNull('review_status')
            ->selectRaw('review_status, count(*) as total')
            ->groupBy('review_status')
            ->pluck('total', 'review_status');

        // Segmentation review state, derived rather than stored twice: a measurement row is
        // joined to its component by leaf_name (== component_name within one job).
        $componentStatusByLeaf = ExtractJobComponent::query()
            ->whereIn('image_id', $job->images()->select('image_id'))
            ->whereNotNull('leaf_name')
            ->pluck('status', 'leaf_name');

        // Rows appended by a re-segment come after everything callback_payload knows about, so they
        // take their sheet from the component they belong to.
        $sheetByLeaf = ExtractJobComponent::query()
            ->join('extract_job_images as eji', 'eji.image_id', '=', 'extract_job_components.image_id')
            ->where('eji.job_id', $job->job_id)
            ->whereNotNull('extract_job_components.leaf_name')
            ->pluck('eji.original_filename', 'extract_job_components.leaf_name');

        // Leaf components (those with a leaf_name) carry the detector class and box that the
        // measurement rows and the Segmentation/Leaves crops are matched against below.
        $leafComponents = ExtractJobComponent::query()
            ->whereIn('image_id', $job->images()->select('image_id'))
            ->whereNotNull('leaf_name')
            ->get(['leaf_name', 'class_name', 'bbox_xyxy']);
        $classByLeaf = $leafComponents->pluck('class_name', 'leaf_name');

        $measurements = $job->measurements
            ->sortBy('measurement_id')
            ->values()
            ->map(function ($m, int $index) use ($resultsData, $componentStatusByLeaf, $sheetByLeaf, $classByLeaf) {
                $sourceFilename = null;
                $sourceRow = $resultsData[$index] ?? null;
                if (is_array($sourceRow)) {
                    $sourceFilename = $this->resolveMeasurementSourceFilename($sourceRow);
                }
                $sourceFilename ??= $sheetByLeaf[$m->component_name] ?? null;

                return [
                    'measurement_id' => $m->measurement_id,
                    'component_name' => $m->component_name,
                    'component_type' => $m->component_type ?? ($classByLeaf[$m->component_name] ?? null),
                    'perimeter' => $m->perimeter,
                    'area' => $m->area,
                    'bbox_min_long_side' => $m->bbox_min_long_side,
                    'bbox_min_short_side' => $m->bbox_min_short_side,
                    'units' => $m->units,
                    'conversion_factor' => $m->conversion_factor,
                    'aspect_ratio' => $m->aspect_ratio,
                    'source_filename' => $sourceFilename,
                    // pending | confirmed | edited | deleted; null when this row has no component.
                    'review_status' => $componentStatusByLeaf[$m->component_name] ?? null,
                ];
            })
            // Hide rows of components deleted in review. Done after the map above because
            // source_filename pairs each row with callback_payload by its position.
            ->reject(fn (array $row) => $row['review_status'] === 'deleted')
            ->values();

        // Class lookup for crops whose filename predates the class label:
        // Crops/Plant/<stem>__cls<id>_<bbox>.jpg shares stem + bbox with the
        // Segmentation crop, and the id maps to HerbaScan's PLANT_CLASSES.
        $plantCropClassByKey = [];
        foreach ($job->artifacts as $artifact) {
            $name = basename(str_replace('\\', '/', (string) $artifact->source_path));
            if (str_contains(strtolower(str_replace('\\', '/', (string) $artifact->source_path)), 'crops/plant')
                && preg_match('/^(.+?)__cls(\d+)_(\d+-\d+-\d+-\d+)\.[^.]+$/', $name, $m)
            ) {
                $plantCropClassByKey[$m[1] . '|' . $m[3]] = self::PLANT_CLASSES[(int) $m[2]] ?? null;
            }
        }

        $leafCrops = $this->matchLeafCrops($job->artifacts, $leafComponents);

        $mapArtifact = fn($artifact) => [
            'component_name' => $leafCrops[$artifact->artifact_id]['component_name'] ?? null,
            'component_class' => $this->resolveComponentClass($artifact, $plantCropClassByKey)
                ?? $leafCrops[$artifact->artifact_id]['component_class'] ?? null,
            'artifact_id' => $artifact->artifact_id,
            'source_path' => $artifact->source_path,
            'kind' => $artifact->kind,
            'media_type' => $artifact->media_type,
            'mime_type' => $artifact->mime_type,
            'size_bytes' => $artifact->stored_size_bytes ?? $artifact->source_size_bytes,
            'storage_status' => $artifact->storage_status,
            'preview_url' => $artifact->isStored()
                ? route('digitisation.jobs.artifacts.preview', [
                    'externalJobId' => $job->external_job_id,
                    'artifactId' => $artifact->artifact_id,
                ])
                : null,
        ];

        $segmentationArtifacts = $job->artifacts
            ->filter(fn($artifact) => $this->isSegmentedArtifact($artifact, 'segmentation/leaves'))
            // Extra masks inside a detector box that Herbascan never measured are hidden, so the
            // leaves shown match the measurement rows. Crops with no component data stay visible.
            ->reject(fn($artifact) => isset($leafCrops[$artifact->artifact_id]) && ($leafCrops[$artifact->artifact_id]['component_name'] ?? null) === null)
            ->map($mapArtifact)
            ->values();

        $plantComponentArtifacts = $job->artifacts
            ->filter(fn($artifact) => $this->isSegmentedArtifact($artifact, 'segmentation/plantcomponents'))
            ->map($mapArtifact)
            ->values();

        return response()->json([
            'job_id' => $job->external_job_id,
            'herbascan_status' => $job->status,
            'results_imported_at' => $job->results_imported_at?->toIso8601String(),
            'segmentation_review' => [
                'sheets_total' => (int) $reviewSheets->sum(),
                // Sheets with box changes waiting or running are not confirmed either.
                'sheets_unreviewed' => (int) collect(['pending', 'needs_resegment', 'resegmenting'])->sum(fn ($status) => $reviewSheets[$status] ?? 0),
                'url' => $this->segmentationReviewUrl($job, $request),
            ],
            'measurements' => $measurements,
            'segmentation_artifacts' => $segmentationArtifacts,
            'plant_component_artifacts' => $plantComponentArtifacts,
        ]);
    }

    /**
     * Stream a persisted segmented output image from Laravel-managed storage.
     */
    public function artifactPreview(string $externalJobId, int $artifactId): StreamedResponse|JsonResponse
    {
        $job = ExtractJob::visibleTo(auth()->user())->where('external_job_id', $externalJobId)->first();

        if (!$job) {
            return response()->json([
                'message' => __('Digitisation job not found.'),
            ], 404);
        }

        $artifact = $job->artifacts()->where('artifact_id', $artifactId)->first();
        if (!$artifact || !$artifact->isStored()) {
            return response()->json([
                'message' => __('Segmented artefact not available.'),
            ], 404);
        }

        $disk = Storage::disk((string) $artifact->storage_disk);
        $path = (string) $artifact->storage_path;

        if (!$disk->exists($path)) {
            return response()->json([
                'message' => __('Segmented artefact file is missing on disk.'),
            ], 404);
        }

        $stream = $disk->readStream($path);
        if (!is_resource($stream)) {
            return response()->json([
                'message' => __('Failed to read segmented artefact file.'),
            ], 500);
        }

        $mimeType = is_string($artifact->mime_type) && $artifact->mime_type !== ''
            ? $artifact->mime_type
            : 'application/octet-stream';

        return response()->stream(function () use ($stream) {
            fpassthru($stream);
            fclose($stream);
        }, 200, [
            'Content-Type' => $mimeType,
            'Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0',
        ]);
    }

    public function imagePreview(string $externalJobId, int $imageId): BinaryFileResponse|JsonResponse
    {
        $job = ExtractJob::visibleTo(auth()->user())->where('external_job_id', $externalJobId)->first();

        if (!$job) {
            return response()->json([
                'message' => __('Digitisation job not found.'),
            ], 404);
        }

        $image = $job->images()->where('image_id', $imageId)->first();
        if (!$image) {
            return response()->json([
                'message' => __('Image not found for this job.'),
            ], 404);
        }

        if (!is_string($image->stored_path) || $image->stored_path === '') {
            return response()->json([
                'message' => __('Image path is not available.'),
            ], 422);
        }

        $absolutePath = $this->uploadStorage->absolutePath($image->stored_path);
        if (!file_exists($absolutePath)) {
            if (Storage::disk('public')->exists($image->stored_path)) {
                return response()->file(Storage::disk('public')->path($image->stored_path), [
                    'Cache-Control' => 'private, max-age=0, must-revalidate',
                ]);
            }

            return response()->json([
                'message' => __('Image file is missing on disk.'),
            ], 404);
        }

        // stored_path's bytes never change in place once uploaded, but we still
        // force a revalidation round trip rather than max-age caching, so a
        // browser gets a cheap 304 (via response()->file()'s built-in
        // Last-Modified/ETag support) instead of re-downloading the full
        // multi-MB original on every repeat view - unlike the old
        // "no-store, no-cache" header, which disabled even that.
        return response()->file($absolutePath, [
            'Cache-Control' => 'private, max-age=0, must-revalidate',
        ]);
    }

    /**
     * Stream the colour-corrected version of an image from SeaweedFS, mirroring
     * artifactPreview()'s disk-stream pattern. Only available once CC has actually
     * archived a corrected copy (cc_decision === 'corrected'); every other outcome
     * (skipped/failed/still running) falls through to a 404 so the frontend knows
     * to keep showing the original.
     */
    public function correctedImagePreview(string $externalJobId, int $imageId): StreamedResponse|JsonResponse
    {
        $job = ExtractJob::visibleTo(auth()->user())->where('external_job_id', $externalJobId)->first();

        if (!$job) {
            return response()->json([
                'message' => __('Digitisation job not found.'),
            ], 404);
        }

        $image = $job->images()->where('image_id', $imageId)->first();
        if (!$image || $image->cc_decision !== 'corrected' || !is_string($image->corrected_path) || $image->corrected_path === '') {
            return response()->json([
                'message' => __('Colour-corrected image not available.'),
            ], 404);
        }

        $disk = Storage::disk('s3');
        $path = $image->corrected_path;

        if (!$disk->exists($path)) {
            return response()->json([
                'message' => __('Colour-corrected image file is missing on disk.'),
            ], 404);
        }

        $stream = $disk->readStream($path);
        if (!is_resource($stream)) {
            return response()->json([
                'message' => __('Failed to read colour-corrected image file.'),
            ], 500);
        }

        $mimeType = $disk->mimeType($path) ?: 'image/jpeg';

        return response()->stream(function () use ($stream) {
            fpassthru($stream);
            fclose($stream);
        }, 200, [
            'Content-Type' => $mimeType,
            'Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0',
        ]);
    }

    public function saveImageDetails(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'editable_details' => ['required', 'array'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'message' => __('Invalid details payload.'),
                'errors' => $validator->errors(),
            ], 422);
        }

        $job = ExtractJob::visibleTo(auth()->user())->where('external_job_id', $externalJobId)->first();

        if (!$job) {
            return response()->json([
                'message' => __('Digitisation job not found.'),
            ], 404);
        }

        $image = $job->images()->where('image_id', $imageId)->first();
        if (!$image) {
            return response()->json([
                'message' => __('Image not found for this job.'),
            ], 404);
        }

        $validated = $validator->validated();
        $editable = $this->normalizeEditableDetails(
            is_array($validated['editable_details'] ?? null) ? $validated['editable_details'] : []
        );
        $current = is_array($image->ocr_llm_verified) ? $image->ocr_llm_verified : [];
        $current['edited_details'] = $editable;

        $image->update([
            'ocr_llm_verified' => $current,
        ]);

        $published = $this->herbariumSheets->publishFromImage($image, $editable, $request->user()->user_id);

        return response()->json([
            'message' => __('Image details saved.'),
            'image_id' => $image->image_id,
            'editable_details' => $editable,
            'llm_verified' => $current,
            'herbarium_sheet_id' => $published['sheet']?->sheet_id,
            'sheet_warning' => $published['warning'],
        ]);
    }

    public function saveImageCorrection(string $externalJobId, int $imageId, Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'rotation'          => ['sometimes', 'integer', 'in:0,90,180,270'],
            'override_decision' => ['sometimes', 'string', 'in:accept,reject'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'message' => __('Invalid correction payload.'),
                'errors'  => $validator->errors(),
            ], 422);
        }

        $job = ExtractJob::visibleTo(auth()->user())->where('external_job_id', $externalJobId)->first();

        if (!$job) {
            return response()->json(['message' => __('Digitisation job not found.')], 404);
        }

        $image = $job->images()->where('image_id', $imageId)->first();
        if (!$image) {
            return response()->json(['message' => __('Image not found for this job.')], 404);
        }

        $updates = [];

        if ($request->has('rotation')) {
            // HerbaScan's components are in the frame of the rotation baked in at submission.
            if (str_contains((string) $job->progress_step, 'submitted')) {
                return response()->json([
                    'message' => __("Rotation can't change after the batch is submitted."),
                ], 422);
            }

            $updates['manual_rotation'] = (int) $request->input('rotation');
        }

        if (in_array($request->input('override_decision'), ['accept', 'reject'], true)) {
            $updates['user_override_decision'] = $request->input('override_decision');
        }

        if (!empty($updates)) {
            $image->update($updates);
        }

        return response()->json([
            'message'             => __('Image correction saved.'),
            'image_id'            => $image->image_id,
            'manual_rotation'     => $image->manual_rotation,
            'override_decision'   => $image->user_override_decision,
            'effective_rotation'  => $image->effectiveRotation(),
        ]);
    }

    public function removeHerbariumSheet(string $externalJobId, int $imageId): JsonResponse
    {
        $job = ExtractJob::visibleTo(auth()->user())->where('external_job_id', $externalJobId)->first();

        if (!$job) {
            return response()->json(['message' => __('Digitisation job not found.')], 404);
        }

        $image = $job->images()->where('image_id', $imageId)->first();
        if (!$image) {
            return response()->json(['message' => __('Image not found for this job.')], 404);
        }

        $removed = $this->herbariumSheets->removeForImage($image);

        return response()->json([
            'message' => $removed ? 'Sample removed from herbarium sheets.' : 'No herbarium sheet was linked to this image.',
            'image_id' => $image->image_id,
            'removed' => $removed,
        ]);
    }

    private function normalizeEditableDetails(array $input): array
    {
        $normalized = [];

        foreach ($input as $key => $value) {
            if (!is_string($key)) {
                continue;
            }

            $safeKey = trim($key);
            if ($safeKey === '') {
                continue;
            }

            $normalized[$safeKey] = $this->normalizeScalarString($value);
        }

        return $normalized;
    }

    /** HerbaScan PLANT_CLASSES (herbascan/detection/detectors.py), keyed by detector class id. */
    public const PLANT_CLASSES = [
        0 => 'leaf_whole', 1 => 'leaf_partial', 2 => 'leaflet',
        3 => 'seed_fruit_one', 4 => 'seed_fruit_many', 5 => 'flower_one', 6 => 'flower_many',
        7 => 'bud', 8 => 'specimen', 9 => 'roots', 10 => 'wood',
    ];

    /**
     * Detector class of a segmentation crop: from its own filename
     * (<stem>__<class_name>_<bbox>.jpg) when HerbaScan wrote the class there,
     * otherwise from the matching Crops/Plant crop (same stem + bbox). Null when
     * neither is available (e.g. the Detectron2 backend's plain __leaf_<bbox>).
     *
     * @param  array<string, string|null>  $plantCropClassByKey
     */
    private function resolveComponentClass(ExtractJobArtifact $artifact, array $plantCropClassByKey): ?string
    {
        $name = basename(str_replace('\\', '/', (string) $artifact->source_path));
        if (!preg_match('/^(.+?)__(.+?)_(\d+-\d+-\d+-\d+)\.[^.]+$/', $name, $m)) {
            return null;
        }

        if (in_array($m[2], self::PLANT_CLASSES, true)) {
            return $m[2];
        }

        return $plantCropClassByKey[$m[1] . '|' . $m[3]] ?? null;
    }

    /**
     * A Segmentation/Leaves crop is named after its mask's box, which differs from the detector
     * box its measurement and component carry, so the names never match. Herbascan measures, per
     * detector box, the one mask with the highest IoU against it; mirror that so exactly one crop
     * per component is linked (component_name) and the extra masks inside the same box are not
     * handed that component's measurement. Every crop still gets a class, from the component
     * whose box covers most of it.
     *
     * @param  \Illuminate\Support\Collection<int, ExtractJobArtifact>  $artifacts
     * @param  \Illuminate\Support\Collection<int, ExtractJobComponent>  $leafComponents
     * @return array<int, array{component_name: string|null, component_class: string|null}> keyed by artifact_id
     */
    private function matchLeafCrops($artifacts, $leafComponents): array
    {
        $crops = [];
        foreach ($artifacts as $artifact) {
            $name = basename(str_replace('\\', '/', (string) $artifact->source_path));
            if (str_contains(strtolower(str_replace('\\', '/', (string) $artifact->source_path)), 'segmentation/leaves')
                && preg_match('/^(.+?)__leaf_(\d+)-(\d+)-(\d+)-(\d+)\.[^.]+$/', $name, $m)
            ) {
                $crops[$artifact->artifact_id] = ['stem' => $m[1], 'box' => [(int) $m[2], (int) $m[3], (int) $m[4], (int) $m[5]]];
            }
        }

        $area = fn (array $b) => max(0, $b[2] - $b[0]) * max(0, $b[3] - $b[1]);
        $overlap = fn (array $a, array $b) => max(0, min($a[2], $b[2]) - max($a[0], $b[0])) * max(0, min($a[3], $b[3]) - max($a[1], $b[1]));

        $result = [];
        $bestIou = [];
        foreach ($leafComponents as $component) {
            $box = $component->bbox_xyxy;
            if (!is_array($box) || count($box) < 4) {
                continue;
            }
            $stem = explode('__', (string) $component->leaf_name)[0];
            $pick = null;
            $pickIou = 0.0;
            $pickCover = 0.0;
            foreach ($crops as $id => $crop) {
                if ($crop['stem'] !== $stem) {
                    continue;
                }
                $inter = $overlap($crop['box'], $box);
                $union = $area($crop['box']) + $area($box) - $inter;
                $iou = $union > 0 ? $inter / $union : 0.0;
                if ($iou > $pickIou) {
                    [$pick, $pickIou] = [$id, $iou];
                }
                // Class only: the component covering most of the crop, a tie going to the tighter box.
                $cover = $inter / max(1, $area($crop['box']));
                $areaBox = $area($box);
                if ($cover > 0 && ($cover > ($result[$id]['cover'] ?? 0) + 1e-9
                    || (abs($cover - $result[$id]['cover']) <= 1e-9 && $areaBox < $result[$id]['coverArea']))) {
                    $result[$id] = ['component_name' => $result[$id]['component_name'] ?? null, 'component_class' => $component->class_name, 'cover' => $cover, 'coverArea' => $areaBox];
                }
            }
            if ($pick !== null && $pickIou > ($bestIou[$pick] ?? 0)) {
                $bestIou[$pick] = $pickIou;
                $result[$pick] ??= ['component_class' => $component->class_name, 'cover' => 0, 'coverArea' => INF];
                $result[$pick]['component_name'] = $component->leaf_name;
                $result[$pick]['component_class'] = $component->class_name;
            }
        }

        return array_map(fn ($r) => ['component_name' => $r['component_name'] ?? null, 'component_class' => $r['component_class']], $result);
    }

    private function isSegmentedArtifact(ExtractJobArtifact $artifact, string $folder): bool
    {
        // $folder is 'segmentation/leaves' (leaf classes only) or
        // 'segmentation/plantcomponents' (non-leaf organs: flowers, fruit, bud,
        // specimen, roots, wood) — HerbaScan keeps the two in separate folders.
        // "Leaf Components" is meant to show only actual segmented leaf crops
        // (HerbaScan writes those to Segmentation/Leaves/<stem>__leaf_<bbox>.jpg,
        // one per record.segmentation_leaves entry) — not every image artifact
        // the job produced (archival crops of rulers/labels/barcodes, full-page
        // overlays/censored images, or non-leaf plant parts like flowers/seeds/
        // wood/roots under Crops/Plant). Those never have a matching measurement
        // row, since measurements are leaf landmark results. Non-leaf masks are
        // served separately under 'plant_component_artifacts'.
        $isImage = false;
        $mediaType = strtolower((string) ($artifact->media_type ?? ''));
        if ($mediaType !== '') {
            $isImage = str_starts_with($mediaType, 'image');
        } else {
            $ext = strtolower((string) ($artifact->extension ?? ''));
            $isImage = in_array($ext, ['png', 'jpg', 'jpeg'], true);
        }

        if (!$isImage) {
            return false;
        }

        $normalizedPath = str_replace('\\', '/', (string) ($artifact->source_path ?? ''));
        return str_contains(strtolower($normalizedPath), $folder);
    }

    // Public: the Editing page prefills an unsaved sheet's editor from the same OCR details.
    public function extractEditableDetails(array $llmVerified): array
    {
        if (isset($llmVerified['edited_details']) && is_array($llmVerified['edited_details'])) {
            return $this->normalizeEditableDetails($llmVerified['edited_details']);
        }

        $fieldValidation = [];
        if (isset($llmVerified['field_validation']) && is_array($llmVerified['field_validation'])) {
            $fieldValidation = $llmVerified['field_validation'];
        }

        $resolved = [];
        foreach ($fieldValidation as $field => $payload) {
            if (!is_string($field)) {
                continue;
            }

            if (!is_array($payload)) {
                continue;
            }

            $resolved[$field] = $this->resolveFieldValue($payload);
        }

        if ($resolved !== []) {
            return $resolved;
        }

        // Fallback when no field_validation object exists.
        $fallback = [];
        foreach ($llmVerified as $key => $value) {
            if (!is_string($key)) {
                continue;
            }

            if (is_scalar($value) || is_array($value)) {
                $fallback[$key] = $this->normalizeScalarString($value);
            }
        }

        return $fallback;
    }

    private function resolveFieldValue(array $fieldPayload): string
    {
        $correct = filter_var($fieldPayload['correct'] ?? null, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        $original = $this->normalizeScalarString($fieldPayload['original'] ?? null);
        $suggestion = $this->normalizeScalarString($fieldPayload['suggestion'] ?? null);

        // Requested rule: correct=true => original, correct=false => suggestion.
        if ($correct === true) {
            return $original;
        }

        if ($correct === false) {
            return $suggestion !== '' ? $suggestion : $original;
        }

        // If model omitted/invalid correct flag, prefer suggestion when present.
        return $suggestion !== '' ? $suggestion : $original;
    }

    private function resolveMeasurementSourceFilename(array $record): ?string
    {
        $candidateKeys = [
            'filename',
            'image_filename',
            'source_image',
            'image',
            'image_path',
            'source_path',
        ];

        foreach ($candidateKeys as $key) {
            $value = $record[$key] ?? null;
            if (!is_string($value)) {
                continue;
            }

            $trimmed = trim($value);
            if ($trimmed === '') {
                continue;
            }

            return basename(str_replace('\\', '/', $trimmed));
        }

        return null;
    }

    private function resolveOcrCallbackBaseUrl(Request $request): string
    {
        $configured = trim((string) config('services.ocr_pipeline.callback_base_url', ''));
        if ($configured !== '') {
            return rtrim($configured, '/');
        }

        return rtrim($request->root(), '/') . '/api/internal/ocr/jobs';
    }

    private function normalizeScalarString(mixed $value): string
    {
        if ($value === null) {
            return '';
        }

        if (is_string($value) || is_numeric($value) || is_bool($value)) {
            return trim((string) $value);
        }

        if (is_array($value)) {
            // Keep first scalar item when LLM returns array-like suggestions.
            foreach ($value as $item) {
                if (is_string($item) || is_numeric($item) || is_bool($item)) {
                    return trim((string) $item);
                }
            }
        }

        return '';
    }
}
