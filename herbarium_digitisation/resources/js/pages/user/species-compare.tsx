import { Link, router, usePage } from '@inertiajs/react';
import React, { useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { BackLink } from '@/components/back-link';
import { cutoutBox, fmt, LeafCutout, MAX_PX_PER_CM, ScaleBar } from '@/components/leaf-comparison';
import type { ComparisonLeaf, ComparisonStats } from '@/components/leaf-comparison';
import { TRAIT_INFO, TraitInfoButton, TraitInfoContent } from '@/components/trait-info';
import { useBackTarget } from '@/hooks/use-back-target';
import { withFrom } from '@/lib/backNavigation';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import { toTitleCase } from '@/lib/toTitleCase';
import { EmptyStateText, FilterPill, MainContent, PageContainer, typography } from '@/styles/shared';

// /species/compare: two species side by side, Panel C of the paper figure. One CSS grid with two equal
// columns holds every row of both species, so each trait lines up across them. Three blocks:
// "Measured from specimen images" (Herbascan's mask measurements, the only thing the pipeline measures),
// "From species descriptions" (characters recorded in the species data, only when the server sends them),
// and the representative whole-leaf cutouts at one scale.

interface Card {
    plant_id: number;
    scientific_name: string;
    stats: ComparisonStats;
    leaves: ComparisonLeaf[];
}

interface Description {
    category: string;
    values: [string[], string[]];
    differs: boolean;
}

interface CompareProps {
    a: number | null;
    b: number | null;
    cards: [Card | null, Card | null];
    problem: 'same' | 'unknown' | null;
    species: { plant_id: number; scientific_name: string }[];
    regions: string[];
    regionOptions: { value: string; leaves: [number, number] }[];
    verifiedOnly: boolean;
    descriptions: Description[] | null;
}

// Longest side of the largest cutout in CSS px; the other leaves follow from the shared scale.
const CUTOUT_PX = 190;

const Page = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    width: 100%;
    max-width: 1700px;
    margin: 0 auto;
`;

const Title = styled.h1`
    margin: 0;
    font-size: 1.75rem;
    font-weight: ${typography.weights.extrabold};
    color: ${(p) => p.theme.text};
`;

const Controls = styled.div`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 0.75rem;
`;

const ControlLabel = styled.span`
    font-size: ${typography.sizes.labelTiny};
    font-weight: ${typography.weights.extrabold};
    text-transform: uppercase;
    letter-spacing: ${typography.letterSpacing.label};
    color: ${(p) => p.theme.mutedText};
`;

const Select = styled.select`
    width: 100%;
    padding: 0.5rem 0.75rem;
    border-radius: 0.6rem;
    border: 1px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.medium};
    font-style: italic;
`;

const Grid = styled.div`
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 2rem;
    row-gap: 0.6rem;
    align-items: stretch;

    @media (max-width: 900px) {
        column-gap: 0.75rem;
    }
`;

const Header = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-bottom: 0.6rem;
    border-bottom: 2px solid ${(p) => p.theme.text};
    min-width: 0;

    h2 {
        margin: 0;
        font-size: 1.6rem;
        font-weight: ${typography.weights.extrabold};
        color: ${(p) => p.theme.text};
    }
`;

const BlockTitle = styled.div`
    grid-column: 1 / -1;
    margin-top: 1rem;
    padding-bottom: 0.3rem;
    border-bottom: 1px solid ${(p) => p.theme.mutedText}40;

    h3 {
        margin: 0;
        font-size: 1.05rem;
        font-weight: ${typography.weights.extrabold};
        text-transform: uppercase;
        letter-spacing: ${typography.letterSpacing.label};
        color: ${(p) => p.theme.text};
    }

    p {
        margin: 0.2rem 0 0;
        font-size: 0.8rem;
        color: ${(p) => p.theme.mutedText};
    }
`;

const Cell = styled.div<{ $differs?: boolean }>`
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    min-width: 0;
    padding: 0.6rem 0.9rem;
    border-radius: 0.75rem;
    background: ${(p) => (p.$differs ? `${p.theme.accent}18` : p.theme.cardBg)};
    border: 1px solid ${(p) => (p.$differs ? `${p.theme.accent}70` : `${p.theme.mutedText}20`)};

    label {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        font-size: ${typography.sizes.labelTiny};
        font-weight: ${typography.weights.extrabold};
        text-transform: uppercase;
        letter-spacing: ${typography.letterSpacing.label};
        color: ${(p) => p.theme.mutedText};
    }

    strong {
        font-size: 1.15rem;
        color: ${(p) => p.theme.text};
        font-variant-numeric: tabular-nums;
    }

    small {
        font-size: 0.78rem;
        color: ${(p) => p.theme.mutedText};
        font-variant-numeric: tabular-nums;
    }
`;

const DiffTag = styled.span`
    padding: 0 0.4rem;
    border-radius: 1rem;
    background: ${(p) => p.theme.accent};
    color: #fff;
    font-size: 0.6rem;
    font-weight: ${typography.weights.extrabold};
`;

const Chips = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;

    span {
        padding: 0.1rem 0.55rem;
        border-radius: 1rem;
        background: ${(p) => p.theme.background};
        border: 1px solid ${(p) => p.theme.mutedText}30;
        color: ${(p) => p.theme.text};
        font-size: 0.9rem;
    }
`;

const NotRecorded = styled.em`
    color: ${(p) => p.theme.mutedText};
    font-size: 0.9rem;
`;

const GlossaryRow = styled.div`
    grid-column: 1 / -1;
`;

const Cutouts = styled.div`
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: center;
    gap: 1rem;
    padding: 1rem;
    min-height: ${CUTOUT_PX + 70}px;
    border-radius: 0.9rem;
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.mutedText}20;
    color: ${(p) => p.theme.mutedText};
`;

const Tile = styled.figure`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    font-size: 0.75rem;
    color: ${(p) => p.theme.mutedText};
    font-variant-numeric: tabular-nums;

    figcaption {
        text-align: center;
    }

    a {
        color: ${(p) => p.theme.accent};
        font-weight: ${typography.weights.extrabold};
        text-decoration: none;
    }
`;

const ScaleRow = styled.div`
    grid-column: 1 / -1;
    display: flex;
    justify-content: flex-end;
`;

export default function SpeciesComparePage() {
    const { t } = useTranslation();
    const backTarget = useBackTarget();
    const { a, b, cards, problem, species, regions, regionOptions, verifiedOnly, descriptions } = usePage().props as unknown as CompareProps;
    const [openGlossary, setOpenGlossary] = useState<Set<string>>(new Set());
    const toggleGlossary = (category: string) =>
        setOpenGlossary((prev) => {
            const next = new Set(prev);
            if (!next.delete(category)) next.add(category);
            return next;
        });

    // Reload with the given query changes, keeping the rest (a, b, region[], verified).
    const navigate = (change: (params: URLSearchParams) => void) => {
        const params = new URLSearchParams(window.location.search);
        change(params);
        const query = params.toString();
        router.get(`/species/compare${query ? `?${query}` : ''}`, {}, { preserveScroll: true });
    };
    const setSpecies = (slot: 'a' | 'b', id: string) =>
        navigate((params) => {
            if (id) params.set(slot, id);
            else params.delete(slot);
        });
    const setRegions = (next: string[]) =>
        navigate((params) => {
            [...params.keys()].filter((key) => key.startsWith('region')).forEach((key) => params.delete(key));
            next.forEach((value) => params.append('region[]', value));
        });
    const toggleRegion = (value: string) => setRegions(regions.includes(value) ? regions.filter((r) => r !== value) : [...regions, value]);
    const toggleVerified = () =>
        navigate((params) => {
            if (verifiedOnly) params.delete('verified');
            else params.set('verified', '1');
        });

    const chosen = [a, b];
    const [cardA, cardB] = cards;
    const ready = cardA !== null && cardB !== null;

    // one scale for every cutout of both species
    const leaves = cards.flatMap((card) => card?.leaves ?? []);
    const largest = Math.max(0, ...leaves.map((leaf) => cutoutBox(leaf)).map((box) => (box ? Math.max(box.wCm, box.hCm) : 0)));
    const scale = largest > 0 ? Math.min(CUTOUT_PX / largest, MAX_PX_PER_CM) : MAX_PX_PER_CM;

    const measured = (card: Card, render: (s: ComparisonStats) => React.ReactNode) =>
        card.stats.leaves === 0 ? <NotRecorded>{t('speciesCompare.noMeasured')}</NotRecorded> : render(card.stats);
    const rows: { label: string; unit: string; cell: (s: ComparisonStats) => React.ReactNode }[] = [
        { label: t('speciesCompare.leaves'), unit: '', cell: (s) => <strong>{s.leaves}</strong> },
        { label: t('speciesCompare.sheets'), unit: '', cell: (s) => <strong>{s.sheets}</strong> },
        {
            label: t('speciesCompare.area'),
            unit: 'cm²',
            cell: (s) => (
                <>
                    <strong>
                        {fmt(s.avg_area, 1)} ± {fmt(s.sd_area, 1)}
                    </strong>
                    <small>
                        {fmt(s.min_area, 1)}–{fmt(s.max_area, 1)}
                    </small>
                </>
            ),
        },
        {
            label: t('speciesCompare.perimeter'),
            unit: 'cm',
            cell: (s) => (
                <>
                    <strong>
                        {fmt(s.avg_perimeter, 1)} ± {fmt(s.sd_perimeter, 1)}
                    </strong>
                    <small>
                        {fmt(s.min_perimeter, 1)}–{fmt(s.max_perimeter, 1)}
                    </small>
                </>
            ),
        },
        {
            label: t('speciesCompare.aspectRatio'),
            unit: '',
            cell: (s) => (
                <>
                    <strong>
                        {fmt(s.avg_aspect_ratio, 2)} ± {fmt(s.sd_aspect_ratio, 2)}
                    </strong>
                    <small>
                        {fmt(s.min_aspect_ratio, 2)}–{fmt(s.max_aspect_ratio, 2)}
                    </small>
                </>
            ),
        },
    ];

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent $gap="1.5rem">
                <BackLink href={backTarget.href}>{backTarget.label}</BackLink>
                <Page>
                    <Title>{t('speciesCompare.title')}</Title>

                    <Controls>
                        <FilterPill $active={verifiedOnly} onClick={toggleVerified}>
                            {t('speciesDetail.verifiedOnly')}
                        </FilterPill>
                        {regionOptions.length > 0 && (
                            <>
                                <ControlLabel>{t('speciesCompare.regions')}</ControlLabel>
                                {regionOptions.map((option) => (
                                    <FilterPill
                                        key={option.value}
                                        $active={regions.includes(option.value)}
                                        onClick={() => toggleRegion(option.value)}
                                        title={t('speciesCompare.regionCounts', { a: option.leaves[0], b: option.leaves[1] })}
                                    >
                                        {option.value} ({option.leaves[0]} | {option.leaves[1]})
                                    </FilterPill>
                                ))}
                            </>
                        )}
                    </Controls>

                    <Grid>
                        {([cardA, cardB] as (Card | null)[]).map((card, slot) => (
                            <Header key={slot}>
                                <Select
                                    aria-label={t('speciesCompare.speciesN', { n: slot + 1 })}
                                    value={chosen[slot] ?? ''}
                                    onChange={(event) => setSpecies(slot === 0 ? 'a' : 'b', event.target.value)}
                                >
                                    <option value="">{t('speciesCompare.choose')}</option>
                                    {species.map((option) => (
                                        <option key={option.plant_id} value={option.plant_id} disabled={chosen[1 - slot] === option.plant_id}>
                                            {option.scientific_name}
                                        </option>
                                    ))}
                                </Select>
                                {card && (
                                    <>
                                        <h2>{formatScientificName(card.scientific_name)}</h2>
                                        <Link href={withFrom(`/species/${card.plant_id}`)}>{t('speciesCompare.openSpecies')}</Link>
                                    </>
                                )}
                            </Header>
                        ))}

                        {!ready && (
                            <GlossaryRow>
                                <EmptyStateText>{t(problem ? `speciesCompare.${problem}` : 'speciesCompare.pickTwo')}</EmptyStateText>
                            </GlossaryRow>
                        )}

                        {ready && (
                            <>
                                <BlockTitle>
                                    <h3>{t('speciesCompare.measuredHeading')}</h3>
                                    <p>
                                        {t('speciesCompare.measuredNote')}
                                        {regions.length > 0 && ` ${t('speciesCompare.regionNote', { regions: regions.join(', ') })}`}
                                    </p>
                                </BlockTitle>
                                {rows.map((row) =>
                                    [cardA, cardB].map((card, slot) => (
                                        <Cell key={`${row.label}-${slot}`}>
                                            <label>
                                                {row.label}
                                                {row.unit && ` (${row.unit})`}
                                            </label>
                                            {measured(card, row.cell)}
                                        </Cell>
                                    )),
                                )}

                                {descriptions && (
                                    <>
                                        <BlockTitle>
                                            <h3>{t('speciesCompare.describedHeading')}</h3>
                                            <p>{t('speciesCompare.describedNote')}</p>
                                        </BlockTitle>
                                        {descriptions.map((row) => (
                                            <React.Fragment key={row.category}>
                                                {row.values.map((values, slot) => (
                                                    <Cell key={slot} $differs={row.differs}>
                                                        <label>
                                                            {toTitleCase(row.category)}
                                                            {slot === 0 && TRAIT_INFO[row.category] && (
                                                                <TraitInfoButton
                                                                    open={openGlossary.has(row.category)}
                                                                    onClick={() => toggleGlossary(row.category)}
                                                                    label={t('speciesCompare.glossary', { category: toTitleCase(row.category) })}
                                                                />
                                                            )}
                                                            {row.differs && <DiffTag>{t('speciesCompare.differs')}</DiffTag>}
                                                        </label>
                                                        {values.length === 0 ? (
                                                            <NotRecorded>{t('speciesCompare.notRecorded')}</NotRecorded>
                                                        ) : (
                                                            <Chips>
                                                                {values.map((value) => (
                                                                    <span key={value}>{toTitleCase(value)}</span>
                                                                ))}
                                                            </Chips>
                                                        )}
                                                    </Cell>
                                                ))}
                                                {openGlossary.has(row.category) && TRAIT_INFO[row.category] && (
                                                    <GlossaryRow>
                                                        <TraitInfoContent data={TRAIT_INFO[row.category]} />
                                                    </GlossaryRow>
                                                )}
                                            </React.Fragment>
                                        ))}
                                    </>
                                )}

                                <BlockTitle>
                                    <h3>{t('speciesCompare.cutoutsHeading')}</h3>
                                    <p>{t('speciesCompare.cutoutsNote')}</p>
                                </BlockTitle>
                                {[cardA, cardB].map((card, slot) => (
                                    <Cutouts key={slot}>
                                        {card.leaves.length === 0 ? (
                                            <span>{t('speciesCompare.noCutouts')}</span>
                                        ) : (
                                            card.leaves.map((leaf) => (
                                                <Tile key={leaf.component_id}>
                                                    <LeafCutout leaf={leaf} scale={scale} label={t('speciesDetail.leafComparison.cutoutAlt', { id: leaf.sheet_id })} />
                                                    <figcaption>
                                                        {fmt(leaf.area_cm2, 1)} cm² · {[leaf.region, leaf.collection_year].filter(Boolean).join(' · ') || t('common.notAvailable')}
                                                        <br />
                                                        <Link href={withFrom(`/plant-details?sheet_id=${leaf.sheet_id}`)}>
                                                            {t('speciesDetail.leafComparison.sheet', { id: leaf.sheet_id })}
                                                        </Link>
                                                    </figcaption>
                                                </Tile>
                                            ))
                                        )}
                                    </Cutouts>
                                ))}
                                {leaves.length > 0 && (
                                    <ScaleRow>
                                        <ScaleBar scale={scale} />
                                    </ScaleRow>
                                )}
                            </>
                        )}
                    </Grid>
                </Page>
                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
