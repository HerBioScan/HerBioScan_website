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
        Schema::create('job_statuses', function (Blueprint $table) {
            $table->id();
            // e.g. identification, ocr, segmentation

            // status tracking
            $table->string('status')->default('pending');
            // pending | processing | completed | failed

            // input data (flexible for all pipelines)
            $table->json('input')->nullable();

            // output result (flexible)
            $table->json('result')->nullable();

            // file reference (optional but useful)
            $table->string('file_path')->nullable();

            $table->text('error')->nullable();

            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('job_statuses');
    }
};
