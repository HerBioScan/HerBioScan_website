import { test as base, expect } from '@playwright/test';
import { BASE_URL } from './env';

// Drop-in replacement for `test` from @playwright/test. Use it in every spec that opens
// app pages.
//
// 1. Automatically aborts every request to a host other than the test app. Seeded
//    species/specimen images point at S3 (a LAN IP that is unreachable on CI and often
//    locally), map tiles and web fonts come from CDNs; waiting for them to time out keeps the
//    page's `load` event from firing, so page.goto hangs for 30 s and the test times out.
//    That is not what these specs test.
// 2. Stubs /api/service-status (see below) so a slow external probe cannot stall the server.
// 3. Collects uncaught page errors and console errors (minus the aborted-resource noise);
//    specs call `expectNoPageErrors()` at the end of a test.
export const test = base.extend<{
    blockOffSite: void;
    pageErrors: string[];
    expectNoPageErrors: () => void;
}>({
    blockOffSite: [
        async ({ page }, use) => {
            const appHost = new URL(BASE_URL).host;
            await page.route('**/*', (route) => {
                const url = new URL(route.request().url());
                if (url.host !== appHost && url.protocol.startsWith('http')) return route.abort();

                return route.continue();
            });
            // The sidebar polls this on every page. The real endpoint opens a TCP connection to
            // ~10 services with a 1.5 s timeout each (about 14 s when they are down), and the
            // single-threaded php server then stalls every other request behind it.
            await page.route('**/api/service-status', (route) =>
                route.fulfill({
                    json: {
                        services: ['database', 'laravel', 'identification', 'iqc', 'ocr', 'herbascan'].map((key) => ({
                            key,
                            label: key,
                            status: 'online',
                            latency_ms: 1,
                        })),
                        checked_at: new Date().toISOString(),
                    },
                }),
            );
            await use();
        },
        { auto: true },
    ],
    pageErrors: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
        page.on('console', (m) => {
            if (m.type() !== 'error') return;
            if (/Failed to load resource|ERR_FAILED|net::ERR_/.test(m.text())) return;
            errors.push(`console: ${m.text().slice(0, 200)}`);
        });
        await use(errors);
    },
    expectNoPageErrors: async ({ pageErrors }, use) => {
        await use(() => expect(pageErrors, 'uncaught page / console errors').toEqual([]));
    },
});

export { expect };
