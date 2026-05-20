import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { Link, usePage } from '@inertiajs/react';
import { AppSidebar } from '@/components/app-sidebar';
import {
    buildMainWorkflowProgress,
    normalizeWorkflowStatus,
    serviceProgressPercent,
} from '@/lib/workflow-progress';

interface BarFillProps {
    $width: number;
    $color?: string;
}

interface StatusProps {
    $tone: 'ready' | 'processing' | 'failed';
}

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

const PageContainer = styled.div`
    display: flex;
    background: ${(props) => props.theme.background};
    min-height: 100vh;
`;

const MainContent = styled.main`
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 2.5rem;
`;

const ContentWrapper = styled.div`
    max-width: 80rem;
    width: 100%;
    margin: 0;
    display: flex;
    flex-direction: column;
    flex: 1;
    padding: 0;
`;

const Header = styled.header`
    padding: 1.5rem 0 2.5rem 0;
    h1 {
        font-size: 1.875rem;
        font-weight: 800;
        color: ${(props) => props.theme.brandText};
        margin: 0;
    }
    p {
        color: ${(props) => props.theme.mutedText};
        font-size: 0.75rem;
        letter-spacing: 0.15em;
        text-transform: uppercase;
        font-weight: 700;
        margin-top: 0.25rem;
    }
`;

const HistoryGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 2rem;
    padding-bottom: 3rem;
`;

const HistoryCard = styled.div`
    background: ${(props) => props.theme.cardBg};
    border-radius: 1.5rem;
    border: 1px solid ${(props) => props.theme.background};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    position: relative;

    &:hover {
        // transform: translateY(-8px);
        box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
        border-color: ${(props) => props.theme.accent};
    }
`;

const StatusBadge = styled.div<StatusProps>`
    position: absolute;
    top: 1rem;
    right: 1rem;
    background: ${(props) => {
        if (props.$tone === 'ready') return '#dcfce7';
        if (props.$tone === 'failed') return '#fee2e2';
        return '#fff7ed';
    }};
    color: ${(props) => {
        if (props.$tone === 'ready') return '#166534';
        if (props.$tone === 'failed') return '#991b1b';
        return '#9a3412';
    }};
    padding: 0.25rem 0.6rem;
    border-radius: 1rem;
    font-size: 9px;
    font-weight: 800;
    text-transform: uppercase;
    z-index: 5;
    border: 1px solid
        ${(props) => {
            if (props.$tone === 'ready') return '#bbf7d0';
            if (props.$tone === 'failed') return '#fecaca';
            return '#ffedd5';
        }};
`;

const CardTitleArea = styled.div`
    padding: 1.25rem;
    border-bottom: 1px solid ${(props) => props.theme.background};
    text-align: center;

    .species-label {
        font-size: 9px;
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: 0.1em;
        margin-bottom: 4px;
    }

    h3 {
        font-size: 1rem;
        font-weight: 700;
        color: ${(props) => props.theme.text};
        margin: 0;
        line-height: 1.3;
    }
`;

const CardImageStage = styled.div`
    height: 400px;
    background: ${(props) => props.theme.background};
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    position: relative;
`;

const CardImagePreview = styled.img<{ $rotation: number }>`
    width: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84%')};
    height: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84%')};
    object-fit: contain;
    transform: ${({ $rotation }) => `rotate(${$rotation}deg)`};
    transform-origin: center;
`;

const EmptyImageText = styled.span`
    font-size: 0.72rem;
    text-transform: uppercase;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: ${(props) => props.theme.mutedText};
`;

const ProgressFooter = styled.div`
    padding: 1.25rem;
    background: ${(props) => props.theme.cardBg};
    display: flex;
    flex-direction: column;
    gap: 8px;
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
      transform: translateY(-2px);
    }
  `}

    label {
        display: flex;
        justify-content: space-between;
        font-size: 9px;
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

const BarBg = styled.div`
    height: 6px;
    background: ${(props) => props.theme.background};
    border-radius: 10px;
    overflow: hidden;
`;

const BarFill = styled.div<BarFillProps>`
    height: 100%;
    width: ${(props) => props.$width}%;
    background: ${(props) => props.$color || '#5d7356'};
    transition: width 0.8s ease-in-out;
`;

const InlineMeta = styled.div`
    font-size: 0.68rem;
    font-weight: 700;
    color: ${(props) => props.theme.mutedText};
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

function normalizeRotationDegrees(value: number | null | undefined): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 0;
    }

    return ((Math.round(value) % 360) + 360) % 360;
}

export default function HistoryPage() {
    const [jobs, setJobs] = useState<JobSummaryItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const userId = (usePage().props as any).auth?.user?.id as number | undefined;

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

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <ContentWrapper>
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
                    ) : jobs.length > 0 ? (
                        <HistoryGrid>
                            {jobs.map((item) => {
                                const ocrProgress = serviceProgressPercent(
                                    item.ocr_status,
                                    item.ocr_progress_step,
                                );
                                const leafmachineProgress =
                                    serviceProgressPercent(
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
                                    hasUploadedImages:
                                        item.uploaded_images_count > 0,
                                    iqcStatus: item.iqc_status,
                                    ocrStatus: item.ocr_status,
                                    leafmachineStatus: item.leafmachine_status,
                                    ocrProgressStep: item.ocr_progress_step,
                                    leafmachineProgressStep:
                                        item.leafmachine_progress_step,
                                });

                                const isOcrDone =
                                    normalizeWorkflowStatus(item.ocr_status) ===
                                    'completed';
                                const isLm2Done =
                                    normalizeWorkflowStatus(
                                        item.leafmachine_status,
                                    ) === 'completed';
                                const canOpenDetails =
                                    item.iqc_status === 'completed' ||
                                    ocrProgress > 0 ||
                                    leafmachineProgress > 0;
                                const detailsHref = canOpenDetails
                                    ? `/digitalisation1?job_id=${encodeURIComponent(item.job_id)}`
                                    : '#';

                                let badgeTone: StatusProps['$tone'] =
                                    'processing';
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
                                        <StatusBadge $tone={badgeTone}>
                                            {statusText}
                                        </StatusBadge>

                                        <CardTitleArea>
                                            <div className="species-label">
                                                Run Name
                                            </div>
                                            <h3>
                                                {item.run_name ||
                                                    `Job ${item.job_id.slice(0, 8)}`}
                                            </h3>
                                        </CardTitleArea>

                                        <CardImageStage>
                                            {item.preview_url ? (
                                                <CardImagePreview
                                                    src={item.preview_url}
                                                    alt={
                                                        item.run_name ||
                                                        item.job_id
                                                    }
                                                    $rotation={normalizeRotationDegrees(
                                                        item.preview_rotation,
                                                    )}
                                                />
                                            ) : (
                                                <EmptyImageText>
                                                    No preview
                                                </EmptyImageText>
                                            )}
                                        </CardImageStage>

                                        <ProgressFooter>
                                            <InlineMeta>
                                                Accepted:{' '}
                                                {item.accepted_images_count} |
                                                Rejected:{' '}
                                                {item.rejected_images_count}
                                            </InlineMeta>
                                            <InlineMeta>
                                                OCR Engine: {engineLabel}
                                            </InlineMeta>

                                            {/* OCR LINK SECTION */}
                                            <ClickableModule
                                                href={detailsHref}
                                                $enabled={canOpenDetails}
                                            >
                                                <label>
                                                    <span>
                                                        OCR Module{' '}
                                                        {isOcrDone && '→'}
                                                    </span>
                                                    <span className="action-text">
                                                        {canOpenDetails
                                                            ? 'VIEW DETAILS'
                                                            : `${ocrProgress}%`}
                                                    </span>
                                                </label>
                                                <BarBg>
                                                    <BarFill
                                                        $width={ocrProgress}
                                                        $color={
                                                            isOcrDone
                                                                ? '#4a6741'
                                                                : '#5d7356'
                                                        }
                                                    />
                                                </BarBg>
                                            </ClickableModule>

                                            {/* LEAF MACHINE LINK SECTION */}
                                            <ClickableModule
                                                href={detailsHref}
                                                $enabled={canOpenDetails}
                                            >
                                                <label>
                                                    <span>
                                                        LeafMachine Module{' '}
                                                        {isLm2Done && '→'}
                                                    </span>
                                                    <span className="action-text">
                                                        {canOpenDetails
                                                            ? 'VIEW DETAILS'
                                                            : `${leafmachineProgress}%`}
                                                    </span>
                                                </label>
                                                <BarBg>
                                                    <BarFill
                                                        $width={
                                                            leafmachineProgress
                                                        }
                                                        $color={
                                                            isLm2Done
                                                                ? '#4a6741'
                                                                : '#5d7356'
                                                        }
                                                    />
                                                </BarBg>
                                            </ClickableModule>
                                        </ProgressFooter>
                                    </HistoryCard>
                                );
                            })}
                        </HistoryGrid>
                    ) : null}
                </ContentWrapper>
            </MainContent>
        </PageContainer>
    );
}
