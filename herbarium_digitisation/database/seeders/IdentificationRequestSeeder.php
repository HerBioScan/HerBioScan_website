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
                    'predicted_species' => 'Sloanea grandiflora Sm.',
                    'confidence'        => 99.34,
                    'heatmap_path'       => 'identification_pipeline/seedars/heatmaps1.png',
                    'created_at'        => Carbon::now()->subDays(3),
                    'updated_at'        => Carbon::now()->subDays(3)->addMinutes(2),
                ],
                'predictions' => [
                    ['species' => 'Sloanea grandiflora Sm.',      'confidence' => 99.34, 'rank' => 1, 'class_index' => 121836],
                    ['species' => 'Sloanea eichleri K.Schum.',          'confidence' => 0.24,  'rank' => 2, 'class_index' => 121825],
                    ['species' => 'Sloanea guianensis (Aubl.) Benth.',     'confidence' => 0.17,  'rank' => 3, 'class_index' =>121841],
                    ['species' => 'Sloanea latifolia (Rich.) K.Schum.',        'confidence' => 0.06,  'rank' => 4, 'class_index' => 121854],
                    ['species' => 'Caryocar nuciferum L.',  'confidence' => 0.03,  'rank' => 5, 'class_index' => 61864],
                ],
            ],
            [
                'data' => [
                    'image_path'        => 'identification_pipeline/seedars/uploads2.png',
                    'status'            => 'completed',
                    'predicted_species' => 'Hydrocotyle umbellata L.',
                    'confidence'        => 99.94,
                    'heatmap_path'       => 'identification_pipeline/seedars/heatmaps2.png',
                    'created_at'        => Carbon::now()->subDays(2),
                    'updated_at'        => Carbon::now()->subDays(2)->addMinutes(3),
                ],
                'predictions' => [
                    ['species' => 'Hydrocotyle umbellata L.', 'confidence' => 99.94, 'rank' => 1, 'class_index' => 29586],
                    ['species' => 'Peperomia serpens (Sw.) Loudon',    'confidence' => 0.01, 'rank' => 2, 'class_index' => 253046],
                    ['species' => 'Peperomia pellucida (L.) Kunth',    'confidence' => 0.01,  'rank' => 3, 'class_index' => 252811],
                    ['species' => 'Pleurothallis ruscifolia (Jacq.) R.Br.',   'confidence' => 0.00,  'rank' => 4, 'class_index' =>237053],
                    ['species' => 'Piper peltatum L.',  'confidence' => 0.00,  'rank' => 5, 'class_index' => 254180],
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
