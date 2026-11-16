import React, { useEffect, useRef, useState } from 'react';
import styled, { useTheme } from 'styled-components';
import { router } from '@inertiajs/react';
import { currentLocation } from '@/lib/backNavigation';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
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

const CompactChartCard = styled(ChartCard)`
    padding: 1.25rem 1.5rem;
    gap: 0.75rem;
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

const Skeleton = styled.div`
    height: 220px;
    border-radius: 8px;
    background: ${(p) => p.theme.background};
    animation: pulse 1.4s ease-in-out infinite;
    @keyframes pulse {
        0%,
        100% {
            opacity: 1;
        }
        50% {
            opacity: 0.4;
        }
    }
`;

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
    padding-bottom: 0.25rem;
`;

const HeatmapGrid = styled.div<{ $cols: number }>`
    display: grid;
    /* min(1fr, 46px) mixed a flex unit into a length-only math function,
       which is invalid CSS - the browser dropped the whole declaration and
       fell back to an implicit single-column grid (every label/cell stacked
       in one column). Plain minmax(30px, 1fr) is what's actually wanted:
       columns fill the available width and shrink together as more are
       added, down to the 30px floor; past that floor they overflow instead
       of shrinking further, which is what HeatmapScroll's overflow-x is for. */
    grid-template-columns: 48px repeat(${(p) => p.$cols}, minmax(30px, 1fr));
    gap: 3px;
    width: 100%;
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
    aspect-ratio: 1;
    min-height: 20px;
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
    color: ${(p) => p.theme.mutedText}99;
    display: flex;
    align-items: center;
`;

const QuarterDividerLine = styled.div`
    grid-column: 2 / -1;
    height: 1px;
    align-self: center;
    background: ${(p) => p.theme.mutedText}30;
`;

const HeatmapLegend = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.75rem;
    font-size: 11px;
    font-weight: 600;
    color: ${(p) => p.theme.mutedText};
`;

const HeatmapLegendBar = styled.div<{ $hex: string }>`
    width: 120px;
    height: 10px;
    border-radius: 5px;
    background: linear-gradient(
        to right,
        ${(p) => p.$hex}0d,
        ${(p) => p.$hex}
    );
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

function toYearArray(obj: Record<string, number>) {
    const raw = Object.entries(obj)
        .map(([y, c]) => ({ year: parseInt(y, 10), count: c }))
        .filter((e) => !isNaN(e.year));
    if (raw.length === 0) return [];
    const minYear = Math.floor(Math.min(...raw.map((e) => e.year)) / 10) * 10;
    const maxYear = Math.ceil(Math.max(...raw.map((e) => e.year)) / 10) * 10;
    const lookup: Record<number, number> = Object.fromEntries(
        raw.map((e) => [e.year, e.count]),
    );
    const result = [];
    for (let y = minYear; y <= maxYear; y++) {
        result.push({ year: y, count: lookup[y] ?? 0 });
    }
    return result;
}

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

// Sequential: one hue, light -> dark. sqrt boosts low-end visibility so sparse
// decades still read as present rather than disappearing at near-zero alpha.
function heatColor(count: number, max: number, hex: string) {
    if (max <= 0 || count <= 0) return `${hex}0d`;
    const t = Math.sqrt(count / max);
    const alpha = Math.round(24 + t * 207);
    return `${hex}${alpha.toString(16).padStart(2, '0')}`;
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

    const collectionYearData = data ? toYearArray(data.by_collection_year) : [];
    const collectionYearTicks = React.useMemo(() => {
        if (collectionYearData.length === 0) return [];
        const min = collectionYearData[0].year as number;
        const max = collectionYearData[collectionYearData.length - 1]
            .year as number;
        const ticks = [];
        for (let y = min; y <= max; y += 20) ticks.push(y);
        return ticks;
    }, [collectionYearData]);
    const familyData = data ? toNameCountArray(data.by_family) : [];
    const speciesData = data ? toNameCountArray(data.by_species) : [];
    const countryData = data ? toNameCountArray(data.by_country) : [];
    // The species and country charts sit side by side, so both use the taller
    // one's height; otherwise the shorter card is stretched with empty space.
    const sideBySideChartHeight = Math.max(
        300,
        Math.max(speciesData.length, countryData.length) * 50,
    );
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

                <SectionHeading>{t('stats.sectionHeading')}</SectionHeading>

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

                {/* Full-width area chart for collection timeline */}
                <CompactChartCard>
                    <ChartTitle>{t('stats.charts.activity')}</ChartTitle>
                    {loading ? (
                        <Skeleton />
                    ) : (
                        <LineChart
                            responsive
                            style={{ width: '100%', aspectRatio: 3 }}
                            data={collectionYearData}
                            margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                        >
                            <CartesianGrid
                                strokeDasharray="3 3"
                                stroke={gridColor}
                                vertical={true}
                            />
                            <XAxis
                                dataKey="year"
                                type="number"
                                domain={['dataMin', 'dataMax']}
                                ticks={collectionYearTicks}
                                tickFormatter={(v) => String(v)}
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
                                    t('stats.charts.yearLabel', { year: label })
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
                </CompactChartCard>

                {/* Seasonality heatmap: month x decade (or month x year, drilled
                    into one decade/century at a time) grid of collection counts */}
                <FullWidthChartCard>
                    <ChartTitle>{t('stats.charts.seasonality')}</ChartTitle>
                    {loading ? (
                        <Skeleton />
                    ) : (
                        <>
                            <FilterBar style={{ marginBottom: '0.5rem' }}>
                                <FilterGroup>
                                    <FilterLabel>
                                        {t('stats.charts.view')}
                                    </FilterLabel>
                                    <ToggleGroup>
                                        <ToggleBtn
                                            $active={seasonMode === 'decade'}
                                            onClick={() =>
                                                setSeasonMode('decade')
                                            }
                                        >
                                            {t('stats.charts.byDecade')}
                                        </ToggleBtn>
                                        <ToggleBtn
                                            $active={seasonMode === 'year'}
                                            onClick={() =>
                                                setSeasonMode('year')
                                            }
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
                                                setSeasonCentury(
                                                    e.target.value,
                                                )
                                            }
                                        >
                                            <option value="all">
                                                {t(
                                                    'stats.charts.allCenturies',
                                                )}
                                            </option>
                                            {seasonCenturies.map((c) => (
                                                <option
                                                    key={c}
                                                    value={String(c)}
                                                >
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
                                                        seasonPeriodType ===
                                                        'decade'
                                                    }
                                                    onClick={() =>
                                                        setSeasonPeriodType(
                                                            'decade',
                                                        )
                                                    }
                                                >
                                                    {t('stats.charts.decade')}
                                                </ToggleBtn>
                                                <ToggleBtn
                                                    $active={
                                                        seasonPeriodType ===
                                                        'century'
                                                    }
                                                    onClick={() =>
                                                        setSeasonPeriodType(
                                                            'century',
                                                        )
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
                                                    effectiveSeasonPeriodValue ??
                                                        '',
                                                )}
                                                onChange={(e) =>
                                                    setSeasonPeriodValue(
                                                        e.target.value,
                                                    )
                                                }
                                            >
                                                {seasonPeriodOptions.map(
                                                    (p) => (
                                                        <option
                                                            key={p}
                                                            value={String(p)}
                                                        >
                                                            {seasonPeriodType ===
                                                            'century'
                                                                ? centuryLabel(
                                                                      p,
                                                                      locale,
                                                                  )
                                                                : `${p}s`}
                                                        </option>
                                                    ),
                                                )}
                                            </FilterSelect>
                                        </FilterGroup>
                                    </>
                                )}
                            </FilterBar>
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
                                                            ACCENT,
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
                                <HeatmapLegendBar $hex={ACCENT} />
                                <span>{t('stats.charts.more')}</span>
                            </HeatmapLegend>
                        </>
                    )}
                </FullWidthChartCard>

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
                                    <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                                        {countryData.map((_, i) => (
                                            <Cell
                                                key={i}
                                                fill={i === 0 ? GOLD : ACCENT}
                                            />
                                        ))}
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
                                            {t('stats.table.loading')}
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
