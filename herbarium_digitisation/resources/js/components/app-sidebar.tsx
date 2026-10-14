import React, { useState, useEffect, useRef } from 'react';
import styled from 'styled-components';
import {
    Home,
    Microscope,
    Leaf,
    MapPinned,
    Archive,
    History,
    PieChart,
    Bell,
    // PanelLeftClose,
    // PanelLeftOpen,
    Trees,
    PenLine,
    Printer,
    Sprout,
    ChevronRight,
    RefreshCw,
    BarChart3,
    ScanLine,
    ToggleLeft,
    FolderInput,
    Cpu,
} from 'lucide-react';
import { usePage, Link } from '@inertiajs/react';
import { typography } from '@/styles/shared';
import { NotificationPanel } from '@/components/notification-panel';
import { useTranslation } from '@/lib/i18n';
import type {
    AppNotification,
    NotificationsResponse,
} from '@/types/notification';
import { resolveXsrfCookie } from '@/lib/csrf';
import { useServiceStatus } from '@/hooks/use-service-status';
import {
    rankServices,
    SERVICE_ICONS,
    statusToneFor,
} from '@/lib/serviceStatus';

interface CollapsibleProps {
    $isCollapsed: boolean;
}

interface AdminAwareProps {
    $isAdmin?: boolean;
}

// Layout never changes between collapsed/expanded (icons stay on a fixed rail and
// the sidebar simply clips its content while its width animates). Only the text
// opacity changes: it fades in after the width animation, fades out before it.
const revealTransition = (isCollapsed: boolean) =>
    isCollapsed ? 'opacity 0.12s ease-out' : 'opacity 0.12s ease-in 0.05s';

// Icons sit at the centre of the collapsed 5rem rail: (4rem - 1.1rem) / 2
const ICON_RAIL_PADDING = '1.45rem';

// Slot grows with the sidebar so the page content is pushed aside, not overlapped.
const SidebarSlot = styled.div<CollapsibleProps>`
    width: ${(props) => (props.$isCollapsed ? '5rem' : '15rem')};
    transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    height: 100vh;
    flex-shrink: 0;
    position: sticky;
    top: 0;
    left: 0;
    z-index: 1000;
`;

const SidebarContainer = styled.aside<CollapsibleProps & AdminAwareProps>`
    width: ${(props) => (props.$isCollapsed ? '5rem' : '15rem')};
    height: 100vh;
    /* Dynamic Background */
    background: ${(props) =>
        props.$isAdmin ? props.theme.sidebarAdmin : props.theme.sidebar};
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    flex-direction: column;
    padding: clamp(0.4rem, 2vh, 1rem) 0.5rem;
    box-sizing: border-box;
    overflow: visible;
    transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    border-right: 1px solid ${(props) => props.theme.background};
    z-index: 1000;
`;

const Brand = styled(Link)<CollapsibleProps>`
    padding: clamp(0.4rem, 2.5vh, 1.5rem) 0.75rem;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.75rem;
    width: 100%;
    box-sizing: border-box;
    overflow: hidden;
    position: relative;
    text-decoration: none;
    cursor: pointer;
`;

const BrandIconWrapper = styled.div`
    position: relative; /* Anchor for our small arrow badge */
    display: inline-flex;
`;

const BrandIcon = styled.div`
    background: ${(props) => props.theme.accent};
    padding: 0.6rem;
    border-radius: 0.75rem;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 2.5rem;
    height: 2.5rem;
    box-sizing: border-box;

    svg {
        height: 1.25rem;
        width: 1.25rem;
        color: white;
    }
`;

// const MiniToggle = styled.button<CollapsibleProps>`
//     position: absolute;
//     right: -1rem;
//     top: 4.5rem;
//
//     width: 2rem;
//     height: 2rem;
//     border-radius: 50%;
//     background: ${(props) => props.theme.sidebar};
//     border: 1px solid ${(props) => props.theme.background};
//     color: ${(props) => props.theme.text};
//     display: flex;
//     align-items: center;
//     justify-content: center;
//     cursor: pointer;
//     box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
//     transition: all 0.2s ease-in-out;
//     z-index: 20;
//     padding: 0;
//
//     &:hover {
//         background: ${(props) => props.theme.accent};
//         color: white;
//     }
//
//     svg {
//         width: 1rem;
//         height: 1rem;
//     }
// `;

const BrandText = styled.div<CollapsibleProps>`
    display: flex;
    flex-direction: column;
    line-height: 1.2;
    white-space: nowrap;
    opacity: ${(props) => (props.$isCollapsed ? 0 : 1)};
    transition: ${(props) => revealTransition(props.$isCollapsed)};

    span:first-child {
        color: ${(props) => props.theme.accent};
        font-weight: 800;
        font-size: ${typography.sizes.large};
        letter-spacing: 0.02em;
    }
`;

// const CollapseButton = styled.button<CollapsibleProps>`
//     background: ${(props) => props.theme.background};
//     border: 1px solid rgba(0, 0, 0, 0.1);
//     color: ${(props) => props.theme.text};
//     border-radius: 50%;
//     width: 1.75rem;
//     height: 1.75rem;
//     display: flex;
//     align-items: center;
//     justify-content: center;
//     cursor: pointer;
//     position: absolute;
//     right: -0.875rem;
//     top: 4.5rem;
//     transform: translateY(-50%);
//     box-shadow: 0 4px 8px rgba(0, 0, 0, 0.12); /* Slightly deeper shadow since it's bigger */
//     transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
//     z-index: 10;
//
//     &:hover {
//         border-color: ${(props) => props.theme.accent};
//         color: ${(props) => props.theme.accent};
//     }
// `;

const Nav = styled.nav`
    flex: 1;
    min-height: 0;
    margin-top: clamp(0.4rem, 2.5vh, 2rem);
    display: flex;
    flex-direction: column;
    gap: clamp(0.1rem, 0.6vh, 0.5rem);
`;

const NavSection = styled.p<CollapsibleProps>`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(props) => props.theme.text};
    opacity: ${(props) => (props.$isCollapsed ? 0 : 0.5)};
    padding: 0 1rem;
    margin-bottom: clamp(0.15rem, 0.6vh, 0.5rem);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    white-space: nowrap;
    transition: ${(props) => revealTransition(props.$isCollapsed)};
`;

const NavLink = styled(Link)<CollapsibleProps>`
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: clamp(0.3rem, 1.4vh, 0.8rem) 0.75rem clamp(0.3rem, 1.4vh, 0.8rem)
        ${ICON_RAIL_PADDING};
    justify-content: flex-start;
    overflow: hidden;
    border-radius: 12px;
    font-weight: 700;
    font-size: ${typography.sizes.medium};
    text-decoration: none;
    color: ${(props) => props.theme.text};
    opacity: 0.8;
    transition: all 0.2s ease-in-out;
    white-space: nowrap;

    &:hover {
        background: ${(props) => props.theme.background};
        color: ${(props) => props.theme.accent};
        opacity: 1;
        svg {
            color: ${(props) => props.theme.accent};
        }
    }

    &.active {
        background: ${(props) => props.theme.accent};
        color: white;
        opacity: 1;
        box-shadow: 0 4px 12px rgba(74, 103, 65, 0.2);
        svg {
            color: white;
        }

        &:hover {
            background: ${(props) => props.theme.accent};
            color: white;
        }
    }

    svg {
        width: 1.1rem;
        height: 1.1rem;
        color: inherit;
        flex-shrink: 0;
    }
`;

const LinkText = styled.span<CollapsibleProps>`
    flex: 0 1 auto;
    min-width: 0;
    text-align: left;
    opacity: ${(props) => (props.$isCollapsed ? 0 : 1)};
    white-space: nowrap;
    line-height: 1.25;
    transition: ${(props) => revealTransition(props.$isCollapsed)};
`;

const NavGroupWrapper = styled.div`
    position: relative;
`;

const GroupTrigger = styled.button<CollapsibleProps & { $active?: boolean }>`
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    padding: clamp(0.3rem, 1.4vh, 0.8rem) 0.75rem clamp(0.3rem, 1.4vh, 0.8rem)
        ${ICON_RAIL_PADDING};
    overflow: hidden;
    border-radius: 12px;
    border: none;
    background: ${(props) =>
        props.$active ? props.theme.accent : 'transparent'};
    font-weight: 700;
    font-size: ${typography.sizes.medium};
    color: ${(props) => (props.$active ? 'white' : props.theme.text)};
    opacity: ${(props) => (props.$active ? 1 : 0.8)};
    cursor: pointer;
    transition: all 0.2s ease-in-out;
    white-space: nowrap;
    justify-content: flex-start;
    box-shadow: ${(props) =>
        props.$active ? '0 4px 12px rgba(74, 103, 65, 0.2)' : 'none'};

    &:hover {
        background: ${(props) =>
            props.$active ? props.theme.accent : props.theme.background};
        color: ${(props) => (props.$active ? 'white' : props.theme.accent)};
        opacity: 1;
        svg {
            color: ${(props) => (props.$active ? 'white' : props.theme.accent)};
        }
    }

    svg {
        width: 1.1rem;
        height: 1.1rem;
        color: inherit;
        flex-shrink: 0;
    }

    /* Group labels wrap onto a second line instead of running under the
       chevron. The width is fixed (not state-dependent) so the row height is
       identical when collapsed and expanded - no layout shift on hover. */
    > span {
        flex: none;
        width: 7.8rem;
        white-space: normal;
        line-height: 1.15;
        text-align: left;
    }

    svg.chevron {
        margin-left: auto;
        opacity: ${(props) => (props.$isCollapsed ? 0 : 0.6)};
        transition: ${(props) => revealTransition(props.$isCollapsed)};
    }
`;

const SubMenu = styled.div<AdminAwareProps>`
    position: absolute;
    left: 100%;
    top: 0;
    margin-left: 0;
    min-width: 12rem;
    background: ${(props) =>
        props.$isAdmin ? props.theme.sidebarAdmin : props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.background};
    border-radius: 12px;
    padding: 0.4rem;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    z-index: 1200;

    a {
        padding-left: 0.75rem;
    }
`;

/* Dark Mode Toggle Styles */
const ThemeToggleBtn = styled.button`
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.8rem 1.2rem;
    margin-bottom: 1rem;
    border-radius: 12px;
    border: 1px solid ${(props) => props.theme.background};
    background: ${(props) => props.theme.background};
    color: ${(props) => props.theme.text};
    cursor: pointer;
    font-weight: 600;
    font-size: ${typography.sizes.small};
    transition: all 0.2s;

    &:hover {
        border-color: ${(props) => props.theme.accent};
    }
`;

const BellRow = styled.div`
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.25rem;
    width: 100%;
    margin-bottom: clamp(0.25rem, 1vh, 0.75rem);
`;

const BellButton = styled.button`
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    padding: clamp(0.3rem, 1.4vh, 0.8rem) 0;
    border-radius: 12px;
    border: none;
    background: transparent;
    color: ${(props) => props.theme.text};
    opacity: 0.8;
    cursor: pointer;
    transition: all 0.2s ease-in-out;

    &:hover {
        background: ${(props) => props.theme.background};
        color: ${(props) => props.theme.accent};
        opacity: 1;
    }

    svg {
        width: 1.1rem;
        height: 1.1rem;
        flex-shrink: 0;
    }
`;

const StatusPopover = styled.div<AdminAwareProps>`
    position: absolute;
    left: calc(100% + 0.75rem);
    bottom: 0;
    width: 18rem;
    max-height: 70vh;
    overflow-y: auto;
    background: ${(props) =>
        props.$isAdmin ? props.theme.sidebarAdmin : props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.background};
    border-radius: 12px;
    padding: 0.4rem;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
    z-index: 1200;
`;

const StatusHeader = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.4rem 0.6rem;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(props) => props.theme.text};
`;

const StatusRefreshBtn = styled.button<{ $spinning?: boolean }>`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.6rem;
    height: 1.6rem;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: ${(props) => props.theme.text};
    cursor: pointer;

    &:hover:not(:disabled) {
        background: ${(props) => props.theme.background};
        color: ${(props) => props.theme.accent};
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
                ? 'sidebar-status-spin 0.8s linear infinite'
                : 'none'};
    }

    @keyframes sidebar-status-spin {
        to {
            transform: rotate(360deg);
        }
    }
`;

const StatusRow = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.4rem 0.6rem;
    border-radius: 8px;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${(props) => props.theme.text};

    &:hover {
        background: ${(props) => props.theme.background};
    }

    svg {
        width: 1rem;
        height: 1rem;
        flex-shrink: 0;
        color: ${(props) => props.theme.accent};
    }

    span:first-of-type {
        flex: 1;
    }
`;

const StatusText = styled.span<{ $tone: 'success' | 'warning' | 'error' }>`
    font-weight: 700;
    color: ${(props) =>
        props.$tone === 'success'
            ? '#22c55e'
            : props.$tone === 'error'
              ? '#ef4444'
              : '#f59e0b'};
`;

const SERVICE_GREEN = '#22c55e';

// Pie chart: grey disc with a green slice covering the share of services online.
function ServicePie({
    online,
    total,
    checked,
}: {
    online: number;
    total: number;
    checked: boolean;
}) {
    const frac = checked && total > 0 ? online / total : 0;
    const angle = frac * 2 * Math.PI;
    const x = 10 + 9 * Math.sin(angle);
    const y = 10 - 9 * Math.cos(angle);
    return (
        <svg viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="10" cy="10" r="9" fill="currentColor" opacity="0.25" />
            {frac >= 1 ? (
                <circle cx="10" cy="10" r="9" fill={SERVICE_GREEN} />
            ) : (
                frac > 0 && (
                    <path
                        d={`M10 10 L10 1 A9 9 0 ${frac > 0.5 ? 1 : 0} 1 ${x} ${y} Z`}
                        fill={SERVICE_GREEN}
                    />
                )
            )}
        </svg>
    );
}

const BellUnreadDot = styled.span<AdminAwareProps>`
    position: absolute;
    top: calc(50% - 0.7rem);
    left: calc(50% + 0.3rem);
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: #dc2626;
    border: 1.5px solid
        ${(props) =>
            props.$isAdmin ? props.theme.sidebarAdmin : props.theme.sidebar};
`;

const AccountBox = styled(Link)<CollapsibleProps>`
    padding: clamp(0.3rem, 1.4vh, 0.75rem) 0.75rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    border-radius: 1.25rem;
    background: ${(props) => props.theme.background};
    cursor: pointer;
    margin-top: auto;
    margin-bottom: clamp(0.4rem, 1.5vh, 1rem);
    text-decoration: none;
    box-sizing: border-box;
    overflow: hidden;
    width: 100%;
    min-height: clamp(2.5rem, 6vh, 3.5rem);
    justify-content: flex-start;
`;

const Avatar = styled.div`
    width: 2.5rem;
    height: 2.5rem;
    min-width: 2.5rem;
    aspect-ratio: 1 / 1;
    border-radius: 50%;
    background: ${(props) => props.theme.accent};
    color: white;
    font-weight: bold;
    font-size: ${typography.sizes.small};
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    overflow: hidden;

    img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
        aspect-ratio: 1 / 1;
    }
`;

const Info = styled.div<CollapsibleProps>`
    display: flex;
    flex-direction: column;
    line-height: 1.3;
    opacity: ${(props) => (props.$isCollapsed ? 0 : 1)};
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    transition: ${(props) => revealTransition(props.$isCollapsed)};
    p:first-child {
        font-size: ${typography.sizes.medium};
        font-weight: 700;
        color: ${(props) => props.theme.text};
        margin: 0;
    }
    p:last-child {
        font-size: ${typography.sizes.small};
        font-weight: 600;
        color: ${(props) => props.theme.text};
        margin: 0;
        text-transform: lowercase;
        opacity: 0.6;
    }
`;

export function AppSidebar() {
    const { url, props } = usePage();
    const { t } = useTranslation();
    const [isDark, setIsDark] = useState(
        document.documentElement.classList.contains('dark'),
    );
    // const sharedProps = props as any;

    const user = props.auth?.user;
    const isAdmin = user?.role === 'admin';
    const homeHref = isAdmin ? '/admin/admin_dashboard' : '/';
    const homeLabel = isAdmin ? t('nav.dashboard') : t('nav.home');
    const isGuest = !user?.name && !sessionStorage.getItem('loggedUserName');
    const fullName =
        user?.name ||
        sessionStorage.getItem('loggedUserName') ||
        t('common.guest');
    const email =
        user?.email ||
        sessionStorage.getItem('loggedUserEmail') ||
        t('common.notLoggedIn');
    // const fullName = sessionStorage.getItem("loggedUserName") || "Admin";
    // const email = sessionStorage.getItem("loggedUserEmail") || "ADMIN123@GMAIL.COM";
    // const [user, setUser] = useState<{name: string, email: string} | null>(null);

    // // 2. Load user data on mount
    // useEffect(() => {
    //   const savedUser = localStorage.getItem("auth_user");
    //   if (savedUser) {
    //     setUser(JSON.parse(savedUser));
    //   }
    // }, []);

    const [isHovered, setIsHovered] = useState(false);
    const isVisuallyCollapsed = !isHovered;

    const [openGroupId, setOpenGroupId] = useState<string | null>(null);
    const closeGroupTimeout = useRef<ReturnType<typeof setTimeout> | null>(
        null,
    );

    const openGroup = (id: string) => {
        if (closeGroupTimeout.current) {
            clearTimeout(closeGroupTimeout.current);
            closeGroupTimeout.current = null;
        }
        setOpenGroupId(id);
    };

    const scheduleCloseGroup = () => {
        closeGroupTimeout.current = setTimeout(() => {
            setOpenGroupId(null);
        }, 150);
    };

    useEffect(() => {
        return () => {
            if (closeGroupTimeout.current) {
                clearTimeout(closeGroupTimeout.current);
            }
        };
    }, []);

    const navGroups = [
        {
            id: 'identification',
            label: t('nav.identificationGroup'),
            icon: Microscope,
            items: [
                {
                    href: '/identification',
                    label: t('nav.identification'),
                    icon: Microscope,
                },
                { href: '/history', label: t('nav.history'), icon: History },
            ],
        },
        {
            id: 'digitisation',
            label: t('nav.digitisationGroup'),
            icon: ScanLine,
            items: [
                {
                    href: '/digitisation',
                    label: t('nav.digitisation'),
                    icon: ScanLine,
                },
                { href: '/job', label: t('nav.job'), icon: Archive },
                {
                    href: '/manual-annotation',
                    label: t('nav.manualAnnotation'),
                    icon: PenLine,
                },
                { href: '/labels', label: t('nav.labels'), icon: Printer },
            ],
        },
        {
            id: 'analytics',
            label: t('nav.analyticsGroup'),
            icon: BarChart3,
            items: [
                { href: '/map', label: t('nav.map'), icon: MapPinned },
                {
                    href: '/species-distribution',
                    label: t('nav.speciesDistribution'),
                    icon: Trees,
                },
            ],
        },
    ];

    const adminLinks = [
        {
            href: '/admin/pipeline-settings',
            label: t('admin.pipelineSettings'),
            icon: ToggleLeft,
        },
        {
            href: '/admin/wfo-import',
            label: t('admin.wfoSpeciesData'),
            icon: FolderInput,
        },
        {
            href: '/admin/pcd-retrain',
            label: t('admin.pcdRetraining'),
            icon: Cpu,
        },
    ];

    // Service status (pie chart button)
    const {
        services: serviceStatuses,
        loading: statusLoading,
        checked: statusChecked,
        refresh: refreshServiceStatus,
    } = useServiceStatus(true);
    const [isStatusOpen, setIsStatusOpen] = useState(false);
    const onlineCount = serviceStatuses.filter(
        (s) => s.status === 'online',
    ).length;
    const rankedServices = rankServices(serviceStatuses, statusChecked);

    // Notifications
    const [notifications, setNotifications] = useState<AppNotification[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [isPanelOpen, setIsPanelOpen] = useState(false);

    // Observer pattern: subscribe to the user's private Reverb channel once per
    // login session. Depends on user?.user_id (a stable numeric primitive) so it
    // does NOT re-run on every Inertia page navigation (which creates a new user
    // object reference each time, unlike the primitive ID which stays the same).
    useEffect(() => {
        const userId = user?.user_id;
        if (!userId) return;

        // One-time REST fetch to populate the panel on first load.
        // All subsequent updates arrive via WebSocket push below.
        fetch('/api/user/notifications')
            .then((res) => (res.ok ? res.json() : null))
            .then((data: NotificationsResponse | null) => {
                if (!data) return;
                setNotifications(data.notifications || []);
                setUnreadCount(data.unread_count || 0);
            })
            .catch(console.error);

        if (!window.Echo) return;

        window.Echo.private(`notifications.user.${userId}`).listen(
            '.NotificationUpdated',
            (data: NotificationsResponse) => {
                setNotifications(data.notifications || []);
                setUnreadCount(data.unread_count || 0);
            },
        );

        return () => {
            window.Echo?.leave(`notifications.user.${userId}`);
        };
    }, [user?.user_id]);

    const handleMarkOneRead = async (id: string) => {
        const notification = notifications.find((n) => n.id === id);
        if (!notification || notification.read_at !== null) return; // already read

        // Optimistic update
        setUnreadCount((c) => Math.max(0, c - 1));
        setNotifications((prev) =>
            prev.map((n) =>
                n.id === id ? { ...n, read_at: new Date().toISOString() } : n,
            ),
        );

        try {
            await fetch(`/api/user/notifications/${id}/mark-read`, {
                method: 'POST',
                headers: { 'X-XSRF-TOKEN': resolveXsrfCookie() },
                credentials: 'include',
            });
        } catch (err) {
            console.error('Failed to mark notification as read:', err);
        }
    };

    const handleMarkAllRead = async () => {
        setUnreadCount(0);
        setNotifications((prev) =>
            prev.map((n) => ({
                ...n,
                read_at: n.read_at ?? new Date().toISOString(),
            })),
        );
        try {
            await fetch('/api/user/notifications/mark-read', {
                method: 'POST',
                headers: { 'X-XSRF-TOKEN': resolveXsrfCookie() },
                credentials: 'include',
            });
        } catch (err) {
            console.error('Failed to mark notifications as read:', err);
        }
    };

    // Previous click-to-pin collapse implementation, replaced by hover-only
    // expand/collapse behaviour above:
    // const [isCollapsed, setIsCollapsed] = useState(() => {
    //     if (typeof window !== 'undefined') {
    //         const saved = localStorage.getItem('sidebar_collapsed');
    //         return saved === 'true'; // If 'true' was stored, start as collapsed
    //     }
    //     return false;
    // });
    // const [isHoverPreview, setIsHoverPreview] = useState(false);
    // const isVisuallyCollapsed = isCollapsed && !isHoverPreview;
    //
    // const toggleCollapse = () => {
    //     setIsCollapsed((prev) => {
    //         const nextValue = !prev;
    //         localStorage.setItem('sidebar_collapsed', String(nextValue)); // Saves true/false to browser memory
    //         return nextValue;
    //     });
    // };

    const toggleTheme = () => {
        const html = document.documentElement;
        if (html.classList.contains('dark')) {
            html.classList.remove('dark');
            localStorage.setItem('appearance', 'light');
            setIsDark(false);
        } else {
            html.classList.add('dark');
            localStorage.setItem('appearance', 'dark');
            setIsDark(true);
        }
    };

    return (
        <SidebarSlot $isCollapsed={isVisuallyCollapsed}>
            <SidebarContainer
                $isCollapsed={isVisuallyCollapsed}
                $isAdmin={isAdmin}
                onMouseEnter={() => setIsHovered(true)}
                onMouseLeave={() => setIsHovered(false)}
                style={
                    {
                        '--sidebar-width': isVisuallyCollapsed
                            ? '5rem'
                            : '15rem',
                    } as React.CSSProperties
                }
            >
                {/* <MiniToggle
                $isCollapsed={isCollapsed}
                onClick={toggleCollapse}
                title={
                    isCollapsed
                        ? 'Keep sidebar expanded'
                        : 'Collapse sidebar'
                }
                aria-label={
                    isCollapsed
                        ? 'Keep sidebar expanded'
                        : 'Collapse sidebar'
                }
            >
                {isCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </MiniToggle> */}

                <Brand
                    href={homeHref}
                    title={homeLabel}
                    $isCollapsed={isVisuallyCollapsed}
                >
                    <BrandIconWrapper>
                        <BrandIcon>
                            <Leaf strokeWidth={2.5} />
                        </BrandIcon>
                    </BrandIconWrapper>

                    <BrandText $isCollapsed={isVisuallyCollapsed}>
                        <span>HERBASCAN</span>
                    </BrandText>
                </Brand>

                <Nav>
                    <NavSection $isCollapsed={isVisuallyCollapsed}>
                        {t('nav.mainMenu')}
                    </NavSection>

                    <NavLink
                        href={homeHref}
                        title={homeLabel}
                        className={url === homeHref ? 'active' : ''}
                        $isCollapsed={isVisuallyCollapsed}
                    >
                        <Home size={18} />
                        <LinkText $isCollapsed={isVisuallyCollapsed}>
                            {homeLabel}
                        </LinkText>
                    </NavLink>

                    {isAdmin &&
                        adminLinks.map((item) => {
                            const ItemIcon = item.icon;
                            return (
                                <NavLink
                                    key={item.href}
                                    href={item.href}
                                    title={item.label}
                                    className={
                                        url === item.href ||
                                        url.startsWith(`${item.href}/`)
                                            ? 'active'
                                            : ''
                                    }
                                    $isCollapsed={isVisuallyCollapsed}
                                >
                                    <ItemIcon size={18} />
                                    <LinkText
                                        $isCollapsed={isVisuallyCollapsed}
                                    >
                                        {item.label}
                                    </LinkText>
                                </NavLink>
                            );
                        })}

                    {!isAdmin && (
                        <>
                            <NavLink
                                href="/species"
                                title={t('nav.species')}
                                className={
                                    url === '/species' ||
                                    url.startsWith('/species/')
                                        ? 'active'
                                        : ''
                                }
                                $isCollapsed={isVisuallyCollapsed}
                            >
                                <Sprout size={18} />
                                <LinkText $isCollapsed={isVisuallyCollapsed}>
                                    {t('nav.species')}
                                </LinkText>
                            </NavLink>

                            {navGroups.map((group) => {
                                const GroupIcon = group.icon;
                                const isGroupActive = group.items.some(
                                    (item) =>
                                        url === item.href ||
                                        url.startsWith(`${item.href}/`),
                                );

                                return (
                                    <NavGroupWrapper
                                        key={group.id}
                                        onMouseEnter={() => openGroup(group.id)}
                                        onMouseLeave={scheduleCloseGroup}
                                    >
                                        <GroupTrigger
                                            type="button"
                                            title={group.label}
                                            $isCollapsed={isVisuallyCollapsed}
                                            $active={isGroupActive}
                                        >
                                            <GroupIcon size={18} />
                                            <LinkText
                                                $isCollapsed={
                                                    isVisuallyCollapsed
                                                }
                                            >
                                                {group.label}
                                            </LinkText>
                                            <ChevronRight
                                                size={14}
                                                className="chevron"
                                            />
                                        </GroupTrigger>

                                        {openGroupId === group.id && (
                                            <SubMenu $isAdmin={isAdmin}>
                                                {group.items.map((item) => {
                                                    const ItemIcon = item.icon;
                                                    return (
                                                        <NavLink
                                                            key={item.href}
                                                            href={item.href}
                                                            title={item.label}
                                                            className={
                                                                url ===
                                                                    item.href ||
                                                                url.startsWith(
                                                                    `${item.href}/`,
                                                                )
                                                                    ? 'active'
                                                                    : ''
                                                            }
                                                            $isCollapsed={false}
                                                        >
                                                            <ItemIcon
                                                                size={18}
                                                            />
                                                            <LinkText
                                                                $isCollapsed={
                                                                    false
                                                                }
                                                            >
                                                                {item.label}
                                                            </LinkText>
                                                        </NavLink>
                                                    );
                                                })}
                                            </SubMenu>
                                        )}
                                    </NavGroupWrapper>
                                );
                            })}

                            <NavLink
                                href="/stats"
                                title={t('nav.statistics')}
                                className={url === '/stats' ? 'active' : ''}
                                $isCollapsed={isVisuallyCollapsed}
                            >
                                <PieChart size={18} />
                                <LinkText $isCollapsed={isVisuallyCollapsed}>
                                    {t('nav.statistics')}
                                </LinkText>
                            </NavLink>
                        </>
                    )}
                </Nav>

                {/* Theme Toggle Button */}
                {/* <ThemeToggleBtn onClick={toggleTheme}>
        {isDark ? <Sun size={16} /> : <Moon size={16} />}
        {isDark ? 'Light Mode' : 'Dark Mode'}
      </ThemeToggleBtn> */}

                <BellRow>
                    {user && (
                        <BellButton
                            type="button"
                            title={t('nav.notifications')}
                            aria-label={t('nav.notifications')}
                            onClick={() => setIsPanelOpen((prev) => !prev)}
                        >
                            <Bell size={18} />
                            {unreadCount > 0 && (
                                <BellUnreadDot $isAdmin={isAdmin} />
                            )}
                        </BellButton>
                    )}
                    <BellButton
                        type="button"
                        title={
                            statusChecked
                                ? t('dashboard.serviceStatus.summary', {
                                      online: onlineCount,
                                      total: serviceStatuses.length,
                                  })
                                : t('dashboard.serviceStatus.pending')
                        }
                        aria-expanded={isStatusOpen}
                        onClick={() => setIsStatusOpen((v) => !v)}
                        style={user ? undefined : { gridColumn: '1 / -1' }}
                    >
                        <ServicePie
                            online={onlineCount}
                            total={serviceStatuses.length}
                            checked={statusChecked}
                        />
                    </BellButton>

                    {isStatusOpen && (
                        <StatusPopover $isAdmin={isAdmin}>
                            <StatusHeader>
                                <span>
                                    {statusChecked
                                        ? t('dashboard.serviceStatus.summary', {
                                              online: onlineCount,
                                              total: serviceStatuses.length,
                                          })
                                        : t('dashboard.serviceStatus.pending')}
                                </span>
                                <StatusRefreshBtn
                                    type="button"
                                    onClick={refreshServiceStatus}
                                    disabled={statusLoading}
                                    $spinning={statusLoading}
                                    aria-label={t(
                                        'dashboard.serviceStatus.refresh',
                                    )}
                                >
                                    <RefreshCw />
                                </StatusRefreshBtn>
                            </StatusHeader>
                            {rankedServices.map(({ key, status }) => {
                                const Icon = SERVICE_ICONS[key];
                                return (
                                    <StatusRow key={key}>
                                        <Icon />
                                        <span>
                                            {t(
                                                `dashboard.serviceStatus.services.${key}`,
                                            )}
                                        </span>
                                        <StatusText
                                            $tone={
                                                status === 'checking'
                                                    ? 'warning'
                                                    : (statusToneFor(status) as
                                                          | 'success'
                                                          | 'warning'
                                                          | 'error')
                                            }
                                        >
                                            {t(
                                                `dashboard.serviceStatus.status.${status}`,
                                            )}
                                        </StatusText>
                                    </StatusRow>
                                );
                            })}
                        </StatusPopover>
                    )}
                </BellRow>

                <NotificationPanel
                    isOpen={isPanelOpen}
                    onClose={() => setIsPanelOpen(false)}
                    notifications={notifications}
                    unreadCount={unreadCount}
                    onMarkAllRead={handleMarkAllRead}
                    onMarkOneRead={handleMarkOneRead}
                />

                <AccountBox
                    href={isGuest ? '/register' : '/profile'}
                    title={isGuest ? t('nav.register') : t('nav.profile')}
                    $isCollapsed={isVisuallyCollapsed}
                >
                    <Avatar>
                        {user?.profile_photo_url ? (
                            <img
                                src={user.profile_photo_url as string}
                                alt={fullName}
                            />
                        ) : (
                            fullName.substring(0, 2).toUpperCase()
                        )}
                    </Avatar>
                    <Info $isCollapsed={isVisuallyCollapsed}>
                        <p>{fullName}</p>
                        <p>{email}</p>
                    </Info>
                </AccountBox>
            </SidebarContainer>
        </SidebarSlot>
    );
}
