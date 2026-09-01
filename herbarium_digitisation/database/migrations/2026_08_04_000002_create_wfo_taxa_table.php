<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('wfo_taxa', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('name_id')->unique();

            $table->foreign('name_id')->references('id')->on('wfo_names')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wfo_taxa');
    }
};
