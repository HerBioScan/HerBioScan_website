<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Redis;
use Throwable;

class ServiceStatusController extends Controller
{
    /**
     * Reachability handshake for every service in the stack. Laravel itself
     * and the five Python microservices each expose a real health route
     * (`/up`, `/health`), so those are checked with an actual HTTP GET - see
     * httpHealthService(). Everything else (Vite, Reverb, SeaweedFS, Ollama)
     * has no comparable health endpoint, so a raw TCP connect (fsockopen) is
     * the best available signal: a successful connect is enough to call it
     * "online" for this dashboard widget.
     */
    public function index(): JsonResponse
    {
        $services = [
            $this->databaseService(),
            $this->redisService(),
            $this->httpHealthService('laravel', 'Laravel Backend', config('app.url'), '/up'),
            $this->tcpService('vite', 'Vite Dev Server', env('VITE_DEV_SERVER_URL', 'http://127.0.0.1:5173')),
            $this->tcpService('reverb', 'Reverb WebSocket', $this->reverbUrl()),
            $this->tcpService('seaweedfs', 'SeaweedFS Storage', env('SEAWEED_FILER_URL', 'http://127.0.0.1:8888')),
            $this->httpHealthService('identification', 'AI Identification', config('services.identification_pipeline.url')),
            $this->httpHealthService('iqc', 'Image Quality Check', config('services.image_quality_check.url')),
            $this->httpHealthService('cc', 'Colour Correction', config('services.colour_correction.url')),
            $this->httpHealthService('ocr', 'OCR Pipeline', config('services.ocr_pipeline.url')),
            $this->httpHealthService('herbascan', 'HerbaScan', config('services.herbascan.url')),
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

    /**
     * Real PING, not just a TCP connect - mirrors databaseService(). Redis is
     * opt-in (see docker-compose.yml's `redis` profile): CACHE_STORE/
     * SESSION_DRIVER/QUEUE_CONNECTION can all still be `database` while this
     * reports 'offline', which is the expected state until someone starts the
     * container and switches one of those over.
     */
    private function redisService(): array
    {
        $start = microtime(true);

        try {
            Redis::connection()->ping();

            return $this->result('redis', 'Redis', 'online', $this->elapsedMs($start));
        } catch (Throwable) {
            return $this->result('redis', 'Redis', 'offline', null);
        }
    }

    /**
     * Calls the service's own `$path` (default `/health`) and trusts its
     * answer instead of just proving the port is open. A non-2xx response or
     * a connection failure/timeout both mean "offline"; a JSON body with
     * `status: "degraded"` (e.g. colour_correction when its detector failed
     * to load) is passed through as its own status rather than flattened to
     * "online".
     */
    private function httpHealthService(string $key, string $label, ?string $url, string $path = '/health'): array
    {
        if (! $url) {
            return $this->result($key, $label, 'unconfigured', null);
        }

        $start = microtime(true);

        try {
            $response = Http::timeout(2)->get(rtrim($url, '/').$path);
        } catch (Throwable) {
            // Anything client-side counts as "offline" for this widget, not just
            // a refused connection - a malformed URL from a bad env value (e.g.
            // IQC_SERVICE_URL missing its host) throws before any network
            // attempt even happens, and shouldn't crash the whole status board
            // over one misconfigured service.
            return $this->result($key, $label, 'offline', null);
        }

        if (! $response->successful()) {
            return $this->result($key, $label, 'offline', null);
        }

        $status = $response->json('status') === 'degraded' ? 'degraded' : 'online';

        return $this->result($key, $label, $status, $this->elapsedMs($start));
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
