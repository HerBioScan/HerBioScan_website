import React, { useState, useEffect } from 'react';
import styled from 'styled-components';
import {
    Home,
    Search,
    Leaf,
    FileText,
    MapPinned,
    Archive,
    History,
    BarChart2,
    ChevronLeft,
    ChevronRight,
    LogOut,
} from 'lucide-react';
import { usePage, Link } from '@inertiajs/react';

interface CollapsibleProps {
    $isCollapsed: boolean;
}

const SidebarContainer = styled.aside<CollapsibleProps>`
    width: ${(props) => (props.$isCollapsed ? '5rem' : '16rem')};
    height: 100vh;
    /* Dynamic Background */
    background: ${(props) => props.theme.sidebar};
    position: sticky;
    top: 0;
    left: 0;
    display: flex;
    flex-direction: column;
    padding: 1rem 0.75rem;
    box-sizing: border-box;
    transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    border-right: 1px solid ${(props) => props.theme.background};
`;

const Brand = styled.div<CollapsibleProps>`
    padding: 1.5rem 1rem;
    display: flex;
    align-items: center;
    justify-content: ${(props) =>
        props.$isCollapsed ? 'center' : 'flex-start'};
    gap: 0.75rem;
    position: relative;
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
    width: 2.45rem;
    height: 2.45rem;
    box-sizing: border-box;

    svg {
        height: 1.25rem;
        width: 1.25rem;
        color: white;
    }
`;

const MiniToggle = styled.button<CollapsibleProps>`
    position: absolute;
    /* When collapsed, it centers on the bottom right corner of the logo box */
    bottom: -4px;
    right: -4px;

    width: 1.25rem;
    height: 1.25rem;
    border-radius: 50%;
    background: ${(props) => props.theme.background};
    border: 1px solid rgba(0, 0, 0, 0.1);
    color: ${(props) => props.theme.text};
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.15);
    transition: all 0.2s ease-in-out;
    z-index: 2;
    padding: 0;

    &:hover {
        background: ${(props) => props.theme.accent};
        color: white;
        transform: scale(1.15);
    }

    svg {
        width: 0.75rem;
        height: 0.75rem;
    }
`;

const BrandText = styled.div<CollapsibleProps>`
    display: flex;
    flex-direction: column;
    line-height: 1.2;
    white-space: nowrap;
    opacity: ${(props) => (props.$isCollapsed ? 0 : 1)};
    max-width: ${(props) => (props.$isCollapsed ? '0px' : '200px')};
    overflow: hidden;
    transition:
        opacity 0.2s ease-in-out,
        max-width 0.2s ease-in-out;

    span:first-child {
        color: ${(props) => props.theme.accent};
        font-weight: 800;
        font-size: 1.1rem;
        letter-spacing: 0.02em;
    }
    span:last-child {
        font-size: 0.75rem;
        color: ${(props) => props.theme.text};
        opacity: 0.6;
        font-weight: 600;
        letter-spacing: 0.1em;
        text-transform: uppercase;
    }
`;

const CollapseButton = styled.button<CollapsibleProps>`
    background: ${(props) => props.theme.background};
    border: 1px solid rgba(0, 0, 0, 0.1);
    color: ${(props) => props.theme.text};
    border-radius: 50%;
    width: 1.75rem;
    height: 1.75rem;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    position: absolute;
    right: -0.875rem;
    top: 4.5rem;
    transform: translateY(-50%);
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.12); /* Slightly deeper shadow since it's bigger */
    transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
    z-index: 10;

    &:hover {
        border-color: ${(props) => props.theme.accent};
        color: ${(props) => props.theme.accent};
    }
`;

const Nav = styled.nav`
    flex: 1;
    margin-top: 2rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
`;

const NavSection = styled.p<CollapsibleProps>`
    font-size: 0.75rem;
    font-weight: 800;
    color: ${(props) => props.theme.text};
    opacity: ${(props) => (props.$isCollapsed ? 0 : 0.5)};
    padding: 0 1rem;
    margin-bottom: 0.5rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    white-space: nowrap;
    transition: opacity 0.2s;
`;

const NavLink = styled(Link)<CollapsibleProps>`
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: ${(props) => (props.$isCollapsed ? '0.8rem' : '0.8rem 1.2rem')};
    border-radius: 12px;
    font-weight: 600;
    font-size: 0.9rem;
    text-decoration: none;
    color: ${(props) => props.theme.text};
    opacity: 0.8;
    transition: all 0.2s ease-in-out;
    white-space: nowrap;
    justify-content: ${(props) =>
        props.$isCollapsed ? 'center' : 'flex-start'};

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
    opacity: ${(props) => (props.$isCollapsed ? 0 : 1)};
    display: ${(props) => (props.$isCollapsed ? 'none' : 'inline')};
    transition: opacity 0.2s;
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
    font-size: 0.85rem;
    transition: all 0.2s;

    &:hover {
        border-color: ${(props) => props.theme.accent};
    }
`;

const AccountBox = styled(Link)<CollapsibleProps>`
    padding: ${(props) => (props.$isCollapsed ? '0.6rem' : '0.75rem')};
    display: flex;
    align-items: center;
    gap: 0.75rem;
    border-radius: 1.25rem;
    background: ${(props) => props.theme.background};
    cursor: pointer;
    margin-top: auto;
    margin-bottom: 1rem;
    text-decoration: none;
    justify-content: ${(props) =>
        props.$isCollapsed ? 'center' : 'flex-start'};
`;

const Avatar = styled.div`
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 50%;
    background: ${(props) => props.theme.accent};
    color: white;
    font-weight: bold;
    font-size: 0.85rem;
    display: flex;
    align-items: center;
    justify-content: center;
`;

const Info = styled.div<CollapsibleProps>`
    display: ${(props) => (props.$isCollapsed ? 'none' : 'flex')};
    flex-direction: column;
    line-height: 1.3;
    p:first-child {
        font-size: 0.85rem;
        font-weight: 800;
        color: ${(props) => props.theme.text};
        margin: 0;
    }
    p:last-child {
        font-size: 0.75rem;
        font-weight: 600;
        color: ${(props) => props.theme.text};
        margin: 0;
        text-transform: uppercase;
        opacity: 0.6;
    }
`;

const LogoutAction = styled.div<CollapsibleProps>`
    display: flex;
    /* 1. Forces the layout items (Icon and Text) to always center in the row */
    justify-content: center;
    align-items: center;
    gap: 0.75rem;
    background: none;
    border: none;
    padding: ${(props) => (props.$isCollapsed ? '0.8rem' : '0.5rem 1rem')};
    margin-bottom: 1rem;
    cursor: pointer;

    /* 2. Changed base text color to red (#ef4444) */
    color: #ef4444;
    font-size: 0.8125rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    /* 3. Changed default opacity to 0.8 so it looks crisp, but still reacts on hover */
    opacity: 0.8;
    white-space: nowrap;

    /* Smooth Transition */
    transition: all 0.2s ease-in-out;

    &:hover {
        opacity: 1;
        /* 4. Deepens the red slightly on hover */
        color: #dc2626;
        /* Removed the left-padding shifting to keep it perfectly centered */
    }

    svg {
        width: 1.1rem;
        height: 1.1rem;
        flex-shrink: 0;
    }
`;

export function AppSidebar() {
    const { url, props } = usePage();
    const [isDark, setIsDark] = useState(
        document.documentElement.classList.contains('dark'),
    );
    // const sharedProps = props as any;

    const user = props.auth?.user;
    const fullName =
        user?.name || sessionStorage.getItem('loggedUserName') || 'Guest';
    const email =
        user?.email ||
        sessionStorage.getItem('loggedUserEmail') ||
        'NOT LOGGED IN';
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

    const [isCollapsed, setIsCollapsed] = useState(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('sidebar_collapsed');
            return saved === 'true'; // If 'true' was stored, start as collapsed
        }
        return false;
    });

    const toggleCollapse = () => {
        setIsCollapsed((prev) => {
            const nextValue = !prev;
            localStorage.setItem('sidebar_collapsed', String(nextValue)); // Saves true/false to browser memory
            return nextValue;
        });
    };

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
        <SidebarContainer $isCollapsed={isCollapsed}>
            <Brand $isCollapsed={isCollapsed}>
                {/* Both the logo and mini-button live here now */}
                <BrandIconWrapper>
                    <BrandIcon>
                        <Leaf strokeWidth={2.5} />
                    </BrandIcon>

                    {/* Small, obvious interactive button */}
                    <MiniToggle
                        $isCollapsed={isCollapsed}
                        onClick={toggleCollapse}
                        title={
                            isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'
                        }
                    >
                        {isCollapsed ? <ChevronRight /> : <ChevronLeft />}
                    </MiniToggle>
                </BrandIconWrapper>

                <BrandText $isCollapsed={isCollapsed}>
                    <span>HERBASCAN</span>
                    <span>HERBARIUM PLANT</span>
                </BrandText>
            </Brand>

            <Nav>
                <NavSection $isCollapsed={isCollapsed}>Main Menu</NavSection>

                <NavLink
                    href="/"
                    className={
                        url === '/' || url === '/dashboard' ? 'active' : ''
                    }
                    $isCollapsed={isCollapsed}
                >
                    <Home size={18} />
                    <LinkText $isCollapsed={isCollapsed}>Home</LinkText>
                </NavLink>

                <NavLink
                    href="/map"
                    className={url === '/map' ? 'active' : ''}
                    $isCollapsed={isCollapsed}
                >
                    <MapPinned size={18} />
                    <LinkText $isCollapsed={isCollapsed}>Map</LinkText>
                </NavLink>

                <NavLink
                    href="/stats"
                    className={url === '/stats' ? 'active' : ''}
                    $isCollapsed={isCollapsed}
                >
                    <BarChart2 size={18} />
                    <LinkText $isCollapsed={isCollapsed}>Statistics</LinkText>
                </NavLink>

                <NavLink
                    href="/identification"
                    className={url === '/identification' ? 'active' : ''}
                    $isCollapsed={isCollapsed}
                >
                    <Search size={18} />
                    <LinkText $isCollapsed={isCollapsed}>
                        Identification
                    </LinkText>
                </NavLink>

                <NavLink
                    href="/history"
                    className={url === '/history' ? 'active' : ''}
                    $isCollapsed={isCollapsed}
                >
                    <History size={18} />
                    <LinkText $isCollapsed={isCollapsed}>History</LinkText>
                </NavLink>

                <NavLink
                    href="/digitalisation"
                    className={url === '/digitalisation' ? 'active' : ''}
                    $isCollapsed={isCollapsed}
                >
                    <FileText size={18} />
                    <LinkText $isCollapsed={isCollapsed}>Digitisation</LinkText>
                </NavLink>

                <NavLink
                    href="/job"
                    className={url === '/job' ? 'active' : ''}
                    $isCollapsed={isCollapsed}
                >
                    <Archive size={18} />
                    <LinkText $isCollapsed={isCollapsed}>Job</LinkText>
                </NavLink>

                {/* <NavLink href="/digitalisation1" className={url === '/digitalisation1' ? 'active' : ''}>
          <FileText size={18} /> Digitisation
        </NavLink> */}
            </Nav>

            {/* Theme Toggle Button */}
            {/* <ThemeToggleBtn onClick={toggleTheme}>
        {isDark ? <Sun size={16} /> : <Moon size={16} />}
        {isDark ? 'Light Mode' : 'Dark Mode'}
      </ThemeToggleBtn> */}

            <AccountBox
                href={fullName === 'Guest' ? '/register' : 'profile'}
                $isCollapsed={isCollapsed}
            >
                <Avatar>
                    {user?.profile_photo_url ? (
                        <img
                            src={user.profile_photo_url as string}
                            alt={fullName}
                            style={{
                                width: '100%',
                                height: '100%',
                                borderRadius: '50%',
                                objectFit: 'cover',
                            }}
                        />
                    ) : (
                        fullName.substring(0, 2).toUpperCase()
                    )}
                </Avatar>
                <Info $isCollapsed={isCollapsed}>
                    <p>{fullName}</p>
                    <p>{email}</p>
                </Info>
            </AccountBox>

            {fullName !== 'Guest' && (
                <Link
                    href="/logout"
                    method="post"
                    style={{
                        width: '100%',
                        border: 'none',
                        background: 'none',
                        padding: 0,
                    }}
                >
                    <LogoutAction $isCollapsed={isCollapsed}>
                        <LogOut />
                        <LinkText $isCollapsed={isCollapsed}> Logout</LinkText>
                    </LogoutAction>
                </Link>
            )}
        </SidebarContainer>
    );
}
