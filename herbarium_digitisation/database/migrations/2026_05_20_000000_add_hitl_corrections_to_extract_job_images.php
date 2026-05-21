<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->smallInteger('manual_rotation')->nullable()->after('normalized_rotation');
            $table->string('user_override_decision', 20)->nullable()->after('accepted_for_submission');
        });
    }

    public function down(): void
    {
        Schema::table('extract_job_images', function (Blueprint $table) {
            $table->dropColumn(['manual_rotation', 'user_override_decision']);
        });
    }
};
