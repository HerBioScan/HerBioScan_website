import React, { useEffect, useState } from 'react';
import { useForm, Link, router, usePage } from '@inertiajs/react';
import styled from 'styled-components';
import { ArrowLeft, Cpu, ExternalLink, Upload } from 'lucide-react';
import { AppSidebar } from '@/components/app-sidebar';
import { AppFooter } from '@/components/app-footer';
import { useTranslation } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';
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
    border: 2px solid ${(props) => props.theme.mutedText}80;
    font-size: ${typography.sizes.small};
    font-weight: ${typography.weights.semibold};
    box-sizing: border-box;
    background: ${(props) => props.theme.cardBg};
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
    border: 2px solid ${(props) => props.theme.mutedText};
    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.text};
    font-weight: ${typography.weights.bold};
    font-size: ${typography.sizes.medium};
    cursor: pointer;
    transition: all 0.2s;

    &:hover:not(:disabled) {
        border-color: ${(props) => props.theme.accent};
        color: ${(props) => props.theme.accent};
    }

    &:focus-visible {
        outline: 3px solid ${(props) => props.theme.accent}60;
        outline-offset: 2px;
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

const ReportBox = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 1rem 1.25rem;
    border-radius: 1rem;
    background: ${(props) => props.theme.background};
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.small};

    ul {
        margin: 0;
        padding-left: 1.25rem;
        color: ${(props) => props.theme.mutedText};
    }
`;

const FilePicker = styled.label`
    position: relative;
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: 0.6rem;
    padding: 0.85rem 1.5rem;
    border-radius: 10px;
    border: 2px dashed ${(props) => props.theme.accent};
    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.accent};
    font-weight: ${typography.weights.bold};
    font-size: ${typography.sizes.medium};
    cursor: pointer;
    transition: all 0.2s;

    &:hover,
    &:focus-within {
        border-style: solid;
        background: ${(props) => props.theme.accent}15;
    }

    &:focus-within {
        outline: 3px solid ${(props) => props.theme.accent}60;
        outline-offset: 2px;
    }

    /* visually hidden but still keyboard-focusable */
    input {
        position: absolute;
        width: 1px;
        height: 1px;
        opacity: 0;
        overflow: hidden;
    }
`;

const SectionHeader = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.75rem;
`;

const StatGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.75rem;
    max-width: 420px;
`;

const StatTile = styled.div`
    padding: 0.85rem 1rem;
    border-radius: 1rem;
    background: ${(props) => props.theme.background};
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
`;

const StatValue = styled.span`
    font-size: 1.75rem;
    font-weight: ${typography.weights.extrabold};
    color: ${(props) => props.theme.text};
    line-height: 1.1;
`;

const Panel = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    padding: 1.25rem;
    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}40;
`;

const UploadProgress = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
`;

const UploadTrack = styled.div`
    width: 100%;
    height: 0.6rem;
    border-radius: 999px;
    background: ${(props) => props.theme.mutedText}30;
    overflow: hidden;
`;

const UploadFill = styled.div`
    height: 100%;
    background: ${(props) => props.theme.accent};
    transition: width 0.2s ease-out;
`;

const LinkButton = styled(Link)`
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: 0.5rem;
    padding: 0.75rem 1.25rem;
    border-radius: 10px;
    border: 2px solid ${(props) => props.theme.accent};
    color: ${(props) => props.theme.accent};
    font-weight: ${typography.weights.bold};
    font-size: ${typography.sizes.small};
    text-decoration: none;
    transition: all 0.2s;

    &:hover,
    &:focus-visible {
        background: ${(props) => props.theme.accent};
        color: white;
    }
`;

const LiveStatusBanner = styled.div<{ $tone: 'info' | 'success' | 'failed' }>`
    padding: 1rem 1.25rem;
    border-radius: 1rem;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    background: ${(p) =>
        p.$tone === 'success'
            ? '#dcfce7'
            : p.$tone === 'failed'
              ? '#fee2e2'
              : '#dbeafe'};
    color: ${(p) =>
        p.$tone === 'success'
            ? '#166534'
            : p.$tone === 'failed'
              ? '#991b1b'
              : '#1d4ed8'};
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

const StepRow = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
`;

const StepChip = styled.span<{ $state: 'done' | 'current' | 'todo' }>`
    padding: 0.4rem 0.9rem;
    border-radius: 999px;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    background: ${(p) =>
        p.$state === 'done'
            ? '#dcfce7'
            : p.$state === 'current'
              ? '#dbeafe'
              : '#f3f4f6'};
    color: ${(p) =>
        p.$state === 'done'
            ? '#166534'
            : p.$state === 'current'
              ? '#1d4ed8'
              : '#6b7280'};
`;

const ProgressTrack = styled.div`
    height: 10px;
    border-radius: 999px;
    background: #e5e7eb;
    overflow: hidden;
`;

const ProgressFill = styled.div<{ $pct: number }>`
    height: 100%;
    width: ${(p) => p.$pct}%;
    background: ${(props) => props.theme.accent};
    transition: width 0.4s;
`;

const StuckNote = styled.div`
    margin-top: 0.4rem;
    padding: 0.4rem 0.7rem;
    border-radius: 0.6rem;
    background: #fff7ed;
    border: 1px solid #fed7aa;
    color: #9a3412;
    font-size: ${typography.sizes.small};
    font-weight: 600;
`;

type Metrics = {
    precision: number;
    recall: number;
    map50: number;
    map50_95: number;
    image_count: number;
} | null;

type Progress = {
    epoch: number;
    total_epochs: number | null;
    metrics: {
        map50?: number | null;
        precision?: number | null;
        recall?: number | null;
        box_loss?: number | null;
    } | null;
} | null;

type RunImage = { id: number; filename: string; split: string };

const ACTIVE_STATUSES = ['pending', 'accepted', 'running'];
const STEPS = ['baseline_eval', 'training', 'candidate_eval'] as const;

const fmt = (n: number | null | undefined) => (n == null ? '—' : n.toFixed(3));

type Run = {
    id: number;
    externalRunId: string;
    status: string;
    epochs: number;
    step: string | null;
    progress: Progress;
    stuck: 'worker' | 'stale' | null;
    hasImages: boolean;
    datasetExportSummary: { train: number; val: number; test: number } | null;
    baselineMetrics: Metrics;
    candidateMetrics: Metrics;
    errorMessage: string | null;
    triggeredBy: string | null;
    promotedBy: string | null;
    createdAt: string | null;
};

type Dataset = {
    verified: { train: number; val: number; test: number };
    unverified: number;
    threshold: number;
    maxImportImages: number;
};

type ImportReport = {
    imported: { train: number; val: number };
    ignoredTest: number;
    skipped: {
        file: string;
        split: string;
        reason: string;
        detail: string | null;
    }[];
};

type Props = {
    runs: Run[];
    hasActiveRun: boolean;
    dataset: Dataset;
    importReport?: ImportReport | null;
};

// Skipped files listed in the report before collapsing into "and N more".
const MAX_SKIPPED_SHOWN = 20;

function toneFor(status: string): 'ready' | 'processing' | 'failed' {
    if (status === 'completed' || status === 'promoted') return 'ready';
    if (status === 'failed' || status === 'discarded') return 'failed';
    return 'processing';
}

type TranslateFn = ReturnType<typeof useTranslation>['t'];

function formatMetrics(m: Metrics, t: TranslateFn): string {
    if (!m) return '—';
    return `P ${m.precision.toFixed(3)} · R ${m.recall.toFixed(3)} · mAP50 ${m.map50.toFixed(3)} · mAP50-95 ${m.map50_95.toFixed(3)} (${t('pcdRetrain.imageCount', { n: m.image_count })})`;
}

export default function PcdRetrain({
    runs,
    hasActiveRun,
    dataset,
    importReport,
}: Props) {
    const { t } = useTranslation();

    // A split is trainable once it has at least one verified image.
    const missingSplits = (
        Object.keys(dataset.verified) as (keyof Dataset['verified'])[]
    ).filter((split) => dataset.verified[split] === 0);
    const datasetReady = missingSplits.length === 0;

    const [importFile, setImportFile] = useState<File | null>(null);
    const [importing, setImporting] = useState(false);
    const [uploadPercent, setUploadPercent] = useState(0);

    const translateStatus = (status: string): string => {
        const key = `pcdRetrain.status.${status}`;
        const text = t(key as TranslationKey);
        return text === key ? status : text;
    };

    const userId = (usePage().props as any).auth?.user?.user_id as
        | number
        | undefined;

    const { data, setData, post, processing, errors } = useForm({
        epochs: 100,
    });

    const [liveStatus, setLiveStatus] = useState<{
        status: string;
        errorMessage: string | null;
    } | null>(null);

    const [confirmingStart, setConfirmingStart] = useState(false);
    const [expandedRunId, setExpandedRunId] = useState<number | null>(null);
    const [runImages, setRunImages] = useState<
        Record<number, RunImage[] | 'loading'>
    >({});

    const pageErrors = usePage().props.errors as
        | Record<string, string>
        | undefined;
    const activeRun = runs.find((r) => ACTIVE_STATUSES.includes(r.status));

    useEffect(() => {
        if (!window.Echo || !userId) return;
        const channel = window.Echo.private(`pcd-retrain.admin.${userId}`);
        channel.listen('.PcdRetrainRunStatusUpdated', (event: any) => {
            setLiveStatus({
                status: event.status,
                errorMessage: event.error_message,
            });

            // The runs prop is the source of truth for step/epoch too.
            router.reload({ only: ['runs', 'hasActiveRun'] });
        });
        return () => {
            window.Echo?.leave(`pcd-retrain.admin.${userId}`);
        };
    }, [userId]);

    // Reverb only pushes to the run's initiator (and may be down), so poll
    // while a run is active.
    useEffect(() => {
        if (!hasActiveRun) return;
        const timer = setInterval(
            () => router.reload({ only: ['runs', 'hasActiveRun'] }),
            10000,
        );
        return () => clearInterval(timer);
    }, [hasActiveRun]);

    const handleCancel = (runId: number) => {
        if (!window.confirm(t('pcdRetrain.cancelConfirm'))) return;
        router.post(
            `/admin/pcd-retrain/${runId}/cancel`,
            {},
            { preserveScroll: true },
        );
    };

    const handleRetry = (runId: number) => {
        router.post(
            `/admin/pcd-retrain/${runId}/retry`,
            {},
            { preserveScroll: true },
        );
    };

    const toggleImages = async (runId: number) => {
        if (expandedRunId === runId) {
            setExpandedRunId(null);
            return;
        }
        setExpandedRunId(runId);
        if (runImages[runId]) return;
        setRunImages((prev) => ({ ...prev, [runId]: 'loading' }));
        try {
            const res = await fetch(`/admin/pcd-retrain/${runId}/images`, {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            });
            const body = (await res.json()) as { images: RunImage[] };
            setRunImages((prev) => ({ ...prev, [runId]: body.images }));
        } catch {
            setRunImages((prev) => ({ ...prev, [runId]: [] }));
        }
    };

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
        router.post(
            `/admin/pcd-retrain/${runId}/promote`,
            {},
            { preserveScroll: true },
        );
    };

    const handleSync = (runId: number) => {
        router.post(
            `/admin/pcd-retrain/${runId}/sync`,
            {},
            { preserveScroll: true },
        );
    };

    const handleDiscard = (runId: number) => {
        router.post(
            `/admin/pcd-retrain/${runId}/discard`,
            {},
            { preserveScroll: true },
        );
    };

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent $gap="2rem" $overflowY="auto">
                <ContentArea>
                    <div>
                        <BackLink href="/admin/admin_dashboard">
                            <ArrowLeft size={16} strokeWidth={3} />
                            {t('admin.backToDashboard')}
                        </BackLink>
                        <PageTitle>{t('pcdRetrain.title')}</PageTitle>
                        <MutedText>{t('pcdRetrain.subtitle')}</MutedText>
                    </div>

                    <FormCard as="form" onSubmit={handleSubmit}>
                        <FieldGroup>
                            <SectionHeader>
                                <FormLabel>
                                    {t('pcdRetrain.dataset.title')}
                                </FormLabel>
                                <LinkButton href="/manual-annotation">
                                    {t('pcdRetrain.dataset.openAnnotation')}
                                    <ExternalLink size={16} />
                                </LinkButton>
                            </SectionHeader>
                            <MutedText>
                                {t('pcdRetrain.dataset.verifiedLabel')}
                            </MutedText>
                            <StatGrid>
                                {(['train', 'val', 'test'] as const).map(
                                    (split) => (
                                        <StatTile key={split}>
                                            <StatValue>
                                                {dataset.verified[split]}
                                            </StatValue>
                                            <MutedText>
                                                {t(
                                                    `pcdRetrain.dataset.${split}` as TranslationKey,
                                                )}
                                            </MutedText>
                                        </StatTile>
                                    ),
                                )}
                            </StatGrid>
                            <MutedText>
                                {t('pcdRetrain.dataset.unverified', {
                                    n: dataset.unverified,
                                })}
                                {' · '}
                                {dataset.threshold > 0
                                    ? t('pcdRetrain.dataset.threshold', {
                                          n: dataset.threshold,
                                      })
                                    : t('pcdRetrain.dataset.thresholdOff')}
                            </MutedText>
                            <Panel>
                                <MutedText>
                                    {t('pcdRetrain.import.help', {
                                        max: dataset.maxImportImages,
                                    })}
                                </MutedText>
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.75rem',
                                        flexWrap: 'wrap',
                                    }}
                                >
                                    <FilePicker>
                                        <Upload size={18} />
                                        {t('pcdRetrain.import.choose')}
                                        <input
                                            type="file"
                                            accept=".zip,application/zip"
                                            onChange={(e) =>
                                                setImportFile(
                                                    e.target.files?.[0] ?? null,
                                                )
                                            }
                                        />
                                    </FilePicker>
                                    <MutedText>
                                        {importFile
                                            ? importFile.name
                                            : t('pcdRetrain.import.noFile')}
                                    </MutedText>
                                    <PrimaryButton
                                        type="button"
                                        style={{ width: 'auto' }}
                                        disabled={!importFile || importing}
                                        onClick={() => {
                                            if (!importFile) return;
                                            router.post(
                                                '/admin/pcd-retrain/import',
                                                { dataset: importFile },
                                                {
                                                    forceFormData: true,
                                                    preserveScroll: true,
                                                    // The global top bar trickles ahead of the real
                                                    // upload and snaps back; show our own instead.
                                                    showProgress: false,
                                                    onStart: () => {
                                                        setUploadPercent(0);
                                                        setImporting(true);
                                                    },
                                                    onProgress: (event) =>
                                                        setUploadPercent(
                                                            Math.round(
                                                                event?.percentage ??
                                                                    0,
                                                            ),
                                                        ),
                                                    onFinish: () =>
                                                        setImporting(false),
                                                    onSuccess: () =>
                                                        setImportFile(null),
                                                },
                                            );
                                        }}
                                    >
                                        {importing
                                            ? t('pcdRetrain.import.uploading')
                                            : t('pcdRetrain.import.upload')}
                                    </PrimaryButton>
                                </div>
                                {importing && (
                                    <UploadProgress>
                                        <UploadTrack>
                                            <UploadFill
                                                style={{
                                                    width: `${uploadPercent}%`,
                                                }}
                                            />
                                        </UploadTrack>
                                        <MutedText>
                                            {uploadPercent < 100
                                                ? `${t('pcdRetrain.import.uploading')} ${uploadPercent}%`
                                                : t(
                                                      'pcdRetrain.import.processing',
                                                  )}
                                        </MutedText>
                                    </UploadProgress>
                                )}
                                {pageErrors?.dataset && (
                                    <FieldError>
                                        {pageErrors.dataset}
                                    </FieldError>
                                )}
                                {importReport && !importing && (
                                    <ReportBox>
                                        <strong>
                                            {t('pcdRetrain.import.result', {
                                                train: importReport.imported
                                                    .train,
                                                val: importReport.imported.val,
                                            })}
                                        </strong>
                                        {importReport.ignoredTest > 0 && (
                                            <MutedText>
                                                {t(
                                                    'pcdRetrain.import.testIgnored',
                                                    {
                                                        n: importReport.ignoredTest,
                                                    },
                                                )}
                                            </MutedText>
                                        )}
                                        {importReport.skipped.length > 0 && (
                                            <>
                                                <MutedText>
                                                    {t(
                                                        'pcdRetrain.import.skipped',
                                                        {
                                                            n: importReport
                                                                .skipped.length,
                                                        },
                                                    )}
                                                </MutedText>
                                                <ul>
                                                    {importReport.skipped
                                                        .slice(
                                                            0,
                                                            MAX_SKIPPED_SHOWN,
                                                        )
                                                        .map((s) => (
                                                            <li
                                                                key={`${s.split}/${s.file}`}
                                                            >
                                                                {`${s.split}/${s.file} — ${t(`pcdRetrain.import.reason.${s.reason}` as TranslationKey)}${s.detail ? ` (${s.detail})` : ''}`}
                                                            </li>
                                                        ))}
                                                </ul>
                                                {importReport.skipped.length >
                                                    MAX_SKIPPED_SHOWN && (
                                                    <MutedText>
                                                        {t(
                                                            'pcdRetrain.import.andMore',
                                                            {
                                                                n:
                                                                    importReport
                                                                        .skipped
                                                                        .length -
                                                                    MAX_SKIPPED_SHOWN,
                                                            },
                                                        )}
                                                    </MutedText>
                                                )}
                                            </>
                                        )}
                                    </ReportBox>
                                )}
                            </Panel>
                            <LiveStatusBanner
                                $tone={datasetReady ? 'success' : 'failed'}
                            >
                                {datasetReady
                                    ? t('pcdRetrain.dataset.ready')
                                    : t('pcdRetrain.dataset.notReady', {
                                          splits: missingSplits.join(', '),
                                      })}
                            </LiveStatusBanner>
                        </FieldGroup>

                        <FieldGroup>
                            <FormLabel>{t('pcdRetrain.epochs')}</FormLabel>
                            <Input
                                type="number"
                                min={1}
                                max={1000}
                                value={data.epochs}
                                onChange={(e) =>
                                    setData('epochs', Number(e.target.value))
                                }
                            />
                            <MutedText>{t('pcdRetrain.epochsHelp')}</MutedText>
                            {errors.epochs && (
                                <FieldError>{errors.epochs}</FieldError>
                            )}
                        </FieldGroup>

                        {!confirmingStart && (
                            <PrimaryButton
                                type="submit"
                                disabled={
                                    processing || hasActiveRun || !datasetReady
                                }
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
                                    ? t('pcdRetrain.alreadyRunning')
                                    : processing
                                      ? t('admin.starting')
                                      : t('pcdRetrain.startRetrain')}
                            </PrimaryButton>
                        )}

                        {confirmingStart && (
                            <ConfirmBanner>
                                {t('pcdRetrain.confirmText', {
                                    epochs: data.epochs,
                                })}
                                <ConfirmActions>
                                    <PrimaryButton
                                        type="button"
                                        disabled={processing}
                                        onClick={handleConfirmStart}
                                        style={{
                                            width: 'auto',
                                            padding: '0.85rem 1.75rem',
                                        }}
                                    >
                                        {processing
                                            ? t('admin.starting')
                                            : t('pcdRetrain.confirmStart')}
                                    </PrimaryButton>
                                    <SecondaryButton
                                        type="button"
                                        disabled={processing}
                                        onClick={() =>
                                            setConfirmingStart(false)
                                        }
                                    >
                                        {t('common.cancel')}
                                    </SecondaryButton>
                                </ConfirmActions>
                            </ConfirmBanner>
                        )}

                        {liveStatus && (
                            <LiveStatusBanner
                                $tone={
                                    liveStatus.status === 'completed' ||
                                    liveStatus.status === 'promoted'
                                        ? 'success'
                                        : liveStatus.status === 'failed'
                                          ? 'failed'
                                          : 'info'
                                }
                            >
                                {liveStatus.status === 'accepted' &&
                                    t('pcdRetrain.live.accepted')}
                                {liveStatus.status === 'running' &&
                                    t('pcdRetrain.live.running')}
                                {liveStatus.status === 'completed' &&
                                    t('pcdRetrain.live.completed')}
                                {liveStatus.status === 'failed' &&
                                    t('admin.failedWith', {
                                        message: liveStatus.errorMessage ?? '',
                                    })}
                            </LiveStatusBanner>
                        )}
                    </FormCard>

                    {pageErrors?.run && (
                        <LiveStatusBanner $tone="failed">
                            {pageErrors.run}
                        </LiveStatusBanner>
                    )}

                    {activeRun && (
                        <FormCard>
                            <FormLabel>
                                {t('pcdRetrain.progress.title')}
                            </FormLabel>
                            <StepRow>
                                {STEPS.map((step, i) => {
                                    const currentIdx = activeRun.step
                                        ? STEPS.indexOf(
                                              activeRun.step as (typeof STEPS)[number],
                                          )
                                        : -1;
                                    const state =
                                        i < currentIdx
                                            ? 'done'
                                            : i === currentIdx
                                              ? 'current'
                                              : 'todo';
                                    return (
                                        <StepChip key={step} $state={state}>
                                            {i + 1}.{' '}
                                            {t(
                                                `pcdRetrain.progress.steps.${step}` as TranslationKey,
                                            )}
                                        </StepChip>
                                    );
                                })}
                            </StepRow>
                            {activeRun.step === null ||
                            activeRun.step === 'queued' ? (
                                <MutedText>
                                    {t('pcdRetrain.progress.queued')}
                                </MutedText>
                            ) : null}
                            {activeRun.step === 'training' &&
                                activeRun.progress && (
                                    <FieldGroup>
                                        <MutedText>
                                            {t('pcdRetrain.progress.epoch', {
                                                epoch: activeRun.progress.epoch,
                                                total:
                                                    activeRun.progress
                                                        .total_epochs ??
                                                    activeRun.epochs,
                                            })}
                                        </MutedText>
                                        <ProgressTrack>
                                            <ProgressFill
                                                $pct={Math.min(
                                                    100,
                                                    (activeRun.progress.epoch /
                                                        (activeRun.progress
                                                            .total_epochs ??
                                                            activeRun.epochs)) *
                                                        100,
                                                )}
                                            />
                                        </ProgressTrack>
                                        <MutedText>
                                            {t('pcdRetrain.progress.metrics', {
                                                map50: fmt(
                                                    activeRun.progress.metrics
                                                        ?.map50,
                                                ),
                                                precision: fmt(
                                                    activeRun.progress.metrics
                                                        ?.precision,
                                                ),
                                                recall: fmt(
                                                    activeRun.progress.metrics
                                                        ?.recall,
                                                ),
                                                loss: fmt(
                                                    activeRun.progress.metrics
                                                        ?.box_loss,
                                                ),
                                            })}
                                        </MutedText>
                                    </FieldGroup>
                                )}
                        </FormCard>
                    )}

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
                            {t('pcdRetrain.recentRuns')}
                        </h3>
                        <TableContainer>
                            <RunsTable>
                                <thead>
                                    <tr>
                                        <th>{t('pcdRetrain.table.status')}</th>
                                        <th>{t('pcdRetrain.table.dataset')}</th>
                                        <th>{t('pcdRetrain.table.epochs')}</th>
                                        <th>
                                            {t('pcdRetrain.table.baseline')}
                                        </th>
                                        <th>
                                            {t('pcdRetrain.table.candidate')}
                                        </th>
                                        <th>{t('admin.table.by')}</th>
                                        <th>{t('admin.table.when')}</th>
                                        <th>{t('pcdRetrain.table.actions')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {runs.length === 0 && (
                                        <tr>
                                            <td colSpan={8}>
                                                <MutedText>
                                                    {t('pcdRetrain.noRuns')}
                                                </MutedText>
                                            </td>
                                        </tr>
                                    )}
                                    {runs.map((run) => (
                                        <React.Fragment key={run.id}>
                                            <tr>
                                                <td>
                                                    <StatusBadge
                                                        $inline
                                                        $tone={toneFor(
                                                            run.status,
                                                        )}
                                                    >
                                                        {translateStatus(
                                                            run.status,
                                                        )}
                                                    </StatusBadge>
                                                    {run.status === 'failed' &&
                                                        run.errorMessage && (
                                                            <div>
                                                                <FieldError>
                                                                    {
                                                                        run.errorMessage
                                                                    }
                                                                </FieldError>
                                                            </div>
                                                        )}
                                                    {run.stuck && (
                                                        <StuckNote>
                                                            {t(
                                                                `pcdRetrain.stuck.${run.stuck}` as TranslationKey,
                                                            )}
                                                        </StuckNote>
                                                    )}
                                                </td>
                                                <td>
                                                    {run.datasetExportSummary
                                                        ? t(
                                                              'pcdRetrain.datasetSplit',
                                                              {
                                                                  train: run
                                                                      .datasetExportSummary
                                                                      .train,
                                                                  val: run
                                                                      .datasetExportSummary
                                                                      .val,
                                                                  test: run
                                                                      .datasetExportSummary
                                                                      .test,
                                                              },
                                                          )
                                                        : '—'}
                                                </td>
                                                <td>{run.epochs}</td>
                                                <td>
                                                    <MetricsPair>
                                                        {formatMetrics(
                                                            run.baselineMetrics,
                                                            t,
                                                        )}
                                                    </MetricsPair>
                                                </td>
                                                <td>
                                                    <MetricsPair>
                                                        {formatMetrics(
                                                            run.candidateMetrics,
                                                            t,
                                                        )}
                                                    </MetricsPair>
                                                </td>
                                                <td>
                                                    {run.triggeredBy ?? '—'}
                                                </td>
                                                <td>{run.createdAt}</td>
                                                <td>
                                                    {run.status ===
                                                        'completed' && (
                                                        <div
                                                            style={{
                                                                display: 'flex',
                                                                gap: '0.5rem',
                                                            }}
                                                        >
                                                            <SmallButton
                                                                onClick={() =>
                                                                    handlePromote(
                                                                        run.id,
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'pcdRetrain.promote',
                                                                )}
                                                            </SmallButton>
                                                            <SmallButton
                                                                onClick={() =>
                                                                    handleDiscard(
                                                                        run.id,
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'pcdRetrain.discard',
                                                                )}
                                                            </SmallButton>
                                                        </div>
                                                    )}
                                                    <div
                                                        style={{
                                                            display: 'flex',
                                                            gap: '0.5rem',
                                                            flexWrap: 'wrap',
                                                        }}
                                                    >
                                                        {(run.status ===
                                                            'accepted' ||
                                                            run.status ===
                                                                'running') && (
                                                            <SmallButton
                                                                onClick={() =>
                                                                    handleSync(
                                                                        run.id,
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'pcdRetrain.sync',
                                                                )}
                                                            </SmallButton>
                                                        )}
                                                        {ACTIVE_STATUSES.includes(
                                                            run.status,
                                                        ) && (
                                                            <SmallButton
                                                                onClick={() =>
                                                                    handleCancel(
                                                                        run.id,
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'pcdRetrain.cancel',
                                                                )}
                                                            </SmallButton>
                                                        )}
                                                        {run.status ===
                                                            'failed' && (
                                                            <SmallButton
                                                                onClick={() =>
                                                                    handleRetry(
                                                                        run.id,
                                                                    )
                                                                }
                                                            >
                                                                {t(
                                                                    'pcdRetrain.retry',
                                                                )}
                                                            </SmallButton>
                                                        )}
                                                        {run.hasImages && (
                                                            <SmallButton
                                                                onClick={() =>
                                                                    void toggleImages(
                                                                        run.id,
                                                                    )
                                                                }
                                                            >
                                                                {expandedRunId ===
                                                                run.id
                                                                    ? t(
                                                                          'pcdRetrain.images.hide',
                                                                      )
                                                                    : t(
                                                                          'pcdRetrain.images.show',
                                                                      )}
                                                            </SmallButton>
                                                        )}
                                                    </div>
                                                    {run.status ===
                                                        'promoted' && (
                                                        <MutedText>
                                                            {t(
                                                                'pcdRetrain.promotedBy',
                                                                {
                                                                    name:
                                                                        run.promotedBy ??
                                                                        '—',
                                                                },
                                                            )}
                                                        </MutedText>
                                                    )}
                                                </td>
                                            </tr>
                                            {expandedRunId === run.id && (
                                                <tr>
                                                    <td colSpan={8}>
                                                        {runImages[run.id] ===
                                                            'loading' ||
                                                        runImages[run.id] ===
                                                            undefined ? (
                                                            <MutedText>
                                                                {t(
                                                                    'pcdRetrain.images.loading',
                                                                )}
                                                            </MutedText>
                                                        ) : (
                                                              runImages[
                                                                  run.id
                                                              ] as RunImage[]
                                                          ).length === 0 ? (
                                                            <MutedText>
                                                                {t(
                                                                    'pcdRetrain.images.none',
                                                                )}
                                                            </MutedText>
                                                        ) : (
                                                            <FieldGroup>
                                                                {(
                                                                    [
                                                                        'train',
                                                                        'val',
                                                                        'test',
                                                                    ] as const
                                                                ).map(
                                                                    (split) => {
                                                                        const items =
                                                                            (
                                                                                runImages[
                                                                                    run
                                                                                        .id
                                                                                ] as RunImage[]
                                                                            ).filter(
                                                                                (
                                                                                    img,
                                                                                ) =>
                                                                                    img.split ===
                                                                                    split,
                                                                            );
                                                                        return (
                                                                            <MutedText
                                                                                key={
                                                                                    split
                                                                                }
                                                                            >
                                                                                <strong>
                                                                                    {
                                                                                        split
                                                                                    }{' '}
                                                                                    (
                                                                                    {
                                                                                        items.length
                                                                                    }

                                                                                    )
                                                                                </strong>
                                                                                {
                                                                                    ': '
                                                                                }
                                                                                {items
                                                                                    .map(
                                                                                        (
                                                                                            img,
                                                                                        ) =>
                                                                                            img.filename,
                                                                                    )
                                                                                    .join(
                                                                                        ', ',
                                                                                    ) ||
                                                                                    '—'}
                                                                            </MutedText>
                                                                        );
                                                                    },
                                                                )}
                                                                <Link href="/manual-annotation">
                                                                    {t(
                                                                        'pcdRetrain.dataset.openAnnotation',
                                                                    )}
                                                                </Link>
                                                            </FieldGroup>
                                                        )}
                                                    </td>
                                                </tr>
                                            )}
                                        </React.Fragment>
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
