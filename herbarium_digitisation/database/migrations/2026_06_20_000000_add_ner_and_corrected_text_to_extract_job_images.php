<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->json('ner_output')->nullable()->after('ocr_text');
            $table->longText('llm_corrected_text')->nullable()->after('ocr_llm_verified');
        });
    }

    public function down(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->dropColumn(['ner_output', 'llm_corrected_text']);
        });
    }
};
