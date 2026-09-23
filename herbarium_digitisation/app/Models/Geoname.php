<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Geoname extends Model
{
    protected $table = 'geonames';
    protected $primaryKey = 'geoname_id';
    public $incrementing = false;
    protected $keyType = 'int';
    public $timestamps = false;

    protected $fillable = [
        'geoname_id', 'name', 'ascii_name', 'latitude', 'longitude',
        'feature_class', 'feature_code', 'country_code',
        'admin1_code', 'admin2_code', 'admin3_code', 'admin4_code',
        'population', 'elevation', 'dem', 'timezone', 'modification_date',
    ];

    public function alternateNames(): HasMany
    {
        return $this->hasMany(GeonameAlternateName::class, 'geoname_id', 'geoname_id');
    }
}
