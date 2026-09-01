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
        Schema::table('extract_jobs', function (Blueprint $table) {
            $table->string('cc_status', 20)->nullable()->after('iqc_failed_at');
            $table->unsignedInteger('corrected_images_count')->default(0)->after('cc_status');
            $table->unsignedInteger('skipped_images_count')->default(0)->after('corrected_images_count');
            $table->unsignedInteger('failed_images_count')->default(0)->after('skipped_images_count');
            $table->json('cc_summary')->nullable()->after('failed_images_count');
            $table->timestamp('cc_started_at')->nullable()->after('cc_summary');
            $table->timestamp('cc_completed_at')->nullable()->after('cc_started_at');
            $table->timestamp('cc_failed_at')->nullable()->after('cc_completed_at');
        });

        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->string('cc_status', 20)->default('pending')->after('accepted_for_submission');
            $table->string('cc_decision', 20)->nullable()->after('cc_status');
            $table->json('cc_reasons')->nullable()->after('cc_decision');
            $table->json('cc_metrics')->nullable()->after('cc_reasons');
            $table->json('cc_payload')->nullable()->after('cc_metrics');
            $table->timestamp('cc_checked_at')->nullable()->after('cc_payload');
            $table->string('corrected_path', 512)->nullable()->after('cc_checked_at');

            $table->index(['job_id', 'cc_status']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->dropIndex(['job_id', 'cc_status']);
            $table->dropColumn([
                'cc_status',
                'cc_decision',
                'cc_reasons',
                'cc_metrics',
                'cc_payload',
                'cc_checked_at',
                'corrected_path',
            ]);
        });

        Schema::table('extract_jobs', function (Blueprint $table) {
            $table->dropColumn([
                'cc_status',
                'corrected_images_count',
                'skipped_images_count',
                'failed_images_count',
                'cc_summary',
                'cc_started_at',
                'cc_completed_at',
                'cc_failed_at',
            ]);
        });
    }
};
