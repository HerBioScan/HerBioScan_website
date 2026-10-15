import React from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { formatDisplayDateTime } from '@/lib/formatDisplayDateTime';
import { formatScientificName } from '@/lib/formatScientificName';
import { resolveXsrfCookie } from '@/lib/csrf';
import { useTranslation } from '@/lib/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, router } from '@inertiajs/react';
import { ChevronRight, X, Maximize2, Lock } from 'lucide-react';
import {
    PageContainer,
    MainContent,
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
    typography,
} from '@/styles/shared';

// ─── Helpers ─────────────────────────────────────────────────────────────────

type FilterKey = 'all' | 'successful' | 'processing' | 'failed';

const FILTERS: FilterKey[] = ['all', 'successful', 'processing', 'failed'];

const SECTIONS: Exclude<FilterKey, 'all'>[] = [
    'successful',
    'processing',
    'failed',
];

const HistoryGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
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

    font-size: ${typography.sizes.small};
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
    font-size: ${typography.sizes.small};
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
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        margin-bottom: 4px;
    }

    .species-name {
        font-size: ${typography.sizes.small};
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
    font-size: ${typography.sizes.small};
    font-weight: 500;
    color: ${(props) => props.theme.text};

    .match-percent {
        font-weight: 800;
        color: ${(props) => props.theme.accent};
    }
`;

const InlineMeta = styled.div`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(props) => props.theme.mutedText};
    margin-top: 8px;
    text-align: center;
`;

const ErrorBlock = styled.div`
    margin-top: 4px;
    padding: 0.6rem 0.75rem;
    border-radius: 0.75rem;
    background: #fef2f2;
    border: 1px solid #fecaca;
`;

const ErrorLabel = styled.div`
    font-size: ${typography.sizes.small};
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: #991b1b;
    margin-bottom: 3px;
`;

const ErrorText = styled.div`
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: #b91c1c;
    word-break: break-word;
    line-height: 1.4;
`;

const SmallBtn = styled.button<{
    $variant?: 'danger' | 'success' | 'neutral';
}>`
    font-size: 0.7rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 0.3rem 0.6rem;
    border-radius: 0.5rem;
    border: none;
    cursor: pointer;
    transition: opacity 0.15s;
    background: ${({ $variant }) =>
        $variant === 'danger'
            ? '#fee2e2'
            : $variant === 'success'
              ? '#dcfce7'
              : '#e0e7ff'};
    color: ${({ $variant }) =>
        $variant === 'danger'
            ? '#991b1b'
            : $variant === 'success'
              ? '#166534'
              : '#3730a3'};
    &:hover {
        opacity: 0.8;
    }
    &:disabled {
        opacity: 0.4;
        cursor: default;
    }
`;

const Banner = styled.div<{ $tone: 'error' | 'info' }>`
    border-radius: 0.8rem;
    border: 1px solid
        ${(props) => (props.$tone === 'error' ? '#fecaca' : '#dbeafe')};
    background: ${(props) => (props.$tone === 'error' ? '#fef2f2' : '#eff6ff')};
    color: ${(props) => (props.$tone === 'error' ? '#991b1b' : '#1d4ed8')};
    padding: 0.75rem 0.9rem;
    margin-bottom: 1rem;
    font-size: ${typography.sizes.small};
    font-weight: 700;
`;

const SectionBlock = styled.div`
    margin-bottom: 2.5rem;
`;

const ClickableLabel = styled.label`
    display: inline-flex;
    text-align: left;
    font-size: ${typography.sizes.medium};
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
    onRetry,
    retrying,
}: {
    job: any;
    getBadgeTone: (status: string) => 'ready' | 'processing' | 'failed';
    formatConfidence: (n: number) => string;
    onRetry: (jobId: number) => void;
    retrying: boolean;
}) {
    const { t } = useTranslation();
    const tone = getBadgeTone(job.status);
    const statusLabel =
        job.status === 'completed'
            ? t('history.status.completed')
            : job.status === 'corrected'
              ? t('history.status.corrected')
              : job.status === 'processing' || job.status === 'pending'
                ? t('history.status.processing')
                : t('history.status.failed');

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
                <div className="species-label">{t('job.runName')}</div>
                <h3>
                    {t('digitisation.msg.runFallback', {
                        date: formatDisplayDateTime(job.created_at),
                    })}
                </h3>
            </CardTitleArea>

            <CardImageStage $height="400px">
                {job.status === 'corrected' && (
                    <HumanBadge>{t('history.humanCorrected')}</HumanBadge>
                )}
                {job.image_path ? (
                    <CardImagePreview
                        src={`${job.image_url}`}
                        alt={t('history.specimenAlt')}
                    />
                ) : (
                    <EmptyImageText>{t('history.noImage')}</EmptyImageText>
                )}
            </CardImageStage>

            <ProgressFooter $pushDown>
                {job.status === 'corrected' && job.corrected_species && (
                    <>
                        <PredictionRow>
                            <label>
                                <span>{t('history.humanCorrection')}</span>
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
                                    <span>{t('history.additionalMatches')}</span>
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
                                <span>{t('history.topMatch')}</span>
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
                                    <span>{t('history.additionalMatches')}</span>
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
                        <label>{t('history.processing')}</label>
                        <div className="species-name">
                            {t('history.analysing')}
                        </div>
                        <BarBg>
                            <BarFill $width={0} />
                        </BarBg>
                    </PredictionRow>
                )}

                {job.status === 'failed' && (
                    <PredictionRow>
                        <label>{t('history.error')}</label>
                        <div className="species-name">
                            {job.error_message ||
                                t('history.identificationFailed')}
                        </div>
                        <BarBg>
                            <BarFill $width={0} $color="#ef4444" />
                        </BarBg>
                    </PredictionRow>
                )}

                {job.is_stuck ? (
                    <ErrorBlock>
                        <ErrorLabel>{t('history.noProgress')}</ErrorLabel>
                        <ErrorText>{t('history.stuckBody')}</ErrorText>
                    </ErrorBlock>
                ) : null}

                {!job.is_shared && (job.status === 'failed' || job.is_stuck) ? (
                    <SmallBtn
                        $variant="neutral"
                        disabled={retrying}
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onRetry(job.id);
                        }}
                        style={{
                            width: '100%',
                            textAlign: 'center',
                            marginTop: '0.4rem',
                        }}
                    >
                        {retrying
                            ? t('history.retrying')
                            : t('history.retryJob')}
                    </SmallBtn>
                ) : null}

                <InlineMeta>
                    {t('history.created', {
                        date: formatDisplayDateTime(job.created_at),
                    })}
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
    const { t } = useTranslation();
    const [jobs, setJobs] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
    const [retryingJobId, setRetryingJobId] = useState<number | null>(null);

    const jobsRef = useRef<any[]>([]);
    useEffect(() => {
        jobsRef.current = jobs;
    }, [jobs]);

    const fetchDashboard = useCallback(async () => {
        try {
            const response = await fetch('/api/identification-dashboard');
            const data = await response.json();
            setJobs(data.jobs || []);
        } catch (error) {
            console.error('Failed to fetch dashboard:', error);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchDashboard();

        // The page fetches once on mount and otherwise has no way to learn
        // a job finished (or got stuck) short of a manual reload — poll
        // while anything is still in progress so status/is_stuck stay fresh.
        const interval = setInterval(() => {
            const hasActiveJobs = jobsRef.current.some(
                (j) => getJobCategory(j.status) === 'processing',
            );
            if (hasActiveJobs) fetchDashboard();
        }, 15000);

        return () => clearInterval(interval);
    }, [fetchDashboard]);

    const handleRetry = useCallback(
        async (jobId: number) => {
            setRetryingJobId(jobId);
            try {
                const res = await fetch(`/api/identify/${jobId}/retry`, {
                    method: 'POST',
                    headers: { 'X-XSRF-TOKEN': resolveXsrfCookie() },
                    credentials: 'include',
                });
                const payload = await res.json().catch(() => null);
                if (!res.ok) {
                    alert(payload?.error || t('identification.retryFailed'));
                    return;
                }
                await fetchDashboard();
            } catch (err) {
                console.error('Retry failed:', err);
                alert(t('identification.cannotReachServer'));
            } finally {
                setRetryingJobId(null);
            }
        },
        [fetchDashboard, t],
    );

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
                <Header>
                    <h1>{t('history.title')}</h1>
                    <p>{t('history.subtitle')}</p>
                </Header>

                {loading && jobs.length === 0 ? (
                    <Banner $tone="info">{t('history.loading')}</Banner>
                ) : null}

                {!loading && jobs.length === 0 ? (
                    <Banner $tone="info">{t('history.empty')}</Banner>
                ) : null}

                {hasJobs && (
                    <>
                        <FilterBar>
                            {FILTERS.map((key) => {
                                const count =
                                    key === 'all' ? jobs.length : counts[key];
                                return (
                                    <FilterPill
                                        key={key}
                                        $active={activeFilter === key}
                                        onClick={() => setActiveFilter(key)}
                                    >
                                        {t(`history.filters.${key}`)}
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
                                {SECTIONS.map((key) => {
                                    const sectionJobs = jobs.filter(
                                        (j) => getJobCategory(j.status) === key,
                                    );
                                    if (sectionJobs.length === 0) return null;
                                    return (
                                        <SectionBlock key={key}>
                                            <SectionHeading>
                                                <span>
                                                    {t(
                                                        `history.filters.${key}`,
                                                    )}{' '}
                                                    (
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
                                                        onRetry={handleRetry}
                                                        retrying={
                                                            retryingJobId ===
                                                            job.id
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
                                            formatConfidence={formatConfidence}
                                            onRetry={handleRetry}
                                            retrying={
                                                retryingJobId === job.id
                                            }
                                        />
                                    ))}
                                </HistoryGrid>
                                {visibleJobs.length === 0 && (
                                    <Banner $tone="info">
                                        {t('history.noJobsOfType', {
                                            type: t(
                                                `history.filters.${activeFilter}`,
                                            ),
                                        })}
                                    </Banner>
                                )}
                            </>
                        )}
                    </>
                )}
                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
