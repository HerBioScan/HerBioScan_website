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
    await page.goto('/job');
    const completedTab = page.getByText(/COMPLETED\s*\d+/i).first();
    await expect(completedTab).toBeVisible();
    // 502 from the original seeders; the real jobs add more completed ones.
    expect(Number((await completedTab.innerText()).match(/\d+/)![0])).toBeGreaterThanOrEqual(502);
    await expect(page.getByText(/FAILED\s*1\b/i).first()).toBeVisible();
    await expect(page.getByText('OCR MODULE').first()).toBeVisible();
});
