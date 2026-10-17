import { router, usePage } from '@inertiajs/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import styled from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import { resolveXsrfCookie } from '@/lib/csrf';
import { useTranslation } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';
import {
    MIN_BOX_SIDE,
    MIN_POINTS,
    boxFrom,
    boxTooSmall,
    clampPoint,
    insertPoint,
    moveBox,
    pxPerCmFromRuler,
    removePoint,
    resizeBox,
} from '@/lib/segmentationGeometry';
import type { Box, Corner, Point } from '@/lib/segmentationGeometry';
import {
    GlassCard,
    LoadingText,
    MainContent,
    MutedText,
    PageContainer,
    PageHeader as Header,
    ZoomButton,
} from '@/styles/shared';

// What HerbaScan segmented on each sheet, and (for the job's owner or an admin) the tools to correct
// it. Polygons are in the pixel frame of the analysed image (analysis_width x analysis_height); the
// image and every outline live in one SVG coordinate system, so panning, zooming and any sheet
// rotation apply to both together. Pointer positions are mapped back into that frame through the
// rotated group's own screen matrix, so edits come out right whatever the sheet's rotation.

type PageProps = { jobId: string; jobName: string | null; canEdit: boolean };

type ComponentStatus = 'pending' | 'confirmed' | 'edited' | 'deleted';

type Attention = 'no_components' | 'dropped' | 'low_score';

// A box correction waiting to be re-segmented (component_id null = a box the reviewer added).
type PendingBox = {
    component_id: number | null;
    class_id: number;
    bbox: number[];
};

type SheetSummary = {
    image_id: number;
    filename: string | null;
    review_status: string | null;
    component_count: number;
    min_segmentation_score: number | null;
    dropped_count: number;
    attention: Attention[];
    px_per_cm: number | null;
    px_per_cm_source: string | null;
    px_per_cm_detected: number | null;
    reviewed_at: string | null;
    reviewed_by: string | null;
    analysis_width: number | null;
    analysis_height: number | null;
    rotation: number;
    pending_boxes: PendingBox[];
    resegment_error: string | null;
};

type SheetsPayload = {
    job_id: string;
    job_name: string | null;
    low_score_threshold: number;
    plant_classes: { id: number; name: string }[];
    sheets_without_review_data: number;
    sheets: SheetSummary[];
};

type Component = {
    component_id: number;
    class_id: number | null;
    class_name: string | null;
    bbox_xyxy: number[] | null;
    polygon: number[][];
    detector_score: number | null;
    segmentation_score: number | null;
    area_px: number | null;
    area_cm2: number | null;
    status: ComponentStatus;
    source: string;
};

type Dropped = {
    class_id: number | null;
    class_name?: string | null;
    bbox_xyxy: number[];
    detector_score?: number | null;
    reason: string;
};

type SheetDetail = SheetSummary & {
    image_url: string;
    components: Component[];
    dropped: Dropped[];
};

type ViewBox = { x: number; y: number; w: number; h: number };
type Alignment = 'loading' | 'ok' | 'mismatch' | 'unknown' | 'error';
// view: pan and select. edit: drag the draft's vertices. draw: click out a new outline.
// scale: click the two ends of a known length on the ruler. boxes: move, resize, reclassify or add
// boxes; nothing is segmented until the sheet is re-segmented.
type Mode = 'view' | 'edit' | 'draw' | 'scale' | 'boxes';
type BoxDraft = {
    key: string;
    component_id: number | null;
    class_id: number;
    bbox: Box;
};
type BoxDrag = {
    key: string;
    kind: 'move' | Corner;
    from: Point;
    box: Box;
    base: BoxDraft;
    moved: boolean;
};

const CORNERS: { corner: Corner; x: 0 | 2; y: 1 | 3 }[] = [
    { corner: 'nw', x: 0, y: 1 },
    { corner: 'ne', x: 2, y: 1 },
    { corner: 'sw', x: 0, y: 3 },
    { corner: 'se', x: 2, y: 3 },
];

const summaryOf = (d: SheetDetail): SheetSummary => ({
    image_id: d.image_id,
    filename: d.filename,
    review_status: d.review_status,
    component_count: d.component_count,
    min_segmentation_score: d.min_segmentation_score,
    dropped_count: d.dropped_count,
    attention: d.attention,
    px_per_cm: d.px_per_cm,
    px_per_cm_source: d.px_per_cm_source,
    px_per_cm_detected: d.px_per_cm_detected,
    reviewed_at: d.reviewed_at,
    reviewed_by: d.reviewed_by,
    analysis_width: d.analysis_width,
    analysis_height: d.analysis_height,
    rotation: d.rotation,
    pending_boxes: d.pending_boxes,
    resegment_error: d.resegment_error,
});

const STATUS_KEYS: Record<ComponentStatus, TranslationKey> = {
    pending: 'segmentationReview.componentStatus.pending',
    confirmed: 'segmentationReview.componentStatus.confirmed',
    edited: 'segmentationReview.componentStatus.edited',
    deleted: 'segmentationReview.componentStatus.deleted',
};
const STATUS_TONES: Record<ComponentStatus, keyof typeof TAG_COLORS> = {
    pending: 'info',
    confirmed: 'success',
    edited: 'warning',
    deleted: 'neutral',
};

// Categorical, one per PCD class id. The class name is always shown next to the colour.
const CLASS_COLORS: Record<number, string> = {
    0: '#22c55e',
    1: '#06b6d4',
    2: '#6366f1',
    3: '#ec4899',
    4: '#a855f7',
    5: '#f59e0b',
    6: '#f97316',
    7: '#ef4444',
    8: '#334155',
    9: '#a16207',
    10: '#78716c',
};
const colorFor = (classId: number | null) =>
    CLASS_COLORS[classId ?? -1] ?? '#64748b';

const DROPPED_REASON_KEYS: Record<string, TranslationKey> = {
    filtered_size: 'segmentationReview.droppedReason.filtered_size',
    filtered_area_ratio: 'segmentationReview.droppedReason.filtered_area_ratio',
    filtered_aspect_ratio:
        'segmentationReview.droppedReason.filtered_aspect_ratio',
    sam_failed: 'segmentationReview.droppedReason.sam_failed',
    no_mask: 'segmentationReview.droppedReason.no_mask',
    invalid_mask: 'segmentationReview.droppedReason.invalid_mask',
    resegment_failed: 'segmentationReview.droppedReason.resegment_failed',
};

const ATTENTION_KEYS: Record<Attention, TranslationKey> = {
    dropped: 'segmentationReview.attention.dropped',
    no_components: 'segmentationReview.attention.noComponents',
    low_score: 'segmentationReview.attention.lowScore',
};

const prettyClass = (name: string | null | undefined) =>
    name ? name.replace(/_/g, ' ') : '—';

const snapRotation = (value: number) =>
    (((Math.round(value / 90) * 90) % 360) + 360) % 360;

function displaySize(w: number, h: number, rot: number) {
    return rot % 180 === 0 ? { w, h } : { w: h, h: w };
}

// Rotation is applied to the whole image+outlines group. Clockwise, like the CSS rotate() the other
// pages use on this sheet's preview.
function rotationTransform(
    w: number,
    h: number,
    rot: number,
): string | undefined {
    switch (rot) {
        case 90:
            return `translate(${h} 0) rotate(90)`;
        case 180:
            return `translate(${w} ${h}) rotate(180)`;
        case 270:
            return `translate(0 ${w}) rotate(270)`;
        default:
            return undefined;
    }
}

function toDisplay(
    x: number,
    y: number,
    w: number,
    h: number,
    rot: number,
): [number, number] {
    switch (rot) {
        case 90:
            return [h - y, x];
        case 180:
            return [w - x, h - y];
        case 270:
            return [y, w - x];
        default:
            return [x, y];
    }
}

function boxView(bbox: number[], w: number, h: number, rot: number): ViewBox {
    const corners = [
        toDisplay(bbox[0], bbox[1], w, h, rot),
        toDisplay(bbox[2], bbox[3], w, h, rot),
    ];
    const size = displaySize(w, h, rot);
    const minX = Math.min(corners[0][0], corners[1][0]);
    const maxX = Math.max(corners[0][0], corners[1][0]);
    const minY = Math.min(corners[0][1], corners[1][1]);
    const maxY = Math.max(corners[0][1], corners[1][1]);
    const pad = Math.max(maxX - minX, maxY - minY, size.w / 30) * 0.35;
    return {
        x: minX - pad,
        y: minY - pad,
        w: maxX - minX + pad * 2,
        h: maxY - minY + pad * 2,
    };
}

const TAG_COLORS = {
    info: { background: '#dbeafe', color: '#1d4ed8', border: '#bfdbfe' },
    danger: { background: '#fee2e2', color: '#991b1b', border: '#fecaca' },
    warning: { background: '#fff7ed', color: '#9a3412', border: '#ffedd5' },
    success: { background: '#dcfce7', color: '#166534', border: '#bbf7d0' },
    neutral: { background: '#f1f5f9', color: '#475569', border: '#e2e8f0' },
};

const scoreText = (value: number | null) =>
    value === null ? '—' : value.toFixed(2);
const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

const SheetName = styled.span`
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
`;

const Tag = styled.span<{ $tone: keyof typeof TAG_COLORS }>`
    display: inline-block;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    font-size: 0.7rem;
    font-weight: 700;
    white-space: nowrap;
    color: ${(p) => TAG_COLORS[p.$tone].color};
    background: ${(p) => TAG_COLORS[p.$tone].background};
    border: 1px solid ${(p) => TAG_COLORS[p.$tone].border};
`;

const ChipRow = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
`;

const Layout = styled.div`
    display: grid;
    grid-template-columns: minmax(0, 1fr) 22rem;
    gap: 1.25rem;
    align-items: start;

    @media (max-width: 1100px) {
        grid-template-columns: minmax(0, 1fr);
    }
`;

const StageCard = styled(GlassCard)`
    padding: 0.75rem;
    position: relative;
`;

const Stage = styled.div`
    position: relative;
    height: 72vh;
    min-height: 26rem;
    border-radius: 1rem;
    overflow: hidden;
    background: #0f172a;
`;

const StageSvg = styled.svg`
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
    cursor: grab;
    user-select: none;

    &:active {
        cursor: grabbing;
    }
`;

const StageOverlayMessage = styled.div`
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2rem;
    text-align: center;
    color: #f8fafc;
    background: rgba(15, 23, 42, 0.78);
    z-index: 2;
`;

const TextButton = styled.button`
    height: 2.2rem;
    padding: 0 0.8rem;
    border-radius: 0.5rem;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    color: ${(p) => p.theme.text};
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.mutedText}40;

    &:hover {
        background: ${(p) => p.theme.background};
        border-color: ${(p) => p.theme.accent};
    }

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
`;

const DeletedRow = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.35rem 0.6rem;
    font-size: 0.85rem;
    color: ${(p) => p.theme.mutedText};
`;

const NumberInput = styled.input`
    width: 6rem;
    height: 2.2rem;
    padding: 0 0.5rem;
    border-radius: 0.5rem;
    font: inherit;
    color: ${(p) => p.theme.text};
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.mutedText}40;
`;

const Select = styled.select`
    max-width: 100%;
    height: 2.2rem;
    padding: 0 0.5rem;
    border-radius: 0.5rem;
    font: inherit;
    color: ${(p) => p.theme.text};
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.mutedText}40;
`;

const Toolbar = styled.div`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0 0 0.6rem;
`;

const ToolbarLabel = styled.label`
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: ${(p) => p.theme.text};
    font-size: 0.9rem;
    margin-right: auto;
`;

const Side = styled(GlassCard)`
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    max-height: calc(72vh + 3.6rem);
    overflow-y: auto;

    @media (max-width: 1100px) {
        max-height: none;
    }
`;

const SideHeading = styled.h2`
    margin: 0 0 0.4rem;
    font-size: 0.95rem;
    color: ${(p) => p.theme.text};
`;

const ClassToggle = styled.button<{ $on: boolean; $color: string }>`
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
    color: ${(p) => p.theme.text};
    background: ${(p) => (p.$on ? p.theme.background : 'transparent')};
    border: 1px solid ${(p) => p.$color};
    opacity: ${(p) => (p.$on ? 1 : 0.5)};
`;

const Swatch = styled.span<{ $color: string }>`
    width: 0.7rem;
    height: 0.7rem;
    border-radius: 50%;
    background: ${(p) => p.$color};
    flex: 0 0 auto;
`;

const RowList = styled.div<{ $max?: string }>`
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    max-height: ${(p) => p.$max ?? '42vh'};
    overflow-y: auto;
`;

const Row = styled.button<{ $active: boolean }>`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    text-align: left;
    padding: 0.45rem 0.6rem;
    border-radius: 0.6rem;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    color: ${(p) => p.theme.text};
    background: ${(p) => (p.$active ? p.theme.background : 'transparent')};
    border: 1px solid ${(p) => (p.$active ? p.theme.accent : 'transparent')};

    &:hover {
        background: ${(p) => p.theme.background};
    }
`;

const RowMain = styled.span`
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
`;

const RowSub = styled.span`
    color: ${(p) => p.theme.mutedText};
    font-size: 0.78rem;
`;

const Notice = styled.p`
    margin: 0 0 1rem;
    padding: 0.6rem 0.9rem;
    border-radius: 0.75rem;
    font-size: 0.9rem;
    color: ${(p) => p.theme.text};
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.background};
`;

function polygonPoints(polygon: number[][]): string {
    return polygon.map(([x, y]) => `${x},${y}`).join(' ');
}

export default function SegmentationReview() {
    const { t } = useTranslation();
    const { jobId, jobName, canEdit } = usePage<PageProps>().props;

    const [sheets, setSheets] = useState<SheetsPayload | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [chosenId, setChosenId] = useState<number | null>(null);
    const [detail, setDetail] = useState<SheetDetail | null>(null);
    // Result of loading the image in the browser, keyed by URL so a stale result is never reused.
    const [probe, setProbe] = useState<{
        url: string;
        result: 'ok' | 'mismatch' | 'error';
    } | null>(null);
    const [selectedComponent, setSelectedComponent] = useState<number | null>(
        null,
    );
    const [hiddenClasses, setHiddenClasses] = useState<Set<number>>(new Set());
    const [showOutlines, setShowOutlines] = useState(true);
    const [viewState, setViewState] = useState<{
        imageId: number | null;
        box: ViewBox | null;
    }>({
        imageId: null,
        box: null,
    });
    const svgRef = useRef<SVGSVGElement | null>(null);
    const frameRef = useRef<SVGGElement | null>(null);
    const dragRef = useRef<{ x: number; y: number } | null>(null);
    const movedRef = useRef(false);
    const vertexDragRef = useRef<number | null>(null);
    const boxDragRef = useRef<BoxDrag | null>(null);
    const rubberRef = useRef<Point | null>(null);
    const newBoxCounter = useRef(1);

    // Editing state. `draft` is the outline being edited or drawn, in frame pixels.
    const [mode, setMode] = useState<Mode>('view');
    const [draft, setDraft] = useState<Point[]>([]);
    const [scalePoints, setScalePoints] = useState<Point[]>([]);
    const [rulerCm, setRulerCm] = useState('');
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const [stagePx, setStagePx] = useState<{ w: number; h: number } | null>(
        null,
    );
    // Box corrections being made (boxes mode): the changed or added boxes, the selected one, and the
    // rubber band while a new box is dragged out.
    const [boxes, setBoxes] = useState<BoxDraft[]>([]);
    const [selectedBox, setSelectedBox] = useState<string | null>(null);
    const [addingBox, setAddingBox] = useState(false);
    const [newBoxClass, setNewBoxClass] = useState(0);
    const [rubber, setRubber] = useState<[Point, Point] | null>(null);

    // Sheet list. The first (most-in-need-of-a-look) sheet is selected unless the user picked one.
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            const res = await fetch(
                `/api/segmentation-review/${encodeURIComponent(jobId)}`,
                {
                    headers: { Accept: 'application/json' },
                },
            );
            if (cancelled) return;
            if (!res.ok) {
                setLoadError(true);
                return;
            }
            setSheets((await res.json()) as SheetsPayload);
        })();
        return () => {
            cancelled = true;
        };
    }, [jobId]);

    const selectedId = chosenId ?? sheets?.sheets[0]?.image_id ?? null;

    // Sheet detail (polygons) for the selected sheet.
    useEffect(() => {
        if (selectedId === null) return;
        let cancelled = false;
        void (async () => {
            const res = await fetch(
                `/api/segmentation-review/${encodeURIComponent(jobId)}/images/${selectedId}`,
                { headers: { Accept: 'application/json' } },
            );
            if (cancelled) return;
            if (!res.ok) {
                setLoadError(true);
                return;
            }
            setDetail((await res.json()) as SheetDetail);
            setSelectedComponent(null);
        })();
        return () => {
            cancelled = true;
        };
    }, [jobId, selectedId]);

    // A re-segmentation takes minutes and reports to the server, not to this page: look again until
    // no sheet is still running.
    const anyRunning =
        sheets?.sheets.some((s) => s.review_status === 'resegmenting') ?? false;
    useEffect(() => {
        if (!anyRunning) return;
        const base = `/api/segmentation-review/${encodeURIComponent(jobId)}`;
        const headers = { Accept: 'application/json' };
        const timer = window.setInterval(() => {
            void (async () => {
                const list = await fetch(base, { headers }).catch(() => null);
                if (list?.ok) setSheets((await list.json()) as SheetsPayload);
                if (selectedId === null) return;
                const one = await fetch(`${base}/images/${selectedId}`, {
                    headers,
                }).catch(() => null);
                if (one?.ok) setDetail((await one.json()) as SheetDetail);
            })();
        }, 5000);
        return () => window.clearInterval(timer);
    }, [anyRunning, jobId, selectedId]);

    // Keep showing the previous sheet while the next one loads, so the layout does not collapse.
    const current = detail;
    const stale = detail !== null && detail.image_id !== selectedId;
    const frameW = current?.analysis_width ?? null;
    const frameH = current?.analysis_height ?? null;
    const rotation = snapRotation(current?.rotation ?? 0);
    const imageUrl = current?.image_url ?? null;

    // The overlay is only drawn when the browser's decoded image has exactly the frame HerbaScan
    // analysed. A mismatch (an orientation difference, a replaced file) would draw outlines in the
    // wrong place, which is worse than drawing none.
    useEffect(() => {
        if (imageUrl === null || frameW === null || frameH === null) return;
        let cancelled = false;
        const img = new Image();
        img.onload = () => {
            if (cancelled) return;
            setProbe({
                url: imageUrl,
                result:
                    img.naturalWidth === frameW && img.naturalHeight === frameH
                        ? 'ok'
                        : 'mismatch',
            });
        };
        img.onerror = () => {
            if (!cancelled) setProbe({ url: imageUrl, result: 'error' });
        };
        img.src = imageUrl;
        return () => {
            cancelled = true;
            img.onload = null;
            img.onerror = null;
        };
    }, [imageUrl, frameW, frameH]);

    const alignment: Alignment =
        current === null || stale
            ? 'loading'
            : frameW === null || frameH === null
              ? 'unknown'
              : probe?.url === imageUrl
                ? probe.result
                : 'loading';

    const size = useMemo(
        () =>
            frameW !== null && frameH !== null
                ? displaySize(frameW, frameH, rotation)
                : null,
        [frameW, frameH, rotation],
    );
    const fullView: ViewBox | null = size
        ? { x: 0, y: 0, w: size.w, h: size.h }
        : null;
    const view =
        current && viewState.imageId === current.image_id && viewState.box
            ? viewState.box
            : fullView;

    const setView = useCallback(
        (next: ViewBox) =>
            setViewState({ imageId: current?.image_id ?? null, box: next }),
        [current?.image_id],
    );

    const zoomAround = useCallback(
        (factor: number, clientX?: number, clientY?: number) => {
            if (!view || !size) return;
            const nextW = Math.min(
                Math.max(view.w * factor, size.w / 40),
                size.w * 1.5,
            );
            const f = nextW / view.w;
            let cx = view.x + view.w / 2;
            let cy = view.y + view.h / 2;
            const svg = svgRef.current;
            const ctm = svg?.getScreenCTM();
            if (svg && ctm && clientX !== undefined && clientY !== undefined) {
                const pt = new DOMPoint(clientX, clientY).matrixTransform(
                    ctm.inverse(),
                );
                cx = pt.x;
                cy = pt.y;
            }
            setView({
                x: cx - (cx - view.x) * f,
                y: cy - (cy - view.y) * f,
                w: nextW,
                h: view.h * f,
            });
        },
        [view, size, setView],
    );

    // React attaches wheel listeners as passive, which cannot stop the page scrolling.
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            zoomAround(
                event.deltaY > 0 ? 1.15 : 1 / 1.15,
                event.clientX,
                event.clientY,
            );
        };
        svg.addEventListener('wheel', onWheel, { passive: false });
        return () => svg.removeEventListener('wheel', onWheel);
    }, [zoomAround, alignment, current?.image_id]);

    // The stage's size on screen, to keep vertex handles a constant size while zooming.
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;
        const observer = new ResizeObserver(([entry]) =>
            setStagePx({
                w: entry.contentRect.width,
                h: entry.contentRect.height,
            }),
        );
        observer.observe(svg);
        return () => observer.disconnect();
    }, [alignment, current?.image_id]);

    const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
        if (mode === 'boxes' && addingBox) {
            const start = toFrame(event.clientX, event.clientY);
            if (start) {
                rubberRef.current = start;
                setRubber([start, start]);
                event.currentTarget.setPointerCapture(event.pointerId);
            }
            return;
        }
        dragRef.current = { x: event.clientX, y: event.clientY };
        movedRef.current = false;
    };
    const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
        if (rubberRef.current) {
            const to = toFrame(event.clientX, event.clientY);
            if (to) setRubber([rubberRef.current, to]);
            return;
        }
        const drag = dragRef.current;
        const rect = svgRef.current?.getBoundingClientRect();
        if (!drag || !rect || !view) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!movedRef.current) {
            if (Math.abs(dx) + Math.abs(dy) <= 3) return;
            movedRef.current = true;
            // Capture only once it is a drag, so a plain click still reaches the outline under it.
            event.currentTarget.setPointerCapture(event.pointerId);
        }
        const scale = Math.min(rect.width / view.w, rect.height / view.h);
        drag.x = event.clientX;
        drag.y = event.clientY;
        setView({ ...view, x: view.x - dx / scale, y: view.y - dy / scale });
    };
    const onPointerCancel = () => {
        dragRef.current = null;
        rubberRef.current = null;
        setRubber(null);
    };
    const onPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
        if (rubberRef.current) {
            const to = toFrame(event.clientX, event.clientY);
            const box = to ? boxFrom(rubberRef.current, to) : null;
            rubberRef.current = null;
            setRubber(null);
            setAddingBox(false);
            if (box && !boxTooSmall(box)) {
                const key = `n${newBoxCounter.current++}`;
                setBoxes((prev) => [
                    ...prev,
                    {
                        key,
                        component_id: null,
                        class_id: newBoxClass,
                        bbox: box,
                    },
                ]);
                setSelectedBox(key);
            }
            return;
        }
        const wasClick = dragRef.current !== null && !movedRef.current;
        dragRef.current = null;
        if (!wasClick) return;
        // A plain click on the stage lays down a point while drawing or measuring a ruler.
        if (mode !== 'draw' && mode !== 'scale') return;
        const point = toFrame(event.clientX, event.clientY);
        if (!point) return;
        if (mode === 'draw') setDraft((points) => [...points, point]);
        else
            setScalePoints((points) =>
                points.length >= 2 ? [point] : [...points, point],
            );
    };

    // Pointer position -> pixels of the analysed frame. The group carries the sheet's rotation, so
    // its own screen matrix undoes zoom, pan and rotation in one step.
    const toFrame = (clientX: number, clientY: number): Point | null => {
        const matrix = frameRef.current?.getScreenCTM();
        if (!matrix || frameW === null || frameH === null) return null;
        const p = new DOMPoint(clientX, clientY).matrixTransform(
            matrix.inverse(),
        );
        return clampPoint([p.x, p.y], frameW, frameH);
    };

    const focusBox = (bbox: number[] | null) => {
        if (!bbox || frameW === null || frameH === null) return;
        setView(boxView(bbox, frameW, frameH, rotation));
    };

    const components = useMemo(
        () =>
            [...(current?.components ?? [])].sort(
                // unknown confidence is treated as the worst
                (a, b) =>
                    (a.segmentation_score ?? -1) -
                        (b.segmentation_score ?? -1) ||
                    a.component_id - b.component_id,
            ),
        [current],
    );
    const classCounts = useMemo(() => {
        const counts = new Map<
            number,
            { name: string | null; count: number }
        >();
        for (const c of current?.components ?? []) {
            if (c.status === 'deleted') continue;
            const id = c.class_id ?? -1;
            counts.set(id, {
                name: c.class_name,
                count: (counts.get(id)?.count ?? 0) + 1,
            });
        }
        return [...counts.entries()].sort((a, b) => a[0] - b[0]);
    }, [current]);
    const visibleComponents = components.filter(
        (c) => c.status !== 'deleted' && !hiddenClasses.has(c.class_id ?? -1),
    );
    const deletedComponents = components.filter((c) => c.status === 'deleted');
    // While an outline is being redrawn the stored one is hidden, so only one shows.
    const hiddenWhileEditing =
        mode === 'edit' || mode === 'draw' ? selectedComponent : null;
    const outlineComponents = visibleComponents.filter(
        (c) => c.component_id !== hiddenWhileEditing,
    );
    const selected =
        components.find((c) => c.component_id === selectedComponent) ?? null;

    const toggleClass = (id: number) =>
        setHiddenClasses((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const scaleText = (sheet: SheetSummary) =>
        sheet.px_per_cm === null
            ? t('segmentationReview.scale.none')
            : t(
                  sheet.px_per_cm_source === 'manual'
                      ? 'segmentationReview.scale.manual'
                      : 'segmentationReview.scale.fromRuler',
                  { value: NUMBER.format(sheet.px_per_cm) },
              );

    const areaText = (c: Component) =>
        c.area_cm2 !== null
            ? t('segmentationReview.areaCm', {
                  value: NUMBER.format(c.area_cm2),
              })
            : c.area_px !== null
              ? t('segmentationReview.areaPx', {
                    value: NUMBER.format(c.area_px),
                })
              : '—';

    // --- changes (owner or admin; the server refuses anyone else) ---------------------------------

    const applyDetail = (next: SheetDetail) => {
        setDetail(next);
        setSheets(
            (prev) =>
                prev && {
                    ...prev,
                    sheets: prev.sheets.map((s) =>
                        s.image_id === next.image_id ? summaryOf(next) : s,
                    ),
                },
        );
    };

    // One request to an edit endpoint; the answer is the refreshed sheet. True when it went through.
    const send = async (
        method: 'POST' | 'PUT' | 'DELETE',
        path: string,
        body?: unknown,
    ): Promise<boolean> => {
        if (!current) return false;
        setBusy(true);
        setActionError(null);
        try {
            const res = await fetch(
                `/api/segmentation-review/${encodeURIComponent(jobId)}/images/${current.image_id}/${path}`,
                {
                    method,
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        'X-XSRF-TOKEN': resolveXsrfCookie(),
                    },
                    body: body === undefined ? undefined : JSON.stringify(body),
                },
            );
            const data = (await res.json().catch(() => null)) as
                | (SheetDetail & { message?: string })
                | null;
            if (!res.ok || data === null || !('components' in data)) {
                setActionError(
                    data?.message ?? t('segmentationReview.edit.failed'),
                );
                return false;
            }
            applyDetail(data);
            return true;
        } catch {
            setActionError(t('segmentationReview.edit.failed'));
            return false;
        } finally {
            setBusy(false);
        }
    };

    const resetMode = () => {
        setMode('view');
        setDraft([]);
        setScalePoints([]);
        setRulerCm('');
        setActionError(null);
        vertexDragRef.current = null;
        setBoxes([]);
        setSelectedBox(null);
        setAddingBox(false);
        setRubber(null);
        rubberRef.current = null;
        boxDragRef.current = null;
    };

    const chooseSheet = (id: number) => {
        resetMode();
        setChosenId(id);
    };

    const acceptSheet = async () => {
        if (!current || !(await send('POST', 'accept'))) return;
        // On to the next sheet nobody has confirmed yet, after this one in the list and wrapping round.
        const list = sheets?.sheets ?? [];
        const at = list.findIndex((s) => s.image_id === current.image_id);
        const next = [...list.slice(at + 1), ...list.slice(0, at)].find(
            (s) => s.review_status === 'pending',
        );
        if (next) chooseSheet(next.image_id);
    };

    const startEdit = (c: Component) => {
        resetMode();
        setDraft(c.polygon.map(([x, y]) => [x, y] as Point));
        setMode('edit');
        focusBox(c.bbox_xyxy);
    };
    const startDraw = () => {
        resetMode();
        setMode('draw');
    };
    const saveDraft = async () => {
        if (!selected || draft.length < MIN_POINTS) return;
        if (
            await send('PUT', `components/${selected.component_id}/polygon`, {
                polygon: draft,
            })
        ) {
            resetMode();
        }
    };

    const rulerScale =
        scalePoints.length === 2
            ? pxPerCmFromRuler(
                  scalePoints[0],
                  scalePoints[1],
                  Number.parseFloat(rulerCm),
              )
            : null;
    const applyScale = async () => {
        if (
            rulerScale !== null &&
            (await send('PUT', 'scale', { px_per_cm: rulerScale }))
        ) {
            resetMode();
        }
    };

    const lowThreshold = sheets?.low_score_threshold ?? 0.93;
    // Pixel size of one screen pixel in stage units, so handles keep their size while zooming.
    const unit =
        view && stagePx && stagePx.w > 0 && stagePx.h > 0
            ? 1 / Math.min(stagePx.w / view.w, stagePx.h / view.h)
            : 1;
    const showOverlay = alignment === 'ok' && showOutlines;
    const transform =
        frameW !== null && frameH !== null
            ? rotationTransform(frameW, frameH, rotation)
            : undefined;

    // --- box corrections ------------------------------------------------------------------------
    // Edits are made on a local draft and saved together; saving stages them on the server, and
    // re-segmenting sends only those boxes to HerbaScan, so untouched components are never re-run.

    // A sheet whose re-segmentation is running cannot be changed.
    const editable = canEdit && current?.review_status !== 'resegmenting';
    const waitingSheets = (sheets?.sheets ?? []).filter(
        (s) =>
            s.review_status === 'needs_resegment' && s.pending_boxes.length > 0,
    );
    const classOptions = sheets?.plant_classes ?? [];

    const draftOf = (c: Component): BoxDraft => ({
        key: `c${c.component_id}`,
        component_id: c.component_id,
        class_id: c.class_id ?? 0,
        bbox: (c.bbox_xyxy ?? [0, 0, 0, 0]) as Box,
    });
    const selectedDraft = boxes.find((b) => b.key === selectedBox) ?? null;
    const selectedPlain = selectedDraft
        ? null
        : (current?.components.find(
              (c) =>
                  `c${c.component_id}` === selectedBox &&
                  c.status !== 'deleted' &&
                  c.bbox_xyxy !== null,
          ) ?? null);
    const selectedGeometry: BoxDraft | null =
        selectedDraft ?? (selectedPlain ? draftOf(selectedPlain) : null);

    const startBoxes = () => {
        resetMode();
        setBoxes(
            (current?.pending_boxes ?? []).map((b) => ({
                key:
                    b.component_id === null
                        ? `n${newBoxCounter.current++}`
                        : `c${b.component_id}`,
                component_id: b.component_id,
                class_id: b.class_id,
                bbox: b.bbox as Box,
            })),
        );
        setMode('boxes');
    };

    const beginBoxDrag = (
        event: ReactPointerEvent<SVGElement>,
        key: string,
        kind: BoxDrag['kind'],
        base: BoxDraft,
    ) => {
        // Grab this box instead of panning the stage.
        event.stopPropagation();
        const from = toFrame(event.clientX, event.clientY);
        if (!from) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setSelectedBox(key);
        boxDragRef.current = {
            key,
            kind,
            from,
            box: base.bbox,
            base,
            moved: false,
        };
    };
    const moveBoxDrag = (event: ReactPointerEvent<SVGElement>) => {
        const drag = boxDragRef.current;
        const to = toFrame(event.clientX, event.clientY);
        if (!drag || !to || frameW === null || frameH === null) return;
        // A plain click only selects; a box changes once the pointer has really moved.
        if (
            !drag.moved &&
            Math.hypot(to[0] - drag.from[0], to[1] - drag.from[1]) < 3 * unit
        ) {
            return;
        }
        drag.moved = true;
        const bbox =
            drag.kind === 'move'
                ? moveBox(
                      drag.box,
                      to[0] - drag.from[0],
                      to[1] - drag.from[1],
                      frameW,
                      frameH,
                  )
                : resizeBox(drag.box, drag.kind, to, frameW, frameH);
        setBoxes((prev) =>
            prev.some((b) => b.key === drag.key)
                ? prev.map((b) => (b.key === drag.key ? { ...b, bbox } : b))
                : [...prev, { ...drag.base, bbox }],
        );
    };
    const endBoxDrag = (event: ReactPointerEvent<SVGElement>) => {
        event.stopPropagation();
        boxDragRef.current = null;
    };

    const changeBoxClass = (classId: number) => {
        if (!selectedGeometry) return;
        setBoxes((prev) =>
            prev.some((b) => b.key === selectedGeometry.key)
                ? prev.map((b) =>
                      b.key === selectedGeometry.key
                          ? { ...b, class_id: classId }
                          : b,
                  )
                : [...prev, { ...selectedGeometry, class_id: classId }],
        );
    };
    const undoBox = () => {
        if (!selectedGeometry) return;
        setBoxes((prev) => prev.filter((b) => b.key !== selectedGeometry.key));
        if (selectedGeometry.component_id === null) setSelectedBox(null);
    };
    const saveBoxes = async () => {
        if (boxes.some((b) => boxTooSmall(b.bbox))) {
            setActionError(
                t('segmentationReview.boxes.tooSmall', { n: MIN_BOX_SIDE }),
            );
            return;
        }
        const body = {
            boxes: boxes.map((b) => ({
                component_id: b.component_id,
                class_id: b.class_id,
                bbox: b.bbox,
            })),
        };
        if (await send('PUT', 'boxes', body)) resetMode();
    };

    // Send these sheets' box changes to HerbaScan in one request. It answers at once; the sheets
    // then show as running until the result is merged (see the polling effect).
    const resegmentSheets = async (ids: number[]) => {
        setBusy(true);
        setActionError(null);
        try {
            const res = await fetch(
                `/api/segmentation-review/${encodeURIComponent(jobId)}/resegment`,
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        'X-XSRF-TOKEN': resolveXsrfCookie(),
                    },
                    body: JSON.stringify({ image_ids: ids }),
                },
            );
            const data = (await res.json().catch(() => null)) as {
                sheets?: SheetSummary[];
                message?: string;
            } | null;
            const updated = data?.sheets;
            if (!res.ok || !updated) {
                setActionError(
                    data?.message ?? t('segmentationReview.edit.failed'),
                );
                return;
            }
            const latest = (id: number | undefined) =>
                updated.find((s) => s.image_id === id);
            setSheets(
                (prev) =>
                    prev && {
                        ...prev,
                        sheets: prev.sheets.map((s) => latest(s.image_id) ?? s),
                    },
            );
            setDetail((prev) => {
                const next = latest(prev?.image_id);
                return prev && next ? { ...prev, ...next } : prev;
            });
        } catch {
            setActionError(t('segmentationReview.edit.failed'));
        } finally {
            setBusy(false);
        }
    };

    const draftKeys = new Set(boxes.map((b) => b.key));
    const dragProps = (key: string, kind: BoxDrag['kind'], base: BoxDraft) => ({
        onPointerDown: (event: ReactPointerEvent<SVGElement>) =>
            beginBoxDrag(event, key, kind, base),
        onPointerMove: moveBoxDrag,
        onPointerUp: endBoxDrag,
        onPointerCancel: endBoxDrag,
        // While a new box is being dragged out, existing ones must not take the pointer.
        pointerEvents: addingBox ? ('none' as const) : undefined,
        style: { cursor: 'move' },
    });
    const rectOf = (bbox: number[]) => ({
        x: bbox[0],
        y: bbox[1],
        width: bbox[2] - bbox[0],
        height: bbox[3] - bbox[1],
    });

    const boxLayer = !showOverlay ? null : mode === 'boxes' ? (
        <>
            {visibleComponents
                .filter(
                    (c) =>
                        c.bbox_xyxy !== null &&
                        !draftKeys.has(`c${c.component_id}`),
                )
                .map((c) => (
                    <rect
                        key={`box-${c.component_id}`}
                        data-testid="box-rect"
                        {...rectOf(c.bbox_xyxy as number[])}
                        fill="transparent"
                        stroke={colorFor(c.class_id)}
                        strokeWidth={
                            `c${c.component_id}` === selectedBox ? 3 : 1.5
                        }
                        vectorEffect="non-scaling-stroke"
                        {...dragProps(`c${c.component_id}`, 'move', draftOf(c))}
                    />
                ))}
            {boxes.map((b) => (
                <rect
                    key={b.key}
                    data-testid="box-draft"
                    {...rectOf(b.bbox)}
                    fill={colorFor(b.class_id)}
                    fillOpacity={0.14}
                    stroke={colorFor(b.class_id)}
                    strokeWidth={3}
                    strokeDasharray="8 5"
                    vectorEffect="non-scaling-stroke"
                    {...dragProps(b.key, 'move', b)}
                />
            ))}
            {selectedGeometry &&
                CORNERS.map(({ corner, x, y }) => (
                    <circle
                        key={corner}
                        data-testid={`box-handle-${corner}`}
                        cx={selectedGeometry.bbox[x]}
                        cy={selectedGeometry.bbox[y]}
                        r={unit * 7}
                        fill="#ffffff"
                        stroke="#0f172a"
                        strokeWidth={2}
                        vectorEffect="non-scaling-stroke"
                        {...dragProps(
                            selectedGeometry.key,
                            corner,
                            selectedGeometry,
                        )}
                    />
                ))}
            {rubber && (
                <rect
                    data-testid="rubber-box"
                    {...rectOf(boxFrom(rubber[0], rubber[1]))}
                    fill="#ffffff"
                    fillOpacity={0.15}
                    stroke="#ffffff"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    vectorEffect="non-scaling-stroke"
                    pointerEvents="none"
                />
            )}
        </>
    ) : (
        // Staged corrections: dashed, in their class colour, until they are re-segmented.
        (current?.pending_boxes ?? []).map((b, i) => (
            <rect
                key={`pending-${i}`}
                data-testid="pending-box"
                {...rectOf(b.bbox)}
                fill="none"
                stroke={colorFor(b.class_id)}
                strokeWidth={3}
                strokeDasharray="8 5"
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
            />
        ))
    );

    const boxesPanel = (
        <div data-testid="sheet-boxes">
            <SideHeading>{t('segmentationReview.boxes.heading')}</SideHeading>
            {current?.review_status === 'resegmenting' && (
                <MutedText data-testid="resegmenting">
                    {t('segmentationReview.boxes.running')}
                </MutedText>
            )}
            {current?.resegment_error &&
                current.review_status !== 'resegmenting' && (
                    <Notice role="alert" data-testid="resegment-error">
                        {t('segmentationReview.boxes.failed', {
                            reason: current.resegment_error,
                        })}
                    </Notice>
                )}
            {current?.review_status === 'needs_resegment' &&
                mode !== 'boxes' && (
                    <MutedText>
                        {t('segmentationReview.boxes.waiting', {
                            n: current.pending_boxes.length,
                        })}
                    </MutedText>
                )}
            {editable && mode === 'view' && (
                <ChipRow>
                    <TextButton
                        type="button"
                        disabled={busy}
                        onClick={startBoxes}
                    >
                        {t('segmentationReview.boxes.edit')}
                    </TextButton>
                    {current?.review_status === 'needs_resegment' &&
                        current.pending_boxes.length > 0 && (
                            <>
                                <TextButton
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                        void resegmentSheets([current.image_id])
                                    }
                                >
                                    {t(
                                        'segmentationReview.boxes.resegmentSheet',
                                    )}
                                </TextButton>
                                {waitingSheets.length > 1 && (
                                    <TextButton
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                            void resegmentSheets(
                                                waitingSheets.map(
                                                    (s) => s.image_id,
                                                ),
                                            )
                                        }
                                    >
                                        {t(
                                            'segmentationReview.boxes.resegmentAll',
                                            { n: waitingSheets.length },
                                        )}
                                    </TextButton>
                                )}
                                <TextButton
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                        void send('PUT', 'boxes', { boxes: [] })
                                    }
                                >
                                    {t('segmentationReview.boxes.discard')}
                                </TextButton>
                            </>
                        )}
                </ChipRow>
            )}
            {editable && mode === 'boxes' && (
                <>
                    <MutedText>{t('segmentationReview.boxes.hint')}</MutedText>
                    <ChipRow>
                        <TextButton
                            type="button"
                            aria-pressed={addingBox}
                            onClick={() => setAddingBox((on) => !on)}
                        >
                            {t('segmentationReview.boxes.add')}
                        </TextButton>
                        <Select
                            aria-label={t(
                                'segmentationReview.boxes.classLabel',
                            )}
                            value={newBoxClass}
                            onChange={(e) =>
                                setNewBoxClass(Number(e.target.value))
                            }
                        >
                            {classOptions.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {prettyClass(c.name)}
                                </option>
                            ))}
                        </Select>
                    </ChipRow>
                    {addingBox && (
                        <MutedText>
                            {t('segmentationReview.boxes.addHint')}
                        </MutedText>
                    )}
                    {selectedGeometry && (
                        <ChipRow data-testid="selected-box">
                            <Select
                                aria-label={t(
                                    'segmentationReview.boxes.classLabel',
                                )}
                                value={selectedGeometry.class_id}
                                onChange={(e) =>
                                    changeBoxClass(Number(e.target.value))
                                }
                            >
                                {classOptions.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {prettyClass(c.name)}
                                    </option>
                                ))}
                            </Select>
                            <TextButton
                                type="button"
                                disabled={!draftKeys.has(selectedGeometry.key)}
                                onClick={undoBox}
                            >
                                {selectedGeometry.component_id === null
                                    ? t('segmentationReview.boxes.removeBox')
                                    : t('segmentationReview.boxes.undoBox')}
                            </TextButton>
                        </ChipRow>
                    )}
                    <ChipRow>
                        <TextButton
                            type="button"
                            disabled={busy}
                            onClick={() => void saveBoxes()}
                        >
                            {t('segmentationReview.boxes.save')}
                        </TextButton>
                        <TextButton type="button" onClick={resetMode}>
                            {t('segmentationReview.boxes.cancel')}
                        </TextButton>
                    </ChipRow>
                </>
            )}
        </div>
    );

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header>
                    <h1>{t('segmentationReview.title')}</h1>
                    <p>
                        {t('segmentationReview.subtitle', {
                            name: sheets?.job_name ?? jobName ?? jobId,
                        })}
                    </p>
                    <TextButton
                        type="button"
                        onClick={() =>
                            router.visit(
                                `/digitisation1?job_id=${encodeURIComponent(jobId)}`,
                            )
                        }
                    >
                        {t('segmentationReview.back')}
                    </TextButton>
                </Header>

                {!canEdit && (
                    <Notice>{t('segmentationReview.viewOnlyNote')}</Notice>
                )}
                {actionError && (
                    <Notice role="alert" data-testid="action-error">
                        {actionError}
                    </Notice>
                )}

                {loadError && (
                    <MutedText role="alert">
                        {t('segmentationReview.notFound')}
                    </MutedText>
                )}
                {!loadError && sheets === null && (
                    <LoadingText>{t('segmentationReview.loading')}</LoadingText>
                )}
                {sheets !== null && sheets.sheets.length === 0 && (
                    <MutedText>{t('segmentationReview.noData')}</MutedText>
                )}
                {sheets !== null && sheets.sheets_without_review_data > 0 && (
                    <MutedText>
                        {t('segmentationReview.sheetsWithoutData', {
                            n: sheets.sheets_without_review_data,
                        })}
                    </MutedText>
                )}

                {sheets !== null && sheets.sheets.length > 0 && (
                    <>
                        {current && (
                            <Layout>
                                <StageCard>
                                    <Toolbar>
                                        <ToolbarLabel>
                                            <input
                                                type="checkbox"
                                                checked={showOutlines}
                                                onChange={(e) =>
                                                    setShowOutlines(
                                                        e.target.checked,
                                                    )
                                                }
                                            />
                                            {t(
                                                'segmentationReview.showOutlines',
                                            )}
                                        </ToolbarLabel>
                                        <ZoomButton
                                            type="button"
                                            aria-label={t(
                                                'segmentationReview.zoomOut',
                                            )}
                                            onClick={() => zoomAround(1.4)}
                                        >
                                            −
                                        </ZoomButton>
                                        <ZoomButton
                                            type="button"
                                            aria-label={t(
                                                'segmentationReview.zoomIn',
                                            )}
                                            onClick={() => zoomAround(1 / 1.4)}
                                        >
                                            +
                                        </ZoomButton>
                                        <TextButton
                                            type="button"
                                            onClick={() =>
                                                fullView && setView(fullView)
                                            }
                                        >
                                            {t('segmentationReview.resetView')}
                                        </TextButton>
                                    </Toolbar>
                                    <Stage>
                                        {alignment === 'loading' && (
                                            <StageOverlayMessage>
                                                {t(
                                                    'segmentationReview.imageLoading',
                                                )}
                                            </StageOverlayMessage>
                                        )}
                                        {alignment === 'error' && (
                                            <StageOverlayMessage role="alert">
                                                {t(
                                                    'segmentationReview.imageError',
                                                )}
                                            </StageOverlayMessage>
                                        )}
                                        {(alignment === 'mismatch' ||
                                            alignment === 'unknown') && (
                                            <StageOverlayMessage
                                                role="alert"
                                                data-testid="alignment-warning"
                                            >
                                                {alignment === 'mismatch'
                                                    ? t(
                                                          'segmentationReview.alignmentWarning',
                                                      )
                                                    : t(
                                                          'segmentationReview.frameUnknown',
                                                      )}
                                            </StageOverlayMessage>
                                        )}
                                        {view &&
                                            frameW !== null &&
                                            frameH !== null &&
                                            alignment !== 'error' && (
                                                <StageSvg
                                                    ref={svgRef}
                                                    role="img"
                                                    aria-label={t(
                                                        'segmentationReview.stageAria',
                                                        {
                                                            name:
                                                                current.filename ??
                                                                `#${current.image_id}`,
                                                        },
                                                    )}
                                                    viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
                                                    onPointerDown={
                                                        onPointerDown
                                                    }
                                                    onPointerMove={
                                                        onPointerMove
                                                    }
                                                    onPointerUp={onPointerUp}
                                                    onPointerCancel={
                                                        onPointerCancel
                                                    }
                                                    style={
                                                        mode === 'draw' ||
                                                        mode === 'scale' ||
                                                        (mode === 'boxes' &&
                                                            addingBox)
                                                            ? {
                                                                  cursor: 'crosshair',
                                                              }
                                                            : undefined
                                                    }
                                                >
                                                    <g
                                                        ref={frameRef}
                                                        transform={transform}
                                                    >
                                                        <image
                                                            href={
                                                                current.image_url
                                                            }
                                                            x={0}
                                                            y={0}
                                                            width={frameW}
                                                            height={frameH}
                                                        />
                                                        {showOverlay &&
                                                            outlineComponents.map(
                                                                (c) => (
                                                                    <polygon
                                                                        key={`halo-${c.component_id}`}
                                                                        points={polygonPoints(
                                                                            c.polygon,
                                                                        )}
                                                                        fill="none"
                                                                        stroke="#ffffff"
                                                                        strokeOpacity={
                                                                            0.8
                                                                        }
                                                                        strokeWidth={
                                                                            c.component_id ===
                                                                            selectedComponent
                                                                                ? 7
                                                                                : 4
                                                                        }
                                                                        vectorEffect="non-scaling-stroke"
                                                                        pointerEvents="none"
                                                                    />
                                                                ),
                                                            )}
                                                        {showOverlay &&
                                                            outlineComponents.map(
                                                                (c) => (
                                                                    <polygon
                                                                        key={
                                                                            c.component_id
                                                                        }
                                                                        data-testid="component-outline"
                                                                        pointerEvents={
                                                                            mode ===
                                                                            'view'
                                                                                ? undefined
                                                                                : 'none'
                                                                        }
                                                                        points={polygonPoints(
                                                                            c.polygon,
                                                                        )}
                                                                        fill={colorFor(
                                                                            c.class_id,
                                                                        )}
                                                                        fillOpacity={
                                                                            c.component_id ===
                                                                            selectedComponent
                                                                                ? 0.4
                                                                                : c.class_id ===
                                                                                    8
                                                                                  ? 0
                                                                                  : 0.16
                                                                        }
                                                                        stroke={colorFor(
                                                                            c.class_id,
                                                                        )}
                                                                        strokeWidth={
                                                                            c.component_id ===
                                                                            selectedComponent
                                                                                ? 4
                                                                                : 2
                                                                        }
                                                                        vectorEffect="non-scaling-stroke"
                                                                        onClick={() => {
                                                                            if (
                                                                                !movedRef.current
                                                                            ) {
                                                                                setSelectedComponent(
                                                                                    c.component_id,
                                                                                );
                                                                            }
                                                                        }}
                                                                    />
                                                                ),
                                                            )}
                                                        {showOverlay &&
                                                            current.dropped.map(
                                                                (d, i) => (
                                                                    <rect
                                                                        key={`dropped-${i}`}
                                                                        data-testid="dropped-outline"
                                                                        x={
                                                                            d
                                                                                .bbox_xyxy[0]
                                                                        }
                                                                        y={
                                                                            d
                                                                                .bbox_xyxy[1]
                                                                        }
                                                                        width={
                                                                            d
                                                                                .bbox_xyxy[2] -
                                                                            d
                                                                                .bbox_xyxy[0]
                                                                        }
                                                                        height={
                                                                            d
                                                                                .bbox_xyxy[3] -
                                                                            d
                                                                                .bbox_xyxy[1]
                                                                        }
                                                                        fill="none"
                                                                        stroke="#f8fafc"
                                                                        strokeWidth={
                                                                            2
                                                                        }
                                                                        strokeDasharray="6 4"
                                                                        vectorEffect="non-scaling-stroke"
                                                                    />
                                                                ),
                                                            )}
                                                        {(mode === 'edit' ||
                                                            mode === 'draw') &&
                                                            draft.length >
                                                                0 && (
                                                                <>
                                                                    {mode ===
                                                                    'edit' ? (
                                                                        <>
                                                                            <polygon
                                                                                data-testid="draft-outline"
                                                                                points={polygonPoints(
                                                                                    draft,
                                                                                )}
                                                                                fill="#ffffff"
                                                                                fillOpacity={
                                                                                    0.18
                                                                                }
                                                                                stroke="#ffffff"
                                                                                strokeWidth={
                                                                                    3
                                                                                }
                                                                                strokeDasharray="8 5"
                                                                                vectorEffect="non-scaling-stroke"
                                                                                pointerEvents="none"
                                                                            />
                                                                            {/* a wide invisible stroke to double-click an edge */}
                                                                            <polygon
                                                                                data-testid="draft-edges"
                                                                                points={polygonPoints(
                                                                                    draft,
                                                                                )}
                                                                                fill="none"
                                                                                stroke="transparent"
                                                                                strokeWidth={
                                                                                    14
                                                                                }
                                                                                vectorEffect="non-scaling-stroke"
                                                                                pointerEvents="stroke"
                                                                                onDoubleClick={(
                                                                                    event,
                                                                                ) => {
                                                                                    const point =
                                                                                        toFrame(
                                                                                            event.clientX,
                                                                                            event.clientY,
                                                                                        );
                                                                                    if (
                                                                                        point
                                                                                    ) {
                                                                                        setDraft(
                                                                                            (
                                                                                                points,
                                                                                            ) =>
                                                                                                insertPoint(
                                                                                                    points,
                                                                                                    point,
                                                                                                ),
                                                                                        );
                                                                                    }
                                                                                }}
                                                                            />
                                                                        </>
                                                                    ) : (
                                                                        <polyline
                                                                            points={polygonPoints(
                                                                                draft,
                                                                            )}
                                                                            fill="none"
                                                                            stroke="#ffffff"
                                                                            strokeWidth={
                                                                                3
                                                                            }
                                                                            vectorEffect="non-scaling-stroke"
                                                                            pointerEvents="none"
                                                                        />
                                                                    )}
                                                                    {draft.map(
                                                                        (
                                                                            point,
                                                                            i,
                                                                        ) => (
                                                                            <circle
                                                                                key={`vertex-${i}`}
                                                                                data-testid="draft-vertex"
                                                                                cx={
                                                                                    point[0]
                                                                                }
                                                                                cy={
                                                                                    point[1]
                                                                                }
                                                                                r={
                                                                                    unit *
                                                                                    (i ===
                                                                                        0 &&
                                                                                    mode ===
                                                                                        'draw'
                                                                                        ? 8
                                                                                        : 6)
                                                                                }
                                                                                fill="#ffffff"
                                                                                stroke="#0f172a"
                                                                                strokeWidth={
                                                                                    2
                                                                                }
                                                                                vectorEffect="non-scaling-stroke"
                                                                                style={
                                                                                    mode ===
                                                                                    'edit'
                                                                                        ? {
                                                                                              cursor: 'move',
                                                                                          }
                                                                                        : undefined
                                                                                }
                                                                                pointerEvents={
                                                                                    mode ===
                                                                                    'edit'
                                                                                        ? undefined
                                                                                        : 'none'
                                                                                }
                                                                                onPointerDown={(
                                                                                    event,
                                                                                ) => {
                                                                                    // Grab this vertex instead of panning the stage.
                                                                                    event.stopPropagation();
                                                                                    event.currentTarget.setPointerCapture(
                                                                                        event.pointerId,
                                                                                    );
                                                                                    vertexDragRef.current =
                                                                                        i;
                                                                                }}
                                                                                onPointerMove={(
                                                                                    event,
                                                                                ) => {
                                                                                    if (
                                                                                        vertexDragRef.current !==
                                                                                        i
                                                                                    )
                                                                                        return;
                                                                                    const next =
                                                                                        toFrame(
                                                                                            event.clientX,
                                                                                            event.clientY,
                                                                                        );
                                                                                    if (
                                                                                        next
                                                                                    ) {
                                                                                        setDraft(
                                                                                            (
                                                                                                points,
                                                                                            ) =>
                                                                                                points.map(
                                                                                                    (
                                                                                                        p,
                                                                                                        j,
                                                                                                    ) =>
                                                                                                        j ===
                                                                                                        i
                                                                                                            ? next
                                                                                                            : p,
                                                                                                ),
                                                                                        );
                                                                                    }
                                                                                }}
                                                                                onPointerUp={(
                                                                                    event,
                                                                                ) => {
                                                                                    event.stopPropagation();
                                                                                    vertexDragRef.current =
                                                                                        null;
                                                                                }}
                                                                                onDoubleClick={(
                                                                                    event,
                                                                                ) => {
                                                                                    event.stopPropagation();
                                                                                    setDraft(
                                                                                        (
                                                                                            points,
                                                                                        ) =>
                                                                                            removePoint(
                                                                                                points,
                                                                                                i,
                                                                                            ),
                                                                                    );
                                                                                }}
                                                                            />
                                                                        ),
                                                                    )}
                                                                </>
                                                            )}
                                                        {mode === 'scale' &&
                                                            scalePoints.length >
                                                                0 && (
                                                                <>
                                                                    {scalePoints.length ===
                                                                        2 && (
                                                                        <line
                                                                            data-testid="ruler-line"
                                                                            x1={
                                                                                scalePoints[0][0]
                                                                            }
                                                                            y1={
                                                                                scalePoints[0][1]
                                                                            }
                                                                            x2={
                                                                                scalePoints[1][0]
                                                                            }
                                                                            y2={
                                                                                scalePoints[1][1]
                                                                            }
                                                                            stroke="#facc15"
                                                                            strokeWidth={
                                                                                3
                                                                            }
                                                                            vectorEffect="non-scaling-stroke"
                                                                            pointerEvents="none"
                                                                        />
                                                                    )}
                                                                    {scalePoints.map(
                                                                        (
                                                                            point,
                                                                            i,
                                                                        ) => (
                                                                            <circle
                                                                                key={`ruler-${i}`}
                                                                                cx={
                                                                                    point[0]
                                                                                }
                                                                                cy={
                                                                                    point[1]
                                                                                }
                                                                                r={
                                                                                    unit *
                                                                                    6
                                                                                }
                                                                                fill="#facc15"
                                                                                stroke="#0f172a"
                                                                                strokeWidth={
                                                                                    2
                                                                                }
                                                                                vectorEffect="non-scaling-stroke"
                                                                                pointerEvents="none"
                                                                            />
                                                                        ),
                                                                    )}
                                                                </>
                                                            )}
                                                        {boxLayer}
                                                    </g>
                                                </StageSvg>
                                            )}
                                    </Stage>
                                </StageCard>

                                <Side>
                                    <div>
                                        <SideHeading>
                                            {t(
                                                'segmentationReview.sheetsHeading',
                                            )}{' '}
                                            ({sheets.sheets.length})
                                        </SideHeading>
                                        <RowList
                                            $max="13rem"
                                            role="list"
                                            aria-label={t(
                                                'segmentationReview.sheetsHeading',
                                            )}
                                        >
                                            {sheets.sheets.map((sheet) => (
                                                <Row
                                                    key={sheet.image_id}
                                                    type="button"
                                                    role="listitem"
                                                    $active={
                                                        sheet.image_id ===
                                                        selectedId
                                                    }
                                                    aria-current={
                                                        sheet.image_id ===
                                                        selectedId
                                                    }
                                                    onClick={() =>
                                                        chooseSheet(
                                                            sheet.image_id,
                                                        )
                                                    }
                                                >
                                                    <RowMain>
                                                        <SheetName
                                                            title={
                                                                sheet.filename ??
                                                                ''
                                                            }
                                                        >
                                                            {sheet.filename ??
                                                                `#${sheet.image_id}`}
                                                        </SheetName>
                                                        <RowSub>
                                                            {t(
                                                                'segmentationReview.components',
                                                                {
                                                                    n: sheet.component_count,
                                                                },
                                                            )}
                                                            {' · '}
                                                            {t(
                                                                'segmentationReview.minScore',
                                                                {
                                                                    score: scoreText(
                                                                        sheet.min_segmentation_score,
                                                                    ),
                                                                },
                                                            )}
                                                        </RowSub>
                                                        <ChipRow>
                                                            {sheet.review_status ===
                                                                'pending' && (
                                                                <Tag $tone="info">
                                                                    {t(
                                                                        'segmentationReview.statusUnreviewed',
                                                                    )}
                                                                </Tag>
                                                            )}
                                                            {sheet.review_status ===
                                                                'confirmed' && (
                                                                <Tag $tone="success">
                                                                    {t(
                                                                        'segmentationReview.statusConfirmed',
                                                                    )}
                                                                </Tag>
                                                            )}
                                                            {sheet.review_status ===
                                                                'needs_resegment' && (
                                                                <Tag $tone="warning">
                                                                    {t(
                                                                        'segmentationReview.statusNeedsResegment',
                                                                    )}
                                                                </Tag>
                                                            )}
                                                            {sheet.review_status ===
                                                                'resegmenting' && (
                                                                <Tag $tone="info">
                                                                    {t(
                                                                        'segmentationReview.statusResegmenting',
                                                                    )}
                                                                </Tag>
                                                            )}
                                                            {sheet.attention.map(
                                                                (reason) => (
                                                                    <Tag
                                                                        key={
                                                                            reason
                                                                        }
                                                                        $tone={
                                                                            reason ===
                                                                            'low_score'
                                                                                ? 'warning'
                                                                                : 'danger'
                                                                        }
                                                                    >
                                                                        {t(
                                                                            ATTENTION_KEYS[
                                                                                reason
                                                                            ],
                                                                        )}
                                                                        {reason ===
                                                                        'dropped'
                                                                            ? ` (${sheet.dropped_count})`
                                                                            : ''}
                                                                    </Tag>
                                                                ),
                                                            )}
                                                        </ChipRow>
                                                    </RowMain>
                                                </Row>
                                            ))}
                                        </RowList>
                                    </div>

                                    <div data-testid="sheet-review">
                                        <SideHeading>
                                            {t(
                                                'segmentationReview.review.heading',
                                            )}
                                        </SideHeading>
                                        <MutedText>
                                            {current.review_status ===
                                            'confirmed'
                                                ? t(
                                                      'segmentationReview.review.confirmedBy',
                                                      {
                                                          name:
                                                              current.reviewed_by ??
                                                              '—',
                                                          when: current.reviewed_at
                                                              ? new Date(
                                                                    current.reviewed_at,
                                                                ).toLocaleString()
                                                              : '—',
                                                      },
                                                  )
                                                : t(
                                                      'segmentationReview.review.notYet',
                                                  )}
                                        </MutedText>
                                        {editable && (
                                            <ChipRow>
                                                {current.review_status ===
                                                'confirmed' ? (
                                                    <TextButton
                                                        type="button"
                                                        disabled={
                                                            busy ||
                                                            mode !== 'view'
                                                        }
                                                        onClick={() =>
                                                            void send(
                                                                'POST',
                                                                'reopen',
                                                            )
                                                        }
                                                    >
                                                        {t(
                                                            'segmentationReview.review.reopen',
                                                        )}
                                                    </TextButton>
                                                ) : (
                                                    <TextButton
                                                        type="button"
                                                        disabled={
                                                            busy ||
                                                            mode !== 'view' ||
                                                            current.review_status ===
                                                                'needs_resegment'
                                                        }
                                                        title={
                                                            current.review_status ===
                                                            'needs_resegment'
                                                                ? t(
                                                                      'segmentationReview.boxes.lockedNote',
                                                                  )
                                                                : undefined
                                                        }
                                                        onClick={() =>
                                                            void acceptSheet()
                                                        }
                                                    >
                                                        {t(
                                                            'segmentationReview.review.accept',
                                                        )}
                                                    </TextButton>
                                                )}
                                            </ChipRow>
                                        )}
                                    </div>

                                    <div data-testid="sheet-scale">
                                        <SideHeading>
                                            {t(
                                                'segmentationReview.scale.heading',
                                            )}
                                        </SideHeading>
                                        <MutedText>
                                            {scaleText(current)}
                                        </MutedText>
                                        {editable && mode === 'view' && (
                                            <ChipRow>
                                                <TextButton
                                                    type="button"
                                                    disabled={busy}
                                                    onClick={() => {
                                                        resetMode();
                                                        setMode('scale');
                                                    }}
                                                >
                                                    {t(
                                                        'segmentationReview.scale.set',
                                                    )}
                                                </TextButton>
                                                {current.px_per_cm_source ===
                                                    'manual' && (
                                                    <TextButton
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            void send(
                                                                'DELETE',
                                                                'scale',
                                                            )
                                                        }
                                                    >
                                                        {current.px_per_cm_detected !==
                                                        null
                                                            ? t(
                                                                  'segmentationReview.scale.useRuler',
                                                              )
                                                            : t(
                                                                  'segmentationReview.scale.clear',
                                                              )}
                                                    </TextButton>
                                                )}
                                            </ChipRow>
                                        )}
                                        {editable && mode === 'scale' && (
                                            <div>
                                                <MutedText>
                                                    {scalePoints.length < 2
                                                        ? t(
                                                              'segmentationReview.scale.pickPoints',
                                                          )
                                                        : t(
                                                              'segmentationReview.scale.enterLength',
                                                          )}
                                                </MutedText>
                                                <ToolbarLabel>
                                                    {t(
                                                        'segmentationReview.scale.lengthLabel',
                                                    )}
                                                    <NumberInput
                                                        type="number"
                                                        min="0"
                                                        step="any"
                                                        value={rulerCm}
                                                        onChange={(e) =>
                                                            setRulerCm(
                                                                e.target.value,
                                                            )
                                                        }
                                                    />
                                                </ToolbarLabel>
                                                {rulerScale !== null && (
                                                    <MutedText>
                                                        {t(
                                                            'segmentationReview.scale.result',
                                                            {
                                                                value: NUMBER.format(
                                                                    rulerScale,
                                                                ),
                                                            },
                                                        )}
                                                    </MutedText>
                                                )}
                                                <ChipRow>
                                                    <TextButton
                                                        type="button"
                                                        disabled={
                                                            busy ||
                                                            rulerScale === null
                                                        }
                                                        onClick={() =>
                                                            void applyScale()
                                                        }
                                                    >
                                                        {t(
                                                            'segmentationReview.scale.apply',
                                                        )}
                                                    </TextButton>
                                                    <TextButton
                                                        type="button"
                                                        onClick={resetMode}
                                                    >
                                                        {t(
                                                            'segmentationReview.edit.cancel',
                                                        )}
                                                    </TextButton>
                                                </ChipRow>
                                            </div>
                                        )}
                                    </div>

                                    {boxesPanel}
                                    {selected && (
                                        <div data-testid="selected-component">
                                            <SideHeading>
                                                {t(
                                                    'segmentationReview.selected.heading',
                                                )}
                                            </SideHeading>
                                            <ChipRow>
                                                <span>
                                                    {prettyClass(
                                                        selected.class_name,
                                                    )}{' '}
                                                    · {areaText(selected)}
                                                </span>
                                                <Tag
                                                    $tone={
                                                        STATUS_TONES[
                                                            selected.status
                                                        ]
                                                    }
                                                >
                                                    {t(
                                                        STATUS_KEYS[
                                                            selected.status
                                                        ],
                                                    )}
                                                </Tag>
                                            </ChipRow>
                                            {editable &&
                                                mode === 'view' &&
                                                selected.status !==
                                                    'deleted' && (
                                                    <ChipRow>
                                                        <TextButton
                                                            type="button"
                                                            disabled={busy}
                                                            onClick={() =>
                                                                startEdit(
                                                                    selected,
                                                                )
                                                            }
                                                        >
                                                            {t(
                                                                'segmentationReview.edit.outline',
                                                            )}
                                                        </TextButton>
                                                        <TextButton
                                                            type="button"
                                                            disabled={busy}
                                                            onClick={startDraw}
                                                        >
                                                            {t(
                                                                'segmentationReview.edit.redraw',
                                                            )}
                                                        </TextButton>
                                                        <TextButton
                                                            type="button"
                                                            disabled={busy}
                                                            onClick={() =>
                                                                void send(
                                                                    'DELETE',
                                                                    `components/${selected.component_id}`,
                                                                )
                                                            }
                                                        >
                                                            {t(
                                                                'segmentationReview.edit.delete',
                                                            )}
                                                        </TextButton>
                                                    </ChipRow>
                                                )}
                                            {editable && mode === 'edit' && (
                                                <>
                                                    <MutedText>
                                                        {t(
                                                            'segmentationReview.edit.hint',
                                                        )}
                                                    </MutedText>
                                                    <ChipRow>
                                                        <TextButton
                                                            type="button"
                                                            disabled={
                                                                busy ||
                                                                draft.length <
                                                                    MIN_POINTS
                                                            }
                                                            onClick={() =>
                                                                void saveDraft()
                                                            }
                                                        >
                                                            {t(
                                                                'segmentationReview.edit.save',
                                                            )}
                                                        </TextButton>
                                                        <TextButton
                                                            type="button"
                                                            onClick={resetMode}
                                                        >
                                                            {t(
                                                                'segmentationReview.edit.cancel',
                                                            )}
                                                        </TextButton>
                                                    </ChipRow>
                                                </>
                                            )}
                                            {editable && mode === 'draw' && (
                                                <>
                                                    <MutedText>
                                                        {t(
                                                            'segmentationReview.edit.drawHint',
                                                            { n: draft.length },
                                                        )}
                                                    </MutedText>
                                                    <ChipRow>
                                                        <TextButton
                                                            type="button"
                                                            disabled={
                                                                draft.length <
                                                                MIN_POINTS
                                                            }
                                                            onClick={() =>
                                                                setMode('edit')
                                                            }
                                                        >
                                                            {t(
                                                                'segmentationReview.edit.finish',
                                                            )}
                                                        </TextButton>
                                                        <TextButton
                                                            type="button"
                                                            disabled={
                                                                draft.length ===
                                                                0
                                                            }
                                                            onClick={() =>
                                                                setDraft(
                                                                    (points) =>
                                                                        points.slice(
                                                                            0,
                                                                            -1,
                                                                        ),
                                                                )
                                                            }
                                                        >
                                                            {t(
                                                                'segmentationReview.edit.undoPoint',
                                                            )}
                                                        </TextButton>
                                                        <TextButton
                                                            type="button"
                                                            onClick={resetMode}
                                                        >
                                                            {t(
                                                                'segmentationReview.edit.cancel',
                                                            )}
                                                        </TextButton>
                                                    </ChipRow>
                                                </>
                                            )}
                                        </div>
                                    )}

                                    {classCounts.length > 0 && (
                                        <div>
                                            <SideHeading>
                                                {t(
                                                    'segmentationReview.classFilter',
                                                )}
                                            </SideHeading>
                                            <ChipRow>
                                                {classCounts.map(
                                                    ([id, info]) => (
                                                        <ClassToggle
                                                            key={id}
                                                            type="button"
                                                            $on={
                                                                !hiddenClasses.has(
                                                                    id,
                                                                )
                                                            }
                                                            $color={colorFor(
                                                                id === -1
                                                                    ? null
                                                                    : id,
                                                            )}
                                                            aria-pressed={
                                                                !hiddenClasses.has(
                                                                    id,
                                                                )
                                                            }
                                                            onClick={() =>
                                                                toggleClass(id)
                                                            }
                                                        >
                                                            <Swatch
                                                                $color={colorFor(
                                                                    id === -1
                                                                        ? null
                                                                        : id,
                                                                )}
                                                            />
                                                            {prettyClass(
                                                                info.name,
                                                            )}{' '}
                                                            {info.count}
                                                        </ClassToggle>
                                                    ),
                                                )}
                                            </ChipRow>
                                        </div>
                                    )}

                                    <div>
                                        <SideHeading>
                                            {t(
                                                'segmentationReview.componentsHeading',
                                            )}{' '}
                                            ({visibleComponents.length})
                                        </SideHeading>
                                        {visibleComponents.length === 0 ? (
                                            <MutedText>
                                                {t(
                                                    'segmentationReview.noComponents',
                                                )}
                                            </MutedText>
                                        ) : (
                                            <RowList>
                                                {visibleComponents.map((c) => (
                                                    <Row
                                                        key={c.component_id}
                                                        type="button"
                                                        disabled={
                                                            mode !== 'view'
                                                        }
                                                        $active={
                                                            c.component_id ===
                                                            selectedComponent
                                                        }
                                                        onClick={() => {
                                                            setSelectedComponent(
                                                                c.component_id,
                                                            );
                                                            focusBox(
                                                                c.bbox_xyxy,
                                                            );
                                                        }}
                                                    >
                                                        <Swatch
                                                            $color={colorFor(
                                                                c.class_id,
                                                            )}
                                                        />
                                                        <RowMain>
                                                            <span>
                                                                {prettyClass(
                                                                    c.class_name,
                                                                )}
                                                            </span>
                                                            <RowSub>
                                                                {areaText(c)}
                                                            </RowSub>
                                                        </RowMain>
                                                        <RowSub
                                                            style={
                                                                c.segmentation_score !==
                                                                    null &&
                                                                c.segmentation_score <
                                                                    lowThreshold
                                                                    ? {
                                                                          color: '#b45309',
                                                                          fontWeight: 700,
                                                                      }
                                                                    : undefined
                                                            }
                                                        >
                                                            {scoreText(
                                                                c.segmentation_score,
                                                            )}
                                                        </RowSub>
                                                        <Tag
                                                            $tone={
                                                                STATUS_TONES[
                                                                    c.status
                                                                ]
                                                            }
                                                        >
                                                            {t(
                                                                STATUS_KEYS[
                                                                    c.status
                                                                ],
                                                            )}
                                                        </Tag>
                                                    </Row>
                                                ))}
                                            </RowList>
                                        )}
                                    </div>

                                    {deletedComponents.length > 0 && (
                                        <div data-testid="deleted-components">
                                            <SideHeading>
                                                {t(
                                                    'segmentationReview.deleted.heading',
                                                )}{' '}
                                                ({deletedComponents.length})
                                            </SideHeading>
                                            <RowList $max="11rem">
                                                {deletedComponents.map((c) => (
                                                    <DeletedRow
                                                        key={c.component_id}
                                                    >
                                                        <Swatch
                                                            $color={colorFor(
                                                                c.class_id,
                                                            )}
                                                        />
                                                        <RowMain>
                                                            <span>
                                                                {prettyClass(
                                                                    c.class_name,
                                                                )}
                                                            </span>
                                                            <RowSub>
                                                                {areaText(c)}
                                                            </RowSub>
                                                        </RowMain>
                                                        {editable && (
                                                            <TextButton
                                                                type="button"
                                                                disabled={
                                                                    busy ||
                                                                    mode !==
                                                                        'view'
                                                                }
                                                                onClick={() =>
                                                                    void send(
                                                                        'POST',
                                                                        `components/${c.component_id}/restore`,
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'segmentationReview.deleted.restore',
                                                                )}
                                                            </TextButton>
                                                        )}
                                                    </DeletedRow>
                                                ))}
                                            </RowList>
                                        </div>
                                    )}

                                    {current.dropped.length > 0 && (
                                        <div>
                                            <SideHeading>
                                                {t(
                                                    'segmentationReview.droppedHeading',
                                                )}{' '}
                                                ({current.dropped.length})
                                            </SideHeading>
                                            <RowList $max="11rem">
                                                {current.dropped.map((d, i) => (
                                                    <Row
                                                        key={`dropped-${i}`}
                                                        type="button"
                                                        $active={false}
                                                        onClick={() =>
                                                            focusBox(
                                                                d.bbox_xyxy,
                                                            )
                                                        }
                                                    >
                                                        <Swatch
                                                            $color={colorFor(
                                                                d.class_id,
                                                            )}
                                                        />
                                                        <RowMain>
                                                            <span>
                                                                {prettyClass(
                                                                    d.class_name,
                                                                )}
                                                            </span>
                                                            <RowSub>
                                                                {DROPPED_REASON_KEYS[
                                                                    d.reason
                                                                ]
                                                                    ? t(
                                                                          DROPPED_REASON_KEYS[
                                                                              d
                                                                                  .reason
                                                                          ],
                                                                      )
                                                                    : d.reason}
                                                            </RowSub>
                                                        </RowMain>
                                                        <RowSub>
                                                            {scoreText(
                                                                d.detector_score ??
                                                                    null,
                                                            )}
                                                        </RowSub>
                                                    </Row>
                                                ))}
                                            </RowList>
                                        </div>
                                    )}
                                </Side>
                            </Layout>
                        )}
                    </>
                )}
            </MainContent>
        </PageContainer>
    );
}
