<?php

namespace App\Http\Controllers;

use App\Events\MobileScanStatusUpdated;
use App\Http\Requests\ScanUploadRequest;
use App\Services\DigitisationIngestionService;
use Illuminate\Contracts\View\View;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Facades\Validator;
use Throwable;

class MobileScanController extends Controller
{
    public function __construct(private readonly DigitisationIngestionService $ingestion)
    {
    }

    /**
     * Mint a signed, time-limited link to the phone capture page for the
     * logged-in desktop user. The user's id travels in the signature so the
     * phone never needs its own login.
     */
    public function link(Request $request): JsonResponse
    {
        $expiresInMinutes = 60;

        return response()->json([
            'url' => URL::temporarySignedRoute('mobile.scan', now()->addMinutes($expiresInMinutes), [
                'uid' => $request->user()->getAuthIdentifier(),
            ]),
            'expires_in' => $expiresInMinutes * 60,
        ]);
    }

    /**
     * Show the phone capture form. Reached via the signed link from the QR code.
     */
    public function show(Request $request): View
    {
        return view('mobile-scan', [
            'actionUrl' => $request->fullUrl(),
            'statusUrl' => URL::temporarySignedRoute('mobile.scan.status', now()->addMinutes(60), [
                'uid' => $request->query('uid'),
            ]),
        ]);
    }

    /**
     * Ingest the submitted photos into a brand-new job. Posts back to the
     * exact same signed URL the form was loaded from.
     */
    public function store(ScanUploadRequest $request): View|JsonResponse
    {
        $userId = $request->query('uid') !== null ? (int) $request->query('uid') : null;
        $defaultOcrEngine = strtolower(trim((string) config('services.ocr_pipeline.default_engine', 'tesseract')));

        $job = $this->ingestion->createJob(
            $request->input('run_name') ?: 'Phone scan ' . now()->format('Y-m-d H:i'),
            [],
            $defaultOcrEngine,
            $userId,
        );

        try {
            $this->ingestion->ingestFilesIntoJob($job, $request->file('files'));
        } catch (Throwable $e) {
            $job->update([
                'status'        => 'failed',
                'iqc_status'    => 'failed',
                'error_message' => $e->getMessage(),
                'iqc_failed_at' => now(),
                'failed_at'     => now(),
            ]);

            $message = 'Upload processing failed: ' . $e->getMessage();

            if ($request->expectsJson()) {
                return response()->json(['success' => false, 'message' => $message], 422);
            }

            return view('mobile-scan', [
                'actionUrl' => $request->fullUrl(),
                'error'     => $message,
            ]);
        }

        if ($request->expectsJson()) {
            return response()->json([
                'success' => true,
                'jobId'   => $job->external_job_id,
            ]);
        }

        return view('mobile-scan', [
            'actionUrl' => $request->fullUrl(),
            'success'   => true,
            'jobId'     => $job->external_job_id,
        ]);
    }

    /**
     * Live ping from the phone (connected / photo taken) so the desktop that
     * minted the link can show a status strip and latest-photo thumbnail.
     */
    public function status(Request $request): JsonResponse
    {
        $userId = $request->query('uid') !== null ? (int) $request->query('uid') : null;
        if ($userId === null) {
            return response()->json(['message' => 'Missing user context.'], 422);
        }

        $validator = Validator::make($request->all(), [
            'status'      => ['required', 'string', 'in:connected,photo,frame'],
            'photo_count' => ['sometimes', 'integer', 'min:0'],
            'thumbnail'   => ['sometimes', 'file', 'image', 'max:512'],
        ]);

        if ($validator->fails()) {
            return response()->json(['message' => 'Invalid status payload.'], 422);
        }

        $thumbnailDataUri = null;
        if ($request->hasFile('thumbnail')) {
            $thumbnail = $request->file('thumbnail');
            $thumbnailDataUri = 'data:' . $thumbnail->getMimeType() . ';base64,'
                . base64_encode(file_get_contents($thumbnail->getRealPath()));
        }

        event(new MobileScanStatusUpdated(
            $userId,
            (string) $request->input('status'),
            (int) $request->input('photo_count', 0),
            $thumbnailDataUri,
        ));

        $captureRequested = (bool) Cache::store('file')->pull($this->captureFlagKey($userId));

        return response()->json(['ok' => true, 'capture_requested' => $captureRequested]);
    }

    /**
     * Desktop asks the phone to capture right now. Delivered to the phone on
     * its next status ping response rather than a separate push channel.
     */
    public function requestCapture(Request $request): JsonResponse
    {
        Cache::store('file')->put($this->captureFlagKey($request->user()->user_id), true, now()->addSeconds(30));

        return response()->json(['ok' => true]);
    }

    private function captureFlagKey(int $userId): string
    {
        return "mobile-scan.capture.{$userId}";
    }
}
