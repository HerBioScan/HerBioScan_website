import type { Page } from '@playwright/test';
import { JUNIOR_STATE } from '../env';
import { expect, test } from '../fixtures';
import { requestAsSession } from '../helpers/api';

// Seed data (E2eSeeder::seedSegmentationReview): "edit" is owned by the staff user (a senior botanist) and mutated here;
// "admin" is owned by the admin, so a junior cannot open it and a senior can change it. Both hold the same 1000x800
// sheet: a leaf_whole (90 cm² at 20 px/cm) and a flower_one (28 cm²). Herbascan is not running, so
// anything that calls it (a valid outline redraw, sending boxes to re-segment) is not covered here.
const EDIT = 'e2e-review-edit';
const ADMIN_OWNED = 'e2e-review-admin';

// Order matters: the junior's refused attempts run before the senior changes the other job's scale.
test.describe.configure({ mode: 'serial' });

const page_ = (job: string) => `/digitisation/jobs/${job}/segmentation`;
const api = (job: string) => `/api/segmentation-review/${job}`;

type Component = { component_id: number; class_name: string; status: string; area_cm2: number | null };
type Sheet = {
    image_id: number;
    review_status: string;
    px_per_cm: number | null;
    px_per_cm_source: string | null;
    component_count: number;
    pending_boxes: unknown[];
    components: Component[];
};

// Visit the page first: mutating calls need the session's XSRF cookie.
async function open(page: Page, job: string) {
    await page.goto(page_(job));
    const list = await (await requestAsSession(page, 'GET', api(job))).json();
    const base = `${api(job)}/images/${list.sheets[0].image_id}`;
    const read = async (): Promise<Sheet> => (await requestAsSession(page, 'GET', base)).json();
    return { base, read, can_edit: list.can_edit as boolean };
}

const componentId = (sheet: Sheet, name: string) =>
    sheet.components.find((c) => c.class_name === name)!.component_id;

test.describe("a junior botanist on someone else's job", () => {
    test.use({ storageState: JUNIOR_STATE });

    test('cannot open it, and every change is refused', async ({ page, expectNoPageErrors }) => {
        const res = await page.goto(page_(ADMIN_OWNED));
        expect(res?.status()).toBe(404);
        expect((await requestAsSession(page, 'GET', api(ADMIN_OWNED))).status()).toBe(404);

        // The edit endpoints check the job first, so the ids below need not exist.
        const base = `${api(ADMIN_OWNED)}/images/1`;
        const attempts = [
            requestAsSession(page, 'POST', `${base}/accept`),
            requestAsSession(page, 'POST', `${base}/reopen`),
            requestAsSession(page, 'DELETE', `${base}/components/1`),
            requestAsSession(page, 'POST', `${base}/components/1/restore`),
            requestAsSession(page, 'PUT', `${base}/scale`, { px_per_cm: 30 }),
            requestAsSession(page, 'DELETE', `${base}/scale`),
            requestAsSession(page, 'PUT', `${base}/boxes`, { boxes: [] }),
            requestAsSession(page, 'POST', `${api(ADMIN_OWNED)}/resegment`),
        ];
        for (const response of await Promise.all(attempts)) expect(response.status()).toBe(403);
        expectNoPageErrors();
    });
});

test.describe('a senior botanist on a job they do not own', () => {
    test('can change the scale, and the cm values follow', async ({ page }) => {
        const { base, read, can_edit } = await open(page, ADMIN_OWNED);
        expect(can_edit).toBe(true);
        // the junior's refused attempts above moved nothing
        expect(await read()).toMatchObject({ review_status: 'pending', px_per_cm: 20, component_count: 2 });

        const res = await requestAsSession(page, 'PUT', `${base}/scale`, { px_per_cm: 25 });
        expect(res.status()).toBe(200);
        const sheet = await read();
        expect(sheet.px_per_cm).toBe(25);
        expect(sheet.px_per_cm_source).toBe('manual');
        // 36000 px² / 25² = 57.6 cm²
        expect(sheet.components.find((c) => c.class_name === 'leaf_whole')!.area_cm2).toBeCloseTo(57.6, 1);
    });
});

test.describe('the job owner', () => {
    test('scale: rejects nonsense, applies a manual value, resets to the ruler', async ({ page }) => {
        const { base, read } = await open(page, EDIT);

        for (const bad of [0, -5, 'abc', 20000]) {
            expect((await requestAsSession(page, 'PUT', `${base}/scale`, { px_per_cm: bad })).status()).toBe(422);
        }
        expect((await requestAsSession(page, 'PUT', `${base}/scale`, { px_per_cm: 40 })).status()).toBe(200);
        let sheet = await read();
        expect(sheet.px_per_cm).toBe(40);
        // 36000 / 40² = 22.5
        expect(sheet.components.find((c) => c.class_name === 'leaf_whole')!.area_cm2).toBeCloseTo(22.5, 1);

        expect((await requestAsSession(page, 'DELETE', `${base}/scale`)).status()).toBe(200);
        sheet = await read();
        expect(sheet).toMatchObject({ px_per_cm: 20, px_per_cm_source: 'ruler' });
        expect(sheet.components.find((c) => c.class_name === 'leaf_whole')!.area_cm2).toBeCloseTo(90, 1);
    });

    test('delete and restore a component', async ({ page }) => {
        const { base, read } = await open(page, EDIT);
        const flower = componentId(await read(), 'flower_one');

        expect((await requestAsSession(page, 'DELETE', `${base}/components/${flower}`)).status()).toBe(200);
        let sheet = await read();
        expect(sheet.component_count).toBe(1);
        expect(sheet.components.find((c) => c.component_id === flower)!.status).toBe('deleted');

        expect((await requestAsSession(page, 'POST', `${base}/components/${flower}/restore`)).status()).toBe(200);
        sheet = await read();
        expect(sheet.component_count).toBe(2);
        expect(sheet.components.find((c) => c.component_id === flower)!.status).not.toBe('deleted');
    });

    test('a component of another job, or an unknown job, is a 404', async ({ page }) => {
        const { base } = await open(page, EDIT);
        const other = await open(page, ADMIN_OWNED);
        const foreign = componentId(await other.read(), 'leaf_whole');

        expect((await requestAsSession(page, 'DELETE', `${base}/components/${foreign}`)).status()).toBe(404);
        expect((await requestAsSession(page, 'PUT', `${base}/components/${foreign}/polygon`, { polygon: [] })).status()).toBe(404);
        expect((await requestAsSession(page, 'POST', `${api('no-such-job')}/images/1/accept`)).status()).toBe(404);
    });

    test('outline redraw: a bad polygon is refused before Herbascan is asked', async ({ page }) => {
        const { base, read } = await open(page, EDIT);
        const url = `${base}/components/${componentId(await read(), 'leaf_whole')}/polygon`;
        const put = (polygon: unknown) => requestAsSession(page, 'PUT', url, { polygon });

        expect((await put([[10, 10], [200, 10]])).status()).toBe(422); // fewer than 3 points
        expect((await put([[10, 10], [200, 10], [5000, 400]])).status()).toBe(422); // outside the 1000x800 frame
        expect((await put([[10, 10], [200, 10], [-1, 400]])).status()).toBe(422);
        expect((await put([[10, 10], [200, 'x'], [100, 400]])).status()).toBe(422);
    });

    test('box corrections: validated, staged, block accepting, discardable', async ({ page }) => {
        const { base, read } = await open(page, EDIT);
        const leaf = componentId(await read(), 'leaf_whole');
        const stage = (boxes: unknown) => requestAsSession(page, 'PUT', `${base}/boxes`, { boxes });

        // too small, unknown class, a component that is not on this sheet, two boxes for one component
        expect((await stage([{ component_id: null, class_id: 0, bbox: [10, 10, 14, 14] }])).status()).toBe(422);
        expect((await stage([{ component_id: null, class_id: 999, bbox: [10, 10, 100, 100] }])).status()).toBe(422);
        expect((await stage([{ component_id: 999999, class_id: 0, bbox: [10, 10, 100, 100] }])).status()).toBe(422);
        const twice = [
            { component_id: leaf, class_id: 0, bbox: [240, 150, 480, 350] },
            { component_id: leaf, class_id: 0, bbox: [250, 160, 470, 340] },
        ];
        expect((await stage(twice)).status()).toBe(422);
        expect(await read()).toMatchObject({ review_status: 'pending', pending_boxes: [] });

        // a valid correction is staged, not segmented: the sheet now waits for a re-segment
        const ok = await stage([{ component_id: leaf, class_id: 0, bbox: [230, 140, 490, 360] }]);
        expect(ok.status()).toBe(200);
        expect(await read()).toMatchObject({ review_status: 'needs_resegment' });
        expect((await read()).pending_boxes).toHaveLength(1);

        // ...and the sheet cannot be accepted or reopened until it is resolved
        expect((await requestAsSession(page, 'POST', `${base}/accept`)).status()).toBe(422);
        expect((await requestAsSession(page, 'POST', `${base}/reopen`)).status()).toBe(422);

        // an empty list discards the staged boxes
        expect((await stage([])).status()).toBe(200);
        const sheet = await read();
        expect(sheet.pending_boxes).toEqual([]);
        expect(sheet.review_status).not.toBe('needs_resegment');
        expect(sheet.component_count).toBe(2);
    });

    test('accept and reopen the sheet from the page', async ({ page, expectNoPageErrors }) => {
        const { read } = await open(page, EDIT);
        await expect(page.getByText('Not confirmed yet.')).toBeVisible();

        await page.getByRole('button', { name: 'Accept sheet' }).click();
        await expect(page.getByRole('button', { name: 'Reopen sheet' })).toBeVisible();
        await expect(page.getByText(/Confirmed by/)).toBeVisible();
        expect((await read()).review_status).toBe('confirmed');

        await page.getByRole('button', { name: 'Reopen sheet' }).click();
        await expect(page.getByRole('button', { name: 'Accept sheet' })).toBeVisible();
        expect((await read()).review_status).toBe('pending');
        expectNoPageErrors();
    });
});
