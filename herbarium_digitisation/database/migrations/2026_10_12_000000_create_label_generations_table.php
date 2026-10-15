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
        // One row per PDF a user actually downloads from /labels. sheet_id is
        // nullable because mode 2 (manual entry) generates a label for a
        // specimen that may not exist as a herbarium_sheets row at all.
        // field_values snapshots exactly what was printed at that moment, so
        // the history stays accurate even if the underlying sheet is edited
        // or deleted afterward. Immutable once written, like
        // herbarium_sheet_edits.
        Schema::create('label_generations', function (Blueprint $table) {
            $table->id('generation_id');

            $table->foreignId('sheet_id')
                  ->nullable()
                  ->references('sheet_id')
                  ->on('herbarium_sheets')
                  ->nullOnDelete();

            $table->foreignId('generated_by')
                  ->nullable()
                  ->references('user_id')
                  ->on('users')
                  ->nullOnDelete();

            $table->string('species_name')->nullable();
            $table->jsonb('field_values');
            $table->string('size_preset');
            $table->decimal('output_width_mm', 6, 2);
            $table->decimal('output_height_mm', 6, 2);
            $table->timestamp('generated_at')->useCurrent();

            $table->index(['generated_by', 'generated_at']);
            $table->index('sheet_id');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('label_generations');
    }
};
