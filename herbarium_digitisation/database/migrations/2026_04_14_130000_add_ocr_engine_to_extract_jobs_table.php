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
        Schema::table('extract_jobs', function (Blueprint $table) {
            $table->string('ocr_engine', 32)->default('tesseract')->after('ocr_status');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('extract_jobs', function (Blueprint $table) {
            $table->dropColumn('ocr_engine');
        });
    }
};
