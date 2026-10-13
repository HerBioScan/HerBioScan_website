<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('species_attributes', function (Blueprint $table) {
            $table->id('attribute_id');
            $table->string('name', 255)->unique();
            $table->string('category', 100)->nullable();
            $table->timestamps();

            $table->index('category', 'idx_species_attributes_category');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('species_attributes');
    }
};
