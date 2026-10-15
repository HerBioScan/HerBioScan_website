import { expect, test } from '../fixtures';
import type { Page } from '@playwright/test';
import { ADMIN_STATE } from '../env';
import { postAsSession } from '../helpers/api';

// Uses the finished runs seeded by E2eSeeder (one failed, one completed). Only paths that
// never call Herbascan are exercised: wrong-state guards and validation. Promote/discard/
// sync of a real run need the live service (Phase 4 @real).
test.use({ storageState: ADMIN_STATE });

const failed = (page: Page) => page.getByRole('row').filter({ hasText: 'e2e seeded failure' });
const completed = (page: Page) =>
    page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Promote' }) });

test.beforeEach(async ({ page }) => {
    await page.goto('/admin/pcd-retrain');
});

test('runs table shows the right actions per status', async ({ page }) => {
    await expect(failed(page)).toContainText('failed');
    await expect(failed(page).getByRole('button', { name: /retry/i })).toBeVisible();
    await expect(failed(page).getByRole('button', { name: 'Promote' })).toHaveCount(0);

    await expect(completed(page)).toContainText('completed');
    await expect(completed(page).getByRole('button', { name: 'Discard' })).toBeVisible();
    await expect(completed(page).getByRole('button', { name: /retry/i })).toHaveCount(0);
});

test('a completed run counts as active, so Start is blocked', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'A run is already in progress' })).toBeDisabled();
});

test('wrong-state actions are refused and change nothing', async ({ page }) => {
    const ids = await page.evaluate(() =>
        // run ids are the numeric row keys in the Inertia page props
        JSON.parse(document.getElementById('app')!.getAttribute('data-page')!).props.runs.map(
            (r: { id: number; status: string }) => [r.id, r.status],
        ),
    );
    const idOf = (status: string) => ids.find(([, s]: [number, string]) => s === status)![0];
    const failedId = idOf('failed');
    const completedId = idOf('completed');

    for (const url of [
        `/admin/pcd-retrain/${failedId}/promote`,
        `/admin/pcd-retrain/${failedId}/discard`,
        `/admin/pcd-retrain/${failedId}/cancel`,
        `/admin/pcd-retrain/${completedId}/retry`,
        `/admin/pcd-retrain/${completedId}/cancel`,
        `/admin/pcd-retrain/${failedId}/sync`,
    ]) {
        const res = await postAsSession(page, url, {});
        expect([404, 405, 419], url).not.toContain(res.status());
    }

    await page.reload();
    await expect(failed(page)).toContainText('failed');
    await expect(completed(page)).toContainText('completed');
    await expect(page.getByRole('row').filter({ hasText: /pending|running|accepted/ })).toHaveCount(0);
});

test('starting a run validates epochs and needs a ready dataset', async ({ page }) => {
    const before = await page.getByRole('row').count();
    for (const epochs of [0, 1001, 'abc']) {
        await postAsSession(page, '/admin/pcd-retrain', { epochs });
    }
    // Valid epochs but the e2e dataset has no verified images: refused, no run created.
    await postAsSession(page, '/admin/pcd-retrain', { epochs: 1 });
    await page.reload();
    await expect(page.getByRole('row')).toHaveCount(before);
});

test('import requires a zip', async ({ page }) => {
    const xsrf = decodeURIComponent(
        (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value ?? '',
    );
    const res = await page.request.post('/admin/pcd-retrain/import', {
        headers: { Accept: 'application/json', 'X-XSRF-TOKEN': xsrf },
        multipart: { dataset: { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') } },
    });
    expect(res.status()).toBe(422);
    expect(JSON.stringify(await res.json())).toMatch(/zip/i);
});
