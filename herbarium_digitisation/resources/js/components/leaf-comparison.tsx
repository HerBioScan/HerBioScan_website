import { Link, router } from '@inertiajs/react';
import React from 'react';
import styled from 'styled-components';
import { withFrom } from '@/lib/backNavigation';
import { useTranslation } from '@/lib/i18n';
import { EmptyStateText, FilterPill, SectionHeading, typography } from '@/styles/shared';

// The "Leaf comparison" view of /species/{id}: the species' pipeline-segmented leaves, grouped by
// region (or country), two groups side by side; a country filter narrows the leaves first, so two
// regions of one country (Peninsular Malaysia and Sarawak) can be compared. Every leaf is cut out of
// its own sheet image with an SVG clipPath. Polygons are in the pixel frame of the analysed image (frame_width x frame_height),
// the frame the image endpoint serves, exactly as on the segmentation review page, so the image and
// the outline share one coordinate system. All leaves are drawn at one scale (px per cm), so a 10 cm
// leaf is twice as long as a 5 cm one, within a group and across the two groups.

export interface ComparisonLeaf {
    component_id: number;
    sheet_id: number;
    component_type: 'leaf_whole' | 'leaf_partial';
    country: string | null;
    region: string | null;
    locality: string | null;
    collection_year: number | null;
    // Herbascan's mask-based measurement (plant_measurements); null when the leaf has none
    measured: boolean;
    area_cm2: number | null;
    perimeter_cm: number | null;
    aspect_ratio: number | null;
    // measured area / area of the drawn outline; far from 1 where the outline is only part of the mask
    outline_ratio: number | null;
    review_status: string | null;
    polygon: number[][] | null;
    image_url: string;
    frame_width: number | null;
    frame_height: number | null;
    px_per_cm: number | null;
}

export interface ComparisonStats {
    // measured whole leaves, and the sheets they sit on: what the statistics are over
    leaves: number;
    sheets: number;
    // whole leaves shown but left out of the statistics for having no measurement
    unmeasured: number;
    partial_leaves: number;
    // absent when the group has no whole leaf; null when no value was numeric
    avg_area?: number | null;
    avg_perimeter?: number | null;
    avg_aspect_ratio?: number | null;
    sd_area?: number | null;
    sd_perimeter?: number | null;
    sd_aspect_ratio?: number | null;
    min_area?: number | null;
    max_area?: number | null;
    min_perimeter?: number | null;
    max_perimeter?: number | null;
    min_aspect_ratio?: number | null;
    max_aspect_ratio?: number | null;
}

export interface ComparisonOption {
    value: string;
    leaves: number;
    sheets: number;
}

export interface LeafComparisonData {
    by: 'country' | 'region';
    // the secondary filter: only the leaves of sheets from this country
    country: string | null;
    partial: boolean;
    // false (default): each group's grid is up to 4 representative whole leaves; true: every leaf
    show_all: boolean;
    // whole leaves (and their sheets) with neither country nor region: segmented, but in no group
    unlocated: { leaves: number; sheets: number };
    options: Record<'country' | 'region', ComparisonOption[]>;
    selected: string[];
    // leaves: the grid; total: every leaf of the group (the statistics are over these, not over the grid)
    groups: { value: string; stats: ComparisonStats; leaves: ComparisonLeaf[]; total: number }[];
}

// Longest side of the largest cutout, in CSS px; every other leaf follows from the shared scale.
const CELL_PX = 168;
// A leaf whose measured area is more than this far from its outline's gets a warning: the outline is
// then only part of what Herbascan measured (a leaf split by a tape strip, say).
const OUTLINE_TOLERANCE = 0.1;
// Room kept around each outline, in cm, and the most CSS px one cm may take (all-tiny-leaves case).
const MARGIN_CM = 0.4;
export const MAX_PX_PER_CM = 60;
// Longest bar the scale bar may draw, in CSS px, and the lengths it picks from (cm).
const SCALE_BAR_MAX_PX = 150;
const SCALE_BAR_CM = [20, 10, 5, 2, 1, 0.5];

const Section = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
`;

const Controls = styled.div`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1rem;
`;

const ControlLabel = styled.span`
    font-size: ${typography.sizes.labelTiny};
    font-weight: ${typography.weights.extrabold};
    text-transform: uppercase;
    letter-spacing: ${typography.letterSpacing.label};
    color: ${(p) => p.theme.mutedText};
`;

const Select = styled.select`
    min-width: 11rem;
    padding: 0.4rem 0.75rem;
    border-radius: 0.6rem;
    border: 1px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.medium};
`;

const Columns = styled.div<{ $n: number }>`
    display: grid;
    grid-template-columns: repeat(${(p) => p.$n}, minmax(0, 1fr));
    gap: 1.75rem;
    align-items: start;

    @media (max-width: 1000px) {
        grid-template-columns: minmax(0, 1fr);
    }
`;

const Column = styled.section`
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
    container-type: inline-size;
`;

const ColumnHeader = styled.div`
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: 0.6rem;
    border-bottom: 2px solid ${(p) => p.theme.text};

    h3 {
        margin: 0;
        font-size: 1.5rem;
        font-weight: ${typography.weights.extrabold};
        color: ${(p) => p.theme.text};
    }
`;

const SummaryRow = styled.div`
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.6rem;

    /* a narrow column (1600 px screens, one group on a phone) keeps the labels on one line */
    @container (max-width: 820px) {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
`;

const Stat = styled.div`
    padding: 0.6rem 0.75rem;
    border-radius: 0.75rem;
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.mutedText}20;

    label {
        display: block;
        font-size: ${typography.sizes.labelTiny};
        font-weight: ${typography.weights.extrabold};
        text-transform: uppercase;
        letter-spacing: ${typography.letterSpacing.label};
        color: ${(p) => p.theme.mutedText};
    }

    strong {
        display: block;
        margin-top: 0.15rem;
        font-size: 1.05rem;
        color: ${(p) => p.theme.text};
        font-variant-numeric: tabular-nums;
    }

    small {
        display: block;
        color: ${(p) => p.theme.mutedText};
        font-size: 0.75rem;
        font-variant-numeric: tabular-nums;
    }
`;

const Note = styled.p`
    margin: 0;
    font-size: 0.8rem;
    color: ${(p) => p.theme.mutedText};
`;

const LeafGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(${CELL_PX + 24}px, 1fr));
    gap: 0.75rem;
`;

const Card = styled.article`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.6rem;
    border-radius: 0.9rem;
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.mutedText}20;
`;

const Stage = styled.div`
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    height: ${CELL_PX}px;
    border-radius: 0.6rem;
    background: ${(p) => p.theme.background};
    color: ${(p) => p.theme.mutedText};
    font-size: 0.8rem;
    text-align: center;
`;

const Badges = styled.div`
    position: absolute;
    top: 0.35rem;
    left: 0.35rem;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
`;

const Badge = styled.span<{ $warn?: boolean }>`
    padding: 0.1rem 0.45rem;
    border-radius: 1rem;
    background: ${(p) => (p.$warn ? '#b45309' : p.theme.accent)};
    color: #fff;
    font-size: 0.65rem;
    font-weight: ${typography.weights.extrabold};
    text-transform: uppercase;
`;

const Numbers = styled.div`
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.25rem;
    font-variant-numeric: tabular-nums;

    span {
        display: block;
        font-size: 0.65rem;
        white-space: nowrap;
        color: ${(p) => p.theme.mutedText};
    }

    strong {
        font-size: 0.85rem;
        color: ${(p) => p.theme.text};
        white-space: nowrap;
    }

    em {
        font-style: normal;
        font-size: 0.65rem;
        font-weight: normal;
        color: ${(p) => p.theme.mutedText};
    }
`;

const CardMeta = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    font-size: 0.75rem;
    color: ${(p) => p.theme.mutedText};

    a {
        color: ${(p) => p.theme.accent};
        font-weight: ${typography.weights.extrabold};
        text-decoration: none;
    }

    a:hover {
        text-decoration: underline;
    }
`;

const ScaleBarBox = styled.div`
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.2rem;
    font-size: 0.7rem;
    color: ${(p) => p.theme.mutedText};
`;

const pointsCache = new WeakMap<number[][], string>();
function polygonPoints(polygon: number[][]): string {
    let points = pointsCache.get(polygon);
    if (points === undefined) {
        points = polygon.map(([x, y]) => `${x},${y}`).join(' ');
        pointsCache.set(polygon, points);
    }
    return points;
}

/** The outline's bounding box padded by a fixed margin in cm, in frame pixels; null when the leaf cannot be drawn to scale. */
export function cutoutBox(leaf: ComparisonLeaf) {
    if (!leaf.polygon?.length || !leaf.px_per_cm || !leaf.frame_width || !leaf.frame_height) return null;
    const xs = leaf.polygon.map((p) => p[0]);
    const ys = leaf.polygon.map((p) => p[1]);
    const margin = MARGIN_CM * leaf.px_per_cm;
    const x = Math.min(...xs) - margin;
    const y = Math.min(...ys) - margin;
    const w = Math.max(...xs) + margin - x;
    const h = Math.max(...ys) + margin - y;
    return { x, y, w, h, wCm: w / leaf.px_per_cm, hCm: h / leaf.px_per_cm };
}

export const fmt = (value: number | null | undefined, digits: number) => (value == null ? '—' : value.toFixed(digits));

export function LeafCutout({ leaf, scale, label }: { leaf: ComparisonLeaf; scale: number; label: string }) {
    const clipId = `leaf-clip-${React.useId().replace(/[^a-zA-Z0-9]/g, '')}`;
    const box = cutoutBox(leaf);
    if (!box || !leaf.polygon) return null;

    const ppc = leaf.px_per_cm as number;
    return (
        <svg
            viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
            width={(box.w / ppc) * scale}
            height={(box.h / ppc) * scale}
            role="img"
            aria-label={label}
        >
            <defs>
                <clipPath id={clipId}>
                    <polygon points={polygonPoints(leaf.polygon)} />
                </clipPath>
            </defs>
            {/* the 3072 px preview, as on the review page: the SVG scales it to the full frame */}
            <image
                href={`${leaf.image_url}?w=3072`}
                x={0}
                y={0}
                width={leaf.frame_width as number}
                height={leaf.frame_height as number}
                preserveAspectRatio="none"
                clipPath={`url(#${clipId})`}
            />
            <polygon points={polygonPoints(leaf.polygon)} fill="none" stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        </svg>
    );
}

export function ScaleBar({ scale }: { scale: number }) {
    const { t } = useTranslation();
    const cm = SCALE_BAR_CM.find((length) => length * scale <= SCALE_BAR_MAX_PX) ?? SCALE_BAR_CM[SCALE_BAR_CM.length - 1];
    return (
        <ScaleBarBox>
            <svg width={cm * scale} height={8} aria-hidden="true">
                <rect x={0} y={3} width={cm * scale} height={2} fill="currentColor" />
                <rect x={0} y={0} width={1.5} height={8} fill="currentColor" />
                <rect x={cm * scale - 1.5} y={0} width={1.5} height={8} fill="currentColor" />
            </svg>
            <span>{t('speciesDetail.leafComparison.scaleBar', { cm })}</span>
        </ScaleBarBox>
    );
}

export function LeafComparison({ data, verifiedOnly, onToggleVerified }: { data: LeafComparisonData; verifiedOnly: boolean; onToggleVerified: () => void }) {
    const { t } = useTranslation();
    const sourceTooltip = t('speciesDetail.leafComparison.sourceTooltip');
    const choices = data.options[data.by];
    const hasRegions = data.options.region.length > 0 || data.by === 'region';

    // Reload with the given query changes, keeping the rest of the query string (verified, from, ...).
    const navigate = (change: (params: URLSearchParams) => void) => {
        const params = new URLSearchParams(window.location.search);
        change(params);
        const query = params.toString();
        router.get(`${window.location.pathname}${query ? `?${query}` : ''}`, {}, { preserveScroll: true });
    };
    const dropCompare = (params: URLSearchParams) =>
        [...params.keys()].filter((key) => key.startsWith('compare[')).forEach((key) => params.delete(key));
    const setCompare = (values: string[]) =>
        navigate((params) => {
            dropCompare(params);
            values.filter(Boolean).forEach((value) => params.append('compare[]', value));
        });
    const setBy = (by: 'country' | 'region') =>
        navigate((params) => {
            params.set('compare_by', by);
            dropCompare(params); // values of the other dimension would not match
        });
    const setCountry = (country: string) =>
        navigate((params) => {
            if (country) params.set('country', country);
            else params.delete('country');
            dropCompare(params); // the regions of another country are other ones
        });
    const togglePartial = () =>
        navigate((params) => {
            if (data.partial) params.delete('partial');
            else params.set('partial', '1');
        });
    const toggleShowAll = () =>
        navigate((params) => {
            if (data.show_all) params.delete('all');
            else params.set('all', '1');
        });

    // One scale for every cutout on the page, so the two columns can be compared by eye.
    const all = data.groups.flatMap((group) => group.leaves);
    const largest = Math.max(0, ...all.map((leaf) => cutoutBox(leaf)).map((box) => (box ? Math.max(box.wCm, box.hCm) : 0)));
    const scale = largest > 0 ? Math.min(CELL_PX / largest, MAX_PX_PER_CM) : MAX_PX_PER_CM;

    return (
        <Section id="leaf-comparison">
            <SectionHeading>
                <span>{t('speciesDetail.leafComparison.heading')}</span>
                <FilterPill $active={verifiedOnly} onClick={onToggleVerified}>
                    {t('speciesDetail.verifiedOnly')}
                </FilterPill>
            </SectionHeading>

            {choices.length === 0 && data.options.country.length === 0 && data.options.region.length === 0 ? (
                <EmptyStateText>
                    {data.unlocated.leaves > 0
                        ? t('speciesDetail.leafComparison.noLocation', { leaves: data.unlocated.leaves, sheets: data.unlocated.sheets })
                        : t('speciesDetail.leafComparison.noLeaves')}
                </EmptyStateText>
            ) : (
                <>
                    <Controls>
                        <ControlLabel>{t('speciesDetail.leafComparison.compareBy')}</ControlLabel>
                        {hasRegions && (
                            <FilterPill $active={data.by === 'region'} onClick={() => setBy('region')}>
                                {t('speciesDetail.leafComparison.region')}
                            </FilterPill>
                        )}
                        <FilterPill $active={data.by === 'country'} onClick={() => setBy('country')}>
                            {t('speciesDetail.leafComparison.country')}
                        </FilterPill>
                        {data.by === 'region' && data.options.country.length > 0 && (
                            <Select
                                aria-label={t('speciesDetail.leafComparison.countryFilter')}
                                value={data.country ?? ''}
                                onChange={(event) => setCountry(event.target.value)}
                            >
                                <option value="">{t('speciesDetail.leafComparison.allCountries')}</option>
                                {data.country && !data.options.country.some((choice) => choice.value === data.country) && (
                                    <option value={data.country}>{data.country}</option>
                                )}
                                {data.options.country.map((choice) => (
                                    <option key={choice.value} value={choice.value}>
                                        {choice.value} ({choice.leaves})
                                    </option>
                                ))}
                            </Select>
                        )}
                        {[0, 1].map((slot) => (
                            <Select
                                key={slot}
                                aria-label={t('speciesDetail.leafComparison.group', { n: slot + 1 })}
                                value={data.selected[slot] ?? ''}
                                onChange={(event) => {
                                    const next = [...data.selected];
                                    next[slot] = event.target.value;
                                    setCompare(next);
                                }}
                            >
                                {slot === 1 && <option value="">{t('speciesDetail.leafComparison.noSecondGroup')}</option>}
                                {/* a value typed into the URL that has no leaves is still listed, so the select shows it */}
                                {data.selected[slot] && !choices.some((choice) => choice.value === data.selected[slot]) && (
                                    <option value={data.selected[slot]}>{data.selected[slot]}</option>
                                )}
                                {choices.map((choice) => (
                                    <option key={choice.value} value={choice.value} disabled={data.selected[1 - slot] === choice.value}>
                                        {choice.value} ({choice.leaves})
                                    </option>
                                ))}
                            </Select>
                        ))}
                        <FilterPill $active={data.show_all} onClick={toggleShowAll}>
                            {t('speciesDetail.leafComparison.showAll')}
                        </FilterPill>
                        {/* partial leaves are only ever listed in the all-leaves grid */}
                        {data.show_all && (
                            <FilterPill $active={data.partial} onClick={togglePartial}>
                                {t('speciesDetail.leafComparison.includePartial')}
                            </FilterPill>
                        )}
                    </Controls>

                    {data.groups.length === 0 ? (
                        <EmptyStateText>{t('speciesDetail.leafComparison.pickGroup', { by: t(`speciesDetail.leafComparison.${data.by}`) })}</EmptyStateText>
                    ) : (
                        <Columns $n={data.groups.length}>
                            {data.groups.map((group) => {
                                const s = group.stats;
                                return (
                                    <Column key={group.value}>
                                        <ColumnHeader>
                                            <h3>{group.value}</h3>
                                            {group.leaves.length > 0 && <ScaleBar scale={scale} />}
                                        </ColumnHeader>

                                        {group.total === 0 ? (
                                            <EmptyStateText>{t('speciesDetail.leafComparison.noGroupLeaves', { value: group.value })}</EmptyStateText>
                                        ) : (
                                            <>
                                                <SummaryRow title={sourceTooltip}>
                                                    <Stat>
                                                        <label>{t('speciesDetail.leafComparison.leaves')}</label>
                                                        <strong>{s.leaves}</strong>
                                                        {s.partial_leaves > 0 && <small>{t('speciesDetail.leafComparison.partialCount', { n: s.partial_leaves })}</small>}
                                                    </Stat>
                                                    <Stat>
                                                        <label>{t('speciesDetail.leafComparison.sheets')}</label>
                                                        <strong>{s.sheets}</strong>
                                                    </Stat>
                                                    <Stat>
                                                        <label>{t('speciesDetail.leafComparison.area')}</label>
                                                        <strong>
                                                            {fmt(s.avg_area, 1)} ± {fmt(s.sd_area, 1)}
                                                        </strong>
                                                        <small>
                                                            {fmt(s.min_area, 1)}–{fmt(s.max_area, 1)}
                                                        </small>
                                                    </Stat>
                                                    <Stat>
                                                        <label>{t('speciesDetail.leafComparison.perimeter')}</label>
                                                        <strong>
                                                            {fmt(s.avg_perimeter, 1)} ± {fmt(s.sd_perimeter, 1)}
                                                        </strong>
                                                        <small>
                                                            {fmt(s.min_perimeter, 1)}–{fmt(s.max_perimeter, 1)}
                                                        </small>
                                                    </Stat>
                                                    <Stat>
                                                        <label>{t('speciesDetail.leafComparison.aspectRatio')}</label>
                                                        <strong>
                                                            {fmt(s.avg_aspect_ratio, 2)} ± {fmt(s.sd_aspect_ratio, 2)}
                                                        </strong>
                                                        <small>
                                                            {fmt(s.min_aspect_ratio, 2)}–{fmt(s.max_aspect_ratio, 2)}
                                                        </small>
                                                    </Stat>
                                                </SummaryRow>
                                                <Note>{t(s.sheets === 1 ? 'speciesDetail.leafComparison.noteOne' : 'speciesDetail.leafComparison.note', { n: s.sheets })}</Note>
                                                {s.unmeasured > 0 && (
                                                    <Note>
                                                        {t(s.unmeasured === 1 ? 'speciesDetail.leafComparison.unmeasuredNoteOne' : 'speciesDetail.leafComparison.unmeasuredNote', {
                                                            n: s.unmeasured,
                                                        })}
                                                    </Note>
                                                )}

                                                <Note>
                                                    {t(data.show_all ? 'speciesDetail.leafComparison.allLeavesLabel' : 'speciesDetail.leafComparison.representativeLabel')}
                                                </Note>
                                                {!data.show_all && group.leaves.length === 0 && <Note>{t('speciesDetail.leafComparison.noRepresentative')}</Note>}
                                                <LeafGrid>
                                                    {group.leaves.map((leaf) => (
                                                        <Card key={leaf.component_id}>
                                                            <Stage>
                                                                <Badges>
                                                                    {leaf.component_type === 'leaf_partial' && <Badge>{t('speciesDetail.leafComparison.partial')}</Badge>}
                                                                    {!leaf.measured && <Badge $warn>{t('speciesDetail.leafComparison.notMeasured')}</Badge>}
                                                                    {leaf.outline_ratio !== null && Math.abs(leaf.outline_ratio - 1) > OUTLINE_TOLERANCE && (
                                                                        <Badge
                                                                            $warn
                                                                            title={t('speciesDetail.leafComparison.outlineTooltip', { pct: Math.round(100 / leaf.outline_ratio) })}
                                                                        >
                                                                            {t('speciesDetail.leafComparison.outlineDiffers')}
                                                                        </Badge>
                                                                    )}
                                                                </Badges>
                                                                {cutoutBox(leaf) ? (
                                                                    <LeafCutout
                                                                        leaf={leaf}
                                                                        scale={scale}
                                                                        label={t('speciesDetail.leafComparison.cutoutAlt', { id: leaf.sheet_id })}
                                                                    />
                                                                ) : (
                                                                    <span>{t('speciesDetail.leafComparison.noScale')}</span>
                                                                )}
                                                            </Stage>
                                                            <Numbers title={sourceTooltip}>
                                                                <div>
                                                                    <span>{t('speciesDetail.leafComparison.cardArea')}</span>
                                                                    <strong>
                                                                        {fmt(leaf.area_cm2, 1)} <em>cm²</em>
                                                                    </strong>
                                                                </div>
                                                                <div>
                                                                    <span>{t('speciesDetail.leafComparison.cardPerimeter')}</span>
                                                                    <strong>
                                                                        {fmt(leaf.perimeter_cm, 1)} <em>cm</em>
                                                                    </strong>
                                                                </div>
                                                                <div>
                                                                    <span>{t('speciesDetail.leafComparison.cardAspect')}</span>
                                                                    <strong>{fmt(leaf.aspect_ratio, 2)}</strong>
                                                                </div>
                                                            </Numbers>
                                                            <CardMeta>
                                                                <span>
                                                                    {[leaf.country, leaf.region].filter(Boolean).join(' · ') || t('common.notAvailable')}
                                                                    {leaf.collection_year ? ` · ${leaf.collection_year}` : ''}
                                                                </span>
                                                                <Link href={withFrom(`/plant-details?sheet_id=${leaf.sheet_id}`)}>
                                                                    {t('speciesDetail.leafComparison.sheet', { id: leaf.sheet_id })}
                                                                </Link>
                                                            </CardMeta>
                                                        </Card>
                                                    ))}
                                                </LeafGrid>
                                            </>
                                        )}
                                    </Column>
                                );
                            })}
                        </Columns>
                    )}
                </>
            )}
        </Section>
    );
}
