<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class WfoName extends Model
{
    protected $table = 'wfo_names';
    public $incrementing = false;
    protected $keyType = 'string';
    public $timestamps = false;

    protected $fillable = [
        'id', 'alternative_id', 'basionym_id', 'scientific_name', 'authorship',
        'rank', 'uninomial', 'genus', 'infrageneric_epithet', 'specific_epithet',
        'infraspecific_epithet', 'code', 'reference_id', 'published_in_year', 'link',
    ];

    public function acceptedTaxon(): HasOne
    {
        return $this->hasOne(WfoTaxon::class, 'name_id', 'id');
    }

    public function synonymRecords(): HasMany
    {
        return $this->hasMany(WfoSynonym::class, 'name_id', 'id');
    }
}
