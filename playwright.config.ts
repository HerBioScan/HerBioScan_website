import { defineConfig, devices } from '@playwright/test';
import { BASE_URL, E2E_PORT, FAKE_HERBASCAN, FAKE_OCR, TOKENS, USER_STATE } from './herbarium_digitisation/tests/e2e/env';

// Starts its own Laravel instance (E2E_PORT, default 8100) on a dedicated database
// (herbarium_e2e), reset with migrate:fresh --seed on every run, so tests can mutate
// data without touching the dev DB. Set E2E_BASE_URL to target an already-running app
// instead (no reset is done then).
//
// Specs tagged @real need the live microservices (start-dev.ps1) and run with
// `npm run e2e:real`; everything else needs only PHP + Postgres (this is what CI runs).
// Pages load JS from public/hot (a running `npm run dev`) if present, else public/build.
// A stale public/build makes specs fail against old UI text: run `npm run e2e:build` first.
const e2eEnv = {
    DB_DATABASE: process.env.E2E_DB_DATABASE ?? 'herbarium_e2e',
    APP_URL: BASE_URL, // signed URLs (mobile scan) must point at this instance
    // array cache => the 5/min login throttle never trips across requests
    CACHE_STORE: 'array',
    BROADCAST_CONNECTION: 'null', // an unreachable Reverb host slows login
    MAIL_MAILER: 'log', // approvals/resets send mail; never hit a real SMTP server
    // database queue with no worker: jobs sit idle unless a test/worker handles them
    QUEUE_CONNECTION: 'database',
    DIGITISATION_OUTPUTS_DISK: 'local',
    // never the real services from .env (LAN hosts that time out): rotation.spec.ts receives on these
    HERBASCAN_SERVICE_URL: FAKE_HERBASCAN.url,
    OCR_PIPELINE_URL: FAKE_OCR.url,
    ...TOKENS,
};

export default defineConfig({
    testDir: './herbarium_digitisation/tests/e2e',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 1, // single-threaded php server: occasional load timeouts
    // `php artisan serve` is single-threaded on Windows; parallel workers just time out.
    workers: Number(process.env.E2E_WORKERS ?? 1),
    reporter: 'html',
    // slow single-threaded server: 5 s is too tight for redirects after mail/notification work
    expect: { timeout: 10_000 },
    use: {
        baseURL: BASE_URL,
        trace: 'on-first-retry',
    },

    projects: [
        { name: 'setup', testMatch: /auth\.setup\.ts/ },
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'], storageState: USER_STATE },
            dependencies: ['setup'],
        },
        // Other browsers triple the runtime; opt in with E2E_ALL_BROWSERS=1.
        ...(process.env.E2E_ALL_BROWSERS
            ? (['firefox', 'webkit'] as const).map((name) => ({
                  name,
                  use: {
                      ...devices[name === 'firefox' ? 'Desktop Firefox' : 'Desktop Safari'],
                      storageState: USER_STATE,
                  },
                  dependencies: ['setup'],
              }))
            : []),
    ],

    webServer: process.env.E2E_BASE_URL
        ? undefined
        : {
              command: `php artisan migrate:fresh --seed --force && php artisan db:seed --class=E2eSeeder --force && php artisan serve --host=127.0.0.1 --port=${E2E_PORT} --no-reload`,
              cwd: './herbarium_digitisation',
              url: `${BASE_URL}/login`,
              env: e2eEnv,
              reuseExistingServer: false,
              timeout: 300_000, // seeding (geonames etc.) can be slow
              stdout: 'pipe',
              stderr: 'pipe',
          },
});
