import { expect, test } from '../fixtures';
import { GUEST_STATE } from '../env';

const PROTECTED = ['/', '/history', '/digitisation', '/identification', '/profile', '/manual-annotation'];
const ADMIN_ONLY = [
    '/admin/admin_dashboard',
    '/admin/users/create',
    '/admin/pipeline-settings',
    '/admin/wfo-import',
];

test.describe('guest', () => {
    test.use({ storageState: GUEST_STATE });

    for (const path of [...PROTECTED, ...ADMIN_ONLY]) {
        test(`${path} redirects to login`, async ({ page }) => {
            await page.goto(path);
            await expect(page).toHaveURL(/\/login/);
        });
    }

    for (const path of [
        '/api/digitisation/jobs',
        '/api/digitisation/jobs/any-job/outputs',
        '/herbarium-sheets',
        '/stats-data',
        '/home-data',
        '/api/species-distribution',
        '/api/species-labels',
    ]) {
        test(`${path} answers 401`, async ({ request }) => {
            const res = await request.get(path, { headers: { Accept: 'application/json' } });
            expect(res.status()).toBe(401);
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
