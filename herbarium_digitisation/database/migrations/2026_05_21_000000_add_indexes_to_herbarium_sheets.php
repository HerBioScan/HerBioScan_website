<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            // Map page: WHERE latitude IS NOT NULL AND longitude IS NOT NULL
            // Composite index lets MySQL skip rows that have NULLs in either column.
            $table->index(['latitude', 'longitude'], 'idx_coords');

            // Stats + slicer filter: WHERE country = ? and GROUP BY country
            $table->index('country', 'idx_country');

            // Stats: GROUP BY family_name ORDER BY count DESC
            $table->index('family_name', 'idx_family_name');

            // Stats: GROUP BY collector_name ORDER BY count DESC
            $table->index('collector_name', 'idx_collector_name');

            // Stats: WHERE collection_date IS NOT NULL (YEAR() wrapper still prevents
            // full index seek for the group-by, but the NOT NULL filter benefits)
            $table->index('collection_date', 'idx_collection_date');

            // Stats + dashboard: WHERE sheet_thumbnail_path IS NOT NULL
            $table->index('sheet_thumbnail_path', 'idx_thumbnail_path');
        });
    }

    public function down(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropIndex('idx_coords');
            $table->dropIndex('idx_country');
            $table->dropIndex('idx_family_name');
            $table->dropIndex('idx_collector_name');
            $table->dropIndex('idx_collection_date');
            $table->dropIndex('idx_thumbnail_path');
        });
    }
};
