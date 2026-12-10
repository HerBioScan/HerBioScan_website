import { expect, test } from '../fixtures';

// Seeded species (/species/1 = Dipterocarpus acutangulus) and specimen sheets. Counts grow with the seed, so they are not pinned.
test('catalog lists species page by page', async ({ page, expectNoPageErrors }) => {
    await page.goto('/species');
    await expect(page.getByText(/SHOWING\s*1.10\s*OF\s*\d+\s*SPECIES/i)).toBeVisible();
    await expect(page.getByText('Dipterocarpus acutangulus').first()).toBeVisible();

    await page.goto('/species?page=2');
    await expect(page.getByText(/SHOWING\s*11.20\s*OF\s*\d+\s*SPECIES/i)).toBeVisible();
    await expect(page.getByText('Dipterocarpus acutangulus')).toHaveCount(0);
    expectNoPageErrors();
});

test('search narrows the species list', async ({ page }) => {
    await page.goto('/species');
    // The search runs on submit, not as you type.
    await page.getByPlaceholder('Search species...').fill('alatus');
    await page.getByPlaceholder('Search species...').press('Enter');
    await expect(page.getByText('Dipterocarpus alatus').first()).toBeVisible();
    await expect(page.getByText('Dipterocarpus acutangulus')).toHaveCount(0);

    await page.getByPlaceholder('Search species...').fill('zzz-no-such-species');
    await page.getByPlaceholder('Search species...').press('Enter');
    await expect(page.getByText(/SHOWING\s*0|no species/i).first()).toBeVisible();
});

test('a species opens its detail page with measurements', async ({ page, expectNoPageErrors }) => {
    await page.goto('/species');
    await page.locator('a[href^="/species/1?"]').first().click();
    await expect(page).toHaveURL(/\/species\/1(\?|$)/);
    await expect(page.getByText('Dipterocarpus acutangulus').first()).toBeVisible();
    // The species summary label; sheets without a measurement repeat the same words in their own rows.
    await expect(page.locator('label').filter({ hasText: /MEASURED SAMPLES/i })).toBeVisible();
    await expect(page.getByText(/AVG\. LEAF AREA/i)).toBeVisible();
    await expect(page.getByText(/DIGITISED SHEETS/i)).toBeVisible();
    expectNoPageErrors();
});

test('an unknown species id renders without crashing', async ({ page, expectNoPageErrors }) => {
    const res = await page.goto('/species/999999');
    expect(res?.status()).toBe(200);
    await expect(page.getByText('Dipterocarpus acutangulus')).toHaveCount(0);
    expectNoPageErrors();
});

test('By Specimen tab lists sheets and opens a specimen', async ({ page, expectNoPageErrors }) => {
    await page.goto('/species');
    await page.getByRole('button', { name: 'By Specimen' }).click();
    await expect(page.getByText(/SHOWING\s*1.10\s*OF\s*\d+\s*SPECIMENS/i)).toBeVisible();

    await page.locator('a[href^="/plant-details?sheet_id="]').first().click();
    await expect(page).toHaveURL(/\/plant-details\?.*sheet_id=\d+/);
    await expect(page.getByText('Specimen Not Found')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Back to Species Catalogue' })).toBeVisible();
    expectNoPageErrors();
});

test('specimen search filters by collector or species', async ({ page }) => {
    await page.goto('/species?tab=specimens');
    // The cards don't show the collector, so check the count line instead of the name.
    const count = page.getByText(/Showing \d+.\d+ of \d+ specimens/);
    await expect(count).toBeVisible();
    const before = await count.textContent();

    await page.getByPlaceholder('Search specimens by species or collector...').fill('Kudi');
    await page.getByPlaceholder('Search specimens by species or collector...').press('Enter');
    await expect(count).not.toHaveText(before!);
    await expect(count).toHaveText(/of [1-9]\d* specimens/);
});
