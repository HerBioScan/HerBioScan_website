import { router } from '@inertiajs/react';
import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import {
    PageContainer,
    MainContent,
    PageHeader as Header,
    StatusBadge,
    GlassCard,
    PrimaryButton,
} from '@/styles/shared';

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

type JobStatus = {
    job_id: string;
    iqc_status: string;
    cc_status: string | null;
    images: ReviewImage[];
};

function ccLabel(image: ReviewImage): string {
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

function resolveCsrfToken(): string {
    const metaToken = document
        .querySelector('meta[name="csrf-token"]')
        ?.getAttribute('content')
        ?.trim();
    if (metaToken) return metaToken;

    const xsrfCookie = document.cookie
        .split('; ')
        .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
        ?.split('=')
        .slice(1)
        .join('=');
    return xsrfCookie ? decodeURIComponent(xsrfCookie) : '';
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
                    'X-CSRF-TOKEN': resolveCsrfToken(),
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
                        'X-CSRF-TOKEN': resolveCsrfToken(),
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

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header>
                    <h1>Review Job</h1>
                    <p>
                        Quality check status:{' '}
                        <StatusBadge
                            $inline
                            $tone={iqcDone ? 'ready' : 'processing'}
                        >
                            {data?.iqc_status ?? 'loading…'}
                        </StatusBadge>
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
                                IQC: {image.iqc_decision ?? image.iqc_status}
                                {image.user_override_decision === 'accept' &&
                                    ' (manually accepted)'}
                            </ReasonText>
                            {image.iqc_reasons?.map((reason, i) => (
                                <ReasonText key={i}>
                                    {reason.message ?? reason.code}
                                </ReasonText>
                            ))}
                            <ReasonText>{ccLabel(image)}</ReasonText>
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
