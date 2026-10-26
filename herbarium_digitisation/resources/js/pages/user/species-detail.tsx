import { Link, usePage } from '@inertiajs/react';
import { Leaf, User, Calendar, MapPin, Building2, Ruler } from 'lucide-react';
import React from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { Pagination } from '@/components/pagination';
import { formatDisplayDateTime } from '@/lib/formatDisplayDateTime';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import { imageNotFoundPlaceholder } from '@/lib/utils';
import {
    PageContainer,
    MainContent,
    SectionHeading,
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

type ComponentType = 'whole_leaf' | 'blade' | 'petiole';

const COMPONENT_TYPES: ComponentType[] = ['whole_leaf', 'blade', 'petiole'];

// 12 divides evenly into the 1–4 columns SectionGrid's minmax(300px) produces,
// so a full page never leaves a lone card on its last row.
const PAGE_SIZE = 8;

type TranslateFn = ReturnType<typeof useTranslation>['t'];

interface SampleMeasurement {
    component_name: string | null;
    perimeter: number | null;
    area: number | null;
    aspect_ratio: number | null;
}

interface MeasurementAverage {
    count: number;
    avg_perimeter: number;
    avg_area: number;
    avg_aspect_ratio: number;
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
    measurements: Partial<Record<ComponentType, SampleMeasurement>>;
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
}

const BackButton = styled.button`
    align-self: flex-start;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 0px;
    background: transparent;
    color: ${(p) => p.theme.accent};
    border: none;
    cursor: pointer;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    transition: color 0.2s;

    &:hover {
        color: ${(p) => p.theme.text};
    }
`;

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

const SectionGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 2rem;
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
    return `${value}${unit ? ` ${unit}` : ''}`;
}

export default function SpeciesDetailPage() {
    const { t } = useTranslation();
    const { species, referenceImages = [], herbariumSheets, identificationRequests, synonyms, measurementAverages } =
        usePage().props as unknown as SpeciesDetailPageProps;
    // Both lists arrive whole (the request list is filtered by binomial in PHP,
    // so it can't be paged in SQL), so each section pages client-side.
    const [sheetPage, setSheetPage] = React.useState(1);
    const [requestPage, setRequestPage] = React.useState(1);

    if (!species) {
        return (
            <PageContainer>
                <AppSidebar />
                <MainContent $gap="1.5rem">
                    <BackButton onClick={() => window.history.back()}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="19" y1="12" x2="5" y2="12"></line>
                            <polyline points="12 19 5 12 12 5"></polyline>
                        </svg>
                        {t('common.back')}
                    </BackButton>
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
                <BackButton onClick={() => window.history.back()}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="19" y1="12" x2="5" y2="12"></line>
                        <polyline points="12 19 5 12 12 5"></polyline>
                    </svg>
                    {t('common.back')}
                </BackButton>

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
                                <p>{measurementAverages.whole_leaf?.count ?? '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> {t('speciesDetail.avgLeafArea')}
                                </label>
                                <p>{measurementAverages.whole_leaf ? formatMeasurement(measurementAverages.whole_leaf.avg_area, 'cm²', t) : '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> {t('speciesDetail.avgLeafPerimeter')}
                                </label>
                                <p>{measurementAverages.whole_leaf ? formatMeasurement(measurementAverages.whole_leaf.avg_perimeter, 'cm', t) : '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> {t('speciesDetail.avgAspectRatio')}
                                </label>
                                <p>{measurementAverages.whole_leaf?.avg_aspect_ratio ?? '—'}</p>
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
                    </SectionHeading>

                    {Object.keys(measurementAverages).length === 0 ? (
                        <EmptyStateText>{t('speciesDetail.noMeasurements')}</EmptyStateText>
                    ) : (
                        <InfoGrid>
                            {(Object.keys(measurementAverages) as ComponentType[]).map((componentType) => {
                                const avg = measurementAverages[componentType]!;
                                return (
                                    <InfoItem key={componentType}>
                                        <label>
                                            <Ruler size={14} /> {t(`species.organs.${componentType}`)} (
                                            {t(avg.count === 1 ? 'speciesDetail.sampleCount' : 'speciesDetail.samplesCount', { n: avg.count })})
                                        </label>
                                        <p style={{ fontSize: typography.sizes.medium }}>
                                            {t('speciesDetail.averagesLine', {
                                                area: formatMeasurement(avg.avg_area, 'cm²', t),
                                                perimeter: formatMeasurement(avg.avg_perimeter, 'cm', t),
                                                ratio: avg.avg_aspect_ratio,
                                            })}
                                        </p>
                                    </InfoItem>
                                );
                            })}
                        </InfoGrid>
                    )}
                </SectionBlock>

                <SectionBlock>
                    <SectionHeading>
                        <span>{t('speciesDetail.digitisedSheetsHeading', { n: herbariumSheets.length })}</span>
                    </SectionHeading>

                    {herbariumSheets.length === 0 ? (
                        <EmptyStateText>
                            {t('speciesDetail.noSheets')}
                        </EmptyStateText>
                    ) : (
                        <>
                        <SectionGrid>
                            {visibleSheets.map((sheet) => (
                                <Link
                                    key={sheet.sheet_id}
                                    href={`/plant-details?sheet_id=${sheet.sheet_id}`}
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
                                            {COMPONENT_TYPES.map((componentType) => {
                                                const m = sheet.measurements[componentType];
                                                return (
                                                    <MetaLine key={componentType}>
                                                        <span><Ruler size={12} /> {t(`species.organs.${componentType}`)}</span>
                                                        <span>
                                                            {m
                                                                ? t('speciesDetail.sheetMeasurementLine', {
                                                                      area: formatMeasurement(m.area, 'cm²', t),
                                                                      perimeter: formatMeasurement(m.perimeter, 'cm', t),
                                                                  })
                                                                : t('speciesDetail.sheetNoMeasurement')}
                                                        </span>
                                                    </MetaLine>
                                                );
                                            })}
                                        </ProgressFooter>
                                    </HistoryCard>
                                </Link>
                            ))}
                        </SectionGrid>
                        <Pagination page={sheetPage} totalPages={sheetTotalPages} onChange={setSheetPage} />
                        </>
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
                        <>
                        <SectionGrid>
                            {visibleRequests.map((req) => {
                                const displaySpecies = req.corrected_species ?? req.predicted_species;
                                const confidence = req.is_corrected ? 100 : Number(req.confidence || 0);
                                return (
                                    <Link
                                        key={req.id}
                                        href={`/identification/${req.id}`}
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
                        <Pagination page={requestPage} totalPages={requestTotalPages} onChange={setRequestPage} />
                        </>
                    )}
                </SectionBlock>

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
