<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

/**
 * Real data only, for figures and papers:
 *
 *   php artisan migrate:fresh --seed --seeder=PaperFigureSeeder
 *
 * Measurements come solely from RealDigitisationJobSeeder (33 real Herbascan jobs replayed from
 * database/data/real_jobs/jobs.json: the 30 "Dataset30" jobs and the 3 "figure-" jobs, the reviewed
 * D. oblongifolius and D. confertus sheets of the paper figure). Deliberately NOT run, because they invent data:
 *   - PlantMeasurementSeeder      hand-typed rows attached to the first two completed jobs
 *   - DemoLeafMeasurementSeeder   fake() leaf sizes, one fake completed job per sheet
 *   - ExtractJobSeeder            hand-written example jobs (fake OCR text, random file sizes); no
 *                                 measurements, but it would put fake jobs in the job history and
 *                                 feed PlantMeasurementSeeder
 * Also left out as not needed: field photos, associated species, inferences, identification
 * requests, geonames.
 *
 * The herbarium sheets from HerbariumSheetsSeeder (500, GBIF records) and FigureSpeciesSheetsSeeder (all
 * the GBIF sheets of D. oblongifolius and D. confertus) carry no measurements; they only give the
 * specimens/map something to show next to the measured ones.
 */
class PaperFigureSeeder extends Seeder
{
    public function run(): void
    {
        $this->call([
            WfoSeeder::class,                // taxonomy the species resolver checks names against
            UsersSeeder::class,              // test@example.com owns the replayed jobs (also adds 2 random factory users)
            InstitutionsSeeder::class,       // herbarium_sheets.institution_id
            PlantSpeciesSeeder::class,       // herbarium_sheets.plant_id
            SpeciesAttributeSeeder::class,   // literature trait labels (ground_truth.json), used by the species filters
            HerbariumSheetsSeeder::class,
            FigureSpeciesSheetsSeeder::class, // every GBIF sheet of D. oblongifolius and D. confertus, for the map
            ImagelessSpeciesSheetsSeeder::class, // after the figure species: its "already seeded" check looks for image-less sheets
            RealDigitisationJobSeeder::class,
        ]);
    }
}
