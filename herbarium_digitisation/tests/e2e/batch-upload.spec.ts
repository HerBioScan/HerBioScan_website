import type { Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from './fixtures';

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

const JOB = 'e2e-mock-job';

// The page uploads on pick (chunks of 10, one job), then polls the job status until the quality check
// finishes. Nothing here may reach the real endpoints: the upload writes to object storage (unreachable
// here) and the single-threaded server would then stall the *next* test's navigation.
async function stubUpload(page: Page, imageCount: () => number) {
    const chunks: { files: number; jobId?: string; finalize?: string }[] = [];
    await page.route('**/digitisation', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        const body = route.request().postDataBuffer()?.toString('latin1') ?? '';
        const field = (name: string) =>
            new RegExp(`name="${name}"\r\n\r\n([^\r]*)`).exec(body)?.[1];
        chunks.push({
            files: (body.match(/name="files\[\]"/g) ?? []).length,
            jobId: field('job_id'),
            finalize: field('finalize'),
        });
        await route.fulfill({ json: { job_id: JOB } });
    });
    await page.route(`**/api/digitisation/jobs/${JOB}/status`, (route) =>
        route.fulfill({
            json: {
                iqc_status: 'completed',
                images: Array.from({ length: imageCount() }, (_, i) => ({
                    image_id: i + 1,
                    original_filename: `leaf_${i + 1}.png`,
                    iqc_decision: 'accept',
                })),
            },
        }),
    );

    return chunks;
}

test.describe('digitisation page', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/digitisation');
    });

    const input = (page: Page) => page.locator('input[type=file]');

    test('multiselect uploads on pick: 23 images go up as 10 + 10 + 3 into ONE job', async ({ page }) => {
        const chunks = await stubUpload(page, () => 23);

        await input(page).setInputFiles(memoryFiles(23));

        await expect(page.getByAltText(/^Specimen \d+$/)).toHaveCount(23);
        await expect.poll(() => chunks.length).toBe(3);
        expect(chunks.map((c) => c.files)).toEqual([10, 10, 3]);
        expect(chunks[0].jobId).toBeUndefined(); // the first chunk opens the job...
        expect(chunks[1].jobId).toBe(JOB); // ...the rest append to it
        expect(chunks[2].jobId).toBe(JOB);
        expect(chunks.map((c) => c.finalize)).toEqual(['0', '0', '1']); // only the last starts the check
    });

    test('non-images in the selection are skipped', async ({ page }) => {
        const chunks = await stubUpload(page, () => 2);

        await input(page).setInputFiles([
            ...memoryFiles(2),
            { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') },
        ]);

        await expect(page.getByAltText(/^Specimen \d+$/)).toHaveCount(2);
        await expect.poll(() => chunks.length).toBe(1);
        expect(chunks[0].files).toBe(2);
    });

    test('Next Step stays disabled until an image passes, then submits the job and opens it', async ({ page }) => {
        let accepted = false;
        const chunks = await stubUpload(page, () => 2);
        // The stub above answers "accepted" at once; hold the status back to see the disabled state.
        await page.route(`**/api/digitisation/jobs/${JOB}/status`, (route) =>
            accepted
                ? route.fallback()
                : route.fulfill({ json: { iqc_status: 'running', images: [] } }),
        );
        const submits: string[] = [];
        await page.route(`**/api/digitisation/jobs/${JOB}/submit`, (route) => {
            submits.push(route.request().method());

            return route.fulfill({ json: { message: 'Submitted.' } });
        });
        // /digitisation1 loads the job it was handed; give it nothing to chase.
        await page.route(`**/api/digitisation/jobs/${JOB}/**`, (route) =>
            /\/(submit|status)$/.test(route.request().url())
                ? route.fallback()
                : route.fulfill({ status: 404, json: {} }),
        );

        // the Next Step button shows what it is waiting for in place of its label
        const waiting = page
            .locator('button[disabled]')
            .filter({ hasText: /Uploading|Validating|Waiting for (upload|validation)/ });
        await input(page).setInputFiles(memoryFiles(2));
        await expect.poll(() => chunks.length).toBe(1);
        await expect(page.getByRole('button', { name: 'Next Step' })).toHaveCount(0);
        await expect(waiting).toBeVisible();

        accepted = true;
        await expect(page.getByRole('button', { name: 'Next Step' })).toBeEnabled({ timeout: 15_000 });
        await page.getByRole('button', { name: 'Next Step' }).click();

        await expect.poll(() => submits).toEqual(['POST']);
        await expect(page).toHaveURL(`/digitisation1?job_id=${JOB}`);
    });

    test('a pick after an upload starts a fresh batch instead of appending', async ({ page }) => {
        const chunks = await stubUpload(page, () => 3);

        await input(page).setInputFiles(memoryFiles(2));
        await expect(page.getByAltText(/^Specimen \d+$/)).toHaveCount(2);
        await expect.poll(() => chunks.length).toBe(1);

        // the first files already belong to their own job and must not be uploaded again
        await input(page).setInputFiles(memoryFiles(3));
        await expect(page.getByAltText(/^Specimen \d+$/)).toHaveCount(3);
        await expect.poll(() => chunks.length).toBe(2);
        expect(chunks.map((c) => c.files)).toEqual([2, 3]);
        expect(chunks[1].jobId).toBeUndefined(); // a new job, not an append to the first
    });

    test('drag-and-drop stages files', async ({ page }) => {
        await stubUpload(page, () => 2);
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
