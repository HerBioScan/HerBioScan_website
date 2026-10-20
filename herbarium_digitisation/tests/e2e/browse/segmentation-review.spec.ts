import { expect, test } from '../fixtures';

// Seed data (E2eSeeder::seedSegmentationReview): one 1000x800 sheet with a green hexagon (leaf_whole,
// score 0.97) and a red triangle (flower_one, score 0.88) that the seeded polygons trace exactly, plus one
// detection that never became a mask. The "mismatch" job records an analysed frame of 800x1000.
const OK = '/digitisation/jobs/e2e-review-ok/segmentation';
const MISMATCH = '/digitisation/jobs/e2e-review-mismatch/segmentation';

test.describe('segmentation review (read-only)', () => {
    test('draws each component over the sheet and lists what was not segmented', async ({
        page,
        expectNoPageErrors,
    }, testInfo) => {
        const res = await page.goto(OK);
        expect(res?.status()).toBe(200);

        await expect(page.getByRole('heading', { name: 'Segmentation review' })).toBeVisible();
        await expect(page.getByTestId('component-outline')).toHaveCount(2);
        await expect(page.getByTestId('dropped-outline')).toHaveCount(1);
        await expect(page.getByTestId('alignment-warning')).toHaveCount(0);

        await expect(page.getByText('Segmentation not reviewed').first()).toBeVisible();

        await page.getByText(/^Not segmented/).click(); // collapsed <details>
        await expect(page.getByText('Box too small')).toBeVisible();

        // the scale lives on the second tab
        await page.getByRole('tab', { name: 'Scale & boxes' }).click();
        await expect(page.getByText('20 px per cm (from the ruler)')).toBeVisible();
        await page.getByRole('tab', { name: /^Components/ }).click();

        // component rows (not the class chips) show an area; lower confidence is listed first
        const rows = page.getByRole('button').filter({ hasText: /cm²/ });
        await expect(rows).toHaveCount(2);
        await expect(rows.first()).toContainText('flower one');
        await expect(rows.last()).toContainText('leaf whole');

        await page.screenshot({ path: testInfo.outputPath('segmentation-review.png') });
        expectNoPageErrors();
    });

    test('class chips and the outline switch hide the overlay', async ({ page, expectNoPageErrors }) => {
        await page.goto(OK);
        await expect(page.getByTestId('component-outline')).toHaveCount(2);

        await page.getByRole('button', { name: /flower one 1/ }).click();
        await expect(page.getByTestId('component-outline')).toHaveCount(1);

        await page.getByRole('radio', { name: 'Hidden' }).click();
        await expect(page.getByTestId('component-outline')).toHaveCount(0);
        expectNoPageErrors();
    });

    test('refuses to draw outlines when the image does not match the analysed frame', async ({
        page,
        expectNoPageErrors,
    }) => {
        await page.goto(MISMATCH);
        await expect(page.getByTestId('alignment-warning')).toBeVisible();
        await expect(page.getByTestId('component-outline')).toHaveCount(0);
        expectNoPageErrors();
    });

    test('a job id that does not exist is a 404', async ({ page }) => {
        const res = await page.goto('/digitisation/jobs/no-such-job/segmentation');
        expect(res?.status()).toBe(404);
    });
});
