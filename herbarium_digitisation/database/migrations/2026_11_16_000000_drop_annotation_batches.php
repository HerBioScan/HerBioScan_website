<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The batch-folder import is gone. Annotations that were created by a batch
 * stay as ordinary annotations (rows are kept, `status` included); only the
 * grouping — the batch table and ocr_annotations.batch_id — is removed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->dropForeign(['batch_id']);
            $table->dropUnique(['batch_id', 'source_filename']);
            $table->dropIndex(['batch_id', 'status']);
            $table->dropColumn('batch_id');
        });

        Schema::dropIfExists('annotation_batches');
    }

    public function down(): void
    {
        Schema::create('annotation_batches', function (Blueprint $table) {
            $table->id('batch_id');
            $table->string('name', length: 255);
            $table->unsignedInteger('total_entries')->default(0);
            $table->foreignId('owner_id')->references('user_id')->on('users')->cascadeOnDelete();
            $table->timestamps();
        });

        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->unsignedBigInteger('batch_id')->nullable()->after('annotation_id');
            $table->foreign('batch_id')->references('batch_id')->on('annotation_batches')->cascadeOnDelete();
            $table->unique(['batch_id', 'source_filename']);
            $table->index(['batch_id', 'status']);
        });
    }
};
