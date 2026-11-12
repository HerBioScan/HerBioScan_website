<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            // Copy of stored_path with EXIF applied and the user's rotation baked in; what OCR and HerbaScan read.
            $table->string('upright_path')->nullable()->after('stored_path');
        });
    }

    public function down(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->dropColumn('upright_path');
        });
    }
};
