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
        Schema::create('inferences', function (Blueprint $table) {
            $table->id("inference_id");
            $table->string("inference_image_path", length:255)->nullable();
            $table->string("predicted_label", length:255)->nullable(); #remove the actual label cuz seems redudant
            $table->double("confidence_score", 10, 2)->nullable();
            // $table->foreignId('user_id')
            //       ->references("user_id")
            //       ->on("users")
            //       ->cascadeOnDelete();
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('inferences');
    }
};
