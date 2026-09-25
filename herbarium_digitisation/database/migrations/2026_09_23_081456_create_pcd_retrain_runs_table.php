<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('pcd_retrain_runs', function (Blueprint $table) {
            $table->id();

            // UUID Laravel generates and Herbascan echoes back on every
            // callback/status/promote/discard call — mirrors
            // extract_jobs.external_job_id.
            $table->string('external_run_id')->unique();

            $table->enum('status', [
                'pending',
                'accepted',
                'running',
                'completed',
                'failed',
                'promoted',
                'discarded',
            ])->default('pending');

            $table->unsignedBigInteger('triggered_by')->nullable();
            $table->foreign('triggered_by')->references('user_id')->on('users')->onDelete('set null');

            $table->unsignedBigInteger('promoted_by')->nullable();
            $table->foreign('promoted_by')->references('user_id')->on('users')->onDelete('set null');

            // {train: n, val: n, test: n} at export time, for audit.
            $table->json('dataset_export_summary')->nullable();

            // yolov5 val results — {precision, recall, map50, map50_95, image_count, per_class}.
            $table->json('baseline_metrics')->nullable();
            $table->json('candidate_metrics')->nullable();

            // Captured by Herbascan at run start; echoed back on /promote to
            // detect a stale (already-superseded) baseline.
            $table->string('baseline_weights_sha256', 64)->nullable();

            // e.g. "candidates/candidate_<run_id>" (extension-less; both
            // .onnx/.pt live under it on the Herbascan side).
            $table->string('candidate_weights_path')->nullable();

            $table->text('error_message')->nullable();

            $table->timestamp('queued_at')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('failed_at')->nullable();
            $table->timestamp('promoted_at')->nullable();
            $table->timestamp('discarded_at')->nullable();

            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('pcd_retrain_runs');
    }
};
