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
        Schema::create('annotation_batches', function (Blueprint $table) {
            $table->id('batch_id');
            $table->string('name', length: 255);
            $table->unsignedInteger('total_entries')->default(0);

            $table->foreignId('owner_id')
                  ->references('user_id')
                  ->on('users')
                  ->cascadeOnDelete();

            $table->timestamps();
        });

        // Existing rows are finished single annotations, so they default to
        // 'done'; only rows created by a batch upload start as 'draft'.
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->unsignedBigInteger('batch_id')->nullable()->after('annotation_id');
            $table->string('status', length: 16)->default('done')->after('batch_id');

            $table->foreign('batch_id')
                  ->references('batch_id')
                  ->on('annotation_batches')
                  ->cascadeOnDelete();

            $table->unique(['batch_id', 'source_filename']);
            $table->index(['batch_id', 'status']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->dropForeign(['batch_id']);
            $table->dropUnique(['batch_id', 'source_filename']);
            $table->dropIndex(['batch_id', 'status']);
            $table->dropColumn(['batch_id', 'status']);
        });

        Schema::dropIfExists('annotation_batches');
    }
};
