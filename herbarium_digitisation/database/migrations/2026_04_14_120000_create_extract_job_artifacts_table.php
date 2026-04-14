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
        Schema::create('extract_job_artifacts', function (Blueprint $table) {
            $table->id('artifact_id');

            $table->foreignId('job_id')
                ->references('job_id')
                ->on('extract_jobs')
                ->cascadeOnDelete();

            // Relative path reported by LeafMachine2 in the final callback.
            $table->string('source_path', 1024);
            // SHA-256 hex digest of source_path, used for MySQL-safe uniqueness.
            $table->string('source_path_hash', 64);
            $table->string('kind', 80)->nullable();
            $table->string('media_type', 40)->nullable();
            $table->string('extension', 20)->nullable();
            $table->string('mime_type', 120)->nullable();
            $table->unsignedBigInteger('source_size_bytes')->nullable();

            // Local durable storage details (Laravel-managed filesystem).
            $table->string('storage_disk', 80)->nullable();
            $table->string('storage_path', 1024)->nullable();
            $table->unsignedBigInteger('stored_size_bytes')->nullable();
            $table->string('storage_status', 20)->default('pending');
            $table->text('storage_error')->nullable();

            $table->timestamps();

            // Callback retries must not duplicate artifact records.
            $table->unique(['job_id', 'source_path_hash']);
            $table->index(['job_id', 'kind']);
            $table->index(['job_id', 'storage_status']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('extract_job_artifacts');
    }
};
