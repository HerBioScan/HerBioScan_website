import type { ReactNode } from 'react';
import styled, { createGlobalStyle } from 'styled-components';
import { FormSubtitle, FormTitle, typography } from '@/styles/shared';
import { useTranslation } from '@/lib/i18n';

// Centred card shell (HerBioScan styling) used by the forgot-password and
// reset-password pages.

const GlobalStyle = createGlobalStyle`
  body { margin: 0; }
  * { box-sizing: border-box; }
`;

const PageWrapper = styled.div`
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.25rem;
    padding: 2rem;
    background: ${(props) => props.theme.background};
`;

const CenterCard = styled.div`
    width: 100%;
    max-width: 480px;
    background: ${(props) => props.theme.cardBg};
    border-radius: 16px;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.08);
    padding: 2.5rem;

    @media (max-width: 600px) {
        padding: 1.75rem;
    }
`;

const Logo = styled.div`
    font-size: ${typography.sizes.large};
    font-weight: 700;
    color: ${(props) => props.theme.secondaryGreen};
    margin-bottom: 2rem;
`;

const PageCopyright = styled.p`
    margin: 0;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    letter-spacing: 0.04em;
    color: ${(props) => props.theme.mutedText};
`;

// Form building blocks shared by the pages that use this layout.
export const AuthForm = styled.form`
    display: flex;
    flex-direction: column;
    gap: 1.3rem;
`;

export const AuthFormGroup = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
`;

export const AuthInput = styled.input<{ $hasError?: boolean }>`
    padding: 1rem 1.1rem;
    border: 1.5px solid
        ${(props) => (props.$hasError ? '#dc3545' : 'transparent')};
    border-radius: 10px;
    background: ${(props) => props.theme.background};
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.medium};

    &::placeholder {
        color: ${(props) => props.theme.mutedText};
    }

    &:focus {
        outline: 2px solid
            ${(props) =>
                props.$hasError
                    ? 'rgba(220,53,69,0.25)'
                    : 'rgba(103, 152, 77, 0.25)'};
    }

    &:read-only {
        color: ${(props) => props.theme.mutedText};
        cursor: default;
    }
`;

export const AuthFieldError = styled.span`
    color: #dc3545;
    font-size: ${typography.sizes.small};
`;

export const AuthSuccessBanner = styled.div`
    background: #d1e7dd;
    border: 1px solid #a3cfbb;
    border-radius: 8px;
    padding: 0.75rem 1rem;
    margin-bottom: 0.5rem;
    font-size: ${typography.sizes.small};
    color: #0a3622;
`;

export const AuthBottomText = styled.p`
    text-align: center;
    margin-top: 2rem;
    color: ${(props) => props.theme.mutedText};

    a {
        color: ${(props) => props.theme.secondaryGreen};
        font-weight: 700;
        text-decoration: underline;
    }
`;

export const AuthPasswordWrapper = styled.div`
    position: relative;
    display: flex;
    align-items: center;
`;

export const AuthToggleButton = styled.button`
    position: absolute;
    right: 1rem;
    background: none;
    border: none;
    cursor: pointer;
    padding: 0;
    color: ${(props) => props.theme.mutedText};
    display: flex;
    align-items: center;
`;

type HerBioScanAuthLayoutProps = {
    title: string;
    subtitle: string;
    children: ReactNode;
};

export default function HerBioScanAuthLayout({
    title,
    subtitle,
    children,
}: HerBioScanAuthLayoutProps) {
    const { t } = useTranslation();

    return (
        <>
            <GlobalStyle />

            <PageWrapper>
                <CenterCard>
                    <Logo>HerBioScan</Logo>
                    <FormTitle>{title}</FormTitle>
                    <FormSubtitle>{subtitle}</FormSubtitle>
                    {children}
                </CenterCard>
                <PageCopyright>
                    {t('auth.copyright', { year: new Date().getFullYear() })}
                </PageCopyright>
            </PageWrapper>
        </>
    );
}
