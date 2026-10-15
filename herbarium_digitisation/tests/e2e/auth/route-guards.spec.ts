import { expect, test } from '@playwright/test';
import { GUEST_STATE } from '../env';

const PROTECTED = ['/', '/history', '/digitisation', '/identification', '/profile', '/manual-annotation'];
const ADMIN_ONLY = [
    '/admin/admin_dashboard',
    '/admin/users/create',
    '/admin/pipeline-settings',
    '/admin/wfo-import',
    '/admin/pcd-retrain',
];

test.describe('guest', () => {
    test.use({ storageState: GUEST_STATE });

    for (const path of [...PROTECTED, ...ADMIN_ONLY]) {
        test(`${path} redirects to login`, async ({ page }) => {
            // Known gap: /digitisation and /api/digitisation/* are outside both `auth`
            // groups in routes/web.php, so guests get 200. Remove this line once fixed.
            test.fail(path === '/digitisation', 'digitisation routes are unauthenticated');
            await page.goto(path);
            await expect(page).toHaveURL(/\/login/);
        });
    }
});

// Default session = plain staff user (auth.setup.ts).
test.describe('staff user', () => {
    for (const path of ADMIN_ONLY) {
        test(`${path} is not reachable`, async ({ page }) => {
            await page.goto(path);
            await expect(page).not.toHaveURL(/\/admin\//);
        });
    }

    for (const path of PROTECTED) {
        test(`${path} loads`, async ({ page }) => {
            const res = await page.goto(path);
            expect(res?.status()).toBeLessThan(400);
            await expect(page).not.toHaveURL(/\/login/);
        });
    }
});
