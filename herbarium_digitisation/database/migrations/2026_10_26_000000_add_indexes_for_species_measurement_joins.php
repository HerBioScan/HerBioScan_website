<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            // Species gallery: thumbnails/sheet counts/measurement joins all
            // filter on plant_id. Postgres doesn't auto-index FK columns, so
            // this was a sequential scan on every species page load.
            $table->index('plant_id', 'idx_herbarium_sheets_plant_id');
        });

        Schema::table('plant_measurements', function (Blueprint $table) {
            // Measurement aggregation joins plant_measurements -> extract_job_images
            // on job_id for every species-gallery and species-detail request.
            $table->index('job_id', 'idx_plant_measurements_job_id');
        });
    }

    public function down(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropIndex('idx_herbarium_sheets_plant_id');
        });

        Schema::table('plant_measurements', function (Blueprint $table) {
            $table->dropIndex('idx_plant_measurements_job_id');
        });
    }
};
