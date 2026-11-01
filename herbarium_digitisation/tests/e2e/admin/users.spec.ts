import { expect, test } from '../fixtures';
import type { Page } from '@playwright/test';
import { ADMIN_STATE } from '../env';
import { postAsSession } from '../helpers/api';

test.use({ storageState: ADMIN_STATE });

const row = (page: Page, email: string) =>
    page.getByRole('row').filter({ hasText: email });

// Created in the first test, edited in the next: serial.
test.describe.configure({ mode: 'serial' });

const email = `e2e-created-${Date.now()}@example.com`;

test('dashboard lists seeded accounts with stats and search', async ({ page }) => {
    await page.goto('/admin/admin_dashboard');
    await expect(page.getByText('Total Users')).toBeVisible();
    await expect(page.getByText('Pending Requests')).toBeVisible();
    await expect(row(page, 'admin123@gmail.com')).toContainText('Admin');
    await expect(row(page, 'inactive@example.com')).toContainText('Inactive');

    await page.getByPlaceholder('Search by name or email...').fill('inactive@example');
    await expect(row(page, 'inactive@example.com')).toBeVisible();
    await expect(row(page, 'admin123@gmail.com')).toHaveCount(0);
});

test('create user: validation, then success lands on the dashboard', async ({ page }) => {
    test.setTimeout(60_000); // the single-threaded dev server can stall behind a slow /admin request
    await page.goto('/admin/users/create');

    // Empty form: server-side validation errors, no navigation.
    await page.getByRole('button', { name: 'Create User' }).click();
    await expect(page).toHaveURL(/\/admin\/users\/create/);
    await expect(page.getByText(/name field is required/i)).toBeVisible();

    // Duplicate email is rejected.
    await page.getByPlaceholder('e.g. John Doe').fill('Dupe');
    await page.getByPlaceholder('e.g. john@example.com').fill('test@example.com');
    await page.getByRole('button', { name: 'Create User' }).click();
    await expect(page.getByText(/email has already been taken/i)).toBeVisible();

    await page.getByPlaceholder('e.g. john@example.com').fill(email);
    await page.locator('select').selectOption('admin');
    await page.getByRole('button', { name: 'Create User' }).click();

    await expect(page).toHaveURL(/\/admin\/admin_dashboard/, { timeout: 30_000 });
    await expect(row(page, email)).toContainText('Active');
    await expect(row(page, email)).toContainText('Admin');
});

test('edit user: email is locked, role and status can change', async ({ page }) => {
    await page.goto('/admin/admin_dashboard');
    await row(page, email).getByTitle('Edit').click();
    await expect(page).toHaveURL(/\/admin\/users\/\d+\/edit/);

    await expect(page.getByPlaceholder('email@example.com')).toBeDisabled();
    await page.getByPlaceholder('Full name').fill('E2E Renamed');
    const [role, status] = await page.locator('select').all();
    await role.selectOption('junior_botanist');
    await status.selectOption('inactive');
    await page.getByRole('button', { name: 'Save Changes' }).click();

    await expect(page).toHaveURL(/\/admin\/admin_dashboard/);
    await expect(row(page, email)).toContainText('E2E Renamed');
    await expect(row(page, email)).toContainText('Inactive');
    await expect(row(page, email)).not.toContainText('Admin');
});

test('a staff user cannot create accounts', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: 'playwright/.auth/user.json' });
    const page = await ctx.newPage();
    await page.goto('/profile');
    const blocked = `e2e-blocked-${Date.now()}@example.com`;
    const res = await postAsSession(page, '/admin/users', { name: 'Blocked', email: blocked, role: 'admin' });
    // Refused by is_admin (redirect), not by CSRF/route errors that would also leave no user.
    expect([404, 405, 419]).not.toContain(res.status());
    await ctx.close();

    const admin = await browser.newContext({ storageState: ADMIN_STATE });
    const adminPage = await admin.newPage();
    await adminPage.goto('/admin/admin_dashboard');
    await expect(row(adminPage, blocked)).toHaveCount(0);
    await admin.close();
});
