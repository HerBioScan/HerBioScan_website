<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class WfoImportRun extends Model
{
    protected $fillable = [
        'initiated_by',
        'source_directory',
        'genus',
        'status',
        'name_count',
        'taxon_count',
        'synonym_count',
        'error_message',
        'started_at',
        'completed_at',
    ];

    protected $casts = [
        'started_at' => 'datetime',
        'completed_at' => 'datetime',
    ];

    public function initiator()
    {
        return $this->belongsTo(User::class, 'initiated_by', 'user_id');
    }
}
