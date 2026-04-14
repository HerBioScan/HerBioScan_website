<?php

namespace Database\Seeders;

use App\Models\Institutions;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class InstitutionsSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $file = base_path('database/data/preserved_specimen_mock_data/institutions.json');
        $data = json_decode(file_get_contents($file), true);

        foreach ($data as $item) {
            Institutions::create([
                'institution_id' => $item['institution_id'],
                'institution_name' => $item['institution_name'],
                'address' => $item['address'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }
}
