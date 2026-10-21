// Shared picker helpers for batch image upload (digitisation + identification).
// Keep in sync with the server rule: mimes:jpg,jpeg,png,tiff,tif

export const ACCEPT =
    'image/jpeg,image/png,image/tiff,.jpg,.jpeg,.png,.tif,.tiff';

const IMAGE_EXT = /\.(jpe?g|png|tiff?)$/i;

// A folder pick returns every file in it, so filter by extension.
// Server cap per file on /digitisation and /api/identify (51200 KB).
export const MAX_FILE_MB = 50;
const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;

// Files over the size cap are dropped here instead of failing after upload.
export function filterImages(files: File[]): {
    accepted: File[];
    skipped: number;
    oversized: number;
} {
    const images = files.filter((file) => IMAGE_EXT.test(file.name));
    const accepted = images.filter((file) => file.size <= MAX_FILE_BYTES);

    return {
        accepted,
        skipped: files.length - images.length,
        oversized: images.length - accepted.length,
    };
}

// Spread onto a hidden <input type="file"> to make it a folder picker.
// React's typings don't know `webkitdirectory`, hence the cast.
export const folderInputProps = { webkitdirectory: '' } as Record<
    string,
    string
>;

const readAllEntries = (reader: FileSystemDirectoryReader) =>
    new Promise<FileSystemEntry[]>((resolve, reject) => {
        const all: FileSystemEntry[] = [];
        // readEntries returns at most ~100 entries per call; loop until empty.
        const next = () =>
            reader.readEntries((batch) => {
                if (batch.length === 0) return resolve(all);
                all.push(...batch);
                next();
            }, reject);
        next();
    });

async function walk(entry: FileSystemEntry): Promise<File[]> {
    if (entry.isFile) {
        return [
            await new Promise<File>((resolve, reject) =>
                (entry as FileSystemFileEntry).file(resolve, reject),
            ),
        ];
    }

    const children = await readAllEntries(
        (entry as FileSystemDirectoryEntry).createReader(),
    );

    return (await Promise.all(children.map(walk))).flat();
}

// Files from a drop event, descending into dropped folders.
export async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
    // Entries must be grabbed synchronously, before the first await.
    const entries = Array.from(dt.items ?? [])
        .map((item) => item.webkitGetAsEntry?.())
        .filter((entry): entry is FileSystemEntry => !!entry);

    if (entries.length === 0) return Array.from(dt.files);

    return (await Promise.all(entries.map(walk))).flat();
}
