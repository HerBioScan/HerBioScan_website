import { Link, router, usePage } from '@inertiajs/react';
import { Leaf, User, Calendar, MapPin, Building2, Ruler } from 'lucide-react';
import React from 'react';
import styled from 'styled-components';
import { withFrom } from '@/lib/backNavigation';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { Pagination } from '@/components/pagination';
import { BackLink } from '@/components/back-link';
import { LeafComparison } from '@/components/leaf-comparison';
import type { LeafComparisonData } from '@/components/leaf-comparison';
import { LeafTrend } from '@/components/leaf-trend';
import type { LeafTrendData } from '@/components/leaf-trend';
import { useBackTarget } from '@/hooks/use-back-target';
import { formatDisplayDateTime } from '@/lib/formatDisplayDateTime';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import { imageNotFoundPlaceholder } from '@/lib/utils';
import {
    PageContainer,
    MainContent,
    SectionHeading,
    FilterPill,
    HistoryCard,
    CardTitleArea,
    CardImageStage,
    StatusBadge,
    BarBg,
    BarFill,
    ProgressFooter,
    EmptyStateText,
    typography,
} from '@/styles/shared';

// Pipeline classes (leaf_whole, leaf_partial, ...) plus the older blade / petiole.
type ComponentType = 'leaf_whole' | 'leaf_partial' | 'blade' | 'petiole';

// Only these have size statistics; a partial leaf is measured on its visible part, so it is only counted.
const SIZE_TYPES: ComponentType[] = ['leaf_whole', 'blade', 'petiole']; // keep in step with PlantMeasurementAggregationService::SIZE_TYPES

// Per-sheet measurement rows shown on a card before "+n more".
const MAX_SAMPLE_ROWS = 5;

// Cards per row in SectionGrid; fixed so the layout doesn't change on resize.
const GRID_COLUMNS = 5;

// Two full rows of GRID_COLUMNS, so a full page never leaves a partial row.
const PAGE_SIZE = GRID_COLUMNS * 2;

type TranslateFn = ReturnType<typeof useTranslation>['t'];

interface SampleMeasurement {
    component_type: ComponentType;
    component_name: string | null;
    perimeter: number | null;
    area: number | null;
    aspect_ratio: number | null;
}

interface MeasurementAverage {
    count: number;
    // absent for count-only types (partial leaves); null when no value was numeric
    avg_perimeter?: number | null;
    avg_area?: number | null;
    avg_aspect_ratio?: number | null;
    sd_perimeter?: number | null;
    sd_area?: number | null;
    sd_aspect_ratio?: number | null;
    min_perimeter?: number | null;
    min_area?: number | null;
    min_aspect_ratio?: number | null;
    max_perimeter?: number | null;
    max_area?: number | null;
    max_aspect_ratio?: number | null;
}

interface HerbariumSheetSummary {
    sheet_id: number;
    scientific_name: string | null;
    identified_as: string | null;
    family_name: string | null;
    collector_name: string | null;
    locality: string | null;
    country: string | null;
    collection_date: string | null;
    sheet_thumbnail_path: string | null;
    institution_name: string | null;
    measurements: SampleMeasurement[];
}

interface IdentificationRequestSummary {
    id: number;
    status: string;
    predicted_species: string | null;
    corrected_species: string | null;
    is_corrected: boolean;
    confidence: number | null;
    created_at: string;
    image_url: string | null;
    user: { user_id: number; name: string } | null;
}

interface WfoSynonym {
    scientific_name: string;
    authorship: string | null;
}

interface WfoAcceptedName {
    scientific_name: string;
    authorship: string | null;
    taxon_id: string;
}

interface WfoMatch {
    scientific_name: string;
    authorship: string | null;
    status: 'ACCEPTED' | 'SYNONYM' | 'UNPLACED';
    accepted_name: WfoAcceptedName[] | null;
    synonyms: WfoSynonym[];
}

interface WfoLookupResult {
    query: string;
    found: boolean;
    matches: WfoMatch[];
}

interface SpeciesDetailPageProps {
    species: {
        plant_id: number;
        scientific_name: string;
        sample_sheet_image_path: string | null;
        sample_field_photo_path: string | null;
        thumbnail_url: string | null;
    } | null;
    referenceImages?: string[];
    herbariumSheets: HerbariumSheetSummary[];
    identificationRequests: IdentificationRequestSummary[];
    synonyms: WfoLookupResult | null;
    measurementAverages: Partial<Record<ComponentType, MeasurementAverage>>;
    verifiedOnly?: boolean;
    leafComparison?: LeafComparisonData | null;
    leafTrend?: LeafTrendData | null;
}

const GeneralInfoLayout = styled.div`
    display: flex;
    flex-direction: row;
    gap: 2rem;
    align-items: stretch;
    width: 100%;
    margin-bottom: 2.5rem;

    @media (max-width: 1100px) {
        flex-direction: column;
        align-items: flex-start;
    }
`;

const SampleImageContainer = styled.div`
    background: ${(p) => p.theme.cardBg};
    flex: 0 0 380px;
    min-height: 380px;
    padding: 0.25rem;
    border-radius: 12px;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid ${(p) => p.theme.mutedText}20;
    overflow: hidden;
`;

const SampleImage = styled.img`
    max-width: 100%;
    max-height: 380px;
    object-fit: contain;
    border-radius: 4px;
`;

const ReferenceGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 1rem;
`;

const ReferenceImage = styled.img`
    width: 100%;
    height: 240px;
    object-fit: contain;
    background: #fff;
    border-radius: 8px;
    border: 1px solid ${(p) => p.theme.mutedText}20;
`;

const DetailsContainer = styled.div`
    flex: 1;
    background: ${(p) => p.theme.cardBg};
    border-radius: 12px;
    border: 1px solid ${(p) => p.theme.mutedText}20;
    display: flex;
    flex-direction: column;
    padding: 2.5rem;
    box-shadow: 0 4px 15px rgba(0, 0, 0, 0.03);
`;

const InfoGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 2rem;
`;

const InfoItem = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.6rem;

    label {
        font-size: ${typography.sizes.small};
        color: ${(p) => p.theme.mutedText}A0;
        font-weight: 700;
        text-transform: uppercase;
        display: flex;
        align-items: center;
        gap: 8px;
    }

    p {
        font-size: ${typography.sizes.large};
        color: ${(p) => p.theme.text};
        font-weight: 600;
    }
`;

const SynonymList = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
`;

const SynonymChip = styled.span`
    display: inline-flex;
    padding: 0.25rem 0.7rem;
    border-radius: 1rem;
    background: ${(p) => p.theme.background};
    border: 1px solid ${(p) => p.theme.mutedText}20;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${(p) => p.theme.text};
`;

const SectionBlock = styled.div`
    margin-bottom: 2.5rem;
`;

// Holds a card grid and its pagination together.
const CardsContainer = styled.div`
    width: 100%;
`;

// The grid keeps a fixed column count, so on narrow screens it scrolls
// sideways here instead of reflowing; the pagination below stays in view.
const GridScroll = styled.div`
    width: 100%;
    overflow-x: auto;
    padding-bottom: 0.5rem;
`;

const SectionGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(${GRID_COLUMNS}, minmax(260px, 1fr));
    gap: 2rem;
    min-width: calc(${GRID_COLUMNS} * 260px + ${GRID_COLUMNS - 1} * 2rem);
`;

const CardImagePreview = styled.img`
    width: 100%;
    height: 100%;
    object-fit: contain;
`;

const EmptyImageText = styled.span`
    font-size: ${typography.sizes.small};
    text-transform: uppercase;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: ${(p) => p.theme.mutedText};
`;

const MetaLine = styled.div`
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.text};

    span:first-child {
        color: ${(p) => p.theme.mutedText};
        font-weight: 700;
        text-transform: uppercase;
        font-size: calc(${typography.sizes.small} - 0.1rem);
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
    }

    span:last-child {
        text-align: right;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
`;

const PredictionRow = styled.div`
    display: flex;
    flex-direction: column;
    gap: 4px;

    label {
        display: flex;
        justify-content: space-between;
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(p) => p.theme.mutedText};
        text-transform: uppercase;
        margin-bottom: 4px;
    }

    .species-name {
        font-size: ${typography.sizes.small};
        font-weight: 600;
        color: ${(p) => p.theme.text};
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
`;

const HumanBadge = styled.div`
    position: absolute;
    bottom: 1rem;
    right: 1rem;
    background: #dce7fc;
    color: #166534;
    border: 1px solid #bae6fd;
    padding: 0.25rem 0.6rem;
    border-radius: 1rem;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
`;

const InlineMeta = styled.div`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(p) => p.theme.mutedText};
    margin-top: 8px;
    text-align: center;
`;

function getBadgeTone(status: string): 'ready' | 'processing' | 'failed' {
    if (status === 'completed' || status === 'corrected') return 'ready';
    if (status === 'failed') return 'failed';
    return 'processing';
}

function statusLabel(status: string, t: TranslateFn): string {
    if (status === 'completed') return t('history.status.completed');
    if (status === 'corrected') return t('history.status.corrected');
    if (status === 'processing' || status === 'pending') return t('history.status.processing');
    return t('history.status.failed');
}

function formatDate(dateStr: string | null, t: TranslateFn): string {
    if (!dateStr) return t('common.notAvailable');
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return t('common.notAvailable');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function formatMeasurement(value: number | null | undefined, unit: string, t: TranslateFn): string {
    if (value === null || value === undefined) return t('common.notAvailable');
    // The API may send decimals as strings; show at most 2 decimal places.
    const num = Number(value);
    if (!Number.isFinite(num)) return t('common.notAvailable');
    const rounded = Math.round(num * 100) / 100;
    return `${rounded}${unit ? ` ${unit}` : ''}`;
}

export default function SpeciesDetailPage() {
    const backTarget = useBackTarget();
    const { t } = useTranslation();
    const { species, referenceImages = [], herbariumSheets, identificationRequests, synonyms, measurementAverages, verifiedOnly = false, leafComparison, leafTrend } =
        usePage().props as unknown as SpeciesDetailPageProps;
    const wholeLeaf = measurementAverages.leaf_whole;

    // Reload this page with the verified-only switch flipped, keeping the other query params (e.g. from=).
    const toggleVerified = () => {
        const params = new URLSearchParams(window.location.search);
        if (verifiedOnly) params.delete('verified');
        else params.set('verified', '1');
        const query = params.toString();
        router.get(`${window.location.pathname}${query ? `?${query}` : ''}`, {}, { preserveScroll: true });
    };
    // Both lists arrive whole (the request list is filtered by binomial in PHP,
    // so it can't be paged in SQL), so each section pages client-side.
    const [sheetPage, setSheetPage] = React.useState(1);
    const [requestPage, setRequestPage] = React.useState(1);

    if (!species) {
        return (
            <PageContainer>
                <AppSidebar />
                <MainContent $gap="1.5rem">
                    <BackLink href={backTarget.href}>{backTarget.label}</BackLink>
                    <EmptyStateText>{t('speciesDetail.notFound')}</EmptyStateText>
                </MainContent>
            </PageContainer>
        );
    }

    const wfoMatch = synonyms?.matches?.[0];
    const isSynonym = wfoMatch?.status === 'SYNONYM' && !!wfoMatch.accepted_name?.length;
    const siblingSynonyms = wfoMatch?.synonyms ?? [];
    const hasSynonymData = isSynonym || siblingSynonyms.length > 0;

    const sheetTotalPages = Math.max(1, Math.ceil(herbariumSheets.length / PAGE_SIZE));
    const visibleSheets = herbariumSheets.slice((sheetPage - 1) * PAGE_SIZE, sheetPage * PAGE_SIZE);
    const requestTotalPages = Math.max(1, Math.ceil(identificationRequests.length / PAGE_SIZE));
    const visibleRequests = identificationRequests.slice((requestPage - 1) * PAGE_SIZE, requestPage * PAGE_SIZE);

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent $gap="1.5rem">
                <BackLink href={backTarget.href}>{backTarget.label}</BackLink>

                <GeneralInfoLayout>
                    <SampleImageContainer>
                        <SampleImage
                            src={
                                species.thumbnail_url ??
                                species.sample_sheet_image_path ??
                                species.sample_field_photo_path ??
                                imageNotFoundPlaceholder(380, 380, t('speciesDetail.noSampleImage'))
                            }
                            alt={species.scientific_name}
                            onError={(e) => {
                                (e.target as HTMLImageElement).src =
                                    imageNotFoundPlaceholder(380, 380, t('speciesDetail.noSampleImage'));
                            }}
                        />
                    </SampleImageContainer>

                    <DetailsContainer>
                        <InfoGrid>
                            <InfoItem>
                                <label>
                                    <Leaf size={14} /> {t('speciesDetail.scientificName')}
                                </label>
                                <p>{formatScientificName(species.scientific_name)}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> {t('speciesDetail.measuredSamples')}
                                </label>
                                <p>{wholeLeaf?.count ?? '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> {t('speciesDetail.avgLeafArea')}
                                </label>
                                <p>{wholeLeaf ? formatMeasurement(wholeLeaf.avg_area, 'cm²', t) : '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> {t('speciesDetail.avgLeafPerimeter')}
                                </label>
                                <p>{wholeLeaf ? formatMeasurement(wholeLeaf.avg_perimeter, 'cm', t) : '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> {t('speciesDetail.avgAspectRatio')}
                                </label>
                                <p>{wholeLeaf?.avg_aspect_ratio ?? '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>{t('speciesDetail.digitisedSheets')}</label>
                                <p>{herbariumSheets.length}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>{t('speciesDetail.identificationRecords')}</label>
                                <p>{identificationRequests.length}</p>
                            </InfoItem>

                            <div style={{ gridColumn: '1 / -1' }}>
                                <InfoItem>
                                    <label>{t('speciesDetail.synonyms')}</label>
                                    {hasSynonymData ? (
                                        <SynonymList>
                                            {isSynonym && wfoMatch!.accepted_name!.map((accepted) => (
                                                <SynonymChip key={`accepted-${accepted.taxon_id}`}>
                                                    {t('speciesDetail.acceptedName')} {formatScientificName(accepted.scientific_name)}
                                                </SynonymChip>
                                            ))}
                                            {siblingSynonyms.map((syn, idx) => (
                                                <SynonymChip key={`syn-${idx}`}>
                                                    {formatScientificName(syn.scientific_name)}
                                                </SynonymChip>
                                            ))}
                                        </SynonymList>
                                    ) : (
                                        <p style={{ fontSize: typography.sizes.medium }}>
                                            {t('speciesDetail.noSynonyms')}
                                        </p>
                                    )}
                                </InfoItem>
                            </div>
                        </InfoGrid>
                    </DetailsContainer>
                </GeneralInfoLayout>

                {referenceImages.length > 0 && (
                    <SectionBlock>
                        <SectionHeading>
                            <span>{t('speciesDetail.referenceImages')}</span>
                        </SectionHeading>
                        <ReferenceGrid>
                            {referenceImages.map((src) => (
                                <a key={src} href={src} target="_blank" rel="noreferrer">
                                    <ReferenceImage src={src} alt={species.scientific_name} loading="lazy" />
                                </a>
                            ))}
                        </ReferenceGrid>
                    </SectionBlock>
                )}

                <SectionBlock>
                    <SectionHeading>
                        <span>{t('speciesDetail.speciesAverages')}</span>
                        <span>
                            <FilterPill as={Link} href={`/species/compare?a=${species.plant_id}${verifiedOnly ? '&verified=1' : ''}`} $active={false}>
                                {t('speciesDetail.compareWith')}
                            </FilterPill>{' '}
                            <FilterPill $active={verifiedOnly} onClick={toggleVerified}>
                                {t('speciesDetail.verifiedOnly')}
                            </FilterPill>
                        </span>
                    </SectionHeading>

                    {Object.keys(measurementAverages).length === 0 ? (
                        <EmptyStateText>{t('speciesDetail.noMeasurements')}</EmptyStateText>
                    ) : (
                        <InfoGrid>
                            {(Object.keys(measurementAverages) as ComponentType[]).map((componentType) => {
                                const avg = measurementAverages[componentType]!;
                                const isSize = SIZE_TYPES.includes(componentType);
                                // SD (min-max), blank where the statistic does not exist (n < 2)
                                const spread = (sd?: number | null, min?: number | null, max?: number | null, unit = '') =>
                                    min == null || max == null
                                        ? t('common.notAvailable')
                                        : `${sd != null ? `±${sd}` : '–'} (${min}–${max}${unit ? ` ${unit}` : ''})`;
                                return (
                                    <InfoItem key={componentType}>
                                        <label>
                                            <Ruler size={14} /> {t(`species.organs.${componentType}`)} (
                                            {t(avg.count === 1 ? 'speciesDetail.sampleCount' : 'speciesDetail.samplesCount', { n: avg.count })})
                                        </label>
                                        {isSize ? (
                                            <>
                                                <p style={{ fontSize: typography.sizes.medium }}>
                                                    {t('speciesDetail.averagesLine', {
                                                        area: formatMeasurement(avg.avg_area, 'cm²', t),
                                                        perimeter: formatMeasurement(avg.avg_perimeter, 'cm', t),
                                                        ratio: avg.avg_aspect_ratio ?? t('common.notAvailable'),
                                                    })}
                                                </p>
                                                <p style={{ fontSize: typography.sizes.medium, opacity: 0.75 }}>
                                                    {t('speciesDetail.spreadLine', {
                                                        area: spread(avg.sd_area, avg.min_area, avg.max_area, 'cm²'),
                                                        perimeter: spread(avg.sd_perimeter, avg.min_perimeter, avg.max_perimeter, 'cm'),
                                                        ratio: spread(avg.sd_aspect_ratio, avg.min_aspect_ratio, avg.max_aspect_ratio),
                                                    })}
                                                </p>
                                            </>
                                        ) : (
                                            <p style={{ fontSize: typography.sizes.medium }}>{t('speciesDetail.partialNote')}</p>
                                        )}
                                    </InfoItem>
                                );
                            })}
                        </InfoGrid>
                    )}
                </SectionBlock>

                {leafComparison && (
                    <SectionBlock>
                        <LeafComparison data={leafComparison} verifiedOnly={verifiedOnly} onToggleVerified={toggleVerified} />
                    </SectionBlock>
                )}

                {leafTrend && (
                    <SectionBlock>
                        <LeafTrend data={leafTrend} />
                    </SectionBlock>
                )}

                <SectionBlock>
                    <SectionHeading>
                        <span>{t('speciesDetail.digitisedSheetsHeading', { n: herbariumSheets.length })}</span>
                    </SectionHeading>

                    {herbariumSheets.length === 0 ? (
                        <EmptyStateText>
                            {t('speciesDetail.noSheets')}
                        </EmptyStateText>
                    ) : (
                        <CardsContainer>
                        <GridScroll>
                        <SectionGrid>
                            {visibleSheets.map((sheet) => (
                                <Link
                                    key={sheet.sheet_id}
                                    href={withFrom(`/plant-details?sheet_id=${sheet.sheet_id}`)}
                                    style={{ textDecoration: 'none', display: 'block', height: '100%' }}
                                >
                                    <HistoryCard style={{ cursor: 'pointer', height: '100%' }}>
                                        <CardTitleArea>
                                            <div className="species-label">{t('speciesDetail.herbariumSheet')}</div>
                                            <h3>
                                                {formatScientificName(
                                                    sheet.identified_as ?? sheet.scientific_name ?? species.scientific_name,
                                                )}
                                            </h3>
                                        </CardTitleArea>

                                        <CardImageStage $height="180px">
                                            {sheet.sheet_thumbnail_path ? (
                                                <CardImagePreview
                                                    src={sheet.sheet_thumbnail_path}
                                                    alt={t('history.specimenAlt')}
                                                    loading="lazy"
                                                    onError={(e) => {
                                                        (e.target as HTMLImageElement).src =
                                                            imageNotFoundPlaceholder(300, 180, t('species.noImage'));
                                                    }}
                                                />
                                            ) : (
                                                <EmptyImageText>{t('history.noImage')}</EmptyImageText>
                                            )}
                                        </CardImageStage>

                                        <ProgressFooter $gap="0.6rem">
                                            <MetaLine>
                                                <span><User size={12} /> {t('speciesDetail.collector')}</span>
                                                <span>{sheet.collector_name || t('common.unknown')}</span>
                                            </MetaLine>
                                            <MetaLine>
                                                <span><MapPin size={12} /> {t('speciesDetail.locality')}</span>
                                                <span>{sheet.locality || sheet.country || t('common.notAvailable')}</span>
                                            </MetaLine>
                                            <MetaLine>
                                                <span><Calendar size={12} /> {t('speciesDetail.collected')}</span>
                                                <span>{formatDate(sheet.collection_date, t)}</span>
                                            </MetaLine>
                                            <MetaLine>
                                                <span><Building2 size={12} /> {t('speciesDetail.institution')}</span>
                                                <span>{sheet.institution_name || t('common.notAvailable')}</span>
                                            </MetaLine>
                                            {sheet.measurements.length === 0 && (
                                                <MetaLine>
                                                    <span><Ruler size={12} /> {t('speciesDetail.measuredSamples')}</span>
                                                    <span>{t('speciesDetail.sheetNoMeasurement')}</span>
                                                </MetaLine>
                                            )}
                                            {sheet.measurements.slice(0, MAX_SAMPLE_ROWS).map((m, i) => (
                                                <MetaLine key={`${m.component_name ?? i}`}>
                                                    <span><Ruler size={12} /> {t(`species.organs.${m.component_type}`)}</span>
                                                    <span>
                                                        {t('speciesDetail.sheetMeasurementLine', {
                                                            area: formatMeasurement(m.area, 'cm²', t),
                                                            perimeter: formatMeasurement(m.perimeter, 'cm', t),
                                                        })}
                                                    </span>
                                                </MetaLine>
                                            ))}
                                            {sheet.measurements.length > MAX_SAMPLE_ROWS && (
                                                <MetaLine>
                                                    <span />
                                                    <span>{t('speciesDetail.moreMeasurements', { n: sheet.measurements.length - MAX_SAMPLE_ROWS })}</span>
                                                </MetaLine>
                                            )}
                                        </ProgressFooter>
                                    </HistoryCard>
                                </Link>
                            ))}
                        </SectionGrid>
                        </GridScroll>
                        <Pagination page={sheetPage} totalPages={sheetTotalPages} onChange={setSheetPage} />
                        </CardsContainer>
                    )}
                </SectionBlock>

                <SectionBlock>
                    <SectionHeading>
                        <span>{t('speciesDetail.identificationRequestsHeading', { n: identificationRequests.length })}</span>
                    </SectionHeading>

                    {identificationRequests.length === 0 ? (
                        <EmptyStateText>
                            {t('speciesDetail.noRequests')}
                        </EmptyStateText>
                    ) : (
                        <CardsContainer>
                        <GridScroll>
                        <SectionGrid>
                            {visibleRequests.map((req) => {
                                const displaySpecies = req.corrected_species ?? req.predicted_species;
                                const confidence = req.is_corrected ? 100 : Number(req.confidence || 0);
                                return (
                                    <Link
                                        key={req.id}
                                        href={withFrom(`/identification/${req.id}`)}
                                        style={{ textDecoration: 'none', display: 'block', height: '100%' }}
                                    >
                                        <HistoryCard style={{ cursor: 'pointer' }}>
                                            <StatusBadge $tone={getBadgeTone(req.status)}>
                                                {statusLabel(req.status, t)}
                                            </StatusBadge>

                                            <CardTitleArea>
                                                <div className="species-label">{t('history.jobId')}</div>
                                                <h3>#{req.id}</h3>
                                            </CardTitleArea>

                                            <CardImageStage $height="180px">
                                                {req.is_corrected && <HumanBadge>{t('history.humanCorrected')}</HumanBadge>}
                                                {req.image_url ? (
                                                    <CardImagePreview src={req.image_url} alt={t('history.specimenAlt')} loading="lazy" />
                                                ) : (
                                                    <EmptyImageText>{t('history.noImage')}</EmptyImageText>
                                                )}
                                            </CardImageStage>

                                            <ProgressFooter $pushDown>
                                                {displaySpecies && (
                                                    <PredictionRow>
                                                        <label>
                                                            <span>{req.is_corrected ? t('history.humanCorrection') : t('history.topMatch')}</span>
                                                            <span>{confidence.toFixed(2)}%</span>
                                                        </label>
                                                        <div className="species-name">
                                                            {formatScientificName(displaySpecies)}
                                                        </div>
                                                        <BarBg>
                                                            <BarFill $width={confidence} $color={req.is_corrected ? '#2563eb' : undefined} />
                                                        </BarBg>
                                                    </PredictionRow>
                                                )}
                                                <InlineMeta>
                                                    {t('speciesDetail.uploadedBy', {
                                                        name: req.user?.name ?? t('speciesDetail.unknownUser'),
                                                    })}
                                                </InlineMeta>
                                                <InlineMeta>
                                                    {t('history.created', { date: formatDisplayDateTime(req.created_at) })}
                                                </InlineMeta>
                                            </ProgressFooter>
                                        </HistoryCard>
                                    </Link>
                                );
                            })}
                        </SectionGrid>
                        </GridScroll>
                        <Pagination page={requestPage} totalPages={requestTotalPages} onChange={setRequestPage} />
                        </CardsContainer>
                    )}
                </SectionBlock>

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
