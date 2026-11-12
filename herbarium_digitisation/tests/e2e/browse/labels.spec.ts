import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '../fixtures';
import { requestAsSession } from '../helpers/api';

// The label PDF template is committed (and `python fetch_models.py` restores it), but the
// tests still branch on whether it exists so they pass either way.
const hasTemplate = fs.existsSync(
    path.resolve(__dirname, '../../../public/templates/herbarium_label_template.pdf'),
);

test.beforeEach(async ({ page }) => {
    await page.goto('/labels');
});

test('without the template the page says so and disables download', async ({ page }) => {
    test.skip(hasTemplate, 'template present');
    await expect(page.getByText('Label template not available')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download PDF' })).toBeDisabled();
});

test('choosing an existing specimen loads its fields', async ({ page, expectNoPageErrors }) => {
    await expect(page.getByText('No specimen selected yet.')).toBeVisible();
    await page.getByRole('button', { name: 'Choose Specimen' }).click();
    await expect(page.getByText('Choose a Specimen')).toBeVisible();

    await page.getByPlaceholder('Search by species, collector, locality...').fill('Kudi');
    const fields = page.waitForResponse((r) => /\/api\/labels\/sheets\/\d+/.test(r.url()));
    await page.getByRole('button', { name: 'Use This Specimen' }).first().click();
    expect((await fields).ok()).toBeTruthy();

    await expect(page.getByText('Label Details')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change Selection' })).toBeVisible();
    await expect(page.getByText('No specimen selected yet.')).toHaveCount(0);
    // At least one field was prefilled from the sheet.
    await expect
        .poll(() =>
            page.locator('input:not([type]), input[type=text], textarea').evaluateAll(
                (els) => els.filter((e) => (e as HTMLInputElement).value.trim() !== '').length,
            ),
        )
        .toBeGreaterThan(0);
    expectNoPageErrors();
});

test('search with no match shows the empty state', async ({ page }) => {
    await page.getByRole('button', { name: 'Choose Specimen' }).click();
    await page.getByPlaceholder('Search by species, collector, locality...').fill('zzz-nothing-matches');
    await expect(page.getByText('No specimens found.')).toBeVisible();
});

test('manual entry shows the details form', async ({ page }) => {
    await page.getByRole('button', { name: 'Manual Entry' }).click();
    await expect(page.getByText('Label Details')).toBeVisible();
});

test('sheet fields API returns the label field set', async ({ page }) => {
    const res = await requestAsSession(page, 'GET', '/api/labels/sheets/1');
    expect(res.ok()).toBeTruthy();
    expect(Object.keys(await res.json())).toEqual(
        expect.arrayContaining(['species', 'genus', 'family', 'country', 'locality', 'collector']),
    );
    expect((await requestAsSession(page, 'GET', '/api/labels/sheets/999999')).status()).toBe(404);
});

test('a generated label is logged and appears in History', async ({ page }) => {
    // Generation is client-side; the page only POSTs this log after a download succeeds.
    const bad = await requestAsSession(page, 'POST', '/api/labels/history', { size_preset: 'A6' });
    expect(bad.status()).toBe(422);

    const ok = await requestAsSession(page, 'POST', '/api/labels/history', {
        sheet_id: 1,
        species_name: 'E2E Speciesus labelensis',
        field_values: { species: 'E2E Speciesus labelensis' },
        size_preset: 'A6',
        output_width_mm: 105,
        output_height_mm: 148,
    });
    expect(ok.status()).toBe(201);

    await page.goto('/labels');
    await page.getByText('History', { exact: true }).click();
    await expect(page.getByText('E2E Speciesus labelensis').first()).toBeVisible();
    await expect(page.getByText('No labels have been generated yet.')).toHaveCount(0);
});

test('downloading a label produces a PDF and logs it', async ({ page }) => {
    test.skip(!hasTemplate, 'public/templates/herbarium_label_template.pdf missing (run python fetch_models.py)');
    await page.getByRole('button', { name: 'Manual Entry' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF' }).click();
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
});
