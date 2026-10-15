import { expect, test } from '../fixtures';
import type { Page } from '@playwright/test';
import { GUEST_STATE } from '../env';
import { secretFromOtpauth, totp } from '../helpers/totp';

// twofa@example.com (E2eSeeder) is the only account that ever enables 2FA.
const EMAIL = 'twofa@example.com';
const PASSWORD = '1234';

test.use({ storageState: GUEST_STATE });

async function login(page: Page) {
    await page.goto('/login');
    await page.getByPlaceholder('john@example.com').fill(EMAIL);
    await page.getByPlaceholder('Enter password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Login' }).click();
}

async function loginToChallenge(page: Page) {
    await login(page);
    await expect(page).toHaveURL(/two-factor-challenge/);
}

// The segmented OTP input mishandles fill() over an existing value (a rejected attempt
// leaves it populated and maxLength blocks typing), so clear it key by key first.
async function enterOtp(page: Page, code: string) {
    const otp = page.locator('input[name=code]');
    await otp.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(code);
    await expect(otp).toHaveValue(code);
}

// Clicks Continue and returns the challenge POST's redirect target.
async function submitChallenge(page: Page) {
    const response = page.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url().includes('/two-factor-challenge'),
    );
    await page.getByRole('button', { name: 'Continue' }).click();

    return (await response).headers()['location'] ?? '';
}

// Serial: each step builds on the account state left by the previous one.
test.describe.configure({ mode: 'serial' });

let secret = '';
let recoveryCodes: string[] = [];

test('enable 2FA from the profile page and confirm with a TOTP code', async ({ page }) => {
    await login(page);
    await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });

    await page.goto('/profile');
    await expect(page.getByText('Disabled', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Enable 2FA' }).click();

    // password.confirm middleware sends us to the confirm-password page first.
    await expect(page).toHaveURL(/confirm-password/);
    await page.getByPlaceholder('Enter your password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Confirm Password' }).click();

    // Back on /profile the page enables 2FA itself and shows the setup step.
    await expect(page).toHaveURL(/\/profile/);
    await expect(page.getByText('Pending Setup')).toBeVisible();

    const { url } = await page.evaluate(() =>
        fetch('/profile/two-factor/qr').then((r) => r.json()),
    );
    secret = secretFromOtpauth(url);

    await page.getByPlaceholder('Enter 6-digit code').fill('000000');
    await page.getByRole('button', { name: /Confirm & Activate/ }).click();
    await expect(page.getByText('Invalid code. Please try again.')).toBeVisible();

    await page.getByPlaceholder('Enter 6-digit code').fill(totp(secret));
    await page.getByRole('button', { name: /Confirm & Activate/ }).click();
    await expect(page.getByText('Enabled', { exact: true })).toBeVisible();

    ({ codes: recoveryCodes } = await page.evaluate(() =>
        fetch('/profile/two-factor/recovery-codes').then((r) => r.json()),
    ));
    expect(recoveryCodes.length).toBeGreaterThan(1);
});

test('login requires a code: wrong code is rejected, TOTP code accepted', async ({ page }) => {
    await loginToChallenge(page);

    await enterOtp(page, '000000');
    expect(await submitChallenge(page)).toContain('/two-factor-challenge');
    await expect(
        page.getByText('The provided two factor authentication code was invalid.'),
    ).toBeVisible();

    await enterOtp(page, totp(secret));
    expect(await submitChallenge(page)).not.toMatch(/two-factor-challenge|\/login/);

    // The session is authenticated whatever page the redirect lands on.
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/profile/);
});

test('a recovery code works in place of a TOTP code', async ({ page }) => {
    await loginToChallenge(page);

    await page.getByRole('button', { name: /recovery code/i }).click();
    await page.getByPlaceholder('Enter recovery code').fill(recoveryCodes[0]);
    expect(await submitChallenge(page)).not.toMatch(/two-factor-challenge|\/login/);

    await page.goto('/profile');
    await expect(page).toHaveURL(/\/profile/);
});

test('after a successful 2FA login the user lands on a working page', async ({ page }) => {
    // Known bug: config/fortify.php `home` is '/dashboard', which has no route, so a
    // correct code ends on a 404. Remove this line once Fortify home is fixed.
    test.fail(true, 'fortify.home (/dashboard) is a 404');

    await loginToChallenge(page);
    await page.getByRole('button', { name: /recovery code/i }).click();
    await page.getByPlaceholder('Enter recovery code').fill(recoveryCodes[1]);
    const location = await submitChallenge(page);

    const res = await page.request.get(new URL(location, page.url()).toString());
    expect(res.status(), `redirect target ${location}`).toBeLessThan(400);
});

test('disable 2FA: login goes straight in again', async ({ page }) => {
    await loginToChallenge(page);
    await enterOtp(page, totp(secret));
    expect(await submitChallenge(page)).not.toMatch(/two-factor-challenge|\/login/);

    await page.goto('/profile');
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Disable 2FA' }).click();
    await expect(page.getByText('Disabled', { exact: true })).toBeVisible();

    await page.context().clearCookies();
    await login(page);
    await expect(page).not.toHaveURL(/two-factor-challenge|\/login/, { timeout: 30_000 });
});
