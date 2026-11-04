import { expect, test as setup } from '@playwright/test';
import { ADMIN, ADMIN_STATE, JUNIOR, JUNIOR_STATE, USER, USER_STATE } from './env';
import { postAsSession } from './helpers/api';

// Log in once per account; specs reuse the saved session via storageState.
for (const [name, creds, file] of [
    ['user', USER, USER_STATE],
    ['admin', ADMIN, ADMIN_STATE],
    ['junior', JUNIOR, JUNIOR_STATE],
] as const) {
    setup(`authenticate as ${name}`, async ({ page }) => {
        await page.goto('/login');
        await page.getByPlaceholder('john@example.com').fill(creds.email);
        await page.getByPlaceholder('Enter password').fill(creds.password);
        await page.getByRole('button', { name: 'Login' }).click();
        // Slow when an unreachable realtime (Reverb) host is configured.
        await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
        await page.context().storageState({ path: file });

        // Pipeline stages default to ON in a fresh DB, which makes the upload page
        // auto-run IQC and wait on a worker/service. Specs exercising the pipeline
        // opt in per test; everything else gets a deterministic "all off" baseline.
        if (name === 'admin') {
            for (const service of ['iqc', 'cc', 'ocr', 'herbascan']) {
                const res = await postAsSession(page, '/admin/pipeline-settings', {
                    service,
                    enabled: false,
                });
                expect(res.ok(), `disable ${service}`).toBeTruthy();
            }
        }
    });
}
