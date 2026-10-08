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
        // One row per save that actually changed the sheet (not per field) -
        // 'changes' holds every field touched in that save as
        // {column: {old, new}}, so a busy sheet doesn't multiply its row
        // count by however many fields a single correction happened to
        // touch. Immutable once written: this is the audit trail a
        // determinavit-style correction needs, so rows are never updated or
        // deleted alongside the sheet data they describe.
        Schema::create('herbarium_sheet_edits', function (Blueprint $table) {
            $table->id('edit_id');

            $table->foreignId('sheet_id')
                  ->references('sheet_id')
                  ->on('herbarium_sheets')
                  ->cascadeOnDelete();

            $table->foreignId('edited_by')
                  ->nullable()
                  ->references('user_id')
                  ->on('users')
                  ->nullOnDelete();

            $table->jsonb('changes');
            $table->timestamp('edited_at')->useCurrent();

            $table->index(['sheet_id', 'edited_at']);
        });

        // Cheap "has this been touched" tag for gallery badges, so listing
        // specimens doesn't need to join/aggregate herbarium_sheet_edits
        // just to show whether a sheet has any history at all.
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->timestamp('last_annotated_at')->nullable();
            $table->foreignId('last_annotated_by')
                  ->nullable()
                  ->references('user_id')
                  ->on('users')
                  ->nullOnDelete();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropConstrainedForeignId('last_annotated_by');
            $table->dropColumn('last_annotated_at');
        });

        Schema::dropIfExists('herbarium_sheet_edits');
    }
};
