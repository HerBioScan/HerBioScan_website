<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The single `fds_staff` role is split into `junior_botanist` and
     * `senior_botanist`. Existing staff start as junior; an admin promotes.
     */
    public function up(): void
    {
        DB::table('users')->where('role', 'fds_staff')->update(['role' => 'junior_botanist']);

        Schema::table('users', function (Blueprint $table) {
            $table->string('role')->default('junior_botanist')->change();
        });
    }

    public function down(): void
    {
        DB::table('users')
            ->whereIn('role', ['junior_botanist', 'senior_botanist'])
            ->update(['role' => 'fds_staff']);

        Schema::table('users', function (Blueprint $table) {
            $table->string('role')->default('fds_staff')->change();
        });
    }
};
