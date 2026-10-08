<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // plant_id was required by the original schema, but that blocks
        // ingestion outright whenever the OCR'd species text doesn't resolve
        // against World Flora Online (see HerbariumSheetIngestionService::
        // publishFromImage()) - a sheet should still be created so it can be
        // corrected later, matching how institution_id was already relaxed
        // in add_herbarium_sheet_linkage_columns. No doctrine/dbal in this
        // project, so this can't use Blueprint::change().
        DB::statement('ALTER TABLE herbarium_sheets ALTER COLUMN plant_id DROP NOT NULL');
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        DB::statement('ALTER TABLE herbarium_sheets ALTER COLUMN plant_id SET NOT NULL');
    }
};
