<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LabelGeneration extends Model
{
    protected $table = 'label_generations';
    protected $primaryKey = 'generation_id';

    public const CREATED_AT = null;
    public const UPDATED_AT = null;

    protected $fillable = [
        'sheet_id',
        'generated_by',
        'species_name',
        'field_values',
        'size_preset',
        'output_width_mm',
        'output_height_mm',
        'generated_at',
    ];

    protected $casts = [
        'field_values' => 'array',
        'output_width_mm' => 'float',
        'output_height_mm' => 'float',
        'generated_at' => 'datetime',
    ];

    public function sheet(): BelongsTo
    {
        return $this->belongsTo(HerbariumSheets::class, 'sheet_id', 'sheet_id');
    }

    public function generatedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'generated_by', 'user_id');
    }
}
