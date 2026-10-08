import React, { useEffect, useState } from 'react';
import styled, { useTheme } from 'styled-components';
import { router } from '@inertiajs/react';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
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
import { Database, MapPin, MapPinOff, Image } from 'lucide-react';
import {
    ChartCard,
    FilterLabel,
    FilterPanel as FilterBar,
    MainContent,
    PageContainer,
    PageHeader,
    typography,
} from '@/styles/shared';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';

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

const PaginationBar = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 1.25rem;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(p) => p.theme.text};
`;

const PageBtn = styled.button<{ $active?: boolean }>`
    background: ${(p) => (p.$active ? p.theme.accent : p.theme.background)};
    color: ${(p) => (p.$active ? '#fff' : p.theme.text)};
    border: 1.5px solid
        ${(p) => (p.$active ? p.theme.accent : p.theme.mutedText + '60')};
    border-radius: 8px;
    padding: 0.5rem 1rem;
    cursor: pointer;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    transition:
        background 0.15s,
        color 0.15s;
    &:hover:not(:disabled) {
        background: ${(p) => p.theme.accent};
        color: #fff;
        border-color: ${(p) => p.theme.accent};
    }
    &:disabled {
        opacity: 0.3;
        cursor: default;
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
    const [loading, setLoading] = useState(true);
    // allCountries is populated once from the first response and never replaced,
    // so the dropdown list stays stable while filter re-fetches happen.
    const [allCountries, setAllCountries] = useState<string[]>([]);
    const [selectedCountry, setSelectedCountry] = useState('');
    const [coordsFilter, setCoordsFilter] = useState<
        'all' | 'with' | 'without'
    >('all');

    const [tableData, setTableData] = useState<any[]>([]);
    const [tableTotal, setTableTotal] = useState(0);
    const [tablePage, setTablePage] = useState(1);
    const [tablePages, setTablePages] = useState(1);
    const [tableLoading, setTableLoading] = useState(true);

    const [sortCol, setSortCol] = useState<string | null>(null);
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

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
        if (coordsFilter !== 'all') params.has_coords = coordsFilter;

        axios
            .get('/stats-data', { params })
            .then((res) => {
                setData(res.data);
                // Only store the countries list from the first fetch; it's always
                // unfiltered on the backend so there's no point re-setting it.
                setAllCountries((prev) =>
                    prev.length > 0 ? prev : (res.data.all_countries ?? []),
                );
                setLoading(false);
            })
            .catch((err) => {
                console.error('Failed to load stats data', err);
                setLoading(false);
            });
        // Re-fetch whenever either filter changes
        // Re-fetch whenever either filter changes
    }, [selectedCountry, coordsFilter]);

    useEffect(() => {
        setTableLoading(true);
        const params: Record<string, string> = { page: String(tablePage) };
        if (selectedCountry) params.country = selectedCountry;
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
    }, [selectedCountry, coordsFilter, tablePage, sortCol, sortDir]);

    // Reset to page 1 when filters change
    useEffect(() => {
        setTablePage(1);
    }, [selectedCountry, coordsFilter]);

    const isFiltered = selectedCountry !== '' || coordsFilter !== 'all';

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
    const collectorData = data ? toNameCountArray(data.by_collector) : [];
    const countryData = data ? toNameCountArray(data.by_country) : [];

    const coordPieData = data
        ? [
              { name: 'With Coords', value: data.with_coords },
              { name: 'Missing Coords', value: data.no_coords },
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
                        <StatIcon $color={ACCENT}>
                            <MapPin size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : (data?.with_coords.toLocaleString() ??
                                      '—')}
                            </StatValue>
                            <StatLabel>{t('stats.cards.withCoords')}</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon $color="#e05252">
                            <MapPinOff size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : (data?.no_coords.toLocaleString() ??
                                      '—')}
                            </StatValue>
                            <StatLabel>{t('stats.cards.missingCoords')}</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon $color={GOLD}>
                            <Image size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : (data?.with_images.toLocaleString() ??
                                      '—')}
                            </StatValue>
                            <StatLabel>{t('stats.cards.withImages')}</StatLabel>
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

                {/* Full-width species chart */}
                <ChartCard>
                    <ChartTitle>{t('stats.charts.topSpecies')}</ChartTitle>
                    {loading ? (
                        <Skeleton />
                    ) : (
                        <ResponsiveContainer
                            width="100%"
                            height={Math.max(300, speciesData.length * 50)}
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

                <ChartsGrid>
                    <ChartCard>
                        <ChartTitle>{t('stats.charts.topCollectors')}</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer
                                width="100%"
                                height={Math.max(
                                    300,
                                    collectorData.length * 36,
                                )}
                            >
                                <BarChart
                                    layout="vertical"
                                    data={collectorData}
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
                                height={Math.max(300, countryData.length * 36)}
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
                                        width={100}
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
                    <PaginationBar>
                        <span>
                            {t('stats.pagination.page')}{' '}
                            <span
                                style={{
                                    color: theme.accent,
                                    fontSize: typography.sizes.large,
                                }}
                            >
                                {tablePage}
                            </span>{' '}
                            {t('stats.pagination.of')}{' '}
                            <span
                                style={{
                                    color: theme.accent,
                                    fontSize: typography.sizes.large,
                                }}
                            >
                                {tablePages}
                            </span>
                            <span
                                style={{
                                    color: theme.mutedText,
                                    fontWeight: 400,
                                    marginLeft: '0.5rem',
                                    fontSize: typography.sizes.small,
                                }}
                            >
                                {t('stats.pagination.records', {
                                    n: tableTotal.toLocaleString(),
                                })}
                            </span>
                        </span>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <PageBtn
                                onClick={() => setTablePage(1)}
                                disabled={tablePage === 1}
                            >
                                {t('stats.pagination.first')}
                            </PageBtn>
                            <PageBtn
                                onClick={() => setTablePage((p) => p - 1)}
                                disabled={tablePage === 1}
                            >
                                {t('stats.pagination.prev')}
                            </PageBtn>
                            <PageBtn
                                onClick={() => setTablePage((p) => p + 1)}
                                disabled={tablePage === tablePages}
                            >
                                {t('stats.pagination.next')}
                            </PageBtn>
                            <PageBtn
                                onClick={() => setTablePage(tablePages)}
                                disabled={tablePage === tablePages}
                            >
                                {t('stats.pagination.last')}
                            </PageBtn>
                        </div>
                    </PaginationBar>
                </FullWidthChartCard>
                <AppFooter />
            </StatsMainContent>
        </PageContainer>
    );
}
