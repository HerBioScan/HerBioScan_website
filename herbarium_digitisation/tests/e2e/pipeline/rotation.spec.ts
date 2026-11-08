import { createServer, type Server } from 'node:http';
import { ADMIN_STATE, FAKE_HERBASCAN, FAKE_OCR, TOKENS } from '../env';
import { expect, test } from '../fixtures';
import { requestAsSession } from '../helpers/api';

// Rotating a sheet in the review modal must change the pixels OCR and HerbaScan receive, not just the
// preview. Plays both services with small receivers (the e2e app is pointed at them in playwright.config.ts),
// drives the real modal, and reads back what each received.
// Runs after browse/pages.spec.ts, which counts the /job list this job joins once IQC completes.
test.describe.configure({ mode: 'serial' });

const JOB = 'e2e-rotation';
type Received = { url: string; body: Buffer };

const receivers: Array<{ name: string; port: number; server?: Server; received: Received[] }> = [
    { name: 'HerbaScan', port: FAKE_HERBASCAN.port, received: [] },
    { name: 'OCR', port: FAKE_OCR.port, received: [] },
];

// The sheet is 60x30 (red left half, blue right half); width and height are IHDR bytes 16..23.
const pngIn = (body: Buffer) => {
    const start = body.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(start, 'a PNG part in the request').toBeGreaterThanOrEqual(0);
    const width = body.readUInt32BE(start + 16);
    const height = body.readUInt32BE(start + 20);
    // IEND chunk (type + CRC) ends the file
    const end = body.indexOf(Buffer.from('IEND'), start) + 8;

    return { width, height, bytes: body.subarray(start, end) };
};

test.beforeAll(async () => {
    await Promise.all(
        receivers.map(
            (r) =>
                new Promise<void>((resolve, reject) => {
                    r.server = createServer((req, res) => {
                        const chunks: Buffer[] = [];
                        req.on('data', (c: Buffer) => chunks.push(c));
                        req.on('end', () => {
                            r.received.push({ url: req.url ?? '', body: Buffer.concat(chunks) });
                            res.writeHead(202, { 'Content-Type': 'application/json' }).end('{"status":"accepted"}');
                        });
                    });
                    r.server.once('error', (e) => reject(new Error(`${r.name} receiver: port ${r.port} unavailable (${e.message})`)));
                    r.server.listen(r.port, '127.0.0.1', resolve);
                }),
        ),
    );
});

test.afterAll(async ({ browser }) => {
    receivers.forEach((r) => r.server?.close());
    // restore the baseline (all stages off) for later specs
    const admin = await browser.newContext({ storageState: ADMIN_STATE });
    const page = await admin.newPage();
    await page.goto('/');
    for (const service of ['ocr', 'herbascan']) {
        await requestAsSession(page, 'POST', '/admin/pipeline-settings', { service, enabled: false });
    }
    await admin.close();
});

test('switch OCR and HerbaScan on and let IQC accept the upload', async ({ browser, request }) => {
    const admin = await browser.newContext({ storageState: ADMIN_STATE });
    const page = await admin.newPage();
    await page.goto('/');
    for (const service of ['ocr', 'herbascan']) {
        const res = await requestAsSession(page, 'POST', '/admin/pipeline-settings', { service, enabled: true });
        expect(res.ok(), `enable ${service}`).toBeTruthy();
    }
    await admin.close();

    const res = await request.post(`/api/internal/iqc/jobs/${JOB}/status`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${TOKENS.IQC_CALLBACK_TOKEN}` },
        data: {
            status: 'completed',
            summary: { accepted: 1, rejected: 0 },
            images: [{ stored_path: 'e2e-rotation/sheet.png', filename: 'sheet.png', decision: 'accept', normalized_rotation: 0 }],
        },
    });
    expect(res.status()).toBe(200);
});

test('rotating in the review modal and starting the job sends both services the upright sheet', async ({ page }) => {
    await page.goto('/job');
    const card = page.locator('h3', { hasText: 'E2E rotation' }).locator('xpath=ancestor::*[.//button[contains(., "Review & Start Job")]][1]');
    await card.getByRole('button', { name: 'Review & Start Job' }).click();

    await page.getByRole('button', { name: '↻ Rotate' }).click();
    // the correction is saved server-side before the job is started
    await expect
        .poll(async () => (await (await page.request.get(`/api/digitisation/jobs/${JOB}/status`, { headers: { Accept: 'application/json' } })).json()).images[0].manual_rotation)
        .toBe(90);

    const submit = page.waitForResponse((res) => res.url().endsWith(`/api/digitisation/jobs/${JOB}/submit`));
    await page.getByRole('button', { name: /^Start Job \(/ }).click();
    const response = await submit;
    const outcome = await response.json();
    expect(response.status(), JSON.stringify(outcome)).toBe(200);
    expect(outcome.warnings, JSON.stringify(outcome)).toEqual([]);
    await expect.poll(() => receivers.every((r) => r.received.length > 0), { timeout: 30_000 }).toBe(true);

    for (const r of receivers) {
        const { width, height } = pngIn(r.received[0].body);
        expect([width, height], `${r.name} got the sheet turned from 60x30`).toEqual([30, 60]);
    }

    // clockwise: the left (red) half ends up on top
    const { bytes } = pngIn(receivers[0].received[0].body);
    const [top, bottom] = await page.evaluate(async (b64) => {
        const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
        const bitmap = await createImageBitmap(blob);
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        const at = (y: number) => Array.from(ctx.getImageData(15, y, 1, 1).data.slice(0, 3));

        return [at(5), at(bitmap.height - 5)];
    }, bytes.toString('base64'));
    expect(top).toEqual([255, 0, 0]);
    expect(bottom).toEqual([0, 0, 255]);
});

test('the review page serves that upright sheet, and the rotation is locked', async ({ page }) => {
    const status = await (await page.request.get(`/api/digitisation/jobs/${JOB}/status`, { headers: { Accept: 'application/json' } })).json();
    const imageId = status.images[0].image_id;

    const image = await page.request.get(`/api/segmentation-review/${JOB}/images/${imageId}/image`);
    expect(image.status()).toBe(200);
    const { width, height } = pngIn(await image.body());
    expect([width, height]).toEqual([30, 60]);

    await page.goto('/');
    const locked = await requestAsSession(page, 'PATCH', `/api/digitisation/jobs/${JOB}/images/${imageId}/correction`, { rotation: 180 });
    expect(locked.status()).toBe(422);
    const after = await (await page.request.get(`/api/digitisation/jobs/${JOB}/status`, { headers: { Accept: 'application/json' } })).json();
    expect(after.images[0].manual_rotation).toBe(90);
});
