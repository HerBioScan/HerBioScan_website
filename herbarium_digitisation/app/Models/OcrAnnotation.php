<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class OcrAnnotation extends Model
{
    protected $table = 'ocr_annotations';
    protected $primaryKey = 'annotation_id';

    protected $fillable = [
        'batch_id',
        'status',
        'source_filename',
        'title',
        'raw_ocr_text',
        'original_image_path',
        'concat_image_path',
        'edited_details',
        'annotator_id',
    ];

    protected $casts = [
        'edited_details' => 'array',
    ];

    public function batch(): BelongsTo
    {
        return $this->belongsTo(AnnotationBatch::class, 'batch_id', 'batch_id');
    }

    public function annotator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'annotator_id', 'user_id');
    }
}
