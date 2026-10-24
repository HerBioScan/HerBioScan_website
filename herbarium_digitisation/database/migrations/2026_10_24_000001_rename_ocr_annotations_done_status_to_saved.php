<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * OcrAnnotation::status's "done" value is renamed to "saved" everywhere
     * (AnnotationController's queries/validation rule, the frontend's status
     * literal) - this updates existing rows to match and changes the
     * column's default accordingly. 'draft' is unaffected.
     */
    public function up(): void
    {
        DB::table('ocr_annotations')->where('status', 'done')->update(['status' => 'saved']);

        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->string('status', 16)->default('saved')->change();
        });
    }

    public function down(): void
    {
        Schema::table('ocr_annotations', function (Blueprint $table) {
            $table->string('status', 16)->default('done')->change();
        });

        DB::table('ocr_annotations')->where('status', 'saved')->update(['status' => 'done']);
    }
};
