// Pure helpers for editing a segmentation outline. Points are [x, y] in the pixel frame HerbaScan
// analysed. No imports, so this can be tested without the app's aliases.

export type Point = [number, number];

/** Fewest vertices an outline can have; Herbascan's cap on the other end is 2000. */
export const MIN_POINTS = 3;
export const MAX_POINTS = 2000;

export const distance = (a: Point, b: Point): number =>
    Math.hypot(a[0] - b[0], a[1] - b[1]);

export function clampPoint(p: Point, width: number, height: number): Point {
    return [
        Math.min(Math.max(p[0], 0), width),
        Math.min(Math.max(p[1], 0), height),
    ];
}

/** Closest point to `p` on the segment a-b, and how far away it is. */
function nearestOnSegment(
    p: Point,
    a: Point,
    b: Point,
): { point: Point; distance: number } {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthSq = dx * dx + dy * dy;
    const t =
        lengthSq === 0
            ? 0
            : Math.min(
                  Math.max(
                      ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq,
                      0,
                  ),
                  1,
              );
    const point: Point = [a[0] + t * dx, a[1] + t * dy];
    return { point, distance: distance(p, point) };
}

/** Add a vertex on the edge nearest to `p` (the closing edge included). */
export function insertPoint(polygon: Point[], p: Point): Point[] {
    if (polygon.length >= MAX_POINTS) return polygon;
    let best = { index: 0, point: p, distance: Infinity };
    polygon.forEach((a, i) => {
        const hit = nearestOnSegment(p, a, polygon[(i + 1) % polygon.length]);
        if (hit.distance < best.distance) best = { index: i, ...hit };
    });
    const next = [...polygon];
    next.splice(best.index + 1, 0, best.point);
    return next;
}

/** Drop vertex `index`; an outline keeps at least MIN_POINTS. */
export function removePoint(polygon: Point[], index: number): Point[] {
    return polygon.length <= MIN_POINTS
        ? polygon
        : polygon.filter((_, i) => i !== index);
}

/** Distance from `p` to the segment a-b. */
function distanceToSegment(p: Point, a: Point, b: Point): number {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return distance(p, a);
    const t = Math.max(
        0,
        Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2),
    );
    return distance(p, [a[0] + t * dx, a[1] + t * dy]);
}

/** Douglas-Peucker on an open run of points; keeps both ends. */
function simplifyRun(run: Point[], epsilon: number): Point[] {
    if (run.length < 3) return run;
    let far = 0;
    let farDistance = 0;
    for (let i = 1; i < run.length - 1; i++) {
        const d = distanceToSegment(run[i], run[0], run[run.length - 1]);
        if (d > farDistance) {
            farDistance = d;
            far = i;
        }
    }
    if (farDistance <= epsilon) return [run[0], run[run.length - 1]];
    return [
        ...simplifyRun(run.slice(0, far + 1), epsilon).slice(0, -1),
        ...simplifyRun(run.slice(far), epsilon),
    ];
}

/**
 * A closed outline reduced to at most `maxPoints` points, so it can be reshaped by hand: a model's
 * outline has hundreds of points a few pixels apart. The tolerance grows until it fits, so the shape
 * moves by as little as the cap allows. Outlines already under the cap are returned as they are.
 */
export function simplifyPolygon(polygon: Point[], maxPoints: number): Point[] {
    if (polygon.length <= maxPoints) return polygon;
    // split the ring at the point farthest from the first so both runs are open
    let far = 0;
    for (let i = 1; i < polygon.length; i++) {
        if (
            distance(polygon[i], polygon[0]) >
            distance(polygon[far], polygon[0])
        )
            far = i;
    }
    const first = polygon.slice(0, far + 1);
    const second = [...polygon.slice(far), polygon[0]];
    let epsilon = 0.5;
    for (let round = 0; round < 40; round++) {
        const out = [
            ...simplifyRun(first, epsilon).slice(0, -1),
            ...simplifyRun(second, epsilon).slice(0, -1),
        ];
        if (out.length <= maxPoints)
            return out.length >= MIN_POINTS ? out : polygon;
        epsilon *= 1.4;
    }
    return polygon;
}

/** Pixels per cm from two points picked on a ruler and the real length between them. */
export function pxPerCmFromRuler(
    a: Point,
    b: Point,
    cm: number,
): number | null {
    const px = distance(a, b);
    return px > 0 && Number.isFinite(cm) && cm > 0 ? px / cm : null;
}

// --- boxes (add, move, resize) -----------------------------------------------------------------

/** [x1, y1, x2, y2] in the analysed frame, x1 < x2 and y1 < y2. */
export type Box = [number, number, number, number];
export type Corner = 'nw' | 'ne' | 'sw' | 'se';

/** Smallest side the server accepts (SegmentationEditController::MIN_BOX_SIDE_PX). */
export const MIN_BOX_SIDE = 8;

/** The box spanned by two opposite corners, whichever way round they were dragged. */
export const boxFrom = (a: Point, b: Point): Box => [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[0], b[0]),
    Math.max(a[1], b[1]),
];

export const boxTooSmall = (box: Box): boolean =>
    box[2] - box[0] < MIN_BOX_SIDE || box[3] - box[1] < MIN_BOX_SIDE;

/** Shift a box by (dx, dy), keeping its size and keeping it inside the frame. */
export function moveBox(
    box: Box,
    dx: number,
    dy: number,
    width: number,
    height: number,
): Box {
    const w = box[2] - box[0];
    const h = box[3] - box[1];
    const x = Math.min(Math.max(box[0] + dx, 0), Math.max(width - w, 0));
    const y = Math.min(Math.max(box[1] + dy, 0), Math.max(height - h, 0));
    return [x, y, x + w, y + h];
}

/** Drag one corner to `p` (kept inside the frame); the opposite corner stays put, and passing it flips the box. */
export function resizeBox(
    box: Box,
    corner: Corner,
    p: Point,
    width: number,
    height: number,
): Box {
    const moved = clampPoint(p, width, height);
    const fixed: Point = [
        corner === 'nw' || corner === 'sw' ? box[2] : box[0],
        corner === 'nw' || corner === 'ne' ? box[3] : box[1],
    ];
    return boxFrom(fixed, moved);
}
