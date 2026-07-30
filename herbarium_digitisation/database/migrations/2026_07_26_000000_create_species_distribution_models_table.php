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
        Schema::create('species_distribution_models', function (Blueprint $table) {
            $table->id();
            $table->foreignId('plant_id')->nullable()
                ->constrained('plant_species', 'plant_id')
                ->cascadeOnDelete();
            $table->string('species_slug')->unique();
            $table->string('species_binomial');

            // Method A + B share the geographic bounds of the source raster.
            $table->json('bounds')->nullable();

            // Method B: raw analytical GeoTIFF, rendered client-side.
            $table->string('continuous_tif_path')->nullable();
            $table->string('binary_tss_tif_path')->nullable();
            $table->string('binary_roc_tif_path')->nullable();
            $table->string('uncertainty_tif_path')->nullable();

            $table->float('ensemble_auc')->nullable();
            $table->float('ensemble_tss')->nullable();
            $table->json('metrics')->nullable();
            $table->dateTime('model_generated_at')->nullable();

            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('species_distribution_models');
    }
};
