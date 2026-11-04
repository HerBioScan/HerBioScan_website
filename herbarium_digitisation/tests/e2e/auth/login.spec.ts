import { expect, test } from '../fixtures';
import type { Page } from '@playwright/test';
import { ADMIN, GUEST_STATE, USER } from '../env';

// All specs here start logged out. Messages come from AuthController@login.
test.use({ storageState: GUEST_STATE });

async function login(page: Page, email: string, password: string) {
    await page.goto('/login');
    await page.getByPlaceholder('john@example.com').fill(email);
    await page.getByPlaceholder('Enter password').fill(password);
    await page.getByRole('button', { name: 'Login' }).click();
}

test.describe('login', () => {
    test('wrong password shows one generic error and stays on /login', async ({ page }) => {
        await login(page, USER.email, 'definitely-wrong');
        await expect(
            page.getByText('The email or password you entered is incorrect.'),
        ).toBeVisible();
        await expect(page).toHaveURL(/\/login/);
    });

    test('unknown email gets the same generic error', async ({ page }) => {
        await login(page, 'nobody@example.com', 'whatever1');
        await expect(
            page.getByText('The email or password you entered is incorrect.'),
        ).toBeVisible();
    });

    test('pending account signs in but only reaches the holding page', async ({ page }) => {
        await login(page, 'pending-login@example.com', '1234');
        await expect(page).toHaveURL(/\/pending/);
        await expect(page.getByRole('heading', { name: 'Awaiting approval' })).toBeVisible();

        await page.goto('/species');
        await expect(page).toHaveURL(/\/pending/);
    });

    test('inactive account cannot log in', async ({ page }) => {
        await login(page, 'inactive@example.com', '1234');
        await expect(
            page.getByText('Your account has been deactivated. Please contact an administrator.'),
        ).toBeVisible();
    });

    test('staff user lands on the home page', async ({ page }) => {
        await login(page, USER.email, USER.password);
        await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
        await expect(page).not.toHaveURL(/\/admin\//);
    });

    test('admin lands on the admin dashboard', async ({ page }) => {
        await login(page, ADMIN.email, ADMIN.password);
        await expect(page).toHaveURL(/\/admin\/admin_dashboard/, { timeout: 30_000 });
    });

    test('logout ends the session', async ({ page }) => {
        // Own login: logging out invalidates the server session, so never reuse the shared one.
        await login(page, USER.email, USER.password);
        await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });

        await page.goto('/profile');
        await page.getByText('Logout', { exact: true }).click();
        await expect(page).toHaveURL(/\/login/);

        await page.goto('/profile');
        await expect(page).toHaveURL(/\/login/);
    });

    test('forgot-password page accepts an email', async ({ page }) => {
        await page.goto('/forgot-password');
        await page.getByPlaceholder('john@example.com').fill(USER.email);
        await page.locator('button[type=submit]').click();
        // Response never reveals whether the account exists; page must not error out.
        await expect(page).toHaveURL(/\/forgot-password/);
        await expect(page.locator('button[type=submit]')).toBeEnabled();
    });
});
