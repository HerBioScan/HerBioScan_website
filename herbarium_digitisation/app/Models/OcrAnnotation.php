<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class OcrAnnotation extends Model
{
    protected $table = 'ocr_annotations';

    protected $primaryKey = 'annotation_id';

    protected $fillable = [
        'herbarium_sheet_id',
        'status',
        'source_filename',
        'title',
        'raw_ocr_text',
        'original_image_path',
        'concat_image_path',
        'edited_details',
        'annotator_id',
        'source_image_id',
    ];

    protected $casts = [
        'edited_details' => 'array',
    ];

    public function annotator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'annotator_id', 'user_id');
    }

    public function sourceImage(): BelongsTo
    {
        return $this->belongsTo(ExtractJobImage::class, 'source_image_id', 'image_id');
    }

    public function herbariumSheet(): BelongsTo
    {
        return $this->belongsTo(HerbariumSheets::class, 'herbarium_sheet_id', 'sheet_id');
    }
}
