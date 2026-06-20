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
                    'image_path'        => 'herbarium-sheets/originals/02565798.jpg',
                    'status'            => 'completed',
                    'predicted_species' => 'Eucalyptus globulus',
                    'confidence'        => 91.23,
                    'created_at'        => Carbon::now()->subDays(3),
                    'updated_at'        => Carbon::now()->subDays(3)->addMinutes(2),
                ],
                'predictions' => [
                    ['species' => 'Eucalyptus globulus',      'confidence' => 91.23, 'rank' => 1, 'class_index' => 42],
                    ['species' => 'Eucalyptus camaldulensis', 'confidence' => 5.14,  'rank' => 2, 'class_index' => 38],
                    ['species' => 'Eucalyptus viminalis',     'confidence' => 2.88,  'rank' => 3, 'class_index' => 55],
                    ['species' => 'Eucalyptus nitens',        'confidence' => 0.50,  'rank' => 4, 'class_index' => 48],
                    ['species' => 'Eucalyptus delegatensis',  'confidence' => 0.25,  'rank' => 5, 'class_index' => 35],
                ],
            ],
            [
                'data' => [
                    'image_path'        => 'herbarium-sheets/originals/02566232.jpg',
                    'status'            => 'completed',
                    'predicted_species' => 'Acacia melanoxylon',
                    'confidence'        => 78.40,
                    'created_at'        => Carbon::now()->subDays(2),
                    'updated_at'        => Carbon::now()->subDays(2)->addMinutes(3),
                ],
                'predictions' => [
                    ['species' => 'Acacia melanoxylon', 'confidence' => 78.40, 'rank' => 1, 'class_index' => 10],
                    ['species' => 'Acacia dealbata',    'confidence' => 14.72, 'rank' => 2, 'class_index' => 7],
                    ['species' => 'Acacia mearnsii',    'confidence' => 5.61,  'rank' => 3, 'class_index' => 9],
                    ['species' => 'Acacia pycnantha',   'confidence' => 1.02,  'rank' => 4, 'class_index' => 12],
                    ['species' => 'Acacia longifolia',  'confidence' => 0.25,  'rank' => 5, 'class_index' => 11],
                ],
            ],
            [
                'data' => [
                    'image_path'        => 'herbarium-sheets/originals/02565862.jpg',
                    'status'            => 'completed',
                    'predicted_species' => 'Banksia serrata',
                    'confidence'        => 63.10,
                    'created_at'        => Carbon::now()->subDay(),
                    'updated_at'        => Carbon::now()->subDay()->addMinutes(2),
                ],
                'predictions' => [
                    ['species' => 'Banksia serrata',      'confidence' => 63.10, 'rank' => 1, 'class_index' => 21],
                    ['species' => 'Banksia integrifolia', 'confidence' => 22.35, 'rank' => 2, 'class_index' => 19],
                    ['species' => 'Banksia marginata',    'confidence' => 11.05, 'rank' => 3, 'class_index' => 20],
                    ['species' => 'Banksia spinulosa',    'confidence' => 2.10,  'rank' => 4, 'class_index' => 22],
                    ['species' => 'Banksia ericifolia',   'confidence' => 1.40,  'rank' => 5, 'class_index' => 18],
                ],
            ],
            [
                'data' => [
                    'image_path'        => 'herbarium-sheets/originals/02565864.jpg',
                    'status'            => 'corrected',
                    'predicted_species' => 'Grevillea robusta',
                    'confidence'        => 54.20,
                    'is_corrected'      => true,
                    'corrected_species' => 'Grevillea banksii',
                    'correction_note'   => 'Flower colour and leaf morphology match G. banksii.',
                    'corrected_at'      => Carbon::now()->subHours(12),
                    'created_at'        => Carbon::now()->subDays(2),
                    'updated_at'        => Carbon::now()->subHours(12),
                ],
                'predictions' => [
                    ['species' => 'Grevillea robusta',   'confidence' => 54.20, 'rank' => 1, 'class_index' => 67],
                    ['species' => 'Grevillea banksii',   'confidence' => 31.80, 'rank' => 2, 'class_index' => 62],
                    ['species' => 'Grevillea juniperina', 'confidence' => 9.40,  'rank' => 3, 'class_index' => 70],
                    ['species' => 'Grevillea speciosa',  'confidence' => 3.20,  'rank' => 4, 'class_index' => 71],
                    ['species' => 'Grevillea alpina',    'confidence' => 1.40,  'rank' => 5, 'class_index' => 61],
                ],
            ],
            [
                'data' => [
                    'image_path'        => 'herbarium-sheets/originals/02565866.jpg',
                    'status'            => 'corrected',
                    'predicted_species' => 'Pteridium esculentum',
                    'confidence'        => 88.10,
                    'is_corrected'      => true,
                    'corrected_species' => 'Dicksonia antarctica',
                    'correction_note'   => 'Confirmed tree fern — Dicksonia, not Pteridium.',
                    'corrected_at'      => Carbon::now()->subHours(6),
                    'created_at'        => Carbon::now()->subDays(1),
                    'updated_at'        => Carbon::now()->subHours(6),
                ],
                'predictions' => [
                    ['species' => 'Pteridium esculentum', 'confidence' => 88.10, 'rank' => 1, 'class_index' => 102],
                    ['species' => 'Dicksonia antarctica', 'confidence' => 8.50,  'rank' => 2, 'class_index' => 31],
                    ['species' => 'Blechnum nudum',       'confidence' => 1.90,  'rank' => 3, 'class_index' => 25],
                    ['species' => 'Todea barbara',        'confidence' => 1.20,  'rank' => 4, 'class_index' => 105],
                    ['species' => 'Gleichenia dicarpa',   'confidence' => 0.30,  'rank' => 5, 'class_index' => 55],
                ],
            ],
        ];

        foreach ($requests as $scenario) {
            $request = IdentificationRequest::create($scenario['data']);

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
