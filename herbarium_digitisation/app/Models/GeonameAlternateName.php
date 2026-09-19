<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class GeonameAlternateName extends Model
{
    protected $table = 'geoname_alternate_names';
    public $timestamps = false;

    protected $fillable = ['geoname_id', 'alternate_name'];

    public function geoname(): BelongsTo
    {
        return $this->belongsTo(Geoname::class, 'geoname_id', 'geoname_id');
    }
}
