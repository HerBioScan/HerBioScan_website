import { router } from '@inertiajs/react';
import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import { BackLink } from '@/components/back-link';
import {
    PageContainer,
    MainContent,
    PageHeader as Header,
    StatusBadge,
    GlassCard,
    PrimaryButton,
} from '@/styles/shared';
import { resolveXsrfCookie } from '@/lib/csrf';
import { useTranslation } from '@/lib/i18n';
import type { TranslateFn } from '@/lib/i18n';

type ReviewImage = {
    image_id: number;
    original_filename: string | null;
    iqc_status: string | null;
    iqc_decision: string | null;
    accepted_for_submission: boolean;
    iqc_reasons: Array<{ code?: string | null; message?: string | null }>;
    user_override_decision: string | null;
    cc_status: string | null;
    cc_decision: string | null;
    cc_reasons: Array<{ code?: string | null; message?: string | null }>;
    corrected_path: string | null;
};

type PipelineSettings = {
    iqc_enabled?: boolean;
    cc_enabled?: boolean;
    ocr_enabled?: boolean;
    herbascan_enabled?: boolean;
};

type JobStatus = {
    job_id: string;
    iqc_status: string;
    cc_status: string | null;
    pipeline_settings?: PipelineSettings;
    images: ReviewImage[];
};

function iqcLabel(image: ReviewImage, iqcEnabled: boolean, t: TranslateFn): string {
    if (!iqcEnabled) return t('jobReview.iqcOff');
    return t('jobReview.iqcValue', { value: image.iqc_decision ?? image.iqc_status ?? '' });
}

function ccLabel(image: ReviewImage, ccEnabled: boolean, t: TranslateFn): string {
    if (!ccEnabled) return t('jobReview.ccOff');
    if (!image.accepted_for_submission) return t('jobReview.ccNotAccepted');
    switch (image.cc_decision) {
        case 'corrected':
            return t('jobReview.ccCorrected');
        case 'skipped':
            return t('jobReview.ccSkipped');
        case 'failed':
            return t('jobReview.ccFailed');
        default:
            return t('jobReview.ccValue', { value: image.cc_status ?? t('jobReview.pending') });
    }
}

const Grid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 1.5rem;
    margin: 1.5rem 0;
`;

const ImgCard = styled(GlassCard)`
    padding: 1rem;
`;

const Thumb = styled.img`
    width: 100%;
    height: 180px;
    object-fit: contain;
    background: ${(p) => p.theme.background};
    border-radius: 0.5rem;
    margin-bottom: 0.75rem;
`;

const ReasonText = styled.p`
    font-size: 0.75rem;
    color: ${(p) => p.theme.mutedText};
    margin: 0.25rem 0;
`;

export default function JobReview() {
    const { t } = useTranslation();
    const jobId = new URLSearchParams(window.location.search).get('job_id');

    const [data, setData] = useState<JobStatus | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const fetchStatus = async () => {
        if (!jobId) return;
        const res = await fetch(
            `/api/digitisation/jobs/${encodeURIComponent(jobId)}/status`,
            { headers: { Accept: 'application/json' } },
        );
        if (res.ok) {
            setData(await res.json());
        }
    };

    useEffect(() => {
        void fetchStatus();
        const timer = window.setInterval(() => {
            void fetchStatus();
        }, 4000);
        return () => window.clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [jobId]);

    const forceAccept = async (imageId: number) => {
        if (!jobId) return;
        await fetch(
            `/api/digitisation/jobs/${encodeURIComponent(jobId)}/images/${imageId}/correction`,
            {
                method: 'PATCH',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-XSRF-TOKEN': resolveXsrfCookie(),
                },
                body: JSON.stringify({ override_decision: 'accept' }),
            },
        );
        void fetchStatus();
    };

    const handleSubmit = async () => {
        if (!jobId) return;
        setSubmitting(true);
        setError(null);
        try {
            const res = await fetch(
                `/api/digitisation/jobs/${encodeURIComponent(jobId)}/submit`,
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'X-XSRF-TOKEN': resolveXsrfCookie(),
                    },
                },
            );
            const payload = await res.json();
            if (!res.ok) {
                throw new Error(payload.message || 'Submit failed.');
            }
            router.visit(
                `/digitisation1?job_id=${encodeURIComponent(jobId)}`,
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : t('jobReview.submitFailed'));
            setSubmitting(false);
        }
    };

    if (!jobId) {
        return (
            <PageContainer>
                <AppSidebar />
                <MainContent>
                    <Header>
                        <h1>{t('jobReview.title')}</h1>
                    </Header>
                    <p>{t('jobReview.noJob')}</p>
                </MainContent>
            </PageContainer>
        );
    }

    const iqcDone = data?.iqc_status === 'completed';
    const acceptedCount =
        data?.images.filter((i) => i.accepted_for_submission).length ?? 0;
    const iqcEnabled = data?.pipeline_settings?.iqc_enabled ?? true;
    const ccEnabled = data?.pipeline_settings?.cc_enabled ?? true;

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <BackLink href="/job" style={{ marginBottom: '0.5rem' }}>
                    {t('common.backTo', { page: t('job.title') })}
                </BackLink>
                <Header>
                    <h1>{t('jobReview.title')}</h1>
                    <p>
                        {t('jobReview.qcStatus')}{' '}
                        <StatusBadge
                            $inline
                            $tone={iqcDone ? 'ready' : 'processing'}
                        >
                            {data?.iqc_status ?? t('jobReview.loading')}
                        </StatusBadge>
                        {!iqcEnabled && t('jobReview.iqcDisabledNote')}
                        {!ccEnabled && t('jobReview.ccDisabledNote')}
                    </p>
                </Header>

                {!iqcDone && (
                    <p>
                        {t('jobReview.stillRunning')}
                    </p>
                )}

                <Grid>
                    {data?.images.map((image) => (
                        <ImgCard key={image.image_id}>
                            <Thumb
                                src={`/api/digitisation/jobs/${encodeURIComponent(jobId)}/images/${image.image_id}/preview`}
                                alt={image.original_filename ?? t('jobReview.specimenAlt')}
                            />
                            <strong>
                                {image.original_filename ?? `#${image.image_id}`}
                            </strong>
                            <ReasonText>
                                {iqcLabel(image, iqcEnabled, t)}
                                {iqcEnabled &&
                                    image.user_override_decision ===
                                        'accept' &&
                                    t('jobReview.manuallyAccepted')}
                            </ReasonText>
                            {iqcEnabled &&
                                image.iqc_reasons?.map((reason, i) => (
                                    <ReasonText key={i}>
                                        {reason.message ?? reason.code}
                                    </ReasonText>
                                ))}
                            <ReasonText>
                                {ccLabel(image, ccEnabled, t)}
                            </ReasonText>
                            {image.cc_reasons?.map((reason, i) => (
                                <ReasonText key={`cc-${i}`}>
                                    {reason.message ?? reason.code}
                                </ReasonText>
                            ))}
                            {!image.accepted_for_submission && (
                                <PrimaryButton
                                    type="button"
                                    onClick={() => forceAccept(image.image_id)}
                                >
                                    {t('jobReview.forceAccept')}
                                </PrimaryButton>
                            )}
                        </ImgCard>
                    ))}
                </Grid>

                {error && <p style={{ color: '#c0392b' }}>{error}</p>}

                <PrimaryButton
                    type="button"
                    disabled={!iqcDone || acceptedCount === 0 || submitting}
                    onClick={handleSubmit}
                >
                    {submitting
                        ? t('jobReview.submitting')
                        : t('jobReview.submitCount', { count: acceptedCount })}
                </PrimaryButton>
            </MainContent>
        </PageContainer>
    );
}
