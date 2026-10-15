import type { Page } from '@playwright/test';

const xsrfOf = async (page: Page) =>
    decodeURIComponent(
        (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value ?? '',
    );

// Request as the page's logged-in session (Laravel needs the XSRF cookie echoed as a header).
export async function requestAsSession(
    page: Page,
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    data?: Record<string, unknown>,
) {
    return page.request.fetch(url, {
        method,
        data,
        headers: { Accept: 'application/json', 'X-XSRF-TOKEN': await xsrfOf(page) },
    });
}

export const postAsSession = (page: Page, url: string, data: Record<string, unknown>) =>
    requestAsSession(page, 'POST', url, data);
