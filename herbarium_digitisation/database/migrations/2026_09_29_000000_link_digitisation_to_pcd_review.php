<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            // Raw YOLO detections Herbascan sends before segmentation runs —
            // same shape as PcdInferenceService::detect()'s return value.
            $table->json('detections_payload')->nullable()->after('corrected_path');

            // Set once the human-accepted boxes have been sent back to
            // Herbascan to resume this image's pipeline. Guards against
            // double-resume (e.g. re-verifying after editing boxes later).
            $table->timestamp('pcd_resumed_at')->nullable()->after('detections_payload');
        });

        Schema::table('pcd_images', function (Blueprint $table) {
            $table->enum('source', ['upload', 'digitisation'])->default('upload')->after('image_id');

            $table->foreignId('source_extract_job_image_id')
                ->nullable()
                ->unique()
                ->references('image_id')
                ->on('extract_job_images')
                ->nullOnDelete();

            // Human-approval checkpoint: an image only counts toward the
            // retrain threshold or gets exported once verified.
            $table->timestamp('verified_at')->nullable();

            $table->foreignId('verified_by')
                ->nullable()
                ->references('user_id')
                ->on('users')
                ->nullOnDelete();
        });

        // Digitisation jobs can be guest uploads (no user_id), and the boxes on
        // an imported image come from the detector rather than an annotator, so
        // neither owner column can stay NOT NULL.
        Schema::table('pcd_images', function (Blueprint $table) {
            $table->unsignedBigInteger('uploaded_by')->nullable()->change();
        });

        Schema::table('pcd_annotations', function (Blueprint $table) {
            $table->unsignedBigInteger('annotator_id')->nullable()->change();
        });

        Schema::table('pcd_retrain_runs', function (Blueprint $table) {
            // Verified-image count snapshot at run creation — baseline for
            // the next threshold check.
            $table->unsignedInteger('dataset_image_count_at_trigger')->nullable();
        });

        Schema::table('pipeline_settings', function (Blueprint $table) {
            // 0/null = auto-retrain trigger disabled.
            $table->unsignedInteger('pcd_retrain_threshold')->default(0);
        });
    }

    public function down(): void
    {
        Schema::table('pipeline_settings', function (Blueprint $table) {
            $table->dropColumn('pcd_retrain_threshold');
        });

        // uploaded_by / annotator_id stay nullable on rollback: restoring
        // NOT NULL would fail once guest-sourced rows exist.
        Schema::table('pcd_retrain_runs', function (Blueprint $table) {
            $table->dropColumn('dataset_image_count_at_trigger');
        });

        Schema::table('pcd_images', function (Blueprint $table) {
            $table->dropConstrainedForeignId('verified_by');
            $table->dropColumn('verified_at');
            $table->dropConstrainedForeignId('source_extract_job_image_id');
            $table->dropColumn('source');
        });

        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->dropColumn(['detections_payload', 'pcd_resumed_at']);
        });
    }
};
