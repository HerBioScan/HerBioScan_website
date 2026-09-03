<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->foreignId('source_image_id')
                ->nullable()
                ->unique()
                ->constrained('extract_job_images', 'image_id')
                ->nullOnDelete();
            $table->string('institution_name')->nullable();
        });

        // institution_id is required by the original schema, but this feature
        // publishes OCR'd institution names as free text (institution_name)
        // without matching/creating institutions rows yet -- relax the FK so
        // sheets can be created without one. No doctrine/dbal in this project,
        // so this can't use Blueprint::change().
        DB::statement('ALTER TABLE herbarium_sheets ALTER COLUMN institution_id DROP NOT NULL');
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::statement('ALTER TABLE herbarium_sheets ALTER COLUMN institution_id SET NOT NULL');

        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropConstrainedForeignId('source_image_id');
            $table->dropColumn('institution_name');
        });
    }
};
