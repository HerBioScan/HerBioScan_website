import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import axios from 'axios';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    AreaChart,
    Area,
    PieChart,
    Pie,
    Cell,
    Legend,
} from 'recharts';
import { Database, MapPin, MapPinOff, Image } from 'lucide-react';

const PageContainer = styled.div`
    display: flex;
    background: ${(p) => p.theme.background};
    min-height: 100vh;
    width: 100%;
`;

const MainContent = styled.main`
    flex: 1;
    padding: 2.5rem;
    display: flex;
    flex-direction: column;
    gap: 2rem;
    min-width: 0;
    box-sizing: border-box;
    overflow-y: auto;
`;

const PageHeader = styled.header`
    padding: 0.5rem 0 0.5rem 0;
    h1 {
        font-size: 2.25rem;
        font-weight: 800;
        color: ${(p) => p.theme.brandText};
        margin: 0;
        span {
            color: ${(p) => p.theme.accent};
        }
    }
    p {
        color: ${(p) => p.theme.mutedText};
        font-size: 0.75rem;
        letter-spacing: 0.15em;
        text-transform: uppercase;
        font-weight: 700;
        margin-top: 0.25rem;
    }
`;

const StatGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 1.25rem;
`;

const StatCard = styled.div`
    background: ${(p) => p.theme.sidebar};
    border-radius: 1rem;
    padding: 1.5rem;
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
    gap: 2px;
`;

const StatValue = styled.span`
    font-size: 1.6rem;
    font-weight: 800;
    color: ${(p) => p.theme.text};
    line-height: 1;
`;

const StatLabel = styled.span`
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: ${(p) => p.theme.text}88;
`;

const ChartsGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(480px, 1fr));
    gap: 1.5rem;
`;

const FullWidthChartCard = styled.div`
    background: ${(p) => p.theme.sidebar};
    border-radius: 1rem;
    padding: 1.75rem;
    border: 1px solid ${(p) => p.theme.background};
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
`;

const ChartCard = styled.div`
    background: ${(p) => p.theme.sidebar};
    border-radius: 1rem;
    padding: 1.75rem;
    border: 1px solid ${(p) => p.theme.background};
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
`;

const ChartTitle = styled.h3`
    font-size: 0.85rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: ${(p) => p.theme.text}99;
    margin: 0;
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

const FilterBar = styled.div`
    display: flex;
    align-items: center;
    gap: 1.5rem;
    background: ${(p) => p.theme.sidebar};
    border-radius: 1rem;
    padding: 1rem 1.5rem;
    border: 1px solid ${(p) => p.theme.background};
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
    flex-wrap: wrap;
`;

const FilterGroup = styled.div`
    display: flex;
    align-items: center;
    gap: 0.625rem;
`;

const FilterLabel = styled.span`
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: ${(p) => p.theme.text}88;
    white-space: nowrap;
`;

const FilterSelect = styled.select`
    font-size: 0.85rem;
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
    font-size: 0.78rem;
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
    font-size: 0.75rem;
    font-weight: 700;
    color: ${(p) => p.theme.accent};
    background: none;
    border: none;
    cursor: pointer;
    margin-left: auto;
    padding: 0.35rem 0;
    text-decoration: underline;
    &:hover {
        opacity: 0.7;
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

export default function StatsPage() {
    const [data, setData] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    // allCountries is populated once from the first response and never replaced,
    // so the dropdown list stays stable while filter re-fetches happen.
    const [allCountries, setAllCountries] = useState<string[]>([]);
    const [selectedCountry, setSelectedCountry] = useState('');
    const [coordsFilter, setCoordsFilter] = useState<
        'all' | 'with' | 'without'
    >('all');

    useEffect(() => {
        setLoading(true);
        // Build params object — omit keys that have no value so the URL stays clean
        const params: Record<string, string> = {};
        if (selectedCountry) params.country = selectedCountry;
        if (coordsFilter !== 'all') params.has_coords = coordsFilter;

        axios.get('/stats-data', { params }).then((res) => {
            setData(res.data);
            // Only store the countries list from the first fetch; it's always
            // unfiltered on the backend so there's no point re-setting it.
            setAllCountries((prev) =>
                prev.length > 0 ? prev : (res.data.all_countries ?? []),
            );
            setLoading(false);
        });
        // Re-fetch whenever either filter changes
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
            <MainContent>
                <PageHeader>
                    <h1>
                        Herbarium <span>Statistics</span>
                    </h1>
                    <p>Insights and trends across the digitised collection</p>
                </PageHeader>

                <FilterBar>
                    <FilterGroup>
                        <FilterLabel>Country</FilterLabel>
                        <FilterSelect
                            value={selectedCountry}
                            onChange={(e) => setSelectedCountry(e.target.value)}
                        >
                            <option value="">All countries</option>
                            {allCountries.map((c) => (
                                <option key={c} value={c}>
                                    {c}
                                </option>
                            ))}
                        </FilterSelect>
                    </FilterGroup>

                    <FilterGroup>
                        <FilterLabel>Coordinates</FilterLabel>
                        <ToggleGroup>
                            <ToggleBtn
                                $active={coordsFilter === 'all'}
                                onClick={() => setCoordsFilter('all')}
                            >
                                All
                            </ToggleBtn>
                            <ToggleBtn
                                $active={coordsFilter === 'with'}
                                onClick={() => setCoordsFilter('with')}
                            >
                                With
                            </ToggleBtn>
                            <ToggleBtn
                                $active={coordsFilter === 'without'}
                                onClick={() => setCoordsFilter('without')}
                            >
                                Without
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
                            Clear filters
                        </ClearBtn>
                    )}
                </FilterBar>

                <StatGrid>
                    <StatCard>
                        <StatIcon $color={ACCENT}>
                            <Database size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading ? '—' : data?.total.toLocaleString()}
                            </StatValue>
                            <StatLabel>Total Entries</StatLabel>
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
                                    : data?.with_coords.toLocaleString()}
                            </StatValue>
                            <StatLabel>With Coordinates</StatLabel>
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
                                    : data?.no_coords.toLocaleString()}
                            </StatValue>
                            <StatLabel>Missing Coordinates</StatLabel>
                        </StatInfo>
                        .
                    </StatCard>

                    <StatCard>
                        <StatIcon $color={GOLD}>
                            <Image size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>
                                {loading
                                    ? '—'
                                    : data?.with_images.toLocaleString()}
                            </StatValue>
                            <StatLabel>With Images</StatLabel>
                        </StatInfo>
                    </StatCard>
                </StatGrid>

                {/* Full-width area chart for collection timeline */}
                <FullWidthChartCard>
                    <ChartTitle>Collection Activity Over Time</ChartTitle>
                    {loading ? (
                        <Skeleton />
                    ) : (
                        <AreaChart
                            responsive
                            style={{ width: '100%', aspectRatio: 3 }}
                            data={collectionYearData}
                            margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                        >
                            <defs>
                                <linearGradient
                                    id="collectionGradient"
                                    x1="0"
                                    y1="0"
                                    x2="0"
                                    y2="1"
                                >
                                    <stop
                                        offset="5%"
                                        stopColor={ACCENT}
                                        stopOpacity={0.3}
                                    />
                                    <stop
                                        offset="95%"
                                        stopColor={ACCENT}
                                        stopOpacity={0}
                                    />
                                </linearGradient>
                            </defs>
                            <CartesianGrid
                                strokeDasharray="3 3"
                                stroke="#00000010"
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
                                labelFormatter={(label) => `Year: ${label}`}
                                formatter={(value: number) => [
                                    value,
                                    'Specimens collected',
                                ]}
                            />
                            <Area
                                type="monotone"
                                dataKey="count"
                                stroke={ACCENT}
                                strokeWidth={2.5}
                                fill="url(#collectionGradient)"
                                dot={false}
                                activeDot={{ r: 5 }}
                            />
                        </AreaChart>
                    )}
                </FullWidthChartCard>

                <ChartsGrid>
                    <ChartCard>
                        <ChartTitle>Top 10 Families</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer width="100%" height={220}>
                                <BarChart
                                    layout="vertical"
                                    data={familyData}
                                    margin={{
                                        top: 4,
                                        right: 16,
                                        left: 8,
                                        bottom: 0,
                                    }}
                                >
                                    <CartesianGrid
                                        strokeDasharray="3 3"
                                        stroke="#00000010"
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
                                        width={110}
                                    />
                                    <Tooltip />
                                    <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                                        {familyData.map((_, i) => (
                                            <Cell
                                                key={i}
                                                fill={
                                                    FAMILY_COLORS[
                                                        i % FAMILY_COLORS.length
                                                    ]
                                                }
                                            />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard>

                    <ChartCard>
                        <ChartTitle>Top 10 Collectors</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer width="100%" height={220}>
                                <BarChart
                                    layout="vertical"
                                    data={collectorData}
                                    margin={{
                                        top: 4,
                                        right: 16,
                                        left: 8,
                                        bottom: 0,
                                    }}
                                >
                                    <CartesianGrid
                                        strokeDasharray="3 3"
                                        stroke="#00000010"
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
                                    <Tooltip />
                                    <Bar
                                        dataKey="count"
                                        fill={ACCENT}
                                        radius={[0, 4, 4, 0]}
                                    />
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard>

                    <ChartCard>
                        <ChartTitle>Specimens by Country</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer width="100%" height={220}>
                                <BarChart
                                    layout="vertical"
                                    data={countryData}
                                    margin={{
                                        top: 4,
                                        right: 16,
                                        left: 8,
                                        bottom: 0,
                                    }}
                                >
                                    <CartesianGrid
                                        strokeDasharray="3 3"
                                        stroke="#00000010"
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
                                    <Tooltip />
                                    <Bar
                                        dataKey="count"
                                        fill={GOLD}
                                        radius={[0, 4, 4, 0]}
                                    />
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard>

                    <ChartCard>
                        <ChartTitle>Coordinate Coverage</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer width="100%" height={220}>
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
                                        formatter={(v: number) =>
                                            v.toLocaleString()
                                        }
                                    />
                                    <Legend
                                        iconType="circle"
                                        iconSize={10}
                                        formatter={(value) => (
                                            <span
                                                style={{ fontSize: '0.8rem' }}
                                            >
                                                {value}
                                            </span>
                                        )}
                                    />
                                </PieChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard>
                </ChartsGrid>
            </MainContent>
        </PageContainer>
    );
}
