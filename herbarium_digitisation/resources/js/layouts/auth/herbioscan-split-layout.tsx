import type { ReactNode } from 'react';
import styled, { createGlobalStyle } from 'styled-components';
import AppLogoIcon from '@/components/app-logo-icon';
import { LanguageSwitcher } from '@/components/language-switcher';
import { useTranslation } from '@/lib/i18n';
import { typography } from '@/styles/shared';

// Split-screen shell (form on the left, HerBioScan info panel on the right) shared by
// the request-access and awaiting-approval pages.

const GlobalStyle = createGlobalStyle`
  body { margin: 0; }
  * { box-sizing: border-box; }
`;

const PageWrapper = styled.div`
    min-height: 100vh;
    display: flex;
`;

const PanelCopyright = styled.p`
    position: absolute;
    bottom: 1.25rem;
    left: 0;
    right: 0;
    text-align: center;
    margin: 0;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    letter-spacing: 0.04em;
    color: rgba(255, 255, 255, 0.6);
`;

const FormPanelContainer = styled.div`
    flex: 3;
    height: 100vh;
    position: relative;
    padding: 4rem;
    display: flex;
    justify-content: center;
    align-items: center;
    flex-direction: column;
    background: ${(props) => props.theme.background};
    overflow-y: auto;

    @media (max-width: 900px) {
        padding: 2.5rem;
    }
`;

const InfoPanelContainer = styled.div`
    flex: 2;
    min-height: 100vh;
    background: ${(props) => props.theme.secondaryGreen};
    color: white;
    position: relative;
    padding: 4rem 3rem;
    display: flex;
    flex-direction: column;
    justify-content: center;

    @media (max-width: 900px) {
        display: none;
    }
`;

const FormInner = styled.div`
    width: 100%;
    max-width: 480px;
`;

const LanguageCorner = styled.div`
    position: absolute;
    top: 1.5rem;
    right: 1.5rem;
`;

const DotPattern = styled.div`
    position: absolute;
    top: 30px;
    right: 60px;
    display: grid;
    grid-template-columns: repeat(6, 10px);
    gap: 10px;

    span {
        width: 6px;
        height: 6px;
        background: rgba(255, 255, 255, 0.7);
        border-radius: 50%;
    }
`;

const Circle = styled.div`
    width: 360px;
    height: 360px;
    border-radius: 50%;
    background: #f3f3f3;
    margin-top: 3rem;
    align-self: center;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    @media (max-width: 900px) {
        width: 250px;
        height: 250px;
    }
`;

const WebsiteTitle = styled.h1`
    font-size: ${typography.sizes.xlarge};
    margin-bottom: 0.5rem;
    text-align: right;
`;

const WebsiteDescription = styled.p`
    max-width: 400px;
    color: rgba(255, 255, 255, 0.85);
    line-height: 1.7;
    text-align: right;
    margin-left: auto;
`;

const Logo = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: ${typography.sizes.large};
    font-weight: 700;
    color: ${(props) => props.theme.secondaryGreen};
    margin-bottom: 2rem;
`;

// Link line under the form ("Already have an account? Login", "Back to login", ...).
export const SplitBottomText = styled.p`
    text-align: center;
    margin-top: 2rem;
    color: ${(props) => props.theme.mutedText};

    a {
        color: ${(props) => props.theme.secondaryGreen};
        font-weight: 700;
        text-decoration: underline;
    }
`;

export default function HerBioScanSplitLayout({
    children,
}: {
    children: ReactNode;
}) {
    const { t } = useTranslation();

    return (
        <>
            <GlobalStyle />

            <PageWrapper>
                {/* LEFT SIDE FORM */}
                <FormPanelContainer>
                    <LanguageCorner>
                        <LanguageSwitcher />
                    </LanguageCorner>
                    <FormInner>
                        <Logo>
                            <AppLogoIcon style={{ width: '1.75rem', height: '1.75rem' }} />
                            HerBioScan
                        </Logo>

                        {children}
                    </FormInner>
                </FormPanelContainer>

                {/* RIGHT SIDE WEBSITE DETAIL */}
                <InfoPanelContainer>
                    <DotPattern>
                        {Array.from({ length: 24 }).map((_, i) => (
                            <span key={i}></span>
                        ))}
                    </DotPattern>

                    <WebsiteTitle>HerBioScan</WebsiteTitle>

                    <WebsiteDescription>
                        {t('auth.registerPanelDesc')}
                    </WebsiteDescription>

                    <Circle>
                        <img
                            src="/auth_img/fresh.jpg"
                            alt={t('auth.plantAlt')}
                        />
                    </Circle>
                    <PanelCopyright>
                        {t('auth.copyright', {
                            year: new Date().getFullYear(),
                        })}
                    </PanelCopyright>
                </InfoPanelContainer>
            </PageWrapper>
        </>
    );
}
