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
        DB::statement('ALTER TABLE ocr_annotations RENAME COLUMN reference_image_path TO original_image_path');

        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->string('concat_image_path', length: 255)->nullable()->after('original_image_path');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->dropColumn('concat_image_path');
        });

        DB::statement('ALTER TABLE ocr_annotations RENAME COLUMN original_image_path TO reference_image_path');
    }
};
