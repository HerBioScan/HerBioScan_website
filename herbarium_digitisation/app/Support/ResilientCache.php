<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * One cache entry point for everything that used to hardcode
 * Cache::store('database') to dodge the optional redis container being
 * down/misconfigured (see the REDIS_HOST LAN-IP bug this was built to
 * survive). Redis is still preferred when it's actually reachable - it's
 * faster and is what CACHE_STORE=redis in .env is asking for - but nothing
 * here ever hard-depends on it being up.
 *
 * remember() picks redis when a fast liveness probe says it's up, falling
 * back to the database store (and, as a last resort, running the callback
 * uncached) if redis is down or errors mid-call. forget() always clears
 * BOTH stores regardless of which one the probe currently favours - redis
 * can flip up/down between the write that cached a key and the write that
 * invalidates it, and forgetting a key that was never there is a no-op, so
 * this is the only way to guarantee the stale copy (wherever it actually
 * landed) is gone.
 *
 * Every fallback is report()'d (goes to the configured error tracker /
 * storage/logs/laravel.log) and logged with the cache key, so which store
 * actually served a given request is traceable after the fact instead of
 * being silent.
 */
class ResilientCache
{
    // How long a single liveness probe result is trusted before re-checking -
    // long enough that a down redis doesn't get re-probed on every request
    // (each probe still only costs REDIS_PROBE_TIMEOUT_SECONDS at most), short
    // enough that redis coming back up is noticed quickly.
    private const PROBE_TTL_SECONDS = 30;

    // Deliberately NOT Predis's own connection (3 retries with backoff, ~5s
    // default timeout per docs/INSTALLATION_MANUAL.md's redis section) - a
    // raw socket probe with a tight timeout so a down/unreachable redis adds
    // at most this long to one request every 30s, not a multi-second hang on
    // every single cached request.
    private const PROBE_TIMEOUT_SECONDS = 0.3;

    public static function remember(string $key, \DateTimeInterface|int $ttl, \Closure $callback): mixed
    {
        if (self::redisIsUp()) {
            try {
                return Cache::store('redis')->remember($key, $ttl, $callback);
            } catch (\Throwable $e) {
                report($e);
                Log::warning("ResilientCache: redis remember failed for [{$key}], falling back to database store.");
            }
        }

        try {
            return Cache::store('database')->remember($key, $ttl, $callback);
        } catch (\Throwable $e) {
            report($e);
            Log::warning("ResilientCache: database remember failed for [{$key}] too, running callback uncached.");

            return $callback();
        }
    }

    public static function forget(string $key): void
    {
        foreach (['redis', 'database'] as $store) {
            try {
                Cache::store($store)->forget($key);
            } catch (\Throwable $e) {
                report($e);
                Log::warning("ResilientCache: forget([{$key}]) failed against the {$store} store.");
            }
        }
    }

    private static function redisIsUp(): bool
    {
        // Cached on the database store, never redis itself - this check's own
        // result can't depend on the thing it's checking.
        return (bool) Cache::store('database')->remember(
            'resilient-cache.redis-up',
            now()->addSeconds(self::PROBE_TTL_SECONDS),
            function (): bool {
                $host = config('database.redis.cache.host', config('database.redis.default.host', '127.0.0.1'));
                $port = (int) config('database.redis.cache.port', config('database.redis.default.port', 6379));

                $connection = @fsockopen($host, $port, $errno, $errstr, self::PROBE_TIMEOUT_SECONDS);
                if ($connection === false) {
                    return false;
                }

                fclose($connection);

                return true;
            }
        );
    }
}
