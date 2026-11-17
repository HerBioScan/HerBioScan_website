<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use App\Models\User;
use Illuminate\Support\Facades\Hash;

class UsersSeeder extends Seeder
{
    public function run(): void
    {
        User::firstOrCreate(
            ['email' => 'test@example.com'],
            [
                'name'     => 'Test User',
                'password' => Hash::make('1234'),
                'role'     => 'senior_botanist',
                'status'   => 'active',
            ]
        );

        User::firstOrCreate(
            ['email' => 'admin123@gmail.com'],
            [
                'name'     => 'Admin',
                'password' => Hash::make('Admin123!'),
                'role'     => 'admin',
                'status'   => 'active',
            ]
        );

        User::factory()->count(2)->create();
    }
}
