<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pcd_retrain_runs', function (Blueprint $table) {
            // Epochs the run was started with — shown in the table and reused by Retry.
            $table->unsignedSmallInteger('epochs')->default(100)->after('status');

            // Latest Herbascan step (baseline_eval|training|candidate_eval|completed).
            $table->string('step')->nullable()->after('epochs');

            // {epoch, total_epochs, metrics: {...}} while training.
            $table->json('progress')->nullable()->after('step');

            // {train: [ids], val: [ids], test: [ids]} exported into this run.
            $table->json('dataset_image_ids')->nullable()->after('dataset_export_summary');
        });
    }

    public function down(): void
    {
        Schema::table('pcd_retrain_runs', function (Blueprint $table) {
            $table->dropColumn(['epochs', 'step', 'progress', 'dataset_image_ids']);
        });
    }
};
