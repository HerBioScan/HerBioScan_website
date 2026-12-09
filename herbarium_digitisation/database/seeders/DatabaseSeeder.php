<?php

namespace Database\Seeders;

use App\Models\User;
// use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     */
    public function run(): void
    {

        $this->call([
            GeonamesSeeder::class,
            WfoSeeder::class,
            UsersSeeder::class,
            InstitutionsSeeder::class,
            PlantSpeciesSeeder::class,
            SpeciesAttributeSeeder::class,
            HerbariumSheetsSeeder::class,
            ImagelessSpeciesSheetsSeeder::class,
            FieldPhotosSeeder::class,
            AssociatedSpeciesSeeder::class,
            InferencesSeeder::class,
            ExtractJobSeeder::class,
            //PlantMeasurementSeeder::class,
            //DemoLeafMeasurementSeeder::class,
            IdentificationRequestSeeder::class,
            RealDigitisationJobSeeder::class,
        ]);
    }
}
