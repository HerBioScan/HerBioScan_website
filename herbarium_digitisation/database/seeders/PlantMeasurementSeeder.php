<?php

namespace Database\Seeders;

use App\Models\ExtractJob;
use App\Models\PlantMeasurement;
use Illuminate\Database\Seeder;

class PlantMeasurementSeeder extends Seeder
{
    public function run(): void
    {
        $measurements = [
            [
                'component_name'      => 'leaf',
                'component_type'      => 'whole_leaf',
                'perimeter'           => 15.2,
                'area'                => 44.8,
                'bbox_min_long_side'  => 9.5,
                'bbox_min_short_side' => 4.6,
                'units'               => 1,
                'conversion_factor'   => 2.0,
                'aspect_ratio'        => '2.06',
            ],
            [
                'component_name'      => 'leaf',
                'component_type'      => 'whole_leaf',
                'perimeter'           => 18.7,
                'area'                => 52.3,
                'bbox_min_long_side'  => 10.8,
                'bbox_min_short_side' => 5.1,
                'units'               => 1,
                'conversion_factor'   => 2.0,
                'aspect_ratio'        => '2.12',
            ],
        ];

        ExtractJob::where('status', 'completed')
            ->orderBy('job_id')
            ->take(count($measurements))
            ->get()
            ->each(function (ExtractJob $job, int $i) use ($measurements) {
                PlantMeasurement::create($measurements[$i] + ['job_id' => $job->job_id]);
            });
    }
}
