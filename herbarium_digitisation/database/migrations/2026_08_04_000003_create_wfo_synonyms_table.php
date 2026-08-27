<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('wfo_synonyms', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('taxon_id');
            $table->string('name_id');

            $table->index('taxon_id');
            $table->index('name_id');

            // No FK on taxon_id: a name once classified under this genus can now be
            // a synonym of an accepted taxon in a different genus, which a
            // genus-scoped import won't have loaded into wfo_taxa. Resolves fully
            // once the full WFO backbone is loaded instead of a genus subset.
            $table->foreign('name_id')->references('id')->on('wfo_names')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wfo_synonyms');
    }
};
