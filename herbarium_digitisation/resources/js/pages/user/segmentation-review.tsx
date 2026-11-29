import { usePage } from '@inertiajs/react';
import {
    ChevronRight,
    CircleHelp,
    Eye,
    EyeOff,
    Lightbulb,
    Minus,
    Plus,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import styled, { keyframes } from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import { BackLink } from '@/components/back-link';
import { LoadingIndicator } from '@/components/loading-indicator';
import { useUnsavedWarning } from '@/hooks/use-unsaved-warning';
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
    simplifyPolygon,
    resizeBox,
} from '@/lib/segmentationGeometry';
import type { Box, Corner, Point } from '@/lib/segmentationGeometry';
import {
    GlassCard,
    MainContent,
    MutedText,
    PageContainer,
    PageHeader as Header,
    ZoomButton,
    selectChevron,
} from '@/styles/shared';

// What HerbaScan segmented on each sheet, and (for the job's owner or an admin) the tools to correct
// it. Polygons are in the pixel frame of the analysed image (analysis_width x analysis_height); the
// image and every outline live in one SVG coordinate system, so panning, zooming and any sheet
// rotation apply to both together. Pointer positions are mapped back into that frame through the
// rotated group's own screen matrix, so edits come out right whatever the sheet's rotation.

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
    resegment_requested_at: string | null;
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

// The list and the first sheet come with the page, so nothing has to be fetched before the image loads.
type PageProps = {
    jobId: string;
    jobName: string | null;
    canEdit: boolean;
    canReopen: boolean;
    // A sheet the Editing page asked to open on; null = start on the first sheet.
    focusImageId: number | null;
    initialSheets: SheetsPayload;
    initialSheet: SheetDetail | null;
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
    resegment_requested_at: d.resegment_requested_at,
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

// What the left view draws: model outlines, detection boxes, both or neither.
type Layers = 'outlines' | 'boxes' | 'both' | 'none';
const LAYER_KEYS: Record<Layers, TranslationKey> = {
    outlines: 'segmentationReview.view.outlines',
    boxes: 'segmentationReview.view.boxes',
    both: 'segmentationReview.view.both',
    none: 'segmentationReview.view.none',
};

// Shortcut list shown over the sheet (the handler itself is in the component).
const SHORTCUTS: [string, TranslationKey][] = [
    ['N', 'segmentationReview.shortcuts.n'],
    ['Enter', 'segmentationReview.shortcuts.enter'],
    ['Esc', 'segmentationReview.shortcuts.esc'],
    ['Delete / Backspace', 'segmentationReview.shortcuts.del'],
    ['Ctrl+Z', 'segmentationReview.shortcuts.undo'],
    ['Ctrl+S', 'segmentationReview.shortcuts.save'],
    ['Tab / Shift+Tab', 'segmentationReview.shortcuts.tab'],
    ['?', 'segmentationReview.shortcuts.help'],
];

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

// The page is one screen: what sits around the sheet (page padding, back link, title, toolbar) is about 18.6rem, so
// the sheet takes the rest and is fully in view without scrolling the page.
const Layout = styled.div`
    --stage-h: calc(100vh - 18.6rem);
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(24rem, 1fr);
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
    height: var(--stage-h);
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

const TextButton = styled.button<{ $primary?: boolean }>`
    height: 2.2rem;
    white-space: nowrap;
    padding: 0 0.8rem;
    border-radius: 0.5rem;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    color: ${(p) => (p.$primary ? '#ffffff' : p.theme.text)};
    background: ${(p) => (p.$primary ? p.theme.accent : p.theme.cardBg)};
    border: 1px solid
        ${(p) => (p.$primary ? p.theme.accent : `${p.theme.mutedText}40`)};
    font-weight: ${(p) => (p.$primary ? 700 : 400)};

    &:hover {
        background: ${(p) =>
            p.$primary ? p.theme.accent : p.theme.background};
        border-color: ${(p) => p.theme.accent};
        filter: ${(p) => (p.$primary ? 'brightness(1.1)' : 'none')};
    }

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
`;

const slide = keyframes`
    from { transform: translateX(-100%); }
    to { transform: translateX(350%); }
`;

// Herbascan reports no percentage while it re-segments, so the bar is indeterminate and the time
// since the request went out is the only honest progress there is.
const ProgressWrap = styled.div`
    flex: 1 1 100%;
    font-size: 0.8rem;
    color: ${(p) => p.theme.mutedText};
`;
const ProgressTrack = styled.div`
    height: 0.35rem;
    margin-top: 0.35rem;
    overflow: hidden;
    border-radius: 999px;
    background: ${(p) => `${p.theme.mutedText}30`};

    > span {
        display: block;
        width: 30%;
        height: 100%;
        border-radius: inherit;
        background: ${(p) => p.theme.accent};
        animation: ${slide} 1.4s ease-in-out infinite;
    }

    @media (prefers-reduced-motion: reduce) {
        > span {
            width: 100%;
            animation: none;
            opacity: 0.5;
        }
    }
`;

function ResegmentProgress({
    since,
    title,
    elapsed,
}: {
    since: string | null;
    title: string;
    elapsed: (time: string) => string;
}) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, []);
    const started = since ? Date.parse(since) : NaN;
    const secs = Number.isNaN(started)
        ? null
        : Math.max(0, Math.floor((now - started) / 1000));
    const time =
        secs === null
            ? ''
            : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    return (
        <ProgressWrap data-testid="resegment-progress">
            <div
                style={{ display: 'flex', justifyContent: 'space-between' }}
                role="status"
            >
                <span>{title}</span>
                {secs !== null && <span>{elapsed(time)}</span>}
            </div>
            <ProgressTrack aria-hidden="true">
                <span />
            </ProgressTrack>
        </ProgressWrap>
    );
}

// The one place that says what to do now. Normally a single line of advice; while an outline or box
// fix is open ($active) it holds that fix's instructions and its Save / Cancel buttons, so nothing
// has to cover the sheet and the buttons are always in the same spot.
const Guide = styled.div<{ $active?: boolean }>`
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    box-sizing: border-box;
    flex: 0 0 auto;
    min-height: 3.6rem;
    margin: 0.6rem 0 0.75rem;
    padding: 0.5rem 0.9rem;
    border-radius: 0.9rem;
    font-size: 0.9rem;
    line-height: 1.35;
    color: ${(p) => p.theme.text};
    background: ${(p) => p.theme.cardBg};
    border: 1px solid
        ${(p) => (p.$active ? p.theme.accent : `${p.theme.mutedText}30`)};
    box-shadow: ${(p) =>
        p.$active ? `0 0 0 3px ${p.theme.accent}26` : 'none'};
`;

const GuideText = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex: 1 1 18rem;
    min-width: 0;

    > svg {
        flex: 0 0 auto;
        color: ${(p) => p.theme.accent};
    }
`;

// Quiet buttons for the view controls, so the review actions are the ones that stand out.
const ToolButton = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    height: 2.2rem;
    padding: 0 0.6rem;
    border-radius: 0.5rem;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    color: ${(p) => p.theme.mutedText};
    background: transparent;
    border: 0;

    &:hover {
        color: ${(p) => p.theme.text};
        background: ${(p) => p.theme.background};
    }

    &[aria-pressed='true'] {
        color: ${(p) => p.theme.accent};
        background: ${(p) => `${p.theme.accent}14`};
    }
`;

const ToolbarCaption = styled.span`
    font-size: 0.8rem;
    color: ${(p) => p.theme.mutedText};
`;

// A tag that is also a shortcut: it jumps to the thing it is warning about.
const AttentionButton = styled.button<{ $tone: keyof typeof TAG_COLORS }>`
    display: inline-flex;
    align-items: center;
    gap: 0.1rem;
    padding: 0.1rem 0.3rem 0.1rem 0.5rem;
    border-radius: 999px;
    font: inherit;
    font-size: 0.7rem;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    color: ${(p) => TAG_COLORS[p.$tone].color};
    background: ${(p) => TAG_COLORS[p.$tone].background};
    border: 1px solid ${(p) => TAG_COLORS[p.$tone].border};

    &:hover:not(:disabled) {
        text-decoration: underline;
    }

    &:disabled {
        cursor: default;
        opacity: 0.6;
    }
`;

// Accepting the sheet ends every review, so it stays at the bottom of the panel, always in reach.
const SideFooter = styled.div`
    position: sticky;
    bottom: -1rem;
    z-index: 3;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: auto -1rem -1rem;
    padding: 0.75rem 1rem 1rem;
    background: ${(p) => p.theme.cardBg};
    border-top: 1px solid ${(p) => p.theme.mutedText}30;
    border-radius: 0 0 1.5rem 1.5rem;
`;

const SelectedCard = styled.div`
    padding: 0.7rem 0.8rem;
    border-radius: 0.8rem;
    background: ${(p) => p.theme.background};
    border: 1px solid ${(p) => p.theme.accent};
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
`;

// The selected component's actions float over the sheet (bottom left, where the stage is usually empty), so the
// panel beside it can be all list.
const SelectedFloat = styled(SelectedCard)`
    position: absolute;
    left: 0.75rem;
    bottom: 0.75rem;
    z-index: 5;
    box-sizing: border-box;
    width: min(24rem, calc(100% - 1.5rem));
    max-height: calc(100% - 1.5rem);
    overflow-y: auto;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
`;

const SelectedTop = styled.div`
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
`;

// What can be done to the selected component, side by side; the destructive one is set apart.
const ActionList = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
`;

const Action = styled.button<{ $danger?: boolean }>`
    padding: 0.4rem 0.75rem;
    border-radius: 0.6rem;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    margin-left: ${(p) => (p.$danger ? 'auto' : '0')};
    color: ${(p) => (p.$danger ? '#b91c1c' : p.theme.text)};
    background: ${(p) => p.theme.cardBg};
    border: 1px solid
        ${(p) => (p.$danger ? '#fecaca' : `${p.theme.mutedText}40`)};

    &:hover:not(:disabled) {
        border-color: ${(p) => (p.$danger ? '#b91c1c' : p.theme.accent)};
    }

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
`;

const SegGroup = styled.div`
    display: inline-flex;
    margin-right: auto;
    border-radius: 0.5rem;
    overflow: hidden;
    border: 1px solid ${(p) => p.theme.mutedText}40;
`;

const Seg = styled.button<{ $on: boolean }>`
    height: 2.2rem;
    padding: 0 0.8rem;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    color: ${(p) => (p.$on ? '#ffffff' : p.theme.text)};
    background: ${(p) => (p.$on ? p.theme.accent : p.theme.cardBg)};
    border: 0;
    border-right: 1px solid ${(p) => p.theme.mutedText}30;

    &:last-child {
        border-right: 0;
    }
`;

// The help overlay: the review steps, then the keyboard shortcuts. It scrolls when the stage is short.
const ShortcutPanel = styled.div`
    position: absolute;
    left: 0.6rem;
    bottom: 0.6rem;
    z-index: 4;
    box-sizing: border-box;
    width: min(26rem, calc(100% - 1.2rem));
    max-height: calc(100% - 1.2rem);
    overflow-y: auto;
    padding: 0.8rem 1rem;
    border-radius: 0.8rem;
    font-size: 0.8rem;
    line-height: 1.4;
    color: #f8fafc;
    background: rgba(15, 23, 42, 0.96);
    border: 1px solid rgba(248, 250, 252, 0.25);

    h3 {
        margin: 0.8rem 0 0;
        font-size: 0.8rem;
        font-weight: 700;
    }

    h3:first-child {
        margin-top: 0;
    }

    ol {
        margin: 0.35rem 0 0;
        padding-left: 1.1rem;
        list-style: decimal;
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
    }

    dl {
        margin: 0.4rem 0;
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
    }

    dl > div {
        display: flex;
        gap: 0.7rem;
    }

    dt {
        flex: 0 0 8.2rem;
        font-weight: 700;
        font-family: ui-monospace, monospace;
    }

    dd {
        margin: 0;
    }

    small {
        opacity: 0.75;
    }
`;

const Meter = styled.div`
    height: 0.35rem;
    border-radius: 999px;
    overflow: hidden;
    background: ${(p) => p.theme.mutedText}30;

    > div {
        height: 100%;
        background: #16a34a;
        transition: width 0.3s;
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
    ${selectChevron}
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
    /* the sheet card is the stage plus its toolbar and padding: match it, so the footer sits level with the card's bottom edge */
    height: calc(var(--stage-h) + 4.6rem);
    min-height: 30rem;
    overflow-y: auto;

    @media (max-width: 1100px) {
        height: auto;
        min-height: 0;
    }
`;

const SideHeading = styled.h2`
    margin: 0 0 0.4rem;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: ${(p) => p.theme.mutedText};
`;

// Sheet picker, review state and tabs stay in view while the panel below them scrolls.
const SideHeader = styled.div`
    position: sticky;
    top: -1rem;
    z-index: 3;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: -1rem -1rem 0;
    padding: 1rem 1rem 0;
    background: ${(p) => p.theme.cardBg};
    border-bottom: 1px solid ${(p) => p.theme.mutedText}30;
`;

const ReviewLine = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
`;

const TabBar = styled.div`
    display: flex;
    gap: 0.25rem;
    margin-top: 0.25rem;
`;

const Tab = styled.button<{ $on: boolean }>`
    flex: 1;
    padding: 0.5rem 0.4rem;
    font: inherit;
    font-size: 0.85rem;
    font-weight: ${(p) => (p.$on ? 700 : 500)};
    cursor: pointer;
    color: ${(p) => (p.$on ? p.theme.text : p.theme.mutedText)};
    background: transparent;
    border: 0;
    border-bottom: 2px solid ${(p) => (p.$on ? p.theme.accent : 'transparent')};

    &:disabled {
        cursor: not-allowed;
        opacity: ${(p) => (p.$on ? 1 : 0.45)};
    }
`;

const Details = styled.details`
    border-top: 1px solid ${(p) => p.theme.mutedText}30;
    padding-top: 0.6rem;

    > summary {
        cursor: pointer;
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: ${(p) => p.theme.mutedText};
    }

    &[open] > summary {
        margin-bottom: 0.5rem;
    }
`;

const SummaryValue = styled.span`
    margin-left: 0.6rem;
    font-weight: 400;
    letter-spacing: 0;
    text-transform: none;
    font-size: 0.8rem;
`;

const Tooltip = styled.div`
    position: absolute;
    z-index: 4;
    width: 11.5rem;
    padding: 0.45rem 0.6rem;
    border-radius: 0.6rem;
    font-size: 0.78rem;
    line-height: 1.35;
    color: #f8fafc;
    background: rgba(15, 23, 42, 0.94);
    border: 1px solid rgba(248, 250, 252, 0.25);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
    pointer-events: none;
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

const Row = styled.button<{ $active: boolean; $hover?: boolean }>`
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
    background: ${(p) =>
        p.$active || p.$hover ? p.theme.background : 'transparent'};
    border: 1px solid ${(p) => (p.$active ? p.theme.accent : 'transparent')};

    &:hover {
        background: ${(p) => p.theme.background};
    }
`;

// A not-segmented detection: the row that shows it, and the button that turns it into a box.
const DroppedItem = styled.div`
    display: flex;
    align-items: center;
    gap: 0.4rem;

    > button:first-child {
        flex: 1 1 0;
        min-width: 0;
    }

    > button:last-child:not(:first-child) {
        flex: none;
        height: 2rem;
        padding: 0 0.6rem;
        font-size: 0.8rem;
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

// Most dots an outline keeps when it is opened for reshaping.
const EDIT_DOTS = 60;

// Cached per polygon array: the page re-renders on every hover move and selection, and rebuilding
// these strings for every outline each time was the lag.
const pointsCache = new WeakMap<number[][], string>();
function polygonPoints(polygon: number[][]): string {
    let points = pointsCache.get(polygon);
    if (points === undefined) {
        points = polygon.map(([x, y]) => `${x},${y}`).join(' ');
        pointsCache.set(polygon, points);
    }
    return points;
}

export default function SegmentationReview() {
    const { t } = useTranslation();
    const {
        jobId,
        jobName,
        canEdit,
        canReopen,
        focusImageId,
        initialSheets,
        initialSheet,
    } = usePage<PageProps>().props;

    const [sheets, setSheets] = useState<SheetsPayload | null>(initialSheets);
    const [loadError, setLoadError] = useState(false);
    const [chosenId, setChosenId] = useState<number | null>(
        focusImageId ?? null,
    );
    const [detail, setDetail] = useState<SheetDetail | null>(initialSheet);
    // Result of loading the image in the browser, keyed by URL so a stale result is never reused.
    const [probe, setProbe] = useState<{
        url: string;
        result: 'ok' | 'mismatch' | 'error';
    } | null>(null);
    const [selectedComponent, setSelectedComponent] = useState<number | null>(
        null,
    );
    const [hiddenClasses, setHiddenClasses] = useState<Set<number>>(new Set());
    const [layers, setLayers] = useState<Layers>('outlines');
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
    const stageRef = useRef<HTMLDivElement | null>(null);
    const vertexDragRef = useRef<number | null>(null);
    const boxDragRef = useRef<BoxDrag | null>(null);
    const rubberRef = useRef<Point | null>(null);
    const newBoxCounter = useRef(1);

    // Editing state. `draft` is the outline being edited or drawn, in frame pixels.
    const [mode, setMode] = useState<Mode>('view');
    // Side panel: which tab, which outline is under the pointer (and where, for the tooltip).
    const [tab, setTab] = useState<'components' | 'sheet'>('components');
    const [hovered, setHovered] = useState<number | null>(null);
    const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
    const [scaleOpen, setScaleOpen] = useState(false);
    const [showKeys, setShowKeys] = useState(false);
    // The component whose class picker is open on the card, and the class chosen in it.
    const [pickFor, setPickFor] = useState<number | null>(null);
    const [pickClass, setPickClass] = useState(0);
    // Where the pointer is while drawing, for the line that follows it.
    const [cursor, setCursor] = useState<Point | null>(null);
    const [droppedOpen, setDroppedOpen] = useState(false);
    const droppedRef = useRef<HTMLDetailsElement | null>(null);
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

    // An outline, box or scale edit that was changed since it was opened and not saved yet.
    const editSnapshot = () =>
        JSON.stringify([draft, boxes, scalePoints, rulerCm]);
    const openedWith = useRef<string | null>(null);
    useEffect(() => {
        openedWith.current = mode === 'view' ? null : editSnapshot();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode]);
    const leaveDialog = useUnsavedWarning(
        () =>
            openedWith.current !== null &&
            editSnapshot() !== openedWith.current,
        t('segmentationReview.leaveWarning'),
    );
    const [newBoxClass, setNewBoxClass] = useState(0);
    const [rubber, setRubber] = useState<[Point, Point] | null>(null);

    // Sheet list. The first (most-in-need-of-a-look) sheet is selected unless the user picked one.
    const sheetsJobId = sheets?.job_id ?? null;
    useEffect(() => {
        if (sheetsJobId === jobId) return;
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
    }, [jobId, sheetsJobId]);

    const selectedId = chosenId ?? sheets?.sheets[0]?.image_id ?? null;

    // Sheet detail (polygons) for the selected sheet.
    const detailId = detail?.image_id ?? null;
    useEffect(() => {
        if (selectedId === null || detailId === selectedId) return;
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
    }, [jobId, selectedId, detailId]);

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
    // The sheet is drawn from a downscaled copy (see SegmentationReviewController::image): the full scan is
    // ~100 megapixels, too heavy for the browser to redraw on every zoom or jump. The SVG stretches it to the
    // full frame, so the outlines are unaffected.
    const imageUrl = current ? `${current.image_url}?w=3072` : null;

    // The overlay is only drawn when the browser's decoded image has the same shape as the frame HerbaScan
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
                    Math.abs(
                        img.naturalWidth / img.naturalHeight - frameW / frameH,
                    ) < 0.005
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
        if (mode === 'boxes' && addingBox && event.button === 0) {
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
        if (mode === 'draw') setCursor(toFrame(event.clientX, event.clientY));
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
        if (!wasClick || event.button !== 0) return;
        // A plain left click on the stage lays down a point while drawing or measuring a ruler.
        if (mode !== 'draw' && mode !== 'scale') return;
        const point = toFrame(event.clientX, event.clientY);
        if (!point) return;
        if (mode === 'draw') {
            // clicking the first dot again closes the outline
            const [fx, fy] = draft[0] ?? [Infinity, Infinity];
            if (
                draft.length >= MIN_POINTS &&
                Math.hypot(point[0] - fx, point[1] - fy) < unit * 12
            ) {
                setMode('edit');
                setCursor(null);
            } else setDraft((points) => [...points, point]);
        } else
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
    const deselect = () => {
        setSelectedComponent(null);
        if (fullView) setView(fullView);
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
    const lit = (id: number) => id === selectedComponent || id === hovered;
    // Select (again = deselect) and hover tooltip, shared by an outline and its box.
    const outlineHandlers = (c: Component) => ({
        onClick: () => {
            if (movedRef.current) return;
            setSelectedComponent(
                c.component_id === selectedComponent ? null : c.component_id,
            );
            setTab('components');
        },
        onPointerEnter: () => setHovered(c.component_id),
        onPointerMove: (event: ReactPointerEvent<SVGElement>) => {
            const rect = stageRef.current?.getBoundingClientRect();
            // dragging pans the sheet: no tooltip then
            if (!rect || event.buttons !== 0) {
                setTip(null);
                return;
            }
            // keep the 11.5rem-wide tooltip inside the stage
            setTip({
                x: Math.max(
                    4,
                    Math.min(event.clientX - rect.left + 14, rect.width - 190),
                ),
                y: Math.max(
                    4,
                    Math.min(event.clientY - rect.top + 14, rect.height - 84),
                ),
            });
        },
        onPointerLeave: () => {
            setHovered(null);
            setTip(null);
        },
    });
    const hoveredComponent =
        mode === 'view' && tip
            ? (outlineComponents.find((c) => c.component_id === hovered) ??
              null)
            : null;
    const sheetList = sheets?.sheets ?? [];
    const reviewedCount = sheetList.filter(
        (x) => x.review_status === 'confirmed',
    ).length;
    // The next sheet nobody has confirmed, after this one and wrapping round (as Accept jumps).
    const nextUnreviewed = (() => {
        const at = sheetList.findIndex((x) => x.image_id === current?.image_id);
        return (
            [
                ...sheetList.slice(at + 1),
                ...sheetList.slice(0, Math.max(at, 0)),
            ].find((x) => x.review_status === 'pending') ?? null
        );
    })();
    // An active edit mode keeps the tab that holds its Save / Cancel controls on screen.
    const activeTab =
        mode === 'scale' || mode === 'boxes'
            ? 'sheet'
            : mode === 'edit' || mode === 'draw'
              ? 'components'
              : tab;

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
        setCursor(null);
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
        // the model's outline has hundreds of dots a few pixels apart: too many to drag by hand
        setDraft(
            simplifyPolygon(
                c.polygon.map(([x, y]) => [x, y] as Point),
                EDIT_DOTS,
            ),
        );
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

    const keyRef = useRef<((event: KeyboardEvent) => void) | null>(null);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => keyRef.current?.(event);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    // Pixel size of one screen pixel in stage units, so handles keep their size while zooming.
    const unit =
        view && stagePx && stagePx.w > 0 && stagePx.h > 0
            ? 1 / Math.min(stagePx.w / view.w, stagePx.h / view.h)
            : 1;
    // An open edit mode never works on a hidden layer.
    const shownLayers = layers === 'none' && mode !== 'view' ? 'both' : layers;
    const showOverlay = alignment === 'ok' && shownLayers !== 'none';
    const showPolygons = shownLayers !== 'boxes';
    const showComponentBoxes =
        shownLayers === 'boxes' || shownLayers === 'both';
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
    // Staged box changes block Accept, so the Re-segment action is surfaced in the top banner.
    const needsResegment =
        canEdit &&
        mode === 'view' &&
        current?.review_status === 'needs_resegment' &&
        (current?.pending_boxes.length ?? 0) > 0;

    // The "Missed detections" tag jumps to the detections that never became a mask.
    const reviewMissed = () => {
        setTab('components');
        setDroppedOpen(true);
        const first = current?.dropped[0];
        if (first) focusBox(first.bbox_xyxy);
        // the list opens at the bottom of the panel: bring it into view once it has rendered open
        requestAnimationFrame(() =>
            droppedRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest',
            }),
        );
    };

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

    // Opens the box editor on the boxes already staged for this sheet; returns them.
    const startBoxes = (): BoxDraft[] => {
        resetMode();
        const staged = (current?.pending_boxes ?? []).map((b) => ({
            key:
                b.component_id === null
                    ? `n${newBoxCounter.current++}`
                    : `c${b.component_id}`,
            component_id: b.component_id,
            class_id: b.class_id,
            bbox: b.bbox as Box,
        }));
        setBoxes(staged);
        setMode('boxes');
        return staged;
    };

    // A detection that never became a mask, taken as a new box to re-segment: opens the box editor
    // with it added, selected and in view, ready to be adjusted and saved. Taking the same one twice
    // reuses the box already staged for it.
    const addDroppedBox = (d: Dropped) => {
        const bbox = d.bbox_xyxy as Box;
        const staged = startBoxes().find(
            (b) =>
                b.component_id === null &&
                b.bbox.every((v, i) => v === bbox[i]),
        );
        const key = staged?.key ?? `n${newBoxCounter.current++}`;
        if (!staged) {
            setBoxes((prev) => [
                ...prev,
                { key, component_id: null, class_id: d.class_id ?? 0, bbox },
            ]);
        }
        setSelectedBox(key);
        focusBox(bbox);
    };

    const beginBoxDrag = (
        event: ReactPointerEvent<SVGElement>,
        key: string,
        kind: BoxDrag['kind'],
        base: BoxDraft,
    ) => {
        // Only the left button edits; the middle one pans the stage even over a box.
        if (event.button !== 0) return;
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

    // Change the selected component's class: stage its own box with the new class (geometry unchanged,
    // or as already staged), keeping the sheet's other staged boxes. The re-segment runs later.
    const stagedFor = (id: number) =>
        current?.pending_boxes.find((b) => b.component_id === id) ?? null;
    const stageClass = async (classId: number | null) => {
        if (!selected || !current) return;
        const others = current.pending_boxes
            .filter((b) => b.component_id !== selected.component_id)
            .map((b) => ({
                component_id: b.component_id,
                class_id: b.class_id,
                bbox: b.bbox,
            }));
        const bbox =
            stagedFor(selected.component_id)?.bbox ?? selected.bbox_xyxy;
        const mine =
            classId === null || !bbox
                ? []
                : [
                      {
                          component_id: selected.component_id,
                          class_id: classId,
                          bbox,
                      },
                  ];
        if (await send('PUT', 'boxes', { boxes: [...others, ...mine] }))
            setPickFor(null);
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
            {mode === 'view' && (
                <MutedText>{t('segmentationReview.boxes.intro')}</MutedText>
            )}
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
                                    $primary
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
                    {selectedGeometry ? (
                        <SelectedCard data-testid="selected-box">
                            <SideHeading>
                                {t('segmentationReview.boxes.selectedHeading')}
                            </SideHeading>
                            <ChipRow>
                                <Swatch
                                    $color={colorFor(selectedGeometry.class_id)}
                                />
                                <strong>
                                    {prettyClass(
                                        classOptions.find(
                                            (c) =>
                                                c.id ===
                                                selectedGeometry.class_id,
                                        )?.name,
                                    )}
                                </strong>
                                {selectedGeometry.component_id === null ? (
                                    <Tag $tone="info">
                                        {t('segmentationReview.boxes.tagNew')}
                                    </Tag>
                                ) : draftKeys.has(selectedGeometry.key) ? (
                                    <Tag $tone="warning">
                                        {t(
                                            'segmentationReview.boxes.tagChanged',
                                        )}
                                    </Tag>
                                ) : null}
                            </ChipRow>
                            <ToolbarLabel>
                                {t('segmentationReview.boxes.changeClassTo')}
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
                            </ToolbarLabel>
                            <div>
                                <TextButton
                                    type="button"
                                    disabled={
                                        !draftKeys.has(selectedGeometry.key)
                                    }
                                    onClick={undoBox}
                                >
                                    {selectedGeometry.component_id === null
                                        ? t(
                                              'segmentationReview.boxes.removeBox',
                                          )
                                        : t('segmentationReview.boxes.undoBox')}
                                </TextButton>
                            </div>
                        </SelectedCard>
                    ) : (
                        <MutedText>
                            {t('segmentationReview.boxes.selectHint')}
                        </MutedText>
                    )}
                    {boxes.length > 0 && (
                        <div style={{ marginTop: '0.75rem' }}>
                            <SideHeading>
                                {t('segmentationReview.boxes.changesHeading', {
                                    n: boxes.length,
                                })}
                            </SideHeading>
                            <RowList $max="none">
                                {boxes.map((b) => (
                                    <Row
                                        key={b.key}
                                        type="button"
                                        $active={b.key === selectedBox}
                                        onClick={() => setSelectedBox(b.key)}
                                    >
                                        <Swatch $color={colorFor(b.class_id)} />
                                        <RowMain>
                                            <span>
                                                {prettyClass(
                                                    classOptions.find(
                                                        (c) =>
                                                            c.id === b.class_id,
                                                    )?.name,
                                                )}
                                            </span>
                                        </RowMain>
                                        <Tag
                                            $tone={
                                                b.component_id === null
                                                    ? 'info'
                                                    : 'warning'
                                            }
                                        >
                                            {b.component_id === null
                                                ? t(
                                                      'segmentationReview.boxes.tagNew',
                                                  )
                                                : t(
                                                      'segmentationReview.boxes.tagChanged',
                                                  )}
                                        </Tag>
                                    </Row>
                                ))}
                            </RowList>
                        </div>
                    )}
                </>
            )}
        </div>
    );

    // Keyboard shortcuts, following CVAT where the action exists here. They never fire while a field
    // has focus, and Tab only when nothing is focused, so ordinary keyboard navigation still works.
    useEffect(() => {
        keyRef.current = (event) => {
            const tag = (event.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA')
                return;
            const key = event.key.toLowerCase();
            const ctrl = event.ctrlKey || event.metaKey;
            const isDelete = key === 'delete' || key === 'backspace';

            if (key === '?' && !ctrl) {
                setShowKeys((on) => !on);
                return;
            }
            if (key === 'escape' && showKeys) {
                setShowKeys(false);
                return;
            }

            if (ctrl && !event.altKey) {
                if (key === 's' && (mode === 'edit' || mode === 'boxes')) {
                    event.preventDefault();
                    if (busy) return;
                    if (mode === 'edit' && draft.length >= MIN_POINTS)
                        void saveDraft();
                    else if (mode === 'boxes') void saveBoxes();
                } else if (key === 'z' && !event.shiftKey) {
                    if (mode === 'draw') {
                        event.preventDefault();
                        setDraft((points) => points.slice(0, -1));
                    } else if (mode === 'boxes') {
                        event.preventDefault();
                        setBoxes((prev) => prev.slice(0, -1));
                    }
                }
                return;
            }
            if (ctrl || event.altKey) return;

            if (mode === 'view') {
                if (key === 'escape') {
                    if (selectedComponent !== null) deselect();
                } else if (key === 'tab') {
                    // next / previous component, like CVAT's Tab
                    if (
                        document.activeElement !== document.body ||
                        visibleComponents.length === 0
                    )
                        return;
                    event.preventDefault();
                    const at = visibleComponents.findIndex(
                        (c) => c.component_id === selectedComponent,
                    );
                    const step = event.shiftKey ? -1 : 1;
                    const next =
                        visibleComponents[
                            at === -1
                                ? step === 1
                                    ? 0
                                    : visibleComponents.length - 1
                                : (at + step + visibleComponents.length) %
                                  visibleComponents.length
                        ];
                    setSelectedComponent(next.component_id);
                    setTab('components');
                    focusBox(next.bbox_xyxy);
                } else if (
                    editable &&
                    !busy &&
                    selected &&
                    selected.status !== 'deleted'
                ) {
                    if (isDelete)
                        void send(
                            'DELETE',
                            `components/${selected.component_id}`,
                        ).then((ok) => {
                            if (ok) deselect();
                        });
                    else if (key === 'n') startDraw();
                }
                return;
            }

            if (mode === 'boxes') {
                if (key === 'escape') {
                    if (addingBox) setAddingBox(false);
                    else resetMode();
                } else if (key === 'n') setAddingBox((on) => !on);
                else if (isDelete && selectedGeometry) {
                    event.preventDefault();
                    // a staged box is dropped; an untouched detection is deleted like in the outline view
                    if (draftKeys.has(selectedGeometry.key)) undoBox();
                    else if (selectedPlain && !busy)
                        void send(
                            'DELETE',
                            `components/${selectedPlain.component_id}`,
                        ).then((ok) => {
                            if (ok) setSelectedBox(null);
                        });
                }
                return;
            }

            if (mode !== 'edit' && mode !== 'draw') return;
            if (key === 'escape') resetMode();
            else if (
                (key === 'enter' || (key === 'n' && mode === 'draw')) &&
                draft.length >= MIN_POINTS
            ) {
                event.preventDefault();
                if (mode === 'edit') {
                    if (!busy) void saveDraft();
                } else setMode('edit');
            } else if (key === 'backspace' && mode === 'draw') {
                event.preventDefault();
                setDraft((points) => points.slice(0, -1));
            }
        };
    });

    // One line on what to do next, from where the sheet is in its review. While an outline or box
    // fix is open the strip shows that fix instead (see below), so this is only the resting advice.
    const guideText = !current
        ? ''
        : !canEdit
          ? t('segmentationReview.nextStep.viewOnly')
          : mode === 'scale'
            ? t(
                  scalePoints.length < 2
                      ? 'segmentationReview.scale.pickPoints'
                      : 'segmentationReview.scale.enterLength',
              )
            : current.review_status === 'resegmenting'
              ? t('segmentationReview.nextStep.running')
              : current.review_status === 'needs_resegment'
                ? t('segmentationReview.nextStep.waiting')
                : current.review_status === 'confirmed'
                  ? nextUnreviewed
                      ? t('segmentationReview.nextStep.confirmed')
                      : t('segmentationReview.progressDone')
                  : selected
                    ? t('segmentationReview.nextStep.selected')
                    : t('segmentationReview.nextStep.check');

    return (
        <PageContainer>
            {leaveDialog}
            <AppSidebar />
            <MainContent>
                <BackLink
                    href={`/digitisation1?job_id=${encodeURIComponent(jobId)}`}
                >
                    {t('segmentationReview.back')}
                </BackLink>
                <Header>
                    <div>
                        <h1>{t('segmentationReview.title')}</h1>
                        <p>
                            {t('segmentationReview.subtitle', {
                                name: sheets?.job_name ?? jobName ?? jobId,
                            })}
                        </p>
                    </div>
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
                    <LoadingIndicator
                        variant="page"
                        label={t('segmentationReview.loading')}
                    />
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
                                        <ToolbarCaption>
                                            {t('segmentationReview.view.label')}
                                        </ToolbarCaption>
                                        <SegGroup
                                            role="radiogroup"
                                            aria-label={t(
                                                'segmentationReview.view.label',
                                            )}
                                        >
                                            {(
                                                Object.keys(
                                                    LAYER_KEYS,
                                                ) as Layers[]
                                            ).map((key) => (
                                                <Seg
                                                    key={key}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={
                                                        layers === key
                                                    }
                                                    $on={layers === key}
                                                    onClick={() =>
                                                        setLayers(key)
                                                    }
                                                >
                                                    {t(LAYER_KEYS[key])}
                                                </Seg>
                                            ))}
                                        </SegGroup>
                                        <ZoomButton
                                            type="button"
                                            aria-label={t(
                                                'segmentationReview.zoomOut',
                                            )}
                                            onClick={() => zoomAround(1.4)}
                                        >
                                            <Minus size={14} />
                                        </ZoomButton>
                                        <ZoomButton
                                            type="button"
                                            aria-label={t(
                                                'segmentationReview.zoomIn',
                                            )}
                                            onClick={() => zoomAround(1 / 1.4)}
                                        >
                                            <Plus size={14} />
                                        </ZoomButton>
                                        <ToolButton
                                            type="button"
                                            onClick={() =>
                                                fullView && setView(fullView)
                                            }
                                        >
                                            {t('segmentationReview.resetView')}
                                        </ToolButton>
                                        {editable && (
                                            <ToolButton
                                                type="button"
                                                aria-pressed={showKeys}
                                                onClick={() =>
                                                    setShowKeys((on) => !on)
                                                }
                                            >
                                                <CircleHelp
                                                    size={15}
                                                    aria-hidden="true"
                                                />
                                                {t(
                                                    'segmentationReview.help.button',
                                                )}
                                            </ToolButton>
                                        )}
                                    </Toolbar>
                                    <Stage ref={stageRef}>
                                        {alignment === 'loading' && (
                                            <StageOverlayMessage>
                                                <LoadingIndicator
                                                    variant="inline"
                                                    label={t(
                                                        'segmentationReview.imageLoading',
                                                    )}
                                                />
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
                                                    onMouseDown={(event) => {
                                                        // the browser's middle-button autoscroll would fight the pan
                                                        if (event.button === 1)
                                                            event.preventDefault();
                                                    }}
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
                                                                imageUrl ?? ''
                                                            }
                                                            x={0}
                                                            y={0}
                                                            width={frameW}
                                                            height={frameH}
                                                        />
                                                        {showOverlay &&
                                                            showPolygons &&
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
                                                                            lit(
                                                                                c.component_id,
                                                                            )
                                                                                ? 7
                                                                                : 4
                                                                        }
                                                                        vectorEffect="non-scaling-stroke"
                                                                        pointerEvents="none"
                                                                    />
                                                                ),
                                                            )}
                                                        {showOverlay &&
                                                            showPolygons &&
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
                                                                                ? c.class_id ===
                                                                                  8
                                                                                    ? 'stroke'
                                                                                    : undefined
                                                                                : 'none'
                                                                        }
                                                                        points={polygonPoints(
                                                                            c.polygon,
                                                                        )}
                                                                        fill={colorFor(
                                                                            c.class_id,
                                                                        )}
                                                                        fillOpacity={
                                                                            lit(
                                                                                c.component_id,
                                                                            )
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
                                                                            lit(
                                                                                c.component_id,
                                                                            )
                                                                                ? 4
                                                                                : 2
                                                                        }
                                                                        vectorEffect="non-scaling-stroke"
                                                                        {...outlineHandlers(
                                                                            c,
                                                                        )}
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
                                                                                fill={
                                                                                    i ===
                                                                                        0 &&
                                                                                    mode ===
                                                                                        'draw' &&
                                                                                    draft.length >=
                                                                                        MIN_POINTS
                                                                                        ? '#22c55e'
                                                                                        : '#ffffff'
                                                                                }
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
                                                                                    // Only the left button drags a dot; the middle one pans.
                                                                                    if (
                                                                                        event.button !==
                                                                                        0
                                                                                    )
                                                                                        return;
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
                                                        {mode === 'draw' &&
                                                            cursor &&
                                                            draft.length >
                                                                0 && (
                                                                <>
                                                                    <line
                                                                        data-testid="draw-preview"
                                                                        x1={
                                                                            draft[
                                                                                draft.length -
                                                                                    1
                                                                            ][0]
                                                                        }
                                                                        y1={
                                                                            draft[
                                                                                draft.length -
                                                                                    1
                                                                            ][1]
                                                                        }
                                                                        x2={
                                                                            cursor[0]
                                                                        }
                                                                        y2={
                                                                            cursor[1]
                                                                        }
                                                                        stroke="#ffffff"
                                                                        strokeWidth={
                                                                            2
                                                                        }
                                                                        strokeDasharray="6 4"
                                                                        vectorEffect="non-scaling-stroke"
                                                                        pointerEvents="none"
                                                                    />
                                                                    {draft.length >=
                                                                        MIN_POINTS && (
                                                                        <line
                                                                            x1={
                                                                                cursor[0]
                                                                            }
                                                                            y1={
                                                                                cursor[1]
                                                                            }
                                                                            x2={
                                                                                draft[0][0]
                                                                            }
                                                                            y2={
                                                                                draft[0][1]
                                                                            }
                                                                            stroke="#ffffff"
                                                                            strokeOpacity={
                                                                                0.5
                                                                            }
                                                                            strokeWidth={
                                                                                1
                                                                            }
                                                                            strokeDasharray="3 4"
                                                                            vectorEffect="non-scaling-stroke"
                                                                            pointerEvents="none"
                                                                        />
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
                                                        {showOverlay &&
                                                            showComponentBoxes &&
                                                            mode !== 'boxes' &&
                                                            outlineComponents.map(
                                                                (c) =>
                                                                    c.bbox_xyxy && (
                                                                        <rect
                                                                            key={`cbox-${c.component_id}`}
                                                                            data-testid="component-box"
                                                                            {...rectOf(
                                                                                c.bbox_xyxy,
                                                                            )}
                                                                            fill="none"
                                                                            stroke={colorFor(
                                                                                c.class_id,
                                                                            )}
                                                                            strokeWidth={
                                                                                lit(
                                                                                    c.component_id,
                                                                                )
                                                                                    ? 4
                                                                                    : 2
                                                                            }
                                                                            vectorEffect="non-scaling-stroke"
                                                                            pointerEvents={
                                                                                mode ===
                                                                                    'view' &&
                                                                                shownLayers ===
                                                                                    'boxes'
                                                                                    ? 'stroke'
                                                                                    : 'none'
                                                                            }
                                                                            {...outlineHandlers(
                                                                                c,
                                                                            )}
                                                                        />
                                                                    ),
                                                            )}
                                                        {boxLayer}
                                                    </g>
                                                </StageSvg>
                                            )}
                                        {showKeys && (
                                            <ShortcutPanel data-testid="shortcuts">
                                                <h3>
                                                    {t(
                                                        'segmentationReview.help.title',
                                                    )}
                                                </h3>
                                                <ol>
                                                    <li>
                                                        {t(
                                                            'segmentationReview.help.step1',
                                                        )}
                                                    </li>
                                                    <li>
                                                        {t(
                                                            'segmentationReview.help.step2',
                                                        )}
                                                    </li>
                                                    <li>
                                                        {t(
                                                            'segmentationReview.help.step3',
                                                        )}
                                                    </li>
                                                </ol>
                                                <h3>
                                                    {t(
                                                        'segmentationReview.shortcuts.title',
                                                    )}
                                                </h3>
                                                <dl>
                                                    {SHORTCUTS.map(
                                                        ([keys, label]) => (
                                                            <div key={keys}>
                                                                <dt>{keys}</dt>
                                                                <dd>
                                                                    {t(label)}
                                                                </dd>
                                                            </div>
                                                        ),
                                                    )}
                                                </dl>
                                                <small>
                                                    {t(
                                                        'segmentationReview.shortcuts.note',
                                                    )}
                                                </small>
                                            </ShortcutPanel>
                                        )}
                                        {hoveredComponent && tip && (
                                            <Tooltip
                                                data-testid="component-tooltip"
                                                role="tooltip"
                                                style={{
                                                    left: tip.x,
                                                    top: tip.y,
                                                }}
                                            >
                                                <strong>
                                                    {prettyClass(
                                                        hoveredComponent.class_name,
                                                    )}
                                                </strong>
                                                <div>
                                                    {areaText(hoveredComponent)}
                                                    {' · '}
                                                    {t(
                                                        'segmentationReview.tooltipScore',
                                                        {
                                                            score: scoreText(
                                                                hoveredComponent.segmentation_score,
                                                            ),
                                                        },
                                                    )}
                                                </div>
                                                <div>
                                                    {t(
                                                        STATUS_KEYS[
                                                            hoveredComponent
                                                                .status
                                                        ],
                                                    )}
                                                </div>
                                            </Tooltip>
                                        )}
                                        {mode === 'view' && selected && (
                                            <SelectedFloat data-testid="selected-component">
                                                <SelectedTop>
                                                    <div>
                                                        <SideHeading>
                                                            {t(
                                                                'segmentationReview.selected.heading',
                                                            )}
                                                        </SideHeading>
                                                        <ChipRow>
                                                            <strong>
                                                                {prettyClass(
                                                                    selected.class_name,
                                                                )}
                                                            </strong>
                                                            <span>
                                                                ·{' '}
                                                                {areaText(
                                                                    selected,
                                                                )}
                                                            </span>
                                                            {selected.status !==
                                                                'pending' && (
                                                                <Tag
                                                                    $tone={
                                                                        STATUS_TONES[
                                                                            selected
                                                                                .status
                                                                        ]
                                                                    }
                                                                >
                                                                    {t(
                                                                        STATUS_KEYS[
                                                                            selected
                                                                                .status
                                                                        ],
                                                                    )}
                                                                </Tag>
                                                            )}
                                                        </ChipRow>
                                                    </div>
                                                    {mode === 'view' && (
                                                        <TextButton
                                                            type="button"
                                                            onClick={deselect}
                                                        >
                                                            {t(
                                                                'segmentationReview.selected.deselect',
                                                            )}
                                                        </TextButton>
                                                    )}
                                                </SelectedTop>
                                                {editable &&
                                                    mode === 'view' &&
                                                    selected.status !==
                                                        'deleted' && (
                                                        <ActionList>
                                                            <Action
                                                                type="button"
                                                                disabled={busy}
                                                                title={t(
                                                                    'segmentationReview.selected.outlineDesc',
                                                                )}
                                                                onClick={() =>
                                                                    startEdit(
                                                                        selected,
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'segmentationReview.edit.outline',
                                                                )}
                                                            </Action>
                                                            {selected.bbox_xyxy && (
                                                                <Action
                                                                    type="button"
                                                                    data-testid="change-class"
                                                                    disabled={
                                                                        busy
                                                                    }
                                                                    title={t(
                                                                        'segmentationReview.selected.classDesc',
                                                                    )}
                                                                    onClick={() => {
                                                                        setPickClass(
                                                                            stagedFor(
                                                                                selected.component_id,
                                                                            )
                                                                                ?.class_id ??
                                                                                selected.class_id ??
                                                                                0,
                                                                        );
                                                                        setPickFor(
                                                                            selected.component_id,
                                                                        );
                                                                    }}
                                                                >
                                                                    {t(
                                                                        'segmentationReview.selected.classAction',
                                                                    )}
                                                                </Action>
                                                            )}
                                                            <Action
                                                                $danger
                                                                type="button"
                                                                disabled={busy}
                                                                title={t(
                                                                    'segmentationReview.selected.deleteDesc',
                                                                )}
                                                                onClick={() =>
                                                                    void send(
                                                                        'DELETE',
                                                                        `components/${selected.component_id}`,
                                                                    ).then(
                                                                        (
                                                                            ok,
                                                                        ) => {
                                                                            if (
                                                                                ok
                                                                            )
                                                                                deselect();
                                                                        },
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'segmentationReview.edit.delete',
                                                                )}
                                                            </Action>
                                                        </ActionList>
                                                    )}
                                                {editable &&
                                                    mode === 'view' &&
                                                    pickFor ===
                                                        selected.component_id && (
                                                        <div data-testid="class-picker">
                                                            <ChipRow>
                                                                <Select
                                                                    aria-label={t(
                                                                        'segmentationReview.boxes.classLabel',
                                                                    )}
                                                                    value={
                                                                        pickClass
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        setPickClass(
                                                                            Number(
                                                                                e
                                                                                    .target
                                                                                    .value,
                                                                            ),
                                                                        )
                                                                    }
                                                                >
                                                                    {classOptions.map(
                                                                        (c) => (
                                                                            <option
                                                                                key={
                                                                                    c.id
                                                                                }
                                                                                value={
                                                                                    c.id
                                                                                }
                                                                            >
                                                                                {prettyClass(
                                                                                    c.name,
                                                                                )}
                                                                            </option>
                                                                        ),
                                                                    )}
                                                                </Select>
                                                                <TextButton
                                                                    $primary
                                                                    type="button"
                                                                    disabled={
                                                                        busy ||
                                                                        (pickClass ===
                                                                            selected.class_id &&
                                                                            !stagedFor(
                                                                                selected.component_id,
                                                                            ))
                                                                    }
                                                                    onClick={() =>
                                                                        void stageClass(
                                                                            pickClass,
                                                                        )
                                                                    }
                                                                >
                                                                    {t(
                                                                        'segmentationReview.selected.stage',
                                                                    )}
                                                                </TextButton>
                                                                <TextButton
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setPickFor(
                                                                            null,
                                                                        )
                                                                    }
                                                                >
                                                                    {t(
                                                                        'segmentationReview.edit.cancel',
                                                                    )}
                                                                </TextButton>
                                                            </ChipRow>
                                                            {selected.status ===
                                                                'edited' && (
                                                                <Notice data-testid="edited-warning">
                                                                    {t(
                                                                        'segmentationReview.selected.editedWarning',
                                                                    )}
                                                                </Notice>
                                                            )}
                                                            <MutedText>
                                                                {t(
                                                                    'segmentationReview.selected.classNote',
                                                                )}
                                                            </MutedText>
                                                        </div>
                                                    )}
                                                {editable &&
                                                    mode === 'view' &&
                                                    stagedFor(
                                                        selected.component_id,
                                                    ) && (
                                                        <div data-testid="class-pending">
                                                            {selected.status ===
                                                                'edited' && (
                                                                <Notice data-testid="edited-warning-pending">
                                                                    {t(
                                                                        'segmentationReview.selected.editedWarning',
                                                                    )}
                                                                </Notice>
                                                            )}
                                                            <MutedText>
                                                                {t(
                                                                    'segmentationReview.selected.pending',
                                                                    {
                                                                        name: prettyClass(
                                                                            classOptions.find(
                                                                                (
                                                                                    c,
                                                                                ) =>
                                                                                    c.id ===
                                                                                    stagedFor(
                                                                                        selected.component_id,
                                                                                    )
                                                                                        ?.class_id,
                                                                            )
                                                                                ?.name ??
                                                                                selected.class_name,
                                                                        ),
                                                                    },
                                                                )}
                                                            </MutedText>
                                                            <ChipRow>
                                                                <TextButton
                                                                    $primary
                                                                    type="button"
                                                                    disabled={
                                                                        busy
                                                                    }
                                                                    onClick={() =>
                                                                        void resegmentSheets(
                                                                            [
                                                                                current.image_id,
                                                                            ],
                                                                        )
                                                                    }
                                                                >
                                                                    {t(
                                                                        'segmentationReview.boxes.resegmentSheet',
                                                                    )}
                                                                </TextButton>
                                                                <TextButton
                                                                    type="button"
                                                                    disabled={
                                                                        busy
                                                                    }
                                                                    onClick={() =>
                                                                        void stageClass(
                                                                            null,
                                                                        )
                                                                    }
                                                                >
                                                                    {t(
                                                                        'segmentationReview.selected.undoPending',
                                                                    )}
                                                                </TextButton>
                                                            </ChipRow>
                                                        </div>
                                                    )}
                                            </SelectedFloat>
                                        )}
                                    </Stage>
                                </StageCard>

                                <Side>
                                    <SideHeader>
                                        <div data-testid="review-progress">
                                            <RowSub>
                                                {sheetList.length > 0 &&
                                                reviewedCount ===
                                                    sheetList.length
                                                    ? t(
                                                          'segmentationReview.progressDone',
                                                      )
                                                    : t(
                                                          'segmentationReview.progress',
                                                          {
                                                              done: reviewedCount,
                                                              total: sheetList.length,
                                                          },
                                                      )}
                                            </RowSub>
                                            <Meter aria-hidden="true">
                                                <div
                                                    style={{
                                                        width: `${sheetList.length === 0 ? 0 : (reviewedCount / sheetList.length) * 100}%`,
                                                    }}
                                                />
                                            </Meter>
                                        </div>
                                        {sheets.sheets.length > 1 ? (
                                            <Select
                                                aria-label={t(
                                                    'segmentationReview.sheetsHeading',
                                                )}
                                                value={selectedId ?? ''}
                                                onChange={(e) =>
                                                    chooseSheet(
                                                        Number(e.target.value),
                                                    )
                                                }
                                            >
                                                {sheets.sheets.map(
                                                    (sheet, i) => (
                                                        <option
                                                            key={sheet.image_id}
                                                            value={
                                                                sheet.image_id
                                                            }
                                                        >
                                                            {`${i + 1}/${sheets.sheets.length} · ${sheet.filename ?? `#${sheet.image_id}`}`}
                                                        </option>
                                                    ),
                                                )}
                                            </Select>
                                        ) : (
                                            <SheetName
                                                title={current.filename ?? ''}
                                            >
                                                {current.filename ??
                                                    `#${current.image_id}`}
                                            </SheetName>
                                        )}
                                        <ChipRow>
                                            <Tag
                                                $tone={
                                                    current.review_status ===
                                                    'confirmed'
                                                        ? 'success'
                                                        : current.review_status ===
                                                            'needs_resegment'
                                                          ? 'warning'
                                                          : 'info'
                                                }
                                            >
                                                {t(
                                                    current.review_status ===
                                                        'confirmed'
                                                        ? 'segmentationReview.statusConfirmed'
                                                        : current.review_status ===
                                                            'needs_resegment'
                                                          ? 'segmentationReview.statusNeedsResegment'
                                                          : current.review_status ===
                                                              'resegmenting'
                                                            ? 'segmentationReview.statusResegmenting'
                                                            : 'segmentationReview.statusUnreviewed',
                                                )}
                                            </Tag>
                                            {current.attention
                                                .filter(
                                                    (r) => r !== 'low_score',
                                                )
                                                .map((reason) => {
                                                    const label = `${t(ATTENTION_KEYS[reason])}${reason === 'dropped' ? ` (${current.dropped_count})` : ''}`;
                                                    const tone = 'danger';
                                                    // "Nothing segmented" has nowhere to jump to
                                                    return reason ===
                                                        'no_components' ? (
                                                        <Tag
                                                            key={reason}
                                                            $tone={tone}
                                                        >
                                                            {label}
                                                        </Tag>
                                                    ) : (
                                                        <AttentionButton
                                                            key={reason}
                                                            type="button"
                                                            $tone={tone}
                                                            disabled={
                                                                mode !== 'view'
                                                            }
                                                            onClick={
                                                                reviewMissed
                                                            }
                                                        >
                                                            {label}
                                                            <ChevronRight
                                                                size={12}
                                                                aria-hidden="true"
                                                            />
                                                        </AttentionButton>
                                                    );
                                                })}
                                        </ChipRow>
                                        <TabBar role="tablist">
                                            <Tab
                                                type="button"
                                                role="tab"
                                                aria-selected={
                                                    activeTab === 'components'
                                                }
                                                $on={activeTab === 'components'}
                                                disabled={mode !== 'view'}
                                                onClick={() =>
                                                    setTab('components')
                                                }
                                            >
                                                {t(
                                                    'segmentationReview.componentsHeading',
                                                )}{' '}
                                                ({visibleComponents.length})
                                            </Tab>
                                            <Tab
                                                type="button"
                                                role="tab"
                                                aria-selected={
                                                    activeTab === 'sheet'
                                                }
                                                $on={activeTab === 'sheet'}
                                                disabled={mode !== 'view'}
                                                onClick={() => setTab('sheet')}
                                            >
                                                {t(
                                                    'segmentationReview.tabSheet',
                                                )}
                                            </Tab>
                                        </TabBar>
                                        {current &&
                                        editable &&
                                        (mode === 'edit' || mode === 'draw') ? (
                                            <Guide
                                                $active
                                                data-testid="edit-bar"
                                            >
                                                <GuideText>
                                                    <div>
                                                        <strong>
                                                            {t(
                                                                mode === 'edit'
                                                                    ? 'segmentationReview.edit.editTitle'
                                                                    : 'segmentationReview.edit.drawTitle',
                                                            )}
                                                        </strong>
                                                        <div>
                                                            {mode === 'edit'
                                                                ? t(
                                                                      'segmentationReview.edit.hint',
                                                                  )
                                                                : t(
                                                                      'segmentationReview.edit.drawHint',
                                                                      {
                                                                          n: draft.length,
                                                                      },
                                                                  )}
                                                        </div>
                                                    </div>
                                                </GuideText>
                                                <ChipRow>
                                                    {mode === 'edit' ? (
                                                        <>
                                                            <TextButton
                                                                $primary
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
                                                                disabled={busy}
                                                                title={t(
                                                                    'segmentationReview.selected.redrawDesc',
                                                                )}
                                                                onClick={
                                                                    startDraw
                                                                }
                                                            >
                                                                {t(
                                                                    'segmentationReview.edit.redraw',
                                                                )}
                                                            </TextButton>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <TextButton
                                                                $primary
                                                                type="button"
                                                                disabled={
                                                                    draft.length <
                                                                    MIN_POINTS
                                                                }
                                                                onClick={() =>
                                                                    setMode(
                                                                        'edit',
                                                                    )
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
                                                                        (
                                                                            points,
                                                                        ) =>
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
                                                        </>
                                                    )}
                                                    <TextButton
                                                        type="button"
                                                        onClick={resetMode}
                                                    >
                                                        {t(
                                                            'segmentationReview.edit.cancel',
                                                        )}
                                                    </TextButton>
                                                </ChipRow>
                                            </Guide>
                                        ) : current &&
                                          editable &&
                                          mode === 'boxes' ? (
                                            <Guide
                                                $active
                                                data-testid="box-bar"
                                            >
                                                <GuideText>
                                                    <div>
                                                        <strong>
                                                            {t(
                                                                'segmentationReview.boxes.barTitle',
                                                            )}
                                                        </strong>
                                                        <div>
                                                            {addingBox
                                                                ? t(
                                                                      'segmentationReview.boxes.addHint',
                                                                  )
                                                                : t(
                                                                      'segmentationReview.boxes.hint',
                                                                  )}
                                                        </div>
                                                    </div>
                                                </GuideText>
                                                <ChipRow>
                                                    {addingBox ? (
                                                        <>
                                                            <ToolbarLabel
                                                                style={{
                                                                    margin: 0,
                                                                }}
                                                            >
                                                                {t(
                                                                    'segmentationReview.boxes.newClass',
                                                                )}
                                                                <Select
                                                                    aria-label={t(
                                                                        'segmentationReview.boxes.classLabel',
                                                                    )}
                                                                    value={
                                                                        newBoxClass
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        setNewBoxClass(
                                                                            Number(
                                                                                e
                                                                                    .target
                                                                                    .value,
                                                                            ),
                                                                        )
                                                                    }
                                                                >
                                                                    {classOptions.map(
                                                                        (c) => (
                                                                            <option
                                                                                key={
                                                                                    c.id
                                                                                }
                                                                                value={
                                                                                    c.id
                                                                                }
                                                                            >
                                                                                {prettyClass(
                                                                                    c.name,
                                                                                )}
                                                                            </option>
                                                                        ),
                                                                    )}
                                                                </Select>
                                                            </ToolbarLabel>
                                                            <TextButton
                                                                type="button"
                                                                onClick={() =>
                                                                    setAddingBox(
                                                                        false,
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'segmentationReview.boxes.stopAdding',
                                                                )}
                                                            </TextButton>
                                                        </>
                                                    ) : (
                                                        <TextButton
                                                            type="button"
                                                            onClick={() =>
                                                                setAddingBox(
                                                                    true,
                                                                )
                                                            }
                                                        >
                                                            +{' '}
                                                            {t(
                                                                'segmentationReview.boxes.add',
                                                            )}
                                                        </TextButton>
                                                    )}
                                                    <TextButton
                                                        $primary
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            void saveBoxes()
                                                        }
                                                    >
                                                        {t(
                                                            'segmentationReview.boxes.save',
                                                        )}
                                                    </TextButton>
                                                    <TextButton
                                                        type="button"
                                                        onClick={resetMode}
                                                    >
                                                        {t(
                                                            'segmentationReview.boxes.cancel',
                                                        )}
                                                    </TextButton>
                                                </ChipRow>
                                            </Guide>
                                        ) : null}
                                    </SideHeader>
                                    {current &&
                                        !(
                                            editable &&
                                            (mode === 'edit' ||
                                                mode === 'draw' ||
                                                mode === 'boxes')
                                        ) && (
                                            <Guide
                                                data-testid="next-step"
                                                $active={needsResegment}
                                            >
                                                <GuideText>
                                                    <Lightbulb
                                                        size={16}
                                                        aria-hidden="true"
                                                    />
                                                    <span>{guideText}</span>
                                                </GuideText>
                                                {current.review_status ===
                                                    'resegmenting' && (
                                                    <ResegmentProgress
                                                        key={current.image_id}
                                                        since={
                                                            current.resegment_requested_at
                                                        }
                                                        title={t(
                                                            'segmentationReview.boxes.progress',
                                                            {
                                                                name:
                                                                    current.filename ??
                                                                    `#${current.image_id}`,
                                                            },
                                                        )}
                                                        elapsed={(time) =>
                                                            t(
                                                                'segmentationReview.boxes.elapsed',
                                                                { time },
                                                            )
                                                        }
                                                    />
                                                )}
                                                {needsResegment && (
                                                    <ChipRow>
                                                        <TextButton
                                                            $primary
                                                            type="button"
                                                            data-testid="resegment-banner"
                                                            disabled={busy}
                                                            onClick={() =>
                                                                void resegmentSheets(
                                                                    [
                                                                        current.image_id,
                                                                    ],
                                                                )
                                                            }
                                                        >
                                                            {t(
                                                                'segmentationReview.boxes.resegmentSheet',
                                                            )}
                                                        </TextButton>
                                                        {waitingSheets.length >
                                                            1 && (
                                                            <TextButton
                                                                type="button"
                                                                disabled={busy}
                                                                onClick={() =>
                                                                    void resegmentSheets(
                                                                        waitingSheets.map(
                                                                            (
                                                                                s,
                                                                            ) =>
                                                                                s.image_id,
                                                                        ),
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'segmentationReview.boxes.resegmentAll',
                                                                    {
                                                                        n: waitingSheets.length,
                                                                    },
                                                                )}
                                                            </TextButton>
                                                        )}
                                                        <TextButton
                                                            type="button"
                                                            disabled={busy}
                                                            onClick={() =>
                                                                void send(
                                                                    'PUT',
                                                                    'boxes',
                                                                    {
                                                                        boxes: [],
                                                                    },
                                                                )
                                                            }
                                                        >
                                                            {t(
                                                                'segmentationReview.boxes.discard',
                                                            )}
                                                        </TextButton>
                                                    </ChipRow>
                                                )}
                                            </Guide>
                                        )}

                                    {activeTab === 'components' && (
                                        <>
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
                                                                        id ===
                                                                            -1
                                                                            ? null
                                                                            : id,
                                                                    )}
                                                                    aria-pressed={
                                                                        !hiddenClasses.has(
                                                                            id,
                                                                        )
                                                                    }
                                                                    onClick={() =>
                                                                        toggleClass(
                                                                            id,
                                                                        )
                                                                    }
                                                                >
                                                                    <Swatch
                                                                        $color={colorFor(
                                                                            id ===
                                                                                -1
                                                                                ? null
                                                                                : id,
                                                                        )}
                                                                    />
                                                                    {prettyClass(
                                                                        info.name,
                                                                    )}{' '}
                                                                    {info.count}
                                                                    {hiddenClasses.has(
                                                                        id,
                                                                    ) ? (
                                                                        <EyeOff
                                                                            size={
                                                                                13
                                                                            }
                                                                            aria-hidden="true"
                                                                        />
                                                                    ) : (
                                                                        <Eye
                                                                            size={
                                                                                13
                                                                            }
                                                                            aria-hidden="true"
                                                                        />
                                                                    )}
                                                                </ClassToggle>
                                                            ),
                                                        )}
                                                    </ChipRow>
                                                </div>
                                            )}

                                            <div>
                                                <div>
                                                    {visibleComponents.length ===
                                                    0 ? (
                                                        <MutedText>
                                                            {t(
                                                                'segmentationReview.noComponents',
                                                            )}
                                                        </MutedText>
                                                    ) : (
                                                        <RowList $max="none">
                                                            {visibleComponents.map(
                                                                (c) => (
                                                                    <Row
                                                                        key={
                                                                            c.component_id
                                                                        }
                                                                        type="button"
                                                                        disabled={
                                                                            mode !==
                                                                            'view'
                                                                        }
                                                                        $active={
                                                                            c.component_id ===
                                                                            selectedComponent
                                                                        }
                                                                        $hover={
                                                                            c.component_id ===
                                                                            hovered
                                                                        }
                                                                        onMouseEnter={() =>
                                                                            setHovered(
                                                                                c.component_id,
                                                                            )
                                                                        }
                                                                        onMouseLeave={() =>
                                                                            setHovered(
                                                                                null,
                                                                            )
                                                                        }
                                                                        onClick={() => {
                                                                            if (
                                                                                c.component_id ===
                                                                                selectedComponent
                                                                            ) {
                                                                                deselect();
                                                                                return;
                                                                            }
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
                                                                                {areaText(
                                                                                    c,
                                                                                )}
                                                                                {c.segmentation_score !==
                                                                                    null &&
                                                                                    ` · ${t('segmentationReview.tooltipScore', { score: scoreText(c.segmentation_score) })}`}
                                                                            </RowSub>
                                                                        </RowMain>
                                                                        {/* every row starts as "not reviewed": only a change is worth a tag */}
                                                                        {c.status !==
                                                                            'pending' && (
                                                                            <Tag
                                                                                $tone={
                                                                                    STATUS_TONES[
                                                                                        c
                                                                                            .status
                                                                                    ]
                                                                                }
                                                                            >
                                                                                {t(
                                                                                    STATUS_KEYS[
                                                                                        c
                                                                                            .status
                                                                                    ],
                                                                                )}
                                                                            </Tag>
                                                                        )}
                                                                    </Row>
                                                                ),
                                                            )}
                                                        </RowList>
                                                    )}
                                                </div>
                                            </div>

                                            {deletedComponents.length > 0 && (
                                                <div data-testid="deleted-components">
                                                    <SideHeading>
                                                        {t(
                                                            'segmentationReview.deleted.heading',
                                                        )}{' '}
                                                        (
                                                        {
                                                            deletedComponents.length
                                                        }
                                                        )
                                                    </SideHeading>
                                                    <RowList $max="none">
                                                        {deletedComponents.map(
                                                            (c) => (
                                                                <DeletedRow
                                                                    key={
                                                                        c.component_id
                                                                    }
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
                                                                            {areaText(
                                                                                c,
                                                                            )}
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
                                                            ),
                                                        )}
                                                    </RowList>
                                                </div>
                                            )}

                                            {current.dropped.length > 0 && (
                                                <Details
                                                    ref={droppedRef}
                                                    open={droppedOpen}
                                                    onToggle={(e) =>
                                                        setDroppedOpen(
                                                            e.currentTarget
                                                                .open,
                                                        )
                                                    }
                                                >
                                                    <summary>
                                                        {t(
                                                            'segmentationReview.droppedHeading',
                                                        )}{' '}
                                                        (
                                                        {current.dropped.length}
                                                        )
                                                    </summary>
                                                    <RowList $max="none">
                                                        {current.dropped.map(
                                                            (d, i) => (
                                                                <DroppedItem
                                                                    key={`dropped-${i}`}
                                                                >
                                                                    <Row
                                                                        type="button"
                                                                        $active={
                                                                            false
                                                                        }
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
                                                                                    d
                                                                                        .reason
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
                                                                    {editable &&
                                                                        mode ===
                                                                            'view' && (
                                                                            <TextButton
                                                                                type="button"
                                                                                data-testid="use-dropped-box"
                                                                                disabled={
                                                                                    busy
                                                                                }
                                                                                onClick={() =>
                                                                                    addDroppedBox(
                                                                                        d,
                                                                                    )
                                                                                }
                                                                            >
                                                                                {t(
                                                                                    'segmentationReview.boxes.useDropped',
                                                                                )}
                                                                            </TextButton>
                                                                        )}
                                                                </DroppedItem>
                                                            ),
                                                        )}
                                                    </RowList>
                                                </Details>
                                            )}
                                        </>
                                    )}

                                    {activeTab === 'sheet' && (
                                        <>
                                            <Details
                                                data-testid="sheet-scale"
                                                open={
                                                    mode === 'scale' ||
                                                    scaleOpen
                                                }
                                                onToggle={(e) => {
                                                    if (mode === 'view')
                                                        setScaleOpen(
                                                            e.currentTarget
                                                                .open,
                                                        );
                                                }}
                                            >
                                                <summary>
                                                    {t(
                                                        'segmentationReview.scale.heading',
                                                    )}
                                                    <SummaryValue>
                                                        {scaleText(current)}
                                                    </SummaryValue>
                                                </summary>
                                                {editable &&
                                                    mode === 'view' && (
                                                        <ChipRow>
                                                            <TextButton
                                                                type="button"
                                                                disabled={busy}
                                                                onClick={() => {
                                                                    resetMode();
                                                                    setMode(
                                                                        'scale',
                                                                    );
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
                                                                    disabled={
                                                                        busy
                                                                    }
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
                                                {editable &&
                                                    mode === 'scale' && (
                                                        <div>
                                                            {/* the instruction for each step is in the guide at the top of this panel */}
                                                            <ToolbarLabel>
                                                                {t(
                                                                    'segmentationReview.scale.lengthLabel',
                                                                )}
                                                                <NumberInput
                                                                    type="number"
                                                                    min="0"
                                                                    step="any"
                                                                    value={
                                                                        rulerCm
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        setRulerCm(
                                                                            e
                                                                                .target
                                                                                .value,
                                                                        )
                                                                    }
                                                                />
                                                            </ToolbarLabel>
                                                            {rulerScale !==
                                                                null && (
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
                                                                        rulerScale ===
                                                                            null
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
                                                                    onClick={
                                                                        resetMode
                                                                    }
                                                                >
                                                                    {t(
                                                                        'segmentationReview.edit.cancel',
                                                                    )}
                                                                </TextButton>
                                                            </ChipRow>
                                                        </div>
                                                    )}
                                            </Details>

                                            {boxesPanel}
                                        </>
                                    )}
                                    <SideFooter>
                                        <ReviewLine data-testid="sheet-review">
                                            <RowSub>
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
                                            </RowSub>
                                            {editable &&
                                                (current.review_status ===
                                                'confirmed' ? (
                                                    canReopen && (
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
                                                    )
                                                ) : (
                                                    <TextButton
                                                        $primary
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
                                                ))}
                                        </ReviewLine>
                                        {editable &&
                                            current.review_status ===
                                                'needs_resegment' && (
                                                <RowSub>
                                                    {t(
                                                        'segmentationReview.boxes.lockedNote',
                                                    )}
                                                </RowSub>
                                            )}
                                        {current.review_status ===
                                            'confirmed' &&
                                            nextUnreviewed && (
                                                <TextButton
                                                    $primary
                                                    type="button"
                                                    data-testid="next-unreviewed"
                                                    disabled={
                                                        busy || mode !== 'view'
                                                    }
                                                    onClick={() =>
                                                        chooseSheet(
                                                            nextUnreviewed.image_id,
                                                        )
                                                    }
                                                >
                                                    {t(
                                                        'segmentationReview.nextSheet',
                                                    )}
                                                </TextButton>
                                            )}
                                    </SideFooter>
                                </Side>
                            </Layout>
                        )}
                    </>
                )}
            </MainContent>
        </PageContainer>
    );
}
