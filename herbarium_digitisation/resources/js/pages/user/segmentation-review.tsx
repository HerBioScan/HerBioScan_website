import { router, usePage } from '@inertiajs/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import styled from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import { useTranslation } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';
import {
    GlassCard,
    LoadingText,
    MainContent,
    MutedText,
    PageContainer,
    PageHeader as Header,
    ZoomButton,
} from '@/styles/shared';

// Read-only view of what HerbaScan segmented on each sheet. Polygons are in the pixel frame of the
// analysed image (analysis_width x analysis_height); the image and every outline live in one SVG
// coordinate system, so panning, zooming and any sheet rotation apply to both together.

type PageProps = { jobId: string; jobName: string | null };

type Attention = 'no_components' | 'dropped' | 'low_score';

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
    analysis_width: number | null;
    analysis_height: number | null;
    rotation: number;
};

type SheetsPayload = {
    job_id: string;
    job_name: string | null;
    low_score_threshold: number;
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
    status: string;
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

const Tag = styled.span<{ $tone: 'info' | 'danger' | 'warning' }>`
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
    const { jobId, jobName } = usePage<PageProps>().props;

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
    const dragRef = useRef<{ x: number; y: number } | null>(null);
    const movedRef = useRef(false);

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

    const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
        dragRef.current = { x: event.clientX, y: event.clientY };
        movedRef.current = false;
    };
    const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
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
    const onPointerUp = () => {
        dragRef.current = null;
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
            const id = c.class_id ?? -1;
            counts.set(id, {
                name: c.class_name,
                count: (counts.get(id)?.count ?? 0) + 1,
            });
        }
        return [...counts.entries()].sort((a, b) => a[0] - b[0]);
    }, [current]);
    const visibleComponents = components.filter(
        (c) => !hiddenClasses.has(c.class_id ?? -1),
    );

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

    const lowThreshold = sheets?.low_score_threshold ?? 0.93;
    const showOverlay = alignment === 'ok' && showOutlines;
    const transform =
        frameW !== null && frameH !== null
            ? rotationTransform(frameW, frameH, rotation)
            : undefined;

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

                <Notice>{t('segmentationReview.readOnlyNote')}</Notice>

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
                                                        onPointerUp
                                                    }
                                                >
                                                    <g transform={transform}>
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
                                                            visibleComponents.map(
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
                                                            visibleComponents.map(
                                                                (c) => (
                                                                    <polygon
                                                                        key={
                                                                            c.component_id
                                                                        }
                                                                        data-testid="component-outline"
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
                                                        setChosenId(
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

                                    <div>
                                        <SideHeading>
                                            {t(
                                                'segmentationReview.scale.heading',
                                            )}
                                        </SideHeading>
                                        <MutedText>
                                            {scaleText(current)}
                                        </MutedText>
                                    </div>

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
                                                    </Row>
                                                ))}
                                            </RowList>
                                        )}
                                    </div>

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
