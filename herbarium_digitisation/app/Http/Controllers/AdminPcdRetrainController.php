<?php

namespace App\Http\Controllers;

use App\Models\PcdImage;
use App\Models\PcdRetrainRun;
use App\Models\PipelineSetting;
use App\Services\PcdDatasetImportService;
use App\Services\PcdRetrainRunStateService;
use App\Services\PcdRetrainService;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;
use Inertia\Response;
use RuntimeException;

class AdminPcdRetrainController extends Controller
{
    public function index(PcdRetrainService $retrainService): Response
    {
        return Inertia::render('admin/pcd_retrain', [
            'dataset' => [
                'verified' => $retrainService->verifiedSplitCounts(),
                'unverified' => PcdImage::whereNull('verified_at')->count(),
                'threshold' => PipelineSetting::pcdRetrainThreshold(),
                'maxImportImages' => PcdDatasetImportService::MAX_IMAGES,
            ],
            // pull() in a closure: Inertia only evaluates it on full visits, and
            // it survives any other request (e.g. bell polling) that would age a flash.
            'importReport' => fn () => session()->pull('pcd_import_report'),
            'runs' => PcdRetrainRun::with(['triggeredBy:user_id,name', 'promotedBy:user_id,name'])
                ->latest()
                ->limit(20)
                ->get()
                ->map(fn (PcdRetrainRun $run) => [
                    'id' => $run->id,
                    'externalRunId' => $run->external_run_id,
                    'status' => $run->status,
                    'epochs' => $run->epochs,
                    'step' => $run->step,
                    'progress' => $run->progress,
                    'stuck' => $run->stuckReason(),
                    'hasImages' => !empty($run->dataset_image_ids),
                    'datasetExportSummary' => $run->dataset_export_summary,
                    'baselineMetrics' => $run->baseline_metrics,
                    'candidateMetrics' => $run->candidate_metrics,
                    'errorMessage' => $run->error_message,
                    'triggeredBy' => $run->triggered_by === null ? 'Automatic (threshold)' : $run->triggeredBy?->name,
                    'promotedBy' => $run->promotedBy?->name,
                    'createdAt' => $run->created_at?->format('d/m/Y H:i'),
                ]),
            'hasActiveRun' => PcdRetrainRun::whereNotIn('status', ['failed', 'promoted', 'discarded'])->exists(),
        ]);
    }

    /**
     * Import a labelled YOLO zip as verified train/val images. Images without
     * a valid label are skipped; the report is flashed back to the page.
     */
    public function importDataset(Request $request, PcdDatasetImportService $importer): RedirectResponse
    {
        // PHP upload_max_filesize/post_max_size must allow this; `composer serve` sets 200M.
        $request->validate(['dataset' => ['required', 'file', 'mimes:zip', 'max:204800']]);

        try {
            $report = $importer->import($request->file('dataset'), $request->user());
        } catch (RuntimeException $e) {
            return back()->withErrors(['dataset' => $e->getMessage()]);
        }

        session()->put('pcd_import_report', $report);

        return back();
    }

    public function store(Request $request, PcdRetrainService $retrainService): RedirectResponse
    {
        $validated = $request->validate(['epochs' => ['required', 'integer', 'between:1,1000']]);

        try {
            $run = $retrainService->startRun(Auth::id(), $validated['epochs']);
        } catch (RuntimeException $e) {
            return back()->withErrors(['run' => $e->getMessage()]);
        }

        return back()->with('runId', $run->id);
    }

    /**
     * Abort a pending/accepted/running run. A pending run has nothing on
     * Herbascan yet (its queued job becomes a no-op); an in-flight one needs
     * Herbascan to kill its eval/training subprocess first.
     */
    public function cancel(PcdRetrainRun $run, PcdRetrainService $retrainService, PcdRetrainRunStateService $stateService): RedirectResponse
    {
        if (!in_array($run->status, ['pending', 'accepted', 'running'], true)) {
            return back()->withErrors(['run' => __('Only an in-progress run can be cancelled.')]);
        }

        if ($run->status !== 'pending') {
            try {
                $retrainService->cancel($run->external_run_id);
            } catch (RuntimeException $e) {
                // 404/409: Herbascan has no live run for this id, so there is
                // nothing left to stop — fall through and close it locally.
                if (!in_array($e->getCode(), [404, 409], true)) {
                    return back()->withErrors(['run' => __('Cancel failed: :error', ['error' => $e->getMessage()])]);
                }
            } catch (ConnectionException $e) {
                return back()->withErrors(['run' => __('Cancel failed: :error', ['error' => $e->getMessage()])]);
            }
        }

        $stateService->transition($run, 'failed', ['error_message' => 'Cancelled by admin']);

        return back()->with('message', __('Run cancelled.'));
    }

    public function retry(PcdRetrainRun $run, PcdRetrainService $retrainService): RedirectResponse
    {
        if ($run->status !== 'failed') {
            return back()->withErrors(['run' => __('Only a failed run can be retried.')]);
        }

        try {
            $retrainService->startRun(Auth::id(), $run->epochs);
        } catch (RuntimeException $e) {
            return back()->withErrors(['run' => $e->getMessage()]);
        }

        return back()->with('message', __('Retry started.'));
    }

    /**
     * Images exported into a run, for the expandable row. Images deleted
     * since the run are simply absent.
     */
    public function images(PcdRetrainRun $run): JsonResponse
    {
        $bySplit = $run->dataset_image_ids ?? [];
        $splitOf = [];
        foreach ($bySplit as $split => $ids) {
            foreach ($ids as $id) {
                $splitOf[$id] = $split;
            }
        }

        $images = PcdImage::whereIn('image_id', array_keys($splitOf))
            ->get(['image_id', 'original_filename'])
            ->map(fn (PcdImage $image) => [
                'id' => $image->image_id,
                'filename' => $image->original_filename,
                'split' => $splitOf[$image->image_id],
            ])
            ->values();

        return response()->json(['images' => $images]);
    }

    public function sync(PcdRetrainRun $run, PcdRetrainService $retrainService, PcdRetrainRunStateService $stateService): RedirectResponse
    {
        if (!in_array($run->status, ['accepted', 'running'], true)) {
            return back()->withErrors(['run' => __('Only an in-progress run can be synced.')]);
        }

        try {
            $remote = $retrainService->status($run->external_run_id);
        } catch (RuntimeException $e) {
            if ($e->getCode() === 404) {
                // Herbascan has no record (restarted/wiped) — it can never finish.
                $stateService->transition($run, 'failed', [
                    'error_message' => 'Run not found on Herbascan: '.$e->getMessage(),
                ]);
                return back()->with('message', __('Run no longer exists on Herbascan; marked failed.'));
            }
            return back()->withErrors(['run' => __('Sync failed: :error', ['error' => $e->getMessage()])]);
        } catch (ConnectionException $e) {
            return back()->withErrors(['run' => __('Sync failed: :error', ['error' => $e->getMessage()])]);
        }

        $stateService->syncFromRemote($run, $remote);

        return back()->with('message', __('Run status synced.'));
    }

    public function promote(PcdRetrainRun $run, PcdRetrainService $retrainService, PcdRetrainRunStateService $stateService): RedirectResponse
    {
        if ($run->status !== 'completed') {
            return back()->withErrors(['run' => __('Only a completed run can be promoted.')]);
        }

        try {
            $retrainService->promote($run->external_run_id, (string) $run->baseline_weights_sha256);
        } catch (RuntimeException $e) {
            return back()->withErrors(['run' => __('Promote failed: :error', ['error' => $e->getMessage()])]);
        }

        $stateService->promote($run, Auth::user());

        return back()->with('message', __('Plant Component Detector weights promoted.'));
    }

    public function discard(PcdRetrainRun $run, PcdRetrainService $retrainService, PcdRetrainRunStateService $stateService): RedirectResponse
    {
        if ($run->status !== 'completed') {
            return back()->withErrors(['run' => __('Only a completed run can be discarded.')]);
        }

        try {
            $retrainService->discard($run->external_run_id);
        } catch (RuntimeException $e) {
            // Best-effort cleanup — log but don't block the discard decision
            // on the Herbascan-side files actually being removed.
            Log::warning('PcdRetrainService::discard failed', [
                'run_id' => $run->external_run_id,
                'error' => $e->getMessage(),
            ]);
        }

        $stateService->discard($run);

        return back()->with('message', __('Run discarded.'));
    }
}
