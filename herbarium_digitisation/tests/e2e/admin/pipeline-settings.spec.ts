import { expect, test } from '@playwright/test';
import { ADMIN_STATE, USER_STATE } from '../env';
import { postAsSession } from '../helpers/api';

test.use({ storageState: ADMIN_STATE });

// auth.setup.ts leaves every stage OFF and the threshold at 0; other specs rely on that,
// so each test restores it.
const IQC = 'Toggle Image Quality Check';
const iqcSwitch = (page: import('@playwright/test').Page) =>
    page.getByRole('switch', { name: IQC });

test.afterEach(async ({ page }) => {
    await page.goto('/admin/pipeline-settings');
    await postAsSession(page, '/admin/pipeline-settings', { service: 'iqc', enabled: false });
    await postAsSession(page, '/admin/pipeline-settings/pcd-retrain-threshold', { threshold: 0 });
});

test('all four stages start disabled', async ({ page }) => {
    await page.goto('/admin/pipeline-settings');
    for (const name of [
        'Image Quality Check',
        'Colour Correction',
        'OCR',
        'HerbaScan',
    ]) {
        await expect(page.getByRole('switch', { name: `Toggle ${name}` })).toHaveAttribute(
            'aria-checked',
            'false',
        );
    }
});

test('toggling a stage persists across reloads and reaches the upload page', async ({ page }) => {
    await page.goto('/admin/pipeline-settings');
    await iqcSwitch(page).click();
    await expect(iqcSwitch(page)).toHaveAttribute('aria-checked', 'true');

    await page.reload();
    await expect(iqcSwitch(page)).toHaveAttribute('aria-checked', 'true');

    await page.goto('/digitisation');
    await expect(page.getByText(/Image Quality Check: On/)).toBeVisible();
});

test('retrain threshold saves, persists, and rejects negatives server-side', async ({ page }) => {
    await page.goto('/admin/pipeline-settings');
    const input = page.locator('input[type=number]');
    await input.fill('7');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
    await page.reload();
    await expect(input).toHaveValue('7');

    await postAsSession(page, '/admin/pipeline-settings/pcd-retrain-threshold', { threshold: -3 });
    await page.reload();
    await expect(input).toHaveValue('7');
});

test('an unknown service is rejected and changes nothing', async ({ page }) => {
    await page.goto('/admin/pipeline-settings');
    const res = await postAsSession(page, '/admin/pipeline-settings', { service: 'bogus', enabled: true });
    expect([404, 405, 419]).not.toContain(res.status());
    await page.reload();
    await expect(iqcSwitch(page)).toHaveAttribute('aria-checked', 'false');
});

test('a staff user cannot change settings', async ({ browser, page }) => {
    const ctx = await browser.newContext({ storageState: USER_STATE });
    const staff = await ctx.newPage();
    await staff.goto('/profile');
    const res = await postAsSession(staff, '/admin/pipeline-settings', { service: 'iqc', enabled: true });
    expect([404, 405, 419]).not.toContain(res.status()); // refused by is_admin, not by transport
    await ctx.close();

    await page.goto('/admin/pipeline-settings');
    await expect(iqcSwitch(page)).toHaveAttribute('aria-checked', 'false');
});
