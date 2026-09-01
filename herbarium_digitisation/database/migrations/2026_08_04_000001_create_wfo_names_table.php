<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        DB::statement('CREATE EXTENSION IF NOT EXISTS citext');

        Schema::create('wfo_names', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('scientific_name');
            $table->string('authorship')->nullable();
            $table->string('rank')->nullable();
            $table->string('genus')->nullable();
            $table->string('specific_epithet')->nullable();
        });

        // citext gives case-insensitive `=` comparisons without touching query code
        DB::statement('ALTER TABLE wfo_names ALTER COLUMN scientific_name TYPE citext');
        DB::statement('ALTER TABLE wfo_names ALTER COLUMN genus TYPE citext');
        DB::statement('ALTER TABLE wfo_names ALTER COLUMN specific_epithet TYPE citext');

        Schema::table('wfo_names', function (Blueprint $table) {
            $table->index('scientific_name');
            $table->index(['genus', 'specific_epithet']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wfo_names');
    }
};
