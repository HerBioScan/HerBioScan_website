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
        Schema::create('pcd_images', function (Blueprint $table) {
            $table->id('image_id');
            $table->string('original_filename', length: 255);
            $table->string('storage_path', length: 255);
            $table->string('display_path', length: 255)->nullable();
            $table->string('thumbnail_path', length: 255)->nullable();
            $table->unsignedInteger('width');
            $table->unsignedInteger('height');
            $table->enum('split', ['train', 'val', 'test'])->nullable();

            $table->foreignId('uploaded_by')
                ->references('user_id')
                ->on('users')
                ->cascadeOnDelete();

            $table->timestamps();
        });

        Schema::create('pcd_annotations', function (Blueprint $table) {
            $table->id('annotation_id');

            $table->foreignId('pcd_image_id')
                ->references('image_id')
                ->on('pcd_images')
                ->cascadeOnDelete();

            $table->unsignedTinyInteger('class_id');
            $table->decimal('x_center', 8, 6);
            $table->decimal('y_center', 8, 6);
            $table->decimal('width', 8, 6);
            $table->decimal('height', 8, 6);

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
        Schema::dropIfExists('pcd_annotations');
        Schema::dropIfExists('pcd_images');
    }
};
