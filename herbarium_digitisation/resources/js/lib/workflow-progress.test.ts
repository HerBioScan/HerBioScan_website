import { describe, expect, it } from 'vitest';
import {
    buildMainWorkflowProgress,
    isCompletedStatus,
    isFailedStatus,
    isTerminalStatus,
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

describe('buildMainWorkflowProgress', () => {
    it('starts with upload active and everything else pending', () => {
        expect(states({ hasUploadedImages: false })).toEqual([
            'active',
            'pending',
            'pending',
            'pending',
        ]);
    });

    it('moves to the quality check once images are uploaded', () => {
        expect(states({ hasUploadedImages: true })).toEqual([
            'completed',
            'active',
            'pending',
            'pending',
        ]);
        expect(
            states({ hasUploadedImages: true, iqcStatus: 'running' }),
        ).toEqual(['completed', 'active', 'pending', 'pending']);
    });

    it('marks the quality check failed and stops the rest from becoming active', () => {
        const progress = buildMainWorkflowProgress({
            hasUploadedImages: true,
            iqcStatus: 'failed',
        });

        expect(progress.steps.map((s) => s.state)).toEqual([
            'completed',
            'failed',
            'pending',
            'pending',
        ]);
        expect(progress.isFailed).toBe(true);
        expect(progress.isCompleted).toBe(false);
    });

    it('waits at extraction until a service has been given the batch', () => {
        expect(
            states({ hasUploadedImages: true, iqcStatus: 'completed' }),
        ).toEqual(['completed', 'completed', 'active', 'pending']);
    });

    it.each([
        ['ocr status queued', { ocrStatus: 'queued' }],
        ['ocr status running', { ocrStatus: 'running' }],
        ['ocr step mentions queued', { ocrProgressStep: 'ocr_queued' }],
        [
            'herbascan step submitted',
            { herbascanProgressStep: 'leaf_submitted' },
        ],
    ] as [string, Partial<WorkflowProgressInput>][])(
        'counts %s as submitted',
        (_label, extra) => {
            expect(
                states({
                    hasUploadedImages: true,
                    iqcStatus: 'completed',
                    ...extra,
                }),
            ).toEqual(['completed', 'completed', 'completed', 'active']);
        },
    );

    it('completes only when OCR and HerbaScan are both done (skipped counts as done)', () => {
        const base = { hasUploadedImages: true, iqcStatus: 'completed' };

        expect(
            buildMainWorkflowProgress({
                ...base,
                ocrStatus: 'completed',
                herbascanStatus: 'completed',
            }).isCompleted,
        ).toBe(true);
        expect(
            buildMainWorkflowProgress({
                ...base,
                ocrStatus: 'completed',
                herbascanStatus: 'skipped',
            }).isCompleted,
        ).toBe(true);
        expect(
            buildMainWorkflowProgress({
                ...base,
                ocrStatus: 'skipped',
                herbascanStatus: 'skipped',
            }).isCompleted,
        ).toBe(true);
        expect(
            buildMainWorkflowProgress({
                ...base,
                ocrStatus: 'completed',
                herbascanStatus: 'running',
            }).isCompleted,
        ).toBe(false);
        expect(
            buildMainWorkflowProgress({ ...base, ocrStatus: 'completed' })
                .isCompleted,
        ).toBe(false);
    });

    it('fails the last step when either service fails, and drops extraction from active', () => {
        const progress = buildMainWorkflowProgress({
            hasUploadedImages: true,
            iqcStatus: 'completed',
            ocrStatus: 'failed',
            herbascanStatus: 'completed',
        });

        expect(progress.steps.map((s) => s.state)).toEqual([
            'completed',
            'completed',
            'completed',
            'failed',
        ]);
        expect(progress.isFailed).toBe(true);
        expect(progress.isCompleted).toBe(false);
    });

    it('treats a HerbaScan failure the same way', () => {
        expect(
            states({
                hasUploadedImages: true,
                iqcStatus: 'completed',
                ocrStatus: 'running',
                herbascanStatus: 'failed',
            })[3],
        ).toBe('failed');
    });

    it('ignores case and padding in statuses', () => {
        expect(
            states({ hasUploadedImages: true, iqcStatus: ' COMPLETED ' })[1],
        ).toBe('completed');
    });

    it('labels the four steps in order', () => {
        expect(
            buildMainWorkflowProgress({ hasUploadedImages: false }).steps.map(
                (s) => [s.id, s.label],
            ),
        ).toEqual([
            [1, 'Upload Image'],
            [2, 'Image Quality Check'],
            [3, 'Extraction'],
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
