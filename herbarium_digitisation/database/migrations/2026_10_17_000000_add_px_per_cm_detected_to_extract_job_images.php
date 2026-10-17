<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            // The scale HerbaScan read off the ruler, kept so a manual override can be reverted.
            $table->double('px_per_cm_detected')->nullable()->after('px_per_cm_source');
        });

        // Sheets ingested before this column existed still carry the detected scale in px_per_cm.
        DB::table('extract_job_images')
            ->where('px_per_cm_source', 'ruler')
            ->update(['px_per_cm_detected' => DB::raw('px_per_cm')]);
    }

    public function down(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->dropColumn('px_per_cm_detected');
        });
    }
};
