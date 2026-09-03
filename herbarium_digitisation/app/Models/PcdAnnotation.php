<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PcdAnnotation extends Model
{
    protected $table = 'pcd_annotations';

    protected $primaryKey = 'annotation_id';

    protected $fillable = [
        'pcd_image_id',
        'class_id',
        'x_center',
        'y_center',
        'width',
        'height',
        'annotator_id',
    ];

    public function image(): BelongsTo
    {
        return $this->belongsTo(PcdImage::class, 'pcd_image_id', 'image_id');
    }

    public function annotator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'annotator_id', 'user_id');
    }
}
