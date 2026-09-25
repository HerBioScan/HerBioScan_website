import { resolveXsrfCookie } from '@/lib/csrf';

// Each specimen folder may contain a .json file. The user names the top-level
// key whose value holds the "field: value" rows used to prefill the
// structured fields (blank turns prefilling off). A row's value can be a plain
// string, or an object — then its `suggestion`, falling back to `original`,
// is used.
const PREFILL_FIELDS = [
    'species', 'genus', 'family', 'country', 'region', 'locality',
    'elevation', 'coordinates', 'institution', 'collector', 'collection_date',
];

async function readPrefill(jsonFile: File | null, key: string): Promise<Record<string, string>> {
    if (!jsonFile || !key) return {};

    try {
        const rows = JSON.parse(await jsonFile.text())?.[key];
        if (!rows || typeof rows !== 'object') return {};

        const prefill: Record<string, string> = {};
        for (const field of PREFILL_FIELDS) {
            const row = rows[field];
            const value = typeof row === 'object' && row !== null ? row.suggestion || row.original : row;
            if (typeof value === 'string' && value.trim() !== '') prefill[field] = value.trim();
        }
        return prefill;
    } catch {
        return {};
    }
}

// Uploads an OCR batch folder as a server-side job, outside any page
// component (same reasoning as pcdUploadManager: Inertia navigation never
// aborts in-flight fetches, so module state keeps running while the user
// browses elsewhere). The batch record is created first to get its ID, then
// every entry is uploaded against it as a draft. Entries are keyed by folder
// path server-side, so a failed entry can be retried without duplicates.

export type BatchUploadEntry = {
    path: string;
    rawOcrFile: File;
    concatFile: File | null;
    originalFile: File | null;
    jsonFile: File | null;
};

export type BatchUploadState = {
    isUploading: boolean;
    batchId: number | null;
    name: string;
    completed: number;
    total: number;
    failures: string[];
    startedAt: number | null;
};

const IDLE_STATE: BatchUploadState = {
    isUploading: false,
    batchId: null,
    name: '',
    completed: 0,
    total: 0,
    failures: [],
    startedAt: null,
};

const CONCURRENCY = 3;

let state: BatchUploadState = IDLE_STATE;
const listeners = new Set<() => void>();

function setState(next: BatchUploadState) {
    state = next;
    listeners.forEach((listener) => listener());
}

export function subscribeBatchUpload(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getBatchUploadSnapshot(): BatchUploadState {
    return state;
}

async function postJson(url: string, body: BodyInit, json = false) {
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'X-XSRF-TOKEN': resolveXsrfCookie(),
            ...(json ? { 'Content-Type': 'application/json' } : {}),
        },
        credentials: 'same-origin',
        body,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(payload.message || 'Upload failed.');
    }
    return payload;
}

async function uploadEntry(batchId: number, entry: BatchUploadEntry, prefillKey: string) {
    const formData = new FormData();
    formData.append('source_filename', entry.path);
    formData.append('raw_ocr_text', await entry.rawOcrFile.text());
    if (entry.originalFile) formData.append('original_image', entry.originalFile);
    if (entry.concatFile) formData.append('concat_image', entry.concatFile);
    Object.entries(await readPrefill(entry.jsonFile, prefillKey)).forEach(([field, value]) => {
        formData.append(`edited_details[${field}]`, value);
    });

    const payload = await postJson(`/api/annotation-batches/${batchId}/entries`, formData);
    if (payload.imageFailed) {
        throw new Error('image failed to store');
    }
}

export function startBatchUpload(name: string, entries: BatchUploadEntry[], prefillKey: string): void {
    if (state.isUploading || entries.length === 0) return;

    setState({
        ...IDLE_STATE,
        isUploading: true,
        name,
        total: entries.length,
        startedAt: Date.now(),
    });

    void (async () => {
        let batchId: number;
        try {
            const created = await postJson(
                '/api/annotation-batches',
                JSON.stringify({ name, total_entries: entries.length }),
                true,
            );
            batchId = created.id as number;
        } catch (error) {
            setState({
                ...state,
                isUploading: false,
                failures: [`Could not create the batch (${error instanceof Error ? error.message : 'unknown error'})`],
            });
            return;
        }

        setState({ ...state, batchId });

        const failures: string[] = [];
        const queue = [...entries];

        const worker = async () => {
            for (let entry = queue.shift(); entry; entry = queue.shift()) {
                try {
                    await uploadEntry(batchId, entry, prefillKey.trim());
                } catch (error) {
                    failures.push(`${entry.path} (${error instanceof Error ? error.message : 'upload failed'})`);
                }
                setState({ ...state, completed: state.completed + 1, failures: [...failures] });
            }
        };

        await Promise.all(Array.from({ length: CONCURRENCY }, worker));

        setState({ ...state, isUploading: false });
    })();
}

export function dismissBatchUploadResult(): void {
    if (!state.isUploading) setState(IDLE_STATE);
}

// "about 3 min left" style estimate from the pace so far; null until there's
// enough progress for the number to mean anything.
export function formatEta(startedAt: number | null, completed: number, total: number, now = Date.now()): string | null {
    if (!startedAt || completed < 2 || completed >= total) return null;
    const msLeft = ((now - startedAt) / completed) * (total - completed);
    const seconds = Math.max(1, Math.round(msLeft / 1000));
    if (seconds < 60) return `~${seconds}s left`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `~${minutes} min left`;
    return `~${Math.floor(minutes / 60)}h ${minutes % 60}m left`;
}
