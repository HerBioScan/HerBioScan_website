<?php

namespace App\Jobs;

use App\Models\IdentificationRequest;
use App\Models\IdentificationPrediction;
use Illuminate\Bus\Queueable;
use Illuminate\Support\Facades\Http;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Storage;

class ProcessIdentificationJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public array $backoff = [30, 60, 120];

    public int $requestId;

    public function __construct($requestId)
    {
        $this->requestId = $requestId;
    }

    public function handle(): void
    {
        $request = IdentificationRequest::find($this->requestId);

        if (!$request) return;

        // STEP 1: mark processing
        $request->update([
            'status' => 'processing'
        ]);

        try {

            $baseUrl = config('services.identification_pipeline.url');

            if (!Storage::disk('s3')->exists($request->image_path)) {
                throw new \Exception("Missing image file: " . $request->image_path);
            }

            $imageContents = Storage::disk('s3')->get($request->image_path);
            $imageFilename = basename($request->image_path);

            /*
            ----------------------------------------------------
            STEP 2: CALL PREDICTION API
            ----------------------------------------------------
            */
            $predictionResponse = Http::attach(
                'file',
                $imageContents,
                $imageFilename
            )->timeout(120)
                ->post($baseUrl . '/predict');

            if (!$predictionResponse->successful()) {
                throw new \Exception("Prediction failed: " . $predictionResponse->body());
            }

            $predictionData = $predictionResponse->json();

            // Stage A rejected the image as invalid — no predictions available
            if (!isset($predictionData['predictions'])) {
                $request->update([
                    'status' => 'failed',
                    'error_message' => $predictionData['message'] ?? 'Image classified as invalid by Stage A.',
                ]);
                return;
            }

            $predictions = $predictionData['predictions'];

            /*
            ----------------------------------------------------
            STEP 3: CALL GRADCAM API
            ----------------------------------------------------
            */
            $heatmapResponse = Http::attach(
                'file',
                $imageContents,
                $imageFilename
            )->timeout(120)
                ->post($baseUrl . '/heatmap');

            if (!$heatmapResponse->successful()) {
                throw new \Exception("Heatmap failed: " . $heatmapResponse->body());
            }

            $heatmapData = $heatmapResponse->json()['heatmap'] ?? null;

            $heatmapPath = null;

            if ($heatmapData) {

                $heatmapData = preg_replace('/^data:image\/\w+;base64,/', '', $heatmapData);

                $heatmapBinary = base64_decode($heatmapData);

                $heatmapFileName = 'identification_pipeline/heatmaps/' . $request->id . '.png';

                Storage::disk('s3')->put($heatmapFileName, $heatmapBinary);

                $heatmapPath = $heatmapFileName;
            }
            /*
            ----------------------------------------------------
            STEP 4: SAVE TOP RESULT INTO MAIN TABLE
            ----------------------------------------------------
            */
            $top = $predictions[0] ?? null;

            $request->update([
                'status' => 'completed',
                'predicted_species' => $top['species'] ?? 'unknown',
                'confidence' => isset($top['confidence'])
                    ? $top['confidence'] * 100
                    : 0,
                'heatmap_path' => $heatmapPath, //
            ]);

            /*
            ----------------------------------------------------
            STEP 5: STORE TOP-K PREDICTIONS
            ----------------------------------------------------
            */
            foreach ($predictions as $index => $p) {
                IdentificationPrediction::create([
                    'identification_request_id' => $request->id,
                    'species' => $p['species'],
                    'confidence' => $p['confidence'] * 100,
                    'rank' => $index + 1,
                    'class_index' => $p['class_index'] ?? $index
                ]);
            }
        } catch (\Exception $e) {

            /*
            ----------------------------------------------------
            STEP 6: ERROR HANDLING
            ----------------------------------------------------
            */
            if ($this->attempts() >= $this->tries) {
                $request->update([
                    'status' => 'failed',
                    'error_message' => $e->getMessage()
                ]);
            }

            throw $e;
        }
    }
}
