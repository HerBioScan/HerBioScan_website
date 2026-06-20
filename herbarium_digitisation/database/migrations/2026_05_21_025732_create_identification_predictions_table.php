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
        Schema::create('identification_predictions', function (Blueprint $table) {

            $table->id();

            $table->foreignId('identification_request_id')
                ->constrained()
                ->cascadeOnDelete();

            $table->string('species');

            $table->float('confidence');

            $table->integer('rank');
            $table->integer('class_index');

            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('identification_predictions');
    }
};
