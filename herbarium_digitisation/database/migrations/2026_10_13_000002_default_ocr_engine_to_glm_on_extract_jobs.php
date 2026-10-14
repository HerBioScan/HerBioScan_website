<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * GLM is now the only OCR engine; the column stays as an audit field.
     */
    public function up(): void
    {
        DB::table('extract_jobs')->update(['ocr_engine' => 'glm']);

        Schema::table('extract_jobs', function (Blueprint $table) {
            $table->string('ocr_engine', 32)->default('glm')->change();
        });
    }

    public function down(): void
    {
        Schema::table('extract_jobs', function (Blueprint $table) {
            $table->string('ocr_engine', 32)->default('tesseract')->change();
        });
    }
};
