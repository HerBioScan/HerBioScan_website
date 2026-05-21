<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class IdentificationPrediction extends Model
{
    protected $fillable = [
        'identification_request_id',
        'species',
        'confidence',
        'rank',
        'class_index',
    ];

    public function request()
    {
        return $this->belongsTo(IdentificationRequest::class);
    }
}