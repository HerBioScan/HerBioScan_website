import React, { useEffect, useRef, useState } from 'react';
import styled, { useTheme } from 'styled-components';
import { router } from '@inertiajs/react';
import { currentLocation } from '@/lib/backNavigation';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { LoadingIndicator, LoadingSkeleton } from '@/components/loading-indicator';
import { Pagination } from '@/components/pagination';
import axios from 'axios';
import {
    BarChart,
    Bar,
    LabelList,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    LineChart,
    Line,
    PieChart,
    Pie,
    Cell,
    Legend,
} from 'recharts';
import {
    Database,
    MapPin,
    MapPinOff,
    Image,
    ImageOff,
    Palette,
    Leaf,
    FolderTree,
    Users,
    Globe,
    CalendarRange,
    TrendingUp,
    TrendingDown,
    Layers,
} from 'lucide-react';
import {
    ChartCard,
    FilterLabel,
    FilterPanel as FilterBar,
    MainContent,
    PageContainer,
    PageHeader,
    typography,
    selectChevron,
} from '@/styles/shared';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import { queryNumber, readQuery, replaceQuery } from '@/lib/viewState';

const StatGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 1.25rem;
`;

const StatCard = styled.div`
    background: ${(p) => p.theme.sidebar};
    border-radius: 1rem;
    padding: 1rem;
    display: flex;
    align-items: center;
    gap: 1rem;
    border: 1px solid ${(p) => p.theme.background};
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
`;

const StatIcon = styled.div<{ $color: string }>`
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: ${(p) => p.$color}22;
    display: flex;
    align-items: center;
    justify-content: center;
    color: ${(p) => p.$color};
    flex-shrink: 0;
`;

const StatInfo = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1px;
`;

const StatValue = styled.span`
    font-size: ${typography.sizes.large};
    font-weight: 700;
    color: ${(p) => p.theme.text};
    line-height: 1;
`;

const StatLabel = styled.span`
    font-size: ${typography.sizes.small};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: ${(p) => p.theme.text}88;
`;

const StatSelect = styled.select`
    align-self: flex-start;
    font-size: ${typography.sizes.labelTiny};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: ${(p) => p.theme.text};
    background-color: transparent;
    border: 1px solid ${(p) => p.theme.text}66;
    border-radius: 8px;
    padding: 0.1rem 0.45rem;
    margin: 2px 0 0;
    outline: none;
    transition: border-color 0.18s ease;

    &:hover,
    &:focus {
        border-color: ${(p) => p.theme.accent};
    }

    /* The closed field is see-through, so keep the open list readable. */
    option {
        background: ${(p) => p.theme.cardBg};
        color: ${(p) => p.theme.text};
        text-transform: none;
    }
    ${selectChevron}
    /* Tighter than the shared default: shrink to the selected option and keep the chevron close. */
    field-sizing: content;
    padding-right: 1.5rem;
    background-position: right 0.45rem center;
    background-size: 10px 10px;
`;

const ChartsGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(560px, 1fr));
    gap: 2rem;
`;

const StatsMainContent = styled(MainContent)`
    padding: 1.5rem 2rem;
`;

const FullWidthChartCard = styled.div`
    background: ${(p) => p.theme.sidebar};
    border-radius: 1.25rem;
    padding: 2.25rem;
    border: 1px solid ${(p) => p.theme.background};
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
`;

const ChartTitle = styled.h3`
    font-size: ${typography.sizes.medium};
    font-weight: 800;
    color: ${(p) => p.theme.text};
    margin: 0;
    padding-bottom: 0.5rem;
    border-bottom: 2px solid ${(p) => p.theme.accent}40;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    &::before {
        content: '';
        display: inline-block;
        width: 4px;
        height: 1.1em;
        border-radius: 2px;
        background: ${(p) => p.theme.accent};
        flex-shrink: 0;
    }
`;

// Chart placeholder while data loads: the shared skeleton at chart height.
const Skeleton = styled(LoadingSkeleton).attrs({ $height: '220px', $radius: '8px' })``;

const TableWrapper = styled.div`
    overflow-x: auto;
`;

const Table = styled.table`
    width: 100%;
    border-collapse: collapse;
    font-size: ${typography.sizes.small};
`;

const Th = styled.th`
    text-align: left;
    padding: 0.6rem 0.75rem;
    font-weight: 700;
    font-size: ${typography.sizes.small};
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: ${(p) => p.theme.mutedText};
    border-bottom: 2px solid ${(p) => p.theme.background};
    white-space: nowrap;
`;

const SortableTh = styled(Th)`
    cursor: pointer;
    user-select: none;
    &:hover {
        color: ${(p) => p.theme.accent};
    }
`;

const Td = styled.td`
    padding: 0.55rem 0.75rem;
    color: ${(p) => p.theme.text};
    border-bottom: 1px solid ${(p) => p.theme.background};
    vertical-align: middle;
`;

const TrHover = styled.tr`
    cursor: pointer;
    &:nth-child(odd) td {
        background: ${(p) => p.theme.accent}0a;
    }
    &:nth-child(even) td {
        background: ${(p) => p.theme.accent}1a;
    }
    &:hover td {
        background: ${(p) => p.theme.accent}30 !important;
    }
`;

const WatchlistRow = styled(TrHover)`
    cursor: default;
`;

const ScrollableTableWrapper = styled(TableWrapper)`
    max-height: 420px;
    overflow-y: auto;

    thead th {
        position: sticky;
        top: 0;
        background: ${(p) => p.theme.sidebar};
        z-index: 1;
    }
`;

const SingletonBadge = styled.span`
    display: inline-block;
    margin-left: 0.4rem;
    padding: 0.05rem 0.4rem;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #e05252;
    background: #e0525220;
`;

const StaleValue = styled.span<{ $level: 'low' | 'mid' | 'high' }>`
    font-weight: 700;
    color: ${(p) =>
        p.$level === 'high'
            ? '#e05252'
            : p.$level === 'mid'
              ? '#c48b32'
              : p.theme.text};
`;

const SectionHeading = styled.h2`
    font-size: ${typography.sizes.large};
    font-weight: 800;
    color: ${(p) => p.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.12em;
    margin: 0;
    padding-left: 0.25rem;
    border-left: 3px solid ${(p) => p.theme.accent};
    padding-left: 0.75rem;
`;

const CoordBadge = styled.span<{ $has: boolean }>`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    padding: 0.15rem 0.45rem;
    border-radius: 99px;
    background: ${(p) => (p.$has ? '#5d735620' : '#e0525220')};
    color: ${(p) => (p.$has ? '#5d7356' : '#e05252')};
`;

const FilterGroup = styled.div`
    display: flex;
    align-items: center;
    gap: 0.625rem;
`;

const FilterSelect = styled.select`
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${(p) => p.theme.text};
    background: ${(p) => p.theme.background};
    border: 1px solid ${(p) => p.theme.text}22;
    border-radius: 8px;
    padding: 0.35rem 0.75rem;
    cursor: pointer;
    outline: none;
    &:focus {
        border-color: ${(p) => p.theme.accent};
    }
    ${selectChevron}
`;

const ToggleGroup = styled.div`
    display: flex;
    border-radius: 8px;
    overflow: hidden;
    border: 1px solid ${(p) => p.theme.text}22;
`;

const ToggleBtn = styled.button<{ $active: boolean }>`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    padding: 0.35rem 0.8rem;
    border: none;
    cursor: pointer;
    background: ${(p) => (p.$active ? p.theme.accent : p.theme.background)};
    color: ${(p) => (p.$active ? '#fff' : p.theme.text)};
    transition:
        background 0.15s,
        color 0.15s;
    &:not(:last-child) {
        border-right: 1px solid ${(p) => p.theme.text}22;
    }
`;

const ClearBtn = styled.button`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: #dc2626;
    background: none;
    border: 1.5px solid #dc2626;
    border-radius: 20px;
    cursor: pointer;
    margin-left: auto;
    padding: 0.3rem 0.75rem;
    text-decoration: none;
    transition: background 0.2s, color 0.2s;
    &:hover {
        background: #dc2626;
        color: #fff;
    }
`;

const HeatmapScroll = styled.div`
    overflow-x: auto;
    /* Row height is now fixed (see HeatmapCell), so the grid's total height
       is constant regardless of column count/width - meaning it reliably
       fits HeatmapColumn's fixed height with room to spare, and only the
       horizontal axis (which does grow with more decades/years) ever needs
       to scroll. */
    overflow-y: hidden;
    flex: 1;
    min-height: 0;
    padding-bottom: 0.25rem;
    /* No max-width here on purpose - the grid below is sized per-cell
       (minmax(30px, 54px)), so its overall width is already content-based
       (roughly 48 + columns * up-to-54px). An outer fixed cap on top of that
       either squeezed many-column views into needlessly tiny cells or, on a
       full-width card, left dead space the per-cell cap wasn't using anyway. */
    max-width: 100%;
`;

const HeatmapGrid = styled.div<{ $cols: number }>`
    display: grid;
    /* Capped per cell (30-54px) rather than 1fr-stretched to fill whatever
       container happens to be around it - a 1fr track grows to fill *any*
       leftover space, which is exactly what made a few-column (e.g. one
       century) view balloon into huge boxes on a wide card. minmax(30, 54)
       keeps cells a sane, consistent size regardless of column count or
       container width; HeatmapScroll's overflow-x still covers the case
       where even 30px floors don't fit. */
    grid-template-columns: 48px repeat(${(p) => p.$cols}, minmax(30px, 54px));
    gap: 3px;
`;

const HeatmapColLabel = styled.div`
    font-size: 10px;
    font-weight: 700;
    color: ${(p) => p.theme.mutedText};
    text-align: center;
    white-space: nowrap;
    padding-bottom: 2px;
`;

const HeatmapRowLabel = styled.div`
    font-size: 11px;
    font-weight: 600;
    color: ${(p) => p.theme.mutedText};
    display: flex;
    align-items: center;
`;

const HeatmapCell = styled.div<{
    $bg: string;
    $flip?: boolean;
    $hEdge?: 'start' | 'end';
}>`
    position: relative;
    /* Fixed, not aspect-ratio-to-width: width still squeezes down to the
       column's minmax(30px, 54px) floor on a many-column (horizontal-scroll)
       view, but row height must stay constant regardless of column count or
       width so the grid's total height - and therefore HeatmapColumn's fixed
       height - never depends on how many columns are in view. */
    height: 36px;
    border-radius: 3px;
    background: ${(p) => p.$bg};

    &:hover::after {
        content: attr(data-tooltip);
        position: absolute;
        ${(p) => (p.$flip ? 'top: 120%;' : 'bottom: 120%;')}
        ${(p) => {
            // Centered tooltips on the first/last column of a wide (e.g.
            // 100-column century view) scrolled grid get clipped against
            // HeatmapScroll's overflow-x edge, the same way an unflipped
            // tooltip used to get clipped against the top. Anchoring to the
            // cell's own edge instead keeps it inside the scrolled viewport.
            if (p.$hEdge === 'start') return 'left: 0; transform: none;';
            if (p.$hEdge === 'end')
                return 'right: 0; left: auto; transform: none;';
            return 'left: 50%; transform: translateX(-50%);';
        }}
        background: ${(p) => p.theme.sidebar};
        color: ${(p) => p.theme.text};
        border: 1px solid ${(p) => p.theme.mutedText}40;
        border-radius: 6px;
        padding: 4px 8px;
        font-size: 11px;
        font-weight: 600;
        white-space: nowrap;
        z-index: 10;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
        pointer-events: none;
    }
`;

const QuarterDividerLabel = styled.div`
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.06em;
    color: ${(p) => p.theme.accent};
    display: flex;
    align-items: center;
`;

const QuarterDividerLine = styled.div`
    grid-column: 2 / -1;
    height: 2px;
    align-self: center;
    background: ${(p) => p.theme.accent}80;
`;

const HeatmapLegend = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.75rem;
    font-size: 11px;
    font-weight: 600;
    color: ${(p) => p.theme.mutedText};
    flex-shrink: 0;
`;

const HeatmapLegendBar = styled.div<{ $from: string; $to: string }>`
    width: 120px;
    height: 10px;
    border-radius: 5px;
    border: 1px solid ${(p) => p.theme.mutedText}30;
    background: linear-gradient(to right, ${(p) => p.$from}, ${(p) => p.$to});
`;

// The heatmap's own grid is capped per-cell (see HeatmapGrid) so it never
// blows up on a now full-width card - this fills the leftover width beside
// it with a few at-a-glance numbers instead of leaving it blank. The
// heatmap stays content-sized (its grid isn't 1fr-stretched) while the
// summary column grows to soak up whatever width is left in the card, so
// the pie chart isn't squeezed into a fixed 300px sliver. align-items:
// stretch (rather than flex-start) makes both columns match whichever is
// naturally taller - usually the summary column's pie chart + stat cards -
// so the heatmap's legend and the stat card grid land on the same bottom
// edge instead of the heatmap stopping short.
const SeasonalityLayout = styled.div`
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 1.5rem;
`;

const SeasonSummaryColumn = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    flex: 1 1 300px;
    min-width: 300px;
`;

const QuarterChartCard = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
`;

const QuarterChartTitle = styled.span`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(p) => p.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.04em;
`;

const QuarterLegend = styled.div`
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.6rem 1rem;
`;

const QuarterLegendRow = styled.div`
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 11px;
    font-weight: 600;
    color: ${(p) => p.theme.text};
`;

// The 4 seasonality stat cards as a 2x2 grid rather than stacked - pairs
// well with the wider SeasonSummaryColumn freed up by the bigger pie chart.
const QuarterCardGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.75rem;
`;

const QuarterLegendDot = styled.span<{ $color: string }>`
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: ${(p) => p.$color};
    flex-shrink: 0;
`;

const QuarterLegendName = styled.span`
    flex-shrink: 0;
    width: 22px;
`;

const QuarterLegendValue = styled.span`
    color: ${(p) => p.theme.mutedText};
`;

// min-width: 0 overrides the flex item default (min-width: auto), which
// would otherwise refuse to shrink below the heatmap's natural content
// width and push the row wider than the card instead of letting
// HeatmapScroll's own overflow-x handle a many-column view. No explicit
// height here - SeasonalityLayout's align-items: stretch sets this column's
// height to match SeasonSummaryColumn, and flex column + flex: 1 on
// HeatmapScroll pushes HeatmapLegend down to that stretched bottom edge.
const HeatmapColumn = styled.div`
    min-width: 0;
    display: flex;
    flex-direction: column;
`;

const FAMILY_COLORS = [
    '#5d7356',
    '#c48b32',
    '#7b9e6b',
    '#d4a853',
    '#4a5e41',
    '#b07a2c',
    '#8fad7e',
    '#e0b96e',
    '#3d5236',
    '#9a6a24',
];
const ACCENT = '#5d7356';
const GOLD = '#c48b32';
const QUARTER_COLORS = [ACCENT, GOLD, FAMILY_COLORS[2], FAMILY_COLORS[4]];

function toNameCountArray(obj: Record<string, number>) {
    return Object.entries(obj).map(([name, count]) => ({ name, count }));
}

function toSeasonGrid(obj: Record<string, Record<string, number>> | undefined) {
    const decades = obj
        ? Object.keys(obj)
              .map((d) => parseInt(d, 10))
              .sort((a, b) => a - b)
        : [];
    let max = 0;
    const grid: Record<number, Record<number, number>> = {};
    decades.forEach((d) => {
        grid[d] = {};
        for (let m = 1; m <= 12; m++) {
            const count = obj?.[String(d)]?.[String(m)] ?? 0;
            grid[d][m] = count;
            if (count > max) max = count;
        }
    });
    return { decades, grid, max };
}

// Sparse year -> month -> count map, as sent by the backend (not zero-filled
// across the whole date range — the caller zero-fills only the decade/century
// window it actually renders, via buildYearWindow below).
function toSeasonYearGrid(obj: Record<string, Record<string, number>> | undefined) {
    const years = obj
        ? Object.keys(obj)
              .map((y) => parseInt(y, 10))
              .filter((y) => !isNaN(y))
              .sort((a, b) => a - b)
        : [];
    const grid: Record<number, Record<number, number>> = {};
    years.forEach((y) => {
        grid[y] = {};
        for (let m = 1; m <= 12; m++) {
            grid[y][m] = obj?.[String(y)]?.[String(m)] ?? 0;
        }
    });
    return { years, grid };
}

// A contiguous, zero-filled span of individual years to render as heatmap
// columns — bounded to exactly one decade (10) or one century (100) so the
// grid can never grow past that regardless of how wide the dataset's actual
// year range is.
function buildYearWindow(start: number, span: number) {
    return Array.from({ length: span }, (_, i) => start + i);
}

function hexToRgb(hex: string) {
    const v = hex.replace('#', '');
    return {
        r: parseInt(v.substring(0, 2), 16),
        g: parseInt(v.substring(2, 4), 16),
        b: parseInt(v.substring(4, 6), 16),
    };
}

// Sequential: one hue, light -> dark, interpolated directly between two solid
// colors rather than alpha-blended over the card background. Alpha blending
// washes out against a light card (empty and low-value cells read nearly
// identical) and flips meaning in dark mode (alpha over near-black looks
// "light"); a direct RGB ramp keeps full contrast and the same light->dark
// read in both themes when `from`/`to` are the theme's own background/accent.
// sqrt boosts low-end visibility so sparse decades still read as present
// rather than collapsing into the background.
function heatColor(count: number, max: number, from: string, to: string) {
    if (max <= 0 || count <= 0) return from;
    const t = Math.sqrt(count / max);
    const a = hexToRgb(from);
    const b = hexToRgb(to);
    const mix = (x: number, y: number) => Math.round(x + (y - x) * t);
    const r = mix(a.r, b.r)
        .toString(16)
        .padStart(2, '0');
    const g = mix(a.g, b.g)
        .toString(16)
        .padStart(2, '0');
    const bl = mix(a.b, b.b)
        .toString(16)
        .padStart(2, '0');
    return `#${r}${g}${bl}`;
}

// Locale-aware "19th century" / "19世纪" / "Abad ke-19" label for a decade's
// century bucket (e.g. 1800 for any decade 1800-1899).
function centuryLabel(base: number, locale: string) {
    const n = base / 100 + 1;
    if (locale.startsWith('zh')) return `${n}世纪`;
    if (locale.startsWith('ms')) return `Abad ke-${n}`;
    const suffixes = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    const suffix = suffixes[(v - 20) % 10] ?? suffixes[v] ?? suffixes[0];
    return `${n}${suffix} century`;
}

const formatDate = (dateStr: string, locale: string) => {
    if (!dateStr) return '—';
    const [datePart] = dateStr.split(' ');
    const [year, month, day] = datePart.split('-').map((p) => parseInt(p, 10));
    const date = new Date(year, month - 1, day);
    if (isNaN(date.getTime())) return datePart;
    return date.toLocaleDateString(locale, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
};

export default function StatsPage() {
    const { t, locale } = useTranslation();
    const theme = useTheme() as any;
    const gridColor = `${theme.mutedText}40`;

    // Two-line SVG tick: line 1 = genus species (italic), line 2 = author citation (muted).
    const ScientificNameTick = React.useCallback(
        ({ x, y, payload }: any) => {
            const name: string = payload?.value ?? '';
            const parts = name.trim().split(/\s+/);
            const infraRanks = new Set([
                'subsp.',
                'var.',
                'f.',
                'ssp.',
                'cv.',
                'subvar.',
                'fo.',
                'nothosubsp.',
                'nothossp.',
            ]);

            if (parts.length === 0) {
                return (
                    <g transform={`translate(${x},${y})`}>
                        <text
                            x={0}
                            y={0}
                            dy="0.35em"
                            textAnchor="end"
                            fontSize={11}
                            fill={theme.mutedText}
                        >
                            —
                        </text>
                    </g>
                );
            }

            const line1Segs: { text: string; italic: boolean }[] = [];
            let author = '';

            if (parts.length === 1) {
                line1Segs.push({ text: parts[0], italic: true });
            } else {
                line1Segs.push({
                    text: `${parts[0]} ${parts[1]}`,
                    italic: true,
                });
                let cursor = 2;
                if (
                    cursor < parts.length &&
                    infraRanks.has(parts[cursor].toLowerCase())
                ) {
                    line1Segs.push({
                        text: ` ${parts[cursor]}`,
                        italic: false,
                    });
                    cursor++;
                    if (cursor < parts.length && /^[a-z]/.test(parts[cursor])) {
                        line1Segs.push({
                            text: ` ${parts[cursor]}`,
                            italic: true,
                        });
                        cursor++;
                    }
                }
                if (cursor < parts.length) {
                    const raw = parts.slice(cursor).join(' ');
                    author = raw.length > 32 ? raw.slice(0, 30) + '…' : raw;
                }
            }

            const hasAuthor = author.length > 0;
            return (
                <g transform={`translate(${x},${y})`}>
                    <text
                        x={0}
                        y={hasAuthor ? -7 : 0}
                        dy="0.35em"
                        textAnchor="end"
                        fontSize={11}
                        fill={theme.text}
                    >
                        {line1Segs.map((seg, i) => (
                            <tspan
                                key={i}
                                fontStyle={seg.italic ? 'italic' : 'normal'}
                            >
                                {seg.text}
                            </tspan>
                        ))}
                    </text>
                    {hasAuthor && (
                        <text
                            x={0}
                            y={8}
                            dy="0.35em"
                            textAnchor="end"
                            fontSize={10}
                            fill={theme.text}
                        >
                            {author}
                        </text>
                    )}
                </g>
            );
        },
        [theme.text],
    );
    const tooltipStyle = {
        contentStyle: {
            background: theme.sidebar,
            border: `1px solid ${theme.mutedText}40`,
            borderRadius: '8px',
            color: theme.text,
            fontSize: typography.sizes.small,
        },
        labelStyle: { color: theme.text, fontWeight: 700, marginBottom: '4px' },
        itemStyle: { color: theme.text },
    };

    const [data, setData] = useState<any>(null);
    // Local-only selectors for the summary cards — just pick which number
    // already in `data` to display, no re-fetch.
    const [coordsCardMode, setCoordsCardMode] = useState<'with' | 'without'>(
        'with',
    );
    const [imagesCardMode, setImagesCardMode] = useState<
        'with' | 'without' | 'colourCorrected'
    >('with');
    const [loading, setLoading] = useState(true);
    // allCountries is populated once from the first response and never replaced,
    // so the dropdown list stays stable while filter re-fetches happen.
    const [allCountries, setAllCountries] = useState<string[]>([]);
    // The filters and the records table position live in the URL (s_*), so they
    // come back after a trip to a specimen's detail page.
    const initialQuery = React.useMemo(() => readQuery(), []);
    const [selectedCountry, setSelectedCountry] = useState(
        initialQuery.get('s_country') ?? '',
    );
    const [allSpecies, setAllSpecies] = useState<string[]>([]);
    const [selectedSpecies, setSelectedSpecies] = useState(
        initialQuery.get('s_species') ?? '',
    );
    const [coordsFilter, setCoordsFilter] = useState<
        'all' | 'with' | 'without'
    >(
        initialQuery.get('s_coords') === 'with'
            ? 'with'
            : initialQuery.get('s_coords') === 'without'
              ? 'without'
              : 'all',
    );

    const [tableData, setTableData] = useState<any[]>([]);
    const [tableTotal, setTableTotal] = useState(0);
    const [tablePage, setTablePage] = useState(
        Math.max(1, queryNumber(initialQuery, 's_page') ?? 1),
    );
    const [tablePages, setTablePages] = useState(1);
    const [tableLoading, setTableLoading] = useState(true);

    const [sortCol, setSortCol] = useState<string | null>(
        initialQuery.get('s_sort') || null,
    );
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>(
        initialQuery.get('s_dir') === 'desc' ? 'desc' : 'asc',
    );

    const handleSort = (col: string) => {
        if (sortCol === col) {
            setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortCol(col);
            setSortDir('asc');
        }
        setTablePage(1);
    };

    useEffect(() => {
        setLoading(true);
        // Build params object — omit keys that have no value so the URL stays clean
        const params: Record<string, string> = {};
        if (selectedCountry) params.country = selectedCountry;
        if (selectedSpecies) params.species = selectedSpecies;
        if (coordsFilter !== 'all') params.has_coords = coordsFilter;

        axios
            .get('/stats-data', { params })
            .then((res) => {
                setData(res.data);
                // Only store the countries/species lists from the first fetch;
                // they're always unfiltered on the backend so there's no point
                // re-setting them.
                setAllCountries((prev) =>
                    prev.length > 0 ? prev : (res.data.all_countries ?? []),
                );
                setAllSpecies((prev) =>
                    prev.length > 0 ? prev : (res.data.all_species ?? []),
                );
                setLoading(false);
            })
            .catch((err) => {
                console.error('Failed to load stats data', err);
                setLoading(false);
            });
        // Re-fetch whenever any filter changes
    }, [selectedCountry, selectedSpecies, coordsFilter]);

    useEffect(() => {
        setTableLoading(true);
        const params: Record<string, string> = { page: String(tablePage) };
        if (selectedCountry) params.country = selectedCountry;
        if (selectedSpecies) params.species = selectedSpecies;
        if (coordsFilter !== 'all') params.has_coords = coordsFilter;
        if (sortCol) { params.sort_by = sortCol; params.sort_dir = sortDir; }
        axios
            .get('/stats-records', { params })
            .then((res) => {
                setTableData(res.data.records);
                setTableTotal(res.data.total);
                setTablePages(res.data.total_pages);
                setTableLoading(false);
            })
            .catch((err) => {
                console.error('Failed to load stats records', err);
                setTableLoading(false);
            });
    }, [selectedCountry, selectedSpecies, coordsFilter, tablePage, sortCol, sortDir]);

    // Reset to page 1 when filters change (not on arrival, which may be a restored page).
    const filterKeyRef = useRef(`${selectedCountry}|${selectedSpecies}|${coordsFilter}`);
    useEffect(() => {
        const key = `${selectedCountry}|${selectedSpecies}|${coordsFilter}`;
        if (filterKeyRef.current === key) return;
        filterKeyRef.current = key;
        setTablePage(1);
    }, [selectedCountry, selectedSpecies, coordsFilter]);

    useEffect(() => {
        replaceQuery({
            s_country: selectedCountry || null,
            s_species: selectedSpecies || null,
            s_coords: coordsFilter !== 'all' ? coordsFilter : null,
            s_page: tablePage > 1 ? String(tablePage) : null,
            s_sort: sortCol,
            s_dir: sortCol ? sortDir : null,
        });
    }, [selectedCountry, selectedSpecies, coordsFilter, tablePage, sortCol, sortDir]);

    const isFiltered =
        selectedCountry !== '' || selectedSpecies !== '' || coordsFilter !== 'all';

    const familyData = data ? toNameCountArray(data.by_family) : [];
    const speciesData = data ? toNameCountArray(data.by_species) : [];
    const countryData = data ? toNameCountArray(data.by_country) : [];
    const habitatKeywordData = data
        ? toNameCountArray(data.habitat_keywords)
        : [];
    // Pivoted for a stacked bar: one row per species, one key per country
    // present in its by_country breakdown (missing countries are just
    // undefined for that row, which Recharts renders as a zero-height
    // segment - no need to zero-fill).
    const speciesRangeData = data
        ? (data.species_range ?? []).map((r: any) => ({
              name: r.scientific_name,
              total: r.count,
              ...r.by_country,
          }))
        : [];
    // Fixed, alphabetical order so a country's color never shifts between
    // renders or filter changes - reuses FAMILY_COLORS since both are
    // categorical palettes of the same size class (<=10 slots).
    const speciesRangeCountries = React.useMemo(() => {
        const set = new Set<string>();
        (data?.species_range ?? []).forEach((r: any) =>
            Object.keys(r.by_country ?? {}).forEach((c) => set.add(c)),
        );
        return Array.from(set).sort();
    }, [data]);
    // The species/country/range charts sit side by side, so all three use the
    // tallest one's height; otherwise a shorter card is stretched with empty
    // space.
    const sideBySideChartHeight = Math.max(
        300,
        Math.max(
            speciesData.length,
            countryData.length,
            speciesRangeData.length,
        ) * 50,
    );

    // Conservation watchlist: client-sorted (the whole species list is at
    // most a few hundred rows, already in `data` - no need for another
    // server round trip just to re-sort it).
    const currentYear = new Date().getFullYear();
    const [watchlistSortCol, setWatchlistSortCol] = useState<
        'scientific_name' | 'count' | 'first_year' | 'last_year' | 'years_since'
    >('years_since');
    const [watchlistSortDir, setWatchlistSortDir] = useState<'asc' | 'desc'>(
        'desc',
    );
    const handleWatchlistSort = (col: typeof watchlistSortCol) => {
        if (watchlistSortCol === col) {
            setWatchlistSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        } else {
            setWatchlistSortCol(col);
            setWatchlistSortDir(col === 'scientific_name' ? 'asc' : 'desc');
        }
    };
    // Specimen-count bucket filter — purely client-side, same as the sort
    // above: the whole watchlist is already in `data`, no need to re-fetch.
    const [watchlistBucket, setWatchlistBucket] = useState<
        'all' | '1' | '2-5' | '6-20' | '21-50' | '50+'
    >('all');
    const watchlistData = React.useMemo(() => {
        const matchesBucket = (count: number) => {
            switch (watchlistBucket) {
                case '1':
                    return count === 1;
                case '2-5':
                    return count >= 2 && count <= 5;
                case '6-20':
                    return count >= 6 && count <= 20;
                case '21-50':
                    return count >= 21 && count <= 50;
                case '50+':
                    return count >= 51;
                default:
                    return true;
            }
        };
        const rows = (data?.species_watchlist ?? [])
            .map((r: any) => ({
                scientific_name: r.scientific_name as string,
                count: r.count as number,
                first_year: r.first_year as number | null,
                last_year: r.last_year as number | null,
                years_since:
                    r.last_year != null ? currentYear - r.last_year : null,
            }))
            .filter((r: { count: number }) => matchesBucket(r.count));
        const dir = watchlistSortDir === 'asc' ? 1 : -1;
        return [...rows].sort((a, b) => {
            const av = a[watchlistSortCol];
            const bv = b[watchlistSortCol];
            // Unknown (null) years always sort to the bottom, regardless of
            // the chosen direction - there's nothing to rank them against.
            if (av === null && bv === null) return 0;
            if (av === null) return 1;
            if (bv === null) return -1;
            if (typeof av === 'string') {
                return dir * av.localeCompare(bv as string);
            }
            return dir * ((av as number) - (bv as number));
        });
    }, [data, watchlistSortCol, watchlistSortDir, currentYear, watchlistBucket]);
    const seasonData = React.useMemo(
        () => toSeasonGrid(data?.by_season),
        [data],
    );
    const monthNames = React.useMemo(
        () =>
            Array.from({ length: 12 }, (_, i) =>
                new Date(2000, i, 1).toLocaleDateString(locale, {
                    month: 'short',
                }),
            ),
        [locale],
    );

    // Local-only filter: narrows the heatmap to one century without re-fetching
    // or touching the page-level country/coordinates filters.
    const [seasonCentury, setSeasonCentury] = useState('all');
    const seasonCenturies = React.useMemo(
        () =>
            Array.from(
                new Set(seasonData.decades.map((d) => Math.floor(d / 100) * 100)),
            ).sort((a, b) => a - b),
        [seasonData.decades],
    );
    // Falls back to 'all' on its own if the selected century disappears from
    // the data (e.g. a page-level filter change) — no reset effect needed.
    const effectiveSeasonCentury =
        seasonCentury !== 'all' &&
        seasonCenturies.includes(parseInt(seasonCentury, 10))
            ? seasonCentury
            : 'all';
    const seasonDecades =
        effectiveSeasonCentury === 'all'
            ? seasonData.decades
            : seasonData.decades.filter(
                  (d) =>
                      Math.floor(d / 100) * 100 ===
                      parseInt(effectiveSeasonCentury, 10),
              );
    const seasonMax = React.useMemo(() => {
        let max = 0;
        seasonDecades.forEach((d) => {
            for (let m = 1; m <= 12; m++) {
                const count = seasonData.grid[d]?.[m] ?? 0;
                if (count > max) max = count;
            }
        });
        return max;
    }, [seasonDecades, seasonData.grid]);

    // Year mode: same heatmap, but columns are individual years instead of
    // whole decades. Rendering every year in the dataset at once is what would
    // "blow up the visual", so year mode always requires drilling into exactly
    // one decade (10 columns) or one century (100 columns) first.
    const [seasonMode, setSeasonMode] = useState<'decade' | 'year'>('decade');
    const yearSeasonData = React.useMemo(
        () => toSeasonYearGrid(data?.by_season_year),
        [data],
    );
    const yearModeDecades = React.useMemo(
        () =>
            Array.from(
                new Set(yearSeasonData.years.map((y) => Math.floor(y / 10) * 10)),
            ).sort((a, b) => a - b),
        [yearSeasonData.years],
    );
    const yearModeCenturies = React.useMemo(
        () =>
            Array.from(
                new Set(yearSeasonData.years.map((y) => Math.floor(y / 100) * 100)),
            ).sort((a, b) => a - b),
        [yearSeasonData.years],
    );
    const [seasonPeriodType, setSeasonPeriodType] = useState<
        'century' | 'decade'
    >('decade');
    const seasonPeriodOptions =
        seasonPeriodType === 'century' ? yearModeCenturies : yearModeDecades;
    const [seasonPeriodValue, setSeasonPeriodValue] = useState('');
    // Falls back to the most recent available period on its own if the
    // selected one disappears (period-type switch, page-level filter change,
    // etc.) — no reset effect needed, same pattern as effectiveSeasonCentury.
    const effectiveSeasonPeriodValue =
        seasonPeriodValue !== '' &&
        seasonPeriodOptions.includes(parseInt(seasonPeriodValue, 10))
            ? parseInt(seasonPeriodValue, 10)
            : seasonPeriodOptions[seasonPeriodOptions.length - 1];
    const seasonYearSpan = seasonPeriodType === 'century' ? 100 : 10;
    const seasonYears =
        seasonMode === 'year' && effectiveSeasonPeriodValue !== undefined
            ? buildYearWindow(effectiveSeasonPeriodValue, seasonYearSpan)
            : [];
    const seasonYearMax = React.useMemo(() => {
        let max = 0;
        seasonYears.forEach((y) => {
            for (let m = 1; m <= 12; m++) {
                const count = yearSeasonData.grid[y]?.[m] ?? 0;
                if (count > max) max = count;
            }
        });
        return max;
    }, [seasonYears, yearSeasonData.grid]);

    // Single surface the heatmap JSX renders from, regardless of mode — keeps
    // the grid markup mode-agnostic instead of branching the whole block.
    const seasonColumns = seasonMode === 'year' ? seasonYears : seasonDecades;
    const seasonColumnMax = seasonMode === 'year' ? seasonYearMax : seasonMax;
    const seasonColumnCount = (col: number, month: number) =>
        seasonMode === 'year'
            ? (yearSeasonData.grid[col]?.[month] ?? 0)
            : (seasonData.grid[col]?.[month] ?? 0);
    // Decade view labels every other decade; century view (100 columns) labels
    // every 10th year; decade-drilled year view (10 columns) labels every year.
    const seasonColumnLabel = (col: number) =>
        seasonMode === 'year'
            ? seasonYearSpan === 10 || col % 10 === 0
                ? String(col)
                : ''
            : col % 20 === 0
              ? `${col}s`
              : '';
    const seasonColumnTooltipLabel = (col: number) =>
        seasonMode === 'year' ? String(col) : `${col}s`;

    // The activity line chart shares the heatmap's own drill-down (decade/
    // year, century/period) rather than a separate filter - each column's
    // total is just its 12 months summed, so no extra backend query is
    // needed to keep the two in sync.
    const timelinePeriodData = React.useMemo(() => {
        const grid = seasonMode === 'year' ? yearSeasonData.grid : seasonData.grid;
        return seasonColumns.map((col) => {
            let total = 0;
            for (let m = 1; m <= 12; m++) {
                total += grid[col]?.[m] ?? 0;
            }
            return { period: col, count: total };
        });
    }, [seasonColumns, seasonMode, seasonData.grid, yearSeasonData.grid]);

    // At-a-glance numbers for whatever window is currently in view (same
    // drill-down as the heatmap/activity chart above) - fills the space
    // beside the heatmap's own capped-width grid instead of leaving it blank.
    const seasonSummary = React.useMemo(() => {
        const grid = seasonMode === 'year' ? yearSeasonData.grid : seasonData.grid;
        const monthTotals = Array.from({ length: 12 }, (_, i) => {
            const month = i + 1;
            let total = 0;
            seasonColumns.forEach((col) => {
                total += grid[col]?.[month] ?? 0;
            });
            return { month, count: total };
        });
        const peakMonth = monthTotals.reduce<(typeof monthTotals)[number] | null>(
            (best, m) => (!best || m.count > best.count ? m : best),
            null,
        );
        const troughMonth = monthTotals.reduce<(typeof monthTotals)[number] | null>(
            (worst, m) => (!worst || m.count < worst.count ? m : worst),
            null,
        );
        const peakPeriod = timelinePeriodData.reduce<
            (typeof timelinePeriodData)[number] | null
        >((best, p) => (!best || p.count > best.count ? p : best), null);
        const totalInView = timelinePeriodData.reduce((s, p) => s + p.count, 0);
        return { peakMonth, troughMonth, peakPeriod, totalInView };
    }, [seasonColumns, seasonMode, seasonData.grid, yearSeasonData.grid, timelinePeriodData]);

    // Quarterly aggregate for the window currently in view - reads from the
    // same filtered grid and the same decade/year drill-down as the heatmap
    // and activity chart above, so it automatically respects every active
    // filter without a separate backend query.
    const QUARTERS = [
        { name: 'Q1', months: [1, 2, 3] },
        { name: 'Q2', months: [4, 5, 6] },
        { name: 'Q3', months: [7, 8, 9] },
        { name: 'Q4', months: [10, 11, 12] },
    ] as const;
    const quarterData = React.useMemo(() => {
        const grid = seasonMode === 'year' ? yearSeasonData.grid : seasonData.grid;
        return QUARTERS.map((q) => {
            let total = 0;
            seasonColumns.forEach((col) => {
                q.months.forEach((m) => {
                    total += grid[col]?.[m] ?? 0;
                });
            });
            return { name: q.name, value: total };
        });
    }, [seasonColumns, seasonMode, seasonData.grid, yearSeasonData.grid]);
    const quarterTotal = quarterData.reduce((s, q) => s + q.value, 0);

    const coordPieData = data
        ? [
              { name: t('stats.cards.withCoordinates'), value: data.with_coords },
              { name: t('stats.cards.withoutCoordinates'), value: data.no_coords },
          ]
        : [];

    return (
        <PageContainer>
            <AppSidebar />
            <StatsMainContent $gap="1.1rem" $overflowY="auto">
                <PageHeader>
                    <h1>
                        {t('stats.titlePrefix')}{' '}
                        <span>{t('stats.titleHighlight')}</span>
                    </h1>
                    <p>{t('stats.subtitle')}</p>
                </PageHeader>

                <FilterBar>
                    <FilterGroup>
                        <FilterLabel>{t('stats.filters.country')}</FilterLabel>
                        <FilterSelect
                            value={selectedCountry}
                            onChange={(e) => setSelectedCountry(e.target.value)}
                        >
                            <option value="">
                                {t('stats.filters.allCountries')}
                            </option>
                            {allCountries.map((c) => (
                                <option key={c} value={c}>
                                    {c}
                                </option>
                            ))}
                        </FilterSelect>
                    </FilterGroup>

                    <FilterGroup>
                        <FilterLabel>{t('stats.filters.species')}</FilterLabel>
                        <FilterSelect
                            value={selectedSpecies}
                            onChange={(e) => setSelectedSpecies(e.target.value)}
                        >
                            <option value="">
                                {t('stats.filters.allSpecies')}
                            </option>
                            {allSpecies.map((s) => (
                                <option key={s} value={s}>
                                    {s}
                                </option>
                            ))}
                        </FilterSelect>
                    </FilterGroup>

                    <FilterGroup>
                        <FilterLabel>
                            {t('stats.filters.coordinates')}
                        </FilterLabel>
                        <ToggleGroup>
                            <ToggleBtn
                                $active={coordsFilter === 'all'}
                                onClick={() => setCoordsFilter('all')}
                            >
                                {t('stats.filters.all')}
                            </ToggleBtn>
                            <ToggleBtn
                                $active={coordsFilter === 'with'}
                                onClick={() => setCoordsFilter('with')}
                            >
                                {t('stats.filters.with')}
                            </ToggleBtn>
                            <ToggleBtn
                                $active={coordsFilter === 'without'}
                                onClick={() => setCoordsFilter('without')}
                            >
                                {t('stats.filters.without')}
                            </ToggleBtn>
                        </ToggleGroup>
                    </FilterGroup>

                    {isFiltered && (
                        <ClearBtn
                            onClick={() => {
                                setSelectedCountry('');
                                setSelectedSpecies('');
                                setCoordsFilter('all');
                            }}
                        >
                            {t('stats.filters.clear')}
                        </ClearBtn>
                    )}
                </FilterBar>

                <SectionHeading>{t('stats.sections.overview')}</SectionHeading>

                {/* Original 3 summary cards — kept in their original order/position */}
                <StatGrid>
                    <StatCard>
                        <StatIcon $color={ACCENT}>
                            <Database size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : (data?.total.toLocaleString() ?? '—')}
                            </StatValue>
                            <StatLabel>{t('stats.cards.total')}</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon
                            $color={
                                coordsCardMode === 'with' ? ACCENT : '#e05252'
                            }
                        >
                            {coordsCardMode === 'with' ? (
                                <MapPin size={20} />
                            ) : (
                                <MapPinOff size={20} />
                            )}
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : ((coordsCardMode === 'with'
                                          ? data?.with_coords
                                          : data?.no_coords
                                      )?.toLocaleString() ?? '—')}
                            </StatValue>
                            <StatSelect
                                value={coordsCardMode}
                                onChange={(e) =>
                                    setCoordsCardMode(
                                        e.target.value as 'with' | 'without',
                                    )
                                }
                            >
                                <option value="with">
                                    {t('stats.cards.withCoordinates')}
                                </option>
                                <option value="without">
                                    {t('stats.cards.withoutCoordinates')}
                                </option>
                            </StatSelect>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon
                            $color={
                                imagesCardMode === 'with'
                                    ? GOLD
                                    : imagesCardMode === 'without'
                                      ? '#e05252'
                                      : ACCENT
                            }
                        >
                            {imagesCardMode === 'with' ? (
                                <Image size={20} />
                            ) : imagesCardMode === 'without' ? (
                                <ImageOff size={20} />
                            ) : (
                                <Palette size={20} />
                            )}
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : ((imagesCardMode === 'with'
                                          ? data?.with_images
                                          : imagesCardMode === 'without'
                                            ? data?.without_images
                                            : data?.with_colour_corrected_images
                                      )?.toLocaleString() ?? '—')}
                            </StatValue>
                            <StatSelect
                                value={imagesCardMode}
                                onChange={(e) =>
                                    setImagesCardMode(
                                        e.target.value as
                                            | 'with'
                                            | 'without'
                                            | 'colourCorrected',
                                    )
                                }
                            >
                                <option value="with">
                                    {t('stats.cards.withImages')}
                                </option>
                                <option value="without">
                                    {t('stats.cards.withoutImages')}
                                </option>
                                <option value="colourCorrected">
                                    {t('stats.cards.colourCorrectedImages')}
                                </option>
                            </StatSelect>
                        </StatInfo>
                    </StatCard>
                </StatGrid>

                {/* The 5 simple coverage KPIs sit in their own row below the
                    original 3, rather than interleaved with them */}
                <StatGrid>
                    <StatCard>
                        <StatIcon $color={ACCENT}>
                            <Leaf size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : (data?.n_species.toLocaleString() ??
                                      '—')}
                            </StatValue>
                            <StatLabel>{t('stats.cards.species')}</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon $color={ACCENT}>
                            <FolderTree size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : (data?.n_families.toLocaleString() ??
                                      '—')}
                            </StatValue>
                            <StatLabel>{t('stats.cards.families')}</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon $color={ACCENT}>
                            <Users size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : (data?.n_collectors.toLocaleString() ??
                                      '—')}
                            </StatValue>
                            <StatLabel>{t('stats.cards.collectors')}</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon $color={ACCENT}>
                            <Globe size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : (data?.n_countries.toLocaleString() ??
                                      '—')}
                            </StatValue>
                            <StatLabel>{t('stats.cards.countries')}</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon $color={ACCENT}>
                            <CalendarRange size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : data?.earliest_year != null &&
                                        data?.latest_year != null
                                      ? `${data.earliest_year}–${data.latest_year}`
                                      : '—'}
                            </StatValue>
                            <StatLabel>{t('stats.cards.dateRange')}</StatLabel>
                        </StatInfo>
                    </StatCard>
                </StatGrid>

                <SectionHeading>{t('stats.sections.timeline')}</SectionHeading>

                {/* One drill-down (decade/year, century/period) drives both
                    charts below, instead of each having its own copy - picking
                    a century here narrows the trend line to it too. */}
                {!loading && (
                    <FilterBar>
                        <FilterGroup>
                            <FilterLabel>{t('stats.charts.view')}</FilterLabel>
                            <ToggleGroup>
                                <ToggleBtn
                                    $active={seasonMode === 'decade'}
                                    onClick={() => setSeasonMode('decade')}
                                >
                                    {t('stats.charts.byDecade')}
                                </ToggleBtn>
                                <ToggleBtn
                                    $active={seasonMode === 'year'}
                                    onClick={() => setSeasonMode('year')}
                                >
                                    {t('stats.charts.byYear')}
                                </ToggleBtn>
                            </ToggleGroup>
                        </FilterGroup>

                        {seasonMode === 'decade' ? (
                            <FilterGroup>
                                <FilterLabel>
                                    {t('stats.charts.century')}
                                </FilterLabel>
                                <FilterSelect
                                    value={effectiveSeasonCentury}
                                    onChange={(e) =>
                                        setSeasonCentury(e.target.value)
                                    }
                                >
                                    <option value="all">
                                        {t('stats.charts.allCenturies')}
                                    </option>
                                    {seasonCenturies.map((c) => (
                                        <option key={c} value={String(c)}>
                                            {centuryLabel(c, locale)}
                                        </option>
                                    ))}
                                </FilterSelect>
                            </FilterGroup>
                        ) : (
                            <>
                                <FilterGroup>
                                    <FilterLabel>
                                        {t('stats.charts.drillBy')}
                                    </FilterLabel>
                                    <ToggleGroup>
                                        <ToggleBtn
                                            $active={
                                                seasonPeriodType === 'decade'
                                            }
                                            onClick={() =>
                                                setSeasonPeriodType('decade')
                                            }
                                        >
                                            {t('stats.charts.decade')}
                                        </ToggleBtn>
                                        <ToggleBtn
                                            $active={
                                                seasonPeriodType === 'century'
                                            }
                                            onClick={() =>
                                                setSeasonPeriodType('century')
                                            }
                                        >
                                            {t('stats.charts.century')}
                                        </ToggleBtn>
                                    </ToggleGroup>
                                </FilterGroup>
                                <FilterGroup>
                                    <FilterLabel>
                                        {t('stats.charts.period')}
                                    </FilterLabel>
                                    <FilterSelect
                                        value={String(
                                            effectiveSeasonPeriodValue ?? '',
                                        )}
                                        onChange={(e) =>
                                            setSeasonPeriodValue(
                                                e.target.value,
                                            )
                                        }
                                    >
                                        {seasonPeriodOptions.map((p) => (
                                            <option key={p} value={String(p)}>
                                                {seasonPeriodType === 'century'
                                                    ? centuryLabel(p, locale)
                                                    : `${p}s`}
                                            </option>
                                        ))}
                                    </FilterSelect>
                                </FilterGroup>
                            </>
                        )}
                    </FilterBar>
                )}

                <FullWidthChartCard>
                    <ChartTitle>{t('stats.charts.activity')}</ChartTitle>
                    {loading ? (
                        <Skeleton />
                    ) : (
                        <LineChart
                            responsive
                            style={{ width: '100%', aspectRatio: 3 }}
                            data={timelinePeriodData}
                            margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                        >
                            <CartesianGrid
                                strokeDasharray="3 3"
                                stroke={gridColor}
                                vertical={true}
                            />
                            <XAxis
                                dataKey="period"
                                type="number"
                                domain={['dataMin', 'dataMax']}
                                ticks={seasonColumns}
                                tickFormatter={(v) => seasonColumnLabel(v)}
                                tick={{ fontSize: 11 }}
                            />
                            <YAxis
                                width="auto"
                                niceTicks="snap125"
                                tick={{ fontSize: 11 }}
                            />
                            <Tooltip
                                {...tooltipStyle}
                                labelFormatter={(label) =>
                                    seasonColumnTooltipLabel(Number(label))
                                }
                                formatter={(value) => [
                                    value,
                                    t('stats.charts.specimensCollected'),
                                ]}
                            />
                            <Line
                                type="monotone"
                                dataKey="count"
                                stroke={ACCENT}
                                strokeWidth={2.5}
                                dot={false}
                                activeDot={{ r: 5 }}
                            />
                        </LineChart>
                    )}
                </FullWidthChartCard>

                {/* Seasonality heatmap: month x decade (or month x year, drilled
                    into one decade/century at a time) grid of collection counts */}
                <FullWidthChartCard>
                    <ChartTitle>{t('stats.charts.seasonality')}</ChartTitle>
                    {loading ? (
                        <Skeleton />
                    ) : (
                        <SeasonalityLayout>
                            <HeatmapColumn>
                                <HeatmapScroll>
                                    <HeatmapGrid $cols={seasonColumns.length}>
                                        <HeatmapColLabel />
                                        {seasonColumns.map((col) => (
                                            <HeatmapColLabel key={col}>
                                                {seasonColumnLabel(col)}
                                            </HeatmapColLabel>
                                        ))}
                                        {monthNames.map((monthName, mIdx) => (
                                            <React.Fragment key={monthName}>
                                                {mIdx > 0 && mIdx % 3 === 0 && (
                                                    <>
                                                        <QuarterDividerLabel>
                                                            Q{mIdx / 3 + 1}
                                                        </QuarterDividerLabel>
                                                        <QuarterDividerLine />
                                                    </>
                                                )}
                                                <HeatmapRowLabel>
                                                    {monthName}
                                                </HeatmapRowLabel>
                                                {seasonColumns.map((col, colIdx) => {
                                                    const count =
                                                        seasonColumnCount(
                                                            col,
                                                            mIdx + 1,
                                                        );
                                                    return (
                                                        <HeatmapCell
                                                            key={col}
                                                            $bg={heatColor(
                                                                count,
                                                                seasonColumnMax,
                                                                theme.background,
                                                                theme.accent,
                                                            )}
                                                            $flip={
                                                                mIdx % 3 === 0
                                                            }
                                                            $hEdge={
                                                                colIdx === 0
                                                                    ? 'start'
                                                                    : colIdx ===
                                                                        seasonColumns.length -
                                                                            1
                                                                      ? 'end'
                                                                      : undefined
                                                            }
                                                            data-tooltip={`${monthName} ${seasonColumnTooltipLabel(col)} — ${count.toLocaleString()} ${t(
                                                                'stats.charts.specimensCollected',
                                                            ).toLowerCase()}`}
                                                        />
                                                    );
                                                })}
                                            </React.Fragment>
                                        ))}
                                    </HeatmapGrid>
                                </HeatmapScroll>
                                <HeatmapLegend>
                                    <span>{t('stats.charts.fewer')}</span>
                                    <HeatmapLegendBar
                                        $from={theme.background}
                                        $to={theme.accent}
                                    />
                                    <span>{t('stats.charts.more')}</span>
                                </HeatmapLegend>
                            </HeatmapColumn>

                            <SeasonSummaryColumn>
                                <QuarterChartCard>
                                    <QuarterChartTitle>
                                        {t('stats.charts.quarterlyBreakdown')}
                                    </QuarterChartTitle>
                                    <ResponsiveContainer width="100%" height={240}>
                                        <PieChart>
                                            <Pie
                                                data={quarterData}
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={58}
                                                outerRadius={95}
                                                paddingAngle={2}
                                                dataKey="value"
                                                nameKey="name"
                                            >
                                                {quarterData.map((_, i) => (
                                                    <Cell
                                                        key={i}
                                                        fill={
                                                            QUARTER_COLORS[
                                                                i %
                                                                    QUARTER_COLORS.length
                                                            ]
                                                        }
                                                    />
                                                ))}
                                            </Pie>
                                            <Tooltip
                                                {...tooltipStyle}
                                                formatter={(value, name) => [
                                                    `${Number(value).toLocaleString()} (${
                                                        quarterTotal > 0
                                                            ? Math.round(
                                                                  (Number(value) /
                                                                      quarterTotal) *
                                                                      100,
                                                              )
                                                            : 0
                                                    }%)`,
                                                    name,
                                                ]}
                                            />
                                        </PieChart>
                                    </ResponsiveContainer>
                                    <QuarterLegend>
                                        {quarterData.map((q, i) => (
                                            <QuarterLegendRow key={q.name}>
                                                <QuarterLegendDot
                                                    $color={
                                                        QUARTER_COLORS[
                                                            i %
                                                                QUARTER_COLORS.length
                                                        ]
                                                    }
                                                />
                                                <QuarterLegendName>
                                                    {q.name}
                                                </QuarterLegendName>
                                                <QuarterLegendValue>
                                                    {q.value.toLocaleString()} (
                                                    {quarterTotal > 0
                                                        ? Math.round(
                                                              (q.value /
                                                                  quarterTotal) *
                                                                  100,
                                                          )
                                                        : 0}
                                                    %)
                                                </QuarterLegendValue>
                                            </QuarterLegendRow>
                                        ))}
                                    </QuarterLegend>
                                </QuarterChartCard>

                                <QuarterCardGrid>
                                    <StatCard>
                                        <StatIcon $color={ACCENT}>
                                            <TrendingUp size={20} />
                                        </StatIcon>
                                        <StatInfo>
                                            <StatValue>
                                                {seasonSummary.peakMonth
                                                    ? monthNames[
                                                          seasonSummary.peakMonth
                                                              .month - 1
                                                      ]
                                                    : '—'}
                                            </StatValue>
                                            <StatLabel>
                                                {t('stats.charts.busiestMonth')}
                                            </StatLabel>
                                        </StatInfo>
                                    </StatCard>

                                    <StatCard>
                                        <StatIcon $color={theme.mutedText}>
                                            <TrendingDown size={20} />
                                        </StatIcon>
                                        <StatInfo>
                                            <StatValue>
                                                {seasonSummary.troughMonth
                                                    ? monthNames[
                                                          seasonSummary.troughMonth
                                                              .month - 1
                                                      ]
                                                    : '—'}
                                            </StatValue>
                                            <StatLabel>
                                                {t('stats.charts.quietestMonth')}
                                            </StatLabel>
                                        </StatInfo>
                                    </StatCard>

                                    <StatCard>
                                        <StatIcon $color={GOLD}>
                                            <CalendarRange size={20} />
                                        </StatIcon>
                                        <StatInfo>
                                            <StatValue>
                                                {seasonSummary.peakPeriod
                                                    ? seasonColumnTooltipLabel(
                                                          seasonSummary.peakPeriod
                                                              .period,
                                                      )
                                                    : '—'}
                                            </StatValue>
                                            <StatLabel>
                                                {t('stats.charts.peakPeriod')}
                                            </StatLabel>
                                        </StatInfo>
                                    </StatCard>

                                    <StatCard>
                                        <StatIcon $color={ACCENT}>
                                            <Layers size={20} />
                                        </StatIcon>
                                        <StatInfo>
                                            <StatValue>
                                                {seasonSummary.totalInView.toLocaleString()}
                                            </StatValue>
                                            <StatLabel>
                                                {t('stats.charts.totalInView')}
                                            </StatLabel>
                                        </StatInfo>
                                    </StatCard>
                                </QuarterCardGrid>
                            </SeasonSummaryColumn>
                        </SeasonalityLayout>
                    )}
                </FullWidthChartCard>

                <SectionHeading>{t('stats.sections.breakdown')}</SectionHeading>

                {/* Top species + specimens by country, side by side */}
                <ChartsGrid>
                    <ChartCard>
                        <ChartTitle>{t('stats.charts.topSpecies')}</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer
                                width="100%"
                                height={sideBySideChartHeight}
                            >
                                <BarChart
                                    layout="vertical"
                                    data={speciesData}
                                    margin={{
                                        top: 4,
                                        right: 40,
                                        left: 8,
                                        bottom: 0,
                                    }}
                                >
                                    <CartesianGrid
                                        strokeDasharray="3 3"
                                        stroke={gridColor}
                                        horizontal={false}
                                    />
                                    <XAxis type="number" tick={{ fontSize: 11 }} />
                                    <YAxis
                                        type="category"
                                        dataKey="name"
                                        tick={ScientificNameTick}
                                        width={220}
                                    />
                                    <Tooltip
                                        {...tooltipStyle}
                                        cursor={false}
                                        labelFormatter={() => ''}
                                        formatter={(value) => [value, t('stats.charts.count')]}
                                    />
                                    <Bar
                                        dataKey="count"
                                        fill={ACCENT}
                                        radius={[0, 4, 4, 0]}
                                    >
                                        <LabelList
                                            dataKey="count"
                                            position="right"
                                            style={{
                                                fontSize: 11,
                                                fill: theme.text,
                                            }}
                                        />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard>

                    <ChartCard>
                        <ChartTitle>{t('stats.charts.byCountry')}</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer
                                width="100%"
                                height={sideBySideChartHeight}
                            >
                                <BarChart
                                    layout="vertical"
                                    data={countryData}
                                    margin={{
                                        top: 4,
                                        right: 40,
                                        left: 8,
                                        bottom: 0,
                                    }}
                                >
                                    <CartesianGrid
                                        strokeDasharray="3 3"
                                        stroke={gridColor}
                                        horizontal={false}
                                    />
                                    <XAxis
                                        type="number"
                                        tick={{ fontSize: 11 }}
                                    />
                                    <YAxis
                                        type="category"
                                        dataKey="name"
                                        tick={{ fontSize: 11 }}
                                        width={120}
                                    />
                                    <Tooltip
                                        {...tooltipStyle}
                                        cursor={false}
                                        labelFormatter={() => ''}
                                        formatter={(value) => [value, t('stats.charts.count')]}
                                    />
                                    <Bar
                                        dataKey="count"
                                        radius={[0, 4, 4, 0]}
                                        fill={ACCENT}
                                    >
                                        <LabelList
                                            dataKey="count"
                                            position="right"
                                            style={{
                                                fontSize: 11,
                                                fill: theme.text,
                                            }}
                                        />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard>

                    <ChartCard>
                        <ChartTitle>
                            {t('stats.charts.geographicRange')}
                        </ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer
                                width="100%"
                                height={sideBySideChartHeight}
                            >
                                <BarChart
                                    layout="vertical"
                                    data={speciesRangeData}
                                    margin={{
                                        top: 4,
                                        right: 16,
                                        left: 8,
                                        bottom: 0,
                                    }}
                                >
                                    <CartesianGrid
                                        strokeDasharray="3 3"
                                        stroke={gridColor}
                                        horizontal={false}
                                    />
                                    <XAxis
                                        type="number"
                                        tick={{ fontSize: 11 }}
                                    />
                                    <YAxis
                                        type="category"
                                        dataKey="name"
                                        tick={ScientificNameTick}
                                        width={220}
                                    />
                                    <Tooltip
                                        {...tooltipStyle}
                                        cursor={{ fill: `${theme.text}0a` }}
                                        formatter={(value, name) => [
                                            `${Number(value).toLocaleString()} ${t('stats.charts.specimensCollected').toLowerCase()}`,
                                            name,
                                        ]}
                                    />
                                    <Legend
                                        iconType="circle"
                                        iconSize={9}
                                        wrapperStyle={{
                                            fontSize: 11,
                                            color: theme.text,
                                        }}
                                    />
                                    {speciesRangeCountries.map(
                                        (country, i) => (
                                            <Bar
                                                key={country}
                                                dataKey={country}
                                                name={country}
                                                stackId="range"
                                                fill={
                                                    FAMILY_COLORS[
                                                        i %
                                                            FAMILY_COLORS.length
                                                    ]
                                                }
                                            />
                                        ),
                                    )}
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard>

                    {/* <ChartCard>
                        <ChartTitle>Coordinate Coverage</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer width="100%" height={280}>
                                <PieChart>
                                    <Pie
                                        data={coordPieData}
                                        cx="50%"
                                        cy="50%"
                                        innerRadius={55}
                                        outerRadius={90}
                                        paddingAngle={3}
                                        dataKey="value"
                                    >
                                        <Cell fill={ACCENT} />
                                        <Cell fill="#e05252" />
                                    </Pie>
                                    <Tooltip
                                        {...tooltipStyle}
                                        formatter={(v: number) => v.toLocaleString()}
                                    />
                                    <Legend
                                        iconType="circle"
                                        iconSize={10}
                                        formatter={(value) => (
                                            <span style={{ fontSize: typography.sizes.small, color: theme.text }}>{value}</span>
                                        )}
                                    />
                                </PieChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard> */}
                </ChartsGrid>

                {/* Conservation watchlist: per species, how long since it was
                    last collected and how many specimens exist - a proxy for
                    "rare in the collection" / "possibly undersampled or
                    declining", not a real conservation-status field (the data
                    doesn't have one). Client-sorted: at most a few hundred
                    rows, already in `data`. */}
                <SectionHeading>
                    {t('stats.sections.conservation')}
                </SectionHeading>

                <FullWidthChartCard>
                    <ChartTitle>{t('stats.watchlist.title')}</ChartTitle>
                    {loading ? (
                        <Skeleton />
                    ) : (
                        <>
                            <FilterBar style={{ marginBottom: '0.5rem' }}>
                                <FilterGroup>
                                    <FilterLabel>
                                        {t('stats.watchlist.filterLabel')}
                                    </FilterLabel>
                                    <FilterSelect
                                        value={watchlistBucket}
                                        onChange={(e) =>
                                            setWatchlistBucket(
                                                e.target.value as typeof watchlistBucket,
                                            )
                                        }
                                    >
                                        <option value="all">
                                            {t('stats.watchlist.bucketAll')}
                                        </option>
                                        <option value="1">
                                            {t('stats.watchlist.bucket1')}
                                        </option>
                                        <option value="2-5">
                                            {t('stats.watchlist.bucket2to5')}
                                        </option>
                                        <option value="6-20">
                                            {t('stats.watchlist.bucket6to20')}
                                        </option>
                                        <option value="21-50">
                                            {t('stats.watchlist.bucket21to50')}
                                        </option>
                                        <option value="50+">
                                            {t('stats.watchlist.bucket50plus')}
                                        </option>
                                    </FilterSelect>
                                </FilterGroup>
                            </FilterBar>
                        <ScrollableTableWrapper>
                            <Table>
                                <thead>
                                    <tr>
                                        <SortableTh
                                            onClick={() =>
                                                handleWatchlistSort(
                                                    'scientific_name',
                                                )
                                            }
                                        >
                                            {t('stats.watchlist.species')}{' '}
                                            {watchlistSortCol ===
                                            'scientific_name' ? (
                                                watchlistSortDir === 'asc' ? (
                                                    '↑'
                                                ) : (
                                                    '↓'
                                                )
                                            ) : (
                                                <span
                                                    style={{ opacity: 0.35 }}
                                                >
                                                    ↕
                                                </span>
                                            )}
                                        </SortableTh>
                                        <SortableTh
                                            onClick={() =>
                                                handleWatchlistSort('count')
                                            }
                                        >
                                            {t('stats.watchlist.specimens')}{' '}
                                            {watchlistSortCol === 'count' ? (
                                                watchlistSortDir === 'asc' ? (
                                                    '↑'
                                                ) : (
                                                    '↓'
                                                )
                                            ) : (
                                                <span
                                                    style={{ opacity: 0.35 }}
                                                >
                                                    ↕
                                                </span>
                                            )}
                                        </SortableTh>
                                        <SortableTh
                                            onClick={() =>
                                                handleWatchlistSort(
                                                    'first_year',
                                                )
                                            }
                                        >
                                            {t(
                                                'stats.watchlist.firstCollected',
                                            )}{' '}
                                            {watchlistSortCol ===
                                            'first_year' ? (
                                                watchlistSortDir === 'asc' ? (
                                                    '↑'
                                                ) : (
                                                    '↓'
                                                )
                                            ) : (
                                                <span
                                                    style={{ opacity: 0.35 }}
                                                >
                                                    ↕
                                                </span>
                                            )}
                                        </SortableTh>
                                        <SortableTh
                                            onClick={() =>
                                                handleWatchlistSort(
                                                    'last_year',
                                                )
                                            }
                                        >
                                            {t(
                                                'stats.watchlist.lastCollected',
                                            )}{' '}
                                            {watchlistSortCol ===
                                            'last_year' ? (
                                                watchlistSortDir === 'asc' ? (
                                                    '↑'
                                                ) : (
                                                    '↓'
                                                )
                                            ) : (
                                                <span
                                                    style={{ opacity: 0.35 }}
                                                >
                                                    ↕
                                                </span>
                                            )}
                                        </SortableTh>
                                        <SortableTh
                                            onClick={() =>
                                                handleWatchlistSort(
                                                    'years_since',
                                                )
                                            }
                                        >
                                            {t('stats.watchlist.yearsSince')}{' '}
                                            {watchlistSortCol ===
                                            'years_since' ? (
                                                watchlistSortDir === 'asc' ? (
                                                    '↑'
                                                ) : (
                                                    '↓'
                                                )
                                            ) : (
                                                <span
                                                    style={{ opacity: 0.35 }}
                                                >
                                                    ↕
                                                </span>
                                            )}
                                        </SortableTh>
                                    </tr>
                                </thead>
                                <tbody>
                                    {watchlistData.length === 0 ? (
                                        <tr>
                                            <Td colSpan={5}>
                                                {t('stats.table.noRecords')}
                                            </Td>
                                        </tr>
                                    ) : (
                                        watchlistData.map((row) => (
                                            <WatchlistRow
                                                key={row.scientific_name}
                                            >
                                                <Td
                                                    style={{
                                                        fontStyle: 'italic',
                                                    }}
                                                >
                                                    {formatScientificName(
                                                        row.scientific_name,
                                                    )}
                                                    {row.count === 1 && (
                                                        <SingletonBadge>
                                                            {t(
                                                                'stats.watchlist.singleton',
                                                            )}
                                                        </SingletonBadge>
                                                    )}
                                                </Td>
                                                <Td>{row.count}</Td>
                                                <Td>
                                                    {row.first_year ??
                                                        t(
                                                            'stats.watchlist.unknown',
                                                        )}
                                                </Td>
                                                <Td>
                                                    {row.last_year ??
                                                        t(
                                                            'stats.watchlist.unknown',
                                                        )}
                                                </Td>
                                                <Td>
                                                    {row.years_since ===
                                                    null ? (
                                                        t(
                                                            'stats.watchlist.unknown',
                                                        )
                                                    ) : (
                                                        <StaleValue
                                                            $level={
                                                                row.years_since >=
                                                                50
                                                                    ? 'high'
                                                                    : row.years_since >=
                                                                        20
                                                                      ? 'mid'
                                                                      : 'low'
                                                            }
                                                        >
                                                            {row.years_since}
                                                        </StaleValue>
                                                    )}
                                                </Td>
                                            </WatchlistRow>
                                        ))
                                    )}
                                </tbody>
                            </Table>
                        </ScrollableTableWrapper>
                        </>
                    )}
                </FullWidthChartCard>

                {/* Habitat keyword frequency: document frequency (specimens
                    mentioning the term, not raw word count) over the free-text
                    `habitat` field - surfaces forest type/terrain/disturbance
                    signals the other charts don't capture. */}
                <ChartCard>
                    <ChartTitle>{t('stats.charts.habitatKeywords')}</ChartTitle>
                    {loading ? (
                        <Skeleton />
                    ) : (
                        <ResponsiveContainer
                            width="100%"
                            height={Math.max(300, habitatKeywordData.length * 26)}
                        >
                            <BarChart
                                layout="vertical"
                                data={habitatKeywordData}
                                margin={{ top: 4, right: 40, left: 8, bottom: 0 }}
                            >
                                <CartesianGrid
                                    strokeDasharray="3 3"
                                    stroke={gridColor}
                                    horizontal={false}
                                />
                                <XAxis type="number" tick={{ fontSize: 11 }} />
                                <YAxis
                                    type="category"
                                    dataKey="name"
                                    tick={{ fontSize: 11 }}
                                    width={110}
                                />
                                <Tooltip
                                    {...tooltipStyle}
                                    cursor={false}
                                    labelFormatter={() => ''}
                                    formatter={(value) => [
                                        value,
                                        t('stats.watchlist.specimens'),
                                    ]}
                                />
                                <Bar dataKey="count" fill={ACCENT} radius={[0, 4, 4, 0]}>
                                    <LabelList
                                        dataKey="count"
                                        position="right"
                                        style={{ fontSize: 11, fill: theme.text }}
                                    />
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    )}
                </ChartCard>

                <SectionHeading>{t('stats.sections.records')}</SectionHeading>

                {/* Herbarium records table */}
                <FullWidthChartCard>
                    <ChartTitle>
                        {t('stats.table.title')}
                        {!tableLoading && (
                            <span
                                style={{
                                    fontWeight: 400,
                                    textTransform: 'none',
                                    letterSpacing: 0,
                                    marginLeft: '0.5rem',
                                    color: theme.mutedText,
                                }}
                            >
                                {t('stats.table.entries', {
                                    n: tableTotal.toLocaleString(),
                                })}
                            </span>
                        )}
                    </ChartTitle>
                    <TableWrapper>
                        <Table>
                            <thead>
                                <tr>
                                    <Th>{t('stats.table.id')}</Th>
                                    <SortableTh
                                        onClick={() =>
                                            handleSort('identified_as')
                                        }
                                    >
                                        {t('stats.table.identifiedAs')}{' '}
                                        {sortCol === 'identified_as' ? (
                                            sortDir === 'asc' ? (
                                                '↑'
                                            ) : (
                                                '↓'
                                            )
                                        ) : (
                                            <span style={{ opacity: 0.35 }}>
                                                ↕
                                            </span>
                                        )}
                                    </SortableTh>
                                    <SortableTh
                                        onClick={() =>
                                            handleSort('institution_name')
                                        }
                                    >
                                        {t('stats.table.institution')}{' '}
                                        {sortCol === 'institution_name' ? (
                                            sortDir === 'asc' ? (
                                                '↑'
                                            ) : (
                                                '↓'
                                            )
                                        ) : (
                                            <span style={{ opacity: 0.35 }}>
                                                ↕
                                            </span>
                                        )}
                                    </SortableTh>
                                    <SortableTh
                                        onClick={() =>
                                            handleSort('collector_name')
                                        }
                                    >
                                        {t('stats.table.collector')}{' '}
                                        {sortCol === 'collector_name' ? (
                                            sortDir === 'asc' ? (
                                                '↑'
                                            ) : (
                                                '↓'
                                            )
                                        ) : (
                                            <span style={{ opacity: 0.35 }}>
                                                ↕
                                            </span>
                                        )}
                                    </SortableTh>
                                    <SortableTh
                                        onClick={() => handleSort('country')}
                                    >
                                        {t('stats.table.country')}{' '}
                                        {sortCol === 'country' ? (
                                            sortDir === 'asc' ? (
                                                '↑'
                                            ) : (
                                                '↓'
                                            )
                                        ) : (
                                            <span style={{ opacity: 0.35 }}>
                                                ↕
                                            </span>
                                        )}
                                    </SortableTh>
                                    <SortableTh
                                        onClick={() =>
                                            handleSort('collection_date')
                                        }
                                    >
                                        {t('stats.table.collectionDate')}{' '}
                                        {sortCol === 'collection_date' ? (
                                            sortDir === 'asc' ? (
                                                '↑'
                                            ) : (
                                                '↓'
                                            )
                                        ) : (
                                            <span style={{ opacity: 0.35 }}>
                                                ↕
                                            </span>
                                        )}
                                    </SortableTh>
                                    <Th>{t('stats.table.gps')}</Th>
                                </tr>
                            </thead>
                            <tbody>
                                {tableLoading ? (
                                    <tr>
                                        <Td
                                            colSpan={7}
                                            style={{
                                                textAlign: 'center',
                                                color: theme.mutedText,
                                                padding: '2rem',
                                            }}
                                        >
                                            <LoadingIndicator variant="inline" label={t('stats.table.loading')} />
                                        </Td>
                                    </tr>
                                ) : tableData.length === 0 ? (
                                    <tr>
                                        <Td
                                            colSpan={7}
                                            style={{
                                                textAlign: 'center',
                                                color: theme.mutedText,
                                                padding: '2rem',
                                            }}
                                        >
                                            {t('stats.table.noRecords')}
                                        </Td>
                                    </tr>
                                ) : (
                                    tableData.map((row) => (
                                        <TrHover
                                            key={row.sheet_id}
                                            onClick={() =>
                                                router.get('/plant-details', {
                                                    sheet_id: row.sheet_id,
                                                    from: currentLocation(),
                                                })
                                            }
                                        >
                                            <Td
                                                style={{
                                                    color: theme.mutedText,
                                                }}
                                            >
                                                {row.sheet_id}
                                            </Td>
                                            <Td>
                                                {row.identified_as ?? row.scientific_name
                                                    ? formatScientificName(
                                                          row.identified_as ?? row.scientific_name,
                                                      )
                                                    : '—'}
                                            </Td>
                                            <Td>
                                                {row.institution_name ?? '—'}
                                            </Td>
                                            <Td>{row.collector_name ?? '—'}</Td>
                                            <Td>{row.country ?? '—'}</Td>
                                            <Td>
                                                {row.collection_date
                                                    ? formatDate(
                                                          row.collection_date,
                                                          locale,
                                                      )
                                                    : '—'}
                                            </Td>
                                            <Td>
                                                <CoordBadge
                                                    $has={
                                                        !!(
                                                            row.latitude &&
                                                            row.longitude
                                                        )
                                                    }
                                                >
                                                    {row.latitude &&
                                                    row.longitude
                                                        ? t('stats.table.yes')
                                                        : t('stats.table.no')}
                                                </CoordBadge>
                                            </Td>
                                        </TrHover>
                                    ))
                                )}
                            </tbody>
                        </Table>
                    </TableWrapper>
                    <Pagination
                        page={tablePage}
                        totalPages={tablePages}
                        onChange={setTablePage}
                        style={{ margin: '1.25rem 0 0' }}
                    />
                </FullWidthChartCard>
                <AppFooter />
            </StatsMainContent>
        </PageContainer>
    );
}
