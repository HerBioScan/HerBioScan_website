import { expect, test, type Page } from '../fixtures';
import { GUEST_STATE } from '../env';
import { requestAsSession } from '../helpers/api';

// settings@example.com (E2eSeeder) is dedicated to these mutations so the shared staff and
// admin sessions are never touched. Serial: the password change is deliberately last.
const EMAIL = 'settings@example.com';
let password = '1234';

test.use({ storageState: GUEST_STATE });
test.describe.configure({ mode: 'serial' });

async function login(page: Page) {
    await page.goto('/login');
    await page.getByPlaceholder('john@example.com').fill(EMAIL);
    await page.getByPlaceholder('Enter password').fill(password);
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
    await login(page);
});

test('profile: changing the name persists', async ({ page }) => {
    await page.goto('/profile');
    await page.getByPlaceholder('Your full name').fill('E2E Settings Renamed');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('E2E Settings Renamed').first()).toBeVisible();

    await page.reload();
    await expect(page.getByPlaceholder('Your full name')).toHaveValue('E2E Settings Renamed');
});

test('profile: an empty name is rejected', async ({ page }) => {
    await page.goto('/profile');
    await page.getByPlaceholder('Your full name').fill('');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await page.reload();
    await expect(page.getByPlaceholder('Your full name')).not.toHaveValue('');
});

test('profile: language switch applies and persists, then switches back', async ({ page }) => {
    await page.goto('/profile');
    await expect(page.getByText('Personal Information', { exact: false }).first()).toBeVisible();

    try {
        await page.getByRole('button', { name: 'BM', exact: true }).click();
        await expect(page.getByText('Maklumat Peribadi', { exact: false }).first()).toBeVisible();
        await page.reload();
        await expect(page.getByText('Maklumat Peribadi', { exact: false }).first()).toBeVisible();
    } finally {
        // Never leave the account in Malay: later tests and reruns look for English text.
        await requestAsSession(page, 'PATCH', '/profile/locale', { locale: 'en' });
    }

    await page.reload();
    await expect(page.getByText('Personal Information', { exact: false }).first()).toBeVisible();
});

test('settings/profile: name can be updated', async ({ page }) => {
    await page.goto('/settings/profile');
    await page.getByPlaceholder('Full name').fill('E2E Settings Again');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.reload();
    await expect(page.getByPlaceholder('Full name')).toHaveValue('E2E Settings Again');
});

test('settings/appearance: Dark mode sets the dark class and sticks', async ({ page }) => {
    await page.goto('/settings/appearance');
    // exact: the sidebar's own theme button is named "Switch to dark/light mode".
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);

    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('settings/password: wrong current password and mismatched confirmation are rejected', async ({ page }) => {
    await page.goto('/settings/password');
    await page.getByPlaceholder('Current password').fill('not-my-password');
    await page.getByPlaceholder('New password', { exact: true }).fill('NewPassw0rd!2026');
    await page.getByPlaceholder('Confirm password').fill('NewPassw0rd!2026');
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect(page.getByText(/current password.*incorrect|password is incorrect/i)).toBeVisible();

    // The form clears itself after a rejection, so every field is filled again.
    await page.getByPlaceholder('Current password').fill(password);
    await page.getByPlaceholder('New password', { exact: true }).fill('NewPassw0rd!2026');
    await page.getByPlaceholder('Confirm password').fill('Different!2026');
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect(page.getByText(/confirmation does not match|do not match/i)).toBeVisible();
});

test('settings/password: a valid change takes effect (old password stops working)', async ({ page, browser }) => {
    const next = 'NewPassw0rd!2026';
    await page.goto('/settings/password');
    await page.getByPlaceholder('Current password').fill(password);
    await page.getByPlaceholder('New password', { exact: true }).fill(next);
    await page.getByPlaceholder('Confirm password').fill(next);
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect(page.getByText(/saved/i)).toBeVisible();

    const fresh = await browser.newContext({ storageState: GUEST_STATE });
    const p = await fresh.newPage();
    await p.goto('/login');
    await p.getByPlaceholder('john@example.com').fill(EMAIL);
    await p.getByPlaceholder('Enter password').fill(password);
    await p.getByRole('button', { name: 'Login' }).click();
    await expect(p.getByText('The email or password you entered is incorrect.')).toBeVisible();

    await p.getByPlaceholder('Enter password').fill(next);
    await p.getByRole('button', { name: 'Login' }).click();
    await expect(p).not.toHaveURL(/\/login/, { timeout: 30_000 });
    password = next;
    await fresh.close();
});
