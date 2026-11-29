import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type CSSProperties,
    type MouseEvent as ReactMouseEvent,
    type PointerEvent as ReactPointerEvent,
} from 'react';

type Point = { x: number; y: number };

const ORIGIN: Point = { x: 0, y: 0 };
/** Same steps as the Segmentation Review stage. */
const WHEEL_STEP = 1.15;
const BUTTON_STEP = 1.4;
/** Movement (px) before a press counts as a drag, so a plain click still works. */
const DRAG_THRESHOLD = 3;

/**
 * The element's centre on screen before its own transform, worked out from
 * layout rather than getBoundingClientRect so a running CSS transition on the
 * transform can't skew the zoom-towards-cursor maths.
 */
function layoutCentre(el: HTMLElement, translate: Point): Point {
    const parent = el.offsetParent as HTMLElement | null;
    if (parent) {
        const r = parent.getBoundingClientRect();
        return {
            x:
                r.left +
                parent.clientLeft -
                parent.scrollLeft +
                el.offsetLeft +
                el.offsetWidth / 2,
            y:
                r.top +
                parent.clientTop -
                parent.scrollTop +
                el.offsetTop +
                el.offsetHeight / 2,
        };
    }
    // Scaling about the centre leaves the centre in place, so only the translate moves it.
    const r = el.getBoundingClientRect();
    return {
        x: r.left + r.width / 2 - translate.x,
        y: r.top + r.height / 2 - translate.y,
    };
}

/**
 * Zoom and pan for an image shown with `translate(x, y) [rotate()] scale(s)`
 * and `transform-origin: center`. It behaves like the Segmentation Review
 * stage: the wheel zooms towards the cursor, left (or middle) drag pans, and
 * the +/− buttons zoom around the centre.
 */
export function useImagePanZoom<T extends HTMLElement = HTMLImageElement>({
    minScale = 1,
    maxScale = 8,
}: { minScale?: number; maxScale?: number } = {}) {
    const [scale, setScale] = useState(1);
    const [position, setPosition] = useState<Point>(ORIGIN);
    const [isDragging, setIsDragging] = useState(false);
    // A callback ref held in state, so the wheel listener re-attaches when the image remounts.
    const [element, setElement] = useState<T | null>(null);

    // The native wheel listener and the pointer handlers read these instead of stale state.
    const scaleRef = useRef(1);
    const positionRef = useRef<Point>(ORIGIN);
    const dragRef = useRef<Point | null>(null);
    const movedRef = useRef(false);

    const apply = useCallback((nextScale: number, nextPosition: Point) => {
        scaleRef.current = nextScale;
        positionRef.current = nextPosition;
        setScale(nextScale);
        setPosition(nextPosition);
    }, []);

    const zoomBy = useCallback(
        (factor: number, clientX?: number, clientY?: number) => {
            const current = scaleRef.current;
            const next = Math.min(
                Math.max(current * factor, minScale),
                maxScale,
            );
            if (next === current) return;
            if (next === minScale) {
                // Fully zoomed out: recentre rather than leave the image offset.
                apply(next, ORIGIN);
                return;
            }
            const t = positionRef.current;
            // Offset of the zoom anchor from the image's untransformed centre; the buttons use the centre.
            let d = ORIGIN;
            if (element && clientX !== undefined && clientY !== undefined) {
                const c = layoutCentre(element, t);
                d = { x: clientX - c.x, y: clientY - c.y };
            }
            // Keep the image point under the anchor fixed: d = t + s·q = t' + s'·q.
            const k = next / current;
            apply(next, {
                x: d.x - k * (d.x - t.x),
                y: d.y - k * (d.y - t.y),
            });
        },
        [element, minScale, maxScale, apply],
    );

    // React attaches wheel listeners as passive, which cannot stop the page scrolling.
    useEffect(() => {
        if (!element) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            zoomBy(
                event.deltaY > 0 ? 1 / WHEEL_STEP : WHEEL_STEP,
                event.clientX,
                event.clientY,
            );
        };
        element.addEventListener('wheel', onWheel, { passive: false });
        return () => element.removeEventListener('wheel', onWheel);
    }, [element, zoomBy]);

    const zoomIn = useCallback(() => zoomBy(BUTTON_STEP), [zoomBy]);
    const zoomOut = useCallback(() => zoomBy(1 / BUTTON_STEP), [zoomBy]);
    const reset = useCallback(() => apply(1, ORIGIN), [apply]);

    const onPointerDown = (event: ReactPointerEvent<T>) => {
        if (event.button !== 0 && event.button !== 1) return;
        dragRef.current = { x: event.clientX, y: event.clientY };
        movedRef.current = false;
    };
    const onPointerMove = (event: ReactPointerEvent<T>) => {
        const drag = dragRef.current;
        if (!drag) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!movedRef.current) {
            if (Math.abs(dx) + Math.abs(dy) <= DRAG_THRESHOLD) return;
            movedRef.current = true;
            setIsDragging(true);
            // Capture only once it is a drag, so a plain click still reaches what is under it.
            event.currentTarget.setPointerCapture(event.pointerId);
        }
        dragRef.current = { x: event.clientX, y: event.clientY };
        const t = positionRef.current;
        apply(scaleRef.current, { x: t.x + dx, y: t.y + dy });
    };
    const onPointerEnd = () => {
        dragRef.current = null;
        setIsDragging(false);
    };
    // The click that ends a drag shouldn't reach a parent (e.g. a Dropzone opening the file picker).
    const onClickCapture = (event: ReactMouseEvent<T>) => {
        if (!movedRef.current) return;
        movedRef.current = false;
        event.preventDefault();
        event.stopPropagation();
    };
    const onMouseDown = (event: ReactMouseEvent<T>) => {
        // The browser's middle-button autoscroll would fight the pan.
        if (event.button === 1) event.preventDefault();
    };

    const style: CSSProperties = {
        cursor: isDragging ? 'grabbing' : 'grab',
        touchAction: 'none',
        userSelect: 'none',
        ...(isDragging ? { transition: 'none' } : {}),
    };

    return {
        scale,
        position,
        isDragging,
        zoomIn,
        zoomOut,
        reset,
        canZoomIn: scale < maxScale,
        canZoomOut: scale > minScale,
        isDefault: scale === 1 && position.x === 0 && position.y === 0,
        /** Spread onto the transformed image element. */
        bind: {
            ref: setElement,
            onPointerDown,
            onPointerMove,
            onPointerUp: onPointerEnd,
            onPointerCancel: onPointerEnd,
            onClickCapture,
            onMouseDown,
            draggable: false,
        },
        /** Merge into the image's inline style. */
        style,
    };
}
