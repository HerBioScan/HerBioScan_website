<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Records which part of collection_date is actually known - 'year',
     * 'month' or 'day' (null = assume day, i.e. every row written before
     * this column existed). collection_date itself still always holds a
     * full DATETIME (the column has no partial-date type), with day and/or
     * month padded to a fixed placeholder when the real value is only
     * known to year or month precision - this column is what lets a
     * display (e.g. a printed label) show "1985" or "Jun 1985" instead of
     * presenting that placeholder as if it were an observed day.
     */
    public function up(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->string('collection_date_precision', 10)->nullable()->after('collection_date');
        });
    }

    public function down(): void
    {
        Schema::table('herbarium_sheets', function (Blueprint $table) {
            $table->dropColumn('collection_date_precision');
        });
    }
};
