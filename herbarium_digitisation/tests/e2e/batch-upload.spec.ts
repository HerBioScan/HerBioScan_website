import { expect, test } from './fixtures';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Runs as the seeded user (storageState from auth.setup.ts) against the e2e app.

// 1x1 PNG: a real image, so Laravel's content-based mimes rule accepts it.
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
);

// folder/ { img_01..img_N.png, notes.txt, nested/img_N+1.png }
function makeFolder(imageCount: number): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-batch-'));
    fs.mkdirSync(path.join(root, 'nested'));
    for (let i = 1; i < imageCount; i++) {
        fs.writeFileSync(
            path.join(root, `img_${String(i).padStart(2, '0')}.png`),
            PNG,
        );
    }
    fs.writeFileSync(path.join(root, 'nested', 'last.png'), PNG);
    fs.writeFileSync(path.join(root, 'notes.txt'), 'not an image');

    return root;
}

const memoryFiles = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
        name: `leaf_${i + 1}.png`,
        mimeType: 'image/png',
        buffer: PNG,
    }));

test.describe('digitisation page', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/digitisation');
    });

    // fixme x3: stale since 657c886 (upload on pick for IQC) and d835c90 (folder
    // upload removed): the page now shows "Next Step", not "Upload N images".
    // Rewrite in the Phase 4 digitisation-flow specs against the current flow.
    test.fixme('multiselect stages thumbnails and does not upload yet', async ({
        page,
    }) => {
        const posts: string[] = [];
        page.on('request', (r) => {
            if (r.method() === 'POST' && r.url().endsWith('/digitisation')) {
                posts.push(r.url());
            }
        });

        await page.locator('input[type=file]:not([webkitdirectory])').setInputFiles(
            memoryFiles(3),
        );

        await expect(page.getByAltText(/^Specimen \d+$/)).toHaveCount(3);
        await expect(
            page.getByRole('button', { name: /Upload 3 images/ }),
        ).toBeVisible();
        expect(posts).toHaveLength(0);
    });

    test.fixme('adding more files appends instead of replacing', async ({ page }) => {
        const input = page.locator('input[type=file]:not([webkitdirectory])');
        await input.setInputFiles(memoryFiles(2));
        await input.setInputFiles(memoryFiles(3));

        await expect(page.getByAltText(/^Specimen \d+$/)).toHaveCount(5);
        await expect(
            page.getByRole('button', { name: /Upload 5 images/ }),
        ).toBeVisible();
    });

    test('drag-and-drop stages files', async ({ page }) => {
        // The page uploads on pick for quality check. Never let that reach the real endpoint:
        // it writes to object storage (unreachable here) and the single-threaded server then
        // stalls the *next* test's navigation until the write times out.
        await page.route('**/digitisation', (route) =>
            route.request().method() === 'POST'
                ? route.fulfill({ status: 500, json: { message: 'e2e: upload stubbed' } })
                : route.continue(),
        );
        const dataTransfer = await page.evaluateHandle((b64) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const dt = new DataTransfer();
            ['a.png', 'b.png'].forEach((name) =>
                dt.items.add(new File([bytes], name, { type: 'image/png' })),
            );

            return dt;
        }, PNG.toString('base64'));

        await page
            .locator('label', { hasText: 'Click to upload' })
            .dispatchEvent('drop', { dataTransfer });

        await expect(page.getByAltText(/^Specimen \d+$/)).toHaveCount(2);
    });

    test.fixme('folder pick skips non-images; upload is chunked into ONE job', async ({
        page,
    }) => {
        test.setTimeout(120_000); // real uploads: thumbnails + S3 per file
        // By default the endpoint is mocked so this checks the client chunking
        // protocol without needing S3/SeaweedFS; the server side is covered by
        // tests/Feature/DigitisationChunkedUploadTest.php. Set E2E_REAL_UPLOAD=1
        // to hit the real backend (creates a "PW e2e batch" job).
        const real = process.env.E2E_REAL_UPLOAD === '1';
        if (!real) {
            await page.route('**/digitisation', (route) =>
                route.request().method() === 'POST'
                    ? route.fulfill({ json: { job_id: 'mock-job-id' } })
                    : route.fallback(),
            );
        }
        const folder = makeFolder(23); // 22 top-level + 1 nested = 23 images
        await page.getByPlaceholder('Run name (optional)').fill('PW e2e batch');

        await page.locator('input[webkitdirectory]').setInputFiles(folder);

        await expect(page.getByAltText(/^Specimen \d+$/)).toHaveCount(23);
        await expect(
            page.getByText(/1 non-image files were skipped/),
        ).toBeVisible();

        const chunks: { body: string }[] = [];
        page.on('request', (r) => {
            if (r.method() === 'POST' && r.url().endsWith('/digitisation')) {
                chunks.push({ body: r.postDataBuffer()?.toString('latin1') ?? '' });
            }
        });
        const responses: { job_id: string }[] = [];
        page.on('response', async (r) => {
            if (r.request().method() === 'POST' && r.url().endsWith('/digitisation')) {
                responses.push(await r.json());
            }
        });

        await page.getByRole('button', { name: /Upload 23 images/ }).click();

        // 23 images -> 10 + 10 + 3
        await expect.poll(() => responses.length, { timeout: 60_000 }).toBe(3);
        expect(chunks).toHaveLength(3);

        const field = (body: string, name: string) =>
            new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(body)?.[1];
        const count = (body: string) => (body.match(/name="files\[\]"/g) ?? []).length;

        expect(chunks.map((c) => count(c.body))).toEqual([10, 10, 3]);
        expect(field(chunks[0].body, 'job_id')).toBeUndefined();
        expect(field(chunks[0].body, 'finalize')).toBe('0');
        expect(field(chunks[1].body, 'job_id')).toBe(responses[0].job_id);
        expect(field(chunks[1].body, 'finalize')).toBe('0');
        expect(field(chunks[2].body, 'job_id')).toBe(responses[0].job_id);
        expect(field(chunks[2].body, 'finalize')).toBe('1');
        expect(new Set(responses.map((r) => r.job_id)).size).toBe(1);

        if (real) {
            // Server side: one job holding all 23 images.
            const status = await page.request.get(
                `/api/digitisation/jobs/${responses[0].job_id}/status`,
                { headers: { Accept: 'application/json' } },
            );
            expect((await status.json()).uploaded_images_count).toBe(23);
        }
    });
});

test.describe('identification page (API mocked)', () => {
    test.beforeEach(async ({ page }) => {
        let nextId = 100;
        await page.route('**/api/identify', (route) =>
            route.fulfill({ json: { request_id: nextId++ } }),
        );
        await page.route('**/api/identification-status/*', (route) => {
            const id = Number(route.request().url().split('/').pop());
            return route.fulfill({
                json: {
                    id,
                    status: 'completed',
                    image_url: `data:image/png;base64,${PNG.toString('base64')}`,
                    heatmap_url: null,
                    predictions: [
                        { species: `Species ${id}`, confidence: 90, class_index: 0 },
                    ],
                },
            });
        });
        await page.goto('/identification');
    });

    test('single image keeps the old flow (no queue strip)', async ({ page }) => {
        const identify = page.waitForRequest('**/api/identify');
        await page.locator('input[type=file]:not([webkitdirectory])').setInputFiles(
            memoryFiles(1),
        );
        await identify;

        await expect(page.getByRole('button', { name: 'Done' })).toHaveCount(0);
    });

    test('multiselect shows a queue; each item uploads once and opens its result', async ({
        page,
    }) => {
        const identifies: string[] = [];
        page.on('request', (r) => {
            if (r.method() === 'POST' && r.url().endsWith('/api/identify')) {
                identifies.push(r.url());
            }
        });

        await page.locator('input[type=file]:not([webkitdirectory])').setInputFiles(
            memoryFiles(3),
        );

        const strip = page.locator('button:has(img[alt^="leaf_"])');
        await expect(strip).toHaveCount(3);
        await expect.poll(() => identifies.length).toBe(3);

        // Badges flip to "Done" once the status poll (4s) sees completed.
        await expect(strip.filter({ hasText: 'Done' })).toHaveCount(3, {
            timeout: 20_000,
        });

        const status2 = page.waitForRequest('**/api/identification-status/101');
        await strip.nth(1).click();
        await status2;
        await expect(page.getByText('Species 101').first()).toBeVisible();
    });

    test('folder pick filters non-images and shows a notice', async ({ page }) => {
        const folder = makeFolder(3); // 2 top-level + 1 nested = 3 images + 1 txt
        await page.locator('input[webkitdirectory]').setInputFiles(folder);

        await expect(page.locator('button:has(img[alt$=".png"])')).toHaveCount(3);
        await expect(page.getByText('1 non-image files skipped.')).toBeVisible();
    });

    test('selection with no images shows an error and uploads nothing', async ({
        page,
    }) => {
        let posted = false;
        page.on('request', (r) => {
            if (r.url().endsWith('/api/identify')) posted = true;
        });

        await page
            .locator('input[type=file]:not([webkitdirectory])')
            .setInputFiles({
                name: 'notes.txt',
                mimeType: 'text/plain',
                buffer: Buffer.from('hi'),
            });

        await expect(page.getByText(/No supported images found/)).toBeVisible();
        expect(posted).toBe(false);
    });
});
