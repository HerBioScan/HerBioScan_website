<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * sheet_original_path is, despite its name, populated with the
     * colour-corrected path when one exists (see HerbariumSheetIngestionService) -
     * changing that now would ripple into every other page that already
     * relies on it resolving to the "best" image. This column instead holds
     * the true pre-correction original, so pages that want to offer an
     * original/corrected toggle have both available.
     */
    public function up(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->string('sheet_uncorrected_path', 255)->nullable()->after('sheet_original_path');
        });
    }

    public function down(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropColumn('sheet_uncorrected_path');
        });
    }
};
