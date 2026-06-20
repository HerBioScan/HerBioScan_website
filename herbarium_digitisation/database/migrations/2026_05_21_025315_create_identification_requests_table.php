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
        Schema::create('identification_requests', function (Blueprint $table) {

            $table->id();

            // uploaded image
            $table->string('image_path');

            // processing state
            $table->enum('status', [
                'pending',
                'processing',
                'completed',
                'failed',
                'corrected'
            ])->default('pending');

            // top prediction
            $table->string('predicted_species')->nullable();

            $table->float('confidence')->nullable();

            // gradcam
            $table->string('heatmap_path')->nullable();

            // error tracking
            $table->text('error_message')->nullable();

            // human correction
            $table->boolean('is_corrected')->default(false);

            $table->string('corrected_species')->nullable();

            $table->text('correction_note')->nullable();

            $table->unsignedBigInteger('corrected_by')->nullable();
            $table->foreign('corrected_by')->references('user_id')->on('users')->onDelete('set null');

            $table->timestamp('corrected_at')->nullable();

            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('identification_requests');
    }
};
