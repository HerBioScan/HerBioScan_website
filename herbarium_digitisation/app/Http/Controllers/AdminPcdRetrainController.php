<?php

namespace App\Http\Controllers;

use App\Jobs\DispatchPcdRetrainJob;
use App\Models\PcdRetrainRun;
use App\Services\PcdRetrainRunStateService;
use App\Services\PcdRetrainService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;
use RuntimeException;

class AdminPcdRetrainController extends Controller
{
    public function index(): Response
    {
        return Inertia::render('admin/pcd_retrain', [
            'runs' => PcdRetrainRun::with(['triggeredBy:user_id,name', 'promotedBy:user_id,name'])
                ->latest()
                ->limit(20)
                ->get()
                ->map(fn (PcdRetrainRun $run) => [
                    'id' => $run->id,
                    'externalRunId' => $run->external_run_id,
                    'status' => $run->status,
                    'datasetExportSummary' => $run->dataset_export_summary,
                    'baselineMetrics' => $run->baseline_metrics,
                    'candidateMetrics' => $run->candidate_metrics,
                    'errorMessage' => $run->error_message,
                    'triggeredBy' => $run->triggeredBy?->name,
                    'promotedBy' => $run->promotedBy?->name,
                    'createdAt' => $run->created_at?->format('d/m/Y H:i'),
                ]),
            'hasActiveRun' => PcdRetrainRun::whereNotIn('status', ['failed', 'promoted', 'discarded'])->exists(),
        ]);
    }

    public function store(): RedirectResponse
    {
        if (PcdRetrainRun::whereNotIn('status', ['failed', 'promoted', 'discarded'])->exists()) {
            return back()->withErrors([
                'run' => __('A retrain run is already in progress. Wait for it to finish before starting another.'),
            ]);
        }

        $run = PcdRetrainRun::create([
            'external_run_id' => (string) Str::uuid(),
            'status' => 'pending',
            'triggered_by' => Auth::id(),
        ]);

        DispatchPcdRetrainJob::dispatch($run->id);

        return back()->with('runId', $run->id);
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

        return back()->with('message', __('PCD weights promoted.'));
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
