<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('geoname_alternate_names', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('geoname_id');
            $table->string('alternate_name');

            $table->foreign('geoname_id')->references('geoname_id')->on('geonames')->cascadeOnDelete();
        });

        // citext gives case-insensitive `=` comparisons without touching query code
        DB::statement('ALTER TABLE geoname_alternate_names ALTER COLUMN alternate_name TYPE citext');

        Schema::table('geoname_alternate_names', function (Blueprint $table) {
            $table->index('alternate_name');
        });

        DB::statement('CREATE INDEX geoname_alternate_names_trgm_idx ON geoname_alternate_names USING gin (alternate_name gin_trgm_ops)');
    }

    public function down(): void
    {
        Schema::dropIfExists('geoname_alternate_names');
    }
};
