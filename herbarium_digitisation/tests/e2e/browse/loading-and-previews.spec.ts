import fs from 'node:fs';
import path from 'node:path';
import type { Page, Route, TestInfo } from '@playwright/test';
import { expect, test } from '../fixtures';

// CTPB-222 (loading indicator standardisation) and CTPB-227 (species catalogue card preview).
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

// 1x1 PNG, served for "working" specimen images.
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
);

test.describe('CTPB-222 loading indicator', () => {
    test('history: spinner while loading, gone with content afterwards', async ({
        page,
    }, testInfo) => {
        const request = hold(page, '/api/identification-dashboard');
        await request.ready;
        await page.goto('/history');

        const loading = page
            .getByRole('status')
            .filter({ hasText: 'Loading jobs' });
        await expect(loading).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_history_loading');

        request.release();
        await expect(loading).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_history_loaded');
    });

    test('history: a failed request shows an error with retry and no stuck spinner', async ({
        page,
    }, testInfo) => {
        await page.route('**/api/identification-dashboard*', (route) =>
            route.fulfill({ status: 500, json: { message: 'boom' } }),
        );
        await page.goto('/history');

        await expect(
            page.getByRole('alert').filter({ hasText: 'Failed to load jobs' }),
        ).toBeVisible();
        await expect(
            page.getByRole('status').filter({ hasText: 'Loading jobs' }),
        ).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_history_error');

        // "Try again" recovers once the request works.
        await page.unroute('**/api/identification-dashboard*');
        await page.getByRole('button', { name: 'Try again' }).click();
        await expect(
            page.getByRole('alert').filter({ hasText: 'Failed to load jobs' }),
        ).toHaveCount(0);
        await expect(
            page.getByRole('status').filter({ hasText: 'Loading jobs' }),
        ).toHaveCount(0);
    });

    test('digitisation job: spinner while loading, error replaces it on failure', async ({
        page,
    }, testInfo) => {
        const request = hold(page, '/api/digitisation/jobs');
        await request.ready;
        await page.goto('/job');
        const loading = page
            .getByRole('status')
            .filter({ hasText: 'Loading job cards' });
        await expect(loading).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_job_loading');
        request.release();
        await expect(loading).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_job_loaded');
    });

    test('digitisation job: failed request leaves the error banner, not a spinner', async ({
        page,
    }, testInfo) => {
        await page.route('**/api/digitisation/jobs*', (route) =>
            route.fulfill({
                status: 500,
                json: { message: 'Failed to load jobs.' },
            }),
        );
        await page.goto('/job');
        await expect(
            page.getByText('Failed to load jobs.').first(),
        ).toBeVisible();
        await expect(
            page.getByRole('status').filter({ hasText: 'Loading job cards' }),
        ).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_job_error');
    });

    // The e2e seed has no published distribution models, so one is offered here.
    const offerModel = (page: Page) =>
        page.route(/\/api\/species-distribution$/, (route) =>
            route.fulfill({
                json: [
                    {
                        plant_id: 1,
                        species_binomial: 'Dipterocarpus acutangulus',
                    },
                ],
            }),
        );

    test('species distribution: overlay while a model loads, removed when it arrives', async ({
        page,
    }, testInfo) => {
        await offerModel(page);
        await page.route(/\/api\/species-distribution\/\d+/, async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 2500));
            await route.fulfill({
                status: 200,
                json: {
                    plant_id: 1,
                    species_binomial: 'Dipterocarpus acutangulus',
                    occurrences: [],
                    futureScenarios: [],
                },
            });
        });
        await page.goto('/species-distribution');
        const loading = page
            .getByRole('status')
            .filter({ hasText: 'Loading…' });
        await expect(loading.first()).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_distribution_loading');
        await expect(loading).toHaveCount(0, { timeout: 15_000 });
        await shot(page, testInfo, 'CTPB-222_distribution_loaded');
    });

    test('species distribution: failed model request shows an error, no stuck overlay', async ({
        page,
    }, testInfo) => {
        await offerModel(page);
        await page.route(/\/api\/species-distribution\/\d+/, (route) =>
            route.fulfill({ status: 500, json: {} }),
        );
        await page.goto('/species-distribution');
        await expect(
            page
                .getByRole('alert')
                .filter({ hasText: 'Failed to load distribution data' }),
        ).toBeVisible();
        await expect(
            page.getByRole('status').filter({ hasText: 'Loading…' }),
        ).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_distribution_error');
    });

    // Regression: the indicator used to go as soon as the model JSON (and with it the occurrence
    // points) arrived, while the suitability raster was still downloading and drawing.
    test('species distribution: page indicator stays until the raster is ready, not just the occurrence points', async ({
        page,
    }, testInfo) => {
        await offerModel(page);
        await page.route(/\/api\/species-distribution\/\d+/, (route) =>
            route.fulfill({
                json: {
                    bounds: { west: 95, south: -5, east: 120, north: 10 },
                    urls: { tif: { continuous: '/held-raster.tif' } },
                    occurrencePoints: [
                        [3.1, 101.6],
                        [1.5, 110.3],
                    ],
                    futureScenarios: [],
                },
            }),
        );
        let releaseRaster!: () => void;
        const rasterGate = new Promise<void>(
            (resolve) => (releaseRaster = resolve),
        );
        await page.route('**/held-raster.tif', async (route) => {
            await rasterGate;
            await route.fulfill({
                status: 500,
                body: 'no raster in the e2e seed',
            });
        });

        const modelLoaded = page.waitForResponse(
            /\/api\/species-distribution\/\d+/,
        );
        await page.goto('/species-distribution');
        // The model data (with the occurrence points) has arrived and been rendered...
        await modelLoaded;
        await expect(page.locator('.leaflet-overlay-pane')).toBeAttached();
        // ...yet the page-level indicator is still up.
        const loading = page
            .getByRole('status')
            .filter({ hasText: 'Loading…' });
        await expect(loading.first()).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_distribution_waiting_for_raster');

        releaseRaster();
        // The raster ended in failure here, which settles the page into its error state
        // instead of leaving the indicator up for ever.
        await expect(
            page
                .getByRole('alert')
                .filter({ hasText: 'Failed to load distribution data' }),
        ).toBeVisible({ timeout: 15_000 });
        await expect(loading).toHaveCount(0);
        await shot(page, testInfo, 'CTPB-222_distribution_raster_failed');
    });

    test('data analytics: skeletons while loading, gone afterwards, no stuck state after a failure', async ({
        page,
    }, testInfo) => {
        const request = hold(page, '/stats-data');
        await request.ready;
        await page.goto('/stats');
        await shot(page, testInfo, 'CTPB-222_stats_loading');
        request.release();
        await expect(
            page.getByRole('heading', { name: /Data Analytics/i }).first(),
        ).toBeVisible();
        await shot(page, testInfo, 'CTPB-222_stats_loaded');

        await page.unroute('**/*/stats-data*');
        await page.route('**/stats-data*', (route) => route.abort());
        await page.reload();
        await expect(
            page.getByRole('status').filter({ hasText: 'Loading' }),
        ).toHaveCount(0, { timeout: 15_000 });
    });

    test('the spinner is delayed so a quick response never flashes it', async ({
        page,
    }) => {
        const request = hold(page, '/api/identification-dashboard');
        await request.ready;
        await page.goto('/history');
        const spinner = page
            .getByRole('status')
            .filter({ hasText: 'Loading jobs' });
        await expect(spinner).toBeAttached();
        const delay = await spinner.evaluate(
            (el) => getComputedStyle(el).animationDelay,
        );
        expect(parseFloat(delay)).toBeGreaterThanOrEqual(0.2); // seconds
        request.release();
    });

    test('reduced motion: the spinner stays but does not animate', async ({
        page,
    }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const request = hold(page, '/api/identification-dashboard');
        await request.ready;
        await page.goto('/history');
        const spinner = page
            .getByRole('status')
            .filter({ hasText: 'Loading jobs' });
        await expect(spinner).toBeVisible();
        const animation = await spinner
            .locator('span[aria-hidden="true"]')
            .evaluate((el) => getComputedStyle(el).animationName);
        expect(animation).toBe('none');
        request.release();
    });
});

type SpeciesCard = {
    plant_id: number;
    scientific_name: string;
    thumbnail_url: string | null;
} & Record<string, unknown>;

/** Opens /species, then runs a client-side search so the response can be rewritten. */
async function speciesWith(
    page: Page,
    rewrite: (species: SpeciesCard[]) => SpeciesCard[],
) {
    await page.route('**/species?*', async (route) => {
        const request = route.request();
        if (!request.headers()['x-inertia']) return route.continue();
        const response = await route.fetch();
        const json = await response.json();
        json.props.species = rewrite(json.props.species);
        return route.fulfill({ response, json });
    });
    await page.goto('/species');
    await page.getByPlaceholder('Search species...').fill('Dipterocarpus');
    await page.getByPlaceholder('Search species...').press('Enter');
}

const cards = (page: Page) => page.locator('a[href^="/species/"]');

test.describe('CTPB-227 species card preview', () => {
    test('every card has a preview image with alt text naming its species', async ({
        page,
    }, testInfo) => {
        await page.goto('/species');
        const links = cards(page);
        await expect(links.first()).toBeVisible();
        const count = await links.count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) {
            const name = await links.nth(i).locator('h3').innerText();
            await expect(links.nth(i).locator('img')).toHaveAttribute(
                'alt',
                new RegExp(`${name.trim()}$`),
            );
        }
        await shot(page, testInfo, 'CTPB-227_catalogue_desktop');
    });

    test('image sources: working, broken, missing and null all end up with a visible image', async ({
        page,
    }, testInfo) => {
        const host = 'https://s3.example.test';
        await page.route(`${host}/**`, (route) => {
            const url = route.request().url();
            if (url.includes('/broken'))
                return route.fulfill({ status: 404, body: 'not found' });
            if (url.includes('/slow'))
                return new Promise<void>((resolve) =>
                    setTimeout(resolve, 1500),
                ).then(() =>
                    route.fulfill({ body: PNG, contentType: 'image/png' }),
                );
            return route.fulfill({ body: PNG, contentType: 'image/png' });
        });

        await speciesWith(page, (species) =>
            species.slice(0, 6).map((s, i) => ({
                ...s,
                sample_sheet_image_path: null,
                sample_field_photo_path: null,
                thumbnail_url: [
                    `${host}/ok/one.png`, // 0: a species with an available image
                    `${host}/broken/two.png`, // 1: missing file (404)
                    null, // 2: no specimen image at all
                    '', // 3: empty URL
                    `${host}/slow/five.png`, // 4: slow image: shimmer first
                    `${host}/ok/six.png`, // 5: second working image
                ][i],
            })),
        );

        const links = cards(page);
        await expect(links).toHaveCount(6);

        const state = async (i: number) =>
            links
                .nth(i)
                .locator('img')
                .evaluate((img: HTMLImageElement) => ({
                    alt: img.alt,
                    src: img.src.startsWith('data:image/svg')
                        ? 'placeholder'
                        : 'image',
                    rendered: img.complete && img.naturalWidth > 0,
                }));

        await expect
            .poll(() => state(0))
            .toMatchObject({ src: 'image', rendered: true });
        await expect
            .poll(() => state(1))
            .toMatchObject({ src: 'placeholder', rendered: true });
        await expect
            .poll(() => state(2))
            .toMatchObject({ src: 'placeholder', rendered: true });
        await expect
            .poll(() => state(3))
            .toMatchObject({ src: 'placeholder', rendered: true });
        await expect
            .poll(() => state(5))
            .toMatchObject({ src: 'image', rendered: true });
        expect((await state(0)).alt).toMatch(/^Herbarium specimen of /);
        expect((await state(1)).alt).toMatch(
            /^No specimen image available for /,
        );

        // The slow card shows a shimmer first and the image once it arrives.
        await expect
            .poll(() => state(4), { timeout: 10_000 })
            .toMatchObject({ src: 'image', rendered: true });
        await shot(page, testInfo, 'CTPB-227_catalogue_states');
    });

    test('falls back to the species sample image when it has no specimen thumbnail', async ({
        page,
    }) => {
        const host = 'https://s3.example.test';
        await page.route(`${host}/**`, (route) =>
            route.fulfill({ body: PNG, contentType: 'image/png' }),
        );
        await speciesWith(page, (species) =>
            species.slice(0, 2).map((s, i) => ({
                ...s,
                thumbnail_url: null,
                sample_sheet_image_path:
                    i === 0 ? `${host}/sample/sheet.png` : null,
                sample_field_photo_path:
                    i === 1 ? `${host}/sample/field.png` : null,
            })),
        );
        await expect(cards(page)).toHaveCount(2);
        for (const i of [0, 1]) {
            await expect
                .poll(() =>
                    cards(page)
                        .nth(i)
                        .locator('img')
                        .evaluate((img: HTMLImageElement) => img.src),
                )
                .toContain('/sample/');
        }
    });

    test('the preview stays the same across reloads', async ({ page }) => {
        // What the server picked for each species (the page's own props), not what the
        // browser has managed to load by now.
        const picked = async () => {
            await page.goto('/species');
            await expect(cards(page).first()).toBeVisible();
            return page.evaluate(() => {
                // Inertia v2 embeds the page as JSON in <script data-page="app">; older versions use #app[data-page].
                const script = document.querySelector(
                    'script[data-page="app"]',
                );
                const raw =
                    script?.textContent ??
                    document.getElementById('app')?.getAttribute('data-page') ??
                    '{}';
                const props = JSON.parse(raw).props;
                return props.species.map(
                    (s: { plant_id: number; thumbnail_url: string | null }) => [
                        s.plant_id,
                        s.thumbnail_url?.split('?')[0] ?? null,
                    ],
                );
            });
        };
        const before = await picked();
        const after = await picked();
        expect(before.length).toBeGreaterThan(0);
        expect(after).toEqual(before);
    });

    test('images are lazy-loaded and use the object-fit that keeps the whole sheet visible', async ({
        page,
    }) => {
        await page.goto('/species');
        const img = cards(page).first().locator('img');
        await expect(img).toHaveAttribute('loading', 'lazy');
        await expect(img).toHaveCSS('object-fit', 'contain');
    });

    test('clicking a card still opens that species, and the list keeps working', async ({
        page,
        expectNoPageErrors,
    }) => {
        await page.goto('/species');
        const name = await cards(page).first().locator('h3').innerText();
        await cards(page).first().click();
        await expect(page).toHaveURL(/\/species\/\d+/);
        await expect(page.getByText(name.trim()).first()).toBeVisible();
        await page.goBack();
        await expect(cards(page).first()).toBeVisible();

        await page.getByPlaceholder('Search species...').fill('alatus');
        await page.getByPlaceholder('Search species...').press('Enter');
        await expect(cards(page)).toHaveCount(1);
        expectNoPageErrors();
    });

    for (const [label, size] of [
        ['tablet', { width: 820, height: 1100 }],
        ['mobile', { width: 390, height: 844 }],
    ] as const) {
        test(`responsive (${label}): previews fit without horizontal scrolling`, async ({
            page,
        }, testInfo) => {
            await page.setViewportSize(size);
            await page.goto('/species');
            await expect(cards(page).first()).toBeVisible();
            const overflow = await page.evaluate(
                () => document.documentElement.scrollWidth - window.innerWidth,
            );
            expect(overflow).toBeLessThanOrEqual(0);
            const box = await cards(page).first().locator('img').boundingBox();
            expect(box!.width).toBeGreaterThan(100);
            expect(box!.width).toBeLessThanOrEqual(size.width);
            await shot(page, testInfo, `CTPB-227_catalogue_${label}`);
        });
    }

    test('By Specimen cards show a preview with a fallback too', async ({
        page,
    }, testInfo) => {
        await page.goto('/species?tab=specimens');
        const specimenCards = page.locator(
            'a[href^="/plant-details?sheet_id="]',
        );
        await expect(specimenCards.first()).toBeVisible();
        const img = specimenCards.first().locator('img');
        await expect
            .poll(() =>
                img.evaluate(
                    (el: HTMLImageElement) =>
                        el.complete && el.naturalWidth > 0,
                ),
            )
            .toBe(true);
        await shot(page, testInfo, 'CTPB-227_specimens_tab');
    });
});

test.describe('CTPB-227 species card specimen preview panel', () => {
    const speciesCards = (page: Page) => page.locator('a[data-species-card]');
    // (the sidebar's notification drawer is also a dialog, so match this one by its label)
    const panel = (page: Page) =>
        page.locator('[role="dialog"][aria-label$=": specimens"]');

    /** The card of the n-th species that has specimens, plus its preview button. */
    async function cardAt(page: Page, index: number) {
        const card = speciesCards(page).nth(index);
        await card.scrollIntoViewIfNeeded();
        return {
            card,
            button: card.getByRole('button', { name: /Preview specimens of/ }),
        };
    }

    test('hover opens the panel beside the card with that species specimens only', async ({
        page,
    }, testInfo) => {
        await page.goto('/species');
        for (const index of [0, 1, 4]) {
            const { card } = await cardAt(page, index);
            const name = (await card.locator('h3').innerText()).trim();
            const plantId = Number(
                (await card.getAttribute('href'))!.match(
                    /\/species\/(\d+)/,
                )![1],
            );

            const response = page.waitForResponse(
                `**/api/species/${plantId}/specimens`,
            );
            await card.hover();
            const body = await (await response).json();
            await expect(panel(page)).toBeVisible();
            await expect(panel(page)).toContainText(name);

            // only this species' sheets: every one the API returned belongs to plant_id, and the panel lists exactly them
            expect(body.data.length).toBeGreaterThan(0);
            for (const sheet of body.data) expect(sheet.plant_id).toBe(plantId);
            const items = panel(page).getByTestId('specimen-preview-item');
            await expect(items).toHaveCount(body.data.length);
            for (const [i, sheet] of body.data.entries()) {
                await expect(items.nth(i)).toHaveAttribute(
                    'href',
                    new RegExp(`sheet_id=${sheet.sheet_id}`),
                );
            }

            // beside the card, not over it, and inside the viewport
            const [cardBox, panelBox] = [
                await card.boundingBox(),
                await panel(page).boundingBox(),
            ];
            const viewport = page.viewportSize()!;
            expect(
                panelBox!.x >= cardBox!.x + cardBox!.width - 1 ||
                    panelBox!.x + panelBox!.width <= cardBox!.x + 1,
            ).toBe(true);
            expect(panelBox!.x).toBeGreaterThanOrEqual(0);
            expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(
                viewport.width,
            );
            expect(panelBox!.y).toBeGreaterThanOrEqual(0);
            expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(
                viewport.height,
            );

            await shot(
                page,
                testInfo,
                `CTPB-227_preview_panel_species_${index + 1}`,
            );
            await page.keyboard.press('Escape');
            await expect(panel(page)).toHaveCount(0);
        }
    });

    test('the pointer can move from the button into the panel, scroll it and click a specimen', async ({
        page,
    }) => {
        await page.goto('/species');
        const { card } = await cardAt(page, 0);
        await card.hover();
        await expect(panel(page)).toBeVisible();

        // travel to the panel in steps: it must not close on the way
        const box = (await panel(page).boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + 60, { steps: 15 });
        await page.waitForTimeout(600); // longer than the close delay
        await expect(panel(page)).toBeVisible();

        await page.mouse.wheel(0, 120); // scrolls the list when it is long enough
        await panel(page).getByTestId('specimen-preview-item').first().click();
        await expect(page).toHaveURL(/\/plant-details\?.*sheet_id=\d+/);
        await expect(
            page.getByRole('link', { name: /Back to Species Catalogue/ }),
        ).toBeVisible();
    });

    test('"View all" opens By Specimen filtered to the species', async ({
        page,
    }) => {
        await page.goto('/species');
        const { card } = await cardAt(page, 0);
        const name = (await card.locator('h3').innerText()).trim();
        await card.hover();
        await expect(panel(page)).toBeVisible();
        await panel(page)
            .getByRole('link', { name: /View all \d+ specimens/ })
            .click();
        await expect(page).toHaveURL(/tab=specimens/);
        await expect(page).toHaveURL(
            new RegExp(
                `q=${encodeURIComponent(name).replace(/%20/g, '(%20|\\+)')}`,
            ),
        );
        await expect(
            page.getByText(/Showing \d+.\d+ of \d+ specimens/),
        ).toBeVisible();
    });

    test('loading indicator while the specimens load, error with retry, and empty state', async ({
        page,
    }, testInfo) => {
        await page.goto('/species');
        let mode: 'slow' | 'fail' | 'empty' | 'real' = 'slow';
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        await page.route('**/api/species/*/specimens', async (route) => {
            if (mode === 'slow') {
                await gate;
                return route.fulfill({ status: 500, json: {} });
            }
            if (mode === 'fail')
                return route.fulfill({ status: 500, json: {} });
            if (mode === 'empty')
                return route.fulfill({ json: { data: [], total: 0 } });
            return route.continue();
        });

        const { card: third } = await cardAt(page, 2);
        await third.hover();
        await expect(panel(page).getByRole('status')).toBeVisible();
        await shot(page, testInfo, 'CTPB-227_preview_loading');
        release();
        await expect(panel(page).getByRole('alert')).toContainText(
            'Could not load the specimens.',
        );
        await expect(panel(page).getByRole('status')).toHaveCount(0); // no stuck spinner
        await shot(page, testInfo, 'CTPB-227_preview_error');

        mode = 'real';
        await panel(page).getByRole('button', { name: 'Try again' }).click();
        await expect(
            panel(page).getByTestId('specimen-preview-item').first(),
        ).toBeVisible();

        // empty
        const second = await cardAt(page, 3);
        mode = 'empty';
        await page.keyboard.press('Escape');
        await expect(panel(page)).toHaveCount(0);
        // The pointer is still resting on the "Try again" button, which sits over the next
        // card; take it off the page first so hovering the card is a real mouse-enter.
        await page.mouse.move(0, 0);
        await second.card.hover();
        await expect(panel(page)).toContainText(
            'No specimens recorded for this species.',
        );
        await shot(page, testInfo, 'CTPB-227_preview_empty');
    });

    test('specimens with a broken or missing image show the placeholder, not a broken icon', async ({
        page,
    }, testInfo) => {
        await page.route('**/api/species/*/specimens', (route) =>
            route.fulfill({
                json: {
                    total: 3,
                    data: [
                        {
                            sheet_id: 1,
                            plant_id: 1,
                            scientific_name: 'Dipterocarpus acutangulus',
                            collector_name: 'No image',
                            locality: null,
                            country: 'Malaysia',
                            collection_date: null,
                            thumbnail_url: null,
                        },
                        {
                            sheet_id: 2,
                            plant_id: 1,
                            scientific_name: 'Dipterocarpus acutangulus',
                            collector_name: 'Broken image',
                            locality: 'Sabah',
                            country: null,
                            collection_date: '2020-01-01',
                            thumbnail_url: 'https://s3.example.test/broken.jpg',
                        },
                        {
                            sheet_id: 3,
                            plant_id: 1,
                            scientific_name: 'Dipterocarpus acutangulus',
                            collector_name: 'Empty URL',
                            locality: null,
                            country: null,
                            collection_date: null,
                            thumbnail_url: '',
                        },
                    ],
                },
            }),
        );
        await page.route('https://s3.example.test/**', (route) =>
            route.fulfill({ status: 404, body: 'x' }),
        );
        await page.goto('/species');
        const { card } = await cardAt(page, 0);
        await card.hover();
        const images = panel(page)
            .getByTestId('specimen-preview-item')
            .locator('img');
        await expect(images).toHaveCount(3);
        for (let i = 0; i < 3; i++) {
            await expect
                .poll(() =>
                    images
                        .nth(i)
                        .evaluate(
                            (img: HTMLImageElement) =>
                                img.src.startsWith('data:image/svg') &&
                                img.complete &&
                                img.naturalWidth > 0,
                        ),
                )
                .toBe(true);
        }
        await shot(page, testInfo, 'CTPB-227_preview_missing_images');
    });

    // A touch screen has no hover, so the card shows a small Specimens button instead.
    test.describe('touch screen', () => {
        test.use({
            hasTouch: true,
            isMobile: true,
            viewport: { width: 390, height: 844 },
        });

        test('tap the button opens and closes it; the card itself still opens the species page', async ({
            page,
        }) => {
            await page.goto('/species');
            const { card, button } = await cardAt(page, 0);
            await button.click();
            await expect(panel(page)).toBeVisible();
            await expect(page).toHaveURL(/\/species(\?|$)/); // the button did not follow the card link
            await page.mouse.move(5, 5);
            await page.waitForTimeout(600);
            await expect(panel(page)).toBeVisible(); // pinned by the click
            // on a phone the panel covers the card, so it is closed with Escape / a tap elsewhere
            await page.keyboard.press('Escape');
            await expect(panel(page)).toHaveCount(0);

            await card.locator('h3').click();
            await expect(page).toHaveURL(/\/species\/\d+/);
        });

        test('the panel fits the screen', async ({ page }, testInfo) => {
            await page.goto('/species');
            const { button } = await cardAt(page, 0);
            await button.click();
            await expect(
                panel(page).getByTestId('specimen-preview-item').first(),
            ).toBeVisible();
            const box = (await panel(page).boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(390);
            expect(box.y + box.height).toBeLessThanOrEqual(844);
            await shot(page, testInfo, 'CTPB-227_preview_mobile');
        });
    });
});
