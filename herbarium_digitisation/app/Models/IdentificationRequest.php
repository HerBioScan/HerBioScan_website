<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class IdentificationRequest extends Model
{
    protected $fillable = [
        'image_path',
        'status',
        'predicted_species',
        'confidence',
        'heatmap_path',
        'error_message',
        'is_corrected',
        'corrected_species',
        'correction_note',
        'corrected_by',
        'corrected_at'
    ];

    public function predictions()
    {
        return $this->hasMany(IdentificationPrediction::class);
    }
}