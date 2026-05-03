import React, { useState } from "react";
import styled, { keyframes } from "styled-components";
import { User, Mail, ShieldCheck, Camera, Save, ArrowLeft, Languages, Lock, Globe, Moon, Sun, Building2, MapPin} from "lucide-react";
import { Link, usePage, useForm } from "@inertiajs/react";

const pulse = keyframes`
  0% { transform: scale(0.95); opacity: 0.7; }
  50% { transform: scale(1.05); opacity: 1; }
  100% { transform: scale(0.95); opacity: 0.7; }
`;

const PageWrapper = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 100vh;
  background: ${props => props.theme.background};
  padding: 2.5rem 4rem;
  box-sizing: border-box;
`;

const ContentArea = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
`;

const NavigationRow = styled.div`
  display: flex;
  justify-content: flex-start;
  margin-bottom: 0.5rem;
`;

const BackLink = styled(Link)`
  display: flex;
  align-items: center;
  gap: 8px;
  color: ${props => props.theme.accent};
  text-decoration: none;
  font-weight: 800;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  transition: all 0.2s ease;
  &:hover { opacity: 0.7; transform: translateX(-4px); }
`;

const LayoutGrid = styled.div`
  display: grid;
  grid-template-columns: 320px 1fr;
  gap: 2.5rem;
  width: 100%;
  align-items: stretch;
`;

const GlassCard = styled.div`
  background: ${props => props.theme.cardBg};
  border-radius: 35px;
  padding: 3.5rem 2.5rem;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.02);
  border: 1px solid ${props => props.theme.mutedText}20;
  display: flex;
  flex-direction: column;
  height: 100%;
  box-sizing: border-box;
`;

const ResearcherCard = styled(GlassCard)`
  align-items: center;
  text-align: center;
`;

const SquircleAvatar = styled.div`
  width: 140px;
  height: 140px;
  background: ${props => props.theme.accent};
  border-radius: 45px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 3.5rem;
  font-weight: 700;
  color: white;
  position: relative;
  margin-bottom: 2rem;
  box-shadow: 0 15px 30px rgba(74, 103, 65, 0.15);
`;

const CameraButton = styled.label`
  position: absolute;
  bottom: 2px;
  right: 2px;
  background: ${props => props.theme.text};
  color: ${props => props.theme.cardBg};
  padding: 10px;
  border-radius: 15px;
  border: 5px solid ${props => props.theme.cardBg};
  cursor: pointer;
  display: flex;
  transition: transform 0.2s;
  &:hover { transform: scale(1.1); }
`;

const IdentityFooter = styled.div`
  margin-top: auto;
  padding-top: 2rem;
  width: 100%;
  border-top: 1px solid ${props => props.theme.mutedText}20;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
`;

const AccountRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  font-weight: 800;
  color: ${props => props.theme.mutedText};
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

const StatusBubble = styled.div<{ isVerified: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: 12px;
  font-size: 10px;
  font-weight: 900;

  background: ${props => props.isVerified ? '#e6fffa' : '#fff5f5'};
  color: ${props => props.isVerified ? '#285e61' : '#9b2c2c'};
  border: 1.5px solid ${props => props.isVerified ? '#b2f5ea' : '#feb2b2'};

  &::before {
    content: '';
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: ${props => props.isVerified ? '#38b2ac' : '#e53e3e'};
    animation: ${props => !props.isVerified ? pulse : 'none'} 2s infinite ease-in-out;
  }
`;

const MainContentCard = styled(GlassCard)`
  width: 100%;
  justify-content: space-between;
`;

const SectionHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 2rem;
  &:not(:first-child) { margin-top: 3.5rem; }
  h3 { font-size: 12px; font-weight: 900; color: ${props => props.theme.accent}; text-transform: uppercase; letter-spacing: 0.15em; }
`;

const FormGrid = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2rem;
`;

const InputGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  label { font-size: 10px; font-weight: 900; color: ${props => props.theme.mutedText}; text-transform: uppercase; }
`;

const FieldWrapper = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  svg { position: absolute; left: 18px; color: ${props => props.theme.accent}; opacity: 0.6; }
`;

const Input = styled.input`
  width: 100%;
  padding: 1.2rem 1.2rem 1.2rem 3.8rem;
  border-radius: 20px;
  background: ${props => props.theme.background}80;
  border: 2px solid transparent;
  font-weight: 600;
  color: ${props => props.theme.text};
  font-size: 14px;
  transition: all 0.2s ease;
  &:focus { outline: none; border-color: ${props => props.theme.accent}; background: ${props => props.theme.background}; }
`;

const Select = styled.select`
  width: 100%;
  padding: 1.2rem 1.2rem 1.2rem 3.8rem;
  border-radius: 20px;
  background: ${props => props.theme.background}80;
  border: 2px solid transparent;
  font-weight: 600;
  color: ${props => props.theme.text};
  appearance: none;
`;

const ThemeToggle = styled.div`
  display: flex;
  background: ${props => props.theme.background}80;
  padding: 6px;
  border-radius: 18px;
  gap: 6px;
  border: 1px solid ${props => props.theme.mutedText}20;
`;

const ModeBtn = styled.button<{ active?: boolean }>`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 12px;
  border-radius: 14px;
  border: none;
  font-weight: 800;
  font-size: 10px;
  text-transform: uppercase;
  cursor: pointer;
  background: ${props => props.active ? props.theme.cardBg : 'transparent'};
  color: ${props => props.active ? props.theme.accent : props.theme.mutedText};
  box-shadow: ${props => props.active ? '0 4px 12px rgba(0,0,0,0.06)' : 'none'};
`;

const SaveBtn = styled.button`
  margin-top: 4rem;
  width: 100%;
  padding: 1.4rem;
  background: ${props => props.theme.secondaryGreen};
  color: white;
  border: none;
  border-radius: 25px;
  font-weight: 900;
  font-size: 14px;
  text-transform: uppercase;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  cursor: pointer;
  &:hover { background: ${props => props.theme.accent};; transform: translateY(-3px); }
`;

export default function ProfilePage() {
  const { props } = usePage();
  const user = props.auth?.user;
  const [darkMode, setDarkMode] = useState(document.documentElement.classList.contains('dark'));
  const isVerified = !!user?.email_verified_at;

  const getInitials = (name: string) => {
    if (!name) return "GU"; // Fallback for Guest User
    const parts = name.trim().split(" ");
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const initials = getInitials(user?.name || "Guest User");

  // Fallbacks if data is missing
  const { data, setData, patch, processing, errors } = useForm({
    name: user?.name || "",
    email: user?.email || "",
    language: "English (UK)",
    password: "",
  });
  
  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    // Use the manual URL path instead of the route() helper
    patch('/profile', { 
      preserveScroll: true,
      onSuccess: () => alert("Profile Updated!"),
    });
  };

  const handleThemeChange = (isDark: boolean) => {
    const html = document.documentElement;
    if (isDark) {
      html.classList.add('dark');
      localStorage.setItem('appearance', 'dark');
    } else {
      html.classList.remove('dark');
      localStorage.setItem('appearance', 'light');
    }
    setDarkMode(isDark);
  };
  return (
    <PageWrapper>
      <ContentArea>
        <NavigationRow>
          <BackLink href="/">
            <ArrowLeft size={16} strokeWidth={3} />
            Back to Dashboard
          </BackLink>
        </NavigationRow>

        <LayoutGrid>
          <ResearcherCard>
            <SquircleAvatar>
              {user?.profile_photo_url ? (
                <img 
                  src={user.profile_photo_url as string} 
                  alt={user.name} 
                  style={{ width: '100%', height: '100%', borderRadius: 'inherit', objectFit: 'cover' }} 
                />
              ) : (
                initials
              )}
              <CameraButton>
                <Camera size={20} />
                <input type="file" style={{ display: 'none' }} />
              </CameraButton>
            </SquircleAvatar>
            
            <h2 style={{ margin: '0.5rem 0', color: '#2d3748', fontSize: '2rem', fontWeight: 900 }}>
              {data.name || "Guest User"}
            </h2>
            <div style={{ background: '#eef2f7', padding: '6px 16px', borderRadius: '30px' }}>
                <p style={{ color: '#4a6741', fontSize: '11px', fontWeight: 900, margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    #FDS-2026-RE01
                </p>
            </div>

            <div style={{ marginTop: '2.5rem', width: '100%', textAlign: 'left' }}>
                {/* <p style={{ fontSize: '10px', color: '#a0aec0', fontWeight: 800, textTransform: 'uppercase', marginBottom: '1.5rem', textAlign: 'center' }}>Affiliation</p> */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center', color: '#4a5568' }}>
                        <Building2 size={16} color="#4a6741" />
                        <span style={{ fontSize: '13px', fontWeight: 700 }}>Forest Department Sarawak</span>
                    </div>
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center', color: '#4a5568' }}>
                        <MapPin size={16} color="#4a6741" />
                        <span style={{ fontSize: '13px', fontWeight: 700 }}>Kuching, Malaysia</span>
                    </div>
                </div>
            </div>

            <IdentityFooter>
                <AccountRow>
                   Account: 
                   <StatusBubble isVerified={isVerified}>
                      {isVerified ? "Verified" : "Unverified"}
                   </StatusBubble>
                </AccountRow>
                <div style={{ color: '#a0aec0', fontSize: '10px', fontWeight: 700, textTransform: 'uppercase' }}>
                  Last Sync: 30 Apr 2026
                </div>
            </IdentityFooter>
          </ResearcherCard>

          <MainContentCard as="form" onSubmit={handleSave}>
            <div>
              <SectionHeader>
                <User size={18} strokeWidth={3}/>
                <h3>Profile Details</h3>
              </SectionHeader>
              <FormGrid>
                <InputGroup>
                  <label>Full Name</label>
                  <FieldWrapper>
                    <User size={18} />
                    <Input 
                        value={data.name} 
                        onChange={e => setData('name', e.target.value)} 
                        placeholder="Your full name"
                    />
                  </FieldWrapper>
                  {errors.name && <span style={{color: 'red', fontSize: '10px'}}>{errors.name}</span>}
                </InputGroup>
                
                <InputGroup>
                  <label>Email</label>
                  <FieldWrapper>
                    <Mail size={18} />
                    <Input 
                        value={data.email} 
                        onChange={e => setData('email', e.target.value)} 
                        placeholder="email@example.com"
                    />
                  </FieldWrapper>
                  {errors.email && <span style={{color: 'red', fontSize: '10px'}}>{errors.email}</span>}
                </InputGroup>
              </FormGrid>

              <SectionHeader>
                <Globe size={18} strokeWidth={3}/>
                <h3>System Preference</h3>
              </SectionHeader>
              <FormGrid>
                <InputGroup>
                  <label>Preferred Language</label>
                  <FieldWrapper>
                    <Languages size={18} />
                    <Select value={data.language} onChange={e => setData('language', e.target.value)}>
                      <option>English (UK)</option>
                      <option>Bahasa Melayu</option>
                    </Select>
                  </FieldWrapper>
                </InputGroup>
                
                <InputGroup>
                  <label>Display Mode</label>
                  <ThemeToggle>
                    <ModeBtn type="button" active={!darkMode} onClick={() => handleThemeChange(false)}>
                      <Sun size={14} strokeWidth={3} /> Light
                    </ModeBtn>
                    <ModeBtn type="button" active={darkMode} onClick={() => handleThemeChange(true)}>
                      <Moon size={14} strokeWidth={3} /> Dark
                    </ModeBtn>
                  </ThemeToggle>
                </InputGroup>
              </FormGrid>

              <SectionHeader>
                <Lock size={18} strokeWidth={3}/>
                <h3>Security & Access</h3>
              </SectionHeader>
              <FormGrid>
                <InputGroup>
                  <label>Administrative Role</label>
                  <FieldWrapper>
                    <ShieldCheck size={18} />
                    <Input defaultValue="FDS Researcher" disabled />
                  </FieldWrapper>
                </InputGroup>
                
                <InputGroup>
                  <label>New Password</label>
                  <FieldWrapper>
                    <Lock size={18} />
                    <Input 
                        type="password" 
                        value={data.password} 
                        onChange={e => setData('password', e.target.value)}
                        placeholder="Leave blank to keep current" 
                    />
                  </FieldWrapper>
                </InputGroup>
              </FormGrid>
            </div>

            <SaveBtn type="submit" disabled={processing}>
              <Save size={20} />
              {processing ? 'Saving...' : 'Save Changes'}
            </SaveBtn>
          </MainContentCard>
        </LayoutGrid>
      </ContentArea>
    </PageWrapper>
  );
}