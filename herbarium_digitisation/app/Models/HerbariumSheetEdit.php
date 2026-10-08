<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class HerbariumSheetEdit extends Model
{
    protected $table = 'herbarium_sheet_edits';
    protected $primaryKey = 'edit_id';

    public const CREATED_AT = null;
    public const UPDATED_AT = null;

    protected $fillable = [
        'sheet_id',
        'edited_by',
        'changes',
        'edited_at',
    ];

    protected $casts = [
        'changes' => 'array',
        'edited_at' => 'datetime',
    ];

    public function sheet(): BelongsTo
    {
        return $this->belongsTo(HerbariumSheets::class, 'sheet_id', 'sheet_id');
    }

    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'edited_by', 'user_id');
    }
}
