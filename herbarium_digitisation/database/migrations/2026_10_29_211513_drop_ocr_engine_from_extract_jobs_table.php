<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * GLM has been the only OCR engine for a while; the column was kept as an
     * audit field but never read anywhere, so it's being dropped outright.
     */
    public function up(): void
    {
        Schema::table('extract_jobs', function (Blueprint $table) {
            $table->dropColumn('ocr_engine');
        });
    }

    public function down(): void
    {
        Schema::table('extract_jobs', function (Blueprint $table) {
            $table->string('ocr_engine', 32)->default('glm')->after('ocr_status');
        });
    }
};
