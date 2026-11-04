import { expect, test } from '../fixtures';

test.describe('identification history', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/history');
    });

    test('lists the three seeded requests with per-status counts', async ({ page }) => {
        await expect(page.getByRole('button', { name: /^All\s*3$/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /^Completed\s*2$/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /^In Progress\s*0$/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /^Failed\s*1$/ })).toBeVisible();
        await expect(page.getByText(/top match/i)).toHaveCount(2);
    });

    test('filters narrow the list', async ({ page }) => {
        await page.getByRole('button', { name: /^Failed\s*1$/ }).click();
        await expect(page.getByText('Image classified as invalid. Species prediction skipped.')).toBeVisible();
        await expect(page.getByText(/top match/i)).toHaveCount(0);

        await page.getByRole('button', { name: /^Completed\s*2$/ }).click();
        await expect(page.getByText(/top match/i)).toHaveCount(2);
        await expect(page.getByText('Image classified as invalid. Species prediction skipped.')).toHaveCount(0);
    });

    test('a request opens its result page', async ({ page }) => {
        await page.locator('a[href^="/identification/"]').first().click();
        await expect(page).toHaveURL(/\/identification\/\d+/);
    });
});

test.describe('statistics', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/stats');
    });

    test('shows collection totals and charts', async ({ page, expectNoPageErrors }) => {
        await expect(page.getByRole('heading', { name: 'Data Analytics' })).toBeVisible();
        await expect(page.getByText('Total Entries', { exact: false }).first()).toBeVisible();
        await expect(page.getByText('500', { exact: true }).first()).toBeVisible();
        await expect(page.getByText('Top 10 Species Collected')).toBeVisible();
        expectNoPageErrors();
    });

    test('country filter recomputes the totals, Clear restores them', async ({ page }) => {
        const filtered = page.waitForResponse((r) => r.url().includes('/stats-data') && r.url().includes('Malaysia'));
        // The page has several selects (century, coordinates); the country filter is the one that lists countries.
        await page.locator('select').filter({ has: page.locator('option', { hasText: 'Malaysia' }) }).selectOption('Malaysia');
        const body = await (await filtered).json();
        expect(body.total).toBeLessThan(500);
        await expect(page.getByText(String(body.total), { exact: true }).first()).toBeVisible();

        await page.getByRole('button', { name: /clear/i }).click();
        await expect(page.getByText('500', { exact: true }).first()).toBeVisible();
    });

    test('records table paginates', async ({ page }) => {
        const next = page.waitForResponse((r) => r.url().includes('/stats-records') && /page=2/.test(r.url()));
        await page.getByRole('button', { name: 'Next ›' }).click();
        const body = await (await next).json();
        expect(body.page).toBe(2);
        expect(body.total).toBe(500);
    });
});
