<?php
// Creates (or removes) the throwaway accounts the `users` scenario logs in as.
// Run inside the app container (run.ps1 does this):  php seed-users.php <count> | clean
chdir('/var/www/html');
require 'vendor/autoload.php';
$app = require 'bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

$arg = $argv[1] ?? '';
if ($arg === 'clean') {
    $ids = User::where('email', 'like', 'k6user%@loadtest.local')->pluck('user_id');
    DB::table('identification_requests')->whereIn('user_id', $ids)->delete();
    echo 'deleted users: ' . User::whereIn('user_id', $ids)->delete() . "\n";
    exit;
}

$hash = Hash::make('1234'); // one bcrypt for all; login still pays the real check cost
for ($i = 1, $n = (int) $arg; $i <= $n; $i++) {
    User::firstOrCreate(
        ['email' => "k6user{$i}@loadtest.local"],
        ['name' => "K6 User {$i}", 'password' => $hash, 'role' => 'senior_botanist', 'status' => 'active']
    );
}
echo "users ready: {$n}\n";
