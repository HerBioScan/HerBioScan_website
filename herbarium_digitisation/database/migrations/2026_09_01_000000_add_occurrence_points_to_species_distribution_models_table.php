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
        Schema::table('species_distribution_models', function (Blueprint $table) {
            // Training occurrence points ([lat, lon] pairs) exported by
            // sdm_pipeline's 10_export_web_assets.R, overlaid on the
            // suitability raster client-side.
            $table->json('occurrence_points')->nullable()->after('bounds');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('species_distribution_models', function (Blueprint $table) {
            $table->dropColumn('occurrence_points');
        });
    }
};
