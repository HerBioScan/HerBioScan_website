import type { Page } from '@playwright/test';

// POST as the page's logged-in session (Laravel needs the XSRF cookie echoed as a header).
export async function postAsSession(
    page: Page,
    url: string,
    data: Record<string, unknown>,
) {
    const xsrf = (await page.context().cookies()).find(
        (c) => c.name === 'XSRF-TOKEN',
    )?.value;

    return page.request.post(url, {
        data,
        headers: {
            Accept: 'application/json',
            'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? ''),
        },
    });
}
