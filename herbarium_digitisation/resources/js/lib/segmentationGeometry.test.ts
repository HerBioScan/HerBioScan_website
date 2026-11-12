import { describe, expect, it } from 'vitest';
import {
    MAX_POINTS,
    MIN_BOX_SIDE,
    MIN_POINTS,
    boxFrom,
    boxTooSmall,
    clampPoint,
    distance,
    insertPoint,
    moveBox,
    pxPerCmFromRuler,
    removePoint,
    resizeBox,
    simplifyPolygon,
} from './segmentationGeometry';
import type { Point } from './segmentationGeometry';

const square: Point[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
];

describe('distance and clampPoint', () => {
    it('measures euclidean distance', () => {
        expect(distance([0, 0], [3, 4])).toBe(5);
    });

    it('keeps a point inside the frame', () => {
        expect(clampPoint([-5, 50], 100, 40)).toEqual([0, 40]);
        expect(clampPoint([20, 20], 100, 40)).toEqual([20, 20]);
        expect(clampPoint([500, -1], 100, 40)).toEqual([100, 0]);
    });
});

describe('insertPoint', () => {
    it('adds the vertex on the nearest edge, projected onto it', () => {
        const next = insertPoint(square, [5, -3]);

        expect(next).toHaveLength(5);
        expect(next[1]).toEqual([5, 0]); // between (0,0) and (10,0)
    });

    it('can split the closing edge', () => {
        const next = insertPoint(square, [-2, 5]);

        expect(next).toHaveLength(5);
        expect(next[4]).toEqual([0, 5]); // between (0,10) and (0,0)
    });

    it('does not mutate its input', () => {
        const copy = square.map((p) => [...p]);
        insertPoint(square, [5, -3]);

        expect(square).toEqual(copy);
    });

    it('stops growing at the server cap', () => {
        const full: Point[] = Array.from(
            { length: MAX_POINTS },
            (_, i) => [i, i % 7] as Point,
        );

        expect(insertPoint(full, [1, 1])).toBe(full);
    });

    it('copes with a degenerate (zero-length) edge', () => {
        const next = insertPoint(
            [
                [1, 1],
                [1, 1],
                [5, 5],
            ],
            [1, 2],
        );

        expect(next).toHaveLength(4);
    });
});

describe('removePoint', () => {
    it('drops the chosen vertex', () => {
        expect(removePoint(square, 1)).toEqual([
            square[0],
            square[2],
            square[3],
        ]);
    });

    it('never goes below the minimum outline', () => {
        const triangle = square.slice(0, MIN_POINTS);

        expect(removePoint(triangle, 0)).toBe(triangle);
    });
});

describe('simplifyPolygon', () => {
    // A circle of n points: plenty of vertices a few pixels apart, like a model outline.
    const circle = (n: number, r = 100): Point[] =>
        Array.from({ length: n }, (_, i) => {
            const a = (2 * Math.PI * i) / n;
            return [r + r * Math.cos(a), r + r * Math.sin(a)] as Point;
        });

    it('returns an outline already under the cap untouched', () => {
        const small = circle(20);

        expect(simplifyPolygon(small, 50)).toBe(small);
    });

    it('reduces a dense outline to at most the cap, keeping a valid polygon', () => {
        const out = simplifyPolygon(circle(600), 60);

        expect(out.length).toBeLessThanOrEqual(60);
        expect(out.length).toBeGreaterThanOrEqual(MIN_POINTS);
    });

    it('keeps the overall shape: every kept point is one of the originals', () => {
        const dense = circle(300);
        const out = simplifyPolygon(dense, 40);
        const key = (p: Point) => p.join(',');
        const originals = new Set(dense.map(key));

        expect(out.every((p) => originals.has(key(p)))).toBe(true);
    });

    it('falls back to the original rather than collapsing below three points', () => {
        const line: Point[] = Array.from(
            { length: 30 },
            (_, i) => [i, 0] as Point,
        );
        const out = simplifyPolygon(line, 3);

        expect(out.length).toBeGreaterThanOrEqual(MIN_POINTS);
    });
});

describe('pxPerCmFromRuler', () => {
    it('divides picked pixels by the real length', () => {
        expect(pxPerCmFromRuler([0, 0], [30, 40], 5)).toBe(10);
    });

    it.each([
        ['zero length', [5, 5], [5, 5], 3],
        ['zero cm', [0, 0], [10, 0], 0],
        ['negative cm', [0, 0], [10, 0], -2],
        ['NaN cm', [0, 0], [10, 0], NaN],
        ['infinite cm', [0, 0], [10, 0], Infinity],
    ] as [string, Point, Point, number][])('refuses %s', (_label, a, b, cm) => {
        expect(pxPerCmFromRuler(a, b, cm)).toBeNull();
    });
});

describe('boxes', () => {
    it('builds a box from two corners dragged in any direction', () => {
        expect(boxFrom([10, 20], [4, 30])).toEqual([4, 20, 10, 30]);
        expect(boxFrom([4, 30], [10, 20])).toEqual([4, 20, 10, 30]);
    });

    it('flags boxes under the minimum side on either axis', () => {
        expect(boxTooSmall([0, 0, MIN_BOX_SIDE, MIN_BOX_SIDE])).toBe(false);
        expect(boxTooSmall([0, 0, MIN_BOX_SIDE - 1, 50])).toBe(true);
        expect(boxTooSmall([0, 0, 50, MIN_BOX_SIDE - 1])).toBe(true);
    });

    it('moves a box without changing its size or leaving the frame', () => {
        expect(moveBox([10, 10, 30, 20], 5, 5, 100, 100)).toEqual([
            15, 15, 35, 25,
        ]);
        expect(moveBox([10, 10, 30, 20], -50, -50, 100, 100)).toEqual([
            0, 0, 20, 10,
        ]);
        expect(moveBox([10, 10, 30, 20], 500, 500, 100, 100)).toEqual([
            80, 90, 100, 100,
        ]);
    });

    it('pins a box bigger than the frame to the origin instead of going negative', () => {
        expect(moveBox([0, 0, 200, 200], 10, 10, 100, 100)).toEqual([
            0, 0, 200, 200,
        ]);
    });

    it('resizes by dragging a corner while the opposite one stays put', () => {
        const box: [number, number, number, number] = [10, 10, 50, 40];

        expect(resizeBox(box, 'se', [70, 60], 100, 100)).toEqual([
            10, 10, 70, 60,
        ]);
        expect(resizeBox(box, 'nw', [0, 5], 100, 100)).toEqual([0, 5, 50, 40]);
        expect(resizeBox(box, 'ne', [60, 0], 100, 100)).toEqual([
            10, 0, 60, 40,
        ]);
        expect(resizeBox(box, 'sw', [5, 80], 100, 100)).toEqual([
            5, 10, 50, 80,
        ]);
    });

    it('flips the box when a corner is dragged past the opposite one', () => {
        expect(resizeBox([10, 10, 50, 40], 'se', [0, 0], 100, 100)).toEqual([
            0, 0, 10, 10,
        ]);
    });

    it('clamps a dragged corner to the frame', () => {
        expect(resizeBox([10, 10, 50, 40], 'se', [500, 500], 100, 100)).toEqual(
            [10, 10, 100, 100],
        );
    });
});
