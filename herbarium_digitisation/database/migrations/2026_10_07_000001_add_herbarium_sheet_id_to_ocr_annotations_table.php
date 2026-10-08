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
        Schema::table('ocr_annotations', function (Blueprint $table) {
            // Links an annotation opened from a specimen's gallery card back
            // to the herbarium_sheets row it should update on save. Nullable
            // because most annotations (manual uploads, batch jobs) have no
            // live specimen to sync to. Not unique: an existing done
            // annotation for a sheet is reused (find-first) rather than
            // enforced at the DB level, keeping room for re-annotation history.
            $table->foreignId('herbarium_sheet_id')
                  ->nullable()
                  ->after('annotation_id')
                  ->references('sheet_id')
                  ->on('herbarium_sheets')
                  ->nullOnDelete();

            $table->index('herbarium_sheet_id');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->dropForeign(['herbarium_sheet_id']);
            $table->dropIndex(['herbarium_sheet_id']);
            $table->dropColumn('herbarium_sheet_id');
        });
    }
};
