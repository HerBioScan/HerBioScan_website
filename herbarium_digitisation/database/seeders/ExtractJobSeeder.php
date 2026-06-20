<?php

namespace Database\Seeders;

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use Carbon\Carbon;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

class ExtractJobSeeder extends Seeder
{
    public function run(): void
    {
        $scenarios = [
            [
                'job' => [
                    'external_job_id'        => Str::uuid()->toString(),
                    'job_name'               => 'Dipterocarpus borneensis Slooten',
                    'status'                 => 'completed',
                    'iqc_status'             => 'completed',
                    'ocr_status'             => 'completed',
                    'ocr_engine'             => 'tesseract',
                    'ocr_progress_step'      => 'results_imported',
                    'progress_step'          => 'completed',
                    'success'                => 'SUCCESS',
                    'accepted_images_count'  => 1,
                    'rejected_images_count'  => 0,
                    'accepted_at'            => Carbon::now()->subHours(5),
                    'started_at'             => Carbon::now()->subHours(4)->subMinutes(50),
                    'completed_at'           => Carbon::now()->subHours(4),
                    'iqc_completed_at'       => Carbon::now()->subHours(4)->subMinutes(40),
                    'ocr_completed_at'       => Carbon::now()->subHours(4)->subMinutes(5),
                ],
                'images' => [
                    [
                        'filename'       => '02565798.jpg',
                        'thumbnail_path' => 'herbarium-sheets/originals/02565798.jpg',
                        'accepted'       => true,
                        'rotation'       => 0,
                        'ocr_text'       => "Species Name\nDipterocarpus borneensis Slooten\n\nFamily Name\nDipterocarpaceae\n\nCollector\nP. C. Yii, Jegong & Shalih\n\nCountry\nMalaysia\n\nCollection Date\n19 Sep 1994\n\nInstitution\nHarvard University\n\nInstitution Address\nCambridge, MA 02138, USA\n\nHabitat\nLowland Mixed Dipterocarp Forest\n\nLocality\nSemengoh Forest Reserve, Kuching Division, Sarawak\n\nDescription\nTree m tall, 90 cm diameter. Bark brown, deeply flaky. Calyx green, wings greenish, reddish at tip.",
                        'ocr_llm_verified' => [
                            'species'         => 'Dipterocarpus borneensis Slooten',
                            'genus'           => 'Dipterocarpus',
                            'family'          => 'Dipterocarpaceae',
                            'country'         => 'Malaysia',
                            'region'          => 'Sarawak',
                            'locality'        => 'Semengoh Forest Reserve, Kuching Division, Sarawak',
                            'institution'     => 'Harvard University',
                            'collector'       => 'P. C. Yii, Jegong & Shalih',
                            'collection_date' => '19 Sep 1994',
                        ],
                    ],
                ],
            ],
            [
                'job' => [
                    'external_job_id'        => Str::uuid()->toString(),
                    'job_name'               => 'Shorea leprosula Miq.',
                    'status'                 => 'failed',
                    'iqc_status'             => 'completed',
                    'ocr_status'             => 'failed',
                    'ocr_engine'             => 'tesseract',
                    'ocr_progress_step'      => 'ocr_failed',
                    'progress_step'          => 'failed',
                    'success'                => 'FAILED',
                    'accepted_images_count'  => 1,
                    'rejected_images_count'  => 0,
                    'accepted_at'            => Carbon::now()->subHours(10),
                    'started_at'             => Carbon::now()->subHours(9)->subMinutes(50),
                    'completed_at'           => null,
                    'iqc_completed_at'       => Carbon::now()->subHours(9)->subMinutes(30),
                    'ocr_completed_at'       => null,
                    'ocr_error_message'      => 'OCR pipeline connection timed out after 30 seconds. The service may be unavailable.',
                    'error_message'          => 'Job failed during OCR processing: connection timed out.',
                ],
                'images' => [
                    [
                        'filename'         => '02566010.jpg',
                        'thumbnail_path'   => 'herbarium-sheets/originals/02566010.jpg',
                        'accepted'         => true,
                        'rotation'         => 0,
                        'ocr_text'         => null,
                        'ocr_llm_verified' => null,
                    ],
                ],
            ],
            [
                'job' => [
                    'external_job_id'        => Str::uuid()->toString(),
                    'job_name'               => 'Dipterocarpus lamellatus Hook.fil.',
                    'status'                 => 'completed',
                    'iqc_status'             => 'completed',
                    'ocr_status'             => 'completed',
                    'ocr_engine'             => 'tesseract',
                    'ocr_progress_step'      => 'results_imported',
                    'progress_step'          => 'completed',
                    'success'                => 'SUCCESS',
                    'accepted_images_count'  => 1,
                    'rejected_images_count'  => 0,
                    'accepted_at'            => Carbon::now()->subDay(),
                    'started_at'             => Carbon::now()->subDay()->addMinutes(10),
                    'completed_at'           => Carbon::now()->subHours(20),
                    'iqc_completed_at'       => Carbon::now()->subHours(22),
                    'ocr_completed_at'       => Carbon::now()->subHours(20)->subMinutes(10),
                ],
                'images' => [
                    [
                        'filename'       => '02566232.jpg',
                        'thumbnail_path' => 'herbarium-sheets/originals/02566232.jpg',
                        'accepted'       => true,
                        'rotation'       => 0,
                        'ocr_text'       => "Species Name\nDipterocarpus lamellatus Hook.fil.\n\nFamily Name\nDipterocarpaceae\n\nCollector\nJ. K. Jarvie & A. Ruskandi\n\nCountry\nIndonesia\n\nCollection Date\n31 Jan 1995\n\nInstitution\nHarvard University\n\nInstitution Address\nCambridge, MA 02138, USA\n\nHabitat\nPrimary forest. Hilly terrain, red clay soil. Slope.\n\nLocality\nBorneo. Kalteng. Samba. 1994-1995 cutting blocks of PT Handiyani.\n\nDescription\nTree, 30 m tall; 120 cm dbh. Bark grey-brown; strongly lenticelled. Buttresses to 2 m up, 1 m out. Inner bark reddish. Wood red-brown. Young twigs, buds and leaf abaxial surface long hairy. Nuts winged their entire length. Calyx wings red-green.",
                        'ocr_llm_verified' => [
                            'species'         => 'Dipterocarpus lamellatus Hook.fil.',
                            'genus'           => 'Dipterocarpus',
                            'family'          => 'Dipterocarpaceae',
                            'country'         => 'Indonesia',
                            'region'          => 'Kalimantan Tengah',
                            'locality'        => 'Borneo. Kalteng. Samba. 1994-1995 cutting blocks of PT Handiyani.',
                            'institution'     => 'Harvard University',
                            'collector'       => 'J. K. Jarvie & A. Ruskandi',
                            'collection_date' => '31 Jan 1995',
                        ],
                    ],
                ],
            ],
        ];

        foreach ($scenarios as $scenario) {
            $job = ExtractJob::create($scenario['job']);

            foreach ($scenario['images'] as $i => $img) {
                $num      = str_pad($i + 1, 3, '0', STR_PAD_LEFT);
                $filename = $img['filename'] ?? "specimen_{$num}.jpg";
                $iqcDone  = $job->iqc_status === 'completed';
                $ocrDone  = $job->ocr_status === 'completed';

                ExtractJobImage::create([
                    'job_id'                  => $job->job_id,
                    'original_filename'       => $filename,
                    'stored_path'             => $img['thumbnail_path'] ?? "digitisation/{$job->external_job_id}/{$filename}",
                    'thumbnail_path'          => $img['thumbnail_path'] ?? null,
                    'mime_type'               => 'image/jpeg',
                    'file_size'               => rand(200_000, 800_000),
                    'iqc_status'              => $iqcDone ? 'completed' : 'pending',
                    'iqc_decision'            => $iqcDone ? ($img['accepted'] ? 'accepted' : 'rejected') : null,
                    'accepted_for_submission' => $img['accepted'],
                    'normalized_rotation'     => $img['rotation'],
                    'ocr_status'              => $ocrDone ? 'completed' : ($job->ocr_status === 'failed' ? 'failed' : null),
                    'ocr_text'                => $img['ocr_text'] ?? null,
                    'ocr_llm_verified'        => $img['ocr_llm_verified'] ?? null,
                ]);
            }
        }
    }
}
