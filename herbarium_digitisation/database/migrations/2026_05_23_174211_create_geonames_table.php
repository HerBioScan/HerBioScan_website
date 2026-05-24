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
        Schema::create('geonames', function (Blueprint $table) {
            $table->unsignedBigInteger('geoname_id')->primary();
            $table->string('name', 200);
            $table->string('ascii_name', 200)->nullable();
            $table->decimal('latitude', 10, 7)->nullable();
            $table->decimal('longitude', 10, 7)->nullable();
            $table->char('feature_class', 1)->nullable();
            $table->string('feature_code', 10)->nullable();
            $table->char('country_code', 2)->nullable();
            $table->string('admin1_code', 20)->nullable();
            $table->string('admin2_code', 80)->nullable();
            $table->unsignedBigInteger('population')->default(0);
            $table->integer('elevation')->nullable();
            $table->string('timezone', 40)->nullable();

            $table->index(['name', 'country_code'], 'idx_geonames_name_country');
            $table->index('feature_class', 'idx_geonames_feature_class');
            $table->index('country_code', 'idx_geonames_country');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('geonames');
    }
};
