<?php

namespace App\Concerns;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

/**
 * S3 presigned URLs are computed locally (HMAC signing, no network round
 * trip) but still produce a new URL - and so a new signature in the query
 * string - on every call. Browsers cache by URL, so an uncached call makes
 * every page view (or poll tick) a full image re-download even when the
 * underlying file hasn't changed. Cache a bit short of the URL's own
 * validity window so a cached URL is never served past its expiry.
 *
 * Originally SpeciesController::signedUrl(); pulled out here once the same
 * need turned up in enough other controllers/models to be worth sharing.
 *
 * Keyed on path + validity window only, not the calling class - the signed
 * URL for a given file doesn't depend on who asked for it, so every
 * controller/model that displays the same file now shares one cache row
 * and one signing call instead of one each.
 */
trait SignsS3Urls
{
    protected function signedUrl(string $path, int $validMinutes = 15): string
    {
        $cacheKey = 'signed-url:' . md5($path . ':' . $validMinutes);

        return Cache::remember(
            $cacheKey,
            now()->addMinutes($validMinutes - 5),
            fn () => Storage::disk('s3')->temporaryUrl($path, now()->addMinutes($validMinutes)),
        );
    }
}
