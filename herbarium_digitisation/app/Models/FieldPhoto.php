<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class FieldPhoto extends Model
{
    use HasFactory;

    protected $table = 'field_photos';

    protected $primaryKey = 'photo_id';

    protected $fillable = [
        'family_name',
        'scientific_name',
        'identified_as',
        'collector_name',
        'locality',
        'country',
        'habitat',
        'plant_description',
        'photo_image_path',
        'photo_thumbnail_path',
        'photo_original_path',
        'latitude',
        'longitude',
        'plant_id',
        'institution_id',
        'collection_date',
        'modified_date',
    ];
}
