import { RefreshCw, Signal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { useServiceStatus } from '@/hooks/use-service-status';
import { useTranslation } from '@/lib/i18n';
import { SERVICE_ICONS } from '@/lib/serviceStatus';
import type { ServiceKey, ServiceStatusValue } from '@/lib/serviceStatus';
import { typography } from '@/styles/shared';

type Tone = 'success' | 'warning' | 'error' | 'neutral';

const TONE_COLORS: Record<Tone, string> = {
    success: '#22c55e',
    warning: '#f59e0b',
    error: '#ef4444',
    neutral: '#9ca3af',
};

const Wrapper = styled.div`
    position: relative;
    flex-shrink: 0;
`;

const Trigger = styled.button<{ $tone: Tone }>`
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.45rem 0.85rem;
    border-radius: 999px;
    border: 1px solid ${(props) => props.theme.background};
    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    transition: border-color 0.2s;

    &:hover {
        border-color: ${(props) => TONE_COLORS[props.$tone]};
    }

    svg {
        width: 1rem;
        height: 1rem;
        color: ${(props) => TONE_COLORS[props.$tone]};
    }
`;

const Panel = styled.div`
    position: absolute;
    top: calc(100% + 0.5rem);
    right: 0;
    width: 17rem;
    max-width: calc(100vw - 2rem);
    padding: 0.4rem;
    background: ${(props) => props.theme.cardBg};
    border: 1px solid ${(props) => props.theme.background};
    border-radius: 1rem;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
    z-index: 50;
`;

const PanelHeader = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.35rem 0.6rem;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(props) => props.theme.text};
`;

const RefreshBtn = styled.button<{ $spinning: boolean }>`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.6rem;
    height: 1.6rem;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: ${(props) => props.theme.text};
    cursor: pointer;

    &:hover:not(:disabled) {
        background: ${(props) => props.theme.background};
    }

    &:disabled {
        opacity: 0.6;
        cursor: default;
    }

    svg {
        width: 0.9rem;
        height: 0.9rem;
        animation: ${(props) =>
            props.$spinning
                ? 'service-badge-spin 0.8s linear infinite'
                : 'none'};
    }

    @keyframes service-badge-spin {
        to {
            transform: rotate(360deg);
        }
    }
`;

const Row = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.45rem 0.6rem;
    border-radius: 0.6rem;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${(props) => props.theme.text};

    &:hover {
        background: ${(props) => props.theme.background};
    }

    > svg {
        width: 1rem;
        height: 1rem;
        flex-shrink: 0;
        color: ${(props) => props.theme.accent};
    }

    > span:first-of-type {
        flex: 1;
    }
`;

const StateLabel = styled.span<{ $tone: Tone }>`
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-weight: 700;
    color: ${(props) => TONE_COLORS[props.$tone]};

    &::before {
        content: '';
        width: 0.5rem;
        height: 0.5rem;
        border-radius: 50%;
        background: currentColor;
    }
`;

interface ServiceStatusBadgeProps {
    /** Services relevant to the page this badge sits on. */
    services: ServiceKey[];
}

/**
 * Signal-icon button that expands into a list of the services a page depends on,
 * each with its live up/down state. Drop it on any page with the keys that matter.
 */
export function ServiceStatusBadge({ services }: ServiceStatusBadgeProps) {
    const { t } = useTranslation();
    const {
        services: statuses,
        loading,
        checked,
        refresh,
    } = useServiceStatus(true);
    const [open, setOpen] = useState(false);
    const wrapperRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (e: MouseEvent) => {
            if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', onPointerDown);
        return () => document.removeEventListener('mousedown', onPointerDown);
    }, [open]);

    const rows = services.map((key) => {
        const status: ServiceStatusValue | 'checking' = checked
            ? (statuses.find((s) => s.key === key)?.status ?? 'offline')
            : 'checking';
        const tone: Tone =
            status === 'online'
                ? 'success'
                : status === 'offline'
                  ? 'error'
                  : status === 'unconfigured' || status === 'degraded'
                    ? 'warning'
                    : 'neutral';
        return { key, status, tone };
    });

    const online = rows.filter((r) => r.status === 'online').length;
    const overall: Tone = !checked
        ? 'neutral'
        : online === rows.length
          ? 'success'
          : online === 0
            ? 'error'
            : 'warning';
    const summary = checked
        ? t('dashboard.serviceStatus.summary', { online, total: rows.length })
        : t('dashboard.serviceStatus.pending');

    return (
        <Wrapper ref={wrapperRef}>
            <Trigger
                type="button"
                $tone={overall}
                aria-expanded={open}
                aria-label={t('dashboard.serviceStatus.title')}
                onClick={() => setOpen((v) => !v)}
            >
                <Signal />
                {checked ? `${online}/${rows.length}` : '…'}
            </Trigger>

            {open && (
                <Panel>
                    <PanelHeader>
                        <span>{summary}</span>
                        <RefreshBtn
                            type="button"
                            onClick={refresh}
                            disabled={loading}
                            $spinning={loading}
                            aria-label={t('dashboard.serviceStatus.refresh')}
                        >
                            <RefreshCw />
                        </RefreshBtn>
                    </PanelHeader>
                    {rows.map(({ key, status, tone }) => {
                        const Icon = SERVICE_ICONS[key];
                        return (
                            <Row key={key}>
                                <Icon />
                                <span>
                                    {t(
                                        `dashboard.serviceStatus.services.${key}`,
                                    )}
                                </span>
                                <StateLabel $tone={tone}>
                                    {t(
                                        `dashboard.serviceStatus.status.${status}`,
                                    )}
                                </StateLabel>
                            </Row>
                        );
                    })}
                </Panel>
            )}
        </Wrapper>
    );
}
