<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class WfoTaxon extends Model
{
    protected $table = 'wfo_taxa';
    public $incrementing = false;
    protected $keyType = 'string';
    public $timestamps = false;

    protected $fillable = [
        'id', 'name_id', 'parent_id', 'according_to_id', 'scrutinizer',
        'scrutinizer_id', 'scrutinizer_date', 'reference_id', 'extinct', 'link',
    ];

    protected $casts = [
        'extinct' => 'boolean',
    ];

    public function name(): BelongsTo
    {
        return $this->belongsTo(WfoName::class, 'name_id', 'id');
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(WfoTaxon::class, 'parent_id', 'id');
    }

    public function synonyms(): HasMany
    {
        return $this->hasMany(WfoSynonym::class, 'taxon_id', 'id');
    }
}
