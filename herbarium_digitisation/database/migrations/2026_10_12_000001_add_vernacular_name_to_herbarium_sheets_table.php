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
            // Common/local name extracted alongside the other canonical OCR
            // fields (see digitisation_pipeline/app/config.py FIELDS) - the
            // printed label template already has a dedicated "Vern. Name:"
            // line, so this is a first-class field, not free text buried in
            // plant_description like it was before.
            $table->string('vernacular_name')->nullable();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropColumn('vernacular_name');
        });
    }
};
