<?php

use App\Models\PlantMeasurement;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    /**
     * Herbascan's measurement rows were stored with component_type = NULL. The class (leaf_whole,
     * leaf_partial, ...) lives on the matching extract_job_components row (leaf_name = component_name
     * within a job), so copy it across. Only NULLs are touched; running it again changes nothing.
     */
    public function up(): void
    {
        PlantMeasurement::fillComponentTypes();
    }

    /** The data fix is not reversible: the old NULLs carried no information worth restoring. */
    public function down(): void {}
};
