import { expect, test } from '../fixtures';
import { GUEST_STATE } from '../env';
import { requestAsSession } from '../helpers/api';

// The phone capture page is reached through a signed, expiring link minted for a logged-in
// user; the phone itself is not logged in.
test('a logged-in user can mint a signed link that works without a session', async ({ page, browser }) => {
    await page.goto('/');
    const res = await requestAsSession(page, 'GET', '/api/mobile-scan-link');
    expect(res.ok()).toBeTruthy();
    const { url, expires_in } = await res.json();
    expect(url).toContain('signature=');
    expect(expires_in).toBeGreaterThan(0);

    const phone = await browser.newContext({ storageState: GUEST_STATE });
    const phonePage = await phone.newPage();
    const opened = await phonePage.goto(url);
    expect(opened?.status()).toBe(200);
    await expect(phonePage).not.toHaveURL(/\/login/);
    await expect(phonePage.locator('input[type=file]').first()).toBeAttached();
    await phone.close();
});

test('a tampered signature is rejected', async ({ page, browser }) => {
    await page.goto('/');
    const { url } = await (await requestAsSession(page, 'GET', '/api/mobile-scan-link')).json();

    const phone = await browser.newContext({ storageState: GUEST_STATE });
    const res = await phone.request.get(url.replace(/signature=[^&]+/, 'signature=deadbeef'));
    expect(res.status()).toBe(403);
    const unsigned = await phone.request.get(new URL(url).pathname);
    expect(unsigned.status()).toBe(403);
    await phone.close();
});

test('a guest cannot mint a link', async ({ browser }) => {
    const guest = await browser.newContext({ storageState: GUEST_STATE });
    const res = await guest.request.get('/api/mobile-scan-link', { headers: { Accept: 'application/json' } });
    expect(res.status()).toBe(401);
    await guest.close();
});
