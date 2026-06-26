<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use App\Models\User;

class IdentificationRequest extends Model
{
    protected $fillable = [
        'user_id',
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

    public function user()
    {
        return $this->belongsTo(User::class, 'user_id', 'user_id');
    }
}