<?php

namespace Database\Seeders;

use App\Models\ExtractJob;
use App\Models\PlantMeasurement;
use Illuminate\Database\Seeder;

class PlantMeasurementSeeder extends Seeder
{
    public function run(): void
    {
        // One leaf sheet can yield several segmented components (whole leaf,
        // blade, petiole); each row here is one component measured off the
        // same source image for that job.
        $measurementsByJob = [
            [
                [
                    'component_name'      => 'leaf_1',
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
                    'component_name'      => 'leaf_1_blade',
                    'component_type'      => 'blade',
                    'perimeter'           => 13.9,
                    'area'                => 40.1,
                    'bbox_min_long_side'  => 9.1,
                    'bbox_min_short_side' => 4.3,
                    'units'               => 1,
                    'conversion_factor'   => 2.0,
                    'aspect_ratio'        => '2.12',
                ],
                [
                    'component_name'      => 'leaf_1_petiole',
                    'component_type'      => 'petiole',
                    'perimeter'           => 4.6,
                    'area'                => 1.8,
                    'bbox_min_long_side'  => 2.1,
                    'bbox_min_short_side' => 0.4,
                    'units'               => 1,
                    'conversion_factor'   => 2.0,
                    'aspect_ratio'        => '5.25',
                ],
            ],
            [
                [
                    'component_name'      => 'leaf_1',
                    'component_type'      => 'whole_leaf',
                    'perimeter'           => 18.7,
                    'area'                => 52.3,
                    'bbox_min_long_side'  => 10.8,
                    'bbox_min_short_side' => 5.1,
                    'units'               => 1,
                    'conversion_factor'   => 2.0,
                    'aspect_ratio'        => '2.12',
                ],
                [
                    'component_name'      => 'leaf_2',
                    'component_type'      => 'whole_leaf',
                    'perimeter'           => 17.4,
                    'area'                => 48.6,
                    'bbox_min_long_side'  => 10.2,
                    'bbox_min_short_side' => 4.9,
                    'units'               => 1,
                    'conversion_factor'   => 2.0,
                    'aspect_ratio'        => '2.08',
                ],
            ],
        ];

        ExtractJob::with('images')
            ->where('status', 'completed')
            ->orderBy('job_id')
            ->take(count($measurementsByJob))
            ->get()
            ->each(function (ExtractJob $job, int $i) use ($measurementsByJob) {
                $rows = $measurementsByJob[$i];
                $filename = $job->images->first()?->original_filename;

                foreach ($rows as $row) {
                    PlantMeasurement::create($row + ['job_id' => $job->job_id]);
                }

                // The outputs page matches a measurement to the selected image by
                // filename, read from callback_payload.results_data (positionally,
                // by measurement order) — without it the row never shows once an
                // image card is selected. See DigitisationController::outputs().
                if ($filename) {
                    $job->update([
                        'callback_payload' => [
                            'results_data' => array_fill(0, count($rows), ['filename' => $filename]),
                        ],
                    ]);
                }
            });
    }
}
