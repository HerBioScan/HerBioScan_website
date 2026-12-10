import { expect, test } from '../fixtures';
import { ADMIN_STATE, USER_STATE } from '../env';
import { postAsSession } from '../helpers/api';

test.use({ storageState: ADMIN_STATE });

// auth.setup.ts leaves every stage OFF; other specs rely on that, so each test restores it.
const IQC = 'Toggle Image Quality Check';
const iqcSwitch = (page: import('@playwright/test').Page) =>
    page.getByRole('switch', { name: IQC });

test.afterEach(async ({ page }) => {
    await page.goto('/admin/pipeline-settings');
    await postAsSession(page, '/admin/pipeline-settings', { service: 'iqc', enabled: false });
});

test('all four stages start disabled', async ({ page }) => {
    await page.goto('/admin/pipeline-settings');
    for (const name of [
        'Image Quality Check',
        'Colour Correction',
        'OCR',
        // The HerbaScan stage is shown under its generic name since commit 36790ced.
        'Leaf Measurement',
    ]) {
        await expect(page.getByRole('switch', { name: `Toggle ${name}` })).toHaveAttribute(
            'aria-checked',
            'false',
        );
    }
});

test('toggling a stage persists across reloads and reaches the upload page', async ({ page, browser }) => {
    await page.goto('/admin/pipeline-settings');
    await iqcSwitch(page).click();
    await expect(iqcSwitch(page)).toHaveAttribute('aria-checked', 'true');

    await page.reload();
    await expect(iqcSwitch(page)).toHaveAttribute('aria-checked', 'true');

    // Admins have no access to the upload page (RBAC matrix), so look at it as a botanist.
    const ctx = await browser.newContext({ storageState: USER_STATE });
    const staff = await ctx.newPage();
    await staff.route('**/api/service-status', (route) => route.fulfill({ json: { services: [] } })); // see fixtures.ts
    await staff.goto('/digitisation', { waitUntil: 'domcontentloaded' });
    // The upload page summarises the pipeline in a drop-down: "Pipeline · 1/4 on", one row per stage.
    await staff.getByRole('button', { name: 'Pipeline · 1/4 on' }).click();
    const stages = staff.getByRole('menu');
    await expect(stages).toContainText(/Image Quality Check\s*On/);
    await expect(stages).toContainText(/Colour Correction\s*Off/);
    await ctx.close();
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
