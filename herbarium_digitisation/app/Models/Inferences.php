<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Storage;

class Inferences extends Model
{
    use HasFactory;

    protected $primaryKey = 'inference_id';

    protected $fillable = [
        'predicted_label',
        'confidence_score',
        'inference_image_path',
        'user_id'
    ];

    protected $appends = [
        'inference_image_url',
    ];

    /**
     * Accessor for full inference image URL from SeaweedFS
     */
    protected function inferenceImageUrl(): Attribute
    {
        return Attribute::make(
            get: function () {
                if (!$this->inference_image_path) {
                    return null;
                }

                return Storage::disk('s3')->temporaryUrl($this->inference_image_path, now()->addMinutes(15));
            }
        );
    }
}