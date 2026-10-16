<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // One row per segmented component (any class) that Herbascan reports for a
        // sheet, ingested from Data/Components/<filename>.json. Pixel geometry is
        // authoritative; the cm columns are derived from it and the sheet's px_per_cm.
        Schema::create('extract_job_components', function (Blueprint $table) {
            $table->id('component_id');
            $table->foreignId('image_id')
                ->references('image_id')
                ->on('extract_job_images')
                ->cascadeOnDelete();

            $table->unsignedSmallInteger('class_id')->nullable();
            $table->string('class_name', 64)->nullable();
            $table->json('bbox_xyxy')->nullable();
            $table->json('polygon');
            $table->double('detector_score')->nullable();
            $table->double('segmentation_score')->nullable();

            // Set only for components that also have a plant_measurements row.
            $table->string('leaf_name', 255)->nullable();

            $table->double('area_px')->nullable();
            $table->double('perimeter_px')->nullable();
            $table->double('long_px')->nullable();
            $table->double('short_px')->nullable();
            $table->double('aspect_ratio')->nullable();
            $table->double('rotate_angle')->nullable();

            $table->double('area_cm2')->nullable();
            $table->double('perimeter_cm')->nullable();
            $table->double('long_cm')->nullable();
            $table->double('short_cm')->nullable();

            $table->string('source', 16)->default('model');   // model | human
            $table->string('status', 16)->default('pending'); // pending | confirmed | edited | deleted
            $table->foreignId('reviewed_by')->nullable()
                ->references('user_id')->on('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();

            $table->index(['image_id', 'status']);
        });

        Schema::table('extract_job_images', function (Blueprint $table) {
            // null = no review data (older job, or components could not be ingested).
            $table->string('review_status', 24)->nullable();

            // Sheet scale. null px_per_cm = no ruler found; px_per_cm_source = ruler | manual.
            $table->double('px_per_cm')->nullable();
            $table->string('px_per_cm_source', 16)->nullable();

            // The decoded frame (EXIF applied) the polygons live in.
            $table->unsignedInteger('analysis_width')->nullable();
            $table->unsignedInteger('analysis_height')->nullable();

            // Detections that never became a mask: [{class_id, class_name, bbox_xyxy, detector_score, reason}].
            $table->json('dropped_detections')->nullable();

            // Idempotency guard for ingest: once set, a replayed callback never re-touches this sheet's components.
            $table->timestamp('components_imported_at')->nullable();

            $table->foreignId('reviewed_by')->nullable()
                ->references('user_id')->on('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->dropConstrainedForeignId('reviewed_by');
            $table->dropColumn([
                'review_status', 'px_per_cm', 'px_per_cm_source', 'analysis_width',
                'analysis_height', 'dropped_detections', 'components_imported_at', 'reviewed_at',
            ]);
        });

        Schema::dropIfExists('extract_job_components');
    }
};
