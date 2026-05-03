import React, { useState, useEffect } from "react";
import styled from "styled-components";
import { Home, Search, FileText, Moon, Sun, MapPinned, Archive, History } from "lucide-react";
import { usePage, Link } from "@inertiajs/react";

const SidebarContainer = styled.aside`
  width: 16rem;
  height: 100vh;
  /* Dynamic Background */
  background: ${props => props.theme.sidebar};
  position: fixed;
  display: flex;
  flex-direction: column;
  padding: 1rem;
  box-sizing: border-box;
  transition: all 0.3s ease-in-out;
  border-right: 1px solid ${props => props.theme.background};
`;

const Brand = styled.div`
  padding: 1.5rem 1rem;
  display: flex;
  align-items: center;
  gap: 0.75rem;
`;

const BrandIcon = styled.div`
  background: ${props => props.theme.accent};
  padding: 0.6rem;
  border-radius: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  svg { height: 1.25rem; width: 1.25rem; color: white; }
`;

const BrandText = styled.div`
  display: flex;
  flex-direction: column;
  line-height: 1.2;
  span:first-child { 
    color: ${props => props.theme.accent}; 
    font-weight: 800; 
    font-size: 1.1rem; 
    letter-spacing: 0.02em; 
  }
  span:last-child { 
    font-size: 9px; 
    color: ${props => props.theme.text}; 
    opacity: 0.6;
    font-weight: 600; 
    letter-spacing: 0.1em; 
    text-transform: uppercase; 
  }
`;

const Nav = styled.nav`
  flex: 1;
  margin-top: 2rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`;

const NavSection = styled.p`
  font-size: 10px;
  font-weight: 800;
  color: ${props => props.theme.text};
  opacity: 0.5;
  padding: 0 1rem;
  margin-bottom: 0.5rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

const NavLink = styled(Link)`
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.8rem 1.2rem;
  border-radius: 12px;
  font-weight: 600;
  font-size: 0.9rem;
  text-decoration: none;
  color: ${props => props.theme.text};
  opacity: 0.8;
  transition: all 0.2s ease-in-out;

  &:hover {
    background: ${props => props.theme.background};
    color: ${props => props.theme.accent};
    opacity: 1;
    svg { color: ${props => props.theme.accent}; }
  }

  &.active {
    background: ${props => props.theme.accent};
    color: white;
    opacity: 1;
    box-shadow: 0 4px 12px rgba(74, 103, 65, 0.2);
    svg { color: white; }
    
    &:hover {
        background: ${props => props.theme.accent};
        color: white;
    }
  }

  svg { width: 1.1rem; height: 1.1rem; color: inherit; }
`;

/* Dark Mode Toggle Styles */
const ThemeToggleBtn = styled.button`
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.8rem 1.2rem;
  margin-bottom: 1rem;
  border-radius: 12px;
  border: 1px solid ${props => props.theme.background};
  background: ${props => props.theme.background};
  color: ${props => props.theme.text};
  cursor: pointer;
  font-weight: 600;
  font-size: 0.85rem;
  transition: all 0.2s;

  &:hover {
    border-color: ${props => props.theme.accent};
  }
`;

const AccountBox = styled(Link)`
  padding: 0.75rem;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  border-radius: 1.25rem;
  background: ${props => props.theme.background}; 
  cursor: pointer;
  margin-top: auto;
  margin-bottom: 1rem;
  text-decoration: none;
`;

const Avatar = styled.div`
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 50%;
  background: ${props => props.theme.accent};
  color: white;
  font-weight: bold;
  font-size: 0.85rem;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const Info = styled.div`
  display: flex;
  flex-direction: column;
  line-height: 1.3;
  p:first-child { 
    font-size: 0.85rem; 
    font-weight: 800; 
    color: ${props => props.theme.text}; 
    margin: 0; 
  }
  p:last-child { 
    font-size: 8px; 
    font-weight: 600; 
    color: ${props => props.theme.text}; 
    margin: 0; 
    text-transform: uppercase; 
    opacity: 0.6;
  }
`;

const LogoutAction = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  background: none;
  border: none;
  padding: 0.5rem 1rem;
  margin-bottom: 1rem;
  text-align: left;
  cursor: pointer;
  
  /* Text Styles */
  color: ${props => props.theme.text};
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  opacity: 0.6;
  
  /* Smooth Transition */
  transition: all 0.2s ease-in-out;

  &:hover {
    opacity: 1;
    color: #ef4444; /* Red color on hover */
    padding-left: 1.2rem; /* Slight shift effect */
  }
`;

export function AppSidebar () {
  const { url, props } = usePage();
  const [isDark, setIsDark] = useState(document.documentElement.classList.contains('dark'));

  const user = props.auth?.user;
  const fullName = user?.name || sessionStorage.getItem("loggedUserName") || "Guest";
  const email = user?.email || sessionStorage.getItem("loggedUserEmail") || "NOT LOGGED IN";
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
    <SidebarContainer>
      <Brand>
        <BrandIcon>
          <Search size={20} strokeWidth={3} />
        </BrandIcon>
        <BrandText>
          <span>HERBARIUM</span>
          <span>HERBARIUM PLANT</span>
        </BrandText>
      </Brand>

      <Nav>
        <NavSection>Main Menu</NavSection>

        <NavLink href="/" className={(url === '/' || url === '/dashboard') ? 'active' : ''}>
          <Home size={18} /> Home
        </NavLink>

        <NavLink href="/map" className={url === '/map' ? 'active' : ''}>
          <MapPinned size={18} /> Map
        </NavLink>

        <NavLink href="/identification" className={url === '/identification' ? 'active' : ''}>
          <Search size={18} /> Identification
        </NavLink>

        <NavLink href="/history" className={url === '/history' ? 'active' : ''}>
          <History size={18} /> History
        </NavLink>

        <NavLink href="/digitalisation" className={url === '/digitalisation' ? 'active' : ''}>
          <FileText size={18} /> Digitisation
        </NavLink>

        <NavLink href="/job" className={url === '/job' ? 'active' : ''}>
          <Archive size={18} /> Job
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

      <AccountBox href={fullName === "Guest" ? "/register" : "profile"}>
        <Avatar>{fullName.substring(0, 2).toUpperCase()}</Avatar>
        <Info>
          <p>{fullName}</p>
          <p>{email}</p>
        </Info>
      </AccountBox>
      
      {fullName !== "Guest" && (
        <Link href="/logout" method="post" style={{ width: '100%', border: 'none', background: 'none', padding: 0 }}>
          <LogoutAction>
            Logout Account
          </LogoutAction>
        </Link>
      )}
    </SidebarContainer>
  );
};