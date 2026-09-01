<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class WfoSynonym extends Model
{
    protected $table = 'wfo_synonyms';
    public $incrementing = false;
    protected $keyType = 'string';
    public $timestamps = false;

    protected $fillable = ['id', 'taxon_id', 'name_id', 'according_to_id', 'reference_id', 'link'];

    public function name(): BelongsTo
    {
        return $this->belongsTo(WfoName::class, 'name_id', 'id');
    }

    public function acceptedTaxon(): BelongsTo
    {
        return $this->belongsTo(WfoTaxon::class, 'taxon_id', 'id');
    }
}
