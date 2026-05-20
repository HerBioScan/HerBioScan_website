<?php

namespace App\Jobs;

use App\Models\JobStatus;
use App\Models\Inferences;
use Illuminate\Bus\Queueable;
use Illuminate\Support\Facades\Http;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class RunIdentificationJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public $jobId;

    /**
     * Create a new job instance.
     */
    public function __construct($jobId)
    {
        $this->jobId = $jobId;
    }

    /**
     * Execute the job.
     */
    public function handle(): void
    {
        $job = JobStatus::find($this->jobId);

        if (!$job) {
            return;
        }

        $job->update([
            'status' => 'processing'
        ]);

        try {
            $baseUrl = config('services.identification_pipeline.url');
            $imagePath = storage_path('app/public/' . $job->file_path);
            
            if (!file_exists($imagePath)) {
                throw new \Exception("Missing image file at: " . $imagePath);
            }
            /*
            ----------------------------------------------------
            1. SEND IMAGE TO FASTAPI - PREDICTION
            ----------------------------------------------------
            */
            $predictionResponse = Http::attach(
                'file',
                file_get_contents($imagePath),
                basename($imagePath)
            )->timeout(120)
                ->post($baseUrl . '/predict');

            if (!$predictionResponse->successful()) {
                throw new \Exception("Prediction API failed: " . $predictionResponse->body());
            }

            $predictions = $predictionResponse->json();

            /*
            ----------------------------------------------------
            2. SEND IMAGE TO FASTAPI - HEATMAP (GRADCAM)
            ----------------------------------------------------
            */
            $heatmapResponse = Http::attach(
                'file',
                file_get_contents($imagePath),
                basename($imagePath)
            )->timeout(120)
                ->post($baseUrl . '/heatmap');

            if (!$heatmapResponse->successful()) {
                throw new \Exception("Heatmap API failed: " . $heatmapResponse->body());
            }

            $heatmap = $heatmapResponse->json()['heatmap'] ?? null;

            /*
            ----------------------------------------------------
            3. SAVE INFERENCE HISTORY (OPTIONAL BUT USEFUL)
            ----------------------------------------------------
            */
            Inferences::create([
                'predicted_label' => $predictions[0]['species'] ?? 'unknown',
                'confidence_score' => $predictions[0]['confidence'] ?? 0,
                'inference_image_path' => $job->file_path,
            ]);

            /*
            ----------------------------------------------------
            4. UPDATE JOB AS COMPLETED
            ----------------------------------------------------
            */
            $job->update([
                'status' => 'completed',
                'result' => [
                    'predictions' => $predictions,
                    'heatmap' => $heatmap
                ]
            ]);
        } catch (\Exception $e) {

            /*
            ----------------------------------------------------
            5. FAIL SAFE HANDLING
            ----------------------------------------------------
            */
            $job->update([
                'status' => 'failed',
                'error' => $e->getMessage()
            ]);
        }
    }
}
