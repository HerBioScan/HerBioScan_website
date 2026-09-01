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
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->string('title', length: 255)->nullable()->after('source_filename');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->dropColumn('title');
        });
    }
};
