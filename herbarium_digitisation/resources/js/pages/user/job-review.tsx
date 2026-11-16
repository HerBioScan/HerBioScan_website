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

function iqcLabel(image: ReviewImage, iqcEnabled: boolean): string {
    if (!iqcEnabled) return 'IQC: disabled by admin (auto-accepted)';
    return `IQC: ${image.iqc_decision ?? image.iqc_status}`;
}

function ccLabel(image: ReviewImage, ccEnabled: boolean): string {
    if (!ccEnabled) return 'Colour correction: disabled by admin';
    if (!image.accepted_for_submission) return 'Colour correction: n/a (image not accepted)';
    switch (image.cc_decision) {
        case 'corrected':
            return 'Colour correction: ✓ corrected';
        case 'skipped':
            return 'Colour correction: skipped (no colour card detected)';
        case 'failed':
            return 'Colour correction: failed';
        default:
            return `Colour correction: ${image.cc_status ?? 'pending'}`;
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
    const jobId = new URLSearchParams(window.location.search).get('job_id');
    const { t } = useTranslation();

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
            setError(err instanceof Error ? err.message : 'Submit failed.');
            setSubmitting(false);
        }
    };

    if (!jobId) {
        return (
            <PageContainer>
                <AppSidebar />
                <MainContent>
                    <Header>
                        <h1>Review Job</h1>
                    </Header>
                    <p>No job specified.</p>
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
                <Header>
                <BackLink href="/job" style={{ marginBottom: '0.5rem' }}>
                    {t('common.backTo', { page: t('job.title') })}
                </BackLink>
                    <h1>Review Job</h1>
                    <p>
                        Quality check status:{' '}
                        <StatusBadge
                            $inline
                            $tone={iqcDone ? 'ready' : 'processing'}
                        >
                            {data?.iqc_status ?? 'loading…'}
                        </StatusBadge>
                        {!iqcEnabled && ' (IQC disabled by admin)'}
                        {!ccEnabled && ' (Colour correction disabled by admin)'}
                    </p>
                </Header>

                {!iqcDone && (
                    <p>
                        Quality check is still running — images will appear
                        here as they finish. This page refreshes
                        automatically.
                    </p>
                )}

                <Grid>
                    {data?.images.map((image) => (
                        <ImgCard key={image.image_id}>
                            <Thumb
                                src={`/api/digitisation/jobs/${encodeURIComponent(jobId)}/images/${image.image_id}/preview`}
                                alt={image.original_filename ?? 'specimen'}
                            />
                            <strong>
                                {image.original_filename ?? `#${image.image_id}`}
                            </strong>
                            <ReasonText>
                                {iqcLabel(image, iqcEnabled)}
                                {iqcEnabled &&
                                    image.user_override_decision ===
                                        'accept' &&
                                    ' (manually accepted)'}
                            </ReasonText>
                            {iqcEnabled &&
                                image.iqc_reasons?.map((reason, i) => (
                                    <ReasonText key={i}>
                                        {reason.message ?? reason.code}
                                    </ReasonText>
                                ))}
                            <ReasonText>
                                {ccLabel(image, ccEnabled)}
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
                                    Force accept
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
                        ? 'Submitting…'
                        : `Submit ${acceptedCount} accepted image${acceptedCount === 1 ? '' : 's'} for processing`}
                </PrimaryButton>
            </MainContent>
        </PageContainer>
    );
}
