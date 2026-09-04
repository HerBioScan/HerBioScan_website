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
        Schema::table('pcd_images', function (Blueprint $table) {
            // Relative folder path from webkitRelativePath at upload time
            // (e.g. "batch_2026-09/site_a"). Null for images added via the
            // plain multi-file "Upload" picker, which carries no folder.
            $table->string('upload_folder', length: 255)->nullable()->after('original_filename');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('pcd_images', function (Blueprint $table) {
            $table->dropColumn('upload_folder');
        });
    }
};
