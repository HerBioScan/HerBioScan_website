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
        Schema::create('species_future_projections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('species_distribution_model_id')
                ->constrained()
                ->cascadeOnDelete();

            // e.g. "gfdl-esm4_ssp126_2011-2040" -- matches sdm_pipeline's
            // config.R future_scenario_name(). No bounds column: future
            // rasters share the same STUDY_EXTENT/TARGET_CRS grid as the
            // parent species' current-climate raster.
            $table->string('scenario_name');
            $table->string('gcm');
            $table->string('ssp');
            $table->string('period');
            $table->string('continuous_tif_path');

            $table->timestamps();

            $table->unique(['species_distribution_model_id', 'scenario_name']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('species_future_projections');
    }
};
