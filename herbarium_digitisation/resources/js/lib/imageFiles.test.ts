import { describe, expect, it } from 'vitest';
import { MAX_FILE_MB, filterImages } from './imageFiles';

// A File whose reported size is `bytes`, without allocating that much memory.
const fileOfSize = (name: string, bytes: number) => {
    const file = new File(['x'], name, { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: bytes });

    return file;
};

describe('filterImages', () => {
    it('accepts supported images under the size cap', () => {
        const result = filterImages([fileOfSize('a.png', 1024)]);

        expect(result.accepted).toHaveLength(1);
        expect(result.skipped).toBe(0);
        expect(result.oversized).toBe(0);
    });

    it('accepts a file exactly at the cap and drops one byte over', () => {
        const cap = MAX_FILE_MB * 1024 * 1024;
        const result = filterImages([
            fileOfSize('at.png', cap),
            fileOfSize('over.png', cap + 1),
        ]);

        expect(result.accepted.map((f) => f.name)).toEqual(['at.png']);
        expect(result.oversized).toBe(1);
    });

    it('counts non-images as skipped, separately from oversized', () => {
        const result = filterImages([
            fileOfSize('notes.txt', 10),
            fileOfSize('huge.tif', MAX_FILE_MB * 1024 * 1024 + 1),
            fileOfSize('ok.jpg', 10),
        ]);

        expect(result.accepted.map((f) => f.name)).toEqual(['ok.jpg']);
        expect(result.skipped).toBe(1);
        expect(result.oversized).toBe(1);
    });
});
