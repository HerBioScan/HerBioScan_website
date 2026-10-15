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
    GlassCard,
    PaginationRow,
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
    detection_review_total_count: number;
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

function ccBadgeLabel(
    image: ReviewImage,
    t: ReturnType<typeof useTranslation>['t'],
): string | null {
    if (!image.accepted_for_submission) return null;
    switch (image.cc_decision) {
        case 'corrected':
            return t('job.cc.corrected');
        case 'skipped':
            return t('job.cc.skipped');
        case 'failed':
            return t('job.cc.failed');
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
    counts?: Record<FilterKey, number>;
    ocr_config?: OcrConfig;
};

// ─── Constants ────────────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 4000;

const PAGE_SIZE = 9;

const jobsUrlFor = (filter: FilterKey, page: number) =>
    `/api/digitisation/jobs?per_page=${PAGE_SIZE}&page=${page}&filter=${filter}`;

const pageKey = (filter: FilterKey, page: number) => `${filter}:${page}`;

const FETCH_INIT: RequestInit = {
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'same-origin',
};

const FILTERS: FilterKey[] = ['all', 'pending_review', 'successful', 'processing', 'failed'];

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
    padding: 0.65rem 2.25rem 0.65rem 0.9rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    font-size: 0.85rem;
    font-weight: 600;
    color: ${(p) => p.theme.text};
    outline: none;
    box-sizing: border-box;
    background-color: ${(p) => p.theme.cardBg};
    appearance: none;
    cursor: pointer;
    transition: border-color 0.18s ease, box-shadow 0.18s ease;
    background-image: ${(p) =>
        `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='${encodeURIComponent(
            p.theme.mutedText,
        )}' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='4 6 8 10 12 6'/%3E%3C/svg%3E")`};
    background-repeat: no-repeat;
    background-position: right 0.85rem center;
    background-size: 0.75rem;

    &:hover {
        border-color: ${(p) => p.theme.accent}99;
    }

    &:focus {
        border-color: ${(p) => p.theme.accent};
        box-shadow: 0 0 0 3px ${(p) => p.theme.accent}22;
    }

    option {
        background: ${(p) => p.theme.cardBg};
        color: ${(p) => p.theme.text};
    }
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
    const { t } = useTranslation();
    const [detail, setDetail] = useState<JobStatusDetail | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    // ponytail: rotation state is per-image so we track in a map
    const [rotations, setRotations] = useState<Record<number, number>>({});
    const [runNameInput, setRunNameInput] = useState(runName ?? '');
    const [selectedEngine, setSelectedEngine] = useState(
        ocrConfig?.default_engine ?? 'glm',
    );
    const timerRef = useRef<number | null>(null);
    const engineOptions = ocrConfig?.engines?.length ? ocrConfig.engines : ['glm'];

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
            if (!res.ok) throw new Error(payload.message || t('job.review.submitFailed'));
            onStarted();
            router.visit(`/digitisation1?job_id=${encodeURIComponent(jobId)}`);
        } catch (err) {
            setSubmitError(err instanceof Error ? err.message : t('job.review.submitFailed'));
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
                        <ModalTitle>
                            {runNameInput || t('job.jobFallback', { id: jobId.slice(0, 8) })}
                        </ModalTitle>
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.4rem' }}>
                            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#6b7280' }}>
                                {t('job.review.iqcStatus')}
                            </span>
                            <StatusBadge $inline $tone={iqcDone ? 'ready' : 'processing'}>
                                {detail?.iqc_status ?? t('job.review.loading')}
                            </StatusBadge>
                        </div>
                    </div>
                    <CloseBtn onClick={onClose} aria-label={t('job.review.closeAriaLabel')}>✕</CloseBtn>
                </ModalHeader>

                <ModalFields>
                    <div>
                        <FieldLabel htmlFor="review-run-name">{t('job.review.runName')}</FieldLabel>
                        <RunNameInput
                            id="review-run-name"
                            type="text"
                            placeholder={t('job.review.runNamePlaceholder')}
                            value={runNameInput}
                            onChange={(e) => setRunNameInput(e.target.value)}
                        />
                    </div>
                    <div>
                        <FieldLabel htmlFor="review-ocr-engine">{t('job.review.ocrEngine')}</FieldLabel>
                        <OcrEngineSelect
                            id="review-ocr-engine"
                            value={selectedEngine}
                            onChange={(e) => setSelectedEngine(e.target.value)}
                        >
                            {engineOptions.map((engine) => (
                                <option key={engine} value={engine}>
                                    {engine === 'glm'
                                        ? 'GLM OCR'
                                        : engine === 'qwen'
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
                        {t('job.review.iqcRunning')}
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
                                        alt={image.original_filename ?? t('job.review.specimenAlt')}
                                        $rotation={rotation}
                                    />
                                </ImgThumbStage>
                                <ImgName>{image.original_filename ?? `#${image.image_id}`}</ImgName>
                                <ImgStatus $accepted={effectivelyAccepted}>
                                    {effectivelyAccepted ? t('job.review.accepted') : t('job.review.rejected')}
                                    {isOverrideAccepted && t('job.review.manually')}
                                    {isOverrideRejected && t('job.review.manually')}
                                </ImgStatus>
                                {(image.iqc_reasons?.length ?? 0) > 0 && (
                                    <IqcReasons>
                                        {image.iqc_reasons.map((r, i) => (
                                            <div key={i}>{r.message ?? r.code}</div>
                                        ))}
                                    </IqcReasons>
                                )}
                                {ccBadgeLabel(image, t) && (
                                    <IqcReasons>{ccBadgeLabel(image, t)}</IqcReasons>
                                )}
                                <ImgActions>
                                    <SmallBtn
                                        $variant="neutral"
                                        onClick={() => rotateImage(image.image_id)}
                                        title={t('job.review.rotateTitle')}
                                    >
                                        {t('job.review.rotate')}
                                    </SmallBtn>
                                    {!effectivelyAccepted && (
                                        <SmallBtn
                                            $variant="success"
                                            onClick={() => overrideDecision(image.image_id, 'accept')}
                                        >
                                            {t('job.review.accept')}
                                        </SmallBtn>
                                    )}
                                    {effectivelyAccepted && (
                                        <SmallBtn
                                            $variant="danger"
                                            onClick={() => overrideDecision(image.image_id, 'reject')}
                                        >
                                            {t('job.review.reject')}
                                        </SmallBtn>
                                    )}
                                </ImgActions>
                            </ImgCard>
                        );
                    })}
                </ImgGrid>

                {submitError && (
                    <ErrorBlock>
                        <ErrorLabel>{t('job.review.error')}</ErrorLabel>
                        <ErrorText>{submitError}</ErrorText>
                    </ErrorBlock>
                )}

                <ModalFooter>
                    <FooterNote>
                        {iqcDone
                            ? acceptedCount === 1
                                ? t('job.review.imageWillBeSubmitted')
                                : t('job.review.imagesWillBeSubmitted', { n: acceptedCount })
                            : t('job.review.waitingIqc')}
                    </FooterNote>
                    <PrimaryButton
                        type="button"
                        disabled={!iqcDone || acceptedCount === 0 || submitting}
                        onClick={() => { void handleStart(); }}
                    >
                        {submitting
                            ? t('job.review.starting')
                            : t('job.review.startJob', { n: acceptedCount })}
                    </PrimaryButton>
                </ModalFooter>
            </ModalBox>
        </ModalOverlay>
    );
}

// ─── Pending Review Card ───────────────────────────────────────────────────────

function PendingReviewCard({ item, onOpen }: { item: JobSummaryItem; onOpen: () => void }) {
    const { t } = useTranslation();
    const rotation = normalizeRotationDegrees(item.preview_rotation);
    return (
        <HistoryCard>
            {/* ponytail: badge tone 'warning' not in StatusTone — use processing as orange proxy */}
            <StatusBadge $tone="processing">{t('job.status.pendingReview')}</StatusBadge>

            <CardTitleArea>
                <div className="species-label">{t('job.runName')}</div>
                <h3>{item.run_name || t('job.jobFallback', { id: item.job_id.slice(0, 8) })}</h3>
            </CardTitleArea>

            <CardImageStage $height="280px">
                {item.preview_url ? (
                    <CardImagePreview
                        src={item.preview_url}
                        alt={item.run_name ?? item.job_id}
                        $rotation={rotation}
                    />
                ) : (
                    <EmptyImageText>{t('job.noPreviewYet')}</EmptyImageText>
                )}
            </CardImageStage>

            <ProgressFooter $gap="8px">
                <InlineMeta>
                    {item.uploaded_images_count === 1
                        ? t('job.imageUploaded')
                        : t('job.imagesUploaded', { n: item.uploaded_images_count })}
                    {' · '}
                    {t('job.iqc', { status: item.iqc_status })}
                </InlineMeta>

                <ReviewCardButton type="button" onClick={onOpen}>
                    <PrimaryButton as="span" style={{ display: 'block', textAlign: 'center', marginTop: '0.5rem' }}>
                        {t('job.reviewAndStart')}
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
    const { t } = useTranslation();
    const ocrProgress = serviceProgressPercent(item.ocr_status, item.ocr_progress_step);
    const herbascanProgress = serviceProgressPercent(item.herbascan_status, item.herbascan_progress_step);
    const engineLabel =
        item.ocr_engine === 'glm'
            ? 'GLM OCR'
            : item.ocr_engine === 'qwen'
              ? 'Qwen OCR'
              : item.ocr_engine === 'tesseract'
                ? 'Tesseract OCR'
                : (item.ocr_engine ?? t('job.defaultEngine'));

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
    const buildDetailsHref = (section: 'ocr' | 'herbascan') =>
        !canOpenDetails
            ? '#'
            : notYetSubmitted
              ? `/digitisation/review?job_id=${encodeURIComponent(item.job_id)}`
              : `/digitisation1?job_id=${encodeURIComponent(item.job_id)}#${section === 'herbascan' ? 'persisted-outputs' : 'plant-digitisation'}`;

    let badgeTone: 'ready' | 'processing' | 'failed' = 'processing';
    if (workflow.isCompleted) badgeTone = 'ready';
    else if (workflow.isFailed) badgeTone = 'failed';

    const statusText = workflow.isCompleted
        ? t('job.status.ready')
        : workflow.isFailed
          ? t('job.status.failed')
          : t('job.status.processing');

    return (
        <HistoryCard key={item.job_id}>
            <StatusBadge $tone={badgeTone}>{statusText}</StatusBadge>

            <CardTitleArea>
                <div className="species-label">{t('job.runName')}</div>
                <h3>{item.run_name || t('job.jobFallback', { id: item.job_id.slice(0, 8) })}</h3>
            </CardTitleArea>

            <CardImageStage $height="400px">
                {item.preview_url ? (
                    <CardImagePreview
                        src={item.preview_url}
                        alt={item.run_name || item.job_id}
                        $rotation={normalizeRotationDegrees(item.preview_rotation)}
                    />
                ) : (
                    <EmptyImageText>{t('job.noPreview')}</EmptyImageText>
                )}
            </CardImageStage>

            <ProgressFooter $gap="8px">
                <InlineMeta>
                    {t('job.acceptedRejected', {
                        accepted: item.accepted_images_count,
                        rejected: item.rejected_images_count,
                    })}
                </InlineMeta>
                {item.accepted_images_count > 0 && (
                    <InlineMeta>
                        {t('job.colourCorrected', { n: item.corrected_images_count })}
                        {item.skipped_images_count > 0 && t('job.skippedCount', { n: item.skipped_images_count })}
                        {item.failed_images_count > 0 && t('job.failedCount', { n: item.failed_images_count })}
                    </InlineMeta>
                )}
                <InlineMeta>{t('job.ocrEngine', { engine: engineLabel })}</InlineMeta>

                <ClickableModule href={buildDetailsHref('ocr')} $enabled={canOpenDetails}>
                    <label>
                        <span>{t('job.ocrModule')} {(isOcrDone || workflow.isFailed) && '→'}</span>
                        <span className="action-text">
                            {canOpenDetails ? t('job.viewDetails') : `${ocrProgress}%`}
                        </span>
                    </label>
                    <BarBg>
                        <BarFill $width={ocrProgress} $color={isOcrDone ? '#4a6741' : '#5d7356'} />
                    </BarBg>
                </ClickableModule>

                <ClickableModule href={buildDetailsHref('herbascan')} $enabled={canOpenDetails}>
                    <label>
                        <span>{t('job.herbascanModule')} {(isHerbascanDone || workflow.isFailed) && '→'}</span>
                        <span className="action-text">
                            {canOpenDetails ? t('job.viewDetails') : `${herbascanProgress}%`}
                        </span>
                    </label>
                    <BarBg>
                        <BarFill $width={herbascanProgress} $color={isHerbascanDone ? '#4a6741' : '#5d7356'} />
                    </BarBg>
                </ClickableModule>

                {workflow.isFailed && (item.ocr_error_message || item.error_message) ? (
                    <ErrorBlock>
                        <ErrorLabel>{t('job.failureReason')}</ErrorLabel>
                        {item.ocr_error_message ? (
                            <ErrorText>{t('job.ocrError', { message: item.ocr_error_message })}</ErrorText>
                        ) : null}
                        {item.error_message ? <ErrorText>{item.error_message}</ErrorText> : null}
                    </ErrorBlock>
                ) : null}

                {!workflow.isFailed && item.is_stuck ? (
                    <ErrorBlock>
                        <ErrorLabel>{t('job.noProgress')}</ErrorLabel>
                        <ErrorText>{t('job.stuckBody')}</ErrorText>
                    </ErrorBlock>
                ) : null}

                {!workflow.isFailed && item.awaiting_detection_review_count > 0 ? (
                    <ErrorBlock>
                        <ErrorLabel>Awaiting Detection Review</ErrorLabel>
                        <ErrorText>
                            {item.awaiting_detection_review_count} image(s) need their detected boxes
                            reviewed on the Annotate page (PCD tab) before segmentation continues.{' '}
                            ({item.detection_review_total_count - item.awaiting_detection_review_count} of{' '}
                            {item.detection_review_total_count} reviewed)
                        </ErrorText>
                        <SmallBtn
                            $variant="success"
                            onClick={() =>
                                router.visit(`/manual-annotation?pcd_job=${encodeURIComponent(item.job_id)}`)
                            }
                            style={{ width: '100%', textAlign: 'center', marginTop: '0.4rem' }}
                        >
                            Review detected boxes
                        </SmallBtn>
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
                        {retrying ? t('job.retrying') : t('job.retryJob')}
                    </SmallBtn>
                ) : null}
            </ProgressFooter>
        </HistoryCard>
    );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function HistoryPage() {
    const { t } = useTranslation();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
    // Filtering and paging happen on the server (a client-side filter only ever
    // saw the newest page, hiding older failed/in-progress jobs). Fetched pages
    // are cached per filter+page, and the other filters' current pages plus the
    // next page are prefetched, so switching pills or pages is instant and
    // refreshes in the background.
    const [jobsByKey, setJobsByKey] = useState<Record<string, JobSummaryItem[]>>({});
    const [pages, setPages] = useState<Partial<Record<FilterKey, number>>>({});
    const [serverCounts, setServerCounts] = useState<Record<FilterKey, number> | null>(null);
    const totalPagesFor = (filter: FilterKey) =>
        Math.max(1, Math.ceil((serverCounts?.[filter] ?? 0) / PAGE_SIZE));
    const totalPages = totalPagesFor(activeFilter);
    // Clamped at render (jobs can disappear), never written back.
    const page = Math.min(pages[activeFilter] ?? 1, totalPages);
    const cacheKey = pageKey(activeFilter, page);
    const jobs = jobsByKey[cacheKey] ?? [];
    const jobsUrl = jobsUrlFor(activeFilter, page);
    const prefetchingRef = useRef<Set<string>>(new Set());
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
            fetch(jobsUrl, FETCH_INIT)
                .then((r) => r.json())
                .then((payload: unknown) => {
                    const data = (payload as JobsSummaryResponse).data;
                    if (Array.isArray(data)) setJobsByKey((prev) => ({ ...prev, [cacheKey]: data }));
                    const counts = (payload as JobsSummaryResponse).counts;
                    if (counts) setServerCounts(counts);
                    const config = (payload as JobsSummaryResponse).ocr_config;
                    if (config) setOcrConfig(config);
                })
                .catch(() => {});
        });
        return () => { window.Echo?.leave(`digitisation.user.${userId}`); };
    }, [userId, jobsUrl, cacheKey]);

    // Polling fallback
    useEffect(() => {
        let cancelled = false;
        let timerId: number | null = null;

        const poll = async () => {
            try {
                const response = await fetch(jobsUrl, FETCH_INIT);
                const payload = await response.json().catch(() => ({}));
                if (!response.ok) {
                    throw new Error((payload as { message?: string }).message || t('job.loadFailed'));
                }
                if (cancelled) return;
                const nextJobs = Array.isArray((payload as JobsSummaryResponse).data)
                    ? (payload as JobsSummaryResponse).data
                    : [];
                setJobsByKey((prev) => ({ ...prev, [cacheKey]: nextJobs }));
                setError(null);
                const counts = (payload as JobsSummaryResponse).counts;
                if (counts) setServerCounts(counts);
                const config = (payload as JobsSummaryResponse).ocr_config;
                if (config) setOcrConfig(config);
                // Keep polling while anything anywhere is still moving, not just in this filtered view.
                const anythingActive = counts ? counts.processing > 0 || counts.pending_review > 0 : false;
                if (nextJobs.length === 0 || anythingActive || nextJobs.some((j) => j.is_active || j.pending_review)) {
                    timerId = window.setTimeout(() => { void poll(); }, POLL_INTERVAL_MS);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : t('job.loadFailed'));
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
    }, [t, jobsUrl, cacheKey]);

    // Warm what the user is likely to click next: each other filter's current
    // page, and this filter's next page. (The visible page is the poll's job.)
    useEffect(() => {
        if (!serverCounts) return;
        const wanted: [FilterKey, number][] = FILTERS.filter((key) => key !== activeFilter && serverCounts[key] > 0).map(
            (key) => [key, Math.min(pages[key] ?? 1, totalPagesFor(key))],
        );
        if (page < totalPages) wanted.push([activeFilter, page + 1]);

        wanted.forEach(([key, pageNo]) => {
            const k = pageKey(key, pageNo);
            if (jobsByKey[k] || prefetchingRef.current.has(k)) return;
            prefetchingRef.current.add(k);
            fetch(jobsUrlFor(key, pageNo), FETCH_INIT)
                .then((r) => r.json())
                .then((payload: unknown) => {
                    const data = (payload as JobsSummaryResponse).data;
                    if (Array.isArray(data)) setJobsByKey((prev) => (prev[k] ? prev : { ...prev, [k]: data }));
                })
                .catch(() => {})
                .finally(() => prefetchingRef.current.delete(k));
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- totalPagesFor/pages derive from the listed deps
    }, [serverCounts, activeFilter, page, totalPages, jobsByKey]);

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
            if (!res.ok) throw new Error(payload.message || t('job.retryFailed'));
            router.visit(`/digitisation1?job_id=${encodeURIComponent(jobId)}`);
        } catch (err) {
            setError(err instanceof Error ? err.message : t('job.retryFailed'));
            setRetryingJobId(null);
        }
    }, [t]);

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
            setJobsByKey((prev) =>
                Object.fromEntries(
                    Object.entries(prev).map(([key, list]) => [
                        key,
                        list.map((j) => (j.job_id === jobId ? { ...j, awaiting_detection_review_count: 0 } : j)),
                    ]),
                ),
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not resume the job.');
        } finally {
            setResumingReviewJobId(null);
        }
    }, []);

    // Totals come from the server so pills stay correct beyond the loaded page.
    const counts: Record<FilterKey, number> = serverCounts ?? {
        all: jobs.length,
        pending_review: 0,
        successful: 0,
        processing: 0,
        failed: 0,
    };

    // The server already applied the active filter.
    const visibleJobs = jobs;

    const reviewJob = reviewJobId ? jobs.find((j) => j.job_id === reviewJobId) ?? null : null;

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header>
                    <h1>{t('job.title')}</h1>
                    <p>{t('job.subtitle')}</p>
                </Header>

                {error ? <Banner $tone="error">{error}</Banner> : null}

                {loading && counts.all === 0 ? (
                    <Banner $tone="info">{t('job.loading')}</Banner>
                ) : null}

                {!loading && counts.all === 0 ? (
                    <Banner $tone="info">{t('job.empty')}</Banner>
                ) : null}

                {counts.all > 0 ? (
                    <>
                        <FilterBar>
                            {FILTERS.map((key) => {
                                const count = counts[key];
                                if (key !== 'all' && count === 0) return null;
                                return (
                                    <FilterPill
                                        key={key}
                                        $active={activeFilter === key}
                                        onClick={() => setActiveFilter(key)}
                                    >
                                        {t(`job.filters.${key}`)}
                                        <PillCount $active={activeFilter === key}>{count}</PillCount>
                                    </FilterPill>
                                );
                            })}
                        </FilterBar>

                        {/* Newest first, one flat list: sections would bury the latest jobs
                            (e.g. a fresh failed job under 6 older completed ones). The
                            filter pills above are the categories. */}
                        <HistoryGrid>
                            {visibleJobs.map((item) =>
                                getJobCategory(item) === 'pending_review' ? (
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

                        {counts[activeFilter] > PAGE_SIZE ? (
                            <PaginationRow>
                                <span>
                                    {t('job.showing', {
                                        from: (page - 1) * PAGE_SIZE + 1,
                                        to: Math.min(page * PAGE_SIZE, counts[activeFilter]),
                                        total: counts[activeFilter],
                                    })}
                                </span>
                                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                    <button
                                        type="button"
                                        onClick={() => setPages((prev) => ({ ...prev, [activeFilter]: page - 1 }))}
                                        disabled={page <= 1}
                                    >
                                        {t('job.previous')}
                                    </button>
                                    <span>{t('job.pageOf', { page, total: totalPages })}</span>
                                    <button
                                        type="button"
                                        onClick={() => setPages((prev) => ({ ...prev, [activeFilter]: page + 1 }))}
                                        disabled={page >= totalPages}
                                    >
                                        {t('job.next')}
                                    </button>
                                </div>
                            </PaginationRow>
                        ) : null}

                        {jobsByKey[cacheKey] === undefined ? (
                            <Banner $tone="info">{t('job.loading')}</Banner>
                        ) : null}

                        {activeFilter !== 'all' && jobsByKey[cacheKey] !== undefined && visibleJobs.length === 0 ? (
                            <Banner $tone="info">
                                {t('job.noJobsOfType', { type: t(`job.filters.${activeFilter}`) })}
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
