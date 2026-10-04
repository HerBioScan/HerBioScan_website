import { Link, router, usePage } from '@inertiajs/react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import {
    buildMainWorkflowProgress,
    normalizeWorkflowStatus,
    serviceProgressPercent,
} from '@/lib/workflow-progress';
import { resolveXsrfCookie } from '@/lib/csrf';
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
    GlassCard,
    PrimaryButton,
    typography,
} from '@/styles/shared';

// ─── Types ────────────────────────────────────────────────────────────────────

type FilterKey = 'all' | 'pending_review' | 'successful' | 'processing' | 'failed';

type JobSummaryItem = {
    job_id: string;
    run_name: string | null;
    iqc_status: string;
    ocr_status: string;
    ocr_engine: string | null;
    ocr_progress_step: string | null;
    ocr_error_message: string | null;
    herbascan_status: string;
    herbascan_progress_step: string | null;
    error_message: string | null;
    uploaded_images_count: number;
    accepted_images_count: number;
    rejected_images_count: number;
    cc_status: string | null;
    corrected_images_count: number;
    skipped_images_count: number;
    failed_images_count: number;
    created_at: string | null;
    updated_at: string | null;
    is_active: boolean;
    is_stuck: boolean;
    awaiting_detection_review_count: number;
    pending_review: boolean;
    preview_url: string | null;
    preview_rotation: number | null;
};

type ReviewImage = {
    image_id: number;
    original_filename: string | null;
    iqc_status: string | null;
    iqc_decision: string | null;
    accepted_for_submission: boolean;
    iqc_reasons: Array<{ code?: string | null; message?: string | null }>;
    user_override_decision: string | null;
    effective_rotation: number;
    cc_status: string | null;
    cc_decision: string | null;
    cc_reasons: Array<{ code?: string | null; message?: string | null }>;
    corrected_path: string | null;
};

type JobStatusDetail = {
    job_id: string;
    iqc_status: string;
    accepted_images_count: number;
    cc_status: string | null;
    images: ReviewImage[];
};

function ccBadgeLabel(image: ReviewImage): string | null {
    if (!image.accepted_for_submission) return null;
    switch (image.cc_decision) {
        case 'corrected':
            return '🎨 Colour corrected';
        case 'skipped':
            return '🎨 No colour card detected';
        case 'failed':
            return '🎨 Colour correction failed';
        default:
            return null;
    }
}

type OcrConfig = {
    default_engine: string;
    engines: string[];
    fallback_policy: string;
};

type JobsSummaryResponse = {
    data: JobSummaryItem[];
    meta?: { current_page?: number; last_page?: number; per_page?: number; total?: number };
    ocr_config?: OcrConfig;
};

// ─── Constants ────────────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 4000;

const FILTERS: { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'pending_review', label: 'Pending Review' },
    { key: 'successful', label: 'Completed' },
    { key: 'processing', label: 'In Progress' },
    { key: 'failed', label: 'Failed' },
];

const SECTIONS: { key: Exclude<FilterKey, 'all'>; label: string }[] = [
    { key: 'pending_review', label: 'Pending Review' },
    { key: 'successful', label: 'Completed' },
    { key: 'processing', label: 'In Progress' },
    { key: 'failed', label: 'Failed' },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function normalizeRotationDegrees(value: number | null | undefined): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
    return ((Math.round(value) % 360) + 360) % 360;
}

function getJobCategory(item: JobSummaryItem): Exclude<FilterKey, 'all'> {
    if (item.pending_review) return 'pending_review';
    const wf = buildMainWorkflowProgress({
        hasUploadedImages: item.uploaded_images_count > 0,
        iqcStatus: item.iqc_status,
        ocrStatus: item.ocr_status,
        herbascanStatus: item.herbascan_status,
        ocrProgressStep: item.ocr_progress_step,
        herbascanProgressStep: item.herbascan_progress_step,
    });
    if (wf.isCompleted) return 'successful';
    if (wf.isFailed) return 'failed';
    return 'processing';
}

// ─── Styled components ────────────────────────────────────────────────────────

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
    width: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84cqh')};
    height: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84cqw')};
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

const ReviewCardButton = styled.button`
    width: 100%;
    text-align: left;
    background: none;
    border: none;
    cursor: pointer;
    padding: 0;
`;

// ─── Review Modal ─────────────────────────────────────────────────────────────

const ModalOverlay = styled.div`
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(4px);
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
`;

const ModalBox = styled(GlassCard)`
    width: 100%;
    max-width: 900px;
    max-height: 90vh;
    overflow-y: auto;
    padding: 2rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
`;

const ModalHeader = styled.div`
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
`;

const ModalTitle = styled.h2`
    margin: 0;
    font-size: 1.25rem;
    font-weight: 800;
`;

const CloseBtn = styled.button`
    background: none;
    border: none;
    font-size: 1.5rem;
    cursor: pointer;
    color: ${(p) => p.theme.mutedText};
    line-height: 1;
    padding: 0 0.25rem;
    &:hover { color: ${(p) => p.theme.text}; }
`;

const ImgGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 1rem;
`;

const ImgCard = styled.div`
    border: 1px solid ${(p) => p.theme.mutedText}40;
    border-radius: 0.75rem;
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    background: ${(p) => p.theme.background};
`;

const ImgThumbStage = styled.div`
    width: 100%;
    height: 160px;
    border-radius: 0.5rem;
    background: ${(p) => p.theme.background};
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    container-type: size;
`;

const ImgThumb = styled.img<{ $rotation: number }>`
    width: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84cqh')};
    height: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84cqw')};
    object-fit: contain;
    transform: ${({ $rotation }) => `rotate(${$rotation}deg)`};
    transform-origin: center;
    transition: transform 0.25s ease;
`;

const ImgName = styled.div`
    font-size: 0.75rem;
    font-weight: 700;
    word-break: break-all;
    color: ${(p) => p.theme.text};
`;

const ImgStatus = styled.div<{ $accepted: boolean }>`
    font-size: 0.7rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: ${({ $accepted }) => ($accepted ? '#166534' : '#991b1b')};
`;

const IqcReasons = styled.div`
    font-size: 0.7rem;
    color: ${(p) => p.theme.mutedText};
    line-height: 1.4;
`;

const ImgActions = styled.div`
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
`;

const SmallBtn = styled.button<{ $variant?: 'danger' | 'success' | 'neutral' }>`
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
    &:hover { opacity: 0.8; }
    &:disabled { opacity: 0.4; cursor: default; }
`;

const ModalFooter = styled.div`
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 1rem;
    padding-top: 0.5rem;
    border-top: 1px solid ${(p) => p.theme.mutedText}40;
`;

const FooterNote = styled.div`
    font-size: 0.8rem;
    color: ${(p) => p.theme.mutedText};
`;

const FieldLabel = styled.label`
    display: block;
    font-size: 0.7rem;
    font-weight: 800;
    color: ${(p) => p.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.08em;
    margin-bottom: 0.35rem;
`;

const RunNameInput = styled.input`
    width: 100%;
    padding: 0.65rem 0.9rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    font-size: 0.85rem;
    font-weight: 600;
    color: ${(p) => p.theme.text};
    outline: none;
    box-sizing: border-box;
    background: ${(p) => p.theme.cardBg};

    &:focus { border-color: ${(p) => p.theme.accent}; }
`;

const OcrEngineSelect = styled.select`
    width: 100%;
    padding: 0.65rem 0.9rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    font-size: 0.85rem;
    font-weight: 600;
    color: ${(p) => p.theme.text};
    outline: none;
    box-sizing: border-box;
    background: ${(p) => p.theme.cardBg};

    &:focus { border-color: ${(p) => p.theme.accent}; }
`;

const ModalFields = styled.div`
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
`;

// ─── Review Modal Component ───────────────────────────────────────────────────

function ReviewModal({ jobId, runName, ocrConfig, onClose, onStarted }: {
    jobId: string;
    runName: string | null;
    ocrConfig: OcrConfig | null;
    onClose: () => void;
    onStarted: () => void;
}) {
    const [detail, setDetail] = useState<JobStatusDetail | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    // ponytail: rotation state is per-image so we track in a map
    const [rotations, setRotations] = useState<Record<number, number>>({});
    const [runNameInput, setRunNameInput] = useState(runName ?? '');
    const [selectedEngine, setSelectedEngine] = useState(
        ocrConfig?.default_engine ?? 'tesseract',
    );
    const timerRef = useRef<number | null>(null);
    const engineOptions = ocrConfig?.engines?.length ? ocrConfig.engines : ['tesseract'];

    const fetchDetail = useCallback(async () => {
        const res = await fetch(
            `/api/digitisation/jobs/${encodeURIComponent(jobId)}/status`,
            { headers: { Accept: 'application/json' }, credentials: 'same-origin' },
        );
        if (res.ok) {
            const data: JobStatusDetail = await res.json();
            setDetail(data);
            // seed rotation map from server effective_rotation
            setRotations((prev) => {
                const next = { ...prev };
                data.images.forEach((img) => {
                    if (!(img.image_id in next)) {
                        next[img.image_id] = img.effective_rotation ?? 0;
                    }
                });
                return next;
            });
        }
    }, [jobId]);

    useEffect(() => {
        void fetchDetail();
        timerRef.current = window.setInterval(() => { void fetchDetail(); }, 4000);
        return () => { if (timerRef.current !== null) window.clearInterval(timerRef.current); };
    }, [fetchDetail]);

    // Close on Escape
    useEffect(() => {
        const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [onClose]);

    const patchImage = async (imageId: number, payload: Record<string, unknown>) => {
        await fetch(
            `/api/digitisation/jobs/${encodeURIComponent(jobId)}/images/${imageId}/correction`,
            {
                method: 'PATCH',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-XSRF-TOKEN': resolveXsrfCookie(),
                },
                credentials: 'same-origin',
                body: JSON.stringify(payload),
            },
        );
        void fetchDetail();
    };

    const rotateImage = (imageId: number) => {
        const current = rotations[imageId] ?? 0;
        const next = (current + 90) % 360;
        setRotations((prev) => ({ ...prev, [imageId]: next }));
        void patchImage(imageId, { rotation: next });
    };

    const overrideDecision = (imageId: number, decision: 'accept' | 'reject') => {
        void patchImage(imageId, { override_decision: decision });
    };

    const handleStart = async () => {
        setSubmitting(true);
        setSubmitError(null);
        try {
            const res = await fetch(
                `/api/digitisation/jobs/${encodeURIComponent(jobId)}/submit`,
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        'X-XSRF-TOKEN': resolveXsrfCookie(),
                    },
                    credentials: 'same-origin',
                    body: JSON.stringify({
                        run_name: runNameInput.trim(),
                        ocr_engine: selectedEngine,
                    }),
                },
            );
            const payload = await res.json();
            if (!res.ok) throw new Error(payload.message || 'Submit failed.');
            onStarted();
            router.visit(`/digitisation1?job_id=${encodeURIComponent(jobId)}`);
        } catch (err) {
            setSubmitError(err instanceof Error ? err.message : 'Submit failed.');
            setSubmitting(false);
        }
    };

    const iqcDone = detail?.iqc_status === 'completed';
    const acceptedCount = detail?.images.filter((i) => {
        if (i.user_override_decision === 'reject') return false;
        if (i.user_override_decision === 'accept') return true;
        return i.accepted_for_submission;
    }).length ?? 0;

    return (
        <ModalOverlay onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <ModalBox>
                <ModalHeader>
                    <div>
                        <ModalTitle>{runNameInput || `Job ${jobId.slice(0, 8)}`}</ModalTitle>
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.4rem' }}>
                            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#6b7280' }}>
                                IQC Status:
                            </span>
                            <StatusBadge $inline $tone={iqcDone ? 'ready' : 'processing'}>
                                {detail?.iqc_status ?? 'loading…'}
                            </StatusBadge>
                        </div>
                    </div>
                    <CloseBtn onClick={onClose} aria-label="Close review">✕</CloseBtn>
                </ModalHeader>

                <ModalFields>
                    <div>
                        <FieldLabel htmlFor="review-run-name">Run Name</FieldLabel>
                        <RunNameInput
                            id="review-run-name"
                            type="text"
                            placeholder="Run name"
                            value={runNameInput}
                            onChange={(e) => setRunNameInput(e.target.value)}
                        />
                    </div>
                    <div>
                        <FieldLabel htmlFor="review-ocr-engine">OCR Engine</FieldLabel>
                        <OcrEngineSelect
                            id="review-ocr-engine"
                            value={selectedEngine}
                            onChange={(e) => setSelectedEngine(e.target.value)}
                        >
                            {engineOptions.map((engine) => (
                                <option key={engine} value={engine}>
                                    {engine === 'qwen'
                                        ? 'Qwen OCR'
                                        : engine === 'tesseract'
                                          ? 'Tesseract OCR'
                                          : engine}
                                </option>
                            ))}
                        </OcrEngineSelect>
                    </div>
                </ModalFields>

                {!iqcDone && (
                    <Banner $tone="info">
                        Quality check is running — images appear as they finish. This updates automatically.
                    </Banner>
                )}

                <ImgGrid>
                    {detail?.images.map((image) => {
                        const rotation = rotations[image.image_id] ?? image.effective_rotation ?? 0;
                        const isOverrideAccepted = image.user_override_decision === 'accept';
                        const isOverrideRejected = image.user_override_decision === 'reject';
                        const effectivelyAccepted = isOverrideRejected
                            ? false
                            : isOverrideAccepted || image.accepted_for_submission;

                        return (
                            <ImgCard key={image.image_id}>
                                <ImgThumbStage>
                                    <ImgThumb
                                        src={`/api/digitisation/jobs/${encodeURIComponent(jobId)}/images/${image.image_id}/preview`}
                                        alt={image.original_filename ?? 'specimen'}
                                        $rotation={rotation}
                                    />
                                </ImgThumbStage>
                                <ImgName>{image.original_filename ?? `#${image.image_id}`}</ImgName>
                                <ImgStatus $accepted={effectivelyAccepted}>
                                    {effectivelyAccepted ? '✓ Accepted' : '✗ Rejected'}
                                    {isOverrideAccepted && ' (manually)'}
                                    {isOverrideRejected && ' (manually)'}
                                </ImgStatus>
                                {(image.iqc_reasons?.length ?? 0) > 0 && (
                                    <IqcReasons>
                                        {image.iqc_reasons.map((r, i) => (
                                            <div key={i}>{r.message ?? r.code}</div>
                                        ))}
                                    </IqcReasons>
                                )}
                                {ccBadgeLabel(image) && (
                                    <IqcReasons>{ccBadgeLabel(image)}</IqcReasons>
                                )}
                                <ImgActions>
                                    <SmallBtn
                                        $variant="neutral"
                                        onClick={() => rotateImage(image.image_id)}
                                        title="Rotate 90° clockwise"
                                    >
                                        ↻ Rotate
                                    </SmallBtn>
                                    {!effectivelyAccepted && (
                                        <SmallBtn
                                            $variant="success"
                                            onClick={() => overrideDecision(image.image_id, 'accept')}
                                        >
                                            ✓ Accept
                                        </SmallBtn>
                                    )}
                                    {effectivelyAccepted && (
                                        <SmallBtn
                                            $variant="danger"
                                            onClick={() => overrideDecision(image.image_id, 'reject')}
                                        >
                                            ✗ Reject
                                        </SmallBtn>
                                    )}
                                </ImgActions>
                            </ImgCard>
                        );
                    })}
                </ImgGrid>

                {submitError && (
                    <ErrorBlock>
                        <ErrorLabel>Error</ErrorLabel>
                        <ErrorText>{submitError}</ErrorText>
                    </ErrorBlock>
                )}

                <ModalFooter>
                    <FooterNote>
                        {iqcDone
                            ? `${acceptedCount} image${acceptedCount === 1 ? '' : 's'} will be submitted`
                            : 'Waiting for quality check to complete…'}
                    </FooterNote>
                    <PrimaryButton
                        type="button"
                        disabled={!iqcDone || acceptedCount === 0 || submitting}
                        onClick={() => { void handleStart(); }}
                    >
                        {submitting ? 'Starting…' : `Start Job (${acceptedCount} images)`}
                    </PrimaryButton>
                </ModalFooter>
            </ModalBox>
        </ModalOverlay>
    );
}

// ─── Pending Review Card ───────────────────────────────────────────────────────

function PendingReviewCard({ item, onOpen }: { item: JobSummaryItem; onOpen: () => void }) {
    const rotation = normalizeRotationDegrees(item.preview_rotation);
    return (
        <HistoryCard>
            {/* ponytail: badge tone 'warning' not in StatusTone — use processing as orange proxy */}
            <StatusBadge $tone="processing">Pending Review</StatusBadge>

            <CardTitleArea>
                <div className="species-label">Run Name</div>
                <h3>{item.run_name || `Job ${item.job_id.slice(0, 8)}`}</h3>
            </CardTitleArea>

            <CardImageStage $height="280px">
                {item.preview_url ? (
                    <CardImagePreview
                        src={item.preview_url}
                        alt={item.run_name ?? item.job_id}
                        $rotation={rotation}
                    />
                ) : (
                    <EmptyImageText>No preview yet</EmptyImageText>
                )}
            </CardImageStage>

            <ProgressFooter $gap="8px">
                <InlineMeta>
                    {item.uploaded_images_count} image{item.uploaded_images_count === 1 ? '' : 's'} uploaded
                    {' '}· IQC: {item.iqc_status}
                </InlineMeta>

                <ReviewCardButton type="button" onClick={onOpen}>
                    <PrimaryButton as="span" style={{ display: 'block', textAlign: 'center', marginTop: '0.5rem' }}>
                        Review &amp; Start Job
                    </PrimaryButton>
                </ReviewCardButton>
            </ProgressFooter>
        </HistoryCard>
    );
}

// ─── Standard Job Card ────────────────────────────────────────────────────────

function JobCard({
    item,
    onRetry,
    retrying,
    onResumeReview,
    resumingReview,
}: {
    item: JobSummaryItem;
    onRetry: (jobId: string) => void;
    retrying: boolean;
    onResumeReview: (jobId: string) => void;
    resumingReview: boolean;
}) {
    const ocrProgress = serviceProgressPercent(item.ocr_status, item.ocr_progress_step);
    const herbascanProgress = serviceProgressPercent(item.herbascan_status, item.herbascan_progress_step);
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
        herbascanStatus: item.herbascan_status,
        ocrProgressStep: item.ocr_progress_step,
        herbascanProgressStep: item.herbascan_progress_step,
    });

    const isOcrDone = ['completed', 'skipped'].includes(normalizeWorkflowStatus(item.ocr_status));
    const isHerbascanDone = ['completed', 'skipped'].includes(normalizeWorkflowStatus(item.herbascan_status));
    const canOpenDetails =
        item.iqc_status === 'completed' || ocrProgress > 0 || herbascanProgress > 0;
    const notYetSubmitted = ocrProgress === 0 && herbascanProgress === 0;
    const detailsHref = canOpenDetails
        ? notYetSubmitted
            ? `/digitisation/review?job_id=${encodeURIComponent(item.job_id)}`
            : `/digitisation1?job_id=${encodeURIComponent(item.job_id)}`
        : '#';

    let badgeTone: 'ready' | 'processing' | 'failed' = 'processing';
    if (workflow.isCompleted) badgeTone = 'ready';
    else if (workflow.isFailed) badgeTone = 'failed';

    const statusText = workflow.isCompleted ? 'Ready' : workflow.isFailed ? 'Failed' : 'Processing';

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
                        $rotation={normalizeRotationDegrees(item.preview_rotation)}
                    />
                ) : (
                    <EmptyImageText>No preview</EmptyImageText>
                )}
            </CardImageStage>

            <ProgressFooter $gap="8px">
                <InlineMeta>
                    Accepted: {item.accepted_images_count} | Rejected: {item.rejected_images_count}
                </InlineMeta>
                {item.accepted_images_count > 0 && (
                    <InlineMeta>
                        Colour corrected: {item.corrected_images_count}
                        {item.skipped_images_count > 0 && ` · Skipped: ${item.skipped_images_count}`}
                        {item.failed_images_count > 0 && ` · Failed: ${item.failed_images_count}`}
                    </InlineMeta>
                )}
                <InlineMeta>OCR Engine: {engineLabel}</InlineMeta>

                <ClickableModule href={detailsHref} $enabled={canOpenDetails}>
                    <label>
                        <span>OCR Module {(isOcrDone || workflow.isFailed) && '→'}</span>
                        <span className="action-text">
                            {canOpenDetails ? 'VIEW DETAILS' : `${ocrProgress}%`}
                        </span>
                    </label>
                    <BarBg>
                        <BarFill $width={ocrProgress} $color={isOcrDone ? '#4a6741' : '#5d7356'} />
                    </BarBg>
                </ClickableModule>

                <ClickableModule href={detailsHref} $enabled={canOpenDetails}>
                    <label>
                        <span>HerbaScan Module {(isHerbascanDone || workflow.isFailed) && '→'}</span>
                        <span className="action-text">
                            {canOpenDetails ? 'VIEW DETAILS' : `${herbascanProgress}%`}
                        </span>
                    </label>
                    <BarBg>
                        <BarFill $width={herbascanProgress} $color={isHerbascanDone ? '#4a6741' : '#5d7356'} />
                    </BarBg>
                </ClickableModule>

                {workflow.isFailed && (item.ocr_error_message || item.error_message) ? (
                    <ErrorBlock>
                        <ErrorLabel>Failure Reason</ErrorLabel>
                        {item.ocr_error_message ? <ErrorText>OCR: {item.ocr_error_message}</ErrorText> : null}
                        {item.error_message ? <ErrorText>{item.error_message}</ErrorText> : null}
                    </ErrorBlock>
                ) : null}

                {!workflow.isFailed && item.is_stuck ? (
                    <ErrorBlock>
                        <ErrorLabel>No Progress</ErrorLabel>
                        <ErrorText>This job hasn&apos;t updated in a while and may be stuck.</ErrorText>
                    </ErrorBlock>
                ) : null}

                {!workflow.isFailed && item.awaiting_detection_review_count > 0 ? (
                    <ErrorBlock>
                        <ErrorLabel>Awaiting Detection Review</ErrorLabel>
                        <ErrorText>
                            {item.awaiting_detection_review_count} image(s) need their detected boxes
                            reviewed on the Annotate page (PCD tab) before segmentation continues.
                        </ErrorText>
                        <SmallBtn
                            $variant="neutral"
                            disabled={resumingReview}
                            onClick={() => onResumeReview(item.job_id)}
                            style={{ width: '100%', textAlign: 'center', marginTop: '0.4rem' }}
                        >
                            {resumingReview ? 'Resuming…' : 'Skip review — use detected boxes'}
                        </SmallBtn>
                    </ErrorBlock>
                ) : null}

                {workflow.isFailed || item.is_stuck ? (
                    <SmallBtn
                        $variant="neutral"
                        disabled={retrying}
                        onClick={() => onRetry(item.job_id)}
                        style={{ width: '100%', textAlign: 'center', marginTop: '0.4rem' }}
                    >
                        {retrying ? 'Retrying…' : '↻ Retry Job'}
                    </SmallBtn>
                ) : null}
            </ProgressFooter>
        </HistoryCard>
    );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function HistoryPage() {
    const [jobs, setJobs] = useState<JobSummaryItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
    const [reviewJobId, setReviewJobId] = useState<string | null>(null);
    const [ocrConfig, setOcrConfig] = useState<OcrConfig | null>(null);
    const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
    const [resumingReviewJobId, setResumingReviewJobId] = useState<string | null>(null);
    const userId = (usePage().props as any).auth?.user?.user_id as number | undefined;

    // WebSocket live-updates
    useEffect(() => {
        if (!window.Echo || !userId) return;
        const channel = window.Echo.private(`digitisation.user.${userId}`);
        channel.listen('DigitisationJobStatusUpdated', () => {
            fetch('/api/digitisation/jobs?per_page=24', {
                headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                credentials: 'same-origin',
            })
                .then((r) => r.json())
                .then((payload: unknown) => {
                    const data = (payload as JobsSummaryResponse).data;
                    if (Array.isArray(data)) setJobs(data);
                    const config = (payload as JobsSummaryResponse).ocr_config;
                    if (config) setOcrConfig(config);
                })
                .catch(() => {});
        });
        return () => { window.Echo?.leave(`digitisation.user.${userId}`); };
    }, [userId]);

    // Polling fallback
    useEffect(() => {
        let cancelled = false;
        let timerId: number | null = null;

        const poll = async () => {
            try {
                const response = await fetch('/api/digitisation/jobs?per_page=24', {
                    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                    credentials: 'same-origin',
                });
                const payload = await response.json().catch(() => ({}));
                if (!response.ok) {
                    throw new Error((payload as { message?: string }).message || 'Failed to load jobs.');
                }
                if (cancelled) return;
                const nextJobs = Array.isArray((payload as JobsSummaryResponse).data)
                    ? (payload as JobsSummaryResponse).data
                    : [];
                setJobs(nextJobs);
                setError(null);
                const config = (payload as JobsSummaryResponse).ocr_config;
                if (config) setOcrConfig(config);
                if (nextJobs.length === 0 || nextJobs.some((j) => j.is_active || j.pending_review)) {
                    timerId = window.setTimeout(() => { void poll(); }, POLL_INTERVAL_MS);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'Failed to load jobs.');
                    timerId = window.setTimeout(() => { void poll(); }, POLL_INTERVAL_MS);
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        void poll();
        return () => {
            cancelled = true;
            if (timerId !== null) window.clearTimeout(timerId);
        };
    }, []);

    const handleRetry = useCallback(async (jobId: string) => {
        setRetryingJobId(jobId);
        setError(null);
        try {
            const res = await fetch(`/api/digitisation/jobs/${encodeURIComponent(jobId)}/retry`, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-XSRF-TOKEN': resolveXsrfCookie(),
                },
                credentials: 'same-origin',
            });
            const payload = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(payload.message || 'Retry failed.');
            router.visit(`/digitisation1?job_id=${encodeURIComponent(jobId)}`);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Retry failed.');
            setRetryingJobId(null);
        }
    }, []);

    const handleResumeReview = useCallback(async (jobId: string) => {
        if (!window.confirm('Skip the box review and let HerbaScan continue with the boxes it detected?')) return;
        setResumingReviewJobId(jobId);
        setError(null);
        try {
            const res = await fetch(
                `/api/digitisation/jobs/${encodeURIComponent(jobId)}/detection-review/resume-remaining`,
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        'X-XSRF-TOKEN': resolveXsrfCookie(),
                    },
                    credentials: 'same-origin',
                },
            );
            const payload = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(payload.message || 'Could not resume the job.');
            setJobs((prev) =>
                prev.map((j) => (j.job_id === jobId ? { ...j, awaiting_detection_review_count: 0 } : j)),
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not resume the job.');
        } finally {
            setResumingReviewJobId(null);
        }
    }, []);

    const counts: Record<Exclude<FilterKey, 'all'>, number> = {
        pending_review: 0,
        successful: 0,
        processing: 0,
        failed: 0,
    };
    jobs.forEach((j) => { counts[getJobCategory(j)]++; });

    const visibleJobs =
        activeFilter === 'all' ? jobs : jobs.filter((j) => getJobCategory(j) === activeFilter);

    const reviewJob = reviewJobId ? jobs.find((j) => j.job_id === reviewJobId) ?? null : null;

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
                    <Banner $tone="info">Loading job cards…</Banner>
                ) : null}

                {!loading && jobs.length === 0 ? (
                    <Banner $tone="info">
                        No jobs yet. Submit a batch from the digitisation page or scan a QR code
                        to create your first job.
                    </Banner>
                ) : null}

                {jobs.length > 0 ? (
                    <>
                        <FilterBar>
                            {FILTERS.map(({ key, label }) => {
                                const count = key === 'all' ? jobs.length : counts[key];
                                if (key !== 'all' && count === 0) return null;
                                return (
                                    <FilterPill
                                        key={key}
                                        $active={activeFilter === key}
                                        onClick={() => setActiveFilter(key)}
                                    >
                                        {label}
                                        <PillCount $active={activeFilter === key}>{count}</PillCount>
                                    </FilterPill>
                                );
                            })}
                        </FilterBar>

                        {activeFilter === 'all' ? (
                            <>
                                {SECTIONS.map(({ key, label }) => {
                                    const sectionJobs = jobs.filter((j) => getJobCategory(j) === key);
                                    if (sectionJobs.length === 0) return null;
                                    return (
                                        <SectionBlock key={key}>
                                            <SectionHeading>
                                                <span>{label} ({sectionJobs.length})</span>
                                            </SectionHeading>
                                            <HistoryGrid>
                                                {sectionJobs.map((item) =>
                                                    key === 'pending_review' ? (
                                                        <PendingReviewCard
                                                            key={item.job_id}
                                                            item={item}
                                                            onOpen={() => setReviewJobId(item.job_id)}
                                                        />
                                                    ) : (
                                                        <JobCard
                                                            key={item.job_id}
                                                            item={item}
                                                            onRetry={handleRetry}
                                                            retrying={retryingJobId === item.job_id}
                                                            onResumeReview={handleResumeReview}
                                                            resumingReview={resumingReviewJobId === item.job_id}
                                                        />
                                                    )
                                                )}
                                            </HistoryGrid>
                                        </SectionBlock>
                                    );
                                })}
                            </>
                        ) : (
                            <HistoryGrid>
                                {visibleJobs.map((item) =>
                                    activeFilter === 'pending_review' ? (
                                        <PendingReviewCard
                                            key={item.job_id}
                                            item={item}
                                            onOpen={() => setReviewJobId(item.job_id)}
                                        />
                                    ) : (
                                        <JobCard
                                            key={item.job_id}
                                            item={item}
                                            onRetry={handleRetry}
                                            retrying={retryingJobId === item.job_id}
                                            onResumeReview={handleResumeReview}
                                            resumingReview={resumingReviewJobId === item.job_id}
                                        />
                                    )
                                )}
                            </HistoryGrid>
                        )}

                        {activeFilter !== 'all' && visibleJobs.length === 0 ? (
                            <Banner $tone="info">
                                No {FILTERS.find((f) => f.key === activeFilter)?.label} jobs.
                            </Banner>
                        ) : null}
                    </>
                ) : null}

                <AppFooter />
            </MainContent>

            {reviewJob && (
                <ReviewModal
                    jobId={reviewJob.job_id}
                    runName={reviewJob.run_name}
                    ocrConfig={ocrConfig}
                    onClose={() => setReviewJobId(null)}
                    onStarted={() => setReviewJobId(null)}
                />
            )}
        </PageContainer>
    );
}
