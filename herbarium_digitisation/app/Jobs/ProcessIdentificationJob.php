<?php

namespace App\Jobs;

use App\Events\IdentificationStatusUpdated;
use App\Events\NotificationUpdated;
use App\Models\IdentificationRequest;
use App\Models\IdentificationPrediction;
use App\Notifications\IdentificationStatusChanged;
use App\Support\ServiceToken;
use Illuminate\Bus\Queueable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

class ProcessIdentificationJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public const MAX_ATTEMPTS = 3;

    public const CONNECTION_FAILED_MESSAGE = 'Microservice connection failed.';

    public int $tries = self::MAX_ATTEMPTS;

    public array $backoff = [30, 60, 120];

    public int $requestId;

    public function __construct($requestId)
    {
        $this->requestId = $requestId;
    }

    public function handle(): void
    {
        /** @var IdentificationRequest|null $request */
        $request = IdentificationRequest::find($this->requestId);

        if (!$request) return;

        // If this is a retry (attempts > 1), update the notification to show
        // "Retrying — attempt N/3" before the work begins.
        if ($this->attempts() > 1) {
            $this->upsertNotification($request, 'retrying', null, null, $this->attempts(), 'running');
        }

        // STEP 1: mark processing
        $request->update([
            'status' => 'processing'
        ]);

        try {

            $baseUrl = config('services.identification_pipeline.url');
            $authHeaders = ServiceToken::headers('identification_pipeline');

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
            )->withHeaders($authHeaders)
                ->timeout(120)
                ->post($baseUrl . '/predict');

            if (!$predictionResponse->successful()) {
                throw new \Exception("Prediction failed: " . $predictionResponse->body());
            }

            $predictionData = $predictionResponse->json();

            // Stage A rejected the image as invalid — no predictions available
            if (!isset($predictionData['predictions'])) {
                $errorMessage = $predictionData['message'] ?? 'Image classified as invalid by Stage A.';
                $request->update([
                    'status' => 'failed',
                    'error_message' => $errorMessage,
                ]);
                $this->upsertNotification($request, 'failed', null, $errorMessage, $this->attempts());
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
            )->withHeaders($authHeaders)
                ->timeout(120)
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
                'heatmap_path' => $heatmapPath,
            ]);

            $this->upsertNotification($request, 'completed', $top['species'] ?? 'unknown', null, $this->attempts());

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
            // Microservice down / timed out: show users a readable message, not the cURL error.
            $message = $e instanceof ConnectionException
                ? self::CONNECTION_FAILED_MESSAGE
                : $e->getMessage();

            if ($this->attempts() >= $this->tries) {
                // All retries exhausted — mark permanently failed
                $request->update([
                    'status' => 'failed',
                    'error_message' => $message
                ]);
                $this->upsertNotification($request, 'failed', null, $message, $this->attempts());
            } else {
                // This attempt failed; the queue will retry — mark attempt as failed
                $this->upsertNotification($request, 'retrying', null, $message, $this->attempts(), 'failed');
            }

            throw $e;
        }
    }

    private function upsertNotification(
        IdentificationRequest $request,
        string $status,
        ?string $species,
        ?string $errorMessage,
        int $attempt,
        ?string $retryingPhase = null,
    ): void {
        self::pushNotification($request, $status, $species, $errorMessage, $attempt, self::MAX_ATTEMPTS, $retryingPhase);
    }

    /**
     * Update-in-place (or create) the single notification row tracking a
     * job's lifecycle. Shared by the job itself (processing/completed/failed/
     * retrying updates) and the controller (initial "submitted" notice).
     */
    public static function pushNotification(
        IdentificationRequest $request,
        string $status,
        ?string $species,
        ?string $errorMessage,
        int $attempt,
        int $maxAttempts = self::MAX_ATTEMPTS,
        ?string $retryingPhase = null,
    ): void {
        if (!$request->user_id) return;

        $request->loadMissing('user');
        $user = $request->user;
        if (!$user) return;

        $newData = json_encode([
            'request_id'     => $request->id,
            'status'         => $status,
            'species'        => $species,
            'image_path'     => $request->image_path,
            'error_message'  => $errorMessage,
            'attempt'        => $attempt,
            'max_attempts'   => $maxAttempts,
            'retrying_phase' => $retryingPhase,
        ]);

        // Update the existing notification for this job in place (one row per job).
        // The LIKE pattern safely matches the integer request_id followed by a comma
        // (request_id is always the first key in our JSON so it's never the last).
        $updated = DB::table('notifications')
            ->where('notifiable_id', $user->getKey())
            ->where('notifiable_type', get_class($user))
            ->where('type', IdentificationStatusChanged::class)
            ->where('data', 'LIKE', '%"request_id":' . $request->id . ',%')
            ->update([
                'data'       => $newData,
                'updated_at' => now(),
            ]);

        if (!$updated) {
            $user->notify(new IdentificationStatusChanged(
                requestId:    $request->id,
                status:       $status,
                species:      $species,
                imagePath:    $request->image_path,
                errorMessage: $errorMessage,
                attempt:      $attempt,
                maxAttempts:  $maxAttempts,
                retryingPhase: $retryingPhase,
            ));
        }

        // Push live updates to the user's browser via WebSocket.
        $snapshot = DB::table('notifications')
            ->where('notifiable_id', $user->getKey())
            ->where('notifiable_type', get_class($user))
            ->orderBy('updated_at', 'desc')->limit(20)->get()
            ->map(fn ($n) => [
                'id'         => $n->id,
                'kind'       => class_basename($n->type),
                'data'       => json_decode($n->data, true),
                // DB::table() returns raw driver strings with no timezone marker
                // (e.g. "2026-09-04 12:18:52") — Carbon::parse() interprets them
                // as UTC (the app's configured timezone) and ->toJSON() re-emits
                // a proper "...Z"-suffixed ISO string, matching what Eloquent's
                // automatic date casting produces for the REST endpoint. Without
                // this, browsers in positive-UTC-offset timezones misparse the
                // bare string as local time, appearing hours in the past.
                'read_at'    => $n->read_at ? Carbon::parse($n->read_at, 'UTC')->toJSON() : null,
                'created_at' => Carbon::parse($n->created_at, 'UTC')->toJSON(),
                'updated_at' => Carbon::parse($n->updated_at, 'UTC')->toJSON(),
            ])->all();

        $unreadCount = DB::table('notifications')
            ->where('notifiable_id', $user->getKey())
            ->where('notifiable_type', get_class($user))
            ->whereNull('read_at')->count();

        // A broadcast failure (e.g. Reverb not running) must not surface as a
        // failure of the identification job itself — the DB writes above have
        // already succeeded, so the job/request is genuinely fine even if the
        // realtime push doesn't make it to the browser. The frontend has a
        // polling fallback for exactly this case.
        try {
            broadcast(new NotificationUpdated($user->getKey(), $snapshot, $unreadCount));
            broadcast(new IdentificationStatusUpdated($user->getKey(), $request->id, $status));
        } catch (\Throwable $e) {
            Log::warning('Failed to broadcast identification status update', [
                'request_id' => $request->id,
                'error' => $e->getMessage(),
            ]);
        }
    }
}
