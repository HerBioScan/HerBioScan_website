<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Auto-resolved coordinates: as soon as OCR/LLM inference fills in
     * ner_output, OcrJobStateService hard-searches the geonames table by
     * region (then locality) and stores the result here - available
     * immediately, independent of whether/when a human reviews and saves
     * the image's editable details.
     */
    public function up(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->decimal('resolved_latitude', 10, 7)->nullable()->after('ner_output');
            $table->decimal('resolved_longitude', 10, 7)->nullable()->after('resolved_latitude');
            $table->string('resolved_location_source', 20)->nullable()->after('resolved_longitude');
        });
    }

    public function down(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->dropColumn(['resolved_latitude', 'resolved_longitude', 'resolved_location_source']);
        });
    }
};
