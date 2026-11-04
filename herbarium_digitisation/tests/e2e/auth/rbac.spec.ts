import { expect, test } from '../fixtures';
import { ADMIN_STATE, JUNIOR_STATE } from '../env';

// RBAC matrix: admins reach users, system and their own account only; a senior botanist (the default
// session) sees every record; a junior botanist only their own. The pending holding page is covered in
// auth/login.spec.ts and auth/account-approval.spec.ts.
const BOTANICAL_PAGES = ['/', '/species', '/history', '/digitisation', '/identification', '/manual-annotation', '/labels', '/stats'];
const BOTANICAL_APIS = [
    '/api/digitisation/jobs',
    '/api/identification-dashboard',
    '/api/labels/history',
    '/api/annotation-batches',
    '/herbarium-sheets',
];

test.describe('admin', () => {
    test.use({ storageState: ADMIN_STATE });

    for (const path of BOTANICAL_PAGES) {
        test(`${path} sends them to the admin dashboard`, async ({ page }) => {
            await page.goto(path);
            await expect(page).toHaveURL(/\/admin\/admin_dashboard/);
        });
    }

    for (const path of BOTANICAL_APIS) {
        test(`${path} answers 403`, async ({ request }) => {
            const res = await request.get(path, { headers: { Accept: 'application/json' } });
            expect(res.status()).toBe(403);
        });
    }

    test('their own profile still loads', async ({ page }) => {
        const res = await page.goto('/profile');
        expect(res?.status()).toBe(200);
        await expect(page).toHaveURL(/\/profile/);
    });
});

test.describe('digitisation jobs by role', () => {
    test('a senior botanist sees the seeded jobs', async ({ request }) => {
        const res = await request.get('/api/digitisation/jobs', { headers: { Accept: 'application/json' } });
        expect(res.status()).toBe(200);
        expect((await res.json()).data.length).toBeGreaterThan(0);
    });

    test.describe('junior botanist', () => {
        test.use({ storageState: JUNIOR_STATE });

        test('sees none of them, since they own none', async ({ request }) => {
            const res = await request.get('/api/digitisation/jobs', { headers: { Accept: 'application/json' } });
            expect(res.status()).toBe(200);
            expect((await res.json()).data).toEqual([]);
        });

        test('cannot reopen the botanical admin pages either', async ({ page }) => {
            await page.goto('/admin/admin_dashboard');
            await expect(page).not.toHaveURL(/\/admin\//);
        });
    });
});
