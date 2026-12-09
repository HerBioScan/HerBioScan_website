import React, { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import styled from 'styled-components';
import {
    Home,
    Microscope,
    Map as MapIcon,
    MapPinned,
    ListChecks,
    ScanSearch,
    FileScan,
    FilePenLine,
    Trees,
    Database,
    History,
    ChartNoAxesCombined,
    Bell,
    // PanelLeftClose,
    // PanelLeftOpen,
    Printer,
    Sprout,
    ChevronRight,
    ScanLine,
    ToggleLeft,
    Sun,
    Moon,
    Languages,
} from 'lucide-react';
import { usePage, Link } from '@inertiajs/react';
import AppLogoIcon from '@/components/app-logo-icon';
import { typography } from '@/styles/shared';
import { NotificationPanel } from '@/components/notification-panel';
import { useTranslation } from '@/lib/i18n';
import {
    connectNotifications,
    disconnectNotifications,
    getNotificationSnapshot,
    markAllNotificationsRead,
    markNotificationRead,
    subscribeNotifications,
} from '@/lib/notificationStore';
import { useAppearance } from '@/hooks/use-appearance';
import { LOCALE_LABELS, useChangeLocale } from '@/components/language-switcher';
import { SUPPORTED_LOCALES } from '@/hooks/use-locale';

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

// Every top-level row has the same height so one- and two-line labels line up.
const ROW_HEIGHT = 'clamp(3.2rem, 7vh, 4rem)';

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
    gap: clamp(0.25rem, 1vh, 0.75rem);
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
    height: ${ROW_HEIGHT};
    padding: 0 0.75rem 0 ${ICON_RAIL_PADDING};
    box-sizing: border-box;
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
    height: ${ROW_HEIGHT};
    padding: 0 0.75rem 0 ${ICON_RAIL_PADDING};
    box-sizing: border-box;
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

// Language switcher sits above the bell/theme row. Clipped so the full toggle
// doesn't poke out of the rail while the sidebar width is still animating.
const LanguageRow = styled.div`
    display: flex;
    justify-content: center;
    width: 100%;
    overflow: hidden;
    margin-bottom: clamp(0.25rem, 1vh, 0.5rem);
`;

// Collapsed rail is too narrow for the full toggle; the sidebar expands on
// hover anyway, so this is only an indicator of the current language.
const LanguageIndicator = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15rem;
    padding: 0.3rem 0;
    color: ${(props) => props.theme.text};
    opacity: 0.8;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    white-space: nowrap;

    svg {
        width: 1.1rem;
        height: 1.1rem;
    }
`;

// Expanded: full-width tabs styled like the bell/theme buttons, with the
// active language filled in the accent colour like an active nav link.
const LanguageTabs = styled.div`
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.25rem;
    width: 100%;
`;

const LanguageTab = styled.button<{ $active: boolean }>`
    min-width: 0;
    padding: clamp(0.3rem, 1.4vh, 0.6rem) 0;
    border-radius: 12px;
    border: none;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    background: ${(props) =>
        props.$active ? props.theme.accent : 'transparent'};
    color: ${(props) => (props.$active ? 'white' : props.theme.text)};
    opacity: ${(props) => (props.$active ? 1 : 0.8)};
    box-shadow: ${(props) =>
        props.$active ? '0 4px 12px rgba(74, 103, 65, 0.2)' : 'none'};
    transition: all 0.2s ease-in-out;

    &:hover {
        background: ${(props) =>
            props.$active ? props.theme.accent : props.theme.background};
        color: ${(props) => (props.$active ? 'white' : props.theme.accent)};
        opacity: 1;
    }
`;

// Collapsed: bell on top, theme toggle below. Expanded: side by side.
const BellRow = styled.div<CollapsibleProps>`
    position: relative;
    display: grid;
    grid-template-columns: ${(props) =>
        props.$isCollapsed ? '1fr' : '1fr 1fr'};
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
    // Active-link checks below compare against the path only, so a page
    // with query params (e.g. /species?page=2) still highlights correctly.
    const path = url.split('?')[0];
    const { t } = useTranslation();
    const { resolvedAppearance, updateAppearance } = useAppearance();
    const isDark = resolvedAppearance === 'dark';
    const { locale, changeLocale } = useChangeLocale();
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
    const sidebarRef = useRef<HTMLElement>(null);
    const bellRowRef = useRef<HTMLDivElement>(null);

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
                    icon: ScanSearch,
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
                    icon: FileScan,
                    // The processing/results page is a separate route from the upload page.
                    alsoActiveOn: ['/digitisation1'],
                },
                { href: '/job', label: t('nav.job'), icon: ListChecks },
                {
                    href: '/manual-annotation',
                    label: t('nav.manualAnnotation'),
                    icon: FilePenLine,
                },
                { href: '/labels', label: t('nav.labels'), icon: Printer },
            ],
        },
        {
            id: 'maps',
            label: t('nav.mapsGroup'),
            icon: MapIcon,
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

    // Shared so the groups can render on either side of the Species Catalogue
    // link, matching the system workflow order (Digitise -> Catalogue ->
    // Identify -> Explore/Stats), without duplicating this JSX.
    const renderGroup = (group: (typeof navGroups)[number]) => {
        const GroupIcon = group.icon;
        const isItemActive = (item: { href: string; alsoActiveOn?: string[] }) =>
            [item.href, ...(item.alsoActiveOn ?? [])].some(
                (href) => path === href || path.startsWith(`${href}/`),
            );
        const isGroupActive = group.items.some(isItemActive);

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
                    <LinkText $isCollapsed={isVisuallyCollapsed}>
                        {group.label}
                    </LinkText>
                    <ChevronRight size={14} className="chevron" />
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
                                    className={isItemActive(item) ? 'active' : ''}
                                    $isCollapsed={false}
                                >
                                    <ItemIcon size={18} />
                                    <LinkText $isCollapsed={false}>
                                        {item.label}
                                    </LinkText>
                                </NavLink>
                            );
                        })}
                    </SubMenu>
                )}
            </NavGroupWrapper>
        );
    };

    const adminLinks = [
        {
            href: '/admin/pipeline-settings',
            label: t('admin.pipelineSettings'),
            icon: ToggleLeft,
        },
        {
            href: '/admin/wfo-import',
            label: t('admin.wfoSpeciesData'),
            icon: Database,
        },
    ];

    // Notifications
    // State lives in a module-level store (see lib/notificationStore.ts) because
    // this component remounts on every Inertia navigation; the store keeps one
    // Reverb subscription for the session instead of refetching per page.
    const { notifications, unreadCount } = useSyncExternalStore(
        subscribeNotifications,
        getNotificationSnapshot,
    );
    const [isPanelOpen, setIsPanelOpen] = useState(false);

    // A click anywhere outside the bell buttons and the notification panel closes
    // the panel; a click outside the sidebar also collapses it.
    useEffect(() => {
        if (!isPanelOpen) return;
        const onPointerDown = (e: MouseEvent) => {
            const target = e.target as Node;
            if (bellRowRef.current?.contains(target)) return;
            if ((target as Element).closest?.('[role="dialog"]')) return;
            setIsPanelOpen(false);
            if (!sidebarRef.current?.contains(target)) setIsHovered(false);
        };
        document.addEventListener('mousedown', onPointerDown);
        return () => document.removeEventListener('mousedown', onPointerDown);
    }, [isPanelOpen]);

    useEffect(() => {
        const userId = user?.user_id;
        if (userId) connectNotifications(userId);
        else disconnectNotifications();
    }, [user?.user_id]);

    const handleMarkOneRead = markNotificationRead;
    const handleMarkAllRead = markAllNotificationsRead;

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

    return (
        <SidebarSlot $isCollapsed={isVisuallyCollapsed}>
            <SidebarContainer
                ref={sidebarRef}
                $isCollapsed={isVisuallyCollapsed}
                $isAdmin={isAdmin}
                onMouseEnter={() => setIsHovered(true)}
                onMouseLeave={() => {
                    // While a popover is open, only an outside click should
                    // collapse the sidebar -- not simply moving the mouse
                    // off it, which would otherwise strand the popover.
                    if (!isPanelOpen) setIsHovered(false);
                }}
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
                            <AppLogoIcon />
                        </BrandIcon>
                    </BrandIconWrapper>

                    <BrandText $isCollapsed={isVisuallyCollapsed}>
                        <span>HERBIOSCAN</span>
                    </BrandText>
                </Brand>

                <Nav>
                    <NavSection $isCollapsed={isVisuallyCollapsed}>
                        {t('nav.mainMenu')}
                    </NavSection>

                    <NavLink
                        href={homeHref}
                        title={homeLabel}
                        className={path === homeHref ? 'active' : ''}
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
                                        path === item.href ||
                                        path.startsWith(`${item.href}/`)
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
                            {/* Pipeline order from the homepage flowchart:
                                Digitise -> Catalogue -> Identify -> Maps -> Data Analytics. */}
                            {renderGroup(navGroups.find((g) => g.id === 'digitisation')!)}

                            <NavLink
                                href="/species"
                                title={t('nav.species')}
                                className={
                                    path === '/species' ||
                                    path.startsWith('/species/')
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

                            {renderGroup(navGroups.find((g) => g.id === 'identification')!)}
                            {renderGroup(navGroups.find((g) => g.id === 'maps')!)}

                            <NavLink
                                href="/stats"
                                title={t('nav.statistics')}
                                className={path === '/stats' ? 'active' : ''}
                                $isCollapsed={isVisuallyCollapsed}
                            >
                                <ChartNoAxesCombined size={18} />
                                <LinkText $isCollapsed={isVisuallyCollapsed}>
                                    {t('nav.statistics')}
                                </LinkText>
                            </NavLink>
                        </>
                    )}
                </Nav>

                <LanguageRow>
                    {isVisuallyCollapsed ? (
                        <LanguageIndicator title={t('nav.language')}>
                            <Languages size={18} />
                            <span>{LOCALE_LABELS[locale]}</span>
                        </LanguageIndicator>
                    ) : (
                        <LanguageTabs
                            role="group"
                            aria-label={t('nav.language')}
                        >
                            {SUPPORTED_LOCALES.map((code) => (
                                <LanguageTab
                                    key={code}
                                    type="button"
                                    $active={locale === code}
                                    aria-pressed={locale === code}
                                    onClick={() => changeLocale(code)}
                                >
                                    {LOCALE_LABELS[code]}
                                </LanguageTab>
                            ))}
                        </LanguageTabs>
                    )}
                </LanguageRow>

                <BellRow ref={bellRowRef} $isCollapsed={isVisuallyCollapsed}>
                    {user && (
                        <BellButton
                            type="button"
                            title={t('nav.notifications')}
                            aria-label={t('nav.notifications')}
                            onClick={() => {
                                setIsPanelOpen((prev) => !prev);
                            }}
                        >
                            <Bell size={18} />
                            {unreadCount > 0 && (
                                <BellUnreadDot $isAdmin={isAdmin} />
                            )}
                        </BellButton>
                    )}
                    <BellButton
                        type="button"
                        title={isDark ? t('nav.lightMode') : t('nav.darkMode')}
                        aria-label={
                            isDark ? t('nav.lightMode') : t('nav.darkMode')
                        }
                        onClick={() =>
                            updateAppearance(isDark ? 'light' : 'dark')
                        }
                        style={user ? undefined : { gridColumn: '1 / -1' }}
                    >
                        {isDark ? <Sun size={18} /> : <Moon size={18} />}
                    </BellButton>
                </BellRow>

                <NotificationPanel
                    isOpen={isPanelOpen}
                    onClose={() => setIsPanelOpen(false)}
                    onBackdropClick={() => {
                        setIsPanelOpen(false);
                        setIsHovered(false);
                    }}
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
