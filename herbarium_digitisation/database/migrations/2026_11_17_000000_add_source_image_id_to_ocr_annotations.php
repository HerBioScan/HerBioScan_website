<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * An annotation draft opened on a digitisation image whose metadata is not saved to the catalogue yet.
     * Saving it creates the herbarium_sheets row for that image.
     */
    public function up(): void
    {
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->foreignId('source_image_id')
                ->nullable()
                ->constrained('extract_job_images', 'image_id')
                ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->dropConstrainedForeignId('source_image_id');
        });
    }
};
