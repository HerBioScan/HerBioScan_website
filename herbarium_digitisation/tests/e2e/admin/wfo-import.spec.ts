import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADMIN_STATE } from '../env';

test.use({ storageState: ADMIN_STATE });

// The import reads a directory on the *server*; the e2e app runs on this machine, so a
// temp dir works. Valid-folder runs only create a pending run: no queue worker is running,
// so nothing is actually imported and WFO data is untouched.
const REQUIRED = ['name.tsv', 'taxon.tsv', 'synonym.tsv', 'reference.tsv', 'typematerial.tsv'];

async function submit(page: import('@playwright/test').Page, dir: string) {
    await page.goto('/admin/wfo-import');
    await page.getByPlaceholder(/WFO\\full/).fill(dir);
    await page.getByRole('button', { name: 'Filter & Import' }).click();
    await page.getByRole('button', { name: 'Confirm & Import' }).click();
}

test('page shows current counts and the runs list', async ({ page }) => {
    await page.goto('/admin/wfo-import');
    for (const label of ['Names', 'Taxa', 'Synonyms', 'Recent Import Runs']) {
        await expect(page.getByText(label, { exact: true })).toBeVisible();
    }
});

test('Filter & Import asks for confirmation first, and Cancel starts nothing', async ({ page }) => {
    await page.goto('/admin/wfo-import');
    const posts: string[] = [];
    page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().endsWith('/admin/wfo-import')) posts.push(r.url());
    });

    await page.getByPlaceholder(/WFO\\full/).fill('C:\\does\\not\\matter');
    await page.getByRole('button', { name: 'Filter & Import' }).click();
    await expect(page.getByText(/will replace ALL current WFO/)).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Filter & Import' })).toBeVisible();
    expect(posts).toHaveLength(0);
});

test('a directory that does not exist is rejected', async ({ page }) => {
    await submit(page, path.join(os.tmpdir(), `no-such-wfo-${Date.now()}`));
    await expect(page.getByText('That directory does not exist on the server.')).toBeVisible();
});

test('a directory missing the required files names them', async ({ page }) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfo-empty-'));
    fs.writeFileSync(path.join(dir, 'name.tsv'), '');
    await submit(page, dir);
    await expect(page.getByText(/Missing required file\(s\)/)).toContainText('taxon.tsv');
    await expect(page.getByText(/Missing required file\(s\)/)).not.toContainText('name.tsv');
});

test('a complete directory creates a pending run', async ({ page }) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfo-full-'));
    for (const f of REQUIRED) fs.writeFileSync(path.join(dir, f), '');
    await submit(page, dir);

    const run = page.getByRole('row').filter({ hasText: dir });
    await expect(run).toBeVisible();
    await expect(run).toContainText('pending');
});
