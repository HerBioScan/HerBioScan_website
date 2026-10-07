import React, { useEffect, useState } from 'react';
import { useForm, Link, router, usePage } from '@inertiajs/react';
import styled from 'styled-components';
import { ArrowLeft, DatabaseZap, FolderInput } from 'lucide-react';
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

const StatsRow = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 1rem;
`;

const StatCard = styled(Card)`
    padding: 1.25rem 1.5rem;
    display: flex;
    flex-direction: column;

    span {
        font-size: ${typography.sizes.small};
        color: #64748b;
        font-weight: 600;
    }
    h4 {
        font-size: ${typography.sizes.large};
        margin: 0.4rem 0 0 0;
        color: ${(props) => props.theme.accent};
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
    width: 100%;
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

type Run = {
    id: number;
    sourceDirectory: string;
    genus: string;
    status: string;
    nameCount: number | null;
    taxonCount: number | null;
    synonymCount: number | null;
    errorMessage: string | null;
    initiatedBy: string | null;
    createdAt: string | null;
};

type Props = {
    currentCounts: { names: number; taxa: number; synonyms: number };
    runs: Run[];
};

function toneFor(status: string): 'ready' | 'processing' | 'failed' {
    if (status === 'completed') return 'ready';
    if (status === 'failed') return 'failed';
    return 'processing';
}

export default function WfoImport({ currentCounts, runs }: Props) {
    const { t } = useTranslation();

    const translateStatus = (status: string): string => {
        const key = `wfoImport.status.${status}`;
        const text = t(key as TranslationKey);
        return text === key ? status : text;
    };

    const userId = (usePage().props as any).auth?.user?.user_id as number | undefined;

    const { data, setData, post, processing, errors } = useForm({
        source_directory: '',
    });

    const [liveStatus, setLiveStatus] = useState<{
        status: string;
        errorMessage: string | null;
        nameCount: number | null;
        taxonCount: number | null;
        synonymCount: number | null;
    } | null>(null);

    const [confirmingImport, setConfirmingImport] = useState(false);

    useEffect(() => {
        if (!window.Echo || !userId) return;
        const channel = window.Echo.private(`wfo-import.admin.${userId}`);
        channel.listen('.WfoImportStatusUpdated', (event: any) => {
            setLiveStatus({
                status: event.status,
                errorMessage: event.error_message,
                nameCount: event.name_count,
                taxonCount: event.taxon_count,
                synonymCount: event.synonym_count,
            });

            // Once the import reaches a terminal state, pull fresh counts and
            // the updated runs list from the server so the page reflects the
            // new data without the admin having to manually refresh.
            if (event.status === 'completed' || event.status === 'failed') {
                router.reload({ only: ['currentCounts', 'runs'] });
            }
        });
        return () => {
            window.Echo?.leave(`wfo-import.admin.${userId}`);
        };
    }, [userId]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        setConfirmingImport(true);
    };

    const handleConfirmImport = () => {
        setConfirmingImport(false);
        setLiveStatus(null);
        post('/admin/wfo-import', { preserveScroll: true });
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
                        <PageTitle>{t('admin.wfoSpeciesData')}</PageTitle>
                        <MutedText>{t('wfoImport.subtitle')}</MutedText>
                    </div>

                    <StatsRow>
                        <StatCard>
                            <span>{t('wfoImport.names')}</span>
                            <h4>{currentCounts.names}</h4>
                        </StatCard>
                        <StatCard>
                            <span>{t('wfoImport.taxa')}</span>
                            <h4>{currentCounts.taxa}</h4>
                        </StatCard>
                        <StatCard>
                            <span>{t('wfoImport.synonyms')}</span>
                            <h4>{currentCounts.synonyms}</h4>
                        </StatCard>
                    </StatsRow>

                    <FormCard as="form" onSubmit={handleSubmit}>
                        <FieldGroup>
                            <FormLabel>{t('wfoImport.folderLabel')}</FormLabel>
                            <Input
                                value={data.source_directory}
                                onChange={(e) =>
                                    setData('source_directory', e.target.value)
                                }
                                placeholder={t('wfoImport.folderPlaceholder')}
                            />
                            <MutedText>{t('wfoImport.folderHelp')}</MutedText>
                            {errors.source_directory && (
                                <FieldError>{errors.source_directory}</FieldError>
                            )}
                        </FieldGroup>

                        {!confirmingImport && (
                            <PrimaryButton
                                type="submit"
                                disabled={processing}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.5rem',
                                    width: 'auto',
                                    padding: '0.85rem 1.75rem',
                                }}
                            >
                                <FolderInput size={18} />
                                {processing ? t('admin.starting') : t('wfoImport.filterImport')}
                            </PrimaryButton>
                        )}

                        {confirmingImport && (
                            <ConfirmBanner>
                                {t('wfoImport.confirmText', {
                                    names: currentCounts.names,
                                    taxa: currentCounts.taxa,
                                    synonyms: currentCounts.synonyms,
                                })}
                                <ConfirmActions>
                                    <PrimaryButton
                                        type="button"
                                        disabled={processing}
                                        onClick={handleConfirmImport}
                                        style={{
                                            width: 'auto',
                                            padding: '0.85rem 1.75rem',
                                        }}
                                    >
                                        {processing
                                            ? t('admin.starting')
                                            : t('wfoImport.confirmImport')}
                                    </PrimaryButton>
                                    <SecondaryButton
                                        type="button"
                                        disabled={processing}
                                        onClick={() =>
                                            setConfirmingImport(false)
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
                                    liveStatus.status === 'completed'
                                        ? 'success'
                                        : liveStatus.status === 'failed'
                                          ? 'failed'
                                          : 'info'
                                }
                            >
                                {liveStatus.status === 'filtering' &&
                                    t('wfoImport.live.filtering')}
                                {liveStatus.status === 'importing' &&
                                    t('wfoImport.live.importing')}
                                {liveStatus.status === 'completed' &&
                                    t('wfoImport.live.completed', {
                                        names: liveStatus.nameCount ?? 0,
                                        taxa: liveStatus.taxonCount ?? 0,
                                        synonyms: liveStatus.synonymCount ?? 0,
                                    })}
                                {liveStatus.status === 'failed' &&
                                    t('admin.failedWith', { message: liveStatus.errorMessage ?? '' })}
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
                            <DatabaseZap size={18} />
                            {t('wfoImport.recentRuns')}
                        </h3>
                        <TableContainer>
                            <RunsTable>
                                <thead>
                                    <tr>
                                        <th>{t('wfoImport.table.source')}</th>
                                        <th>{t('wfoImport.table.status')}</th>
                                        <th>{t('wfoImport.table.counts')}</th>
                                        <th>{t('admin.table.by')}</th>
                                        <th>{t('admin.table.when')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {runs.length === 0 && (
                                        <tr>
                                            <td colSpan={5}>
                                                <MutedText>{t('wfoImport.noRuns')}</MutedText>
                                            </td>
                                        </tr>
                                    )}
                                    {runs.map((run) => (
                                        <tr key={run.id}>
                                            <td>{run.sourceDirectory}</td>
                                            <td>
                                                <StatusBadge
                                                    $inline
                                                    $tone={toneFor(run.status)}
                                                >
                                                    {translateStatus(run.status)}
                                                </StatusBadge>
                                                {run.status === 'failed' &&
                                                    run.errorMessage && (
                                                        <div>
                                                            <FieldError>
                                                                {run.errorMessage}
                                                            </FieldError>
                                                        </div>
                                                    )}
                                            </td>
                                            <td>
                                                {run.nameCount !== null
                                                    ? t('wfoImport.counts', {
                                                          names: run.nameCount,
                                                          taxa: run.taxonCount ?? 0,
                                                          synonyms: run.synonymCount ?? 0,
                                                      })
                                                    : '—'}
                                            </td>
                                            <td>{run.initiatedBy ?? '—'}</td>
                                            <td>{run.createdAt}</td>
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
