<?php

namespace App\Services;

use Illuminate\Support\Facades\Http; // Laravel HTTP client
use Illuminate\Http\UploadedFile;     // Represents uploaded files

class HerbariumOCRService
{
    // Base URL of your Python endpoint
    private string $baseUrl;

    public function __construct()
    {
        $this->baseUrl = 'http://127.0.0.1:8005'; // change to your endpoint
    }

    /**
     * Submit files to the Python endpoint.
     *
     * @param UploadedFile[] $files Array of uploaded files
     * @param string $jobId Unique job ID
     * @return array JSON response from Python
     * @throws \Exception on failure
     */
    public function submitJob(array $files, string $jobId): array
    {
        // Prepare files for multipart upload
        $multipartData = [];
        foreach ($files as $file) {
            $multipartData[] = [
                'name'     => 'files[]',           // the field name expected by Python
                'contents' => fopen($file->getPathname(), 'r'), // open the file
                'filename' => $file->getClientOriginalName(),   // original name
            ];
        }

        // Send POST request to Python
        $response = Http::attachMultipart($multipartData)
            ->post($this->baseUrl . '/process', [
                'job_id' => $jobId, // also send the job ID
            ]);

        // If Python returned an error
        if ($response->failed()) {
            throw new \Exception('Python endpoint error: ' . $response->body());
        }

        // Return the JSON response
        return $response->json();
    }
}