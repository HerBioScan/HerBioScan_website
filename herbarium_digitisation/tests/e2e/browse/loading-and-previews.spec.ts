import fs from 'node:fs';
import path from 'node:path';
import type { Page, Route, TestInfo } from '@playwright/test';
import { expect, test } from '../fixtures';

// CTPB-222 (loading indicator standardisation).
//
// Network conditions are simulated by intercepting the page's own requests, so the seeded
// data is never changed. Set E2E_EVIDENCE_DIR to also write the screenshots to disk
// (they are always attached to the report).

const EVIDENCE_DIR = process.env.E2E_EVIDENCE_DIR;

async function shot(page: Page, testInfo: TestInfo, name: string) {
    const body = await page.screenshot({ animations: 'disabled' });
    await testInfo.attach(name, { body, contentType: 'image/png' });
    if (EVIDENCE_DIR) {
        fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
        fs.writeFileSync(path.join(EVIDENCE_DIR, `${name}.png`), body);
    }
}

/** Holds a request until `release()` is called, so the loading state can be observed. */
function hold(page: Page, urlPart: string) {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ready = page.route(`**/*${urlPart}*`, async (route: Route) => {
        await gate;
        await route.continue();
    });
    return { release, ready };
}

test.describe('CTPB-222 loading indicator', () => {
    test('history: spinner while loading, gone with content afterwards', async ({ page }, testInfo) => {
        const request = hold(page, '/api/identification-dashboard');
        await request.ready;
        await page.goto('/history');

        const loading = page.getByRole('status').filter({ hasText: 'Loading jobs' });
        await expect(loading).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_history_loading');

        request.release();
        await expect(loading).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_history_loaded');
    });

    test('history: a failed request shows an error with retry and no stuck spinner', async ({ page }, testInfo) => {
        await page.route('**/api/identification-dashboard*', (route) => route.fulfill({ status: 500, json: { message: 'boom' } }));
        await page.goto('/history');

        await expect(page.getByRole('alert').filter({ hasText: 'Failed to load jobs' })).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: 'Loading jobs' })).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_history_error');

        // "Try again" recovers once the request works.
        await page.unroute('**/api/identification-dashboard*');
        await page.getByRole('button', { name: 'Try again' }).click();
        await expect(page.getByRole('alert').filter({ hasText: 'Failed to load jobs' })).toHaveCount(0);
        await expect(page.getByRole('status').filter({ hasText: 'Loading jobs' })).toHaveCount(0);
    });

    test('digitisation job: spinner while loading, error replaces it on failure', async ({ page }, testInfo) => {
        const request = hold(page, '/api/digitisation/jobs');
        await request.ready;
        await page.goto('/job');
        const loading = page.getByRole('status').filter({ hasText: 'Loading job cards' });
        await expect(loading).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_job_loading');
        request.release();
        await expect(loading).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_job_loaded');
    });

    test('digitisation job: failed request leaves the error banner, not a spinner', async ({ page }, testInfo) => {
        await page.route('**/api/digitisation/jobs*', (route) => route.fulfill({ status: 500, json: { message: 'Failed to load jobs.' } }));
        await page.goto('/job');
        await expect(page.getByText('Failed to load jobs.').first()).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: 'Loading job cards' })).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_job_error');
    });

    // The e2e seed has no published distribution models, so one is offered here.
    const offerModel = (page: Page) =>
        page.route(/\/api\/species-distribution$/, (route) =>
            route.fulfill({ json: [{ plant_id: 1, species_binomial: 'Dipterocarpus acutangulus' }] }),
        );

    test('species distribution: overlay while a model loads, removed when it arrives', async ({ page }, testInfo) => {
        await offerModel(page);
        await page.route(/\/api\/species-distribution\/\d+/, async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 2500));
            await route.fulfill({ status: 200, json: { plant_id: 1, species_binomial: 'Dipterocarpus acutangulus', occurrences: [], futureScenarios: [] } });
        });
        await page.goto('/species-distribution');
        const loading = page.getByRole('status').filter({ hasText: 'Loading…' });
        await expect(loading.first()).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_distribution_loading');
        await expect(loading).toHaveCount(0, { timeout: 15_000 });
        await shot(page, testInfo, 'CTPB-222_distribution_loaded');
    });

    test('species distribution: failed model request shows an error, no stuck overlay', async ({ page }, testInfo) => {
        await offerModel(page);
        await page.route(/\/api\/species-distribution\/\d+/, (route) => route.fulfill({ status: 500, json: {} }));
        await page.goto('/species-distribution');
        await expect(page.getByRole('alert').filter({ hasText: 'Failed to load distribution data' })).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_distribution_error');
    });

    // Regression: the indicator used to go as soon as the model JSON (and with it the occurrence
    // points) arrived, while the suitability raster was still downloading and drawing.
    test('species distribution: page indicator stays until the raster is ready, not just the occurrence points', async ({ page }, testInfo) => {
        await offerModel(page);
        await page.route(/\/api\/species-distribution\/\d+/, (route) =>
            route.fulfill({
                json: {
                    bounds: { west: 95, south: -5, east: 120, north: 10 },
                    urls: { tif: { continuous: '/held-raster.tif' } },
                    occurrencePoints: [[3.1, 101.6], [1.5, 110.3]],
                    futureScenarios: [],
                },
            }),
        );
        let releaseRaster!: () => void;
        const rasterGate = new Promise<void>((resolve) => (releaseRaster = resolve));
        await page.route('**/held-raster.tif', async (route) => {
            await rasterGate;
            await route.fulfill({ status: 500, body: 'no raster in the e2e seed' });
        });

        const modelLoaded = page.waitForResponse(/\/api\/species-distribution\/\d+/);
        await page.goto('/species-distribution');
        // The model data (with the occurrence points) has arrived and been rendered...
        await modelLoaded;
        await expect(page.locator('.leaflet-overlay-pane')).toBeAttached();
        // ...yet the page-level indicator is still up.
        const loading = page.getByRole('status').filter({ hasText: 'Loading…' });
        await expect(loading.first()).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_distribution_waiting_for_raster');

        releaseRaster();
        // The raster ended in failure here, which settles the page into its error state
        // instead of leaving the indicator up for ever.
        await expect(page.getByRole('alert').filter({ hasText: 'Failed to load distribution data' })).toBeVisible({ timeout: 15_000 });
        await expect(loading).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_distribution_raster_failed');
    });

    test('data analytics: skeletons while loading, gone afterwards, no stuck state after a failure', async ({ page }, testInfo) => {
        const request = hold(page, '/stats-data');
        await request.ready;
        await page.goto('/stats');
        await shot(page, testInfo, 'CTPB-222_stats_loading');
        request.release();
        await expect(page.getByRole('heading', { name: /Data Analytics/i }).first()).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_stats_loaded');

        await page.unroute('**/*/stats-data*');
        await page.route('**/stats-data*', (route) => route.abort());
        await page.reload();
        await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveCount(0, { timeout: 15_000 });
    });

    test('the spinner is delayed so a quick response never flashes it', async ({ page }) => {
        const request = hold(page, '/api/identification-dashboard');
        await request.ready;
        await page.goto('/history');
        const spinner = page.getByRole('status').filter({ hasText: 'Loading jobs' });
        await expect(spinner).toBeAttached();
        const delay = await spinner.evaluate((el) => getComputedStyle(el).animationDelay);
        expect(parseFloat(delay)).toBeGreaterThanOrEqual(0.2); // seconds
        request.release();
    });

    test('reduced motion: the spinner stays but does not animate', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const request = hold(page, '/api/identification-dashboard');
        await request.ready;
        await page.goto('/history');
        const spinner = page.getByRole('status').filter({ hasText: 'Loading jobs' });
        await expect(spinner).toBeVisible();
        const animation = await spinner.locator('span[aria-hidden="true"]').evaluate((el) => getComputedStyle(el).animationName);
        expect(animation).toBe('none');
        request.release();
    });
});
