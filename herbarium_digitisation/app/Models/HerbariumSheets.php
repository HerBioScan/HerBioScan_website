<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class HerbariumSheets extends Model
{
    /** @use HasFactory<\Database\Factories\HerbariumSheetsFactory> */
    use HasFactory;

    protected $table="herbarium_sheets";

    protected $primaryKey = 'sheet_id';
    protected $fillable =['family_name','scientific_name','identified_as','collector_name','locality','country','habitat','plant_description','sheet_image_path','sheet_thumbnail_path','sheet_original_path','latitude','longitude','plant_id','institution_id','institution_name','collection_date','modified_date','source_image_id'];

    protected $casts = [
        'collection_date' => 'datetime',
        'modified_date' => 'datetime',
    ];

    public function sourceImage(): BelongsTo
    {
        return $this->belongsTo(ExtractJobImage::class, 'source_image_id', 'image_id');
    }
}
