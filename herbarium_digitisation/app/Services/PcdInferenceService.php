<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use RuntimeException;

class PcdInferenceService
{
    private string $baseUrl;

    public function __construct()
    {
        $this->baseUrl = rtrim(config('services.herbascan.url'), '/');
    }

    /**
     * Run the PCD (plant component) detector on image bytes and return its
     * raw detections in absolute pixel coordinates.
     *
     * @return array<int, array{class_id:int, class_name:string, x1:float, y1:float, x2:float, y2:float, confidence:float}>
     *
     * @throws RuntimeException when the microservice returns a non-2xx status
     */
    public function detect(string $contents, string $filename): array
    {
        $response = Http::timeout(60)
            ->withHeaders(['Authorization' => 'Bearer '.config('services.herbascan.api_key')])
            ->asMultipart()
            ->attach('file', $contents, $filename)
            ->post("{$this->baseUrl}/api/v1/pcd/detect");

        if (! $response->successful()) {
            throw new RuntimeException(
                "PCD inference failed [{$response->status()}]: {$response->body()}"
            );
        }

        return $response->json('detections', []);
    }
}
