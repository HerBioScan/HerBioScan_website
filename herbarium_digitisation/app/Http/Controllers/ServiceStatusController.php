<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Throwable;

class ServiceStatusController extends Controller
{
    /**
     * Reachability handshake for every service in the stack. Each check is a
     * raw TCP connect (fsockopen) rather than an HTTP request, since most of
     * the microservices don't expose a dedicated health route - a successful
     * connect is enough to call a service "online" for this dashboard widget.
     */
    public function index(): JsonResponse
    {
        $services = [
            $this->databaseService(),
            $this->tcpService('laravel', 'Laravel Backend', config('app.url')),
            $this->tcpService('vite', 'Vite Dev Server', env('VITE_DEV_SERVER_URL', 'http://127.0.0.1:5173')),
            $this->tcpService('reverb', 'Reverb WebSocket', $this->reverbUrl()),
            $this->tcpService('seaweedfs', 'SeaweedFS Storage', env('SEAWEED_FILER_URL', 'http://127.0.0.1:8888')),
            $this->tcpService('identification', 'AI Identification', config('services.identification_pipeline.url')),
            $this->tcpService('iqc', 'Image Quality Check', config('services.image_quality_check.url')),
            $this->tcpService('cc', 'Colour Correction', config('services.colour_correction.url')),
            $this->tcpService('ocr', 'OCR Pipeline', config('services.ocr_pipeline.url')),
            $this->tcpService('herbascan', 'HerbaScan', config('services.herbascan.url')),
            $this->tcpService('ollama', 'Ollama', env('OLLAMA_URL', 'http://127.0.0.1:11434')),
        ];

        return response()->json([
            'services' => $services,
            'checked_at' => now()->toIso8601String(),
        ]);
    }

    private function reverbUrl(): string
    {
        $host = env('REVERB_HOST', '127.0.0.1');
        $port = env('REVERB_PORT', 8080);
        $scheme = env('REVERB_SCHEME', 'http');

        return "{$scheme}://{$host}:{$port}";
    }

    private function databaseService(): array
    {
        $start = microtime(true);

        try {
            DB::connection()->getPdo();

            return $this->result('database', 'Database', 'online', $this->elapsedMs($start));
        } catch (Throwable) {
            return $this->result('database', 'Database', 'offline', null);
        }
    }

    private function tcpService(string $key, string $label, ?string $url): array
    {
        if (! $url) {
            return $this->result($key, $label, 'unconfigured', null);
        }

        $parts = parse_url($url);
        $host = $parts['host'] ?? null;
        $port = $parts['port'] ?? (($parts['scheme'] ?? 'http') === 'https' ? 443 : 80);

        if (! $host) {
            return $this->result($key, $label, 'unconfigured', null);
        }

        $start = microtime(true);
        $connection = @fsockopen($host, $port, $errno, $errstr, 1.5);

        if ($connection) {
            fclose($connection);

            return $this->result($key, $label, 'online', $this->elapsedMs($start));
        }

        return $this->result($key, $label, 'offline', null);
    }

    private function elapsedMs(float $start): int
    {
        return (int) round((microtime(true) - $start) * 1000);
    }

    private function result(string $key, string $label, string $status, ?int $latencyMs): array
    {
        return [
            'key' => $key,
            'label' => $label,
            'status' => $status,
            'latency_ms' => $latencyMs,
        ];
    }
}
