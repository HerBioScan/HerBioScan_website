import { router } from '@inertiajs/react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Info } from 'lucide-react';
import React from 'react';
import styled, { useTheme } from 'styled-components';
import { withFrom } from '@/lib/backNavigation';
import { useTranslation } from '@/lib/i18n';
import { EmptyStateText, SectionHeading, typography } from '@/styles/shared';

// The "Leaf size over time" view of /species/{id}. Each dated sheet is one point: the average area of its
// measured whole leaves (a sheet is one specimen, so its leaves are not independent). Sheets collected
// before the cutoff year are "historical", the rest "recent"; a period's average is the mean of its
// sheets, and the change is the recent average against the historical one.

export interface TrendPeriod {
    key: 'historical' | 'recent';
    from: number | null;
    to: number | null;
    sheets: number;
    leaves: number;
    avg_area: number | null;
}

export interface TrendSheet {
    sheet_id: number;
    collected: string;
    year: number;
    leaves: number;
    avg_area: number;
    avg_perimeter: number | null;
}

export interface LeafTrendData {
    split: number | null;
    undated: number;
    periods: TrendPeriod[];
    change: { area: number; area_pct: number | null } | null;
    sheets: TrendSheet[];
}

// Below this many sheets in a period, the change is between single plants rather than over time.
const FEW_SHEETS = 3;

const W = 1100;
const H = 230;
const M = { top: 22, right: 14, bottom: 26, left: 50 };

const Panel = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    padding: 1.25rem;
    border-radius: 0.9rem;
    background: ${(p) => p.theme.cardBg};
`;

const Cards = styled.div`
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.9rem;

    @media (max-width: 900px) {
        grid-template-columns: minmax(0, 1fr);
    }
`;

const Card = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.9rem 1rem;
    border-radius: 0.6rem;
    background: ${(p) => p.theme.background};

    label {
        font-size: ${typography.sizes.labelTiny};
        font-weight: ${typography.weights.extrabold};
        text-transform: uppercase;
        letter-spacing: 0.02em;
        color: ${(p) => p.theme.mutedText};
    }

    strong {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 1.15rem;
        font-weight: ${typography.weights.extrabold};
        color: ${(p) => p.theme.text};
        font-variant-numeric: tabular-nums;
    }

    small {
        font-size: 0.8rem;
        color: ${(p) => p.theme.mutedText};
        font-variant-numeric: tabular-nums;
    }
`;

const ChartBox = styled.div`
    position: relative;

    svg {
        display: block;
        width: 100%;
        height: auto;
        overflow: visible;
    }
`;

const Tooltip = styled.div`
    position: absolute;
    pointer-events: none;
    transform: translate(-50%, calc(-100% - 10px));
    padding: 0.4rem 0.6rem;
    border-radius: 0.5rem;
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.mutedText}40;
    box-shadow: 0 4px 14px #0002;
    font-size: 0.75rem;
    color: ${(p) => p.theme.text};
    white-space: nowrap;
    font-variant-numeric: tabular-nums;

    span {
        display: block;
        color: ${(p) => p.theme.mutedText};
    }
`;

const Note = styled.p`
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin: 0;
    font-size: 0.8rem;
    color: ${(p) => p.theme.mutedText};

    svg {
        flex: none;
        margin-top: 0.1rem;
    }
`;

const Details = styled.details`
    summary {
        cursor: pointer;
        font-size: 0.8rem;
        font-weight: ${typography.weights.extrabold};
        color: ${(p) => p.theme.mutedText};
    }

    table {
        width: 100%;
        margin-top: 0.75rem;
        border-collapse: collapse;
        font-size: 0.8rem;
        font-variant-numeric: tabular-nums;
        color: ${(p) => p.theme.text};
    }

    th,
    td {
        text-align: left;
        padding: 0.5rem 0.6rem;
        border-bottom: 1px solid ${(p) => p.theme.mutedText}25;
    }

    th {
        font-weight: ${typography.weights.extrabold};
        color: ${(p) => p.theme.mutedText};
    }

    tbody tr {
        cursor: pointer;
    }

    tbody tr:hover {
        background: ${(p) => p.theme.background};
    }
`;

/** A round step that splits `span` into about `parts` pieces. */
function niceStep(span: number, parts: number): number {
    const raw = span / parts;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    return (
        ([1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ??
            raw) ||
        1
    );
}

export function LeafTrend({ data }: { data: LeafTrendData }) {
    const { t } = useTranslation();
    const theme = useTheme();
    const [hover, setHover] = React.useState<TrendSheet | null>(null);
    const openSheet = (sheet: TrendSheet) =>
        router.visit(withFrom(`/plant-details?sheet_id=${sheet.sheet_id}`));

    const heading = (
        <SectionHeading>
            <span>{t('speciesDetail.leafTrend.heading')}</span>
        </SectionHeading>
    );

    if (data.split === null || data.periods.length < 2) {
        return (
            <div id="leaf-trend">
                {heading}
                <EmptyStateText>
                    {t('speciesDetail.leafTrend.noData')}
                </EmptyStateText>
            </div>
        );
    }

    const split = data.split;
    const area = (value: number | null) =>
        value === null ? '—' : `${value.toFixed(2)} cm²`;
    const count = (n: number, key: 'sheets' | 'leaves') =>
        t(`speciesDetail.leafTrend.${key}${n === 1 ? 'One' : ''}`, { n });

    // x: collection years with five years' room each side; y: from 0 to just above the largest sheet average
    const years = data.sheets.map((sheet) => sheet.year);
    const x0 = Math.min(...years, split) - 5;
    const x1 = Math.max(...years, split) + 5;
    const xStep = Math.ceil((x1 - x0) / 4 / 5) * 5;
    const xTicks = [
        ...Array.from(
            { length: Math.ceil((x1 - x0) / xStep) },
            (_, i) => x0 + i * xStep,
        ),
        x1,
    ];
    const yStep = niceStep(
        Math.max(...data.sheets.map((sheet) => sheet.avg_area)) * 1.02,
        4,
    );
    const yMax =
        Math.ceil(
            (Math.max(...data.sheets.map((sheet) => sheet.avg_area)) * 1.02) /
                yStep,
        ) * yStep;
    const yTicks = Array.from(
        { length: Math.round(yMax / yStep) + 1 },
        (_, i) => +(i * yStep).toFixed(6),
    );
    const sx = (year: number) =>
        M.left + ((year - x0) / (x1 - x0)) * (W - M.left - M.right);
    const sy = (value: number) =>
        H - M.bottom - (value / yMax) * (H - M.top - M.bottom);
    // a sheet sits at its collection date, not only its year
    const sxDate = (sheet: TrendSheet) => {
        const date = new Date(sheet.collected);
        const start = Date.UTC(sheet.year, 0, 1);
        return sx(
            sheet.year +
                (date.getTime() - start) /
                    (Date.UTC(sheet.year + 1, 0, 1) - start),
        );
    };

    const [historical, recent] = data.periods;
    const span = (period: TrendPeriod) =>
        period.from === null
            ? ''
            : period.from === period.to
              ? `${period.from}`
              : `${period.from}–${period.to}`;
    const change = data.change;
    const ChangeIcon =
        !change || change.area === 0
            ? ArrowRight
            : change.area > 0
              ? ArrowUpRight
              : ArrowDownRight;
    const grid = {
        stroke: theme.mutedText,
        strokeOpacity: 0.25,
        strokeDasharray: '3 3',
    };

    return (
        <div id="leaf-trend">
            {heading}
            <Panel>
                <Cards>
                    {data.periods.map((period) => (
                        <Card key={period.key}>
                            <label>
                                {t(`speciesDetail.leafTrend.${period.key}`, {
                                    year: split,
                                })}
                            </label>
                            <strong>{area(period.avg_area)}</strong>
                            <small>
                                {period.sheets === 0
                                    ? t('speciesDetail.leafTrend.noSheets')
                                    : `${count(period.sheets, 'sheets')} · ${count(period.leaves, 'leaves')} · ${span(period)}`}
                            </small>
                        </Card>
                    ))}
                    <Card>
                        <label>{t('speciesDetail.leafTrend.change')}</label>
                        <strong>
                            {change && (
                                <ChangeIcon size={18} aria-hidden="true" />
                            )}
                            {change?.area_pct == null
                                ? '—'
                                : `${change.area_pct > 0 ? '+' : ''}${change.area_pct.toFixed(1)}%`}
                        </strong>
                        <small>
                            {change === null
                                ? t('speciesDetail.leafTrend.noChange')
                                : t(
                                      `speciesDetail.leafTrend.${change.area === 0 ? 'same' : change.area > 0 ? 'bigger' : 'smaller'}`,
                                  )}
                        </small>
                    </Card>
                </Cards>

                <ChartBox>
                    <svg
                        viewBox={`0 0 ${W} ${H}`}
                        role="img"
                        aria-label={t('speciesDetail.leafTrend.chartAlt')}
                        onMouseLeave={() => setHover(null)}
                    >
                        {/* dashed grid, both ways */}
                        {yTicks.map((value) => (
                            <g key={`y${value}`}>
                                <line
                                    x1={M.left}
                                    x2={W - M.right}
                                    y1={sy(value)}
                                    y2={sy(value)}
                                    {...grid}
                                />
                                <text
                                    x={M.left - 6}
                                    y={sy(value)}
                                    dy="0.32em"
                                    textAnchor="end"
                                    fontSize={10}
                                    fill={theme.mutedText}
                                >
                                    {value} cm²
                                </text>
                            </g>
                        ))}
                        {xTicks.map((year) => (
                            <g key={`x${year}`}>
                                <line
                                    x1={sx(year)}
                                    x2={sx(year)}
                                    y1={M.top}
                                    y2={H - M.bottom}
                                    {...grid}
                                />
                                <text
                                    x={sx(year)}
                                    y={H - M.bottom + 15}
                                    textAnchor="middle"
                                    fontSize={10}
                                    fill={theme.mutedText}
                                >
                                    {year}
                                </text>
                            </g>
                        ))}
                        <line
                            x1={M.left}
                            x2={W - M.right}
                            y1={H - M.bottom}
                            y2={H - M.bottom}
                            stroke={theme.mutedText}
                            strokeOpacity={0.6}
                        />
                        <line
                            x1={M.left}
                            x2={M.left}
                            y1={M.top}
                            y2={H - M.bottom}
                            stroke={theme.mutedText}
                            strokeOpacity={0.6}
                        />

                        {/* the cutoff */}
                        <line
                            x1={sx(split)}
                            x2={sx(split)}
                            y1={M.top}
                            y2={H - M.bottom}
                            stroke={theme.mutedText}
                            strokeDasharray="4 3"
                        />
                        <text
                            x={sx(split)}
                            y={M.top - 6}
                            textAnchor="middle"
                            fontSize={10}
                            fill={theme.mutedText}
                        >
                            {split}
                        </text>

                        {/* each period's average, across its side of the cutoff */}
                        {[
                            { period: historical, from: x0, to: split },
                            { period: recent, from: split, to: x1 },
                        ].map(({ period, from, to }) =>
                            period.avg_area === null ? null : (
                                <g key={period.key}>
                                    <line
                                        x1={sx(from)}
                                        x2={sx(to)}
                                        y1={sy(period.avg_area)}
                                        y2={sy(period.avg_area)}
                                        stroke={theme.text}
                                        strokeOpacity={0.55}
                                        strokeWidth={1.5}
                                        strokeDasharray="5 3"
                                    />
                                    <text
                                        x={sx(from) + 5}
                                        y={sy(period.avg_area) + 13}
                                        fontSize={10}
                                        fill={theme.text}
                                    >
                                        {t('speciesDetail.leafTrend.avgLabel', {
                                            area: area(period.avg_area),
                                        })}
                                    </text>
                                </g>
                            ),
                        )}

                        {/* one dot per sheet, with a hit target larger than the dot */}
                        {data.sheets.map((sheet) => (
                            <g
                                key={sheet.sheet_id}
                                onMouseEnter={() => setHover(sheet)}
                                onClick={() => openSheet(sheet)}
                                style={{ cursor: 'pointer' }}
                            >
                                <circle
                                    cx={sxDate(sheet)}
                                    cy={sy(sheet.avg_area)}
                                    r={
                                        hover?.sheet_id === sheet.sheet_id
                                            ? 6
                                            : 4.5
                                    }
                                    fill={theme.accent}
                                    stroke={theme.cardBg}
                                    strokeWidth={2}
                                />
                                <circle
                                    cx={sxDate(sheet)}
                                    cy={sy(sheet.avg_area)}
                                    r={14}
                                    fill="transparent"
                                />
                            </g>
                        ))}
                    </svg>

                    {hover && (
                        <Tooltip
                            style={{
                                left: `${(sxDate(hover) / W) * 100}%`,
                                top: `${(sy(hover.avg_area) / H) * 100}%`,
                            }}
                        >
                            <strong>
                                {t('speciesDetail.leafTrend.sheet', {
                                    id: hover.sheet_id,
                                })}
                            </strong>
                            <span>{hover.collected}</span>
                            <span>
                                {area(hover.avg_area)} ·{' '}
                                {count(hover.leaves, 'leaves')}
                            </span>
                        </Tooltip>
                    )}
                </ChartBox>

                <Note>
                    <Info size={14} aria-hidden="true" />
                    <span>
                        {t('speciesDetail.leafTrend.note')}
                        {Math.min(historical.sheets, recent.sheets) <
                            FEW_SHEETS &&
                            ` ${t('speciesDetail.leafTrend.fewSheets', { min: FEW_SHEETS })}`}
                        {data.undated > 0 &&
                            ` ${t(data.undated === 1 ? 'speciesDetail.leafTrend.undatedOne' : 'speciesDetail.leafTrend.undated', { n: data.undated })}`}
                    </span>
                </Note>

                <Details>
                    <summary>{t('speciesDetail.leafTrend.showTable')}</summary>
                    <table>
                        <thead>
                            <tr>
                                <th>
                                    {t('speciesDetail.leafTrend.colCollected')}
                                </th>
                                <th>{t('speciesDetail.leafTrend.colArea')}</th>
                                <th>
                                    {t('speciesDetail.leafTrend.colPerimeter')}
                                </th>
                                <th>
                                    {t('speciesDetail.leafTrend.colLeaves')}
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.sheets.map((sheet) => (
                                <tr
                                    key={sheet.sheet_id}
                                    onClick={() => openSheet(sheet)}
                                    title={t('speciesDetail.leafTrend.sheet', {
                                        id: sheet.sheet_id,
                                    })}
                                >
                                    <td>{sheet.collected}</td>
                                    <td>{sheet.avg_area}</td>
                                    <td>{sheet.avg_perimeter ?? '—'}</td>
                                    <td>{sheet.leaves}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Details>
            </Panel>
        </div>
    );
}
