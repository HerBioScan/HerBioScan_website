# Concurrency audit — open items

Raised while investigating why Docker felt faster than the native dev
setup (2026-11-18).

**Root cause found, and it's a platform ceiling, not a config fix.**
`php artisan serve` defaults to `PHP_CLI_SERVER_WORKERS=1` (confirmed in
`ServeCommand.php`) - one request at a time - whereas Docker's `app`
container explicitly sets it to `4` (`docker-compose.yml`'s `x-laravel-app`
block). Setting `PHP_CLI_SERVER_WORKERS=2` (or any value) in the native
`.env` turns out to be a **no-op on Windows**: PHP's built-in server prints
"forking is not supported on this platform" at startup and silently falls
back to one process, because its multi-worker mode needs POSIX `fork()`,
which Windows PHP builds don't have. Confirmed empirically too - a
side-by-side `ab` benchmark at workers=1 vs workers=2 gave identical
per-request time (~1.3-1.4s either way) on `/labels`.

**There is no native `php artisan serve` fix for this.** Real concurrency
on this machine requires either Apache/PHP-FPM (vhost already exists,
`C:/xampp/apache/conf/extra/httpd-vhosts.conf`, pointed at this project's
`public/`) or Docker (which runs Linux containers, where `fork()` exists).
`PHP_CLI_SERVER_WORKERS=2` has been left in `.env` anyway - harmless, and
it'd actually take effect if this project runs under Docker/Linux - but it
is not doing anything for the native Windows setup today.

Separately, raising worker count (on whatever platform eventually gives you
real multi-worker `php -S`, or when serving through Apache/PHP-FPM) removes
something the single-worker setup was giving for free: with exactly one
worker, two requests can never literally execute at the same instant, so
any "check something, then act on it" controller code was accidentally
race-safe - never actually tested under real concurrency. The audit below
is about finding what wasn't actually safe, before that protection is ever
actually removed on this project (i.e. before serving through Apache or
Docker for real use, not just for a quick benchmark).

This is a list of where to look, not a list of fixes applied. Nothing
below has been changed.

## Checked so far

| Endpoint / code path | Risk | Finding |
|---|---|---|
| `App\Services\HerbariumSheetIngestionService::publishFromImage()` | Two concurrent submits for the same image both reach `HerbariumSheets::updateOrCreate(['source_image_id' => ...], ...)` - a read-then-write, not atomic on its own. | **Protected.** `source_image_id` is a unique DB column (`2026_09_03_105040_add_herbarium_sheet_linkage_columns.php`). A genuine race hits a DB constraint violation instead of silently duplicating a sheet - not graceful (the loser gets a 500), but not silent data corruption either. |

## Not yet checked

Same "read-then-write without a transaction/lock" pattern to look for in
each of these before - or shortly after - raising `PHP_CLI_SERVER_WORKERS`
above 1:

- `app/Http/Controllers/Api/ColourCorrectionCallbackController.php`
- `app/Http/Controllers/Api/ImageQualityCheckCallbackController.php`
- `app/Http/Controllers/Api/OcrJobCallbackController.php`
- `app/Http/Controllers/Api/DigitisationJobCallbackController.php`
- `app/Http/Controllers/Api/DigitisationResegmentCallbackController.php`
- Job submission itself (`DigitisationController`'s submit action) - can a
  double-click or a retried request create two active jobs for the same
  upload?
- Anywhere using `increment()`/`decrement()` on a counter column outside a
  transaction.

## Separate, non-race resource risk

Not a race condition, just plain memory pressure: `UploadStorageService::
generateThumbnail()` and `::writeUprightCopy()` both temporarily raise
`memory_limit` to `1024M` while processing an image. Each
`PHP_CLI_SERVER_WORKERS` worker is its own process with its own memory, so N
concurrent image-processing requests is a real N-gigabyte spike, independent
of whether any of them race each other. Worth keeping the worker count
conservative (2, not 4) until this is accounted for either way.
