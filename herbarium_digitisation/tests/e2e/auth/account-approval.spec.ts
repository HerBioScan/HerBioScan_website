import { expect, test } from '../fixtures';
import type { Page } from '@playwright/test';
import { ADMIN_STATE, GUEST_STATE } from '../env';

// Registration is an access request (email only) that an admin approves or declines.
// pending-* accounts come from database/seeders/E2eSeeder.php.
const row = (page: Page, email: string) =>
    page.getByRole('row').filter({ hasText: email });

test.describe('requesting access', () => {
    test.use({ storageState: GUEST_STATE });

    test('submitting an email lands on the holding page and creates a pending request', async ({
        page,
        browser,
    }) => {
        const email = `e2e-${Date.now()}@example.com`;
        await page.goto('/register');
        await page.getByPlaceholder('john@example.com').fill(email);
        await page.getByRole('button', { name: 'Request Access' }).click();
        // Signed in only far enough to see the holding page.
        await expect(page).toHaveURL(/\/pending/);
        await expect(page.getByRole('heading', { name: 'Awaiting approval' })).toBeVisible();
        await expect(page.getByText(email)).toBeVisible();

        // Admin sees it as Pending.
        const admin = await browser.newContext({ storageState: ADMIN_STATE });
        const adminPage = await admin.newPage();
        await adminPage.goto('/admin/admin_dashboard');
        await expect(row(adminPage, email)).toContainText('Pending');
        await admin.close();
    });

    test('an already-registered email is rejected', async ({ page }) => {
        await page.goto('/register');
        await page.getByPlaceholder('john@example.com').fill('test@example.com');
        await page.getByRole('button', { name: 'Request Access' }).click();
        await expect(
            page.getByText('This email is already registered or has a pending request.'),
        ).toBeVisible();
    });
});

test.describe('admin review', () => {
    test.use({ storageState: ADMIN_STATE });

    test.beforeEach(async ({ page }) => {
        await page.goto('/admin/admin_dashboard');
    });

    test('approve activates the account so it can log in', async ({ page, browser }) => {
        const email = 'pending-approve@example.com';
        await row(page, email).getByTitle('Approve').click();
        await expect(row(page, email)).toContainText('Active');

        const guest = await browser.newContext({ storageState: GUEST_STATE });
        const guestPage = await guest.newPage();
        await guestPage.goto('/login');
        await guestPage.getByPlaceholder('john@example.com').fill(email);
        await guestPage.getByPlaceholder('Enter password').fill('1234');
        await guestPage.getByRole('button', { name: 'Login' }).click();
        await expect(guestPage).not.toHaveURL(/\/login/, { timeout: 30_000 });
        await guest.close();
    });

    test('decline removes the request', async ({ page }) => {
        const email = 'pending-decline@example.com';
        page.once('dialog', (d) => d.accept());
        await row(page, email).getByTitle('Decline').click();
        await expect(row(page, email)).toHaveCount(0);
    });
});
