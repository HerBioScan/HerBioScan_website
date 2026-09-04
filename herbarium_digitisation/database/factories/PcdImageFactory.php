<?php

namespace Database\Factories;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends \Illuminate\Database\Eloquent\Factories\Factory<\App\Models\PcdImage>
 */
class PcdImageFactory extends Factory
{
    public function definition(): array
    {
        $filename = Str::uuid().'.jpg';

        return [
            'original_filename' => $filename,
            'upload_folder' => null,
            'storage_path' => 'pcd-images/originals/'.$filename,
            'display_path' => null,
            'thumbnail_path' => null,
            'width' => 800,
            'height' => 600,
            'split' => null,
            'uploaded_by' => User::factory(),
        ];
    }
}
