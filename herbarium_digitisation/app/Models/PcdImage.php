<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PcdImage extends Model
{
    use HasFactory;

    protected $table = 'pcd_images';

    protected $primaryKey = 'image_id';

    protected $fillable = [
        'original_filename',
        'upload_folder',
        'storage_path',
        'display_path',
        'thumbnail_path',
        'width',
        'height',
        'split',
        'uploaded_by',
    ];

    public function annotations(): HasMany
    {
        return $this->hasMany(PcdAnnotation::class, 'pcd_image_id', 'image_id');
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by', 'user_id');
    }
}
