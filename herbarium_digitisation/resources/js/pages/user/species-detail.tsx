import { Link, usePage } from '@inertiajs/react';
import { Leaf, User, Calendar, MapPin, Building2, Ruler } from 'lucide-react';
import React from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { formatDisplayDateTime } from '@/lib/formatDisplayDateTime';
import { formatScientificName } from '@/lib/formatScientificName';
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

const COMPONENT_TYPE_LABELS: Record<ComponentType, string> = {
    whole_leaf: 'Whole Leaf',
    blade: 'Blade',
    petiole: 'Petiole',
};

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

function statusLabel(status: string): string {
    if (status === 'completed') return 'Completed';
    if (status === 'corrected') return 'Corrected';
    if (status === 'processing' || status === 'pending') return 'Processing';
    return 'Failed';
}

function formatDate(dateStr: string | null): string {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return 'N/A';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function formatMeasurement(value: number | null | undefined, unit: string): string {
    if (value === null || value === undefined) return 'N/A';
    return `${value}${unit ? ` ${unit}` : ''}`;
}

export default function SpeciesDetailPage() {
    const { species, herbariumSheets, identificationRequests, synonyms, measurementAverages } =
        usePage().props as unknown as SpeciesDetailPageProps;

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
                        Back
                    </BackButton>
                    <EmptyStateText>Species not found.</EmptyStateText>
                </MainContent>
            </PageContainer>
        );
    }

    const wfoMatch = synonyms?.matches?.[0];
    const isSynonym = wfoMatch?.status === 'SYNONYM' && !!wfoMatch.accepted_name?.length;
    const siblingSynonyms = wfoMatch?.synonyms ?? [];
    const hasSynonymData = isSynonym || siblingSynonyms.length > 0;

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent $gap="1.5rem">
                <BackButton onClick={() => window.history.back()}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="19" y1="12" x2="5" y2="12"></line>
                        <polyline points="12 19 5 12 12 5"></polyline>
                    </svg>
                    Back
                </BackButton>

                <GeneralInfoLayout>
                    <SampleImageContainer>
                        <SampleImage
                            src={
                                species.thumbnail_url ??
                                species.sample_sheet_image_path ??
                                species.sample_field_photo_path ??
                                imageNotFoundPlaceholder(380, 380, 'No Sample Image')
                            }
                            alt={species.scientific_name}
                            onError={(e) => {
                                (e.target as HTMLImageElement).src =
                                    imageNotFoundPlaceholder(380, 380, 'No Sample Image');
                            }}
                        />
                    </SampleImageContainer>

                    <DetailsContainer>
                        <InfoGrid>
                            <InfoItem>
                                <label>
                                    <Leaf size={14} /> Scientific Name
                                </label>
                                <p>{formatScientificName(species.scientific_name)}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> Measured Samples
                                </label>
                                <p>{measurementAverages.whole_leaf?.count ?? '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> Avg. Leaf Area
                                </label>
                                <p>{measurementAverages.whole_leaf ? formatMeasurement(measurementAverages.whole_leaf.avg_area, 'cm²') : '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> Avg. Leaf Perimeter
                                </label>
                                <p>{measurementAverages.whole_leaf ? formatMeasurement(measurementAverages.whole_leaf.avg_perimeter, 'cm') : '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Ruler size={14} /> Avg. Aspect Ratio
                                </label>
                                <p>{measurementAverages.whole_leaf?.avg_aspect_ratio ?? '—'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>Digitised Sheets</label>
                                <p>{herbariumSheets.length}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>Identification Records</label>
                                <p>{identificationRequests.length}</p>
                            </InfoItem>

                            <div style={{ gridColumn: '1 / -1' }}>
                                <InfoItem>
                                    <label>Synonyms</label>
                                    {hasSynonymData ? (
                                        <SynonymList>
                                            {isSynonym && wfoMatch!.accepted_name!.map((accepted) => (
                                                <SynonymChip key={`accepted-${accepted.taxon_id}`}>
                                                    Accepted name: {formatScientificName(accepted.scientific_name)}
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
                                            No synonym records found.
                                        </p>
                                    )}
                                </InfoItem>
                            </div>
                        </InfoGrid>
                    </DetailsContainer>
                </GeneralInfoLayout>

                <SectionBlock>
                    <SectionHeading>
                        <span>Species Averages</span>
                    </SectionHeading>

                    {Object.keys(measurementAverages).length === 0 ? (
                        <EmptyStateText>No leaf measurements have been recorded for this species yet.</EmptyStateText>
                    ) : (
                        <InfoGrid>
                            {(Object.keys(measurementAverages) as ComponentType[]).map((componentType) => {
                                const avg = measurementAverages[componentType]!;
                                return (
                                    <InfoItem key={componentType}>
                                        <label>
                                            <Ruler size={14} /> {COMPONENT_TYPE_LABELS[componentType]} ({avg.count} sample{avg.count === 1 ? '' : 's'})
                                        </label>
                                        <p style={{ fontSize: typography.sizes.medium }}>
                                            Area: {formatMeasurement(avg.avg_area, 'cm²')} · Perimeter: {formatMeasurement(avg.avg_perimeter, 'cm')} · Aspect Ratio: {avg.avg_aspect_ratio}
                                        </p>
                                    </InfoItem>
                                );
                            })}
                        </InfoGrid>
                    )}
                </SectionBlock>

                <SectionBlock>
                    <SectionHeading>
                        <span>Digitised Herbarium Sheets ({herbariumSheets.length})</span>
                    </SectionHeading>

                    {herbariumSheets.length === 0 ? (
                        <EmptyStateText>
                            No digitised sheets have been identified as this species yet.
                        </EmptyStateText>
                    ) : (
                        <SectionGrid>
                            {herbariumSheets.map((sheet) => (
                                <Link
                                    key={sheet.sheet_id}
                                    href={`/plant-details?sheet_id=${sheet.sheet_id}`}
                                    style={{ textDecoration: 'none', display: 'block', height: '100%' }}
                                >
                                    <HistoryCard style={{ cursor: 'pointer' }}>
                                        <CardTitleArea>
                                            <div className="species-label">Herbarium Sheet</div>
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
                                                    alt="specimen"
                                                    loading="lazy"
                                                    onError={(e) => {
                                                        (e.target as HTMLImageElement).src =
                                                            imageNotFoundPlaceholder(300, 180, 'No Image');
                                                    }}
                                                />
                                            ) : (
                                                <EmptyImageText>No image</EmptyImageText>
                                            )}
                                        </CardImageStage>

                                        <ProgressFooter $gap="0.6rem">
                                            <MetaLine>
                                                <span><User size={12} /> Collector</span>
                                                <span>{sheet.collector_name || 'Unknown'}</span>
                                            </MetaLine>
                                            <MetaLine>
                                                <span><MapPin size={12} /> Locality</span>
                                                <span>{sheet.locality || sheet.country || 'N/A'}</span>
                                            </MetaLine>
                                            <MetaLine>
                                                <span><Calendar size={12} /> Collected</span>
                                                <span>{formatDate(sheet.collection_date)}</span>
                                            </MetaLine>
                                            <MetaLine>
                                                <span><Building2 size={12} /> Institution</span>
                                                <span>{sheet.institution_name || 'N/A'}</span>
                                            </MetaLine>
                                            {(Object.keys(sheet.measurements) as ComponentType[]).map((componentType) => {
                                                const m = sheet.measurements[componentType]!;
                                                return (
                                                    <MetaLine key={componentType}>
                                                        <span><Ruler size={12} /> {COMPONENT_TYPE_LABELS[componentType]}</span>
                                                        <span>
                                                            {formatMeasurement(m.area, 'cm²')} area, {formatMeasurement(m.perimeter, 'cm')} perimeter
                                                        </span>
                                                    </MetaLine>
                                                );
                                            })}
                                        </ProgressFooter>
                                    </HistoryCard>
                                </Link>
                            ))}
                        </SectionGrid>
                    )}
                </SectionBlock>

                <SectionBlock>
                    <SectionHeading>
                        <span>Identification Requests ({identificationRequests.length})</span>
                    </SectionHeading>

                    {identificationRequests.length === 0 ? (
                        <EmptyStateText>
                            No identification requests have matched this species yet.
                        </EmptyStateText>
                    ) : (
                        <SectionGrid>
                            {identificationRequests.map((req) => {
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
                                                {statusLabel(req.status)}
                                            </StatusBadge>

                                            <CardTitleArea>
                                                <div className="species-label">Job ID</div>
                                                <h3>#{req.id}</h3>
                                            </CardTitleArea>

                                            <CardImageStage $height="180px">
                                                {req.is_corrected && <HumanBadge>Human Corrected</HumanBadge>}
                                                {req.image_url ? (
                                                    <CardImagePreview src={req.image_url} alt="specimen" loading="lazy" />
                                                ) : (
                                                    <EmptyImageText>No image</EmptyImageText>
                                                )}
                                            </CardImageStage>

                                            <ProgressFooter $pushDown>
                                                {displaySpecies && (
                                                    <PredictionRow>
                                                        <label>
                                                            <span>{req.is_corrected ? 'Human correction' : 'Top match'}</span>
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
                                                    Uploaded by: {req.user?.name ?? 'Unknown user'}
                                                </InlineMeta>
                                                <InlineMeta>
                                                    Created: {formatDisplayDateTime(req.created_at)}
                                                </InlineMeta>
                                            </ProgressFooter>
                                        </HistoryCard>
                                    </Link>
                                );
                            })}
                        </SectionGrid>
                    )}
                </SectionBlock>

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
