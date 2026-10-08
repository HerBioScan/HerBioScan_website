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
        $progressChanged = false;

        DB::transaction(function () use ($run, $internalStatus, $meta, &$progressChanged) {
            $run->status = $internalStatus;

            if (isset($meta['step'])) {
                $run->step = $meta['step'];
            }
            if (isset($meta['progress'])) {
                $run->progress = $meta['progress'];
            }
            $progressChanged = $run->isDirty(['step', 'progress']);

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

        // Same-status updates (running → running with a new step/epoch) must
        // broadcast too, or the live progress bar never moves.
        if ($statusChanged || $progressChanged) {
            $this->broadcast($run);
        }

        return true;
    }

    /**
     * Herbascan's {epoch, total_epochs, metrics} (callback body or GET
     * /retrain/{id} payload) as the stored `progress` shape, or null when
     * there is no epoch info.
     */
    public static function progressFrom(array $payload): ?array
    {
        if (!isset($payload['epoch'])) {
            return null;
        }

        return [
            'epoch' => (int) $payload['epoch'],
            'total_epochs' => isset($payload['total_epochs']) ? (int) $payload['total_epochs'] : null,
            'metrics' => $payload['metrics'] ?? null,
        ];
    }

    /**
     * Reconcile a run against Herbascan's GET /retrain/{id} payload
     * ({status, step, error_message?, report?: {baseline_hash, ...}}).
     * Used when callbacks were lost or the dispatch upload timed out.
     * Walks accepted → running → completed so the whitelist isn't violated
     * when the remote side is several steps ahead of us.
     */
    public function syncFromRemote(PcdRetrainRun $run, array $remote): void
    {
        $target = $this->normalizeStatus((string) ($remote['status'] ?? ''));
        if ($target === null) {
            return;
        }

        $report = $remote['report'] ?? [];
        $meta = [
            'baseline_metrics' => $report['baseline_metrics'] ?? null,
            'candidate_metrics' => $report['candidate_metrics'] ?? null,
            'baseline_weights_sha256' => $report['baseline_hash'] ?? null,
            'candidate_weights_path' => $report['candidate_weights_path'] ?? null,
            'error_message' => $remote['error_message'] ?? null,
            'step' => $remote['step'] ?? null,
            'progress' => self::progressFrom($remote),
        ];

        if ($target === 'failed') {
            $this->transition($run, 'failed', $meta);
            return;
        }

        $chain = ['accepted', 'running', 'completed'];
        $current = array_search($run->status, $chain, true);
        $current = $current === false ? -1 : $current;
        $to = array_search($target, $chain, true);

        if ($current > $to) {
            return;
        }
        // Same status re-applies in place (refreshes metrics only).
        for ($i = min($current + 1, $to); $i <= $to; $i++) {
            $this->transition($run, $chain[$i], $i === $to ? $meta : []);
        }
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
