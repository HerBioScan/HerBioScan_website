<?php

namespace App\Services;

use App\Events\PcdRetrainRunStatusUpdated;
use App\Models\PcdRetrainRun;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Modeled on DigitisationJobStateService — the only existing state service
 * that actually enforces a transition whitelist rather than just recording
 * whatever a callback says. Operates on its own standalone table
 * (pcd_retrain_runs), not extract_jobs — a retrain run isn't tied to any
 * digitisation job.
 */
class PcdRetrainRunStateService
{
    /**
     * Maps every status string Herbascan's retrain callback may send to its
     * internal Laravel equivalent. 'promoted'/'discarded' are deliberately
     * absent — those are only reachable via the admin-triggered promote()/
     * discard() methods below, never via a callback.
     */
    private const EXTERNAL_STATUS_MAP = [
        'accepted' => 'accepted',
        'running' => 'running',
        'completed' => 'completed',
        'failed' => 'failed',
    ];

    /**
     * Allowed state transitions. Only these forward-moves are permitted.
     * Terminal states (failed, promoted, discarded) have no outgoing
     * transitions.
     */
    private const ALLOWED_TRANSITIONS = [
        'pending' => ['accepted', 'failed'],
        'accepted' => ['running', 'failed'],
        'running' => ['completed', 'failed'],
        'completed' => ['promoted', 'discarded'],
    ];

    /**
     * Translate a raw callback status string to an internal status value.
     *
     * Returns null when the value is not in the known map — callers must log
     * a warning and skip the state transition (still return 200 to Herbascan).
     */
    public function normalizeStatus(string $externalStatus): ?string
    {
        $normalized = self::EXTERNAL_STATUS_MAP[$externalStatus] ?? null;

        if ($normalized === null) {
            Log::warning('PcdRetrainRunStateService: unrecognised external status received', [
                'external_status' => $externalStatus,
            ]);
        }

        return $normalized;
    }

    /**
     * Apply a validated status transition to a run, set lifecycle timestamps,
     * and fire a broadcast event when the effective state changes.
     *
     * Returns true when the transition was applied, false when it was skipped
     * (idempotent / terminal guard / illegal transition).
     */
    public function transition(PcdRetrainRun $run, string $internalStatus, array $meta = []): bool
    {
        // Guard: never leave a terminal state
        if ($run->isTerminal()) {
            Log::debug('PcdRetrainRunStateService: run already terminal, transition skipped', [
                'run_id' => $run->external_run_id,
                'current_status' => $run->status,
                'requested_status' => $internalStatus,
            ]);
            return false;
        }

        // Guard: only allow defined forward transitions
        $allowed = self::ALLOWED_TRANSITIONS[$run->status] ?? [];
        if (!in_array($internalStatus, $allowed, true) && $run->status !== $internalStatus) {
            Log::warning('PcdRetrainRunStateService: illegal status transition', [
                'run_id' => $run->external_run_id,
                'from' => $run->status,
                'to' => $internalStatus,
            ]);
            return false;
        }

        $statusChanged = $run->status !== $internalStatus;

        DB::transaction(function () use ($run, $internalStatus, $meta) {
            $run->status = $internalStatus;

            if (isset($meta['dataset_export_summary'])) {
                $run->dataset_export_summary = $meta['dataset_export_summary'];
            }
            if (isset($meta['baseline_metrics'])) {
                $run->baseline_metrics = $meta['baseline_metrics'];
            }
            if (isset($meta['candidate_metrics'])) {
                $run->candidate_metrics = $meta['candidate_metrics'];
            }
            if (isset($meta['baseline_weights_sha256'])) {
                $run->baseline_weights_sha256 = $meta['baseline_weights_sha256'];
            }
            if (isset($meta['candidate_weights_path'])) {
                $run->candidate_weights_path = $meta['candidate_weights_path'];
            }
            if (isset($meta['error_message'])) {
                $run->error_message = $meta['error_message'];
            }
            if (isset($meta['promoted_by'])) {
                $run->promoted_by = $meta['promoted_by'];
            }

            $this->applyTimestamps($run, $internalStatus);

            $run->save();
        });

        if ($statusChanged) {
            $this->broadcast($run);
        }

        return true;
    }

    /**
     * Admin-only transition into the 'promoted' terminal state. The
     * Herbascan-side weight swap must already have succeeded before this is
     * called (see AdminPcdRetrainController::promote) — this method only
     * records the decision. promoted_by is applied inside the guarded
     * transition() call, not saved separately beforehand — a rejected
     * transition (e.g. run isn't 'completed') must never leave promoted_by
     * set on a run that was not actually promoted.
     */
    public function promote(PcdRetrainRun $run, User $admin): bool
    {
        return $this->transition($run, 'promoted', ['promoted_by' => $admin->user_id]);
    }

    /**
     * Admin-only transition into the 'discarded' terminal state.
     */
    public function discard(PcdRetrainRun $run): bool
    {
        return $this->transition($run, 'discarded');
    }

    // ─── Private helpers ──────────────────────────────────────────────────────

    private function applyTimestamps(PcdRetrainRun $run, string $status): void
    {
        $now = now();

        match ($status) {
            'accepted' => $run->queued_at ??= $now,
            'running' => $run->started_at ??= $now,
            'completed' => $run->completed_at ??= $now,
            'failed' => $run->failed_at ??= $now,
            'promoted' => $run->promoted_at ??= $now,
            'discarded' => $run->discarded_at ??= $now,
            default => null,
        };
    }

    private function broadcast(PcdRetrainRun $run): void
    {
        if (!$run->triggered_by) {
            return;
        }

        try {
            broadcast(new PcdRetrainRunStatusUpdated($run->triggered_by, $run));
        } catch (\Throwable $e) {
            Log::warning('PcdRetrainRunStatusUpdated broadcast failed', [
                'run_id' => $run->external_run_id,
                'error' => $e->getMessage(),
            ]);
        }
    }
}
