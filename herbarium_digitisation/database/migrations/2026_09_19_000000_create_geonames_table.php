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
        DB::statement('CREATE EXTENSION IF NOT EXISTS pg_trgm');

        Schema::create('geonames', function (Blueprint $table) {
            // GeoNames' own numeric id — used as our PK so re-imports and the
            // alternate-names table can reference it directly, no surrogate key.
            $table->unsignedBigInteger('geoname_id')->primary();
            $table->string('name');
            $table->string('ascii_name')->nullable();
            $table->decimal('latitude', 10, 7)->nullable();
            $table->decimal('longitude', 10, 7)->nullable();
            $table->string('feature_class', 1)->nullable();
            $table->string('feature_code', 10)->nullable();
            $table->string('country_code', 2)->nullable();
            $table->string('admin1_code', 20)->nullable();
            $table->string('admin2_code', 80)->nullable();
            $table->string('admin3_code', 20)->nullable();
            $table->string('admin4_code', 20)->nullable();
            $table->bigInteger('population')->nullable();
            $table->integer('elevation')->nullable();
            $table->integer('dem')->nullable();
            $table->string('timezone', 40)->nullable();
            $table->date('modification_date')->nullable();
        });

        // citext gives case-insensitive `=` comparisons without touching query code
        DB::statement('ALTER TABLE geonames ALTER COLUMN name TYPE citext');
        DB::statement('ALTER TABLE geonames ALTER COLUMN ascii_name TYPE citext');

        Schema::table('geonames', function (Blueprint $table) {
            $table->index('name');
            $table->index('ascii_name');
            $table->index('country_code');
        });

        // Trigram indexes back the fuzzy-match fallback in GeonamePlaceLookupService
        // (OCR misreads won't exact-match, but will share enough trigrams to rank highly).
        DB::statement('CREATE INDEX geonames_name_trgm_idx ON geonames USING gin (name gin_trgm_ops)');
        DB::statement('CREATE INDEX geonames_ascii_name_trgm_idx ON geonames USING gin (ascii_name gin_trgm_ops)');
    }

    public function down(): void
    {
        Schema::dropIfExists('geonames');
    }
};
