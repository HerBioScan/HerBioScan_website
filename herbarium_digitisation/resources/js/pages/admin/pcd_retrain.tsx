import React, { useEffect, useState } from 'react';
import { useForm, Link, router, usePage } from '@inertiajs/react';
import styled from 'styled-components';
import { ArrowLeft, Cpu } from 'lucide-react';
import { AppSidebar } from '@/components/app-sidebar';
import { AppFooter } from '@/components/app-footer';
import {
    Card,
    FormLabel,
    MainContent,
    MutedText,
    PageContainer,
    PageTitle,
    PrimaryButton,
    StatusBadge,
    typography,
} from '@/styles/shared';

const ContentArea = styled.div`
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
`;

const BackLink = styled(Link)`
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    color: ${(props) => props.theme.accent};
    text-decoration: none;
    font-weight: ${typography.weights.extrabold};
    font-size: ${typography.sizes.small};
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-bottom: 0.75rem;

    &:hover {
        color: ${(props) => props.theme.text};
    }
`;

const FormCard = styled(Card).attrs({ $isColumn: true, $padding: '2rem' })`
    width: 100%;
    gap: 1.5rem;
`;

const FieldGroup = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
`;

const Input = styled.input`
    width: 160px;
    padding: 1rem;
    border-radius: 1rem;
    border: 2px solid transparent;
    font-size: ${typography.sizes.small};
    font-weight: ${typography.weights.semibold};
    box-sizing: border-box;
    background: ${(props) => props.theme.background};
    color: ${(props) => props.theme.text};

    &:focus {
        outline: none;
        border-color: ${(props) => props.theme.accent};
    }
`;

const FieldError = styled.span`
    color: #dc2626;
    font-size: ${typography.sizes.small};
`;

const ConfirmBanner = styled.div`
    padding: 1.25rem;
    border-radius: 1rem;
    background: #fff7ed;
    border: 1px solid #fed7aa;
    color: #9a3412;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
`;

const ConfirmActions = styled.div`
    display: flex;
    gap: 0.75rem;
`;

const SecondaryButton = styled.button`
    padding: 0.85rem 1.75rem;
    border-radius: 10px;
    border: 2px solid ${(props) => props.theme.mutedText}40;
    background: transparent;
    color: ${(props) => props.theme.text};
    font-weight: ${typography.weights.bold};
    font-size: ${typography.sizes.medium};
    cursor: pointer;
    transition: all 0.2s;

    &:hover:not(:disabled) {
        border-color: ${(props) => props.theme.mutedText};
    }

    &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
    }
`;

const SmallButton = styled(SecondaryButton)`
    padding: 0.5rem 1rem;
    font-size: ${typography.sizes.small};
`;

const LiveStatusBanner = styled.div<{ $tone: 'info' | 'success' | 'failed' }>`
    padding: 1rem 1.25rem;
    border-radius: 1rem;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    background: ${(p) =>
        p.$tone === 'success' ? '#dcfce7' : p.$tone === 'failed' ? '#fee2e2' : '#dbeafe'};
    color: ${(p) =>
        p.$tone === 'success' ? '#166534' : p.$tone === 'failed' ? '#991b1b' : '#1d4ed8'};
`;

const TableContainer = styled.div`
    background: ${(props) => props.theme.cardBg};
    border-radius: 1.25rem;
    border: 1px solid rgba(0, 0, 0, 0.05);
    overflow: hidden;
`;

const RunsTable = styled.table`
    width: 100%;
    border-collapse: collapse;
    text-align: left;

    th {
        padding: 1rem 1.5rem;
        background: #f9fafb;
        font-size: ${typography.sizes.small};
        text-transform: uppercase;
        color: #64748b;
        letter-spacing: 0.05em;
    }

    td {
        padding: 1rem 1.5rem;
        border-bottom: 1px solid #f3f4f6;
        font-size: ${typography.sizes.small};
        vertical-align: top;
    }
`;

const MetricsPair = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-size: ${typography.sizes.small};
`;

type Metrics = {
    precision: number;
    recall: number;
    map50: number;
    map50_95: number;
    image_count: number;
} | null;

type Run = {
    id: number;
    externalRunId: string;
    status: string;
    datasetExportSummary: { train: number; val: number; test: number } | null;
    baselineMetrics: Metrics;
    candidateMetrics: Metrics;
    errorMessage: string | null;
    triggeredBy: string | null;
    promotedBy: string | null;
    createdAt: string | null;
};

type Props = {
    runs: Run[];
    hasActiveRun: boolean;
};

function toneFor(status: string): 'ready' | 'processing' | 'failed' {
    if (status === 'completed' || status === 'promoted') return 'ready';
    if (status === 'failed' || status === 'discarded') return 'failed';
    return 'processing';
}

function formatMetrics(m: Metrics): string {
    if (!m) return '—';
    return `P ${m.precision.toFixed(3)} · R ${m.recall.toFixed(3)} · mAP50 ${m.map50.toFixed(3)} · mAP50-95 ${m.map50_95.toFixed(3)} (${m.image_count} imgs)`;
}

export default function PcdRetrain({ runs, hasActiveRun }: Props) {
    const userId = (usePage().props as any).auth?.user?.user_id as number | undefined;

    const { data, setData, post, processing, errors } = useForm({
        epochs: 100,
    });

    const [liveStatus, setLiveStatus] = useState<{
        status: string;
        errorMessage: string | null;
    } | null>(null);

    const [confirmingStart, setConfirmingStart] = useState(false);

    useEffect(() => {
        if (!window.Echo || !userId) return;
        const channel = window.Echo.private(`pcd-retrain.admin.${userId}`);
        channel.listen('.PcdRetrainRunStatusUpdated', (event: any) => {
            setLiveStatus({
                status: event.status,
                errorMessage: event.error_message,
            });

            if (['completed', 'failed', 'promoted', 'discarded'].includes(event.status)) {
                router.reload({ only: ['runs', 'hasActiveRun'] });
            }
        });
        return () => {
            window.Echo?.leave(`pcd-retrain.admin.${userId}`);
        };
    }, [userId]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        setConfirmingStart(true);
    };

    const handleConfirmStart = () => {
        setConfirmingStart(false);
        setLiveStatus(null);
        post('/admin/pcd-retrain', { preserveScroll: true });
    };

    const handlePromote = (runId: number) => {
        router.post(`/admin/pcd-retrain/${runId}/promote`, {}, { preserveScroll: true });
    };

    const handleDiscard = (runId: number) => {
        router.post(`/admin/pcd-retrain/${runId}/discard`, {}, { preserveScroll: true });
    };

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent $gap="2rem" $overflowY="auto">
                <ContentArea>
                    <div>
                        <BackLink href="/admin/admin_dashboard">
                            <ArrowLeft size={16} strokeWidth={3} />
                            Back to Admin Dashboard
                        </BackLink>
                        <PageTitle>PCD Model Retraining</PageTitle>
                        <MutedText>
                            Train a candidate PCD (Plant Component Detector) checkpoint from the
                            annotated dataset, compare it against the currently deployed weights,
                            then review the results before promoting it to production.
                        </MutedText>
                    </div>

                    <FormCard as="form" onSubmit={handleSubmit}>
                        <FieldGroup>
                            <FormLabel>Epochs</FormLabel>
                            <Input
                                type="number"
                                min={1}
                                max={1000}
                                value={data.epochs}
                                onChange={(e) => setData('epochs', Number(e.target.value))}
                            />
                            <MutedText>
                                Exports the currently annotated PCD dataset, trains a candidate
                                checkpoint, and evaluates both the baseline and the candidate
                                against the held-out test split. This can take a long time — the
                                candidate is never deployed automatically; you review and promote
                                it separately below.
                            </MutedText>
                            {errors.epochs && <FieldError>{errors.epochs}</FieldError>}
                            {errors.run && <FieldError>{errors.run}</FieldError>}
                        </FieldGroup>

                        {!confirmingStart && (
                            <PrimaryButton
                                type="submit"
                                disabled={processing || hasActiveRun}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.5rem',
                                    width: 'auto',
                                    padding: '0.85rem 1.75rem',
                                }}
                            >
                                <Cpu size={18} />
                                {hasActiveRun
                                    ? 'A run is already in progress'
                                    : processing
                                      ? 'Starting...'
                                      : 'Start Retrain'}
                            </PrimaryButton>
                        )}

                        {confirmingStart && (
                            <ConfirmBanner>
                                This starts a real training run (epochs: {data.epochs}) on the
                                Herbascan server. It will not touch the deployed weights — you'll
                                review baseline-vs-candidate metrics and promote or discard once
                                it finishes. Continue?
                                <ConfirmActions>
                                    <PrimaryButton
                                        type="button"
                                        disabled={processing}
                                        onClick={handleConfirmStart}
                                        style={{ width: 'auto', padding: '0.85rem 1.75rem' }}
                                    >
                                        {processing ? 'Starting...' : 'Confirm & Start'}
                                    </PrimaryButton>
                                    <SecondaryButton
                                        type="button"
                                        disabled={processing}
                                        onClick={() => setConfirmingStart(false)}
                                    >
                                        Cancel
                                    </SecondaryButton>
                                </ConfirmActions>
                            </ConfirmBanner>
                        )}

                        {liveStatus && (
                            <LiveStatusBanner
                                $tone={
                                    liveStatus.status === 'completed' || liveStatus.status === 'promoted'
                                        ? 'success'
                                        : liveStatus.status === 'failed'
                                          ? 'failed'
                                          : 'info'
                                }
                            >
                                {liveStatus.status === 'accepted' && 'Run accepted, starting on Herbascan…'}
                                {liveStatus.status === 'running' && 'Training/evaluating…'}
                                {liveStatus.status === 'completed' && 'Done — review the metrics below and promote or discard.'}
                                {liveStatus.status === 'failed' && `Failed: ${liveStatus.errorMessage}`}
                            </LiveStatusBanner>
                        )}
                    </FormCard>

                    <div>
                        <h3
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                fontSize: typography.sizes.medium,
                            }}
                        >
                            <Cpu size={18} />
                            Recent Retrain Runs
                        </h3>
                        <TableContainer>
                            <RunsTable>
                                <thead>
                                    <tr>
                                        <th>Status</th>
                                        <th>Dataset</th>
                                        <th>Baseline</th>
                                        <th>Candidate</th>
                                        <th>By</th>
                                        <th>When</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {runs.length === 0 && (
                                        <tr>
                                            <td colSpan={7}>
                                                <MutedText>No retrain runs yet.</MutedText>
                                            </td>
                                        </tr>
                                    )}
                                    {runs.map((run) => (
                                        <tr key={run.id}>
                                            <td>
                                                <StatusBadge $inline $tone={toneFor(run.status)}>
                                                    {run.status}
                                                </StatusBadge>
                                                {run.status === 'failed' && run.errorMessage && (
                                                    <div>
                                                        <FieldError>{run.errorMessage}</FieldError>
                                                    </div>
                                                )}
                                            </td>
                                            <td>
                                                {run.datasetExportSummary
                                                    ? `${run.datasetExportSummary.train} train / ${run.datasetExportSummary.val} val / ${run.datasetExportSummary.test} test`
                                                    : '—'}
                                            </td>
                                            <td>
                                                <MetricsPair>{formatMetrics(run.baselineMetrics)}</MetricsPair>
                                            </td>
                                            <td>
                                                <MetricsPair>{formatMetrics(run.candidateMetrics)}</MetricsPair>
                                            </td>
                                            <td>{run.triggeredBy ?? '—'}</td>
                                            <td>{run.createdAt}</td>
                                            <td>
                                                {run.status === 'completed' && (
                                                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                                                        <SmallButton onClick={() => handlePromote(run.id)}>
                                                            Promote
                                                        </SmallButton>
                                                        <SmallButton onClick={() => handleDiscard(run.id)}>
                                                            Discard
                                                        </SmallButton>
                                                    </div>
                                                )}
                                                {run.status === 'promoted' && (
                                                    <MutedText>by {run.promotedBy ?? '—'}</MutedText>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </RunsTable>
                        </TableContainer>
                    </div>
                </ContentArea>

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
