import { expect, test } from '../fixtures';

// Smoke: every browse page loads for a logged-in staff user, shows its seeded content and
// throws no uncaught errors. Seed data: 3 identification requests, 500 sheets, 64 species,
// 503+ digitisation jobs (database/seeders; RealDigitisationJobSeeder adds 30 more, so job
// counts are asserted as "at least", not exact).
const PAGES: Array<[path: string, visible: string | RegExp]> = [
    ['/', 'Welcome, Test User'],
    ['/identification', 'Species Identification'],
    ['/digitisation1', 'Sheet Digitisation'],
    ['/digitisation/review', 'Review Job'],
    ['/job', /ALL\s*\d+/i],
    ['/manual-annotation', 'Editing'],
    ['/species-distribution', 'No published distribution models yet.'],
    ['/plant-details?sheet_id=1', 'Back to Home'],
    ['/settings/profile', 'Profile information'],
    ['/settings/password', 'Update password'],
    ['/settings/appearance', 'Appearance settings'],
];

for (const [path, visible] of PAGES) {
    test(`${path} renders`, async ({ page, expectNoPageErrors }) => {
        const res = await page.goto(path);
        expect(res?.status()).toBe(200);
        await expect(page.getByText(visible).first()).toBeVisible();
        expectNoPageErrors();
    });
}

test('/map renders a Leaflet map with specimen markers', async ({ page, expectNoPageErrors }) => {
    await page.goto('/map');
    await expect(page.locator('.leaflet-container')).toBeVisible();
    await expect(page.getByRole('button', { name: /reset view/i })).toBeVisible();
    // Specimen clusters/markers come from /herbarium-sheets (500 seeded, all with coordinates).
    await expect(page.locator('.leaflet-marker-icon').first()).toBeVisible();
    expectNoPageErrors();
});

test('/plant-details for a missing sheet shows the not-found state', async ({ page }) => {
    await page.goto('/plant-details?sheet_id=999999');
    await expect(page.getByText('Specimen Not Found')).toBeVisible();
});

test('/job lists runs and splits them by outcome', async ({ page }) => {
    // The number of seeded jobs changes with the seeders, so the expected per-outcome totals are
    // read from the jobs API (which counts the extract_jobs table); the page must show the same.
    const api = await page.request.get('/api/digitisation/jobs?per_page=9&page=1&filter=all', {
        headers: { Accept: 'application/json' },
    });
    expect(api.ok()).toBe(true);
    const { counts } = await api.json();
    // The seeders leave both finished and failed runs, otherwise the split below proves nothing.
    expect(counts.completed).toBeGreaterThan(0);
    expect(counts.failed).toBeGreaterThan(0);
    expect(counts.all).toBe(
        counts.pending_start + counts.in_progress + counts.in_review + counts.completed + counts.failed,
    );

    await page.goto('/job');
    await expect(page.getByText(new RegExp(`COMPLETED\\s*${counts.completed}\\b`, 'i')).first()).toBeVisible();
    await expect(page.getByText(new RegExp(`FAILED\\s*${counts.failed}\\b`, 'i')).first()).toBeVisible();
    // A job is one card (commit 2f5171f8 replaced the per-module cards): its run name and a link to its progress.
    await expect(page.getByText('Run Name').first()).toBeVisible();
    await expect(page.getByRole('link', { name: /VIEW DETAILS/ }).first()).toBeVisible();
});
