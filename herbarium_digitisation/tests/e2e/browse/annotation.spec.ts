import { expect, test } from '../fixtures';
import { requestAsSession } from '../helpers/api';

// OCR annotation CRUD over the API the annotate page uses (store/show/update) and the species picker.
test.describe.configure({ mode: 'serial' });

test('opens on the species picker', async ({ page, expectNoPageErrors }) => {
    await page.goto('/manual-annotation');
    await expect(page.getByPlaceholder(/search the species catalog/i)).toBeVisible();
    expectNoPageErrors();
});

test('saving requires raw text and details', async ({ page }) => {
    await page.goto('/manual-annotation');
    expect((await requestAsSession(page, 'POST', '/api/annotations', {})).status()).toBe(422);
    expect(
        (await requestAsSession(page, 'POST', '/api/annotations', { raw_ocr_text: 'x', edited_details: {} })).status(),
    ).toBe(422);
});

test('create, read back, update', async ({ page }) => {
    await page.goto('/manual-annotation');

    const created = await requestAsSession(page, 'POST', '/api/annotations', {
        raw_ocr_text: 'Dipterocarpus alatus Roxb. Kuching 1999',
        title: 'e2e annotation',
        edited_details: { scientific_name: ' Dipterocarpus alatus ', locality: 'Kuching', nested: { drop: 'me' } },
    });
    expect(created.ok()).toBeTruthy();
    const id = (await created.json()).id;

    const shown = await (await requestAsSession(page, 'GET', `/api/annotations/${id}`)).json();
    expect(shown.rawOcrText).toContain('Dipterocarpus alatus');
    // Values are trimmed and non-scalar values blanked.
    expect(shown.editedDetails).toMatchObject({ scientific_name: 'Dipterocarpus alatus', locality: 'Kuching', nested: '' });

    const updated = await requestAsSession(page, 'PUT', `/api/annotations/${id}`, {
        raw_ocr_text: 'edited text',
        edited_details: { scientific_name: 'Dipterocarpus alatus' },
        status: 'saved',
    });
    expect(updated.ok()).toBeTruthy();
    expect((await (await requestAsSession(page, 'GET', `/api/annotations/${id}`)).json()).rawOcrText).toBe('edited text');

    const badStatus = await requestAsSession(page, 'PUT', `/api/annotations/${id}`, {
        raw_ocr_text: 'x',
        edited_details: { a: 'b' },
        status: 'bogus',
    });
    expect(badStatus.status()).toBe(422);
});
