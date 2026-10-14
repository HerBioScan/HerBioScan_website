<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class SubmitDigitisationJobRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        $rules = [
            'run_name'  => ['required', 'string', 'max:128'],
            // The client uploads a batch in chunks (XAMPP caps a request at 20 files / 40 MB).
            // `job_id` appends to an existing job; the pipeline starts when `finalize` is true.
            'job_id'    => ['nullable', 'string', 'exists:extract_jobs,external_job_id'],
            'finalize'  => ['nullable', 'boolean'],
            'files'     => ['required', 'array', 'min:1', 'max:10'],
            'files.*'   => ['required', 'file', 'mimes:jpg,jpeg,png,tiff,tif', 'max:51200'],
        ];

        // config_overrides validation omitted until auth/admin is re-enabled

        return $rules;
    }

    /**
     * Strip config_overrides for non-admin users before validation runs.
     * This ensures the field never reaches the service layer even if manually posted.
     */
    protected function prepareForValidation(): void
    {
        $this->request->remove('config_overrides');
    }

    /**
     * Return the sanitized config overrides for admin users, or an empty array.
     */
    public function sanitizedConfigOverrides(): array
    {
        if (!auth()->user()?->is_admin) {
            return [];
        }

        return $this->input('config_overrides', []);
    }
}
