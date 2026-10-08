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
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            // Free-text columns fed by the manual annotation tool's
            // canonical fields that have no existing home on this table.
            // Stored as plain strings (not parsed into e.g. lat/lng floats)
            // since they come straight from human-corrected OCR text and
            // this table's existing latitude/longitude columns already
            // serve the map feature - this is a separate, additive field.
            $table->string('genus')->nullable();
            $table->string('region')->nullable();
            $table->string('elevation')->nullable();
            $table->string('coordinates')->nullable();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropColumn(['genus', 'region', 'elevation', 'coordinates']);
        });
    }
};
