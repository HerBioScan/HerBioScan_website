import { Link, router } from '@inertiajs/react';
import { ChevronRight, X, Maximize2, Lock } from 'lucide-react';
import React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { LoadingIndicator } from '@/components/loading-indicator';
import { NoImage } from '@/components/no-image';
import { Pagination } from '@/components/pagination';
import { withFrom } from '@/lib/backNavigation';
import { resolveXsrfCookie } from '@/lib/csrf';
import { formatDisplayDateTime } from '@/lib/formatDisplayDateTime';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import {
    PageContainer,
    MainContent,
    PageHeader as Header,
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

type DashboardResponse = {
    data: any[];
    meta?: { current_page?: number; last_page?: number; per_page?: number; total?: number };
    counts?: Record<FilterKey, number>;
};

const POLL_INTERVAL_MS = 15000;

const PAGE_SIZE = 9;

const jobsUrlFor = (filter: FilterKey, page: number) =>
    `/api/identification-dashboard?per_page=${PAGE_SIZE}&page=${page}&filter=${filter}`;

const pageKey = (filter: FilterKey, page: number) => `${filter}:${page}`;

// Stable fallback so `jobs` keeps its identity while a page is uncached.
const NO_JOBS: any[] = [];

const FETCH_INIT: RequestInit = {
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'same-origin',
};

// Cards per row; fixed so the layout doesn't change on resize (same as the Species page).
// PAGE_SIZE (9) fills exactly three rows.
const GRID_COLUMNS = 3;
const CARD_MIN_WIDTH = '380px';
const CARD_MAX_WIDTH = '480px';

// Holds the card grid and its pagination together.
const CardsContainer = styled.div`
    width: 100%;
`;

// On screens too narrow for GRID_COLUMNS cards the grid scrolls sideways here
// instead of reflowing; the pagination below stays in view.
const GridScroll = styled.div`
    width: 100%;
    overflow-x: auto;
    padding-bottom: 0.5rem;
`;

const CardGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(${GRID_COLUMNS}, minmax(${CARD_MIN_WIDTH}, ${CARD_MAX_WIDTH}));
    justify-content: center;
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

// Extra top padding so the status badge sits above "Run name" (same as the Job page).
const JobTitleArea = styled(CardTitleArea)`
    padding-top: 3.25rem;
`;

const CardImagePreview = styled.img`
    width: 100%;
    height: 100%;
    object-fit: contain;
`;

// Fills the space between the image and "Created" and centres the card's info in it,
// so cards with little info (failed / completed) don't leave a gap at the bottom.
const CardInfo = styled.div`
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1rem;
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
    margin-top: auto;
    padding-top: 8px;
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

    // Show the "no image" placeholder instead of a broken image icon when the image fails to load.
    const [imgFailed, setImgFailed] = useState(false);
    useEffect(() => setImgFailed(false), [job.image_url]);
    const statusLabel =
        job.status === 'completed'
            ? t('history.status.completed')
            : job.status === 'corrected'
              ? t('history.status.corrected')
              : job.status === 'processing' || job.status === 'pending'
                ? t('history.filters.processing')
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
        <HistoryCard
            style={{ cursor: isNavigable ? 'pointer' : 'default', height: '100%' }}
        >
            <StatusBadge $tone={tone}>{statusLabel}</StatusBadge>

            <JobTitleArea>
                <div className="species-label">{t('job.runName')}</div>
                <h3>
                    {t('digitisation.msg.runFallback', {
                        date: formatDisplayDateTime(job.created_at),
                    })}
                </h3>
            </JobTitleArea>

            <CardImageStage $height="400px">
                {job.status === 'corrected' && (
                    <HumanBadge>{t('history.humanCorrected')}</HumanBadge>
                )}
                {job.image_path && !imgFailed ? (
                    <CardImagePreview
                        src={`${job.image_url}`}
                        alt={t('history.specimenAlt')}
                        onError={() => setImgFailed(true)}
                    />
                ) : (
                    <NoImage width={300} height={400} />
                )}
            </CardImageStage>

            <ProgressFooter $pushDown style={{ flex: 1, minHeight: '12rem' }}>
                <CardInfo>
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
                    <ErrorBlock>
                        <ErrorLabel>{t('history.failureReason')}</ErrorLabel>
                        <ErrorText>
                            {job.error_message ||
                                t('history.identificationFailed')}
                        </ErrorText>
                    </ErrorBlock>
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
                            padding: '0.65rem 1rem',
                            fontSize: '0.8rem',
                        }}
                    >
                        {retrying
                            ? t('history.retrying')
                            : t('history.retryJob')}
                    </SmallBtn>
                ) : null}
                </CardInfo>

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
            href={withFrom(`/identification/${job.id}`)}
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
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
    // Filtering and paging happen on the server. Fetched pages are cached per
    // filter+page, and the other filters' current pages plus the next page are
    // prefetched, so switching pills or pages is instant and refreshes in the
    // background.
    const [jobsByKey, setJobsByKey] = useState<Record<string, any[]>>({});
    const [pages, setPages] = useState<Partial<Record<FilterKey, number>>>({});
    const [serverCounts, setServerCounts] = useState<Record<FilterKey, number> | null>(null);
    const totalPagesFor = (filter: FilterKey) =>
        Math.max(1, Math.ceil((serverCounts?.[filter] ?? 0) / PAGE_SIZE));
    const totalPages = totalPagesFor(activeFilter);
    // Clamped at render (jobs can disappear), never written back.
    const page = Math.min(pages[activeFilter] ?? 1, totalPages);
    const cacheKey = pageKey(activeFilter, page);
    const jobs = jobsByKey[cacheKey] ?? NO_JOBS;
    const jobsUrl = jobsUrlFor(activeFilter, page);
    const prefetchingRef = useRef<Set<string>>(new Set());
    const [retryingJobId, setRetryingJobId] = useState<number | null>(null);

    const jobsRef = useRef<any[]>([]);
    useEffect(() => {
        jobsRef.current = jobs;
    }, [jobs]);

    const fetchDashboard = useCallback(async () => {
        try {
            const response = await fetch(jobsUrl, FETCH_INIT);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const payload: DashboardResponse = await response.json();
            const data = Array.isArray(payload.data) ? payload.data : [];
            setJobsByKey((prev) => ({ ...prev, [cacheKey]: data }));
            if (payload.counts) setServerCounts(payload.counts);
            setLoadError(false);
        } catch (error) {
            console.error('Failed to fetch dashboard:', error);
            setLoadError(true);
        } finally {
            setLoading(false);
        }
    }, [jobsUrl, cacheKey]);

    useEffect(() => {
        fetchDashboard();

        // The page fetches on mount/page change and otherwise has no way to
        // learn a job finished (or got stuck) — poll while anything on the
        // current page is still in progress so status/is_stuck stay fresh.
        const interval = setInterval(() => {
            const hasActiveJobs = jobsRef.current.some(
                (j) => getJobCategory(j.status) === 'processing',
            );
            if (hasActiveJobs) fetchDashboard();
        }, POLL_INTERVAL_MS);

        return () => clearInterval(interval);
    }, [fetchDashboard]);

    // Warm what the user is likely to click next: each other filter's current
    // page, and this filter's next page. (The visible page is the poll's job.)
    useEffect(() => {
        if (!serverCounts) return;
        const wanted: [FilterKey, number][] = FILTERS.filter(
            (key) => key !== activeFilter && serverCounts[key] > 0,
        ).map((key) => [key, Math.min(pages[key] ?? 1, totalPagesFor(key))]);
        if (page < totalPages) wanted.push([activeFilter, page + 1]);

        wanted.forEach(([key, pageNo]) => {
            const k = pageKey(key, pageNo);
            if (jobsByKey[k] || prefetchingRef.current.has(k)) return;
            prefetchingRef.current.add(k);
            fetch(jobsUrlFor(key, pageNo), FETCH_INIT)
                .then((r) => r.json())
                .then((payload: DashboardResponse) => {
                    const data = payload.data;
                    if (Array.isArray(data))
                        setJobsByKey((prev) => (prev[k] ? prev : { ...prev, [k]: data }));
                })
                .catch(() => {})
                .finally(() => prefetchingRef.current.delete(k));
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- totalPagesFor/pages derive from the listed deps
    }, [serverCounts, activeFilter, page, totalPages, jobsByKey]);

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

    // Totals come from the server so pills stay correct beyond the loaded page.
    const counts: Record<FilterKey, number> = serverCounts ?? {
        all: jobs.length,
        successful: 0,
        processing: 0,
        failed: 0,
    };

    const hasJobs = counts.all > 0;

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header>
                    <h1>{t('history.title')}</h1>
                    <p>{t('history.subtitle')}</p>
                </Header>

                {loading && jobs.length === 0 ? (
                    <LoadingIndicator label={t('history.loading')} />
                ) : null}

                {loadError ? (
                    <Banner $tone="error" role="alert">
                        {t('history.loadFailed')}{' '}
                        <button
                            type="button"
                            style={{ font: 'inherit', textDecoration: 'underline', background: 'none', border: 0, color: 'inherit', cursor: 'pointer' }}
                            onClick={() => {
                                setLoading(true);
                                void fetchDashboard();
                            }}
                        >
                            {t('history.tryAgain')}
                        </button>
                    </Banner>
                ) : null}

                {!loading && !loadError && !hasJobs ? (
                    <Banner $tone="info">{t('history.empty')}</Banner>
                ) : null}

                {hasJobs && (
                    <>
                        <FilterBar>
                            {FILTERS.map((key) => {
                                const count = counts[key];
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

                        <CardsContainer>
                            <GridScroll>
                                <CardGrid>
                                    {jobs.map((job) => (
                                        <JobCard
                                            key={job.id}
                                            job={job}
                                            getBadgeTone={getBadgeTone}
                                            formatConfidence={formatConfidence}
                                            onRetry={handleRetry}
                                            retrying={retryingJobId === job.id}
                                        />
                                    ))}
                                </CardGrid>
                            </GridScroll>

                            <Pagination
                                page={page}
                                totalPages={totalPages}
                                onChange={(p) =>
                                    setPages((prev) => ({ ...prev, [activeFilter]: p }))
                                }
                            />
                        </CardsContainer>

                        {jobsByKey[cacheKey] === undefined && !loadError ? (
                            <LoadingIndicator label={t('history.loading')} />
                        ) : null}

                        {jobsByKey[cacheKey] !== undefined && jobs.length === 0 ? (
                            <Banner $tone="info">
                                {t('history.noJobsOfType', {
                                    type: t(`history.filters.${activeFilter}`),
                                })}
                            </Banner>
                        ) : null}
                    </>
                )}
                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
