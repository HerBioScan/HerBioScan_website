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
            UsersSeeder::class,
            InstitutionsSeeder::class,
            PlantSpeciesSeeder::class,
            HerbariumSheetsSeeder::class,
            FieldPhotosSeeder::class,
            AssociatedSpeciesSeeder::class,
            InferencesSeeder::class,
            ExtractJobSeeder::class,
            IdentificationRequestSeeder::class,
        ]);

        $this->command->call('herbarium:link-local-images');
    }
}
