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
        Schema::table('pipeline_settings', function (Blueprint $table) {
            $table->boolean('ocr_enabled')->default(true);
            $table->boolean('herbascan_enabled')->default(true);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('pipeline_settings', function (Blueprint $table) {
            $table->dropColumn(['ocr_enabled', 'herbascan_enabled']);
        });
    }
};
