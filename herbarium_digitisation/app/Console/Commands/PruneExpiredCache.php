<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * The database cache driver (CACHE_STORE=database, see .env) never
 * proactively deletes a row once it expires - Illuminate\Cache\DatabaseStore
 * only notices and removes a stale row the next time that exact key is read
 * again. A signed-URL cache entry (see App\Concerns\SignsS3Urls) for a sheet
 * nobody revisits after its ~10-minute window just sits there forever. Redis
 * (opt-in, see docker-compose.yml's `redis` profile) doesn't have this
 * problem - it evicts expired keys natively - so this command only matters
 * for whoever's actually running CACHE_STORE=database.
 */
class PruneExpiredCache extends Command
{
    protected $signature = 'cache:prune-expired';

    protected $description = 'Delete expired rows from the database cache driver\'s cache/cache_locks tables';

    public function handle(): int
    {
        $now = now()->getTimestamp();

        $cacheDeleted = DB::table('cache')->where('expiration', '<', $now)->delete();
        $locksDeleted = DB::table('cache_locks')->where('expiration', '<', $now)->delete();

        $this->info("Pruned {$cacheDeleted} expired cache row(s) and {$locksDeleted} expired lock row(s).");

        return self::SUCCESS;
    }
}
