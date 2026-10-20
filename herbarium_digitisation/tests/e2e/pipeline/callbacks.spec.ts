import type { APIRequestContext } from '@playwright/test';
import { TOKENS } from '../env';
import { expect, test } from '../fixtures';

// The microservices (Herbascan, IQC, OCR, colour correction) report back by posting to bearer-token
// routes. These specs play the microservices with fake payloads and read the result the way the
// pages do (the status / outputs / ocr-results endpoints), so they need no live service.
//
// Each scenario has its own job (database/seeders/E2eSeeder.php::seedCallbackJobs) and the tests of a
// scenario run in order. The queue has no worker here, so work a callback only queues (artifact
// download, component ingest, re-segment result) is not applied; that is covered by the Pest tests.
// Runs after browse/pages.spec.ts, which counts the /job list that these callbacks add to.
test.describe.configure({ mode: 'serial' });

const SERVICES = {
    herbascan: { token: TOKENS.HERBASCAN_CALLBACK_TOKEN, path: 'status' },
    iqc: { token: TOKENS.IQC_CALLBACK_TOKEN, path: 'status' },
    ocr: { token: TOKENS.OCR_CALLBACK_TOKEN, path: 'status' },
    'colour-correction': { token: TOKENS.CC_CALLBACK_TOKEN, path: 'status' },
} as const;
type Service = keyof typeof SERVICES;

const post = (
    request: APIRequestContext,
    service: Service,
    job: string,
    data: Record<string, unknown>,
    options: { token?: string | null; path?: string } = {},
) => {
    const token = options.token === undefined ? SERVICES[service].token : options.token;

    return request.post(`/api/internal/${service}/jobs/${job}/${options.path ?? SERVICES[service].path}`, {
        data,
        headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
};

// Read as the signed-in staff user (the default session), like the pages do.
const get = async (request: APIRequestContext, url: string) => {
    const res = await request.get(url, { headers: { Accept: 'application/json' } });
    expect(res.status()).toBe(200);

    return res.json();
};
const statusOf = (request: APIRequestContext, job: string) => get(request, `/api/digitisation/jobs/${job}/status`);
const outputsOf = (request: APIRequestContext, job: string) => get(request, `/api/digitisation/jobs/${job}/outputs`);

const row = (name: string, area: number) => ({
    component_name: name,
    component_type: 'leaf_whole',
    area,
    perimeter: area / 2,
    bbox_min_long_side: 12,
    bbox_min_short_side: 6,
    units: 1,
    conversion_factor_applied: 0.05,
    aspect_ratio: 2,
});

test.describe('callback authentication', () => {
    const accepted: Record<Service, Record<string, unknown>> = {
        herbascan: { status: 'running' },
        iqc: { status: 'running' },
        ocr: { status: 'running' },
        'colour-correction': { status: 'running' },
    };

    for (const service of Object.keys(SERVICES) as Service[]) {
        test(`${service}: no token, a wrong token and another service's token are all refused`, async ({ request }) => {
            const other = Object.keys(SERVICES).find((s) => s !== service) as Service;

            expect((await post(request, service, 'no-such-job', accepted[service], { token: null })).status()).toBe(401);
            expect((await post(request, service, 'no-such-job', accepted[service], { token: 'wrong' })).status()).toBe(401);
            // each service has its own secret: leaking one must not open the others
            expect((await post(request, service, 'no-such-job', accepted[service], { token: SERVICES[other].token })).status()).toBe(401);
        });

        test(`${service}: the right token is accepted, and an unknown job is ignored with 200 so the service does not retry`, async ({ request }) => {
            const res = await post(request, service, 'no-such-job', accepted[service]);
            expect(res.status()).toBe(200);
            expect((await res.json()).message).toMatch(/not found/i);
        });
    }

    test('the re-segment callback is behind the Herbascan token too', async ({ request }) => {
        const body = { request_id: 'r1', status: 'completed' };
        expect((await post(request, 'herbascan', 'e2e-cb-reviewed', body, { path: 'resegment', token: null })).status()).toBe(401);
        expect((await post(request, 'herbascan', 'e2e-cb-reviewed', body, { path: 'resegment', token: TOKENS.IQC_CALLBACK_TOKEN })).status()).toBe(401);
    });

    test('a valid token with a malformed payload is a 422, not a crash', async ({ request }) => {
        expect((await post(request, 'herbascan', 'e2e-cb-lifecycle', {})).status()).toBe(422);
        expect((await post(request, 'iqc', 'e2e-cb-iqc', { status: 'completed', images: [{ stored_path: 'x', decision: 'maybe' }] })).status()).toBe(422);
        expect((await post(request, 'ocr', 'e2e-cb-ocr', {})).status()).toBe(422);
        expect((await post(request, 'herbascan', 'e2e-cb-reviewed', { status: 'maybe' }, { path: 'resegment' })).status()).toBe(422);
    });
});

test.describe('Herbascan job lifecycle', () => {
    const JOB = 'e2e-cb-lifecycle';

    test('moves pending -> accepted -> running and ignores a step backwards', async ({ request }) => {
        expect((await statusOf(request, JOB)).status).toBe('pending');

        expect((await post(request, 'herbascan', JOB, { status: 'accepted' })).status()).toBe(200);
        expect((await statusOf(request, JOB)).status).toBe('accepted');

        expect((await post(request, 'herbascan', JOB, { status: 'running', progress_step: 'segmenting' })).status()).toBe(200);
        let job = await statusOf(request, JOB);
        expect(job).toMatchObject({ status: 'running', herbascan_status: 'running', herbascan_progress_step: 'segmenting' });

        // a late, out-of-order message: acknowledged (200) but the job does not go back
        expect((await post(request, 'herbascan', JOB, { status: 'accepted' })).status()).toBe(200);
        job = await statusOf(request, JOB);
        expect(job.status).toBe('running');
    });

    test('an unrecognised status is stored and acknowledged without changing the job', async ({ request }) => {
        const res = await post(request, 'herbascan', JOB, { status: 'banana' });
        expect(res.status()).toBe(200);
        expect((await res.json()).message).toMatch(/unrecognised/i);
        expect((await statusOf(request, JOB)).status).toBe('running');
    });

    test('completed with inline results saves the measurements for the results page', async ({ request }) => {
        expect((await outputsOf(request, JOB)).measurements).toEqual([]);

        const res = await post(request, 'herbascan', JOB, {
            status: 'completed',
            results_data: [row('sheet__leaf_1', 90), row('sheet__leaf_2', 40)],
        });
        expect(res.status()).toBe(200);

        expect((await statusOf(request, JOB)).status).toBe('completed');
        const outputs = await outputsOf(request, JOB);
        expect(outputs.herbascan_status).toBe('completed');
        expect(outputs.results_imported_at).not.toBeNull();
        expect(outputs.measurements.map((m: { component_name: string }) => m.component_name)).toEqual(['sheet__leaf_1', 'sheet__leaf_2']);
        expect(outputs.measurements[0]).toMatchObject({
            component_type: 'leaf_whole',
            area: 90,
            perimeter: 45,
            conversion_factor: 0.05, // callback key conversion_factor_applied
            aspect_ratio: '2',
        });
    });

    test('a finished job cannot be moved again', async ({ request }) => {
        for (const status of ['running', 'failed', 'accepted']) {
            expect((await post(request, 'herbascan', JOB, { status })).status()).toBe(200);
        }
        expect((await statusOf(request, JOB)).status).toBe('completed');
        expect((await outputsOf(request, JOB)).measurements).toHaveLength(2);
    });
});

test.describe('Herbascan failures', () => {
    const JOB = 'e2e-cb-terminal';

    test('cancel_requested counts as a failure and carries its error message', async ({ request }) => {
        await post(request, 'herbascan', JOB, { status: 'accepted' });
        await post(request, 'herbascan', JOB, { status: 'running' });
        const res = await post(request, 'herbascan', JOB, { status: 'cancel_requested', error_message: 'cancelled by operator' });
        expect(res.status()).toBe(200);

        expect(await statusOf(request, JOB)).toMatchObject({ status: 'failed', error_message: 'cancelled by operator' });
    });

    test('a completion that arrives after the failure does not revive the job or import results', async ({ request }) => {
        const res = await post(request, 'herbascan', JOB, { status: 'completed', results_data: [row('late__leaf_1', 10)] });
        expect(res.status()).toBe(200);

        expect((await statusOf(request, JOB)).status).toBe('failed');
        expect((await outputsOf(request, JOB)).measurements).toEqual([]);
    });
});

test.describe('replayed completion callbacks', () => {
    test('on an unreviewed job the second delivery replaces the rows instead of doubling them', async ({ request }) => {
        const JOB = 'e2e-cb-replay';
        await post(request, 'herbascan', JOB, { status: 'accepted' });
        await post(request, 'herbascan', JOB, { status: 'running' });

        const first = { status: 'completed', results_data: [row('replay__leaf_1', 50), row('replay__leaf_2', 20)] };
        await post(request, 'herbascan', JOB, first);
        await post(request, 'herbascan', JOB, first); // the service retries after a timeout

        let measurements = (await outputsOf(request, JOB)).measurements;
        expect(measurements).toHaveLength(2);

        // a corrected replay overwrites, as nobody has edited anything yet
        await post(request, 'herbascan', JOB, { status: 'completed', results_data: [row('replay__leaf_1', 55), row('replay__leaf_2', 25)] });
        measurements = (await outputsOf(request, JOB)).measurements;
        expect(measurements.map((m: { area: number }) => m.area)).toEqual([55, 25]);
    });

    test('on a reviewed job it must not overwrite the reviewer\'s data', async ({ request }) => {
        const JOB = 'e2e-cb-reviewed';
        const before = (await outputsOf(request, JOB)).measurements;
        expect(before).toHaveLength(1);
        expect(before[0]).toMatchObject({ component_name: 'reviewed__leaf_1', area: 90, review_status: 'confirmed' });

        const res = await post(request, 'herbascan', JOB, {
            status: 'completed',
            results_data: [row('reviewed__leaf_1', 5), row('reviewed__leaf_2', 6)],
        });
        expect(res.status()).toBe(200);

        expect((await outputsOf(request, JOB)).measurements).toEqual(before);
    });

    test('a re-segment callback is accepted but never touches the job status or measurements', async ({ request }) => {
        const JOB = 'e2e-cb-reviewed';
        const before = { job: await statusOf(request, JOB), outputs: await outputsOf(request, JOB) };

        const res = await post(request, 'herbascan', JOB, { request_id: 'e2e-r1', status: 'completed', result_files: [] }, { path: 'resegment' });
        expect(res.status()).toBe(202);
        const failed = await post(request, 'herbascan', JOB, { request_id: 'e2e-r2', status: 'failed', error_message: 'sam out of memory' }, { path: 'resegment' });
        expect(failed.status()).toBe(202);

        expect((await statusOf(request, JOB)).status).toBe(before.job.status);
        expect(await outputsOf(request, JOB)).toEqual(before.outputs);
    });
});

test.describe('image quality check', () => {
    const JOB = 'e2e-cb-iqc';
    const verdict = (decision: 'accept' | 'reject') => ({
        status: 'completed',
        summary: { accepted: 1, rejected: 1 },
        images: [
            { stored_path: 'e2e-review/sheet.jpg', filename: 'good.jpg', decision: decision === 'accept' ? 'accept' : 'reject', normalized_rotation: 90 },
            { stored_path: 'e2e-cb/blurry.jpg', filename: 'blurry.jpg', decision: 'reject', reasons: ['blur'] },
        ],
    });

    test('running is recorded', async ({ request }) => {
        expect((await post(request, 'iqc', JOB, { status: 'running' })).status()).toBe(200);
        expect(await statusOf(request, JOB)).toMatchObject({ iqc_status: 'running', progress_step: 'quality_check_running' });
    });

    test('completed stores each image\'s decision and waits for the user to submit', async ({ request }) => {
        expect((await post(request, 'iqc', JOB, verdict('accept'))).status()).toBe(200);

        const job = await statusOf(request, JOB);
        expect(job).toMatchObject({
            iqc_status: 'completed',
            status: 'accepted',
            accepted_images_count: 1,
            rejected_images_count: 1,
            progress_step: 'quality_check_partial_pass_waiting_submission',
            cc_status: 'skipped', // colour correction is switched off in the e2e baseline
        });
        expect(job.error_message).toMatch(/Rejected images: blurry\.jpg/);

        const byName = Object.fromEntries(job.images.map((i: { original_filename: string }) => [i.original_filename, i]));
        expect(byName['good.jpg']).toMatchObject({ iqc_decision: 'accept', accepted_for_submission: true, normalized_rotation: 90 });
        expect(byName['blurry.jpg']).toMatchObject({ iqc_decision: 'reject', accepted_for_submission: false, iqc_reasons: ['blur'] });
    });

    test('a repeated completion changes nothing', async ({ request }) => {
        const before = await statusOf(request, JOB);
        // the retry carries different verdicts: it must not be applied
        expect((await post(request, 'iqc', JOB, verdict('reject'))).status()).toBe(200);
        expect(await statusOf(request, JOB)).toEqual(before);
    });
});

test.describe('OCR', () => {
    const JOB = 'e2e-cb-ocr';

    test('running, then a failure with its message, then a retry that completes', async ({ request }) => {
        await post(request, 'ocr', JOB, { status: 'running', progress_step: 'reading' });
        expect(await statusOf(request, JOB)).toMatchObject({ ocr_status: 'running', ocr_progress_step: 'reading' });

        await post(request, 'ocr', JOB, { status: 'failed', error_message: 'gpu out of memory' });
        expect(await statusOf(request, JOB)).toMatchObject({ ocr_status: 'failed', ocr_error_message: 'gpu out of memory' });

        const res = await post(request, 'ocr', JOB, {
            status: 'completed',
            images: [{
                stored_path: 'e2e-review/sheet.jpg',
                ocr_text: 'Dipterocarpus alatus Roxb. Pahang 1987',
                ner_output: { scientific_name: 'Dipterocarpus alatus' },
                llm_verified: { scientific_name: 'Dipterocarpus alatus', collector: 'Ng' },
            }],
        });
        expect(res.status()).toBe(200);

        const results = await get(request, `/api/digitisation/jobs/${JOB}/ocr-results`);
        expect(results).toMatchObject({ ocr_status: 'completed', ocr_error_message: null });
        expect(results.images).toHaveLength(1);
        expect(results.images[0]).toMatchObject({
            ocr_status: 'completed',
            ocr_text: 'Dipterocarpus alatus Roxb. Pahang 1987',
            llm_verified: { scientific_name: 'Dipterocarpus alatus', collector: 'Ng' },
        });
    });
});
