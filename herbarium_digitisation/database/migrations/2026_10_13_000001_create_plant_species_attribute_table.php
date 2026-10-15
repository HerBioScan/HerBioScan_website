<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('plant_species_attribute', function (Blueprint $table) {
            $table->foreignId('plant_id')->references('plant_id')->on('plant_species')->cascadeOnDelete();
            $table->foreignId('attribute_id')->references('attribute_id')->on('species_attributes')->cascadeOnDelete();

            $table->primary(['plant_id', 'attribute_id']);
            $table->index('attribute_id', 'idx_psa_attribute_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('plant_species_attribute');
    }
};
