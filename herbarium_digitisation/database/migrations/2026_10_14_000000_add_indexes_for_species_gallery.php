<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('plant_species', function (Blueprint $table) {
            // Species gallery: ORDER BY scientific_name, WHERE scientific_name LIKE ?
            $table->index('scientific_name', 'idx_scientific_name');
        });

        Schema::table('herbarium_sheets', function (Blueprint $table) {
            // Specimens tab: ORDER BY created_at DESC, now paginated server-side.
            $table->index('created_at', 'idx_created_at');
        });
    }

    public function down(): void
    {
        Schema::table('plant_species', function (Blueprint $table) {
            $table->dropIndex('idx_scientific_name');
        });

        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropIndex('idx_created_at');
        });
    }
};
