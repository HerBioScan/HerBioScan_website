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
        Schema::create('wfo_import_runs', function (Blueprint $table) {
            $table->id();

            $table->unsignedBigInteger('initiated_by')->nullable();
            $table->foreign('initiated_by')->references('user_id')->on('users')->onDelete('set null');

            $table->string('source_directory');
            $table->string('genus')->default('Dipterocarpus');

            $table->enum('status', [
                'pending',
                'filtering',
                'importing',
                'completed',
                'failed',
            ])->default('pending');

            $table->unsignedInteger('name_count')->nullable();
            $table->unsignedInteger('taxon_count')->nullable();
            $table->unsignedInteger('synonym_count')->nullable();

            $table->text('error_message')->nullable();

            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();

            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('wfo_import_runs');
    }
};
