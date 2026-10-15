import { expect, test } from '@playwright/test';
import { ADMIN_STATE, GUEST_STATE } from './env';

// Read-only checks of the admin PCD retrain page against the e2e app.
// The full pipeline (start -> upload -> callbacks -> promote) is covered by
// tests/Feature/PcdRetrainLifecycleTest.php with Herbascan faked; nothing here
// starts a run, uploads a dataset, or touches Herbascan's weights.
// Default session is the plain seeded user (auth.setup.ts); admin/guest override it.

test.describe('admin', () => {
    test.use({ storageState: ADMIN_STATE });

    test.beforeEach(async ({ page }) => {
        await page.goto('/admin/pcd-retrain');
    });

    test('shows dataset readiness and the runs table', async ({ page }) => {
        await expect(
            page.getByText('Plant Component Detector Model Retraining'),
        ).toBeVisible();
        for (const split of ['Train', 'Val', 'Test']) {
            await expect(page.getByText(split, { exact: true }).first()).toBeVisible();
        }
        await expect(page.getByText('Recent Retrain Runs')).toBeVisible();
        await expect(
            page.getByText(/^Ready to train\.$|^Not ready — /),
        ).toBeVisible();
    });

    test('start button agrees with readiness / active-run state', async ({
        page,
    }) => {
        const notReady = await page.getByText(/^Not ready — /).isVisible();
        const start = page.getByRole('button', {
            name: /Start Retrain|A run is already in progress/,
        });
        const blocked =
            notReady ||
            (await page.getByText('A run is already in progress').isVisible());

        if (blocked) {
            await expect(start).toBeDisabled();
        } else {
            await expect(start).toBeEnabled();
        }
    });

    test('start asks for confirmation and Cancel starts nothing', async ({
        page,
    }) => {
        const start = page.getByRole('button', { name: 'Start Retrain' });
        test.skip(!(await start.isEnabled({ timeout: 2000 }).catch(() => false)), 'dataset not ready or a run is active');

        const posts: string[] = [];
        page.on('request', (r) => {
            if (r.method() === 'POST' && r.url().endsWith('/admin/pcd-retrain')) {
                posts.push(r.url());
            }
        });

        await page.locator('input[type=number]').fill('1');
        await start.click();
        await expect(page.getByText(/epochs: 1\)/)).toBeVisible();
        await page.getByRole('button', { name: 'Cancel' }).click();

        await expect(page.getByRole('button', { name: 'Start Retrain' })).toBeVisible();
        expect(posts).toHaveLength(0);
    });

    test('promoting a non-existent run 404s without touching Herbascan', async ({
        page,
    }) => {
        // Model binding 404s instead of touching Herbascan.
        const res = await page.request.post('/admin/pcd-retrain/999999999/promote', {
            headers: {
                Accept: 'application/json',
                'X-XSRF-TOKEN': decodeURIComponent(
                    (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')
                        ?.value ?? '',
                ),
            },
        });
        expect(res.status()).toBe(404);
    });
});

test('non-admin is redirected away from the retrain page', async ({ page }) => {
    await page.goto('/admin/pcd-retrain');
    await expect(page).not.toHaveURL(/\/admin\/pcd-retrain/);
});

test.describe('guest', () => {
    test.use({ storageState: GUEST_STATE });

    test('is sent to login', async ({ page }) => {
        await page.goto('/admin/pcd-retrain');
        await expect(page).toHaveURL(/\/login/);
    });
});
