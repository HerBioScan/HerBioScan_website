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
        Schema::create('ocr_annotations', function (Blueprint $table) {
            $table->id('annotation_id');
            $table->string('source_filename', length: 255)->nullable();
            $table->longText('raw_ocr_text');
            $table->string('reference_image_path', length: 255)->nullable();
            $table->json('edited_details')->nullable();

            $table->foreignId('annotator_id')
                  ->references('user_id')
                  ->on('users')
                  ->cascadeOnDelete();

            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('ocr_annotations');
    }
};
