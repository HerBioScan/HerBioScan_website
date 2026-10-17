<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            // Box corrections waiting to be re-segmented (review_status = needs_resegment):
            // [{component_id|null, class_id, bbox:[x1,y1,x2,y2], by:user_id}]. Only these boxes are
            // sent to HerbaScan, so untouched components are never re-run.
            $table->json('pending_boxes')->nullable();

            // Set while a re-segment request is in flight (review_status = resegmenting); the
            // callback finds its sheets by this id, and a replayed or stale callback finds none.
            $table->string('resegment_request_id', 64)->nullable();
            $table->timestamp('resegment_requested_at')->nullable();

            // Why the last request for this sheet failed (the boxes stay staged to try again).
            $table->text('resegment_error')->nullable();

            $table->index('resegment_request_id');
        });
    }

    public function down(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->dropIndex(['resegment_request_id']);
            $table->dropColumn(['pending_boxes', 'resegment_request_id', 'resegment_requested_at', 'resegment_error']);
        });
    }
};
