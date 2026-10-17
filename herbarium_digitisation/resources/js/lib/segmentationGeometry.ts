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

/** Pixels per cm from two points picked on a ruler and the real length between them. */
export function pxPerCmFromRuler(
    a: Point,
    b: Point,
    cm: number,
): number | null {
    const px = distance(a, b);
    return px > 0 && Number.isFinite(cm) && cm > 0 ? px / cm : null;
}
