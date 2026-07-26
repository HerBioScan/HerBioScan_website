<?php

namespace App\Http\Controllers;

use App\Http\Requests\ScanUploadRequest;
use App\Services\DigitisationIngestionService;
use Illuminate\Contracts\View\View;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\URL;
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
        ]);
    }

    /**
     * Ingest the submitted photos into a brand-new job. Posts back to the
     * exact same signed URL the form was loaded from.
     */
    public function store(ScanUploadRequest $request): View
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
            $this->ingestion->ingestFilesIntoJob($job, $request->file('files'), autoStart: false);
        } catch (Throwable $e) {
            $job->update([
                'status'        => 'failed',
                'iqc_status'    => 'failed',
                'error_message' => $e->getMessage(),
                'iqc_failed_at' => now(),
                'failed_at'     => now(),
            ]);

            return view('mobile-scan', [
                'actionUrl' => $request->fullUrl(),
                'error'     => 'Upload processing failed: ' . $e->getMessage(),
            ]);
        }

        return view('mobile-scan', [
            'actionUrl' => $request->fullUrl(),
            'success'   => true,
            'jobId'     => $job->external_job_id,
        ]);
    }
}
