import { resolveCsrfToken } from '@/lib/csrf';

// Runs the PCD folder-upload batch outside of any single page component, as
// plain module state — not React state. Inertia navigation swaps the
// mounted page component but never reloads the browser tab or aborts
// in-flight `fetch()` calls, so a loop that lives here (rather than inside
// annotate.tsx) keeps running to completion regardless of which page the
// user is looking at. Only a hard browser reload/close stops it, and only
// for whatever file was still in-flight at that exact moment — everything
// uploaded before that point is already saved server-side.

export type PcdUploadedImage = {
    id: number;
    originalFilename: string;
    uploadFolder: string | null;
    thumbnailUrl: string | null;
    width: number;
    height: number;
    split: 'train' | 'val' | 'test' | null;
    annotationCount: number;
    createdAt: string | null;
};

export type PcdBoxPayload = {
    class_id: number;
    x_center: number;
    y_center: number;
    width: number;
    height: number;
};

export type PcdUploadState = {
    isUploading: boolean;
    completed: number;
    total: number;
    failures: string[];
};

const IDLE_STATE: PcdUploadState = { isUploading: false, completed: 0, total: 0, failures: [] };

let state: PcdUploadState = IDLE_STATE;
const listeners = new Set<() => void>();

// Fires once per successfully uploaded image, but only while something is
// listening (i.e. the annotate page happens to be mounted) — the manager
// doesn't need to buffer completed images itself, since the page re-fetches
// the authoritative list from the server on every mount anyway. The source
// `File` is passed back (not just the filename) so a caller matching this
// against a local pending-upload list can't confuse two files that happen to
// share a name in different subfolders.
let onImageUploaded: ((image: PcdUploadedImage, file: File) => void) | null = null;

function setState(next: PcdUploadState) {
    state = next;
    listeners.forEach((listener) => listener());
}

export function subscribePcdUpload(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getPcdUploadSnapshot(): PcdUploadState {
    return state;
}

export function setPcdImageUploadedListener(listener: ((image: PcdUploadedImage, file: File) => void) | null) {
    onImageUploaded = listener;
}

type FileWithRelativePath = File & { webkitRelativePath?: string };

// Folder selection (webkitdirectory) stamps webkitRelativePath on every File
// as "<picked-folder>/<subpath>/<name>" — drop the filename to get the
// folder. Empty for files chosen via the plain multi-file picker.
function folderPathFor(file: File): string | null {
    const relativePath = (file as FileWithRelativePath).webkitRelativePath;
    if (!relativePath) return null;
    const folder = relativePath.split('/').slice(0, -1).join('/');
    return folder || null;
}

// annotationsByFile: boxes drawn locally before upload (the "annotate
// offline" PCD flow) — attached per-file so they're created server-side in
// the same request/transaction as the image itself.
export function startPcdUpload(files: File[], annotationsByFile?: Map<File, PcdBoxPayload[]>): void {
    if (state.isUploading || files.length === 0) return;

    setState({ isUploading: true, completed: 0, total: files.length, failures: [] });

    void (async () => {
        const failures: string[] = [];

        for (const [i, file] of files.entries()) {
            try {
                const formData = new FormData();
                formData.append('image', file);
                const folder = folderPathFor(file);
                if (folder) formData.append('upload_folder', folder);
                const boxes = annotationsByFile?.get(file);
                if (boxes && boxes.length > 0) formData.append('annotations', JSON.stringify(boxes));
                const response = await fetch('/api/pcd-images', {
                    method: 'POST',
                    headers: { Accept: 'application/json', 'X-CSRF-TOKEN': resolveCsrfToken() },
                    credentials: 'same-origin',
                    body: formData,
                });
                const payload = await response.json().catch(() => ({}));
                if (!response.ok) {
                    throw new Error(payload.message || 'Upload failed.');
                }
                onImageUploaded?.(payload.image as PcdUploadedImage, file);
            } catch (error) {
                failures.push(`${file.name} (${error instanceof Error ? error.message : 'upload failed'})`);
            }
            setState({ ...state, completed: i + 1, failures: [...failures] });
        }

        setState({ ...state, isUploading: false });
    })();
}
