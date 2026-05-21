import React, { useEffect, useState } from "react";
import styled from "styled-components";
import { AppSidebar } from "@/components/app-sidebar";
import axios from "axios";
import {
    BarChart,
    Bar,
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
} from "recharts";
import { Database, MapPin, MapPinOff, Image } from "lucide-react";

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
        font-size: 1.875rem;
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
        0%, 100% { opacity: 1; }
        50% { opacity: 0.4; }
    }
`;

const FAMILY_COLORS = [
    "#5d7356", "#c48b32", "#7b9e6b", "#d4a853", "#4a5e41",
    "#b07a2c", "#8fad7e", "#e0b96e", "#3d5236", "#9a6a24",
];
const ACCENT = "#5d7356";
const GOLD = "#c48b32";

function toYearArray(obj: Record<string, number>) {
    return Object.entries(obj).map(([year, count]) => ({ year, count }));
}

export default function StatsPage() {
    const [data, setData] = useState<any>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        axios.get("/stats-data").then((res) => {
            setData(res.data);
            setLoading(false);
        });
    }, []);

    const collectionYearData = data ? toYearArray(data.by_collection_year) : [];
    const addedYearData = data ? toYearArray(data.by_added_year) : [];
    const familyData = data
        ? Object.entries(data.by_family as Record<string, number>).map(
              ([name, count]) => ({ name, count })
          )
        : [];

    const coordPieData = data
        ? [
              { name: "With Coords", value: data.with_coords },
              { name: "Missing Coords", value: data.no_coords },
          ]
        : [];

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <PageHeader>
                    <h1>Herbarium <span>Statistics</span></h1>
                    <p>Insights and trends across the digitised collection</p>
                </PageHeader>

                <StatGrid>
                    <StatCard>
                        <StatIcon $color={ACCENT}>
                            <Database size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>{loading ? "—" : data?.total.toLocaleString()}</StatValue>
                            <StatLabel>Total Entries</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon $color={ACCENT}>
                            <MapPin size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>{loading ? "—" : data?.with_coords.toLocaleString()}</StatValue>
                            <StatLabel>With Coordinates</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon $color="#e05252">
                            <MapPinOff size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>{loading ? "—" : data?.no_coords.toLocaleString()}</StatValue>
                            <StatLabel>Missing Coordinates</StatLabel>
                        </StatInfo>
                    </StatCard>

                    <StatCard>
                        <StatIcon $color={GOLD}>
                            <Image size={20} />
                        </StatIcon>
                        <StatInfo>
                            <StatValue>{loading ? "—" : data?.with_images.toLocaleString()}</StatValue>
                            <StatLabel>With Images</StatLabel>
                        </StatInfo>
                    </StatCard>
                </StatGrid>

                <ChartsGrid>
                    <ChartCard>
                        <ChartTitle>Sheets by Collection Year</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer width="100%" height={220}>
                                <BarChart data={collectionYearData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#00000010" />
                                    <XAxis dataKey="year" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                                    <YAxis tick={{ fontSize: 11 }} />
                                    <Tooltip />
                                    <Bar dataKey="count" fill={ACCENT} radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard>

                    <ChartCard>
                        <ChartTitle>Sheets Added to Database by Year</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer width="100%" height={220}>
                                <LineChart data={addedYearData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#00000010" />
                                    <XAxis dataKey="year" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                                    <YAxis tick={{ fontSize: 11 }} />
                                    <Tooltip />
                                    <Line
                                        type="monotone"
                                        dataKey="count"
                                        stroke={GOLD}
                                        strokeWidth={2.5}
                                        dot={{ r: 3, fill: GOLD }}
                                        activeDot={{ r: 5 }}
                                    />
                                </LineChart>
                            </ResponsiveContainer>
                        )}
                    </ChartCard>

                    <ChartCard>
                        <ChartTitle>Top 10 Families</ChartTitle>
                        {loading ? (
                            <Skeleton />
                        ) : (
                            <ResponsiveContainer width="100%" height={220}>
                                <BarChart
                                    layout="vertical"
                                    data={familyData}
                                    margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                                >
                                    <CartesianGrid strokeDasharray="3 3" stroke="#00000010" horizontal={false} />
                                    <XAxis type="number" tick={{ fontSize: 11 }} />
                                    <YAxis
                                        type="category"
                                        dataKey="name"
                                        tick={{ fontSize: 11 }}
                                        width={110}
                                    />
                                    <Tooltip />
                                    <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                                        {familyData.map((_, i) => (
                                            <Cell key={i} fill={FAMILY_COLORS[i % FAMILY_COLORS.length]} />
                                        ))}
                                    </Bar>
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
                                    <Tooltip formatter={(v: number) => v.toLocaleString()} />
                                    <Legend
                                        iconType="circle"
                                        iconSize={10}
                                        formatter={(value) => (
                                            <span style={{ fontSize: "0.8rem" }}>{value}</span>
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
