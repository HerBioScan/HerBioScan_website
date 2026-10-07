<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('identification_requests', function (Blueprint $table) {
            // Shared rows (e.g. seeded demo jobs) are visible to every user, read-only.
            $table->boolean('is_shared')->default(false)->after('user_id');
        });
    }

    public function down(): void
    {
        Schema::table('identification_requests', function (Blueprint $table) {
            $table->dropColumn('is_shared');
        });
    }
};
