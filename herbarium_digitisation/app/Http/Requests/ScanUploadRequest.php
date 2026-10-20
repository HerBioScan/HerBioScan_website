<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class ScanUploadRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'run_name' => ['sometimes', 'nullable', 'string', 'max:128'],
            'files'    => ['required', 'array', 'min:1', 'max:20'],
            'files.*'  => ['required', 'file', 'mimes:jpg,jpeg,png,tiff,tif,heic,heif,webp', 'max:51200'],
        ];
    }
}
