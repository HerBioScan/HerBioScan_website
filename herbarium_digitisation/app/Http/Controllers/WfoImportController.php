<?php

namespace App\Http\Controllers;

use App\Jobs\ProcessWfoImportJob;
use App\Models\WfoImportRun;
use App\Models\WfoName;
use App\Models\WfoSynonym;
use App\Models\WfoTaxon;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Inertia;
use Inertia\Response;

class WfoImportController extends Controller
{
    public function index(): Response
    {
        return Inertia::render('admin/wfo_import', [
            'currentCounts' => [
                'names' => WfoName::count(),
                'taxa' => WfoTaxon::count(),
                'synonyms' => WfoSynonym::count(),
            ],
            'runs' => WfoImportRun::with('initiator:user_id,name')
                ->latest()
                ->limit(10)
                ->get()
                ->map(fn (WfoImportRun $run) => [
                    'id' => $run->id,
                    'sourceDirectory' => $run->source_directory,
                    'genus' => $run->genus,
                    'status' => $run->status,
                    'nameCount' => $run->name_count,
                    'taxonCount' => $run->taxon_count,
                    'synonymCount' => $run->synonym_count,
                    'errorMessage' => $run->error_message,
                    'initiatedBy' => $run->initiator?->name,
                    'createdAt' => $run->created_at?->format('d/m/Y H:i'),
                ]),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $request->validate([
            'source_directory' => ['required', 'string', 'max:2048'],
        ]);

        $directory = rtrim($request->string('source_directory')->toString(), '/\\');

        $missing = array_values(array_filter(
            ProcessWfoImportJob::REQUIRED_FILES,
            fn ($file) => !is_file($directory . DIRECTORY_SEPARATOR . $file),
        ));

        if (!is_dir($directory) || !empty($missing)) {
            return back()->withErrors([
                'source_directory' => is_dir($directory)
                    ? __('Missing required file(s) in that directory: :files', ['files' => implode(', ', $missing)])
                    : __('That directory does not exist on the server.'),
            ]);
        }

        $run = WfoImportRun::create([
            'initiated_by' => Auth::id(),
            'source_directory' => $directory,
            'genus' => 'Dipterocarpus',
            'status' => 'pending',
        ]);

        ProcessWfoImportJob::dispatch($run->id);

        return back()->with('runId', $run->id);
    }
}
