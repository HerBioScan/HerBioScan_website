import React from 'react';
import styled from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import { formatDisplayDateTime } from '@/lib/formatDisplayDateTime';
import { formatScientificName } from '@/lib/formatScientificName';
import { useEffect, useState } from 'react';
import { Link, router } from '@inertiajs/react';
import { ChevronRight, X, Maximize2, Lock } from 'lucide-react';
import {
    PageContainer,
    MainContent,
    ContentWrapper,
    PageHeader as Header,
    SectionHeading,
    StatusBadge,
    HistoryCard,
    FilterBar,
    FilterPill,
    PillCount,
    CardTitleArea,
    CardImageStage,
    BarBg,
    BarFill,
    ProgressFooter,
} from '@/styles/shared';

type FilterKey = 'all' | 'successful' | 'processing' | 'failed';

const FILTERS: { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'successful', label: 'Completed' },
    { key: 'processing', label: 'In Progress' },
    { key: 'failed', label: 'Failed' },
];

const SECTIONS: { key: Exclude<FilterKey, 'all'>; label: string }[] = [
    { key: 'successful', label: 'Completed' },
    { key: 'processing', label: 'In Progress' },
    { key: 'failed', label: 'Failed' },
];

const HistoryGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 2rem;
    padding-bottom: 3rem;
`;

const HumanBadge = styled.div`
    position: absolute;
    bottom: 1rem;
    right: 1rem;

    background: #dce7fc;
    color: #166534;
    border: 1px solid #bbf7d0;

    padding: 0.25rem 0.6rem;
    border-radius: 1rem;

    font-size: 0.75rem;
    font-weight: 800;
    text-transform: uppercase;

    border: 1px solid #bae6fd;
`;

const CardImagePreview = styled.img`
    width: 100%;
    height: 100%;
    object-fit: contain;
`;

const EmptyImageText = styled.span`
    font-size: 0.75rem;
    text-transform: uppercase;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: ${(props) => props.theme.mutedText};
`;

const PredictionRow = styled.div`
    display: flex;
    flex-direction: column;
    gap: 4px;

    label {
        display: flex;
        justify-content: space-between;
        font-size: 0.75rem;
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        margin-bottom: 4px;
    }

    .species-name {
        font-size: 0.8rem;
        font-weight: 600;
        color: ${(props) => props.theme.text};
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
`;

const AdditionalMatches = styled.div`
    margin-top: 8px;
    border-top: 1px solid ${(props) => props.theme.background}80;
    padding-top: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
`;

const MatchItem = styled.div`
    display: flex;
    justify-content: space-between;
    font-size: 0.75rem;
    font-weight: 500;
    color: ${(props) => props.theme.text};

    .match-percent {
        font-weight: 800;
        color: ${(props) => props.theme.accent};
    }
`;

const InlineMeta = styled.div`
    font-size: 0.75rem;
    font-weight: 700;
    color: ${(props) => props.theme.mutedText};
    margin-top: 8px;
    text-align: center;
`;

const Banner = styled.div<{ $tone: 'error' | 'info' }>`
    border-radius: 0.8rem;
    border: 1px solid
        ${(props) => (props.$tone === 'error' ? '#fecaca' : '#dbeafe')};
    background: ${(props) => (props.$tone === 'error' ? '#fef2f2' : '#eff6ff')};
    color: ${(props) => (props.$tone === 'error' ? '#991b1b' : '#1d4ed8')};
    padding: 0.75rem 0.9rem;
    margin-bottom: 1rem;
    font-size: 0.78rem;
    font-weight: 700;
`;

const SectionBlock = styled.div`
    margin-bottom: 2.5rem;
`;

const ClickableLabel = styled.label`
    display: inline-flex;
    text-align: left;
    font-size: 1rem;
    justify-content: center;
    font-weight: 1000;
    color: ${(props) => props.theme.text};
    cursor: pointer;
    transition: color 0.2s ease;

    &:hover {
        color: #166534;
    }
    svg {
        /* Adjust the Y value (e.g., 1px or -1px) until it looks perfectly balanced to your eye */
        transform: translateY(3px);
    }
`;
// ---------- Component ----------
function getJobCategory(status: string): Exclude<FilterKey, 'all'> {
    if (status === 'completed' || status === 'corrected') return 'successful';
    if (status === 'failed') return 'failed';
    return 'processing';
}

function JobCard({
    job,
    getBadgeTone,
    formatConfidence,
}: {
    job: any;
    getBadgeTone: (status: string) => 'ready' | 'processing' | 'failed';
    formatConfidence: (n: number) => string;
}) {
    const tone = getBadgeTone(job.status);
    const statusLabel =
        job.status === 'completed'
            ? 'Completed'
            : job.status === 'corrected'
              ? 'Corrected'
              : job.status === 'processing' || job.status === 'pending'
                ? 'Processing'
                : 'Failed';

    const topPrediction = job.predictions?.[0] || null;
    const topSpecies = topPrediction
        ? formatScientificName(topPrediction.species)
        : job.predicted_species
          ? formatScientificName(job.predicted_species)
          : '—';
    const topConfidence = topPrediction
        ? topPrediction.confidence
        : job.confidence || 0;
    const additionalPredictions = job.predictions?.slice(1) || [];

    const isNavigable =
        job.status === 'completed' || job.status === 'corrected';

    const card = (
        <HistoryCard style={{ cursor: isNavigable ? 'pointer' : 'default' }}>
            <StatusBadge $tone={tone}>{statusLabel}</StatusBadge>

            <CardTitleArea>
                <div className="species-label">Job ID</div>
                <h3>#{job.id}</h3>
            </CardTitleArea>

            <CardImageStage>
                {job.status === 'corrected' && (
                    <HumanBadge>Human Corrected</HumanBadge>
                )}
                {job.image_path ? (
                    <CardImagePreview
                        src={`/storage/${job.image_path}`}
                        alt="specimen"
                    />
                ) : (
                    <EmptyImageText>No image</EmptyImageText>
                )}
            </CardImageStage>

            <ProgressFooter $pushDown>
                {job.status === 'corrected' && job.corrected_species && (
                    <>
                        <PredictionRow>
                            <label>
                                <span>Human correction</span>
                                <span>100%</span>
                            </label>
                            <div className="species-name">
                                {formatScientificName(job.corrected_species)}
                            </div>
                            <BarBg>
                                <BarFill $width={100} $color="#2563eb" />
                            </BarBg>
                        </PredictionRow>
                        {job.predictions?.length > 0 && (
                            <AdditionalMatches>
                                <ClickableLabel>
                                    <span>Additional Matches</span>
                                    <ChevronRight size={20} />
                                </ClickableLabel>
                            </AdditionalMatches>
                        )}
                    </>
                )}

                {job.status === 'completed' && topPrediction && (
                    <>
                        <PredictionRow>
                            <label>
                                <span>Top match</span>
                                <span>{formatConfidence(topConfidence)}%</span>
                            </label>
                            <div className="species-name">{topSpecies}</div>
                            <BarBg>
                                <BarFill $width={topConfidence} />
                            </BarBg>
                        </PredictionRow>
                        {additionalPredictions.length > 0 && (
                            <AdditionalMatches>
                                <ClickableLabel>
                                    <span>Additional Matches</span>
                                    <ChevronRight size={20} />
                                </ClickableLabel>
                                {/*
                  {additionalPredictions.slice(0, 3).map((pred: any, idx: number) => (
                    <MatchItem key={idx}>
                      <span>{formatScientificName(pred.species)}</span>
                      <span className="match-percent">{formatConfidence(pred.confidence)}%</span>
                    </MatchItem>
                  ))}
                    */}
                            </AdditionalMatches>
                        )}
                    </>
                )}

                {(job.status === 'processing' || job.status === 'pending') && (
                    <PredictionRow>
                        <label>Processing</label>
                        <div className="species-name">
                            Your image is being analysed…
                        </div>
                        <BarBg>
                            <BarFill $width={0} />
                        </BarBg>
                    </PredictionRow>
                )}

                {job.status === 'failed' && (
                    <PredictionRow>
                        <label>Error</label>
                        <div className="species-name">
                            {job.error_message || 'Identification failed'}
                        </div>
                        <BarBg>
                            <BarFill $width={0} $color="#ef4444" />
                        </BarBg>
                    </PredictionRow>
                )}

                <InlineMeta>
                    Created: {formatDisplayDateTime(job.created_at)}
                </InlineMeta>
            </ProgressFooter>
        </HistoryCard>
    );

    return isNavigable ? (
        <Link
            href={`/identification/${job.id}`}
            style={{ textDecoration: 'none', display: 'block', height: '100%' }}
        >
            {card}
        </Link>
    ) : (
        <div style={{ display: 'block', height: '100%' }}>{card}</div>
    );
}

export default function HistoryPage() {
    const [jobs, setJobs] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeFilter, setActiveFilter] = useState<FilterKey>('all');

    useEffect(() => {
        async function fetchDashboard() {
            try {
                const response = await fetch('/api/identification-dashboard');
                const data = await response.json();
                setJobs(data.jobs || []);
            } catch (error) {
                console.error('Failed to fetch dashboard:', error);
            } finally {
                setLoading(false);
            }
        }

        fetchDashboard();
    }, []);

    // Helper to map status to badge tone
    const getBadgeTone = (
        status: string,
    ): 'ready' | 'processing' | 'failed' => {
        if (status === 'completed' || status === 'corrected') return 'ready';
        if (status === 'failed') return 'failed';
        return 'processing';
    };

    const formatConfidence = (confidence: number) =>
        Number(confidence).toFixed(2);

    const counts: Record<Exclude<FilterKey, 'all'>, number> = {
        successful: 0,
        processing: 0,
        failed: 0,
    };
    jobs.forEach((j) => {
        counts[getJobCategory(j.status)]++;
    });

    const visibleJobs =
        activeFilter === 'all'
            ? jobs
            : jobs.filter((j) => getJobCategory(j.status) === activeFilter);

    const hasJobs = jobs.length > 0;

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <ContentWrapper>
                    <Header>
                        <h1>Identification Jobs</h1>
                        <p>All uploaded specimens and processing status</p>
                    </Header>

                    {loading && jobs.length === 0 ? (
                        <Banner $tone="info">Loading jobs...</Banner>
                    ) : null}

                    {!loading && jobs.length === 0 ? (
                        <Banner $tone="info">
                            No identification jobs found. Upload an image to
                            start.
                        </Banner>
                    ) : null}

                    {hasJobs && (
                        <>
                            <FilterBar>
                                {FILTERS.map(({ key, label }) => {
                                    const count =
                                        key === 'all'
                                            ? jobs.length
                                            : counts[key];
                                    return (
                                        <FilterPill
                                            key={key}
                                            $active={activeFilter === key}
                                            onClick={() => setActiveFilter(key)}
                                        >
                                            {label}
                                            <PillCount
                                                $active={activeFilter === key}
                                            >
                                                {count}
                                            </PillCount>
                                        </FilterPill>
                                    );
                                })}
                            </FilterBar>

                            {activeFilter === 'all' ? (
                                <>
                                    {SECTIONS.map(({ key, label }) => {
                                        const sectionJobs = jobs.filter(
                                            (j) =>
                                                getJobCategory(j.status) ===
                                                key,
                                        );
                                        if (sectionJobs.length === 0)
                                            return null;
                                        return (
                                            <SectionBlock key={key}>
                                                <SectionHeading>
                                                    <span>
                                                        {label} (
                                                        {sectionJobs.length})
                                                    </span>
                                                </SectionHeading>
                                                <HistoryGrid>
                                                    {sectionJobs.map((job) => (
                                                        <JobCard
                                                            key={job.id}
                                                            job={job}
                                                            getBadgeTone={
                                                                getBadgeTone
                                                            }
                                                            formatConfidence={
                                                                formatConfidence
                                                            }
                                                        />
                                                    ))}
                                                </HistoryGrid>
                                            </SectionBlock>
                                        );
                                    })}
                                </>
                            ) : (
                                <>
                                    <HistoryGrid>
                                        {visibleJobs.map((job) => (
                                            <JobCard
                                                key={job.id}
                                                job={job}
                                                getBadgeTone={getBadgeTone}
                                                formatConfidence={
                                                    formatConfidence
                                                }
                                            />
                                        ))}
                                    </HistoryGrid>
                                    {visibleJobs.length === 0 && (
                                        <Banner $tone="info">
                                            No{' '}
                                            {
                                                FILTERS.find(
                                                    (f) =>
                                                        f.key === activeFilter,
                                                )?.label
                                            }{' '}
                                            jobs.
                                        </Banner>
                                    )}
                                </>
                            )}
                        </>
                    )}
                </ContentWrapper>
            </MainContent>
        </PageContainer>
    );
}
