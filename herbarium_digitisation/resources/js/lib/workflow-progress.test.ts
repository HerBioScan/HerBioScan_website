import { describe, expect, it } from 'vitest';
import {
    buildMainWorkflowProgress,
    isCompletedStatus,
    isFailedStatus,
    isTerminalStatus,
    jobStage,
    normalizeWorkflowStatus,
    serviceProgressPercent,
} from './workflow-progress';
import type { WorkflowProgressInput } from './workflow-progress';

const states = (input: WorkflowProgressInput) =>
    buildMainWorkflowProgress(input).steps.map((s) => s.state);

describe('status helpers', () => {
    it('normalise case, whitespace and null', () => {
        expect(normalizeWorkflowStatus('  Completed ')).toBe('completed');
        expect(normalizeWorkflowStatus(null)).toBe('');
        expect(normalizeWorkflowStatus(undefined)).toBe('');
    });

    it('classify completed, failed and terminal', () => {
        expect(isCompletedStatus('COMPLETED')).toBe(true);
        expect(isCompletedStatus('failed')).toBe(false);
        expect(isFailedStatus(' Failed')).toBe(true);
        expect(isTerminalStatus('completed')).toBe(true);
        expect(isTerminalStatus('failed')).toBe(true);
        expect(isTerminalStatus('running')).toBe(false);
        expect(isTerminalStatus(null)).toBe(false);
    });
});

const done = {
    hasUploadedImages: true,
    iqcStatus: 'completed',
    ocrStatus: 'completed',
    herbascanStatus: 'completed',
};

describe('jobStage', () => {
    it('is pending start until the job is started', () => {
        expect(
            jobStage({
                hasUploadedImages: true,
                iqcStatus: 'completed',
                pendingStart: true,
            }),
        ).toBe('pending_start');
    });

    it('is in progress while OCR or HerbaScan is still working', () => {
        expect(
            jobStage({
                hasUploadedImages: true,
                ocrStatus: 'running',
                herbascanStatus: 'completed',
            }),
        ).toBe('in_progress');
        expect(jobStage({ hasUploadedImages: true })).toBe('in_progress');
    });

    it('is in review once both services finish (skipped counts) but nothing is saved or reviewed', () => {
        expect(jobStage(done)).toBe('in_review');
        expect(
            jobStage({
                ...done,
                ocrStatus: 'skipped',
                herbascanStatus: 'skipped',
            }),
        ).toBe('in_review');
    });

    it('stays in review while metadata is unsaved or a sheet is unreviewed', () => {
        expect(jobStage({ ...done, metadataSaved: true, unreviewedSheets: 2 })).toBe('in_review');
        expect(jobStage({ ...done, metadataSaved: false, unreviewedSheets: 0 })).toBe('in_review');
    });

    it('completes when metadata is saved and no sheet is left to review', () => {
        expect(jobStage({ ...done, metadataSaved: true, unreviewedSheets: 0 })).toBe('completed');
        expect(jobStage({ ...done, metadataSaved: true })).toBe('completed');
    });

    it.each([
        ['iqc', { iqcStatus: 'failed' }],
        ['ocr', { ocrStatus: 'failed' }],
        ['herbascan', { herbascanStatus: 'failed' }],
    ] as [string, Partial<WorkflowProgressInput>][])('fails when %s fails', (_label, extra) => {
        expect(jobStage({ hasUploadedImages: true, ...extra })).toBe('failed');
    });
});

describe('buildMainWorkflowProgress', () => {
    it('starts with upload active and everything else pending', () => {
        expect(states({ hasUploadedImages: false })).toEqual([
            'active',
            'pending',
            'pending',
            'pending',
        ]);
    });

    it('moves to extraction once images are uploaded', () => {
        expect(states({ hasUploadedImages: true })).toEqual([
            'completed',
            'active',
            'pending',
            'pending',
        ]);
    });

    it('moves to under review when extraction is done', () => {
        expect(states(done)).toEqual([
            'completed',
            'completed',
            'active',
            'pending',
        ]);
    });

    it('completes every step once saved and reviewed', () => {
        const progress = buildMainWorkflowProgress({
            ...done,
            metadataSaved: true,
            unreviewedSheets: 0,
        });

        expect(progress.steps.map((s) => s.state)).toEqual([
            'completed',
            'completed',
            'completed',
            'completed',
        ]);
        expect(progress.isCompleted).toBe(true);
        expect(progress.isFailed).toBe(false);
    });

    it('fails the extraction step (not the later ones) on any failure', () => {
        for (const extra of [
            { iqcStatus: 'failed' },
            { ocrStatus: 'failed' },
            { herbascanStatus: 'failed' },
        ]) {
            const progress = buildMainWorkflowProgress({
                hasUploadedImages: true,
                ...extra,
            });

            expect(progress.steps.map((s) => s.state)).toEqual([
                'completed',
                'failed',
                'pending',
                'pending',
            ]);
            expect(progress.isFailed).toBe(true);
            expect(progress.isCompleted).toBe(false);
        }
    });

    it('ignores case and padding in statuses', () => {
        expect(
            states({
                hasUploadedImages: true,
                ocrStatus: ' COMPLETED ',
                herbascanStatus: 'Skipped',
            })[1],
        ).toBe('completed');
    });

    it('labels the four steps in order', () => {
        expect(
            buildMainWorkflowProgress({ hasUploadedImages: false }).steps.map(
                (s) => [s.id, s.label],
            ),
        ).toEqual([
            [1, 'Upload Image'],
            [2, 'Extraction'],
            [3, 'Under Review'],
            [4, 'Completed'],
        ]);
    });
});

describe('serviceProgressPercent', () => {
    it.each([
        ['completed', null, 100],
        ['failed', null, 100],
        ['skipped', null, 100],
        ['running', null, 75],
        ['accepted', null, 25],
        ['queued', null, 0],
        [null, null, 0],
    ] as [string | null, string | null, number][])(
        'status %j -> %d%%',
        (status, step, expected) => {
            expect(serviceProgressPercent(status, step)).toBe(expected);
        },
    );

    it('falls back to the progress step when the status says nothing', () => {
        expect(serviceProgressPercent(null, 'ocr_completed')).toBe(100);
        expect(serviceProgressPercent('', 'leaf_failed')).toBe(100);
        expect(serviceProgressPercent(undefined, 'ocr_running')).toBe(75);
        expect(serviceProgressPercent(undefined, 'leaf_submitted')).toBe(25);
        expect(
            serviceProgressPercent(undefined, 'quality_check_accepted'),
        ).toBe(25);
        expect(serviceProgressPercent(undefined, 'ocr_queued')).toBe(0);
        expect(serviceProgressPercent(undefined, 'dispatching')).toBe(0);
        expect(serviceProgressPercent(undefined, 'something_else')).toBe(0);
    });

    it('lets a known status win over the step', () => {
        expect(serviceProgressPercent('queued', 'ocr_completed')).toBe(0);
    });
});
