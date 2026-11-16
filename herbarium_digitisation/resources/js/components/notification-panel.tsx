import React from 'react';
import styled, { keyframes } from 'styled-components';
import { X, CheckCircle2, XCircle, RefreshCw, Loader2, Bell, UploadCloud, ScanLine } from 'lucide-react';
import { router } from '@inertiajs/react';
import { withFrom } from '@/lib/backNavigation';
import { useTranslation } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';
import { typography } from '@/styles/shared';
import type { AppNotification } from '@/types/notification';

/* ── Status config ──────────────────────────────────────────────── */

const STATUS_CONFIG = {
    submitted:  { Icon: UploadCloud,  color: '#1d4ed8', bg: '#dbeafe', labelKey: 'notifications.status.submitted' as TranslationKey },
    completed:  { Icon: CheckCircle2, color: '#166534', bg: '#dcfce7', labelKey: 'notifications.status.completed' as TranslationKey },
    failed:     { Icon: XCircle,      color: '#991b1b', bg: '#fee2e2', labelKey: 'notifications.status.failed' as TranslationKey },
    retrying:   { Icon: RefreshCw,    color: '#9a3412', bg: '#fff7ed', labelKey: 'notifications.status.retrying' as TranslationKey },
    processing: { Icon: Loader2,      color: '#1d4ed8', bg: '#dbeafe', labelKey: 'notifications.status.processing' as TranslationKey },
    pending:    { Icon: ScanLine,     color: '#1d4ed8', bg: '#dbeafe', labelKey: 'notifications.status.submitted' as TranslationKey },
} as const;

/* ── Helpers ────────────────────────────────────────────────────── */

function relativeTime(iso: string, t: ReturnType<typeof useTranslation>['t']): string {
    const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (diff < 60)    return t('notifications.time.justNow');
    if (diff < 3600)  return t('notifications.time.minutesAgo', { n: Math.floor(diff / 60) });
    if (diff < 86400) return t('notifications.time.hoursAgo', { n: Math.floor(diff / 3600) });
    return t('notifications.time.daysAgo', { n: Math.floor(diff / 86400) });
}

/* ── Styled components ──────────────────────────────────────────── */

/* Transparent click-away backdrop — only covers content, not the sidebar */
const Backdrop = styled.div<{ $isOpen: boolean }>`
    position: fixed;
    top: 0;
    left: var(--sidebar-width, 5rem);
    right: 0;
    bottom: 0;
    z-index: 1000;
    display: ${p => p.$isOpen ? 'block' : 'none'};
`;

const spin = keyframes`
    from { transform: rotate(0deg); }
    to   { transform: rotate(360deg); }
`;

/* Compact popover anchored to the right edge of the sidebar, near the bell */
const Popover = styled.div<{ $isOpen: boolean }>`
    position: fixed;
    /* sit just to the right of the sidebar with a small gap */
    left: calc(var(--sidebar-width, 5rem) + 0.5rem);
    /* align vertically near the bottom where the bell lives */
    bottom: 5.5rem;
    width: 340px;
    max-height: 440px;
    z-index: 1001;
    background: ${p => p.theme.cardBg};
    border-radius: 16px;
    box-shadow:
        0 4px 6px rgba(0, 0, 0, 0.07),
        0 12px 32px rgba(0, 0, 0, 0.16);
    border: 1px solid ${p => p.theme.background};
    display: flex;
    flex-direction: column;
    overflow: hidden;
    /* fade + slight upward pop */
    opacity: ${p => p.$isOpen ? 1 : 0};
    transform: ${p => p.$isOpen ? 'translateY(0) scale(1)' : 'translateY(8px) scale(0.97)'};
    pointer-events: ${p => p.$isOpen ? 'auto' : 'none'};
    transform-origin: bottom left;
    transition:
        opacity 0.18s ease,
        transform 0.18s cubic-bezier(0.4, 0, 0.2, 1),
        left 0.3s cubic-bezier(0.4, 0, 0.2, 1);
`;

const PopoverHeader = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.875rem 1rem 0.75rem;
    border-bottom: 1px solid ${p => p.theme.background};
    flex-shrink: 0;
`;

const PopoverTitle = styled.h2`
    flex: 1;
    margin: 0;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${p => p.theme.text};
    text-transform: uppercase;
    letter-spacing: 0.06em;
`;

const UnreadPill = styled.span`
    background: #dc2626;
    color: white;
    font-size: 0.6rem;
    font-weight: 800;
    min-width: 1rem;
    height: 1rem;
    border-radius: 0.5rem;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 0.25rem;
`;

const CloseBtn = styled.button`
    background: none;
    border: none;
    color: ${p => p.theme.text};
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.2rem;
    border-radius: 0.4rem;
    opacity: 0.5;
    transition: opacity 0.15s, background 0.15s;

    &:hover { opacity: 1; background: ${p => p.theme.background}; }
`;

const MarkReadBar = styled.div`
    display: flex;
    justify-content: flex-end;
    padding: 0.4rem 1rem;
    border-bottom: 1px solid ${p => p.theme.background};
    flex-shrink: 0;

    button {
        background: none;
        border: none;
        font-size: 0.75rem;
        font-weight: 700;
        color: ${p => p.theme.accent};
        cursor: pointer;
        padding: 0;

        &:hover { text-decoration: underline; }
    }
`;

const NotificationList = styled.div`
    flex: 1;
    overflow-y: auto;
    padding: 0.375rem 0;

    &::-webkit-scrollbar { width: 3px; }
    &::-webkit-scrollbar-thumb {
        background: ${p => p.theme.background};
        border-radius: 2px;
    }
`;

const EmptyState = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 2.5rem 1rem;
    color: ${p => p.theme.text};
    opacity: 0.35;
    font-size: ${typography.sizes.small};
    font-weight: 600;
`;

const Item = styled.button<{ $unread: boolean }>`
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    width: 100%;
    text-align: left;
    background: ${p => p.$unread ? p.theme.background + '90' : 'transparent'};
    border: none;
    border-left: 3px solid ${p => p.$unread ? p.theme.accent : 'transparent'};
    padding: 0.7rem 1rem 0.7rem 0.875rem;
    cursor: pointer;
    transition: background 0.12s;

    &:hover { background: ${p => p.theme.background}; }
`;

const IconWrap = styled.div<{ $bg: string; $color: string; $spin?: boolean }>`
    width: 1.75rem;
    height: 1.75rem;
    min-width: 1.75rem;
    border-radius: 50%;
    background: ${p => p.$bg};
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 0.1rem;

    svg {
        width: 0.875rem;
        height: 0.875rem;
        color: ${p => p.$color};
        animation: ${p => p.$spin ? spin : 'none'} 1.4s linear infinite;
    }
`;

const ItemBody = styled.div`
    flex: 1;
    min-width: 0;
`;

const ItemTitle = styled.p`
    margin: 0 0 0.15rem;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${p => p.theme.text};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
`;

const ItemMeta = styled.p`
    margin: 0;
    font-size: 0.7rem;
    font-weight: 600;
    color: ${p => p.theme.text};
    opacity: 0.5;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
`;

/* ── Sub-components ─────────────────────────────────────────────── */

function IdentificationNotificationItem({
    notification,
    onNavigate,
    onMarkRead,
}: {
    notification: Extract<AppNotification, { kind: 'IdentificationStatusChanged' }>;
    onNavigate: () => void;
    onMarkRead: (id: string) => void;
}) {
    const { t } = useTranslation();
    const { status, species, error_message, request_id } = notification.data;
    const attempt     = notification.data.attempt ?? 1;
    const maxAttempts = notification.data.max_attempts ?? 3;
    const phase       = notification.data.retrying_phase; // 'running' | 'failed' | undefined
    const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.processing;
    const { Icon, color, bg } = cfg;
    const isUnread = notification.read_at === null;
    // Spin only while an attempt is actively in progress
    const isSpin = status === 'processing' || (status === 'retrying' && phase === 'running');

    // ── Title ──────────────────────────────────────────────────────
    let title: string;
    if (status === 'submitted') {
        title = t('notifications.identification.submittedTitle');
    } else if (status === 'completed') {
        // species can be null if the ML model returned nothing — show a safe fallback
        title = species ?? t('notifications.identification.identifiedSuccessfully');
    } else if (status === 'failed') {
        title = attempt >= maxAttempts
            ? t('notifications.identification.failedAfterAttempts', {
                  max: maxAttempts,
                  plural: maxAttempts > 1 ? 's' : '',
              })
            : t('notifications.identification.failed');
    } else if (status === 'retrying') {
        title = phase === 'running'
            ? t('notifications.identification.retryingAttempt', { attempt, max: maxAttempts })
            : t('notifications.identification.attemptFailed', { attempt, max: maxAttempts });   // null/undefined phase → treat as failed
    } else {
        title = t('notifications.status.processing');
    }

    // ── Subtitle ───────────────────────────────────────────────────
    let subtitle: string;
    if (status === 'submitted') {
        subtitle = t('notifications.identification.queuedSubtitle', { id: request_id });
    } else if (status === 'completed') {
        subtitle = t('notifications.identification.identifiedSubtitle', { id: request_id });
    } else if (status === 'failed') {
        subtitle = error_message?.substring(0, 60) ?? t('notifications.identification.jobSubtitle', { id: request_id });
    } else if (status === 'retrying') {
        subtitle = phase === 'running'
            ? t('notifications.identification.attemptInProgress', { id: request_id, attempt })
            : attempt < maxAttempts
                ? t('notifications.identification.attemptQueued', { id: request_id, attempt: attempt + 1 })
                : t('notifications.identification.jobSubtitle', { id: request_id });
    } else {
        subtitle = t('notifications.identification.jobSubtitle', { id: request_id });
    }

    const handleClick = () => {
        onMarkRead(notification.id);
        onNavigate();
    };

    return (
        <Item $unread={isUnread} onClick={handleClick} title={t('notifications.identification.viewJobAriaLabel', { id: request_id })}>
            <IconWrap $bg={bg} $color={color} $spin={isSpin}>
                <Icon />
            </IconWrap>
            <ItemBody>
                <ItemTitle>{title}</ItemTitle>
                <ItemMeta>{subtitle}</ItemMeta>
                <ItemMeta>{relativeTime(notification.updated_at ?? notification.created_at, t)}</ItemMeta>
            </ItemBody>
        </Item>
    );
}

function DigitisationNotificationItem({
    notification,
    onNavigate,
    onMarkRead,
}: {
    notification: Extract<AppNotification, { kind: 'DigitisationStatusChanged' }>;
    onNavigate: () => void;
    onMarkRead: (id: string) => void;
}) {
    const { t } = useTranslation();
    const { status, job_name, error_message, job_id } = notification.data;
    const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
    const { Icon, color, bg } = cfg;
    const isUnread = notification.read_at === null;
    const label = job_name ?? t('notifications.digitisation.unnamedJob', { id: job_id.slice(0, 8) });

    let title: string;
    let subtitle: string;
    if (status === 'pending') {
        title = t('notifications.digitisation.submittedTitle');
        subtitle = t('notifications.digitisation.queuedSubtitle', { label });
    } else if (status === 'completed') {
        title = t('notifications.digitisation.completeTitle');
        subtitle = label;
    } else {
        title = t('notifications.digitisation.failedTitle');
        subtitle = error_message?.substring(0, 60) ?? label;
    }

    const handleClick = () => {
        onMarkRead(notification.id);
        onNavigate();
    };

    return (
        <Item $unread={isUnread} onClick={handleClick} title={t('notifications.digitisation.viewJobAriaLabel', { label })}>
            <IconWrap $bg={bg} $color={color}>
                <Icon />
            </IconWrap>
            <ItemBody>
                <ItemTitle>{title}</ItemTitle>
                <ItemMeta>{subtitle}</ItemMeta>
                <ItemMeta>{relativeTime(notification.updated_at ?? notification.created_at, t)}</ItemMeta>
            </ItemBody>
        </Item>
    );
}

/* ── Main popover ───────────────────────────────────────────────── */

interface NotificationPanelProps {
    isOpen: boolean;
    onClose: () => void;
    /** Called when the backdrop itself (a true click outside the panel) is
     * clicked, as opposed to the close button or a notification click.
     * Defaults to `onClose`. */
    onBackdropClick?: () => void;
    notifications: AppNotification[];
    unreadCount: number;
    onMarkAllRead: () => void;
    onMarkOneRead: (id: string) => void;
}

export function NotificationPanel({
    isOpen,
    onClose,
    onBackdropClick,
    notifications,
    unreadCount,
    onMarkAllRead,
    onMarkOneRead,
}: NotificationPanelProps) {
    const { t } = useTranslation();
    return (
        <>
            {/* Transparent backdrop — only covers the content area, not the sidebar */}
            <Backdrop $isOpen={isOpen} onClick={onBackdropClick ?? onClose} />

            <Popover $isOpen={isOpen} role="dialog" aria-label={t('notifications.heading')}>
                <PopoverHeader>
                    <PopoverTitle>{t('notifications.heading')}</PopoverTitle>
                    {unreadCount > 0 && (
                        <UnreadPill>{unreadCount > 99 ? '99+' : unreadCount}</UnreadPill>
                    )}
                    <CloseBtn onClick={onClose} aria-label={t('notifications.closeAriaLabel')}>
                        <X size={14} />
                    </CloseBtn>
                </PopoverHeader>

                {unreadCount > 0 && (
                    <MarkReadBar>
                        <button onClick={onMarkAllRead}>{t('notifications.markAllAsRead')}</button>
                    </MarkReadBar>
                )}

                <NotificationList>
                    {notifications.length === 0 ? (
                        <EmptyState>
                            <Bell size={28} />
                            <span>{t('notifications.empty')}</span>
                        </EmptyState>
                    ) : (
                        notifications.map(n =>
                            n.kind === 'DigitisationStatusChanged' ? (
                                <DigitisationNotificationItem
                                    key={n.id}
                                    notification={n}
                                    onMarkRead={onMarkOneRead}
                                    onNavigate={() => {
                                        router.visit('/job');
                                        onClose();
                                    }}
                                />
                            ) : (
                                <IdentificationNotificationItem
                                    key={n.id}
                                    notification={n}
                                    onMarkRead={onMarkOneRead}
                                    onNavigate={() => {
                                        router.visit(withFrom(`/identification/${n.data.request_id}`));
                                        onClose();
                                    }}
                                />
                            )
                        )
                    )}
                </NotificationList>
            </Popover>
        </>
    );
}
