import { Link, usePage } from '@inertiajs/react';
import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { Link, usePage } from '@inertiajs/react';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import {
    buildMainWorkflowProgress,
    normalizeWorkflowStatus,
    serviceProgressPercent,
} from '@/lib/workflow-progress';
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

function resolveCsrfToken(): string {
    const metaToken = document
        .querySelector('meta[name="csrf-token"]')
        ?.getAttribute('content')
        ?.trim();

    if (metaToken) {
        return metaToken;
    }

    const xsrfCookie = document.cookie
        .split('; ')
        .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
        ?.split('=')
        .slice(1)
        .join('=');

    return xsrfCookie ? decodeURIComponent(xsrfCookie) : '';
}

type FilterKey =
    | 'all'
    | 'awaitingStart'
    | 'successful'
    | 'processing'
    | 'failed';

type JobSummaryItem = {
    job_id: string;
    run_name: string | null;
    iqc_status: string;
    ocr_status: string;
    ocr_engine: string | null;
    ocr_progress_step: string | null;
    ocr_error_message: string | null;
    leafmachine_status: string;
    leafmachine_progress_step: string | null;
    error_message: string | null;
    uploaded_images_count: number;
    accepted_images_count: number;
    rejected_images_count: number;
    created_at: string | null;
    updated_at: string | null;
    is_active: boolean;
    awaiting_start: boolean;
    preview_url: string | null;
    preview_rotation: number | null;
};

type JobsSummaryResponse = {
    data: JobSummaryItem[];
    meta?: {
        current_page?: number;
        last_page?: number;
        per_page?: number;
        total?: number;
    };
};

const POLL_INTERVAL_MS = 4000;

const FILTERS: { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'awaitingStart', label: 'Pending Start' },
    { key: 'successful', label: 'Completed' },
    { key: 'processing', label: 'In Progress' },
    { key: 'failed', label: 'Failed' },
];

const SECTIONS: { key: Exclude<FilterKey, 'all'>; label: string }[] = [
    { key: 'awaitingStart', label: 'Pending Start' },
    { key: 'successful', label: 'Completed' },
    { key: 'processing', label: 'In Progress' },
    { key: 'failed', label: 'Failed' },
];

const SectionBlock = styled.div`
    margin-bottom: 2.5rem;
`;

const HistoryGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
    gap: 2rem;
    padding-bottom: 3rem;
`;

const CardImagePreview = styled.img<{ $rotation: number }>`
    width: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84%')};
    height: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84%')};
    object-fit: contain;
    transform: ${({ $rotation }) => `rotate(${$rotation}deg)`};
    transform-origin: center;
`;

const EmptyImageText = styled.span`
    font-size: ${typography.sizes.small};
    text-transform: uppercase;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: ${(props) => props.theme.mutedText};
`;

const ClickableModule = styled(Link)<{ $enabled: boolean }>`
    text-decoration: none;
    display: block;
    padding: 10px;
    border-radius: 1rem;
    transition: all 0.2s ease;
    cursor: ${(props) => (props.$enabled ? 'pointer' : 'default')};
    border: 1px solid transparent;

    ${(props) =>
        props.$enabled &&
        `
    &:hover {
      background: ${props.theme.background};
      border-color: ${props.theme.accent}40;
    }
  `}

    label {
        display: flex;
        justify-content: space-between;
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        margin-bottom: 6px;
        cursor: inherit;

        .action-text {
            color: ${(props) => props.theme.accent};
            opacity: ${(props) => (props.$enabled ? 1 : 0)};
        }
    }
`;

const InlineMeta = styled.div`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(props) => props.theme.mutedText};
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

function normalizeRotationDegrees(value: number | null | undefined): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 0;
    }

    return ((Math.round(value) % 360) + 360) % 360;
}

function getJobCategory(item: JobSummaryItem): Exclude<FilterKey, 'all'> {
    if (item.awaiting_start) return 'awaitingStart';

    const wf = buildMainWorkflowProgress({
        hasUploadedImages: item.uploaded_images_count > 0,
        iqcStatus: item.iqc_status,
        ocrStatus: item.ocr_status,
        leafmachineStatus: item.leafmachine_status,
        ocrProgressStep: item.ocr_progress_step,
        leafmachineProgressStep: item.leafmachine_progress_step,
    });
    if (wf.isCompleted) return 'successful';
    if (wf.isFailed) return 'failed';
    return 'processing';
}

function JobCard({
    item,
    onStart,
    starting,
}: {
    item: JobSummaryItem;
    onStart: (jobId: string) => void;
    starting: boolean;
}) {
    if (item.awaiting_start) {
        return (
            <HistoryCard key={item.job_id}>
                <StatusBadge $tone="info">Pending Start</StatusBadge>

                <CardTitleArea>
                    <div className="species-label">Run Name</div>
                    <h3>{item.run_name || `Job ${item.job_id.slice(0, 8)}`}</h3>
                </CardTitleArea>

                <CardImageStage $height="400px">
                    {item.preview_url ? (
                        <CardImagePreview
                            src={item.preview_url}
                            alt={item.run_name || item.job_id}
                            $rotation={normalizeRotationDegrees(
                                item.preview_rotation,
                            )}
                        />
                    ) : (
                        <EmptyImageText>No preview</EmptyImageText>
                    )}
                </CardImageStage>

                <ProgressFooter $gap="8px">
                    <InlineMeta>
                        {item.uploaded_images_count} photo
                        {item.uploaded_images_count === 1 ? '' : 's'} uploaded
                        — not started yet
                    </InlineMeta>
                    <PrimaryButton
                        type="button"
                        disabled={starting}
                        onClick={() => onStart(item.job_id)}
                    >
                        {starting ? 'Starting…' : 'Start Job'}
                    </PrimaryButton>
                </ProgressFooter>
            </HistoryCard>
        );
    }

    const ocrProgress = serviceProgressPercent(
        item.ocr_status,
        item.ocr_progress_step,
    );
    const leafmachineProgress = serviceProgressPercent(
        item.leafmachine_status,
        item.leafmachine_progress_step,
    );
    const engineLabel =
        item.ocr_engine === 'qwen'
            ? 'Qwen OCR'
            : item.ocr_engine === 'tesseract'
              ? 'Tesseract OCR'
              : (item.ocr_engine ?? 'Default');

    const workflow = buildMainWorkflowProgress({
        hasUploadedImages: item.uploaded_images_count > 0,
        iqcStatus: item.iqc_status,
        ocrStatus: item.ocr_status,
        leafmachineStatus: item.leafmachine_status,
        ocrProgressStep: item.ocr_progress_step,
        leafmachineProgressStep: item.leafmachine_progress_step,
    });

    const isOcrDone = normalizeWorkflowStatus(item.ocr_status) === 'completed';
    const isLm2Done =
        normalizeWorkflowStatus(item.leafmachine_status) === 'completed';
    const canOpenDetails =
        item.iqc_status === 'completed' ||
        ocrProgress > 0 ||
        leafmachineProgress > 0;
    const detailsHref = canOpenDetails
        ? `/digitisation1?job_id=${encodeURIComponent(item.job_id)}`
        : '#';

    let badgeTone: 'ready' | 'processing' | 'failed' = 'processing';
    if (workflow.isCompleted) {
        badgeTone = 'ready';
    } else if (workflow.isFailed) {
        badgeTone = 'failed';
    }

    const statusText = workflow.isCompleted
        ? 'Ready'
        : workflow.isFailed
          ? 'Failed'
          : 'Processing';

    return (
        <HistoryCard key={item.job_id}>
            <StatusBadge $tone={badgeTone}>{statusText}</StatusBadge>

            <CardTitleArea>
                <div className="species-label">Run Name</div>
                <h3>{item.run_name || `Job ${item.job_id.slice(0, 8)}`}</h3>
            </CardTitleArea>

            <CardImageStage $height="400px">
                {item.preview_url ? (
                    <CardImagePreview
                        src={item.preview_url}
                        alt={item.run_name || item.job_id}
                        $rotation={normalizeRotationDegrees(
                            item.preview_rotation,
                        )}
                    />
                ) : (
                    <EmptyImageText>No preview</EmptyImageText>
                )}
            </CardImageStage>

            <ProgressFooter $gap="8px">
                <InlineMeta>
                    Accepted: {item.accepted_images_count} | Rejected:{' '}
                    {item.rejected_images_count}
                </InlineMeta>
                <InlineMeta>OCR Engine: {engineLabel}</InlineMeta>

                <ClickableModule href={detailsHref} $enabled={canOpenDetails}>
                    <label>
                        <span>OCR Module {(isOcrDone || workflow.isFailed) && '→'}</span>
                        <span className="action-text">
                            {canOpenDetails
                                ? 'VIEW DETAILS'
                                : `${ocrProgress}%`}
                        </span>
                    </label>
                    <BarBg>
                        <BarFill
                            $width={ocrProgress}
                            $color={isOcrDone ? '#4a6741' : '#5d7356'}
                        />
                    </BarBg>
                </ClickableModule>

                <ClickableModule href={detailsHref} $enabled={canOpenDetails}>
                    <label>
                        <span>LeafMachine Module {(isLm2Done || workflow.isFailed) && '→'}</span>
                        <span className="action-text">
                            {canOpenDetails
                                ? 'VIEW DETAILS'
                                : `${leafmachineProgress}%`}
                        </span>
                    </label>
                    <BarBg>
                        <BarFill
                            $width={leafmachineProgress}
                            $color={isLm2Done ? '#4a6741' : '#5d7356'}
                        />
                    </BarBg>
                </ClickableModule>

                {workflow.isFailed &&
                (item.ocr_error_message || item.error_message) ? (
                    <ErrorBlock>
                        <ErrorLabel>Failure Reason</ErrorLabel>
                        {item.ocr_error_message ? (
                            <ErrorText>OCR: {item.ocr_error_message}</ErrorText>
                        ) : null}
                        {item.error_message ? (
                            <ErrorText>{item.error_message}</ErrorText>
                        ) : null}
                    </ErrorBlock>
                ) : null}
            </ProgressFooter>
        </HistoryCard>
    );
}

export default function HistoryPage() {
    const [jobs, setJobs] = useState<JobSummaryItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
    const userId = (usePage().props as any).auth?.user?.id as
        | number
        | undefined;
    const [startingJobId, setStartingJobId] = useState<string | null>(null);

    const handleStart = async (jobId: string) => {
        setStartingJobId(jobId);
        try {
            await fetch(
                `/api/digitisation/jobs/${encodeURIComponent(jobId)}/start`,
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'X-CSRF-TOKEN': resolveCsrfToken(),
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    credentials: 'same-origin',
                },
            );

            const response = await fetch(
                '/api/digitisation/jobs?per_page=24',
                {
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    credentials: 'same-origin',
                },
            );
            const payload = (await response.json()) as JobsSummaryResponse;
            if (Array.isArray(payload.data)) setJobs(payload.data);
        } finally {
            setStartingJobId(null);
        }
    };

    useEffect(() => {
        if (!window.Echo || !userId) return;

        const channel = window.Echo.private(`digitisation.user.${userId}`);
        channel.listen('DigitisationJobStatusUpdated', () => {
            fetch('/api/digitisation/jobs?per_page=24', {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
                credentials: 'same-origin',
            })
                .then((r) => r.json())
                .then((payload: unknown) => {
                    const data = (payload as JobsSummaryResponse).data;
                    if (Array.isArray(data)) setJobs(data);
                })
                .catch(() => {});
        });

        return () => {
            window.Echo?.leave(`digitisation.user.${userId}`);
        };
    }, [userId]);

    useEffect(() => {
        let cancelled = false;
        let timerId: number | null = null;

        const poll = async () => {
            try {
                const response = await fetch(
                    '/api/digitisation/jobs?per_page=24',
                    {
                        headers: {
                            Accept: 'application/json',
                            'X-Requested-With': 'XMLHttpRequest',
                        },
                        credentials: 'same-origin',
                    },
                );

                const payload = await response.json().catch(() => ({}));

                if (!response.ok) {
                    throw new Error(
                        (payload as { message?: string }).message ||
                            'Failed to load jobs.',
                    );
                }

                if (cancelled) {
                    return;
                }

                const typedPayload = payload as JobsSummaryResponse;
                const nextJobs = Array.isArray(typedPayload.data)
                    ? typedPayload.data
                    : [];

                setJobs(nextJobs);
                setError(null);

                if (
                    nextJobs.length === 0 ||
                    nextJobs.some((job) => job.is_active)
                ) {
                    timerId = window.setTimeout(() => {
                        void poll();
                    }, POLL_INTERVAL_MS);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(
                        err instanceof Error
                            ? err.message
                            : 'Failed to load jobs.',
                    );

                    timerId = window.setTimeout(() => {
                        void poll();
                    }, POLL_INTERVAL_MS);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        void poll();

        return () => {
            cancelled = true;
            if (timerId !== null) {
                window.clearTimeout(timerId);
            }
        };
    }, []);

    const counts: Record<Exclude<FilterKey, 'all'>, number> = {
        awaitingStart: 0,
        successful: 0,
        processing: 0,
        failed: 0,
    };
    jobs.forEach((j) => {
        counts[getJobCategory(j)]++;
    });

    const visibleJobs =
        activeFilter === 'all'
            ? jobs
            : jobs.filter((j) => getJobCategory(j) === activeFilter);

    const hasJobs = jobs.length > 0;

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                    <Header>
                        <h1>Digitisation Job</h1>
                        <p>Review and access specific module details</p>
                    </Header>

                    {error ? <Banner $tone="error">{error}</Banner> : null}

                    {loading && jobs.length === 0 ? (
                        <Banner $tone="info">Loading job cards...</Banner>
                    ) : null}

                    {!loading && jobs.length === 0 ? (
                        <Banner $tone="info">
                            No jobs yet. Submit a batch from the digitisation
                            page to create your first card.
                        </Banner>
                    ) : null}

                    {hasJobs ? (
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
                                        const sectionJobs = visibleJobs.filter(
                                            (j) => getJobCategory(j) === key,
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
                                                    {sectionJobs.map((item) => (
                                                        <JobCard
                                                            key={item.job_id}
                                                            item={item}
                                                            onStart={handleStart}
                                                            starting={
                                                                startingJobId ===
                                                                item.job_id
                                                            }
                                                        />
                                                    ))}
                                                </HistoryGrid>
                                            </SectionBlock>
                                        );
                                    })}
                                </>
                            ) : (
                                <HistoryGrid>
                                    {visibleJobs.map((item) => (
                                        <JobCard
                                            key={item.job_id}
                                            item={item}
                                            onStart={handleStart}
                                            starting={
                                                startingJobId === item.job_id
                                            }
                                        />
                                    ))}
                                </HistoryGrid>
                            )}

                            {activeFilter !== 'all' &&
                            visibleJobs.length === 0 ? (
                                <Banner $tone="info">
                                    No{' '}
                                    {
                                        FILTERS.find(
                                            (f) => f.key === activeFilter,
                                        )?.label
                                    }{' '}
                                    jobs.
                                </Banner>
                            ) : null}
                        </>
                    ) : null}
                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
