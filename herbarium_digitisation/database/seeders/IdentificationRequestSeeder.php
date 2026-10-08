<?php

namespace Database\Seeders;

use App\Models\IdentificationPrediction;
use App\Models\IdentificationRequest;
use Carbon\Carbon;
use Illuminate\Database\Seeder;

class IdentificationRequestSeeder extends Seeder
{
    public function run(): void
    {
        $requests = [
            [
                'data' => [
                    'image_path'        => 'identification_pipeline/seedars/uploads1.png',
                    'status'            => 'completed',
                    'predicted_species' => 'Dipterocarpus acutangulus',
                    'confidence'        => 99.34,
                    'heatmap_path'       => 'identification_pipeline/seedars/heatmaps1.png',
                    'created_at'        => Carbon::now()->subDays(3),
                    'updated_at'        => Carbon::now()->subDays(3)->addMinutes(2),
                ],
                'predictions' => [
                    ['species' => 'Dipterocarpus acutangulus', 'confidence' => 99.34, 'rank' => 1, 'class_index' => 0],
                    ['species' => 'Dipterocarpus alatus',          'confidence' => 0.24,  'rank' => 2, 'class_index' => 1],
                    ['species' => 'Dipterocarpus applanatus',     'confidence' => 0.17,  'rank' => 3, 'class_index' => 2],
                    ['species' => 'Dipterocarpus baudii',        'confidence' => 0.06,  'rank' => 4, 'class_index' => 3],
                    ['species' => 'Dipterocarpus borneensis',  'confidence' => 0.03,  'rank' => 5, 'class_index' => 4],
                ],
            ],
            [
                'data' => [
                    'image_path'        => 'identification_pipeline/seedars/uploads2.png',
                    'status'            => 'completed',
                    'predicted_species' => 'Dipterocarpus bourdillonii',
                    'confidence'        => 99.94,
                    'heatmap_path'       => 'identification_pipeline/seedars/heatmaps2.png',
                    'created_at'        => Carbon::now()->subDays(2),
                    'updated_at'        => Carbon::now()->subDays(2)->addMinutes(3),
                ],
                'predictions' => [
                    ['species' => 'Dipterocarpus bourdillonii', 'confidence' => 99.94, 'rank' => 1, 'class_index' => 5],
                    ['species' => 'Dipterocarpus caudifer',    'confidence' => 0.01, 'rank' => 2, 'class_index' => 6],
                    ['species' => 'Dipterocarpus chartaceus',    'confidence' => 0.01,  'rank' => 3, 'class_index' => 7],
                    ['species' => 'Dipterocarpus cinereus',   'confidence' => 0.00,  'rank' => 4, 'class_index' =>8],
                    ['species' => 'Dipterocarpus concavus',  'confidence' => 0.00,  'rank' => 5, 'class_index' => 9],
                ],
            ],
            [
                'data' => [
                    'image_path'        => 'identification_pipeline/seedars/failed.jpeg',
                    'status'            => 'failed',
                    'error_message'     => 'Image classified as invalid. Species prediction skipped.',
                    'created_at'        => Carbon::now()->subDay(),
                    'updated_at'        => Carbon::now()->subDay()->addMinutes(2),
                ],
                'predictions' => [
                    // No predictions for failed request
                ],
                
            ],
            
        
        ];

        foreach ($requests as $scenario) {
            // Seeded jobs are shared demo data: visible to every user, read-only.
            $request = IdentificationRequest::create([
                ...$scenario['data'],
                'is_shared' => true,
            ]);

            foreach ($scenario['predictions'] as $pred) {
                IdentificationPrediction::create([
                    'identification_request_id' => $request->id,
                    'species'                   => $pred['species'],
                    'confidence'                => $pred['confidence'],
                    'rank'                      => $pred['rank'],
                    'class_index'               => $pred['class_index'],
                ]);
            }
        }
    }
}
