import React, { FormEvent, ChangeEvent, useState } from 'react';
import { useForm, Link } from '@inertiajs/react';
import styled, { createGlobalStyle } from 'styled-components';
import { CheckCircle2 } from 'lucide-react';
import AppLogoIcon from '@/components/app-logo-icon';
import { LanguageSwitcher } from '@/components/language-switcher';
import { suggestedDomain } from '@/lib/emailUtils';
import { useTranslation } from '@/lib/i18n';
import {
    FormLabel,
    FormSubtitle,
    FormTitle,
    PrimaryButton as SubmitButton,
    typography,
} from '@/styles/shared';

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

const Form = styled.form`
    display: flex;
    flex-direction: column;
    gap: 1.3rem;
`;

const FormGroup = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
`;

const Input = styled.input<{ $hasError?: boolean }>`
    padding: 1rem 1.1rem;
    border: 1.5px solid
        ${(props) => (props.$hasError ? '#dc3545' : 'transparent')};
    border-radius: 10px;
    background: ${(props) => props.theme.cardBg};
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
`;

const FieldError = styled.span`
    color: #dc3545;
    font-size: ${typography.sizes.small};
`;

// Shown in place of the form once the access request has been submitted
const SentPanel = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 1rem;
    padding: 2.5rem 2rem;
    border-radius: 16px;
    background: ${(props) => props.theme.cardBg};

    svg {
        width: 3.5rem;
        height: 3.5rem;
        color: ${(props) => props.theme.secondaryGreen};
    }

    h3 {
        margin: 0;
        font-size: ${typography.sizes.large};
        color: ${(props) => props.theme.text};
    }

    p {
        margin: 0;
        line-height: 1.6;
        color: ${(props) => props.theme.mutedText};
    }
`;

const BottomText = styled.p`
    text-align: center;
    margin-top: 2rem;
    color: ${(props) => props.theme.mutedText};

    a {
        color: ${(props) => props.theme.secondaryGreen};
        font-weight: 700;
        text-decoration: underline;
    }
`;

export default function Register() {
    const { t } = useTranslation();
    const { data, setData, post, processing, errors } = useForm({
        email: '',
    });

    const [submitted, setSubmitted] = useState(false);
    const [emailError, setEmailError] = useState<string | null>(null);

    const validateEmailDomain = (email: string) => {
        const atIdx = email.lastIndexOf('@');
        if (atIdx < 1 || !email.slice(atIdx + 1).includes('.')) {
            setEmailError(null);
            return;
        }
        const domain = email.slice(atIdx + 1);
        const suggestion = suggestedDomain(domain);
        setEmailError(
            suggestion ? t('auth.didYouMean', { domain: suggestion }) : null,
        );
    };

    // Registration is an access request: only the email is sent. The account
    // stays pending until an admin approves it and emails a set-password link.
    const submit = (e: FormEvent) => {
        e.preventDefault();
        if (emailError) return;
        post('/register', { onSuccess: () => setSubmitted(true) });
    };

    return (
        <>
            <GlobalStyle />

            <PageWrapper>
                {/* LEFT SIDE REGISTER FORM */}
                <FormPanelContainer>
                    <LanguageCorner>
                        <LanguageSwitcher />
                    </LanguageCorner>
                    <FormInner>
                        <Logo>
                            <AppLogoIcon style={{ width: '1.75rem', height: '1.75rem' }} />
                            HerbaScan
                        </Logo>

                        {submitted ? (
                            <SentPanel>
                                <CheckCircle2 />
                                <h3>{t('auth.requestSentTitle')}</h3>
                                <p>{t('auth.requestSentBody')}</p>
                                <p>
                                    <strong>{data.email}</strong>
                                </p>
                            </SentPanel>
                        ) : (
                            <>
                                <FormTitle>{t('auth.requestAccess')}</FormTitle>

                                <FormSubtitle>
                                    {t('auth.requestSubtitle')}
                                </FormSubtitle>

                                <Form onSubmit={submit} aria-label="form">
                                    <FormGroup>
                                        <FormLabel>{t('auth.email')}</FormLabel>
                                        <Input
                                            type="email"
                                            placeholder="john@example.com"
                                            maxLength={254}
                                            value={data.email}
                                            $hasError={
                                                !!errors.email || !!emailError
                                            }
                                            onChange={(
                                                e: ChangeEvent<HTMLInputElement>,
                                            ) => {
                                                setData(
                                                    'email',
                                                    e.target.value,
                                                );
                                                if (emailError)
                                                    validateEmailDomain(
                                                        e.target.value,
                                                    );
                                            }}
                                            onBlur={() =>
                                                validateEmailDomain(data.email)
                                            }
                                        />
                                        {(emailError || errors.email) && (
                                            <FieldError>
                                                {emailError ?? errors.email}
                                            </FieldError>
                                        )}
                                    </FormGroup>

                                    <SubmitButton
                                        type="submit"
                                        disabled={processing}
                                    >
                                        {processing
                                            ? t('auth.sending')
                                            : t('auth.requestAccess')}
                                    </SubmitButton>
                                </Form>
                            </>
                        )}

                        <BottomText>
                            {submitted ? (
                                <Link href="/login">
                                    {t('auth.backToLogin')}
                                </Link>
                            ) : (
                                <>
                                    {t('auth.haveAccount')}{' '}
                                    <Link href="/login">{t('auth.login')}</Link>
                                </>
                            )}
                        </BottomText>
                    </FormInner>
                </FormPanelContainer>

                {/* RIGHT SIDE WEBSITE DETAIL */}
                <InfoPanelContainer>
                    <DotPattern>
                        {Array.from({ length: 24 }).map((_, i) => (
                            <span key={i}></span>
                        ))}
                    </DotPattern>

                    <WebsiteTitle>HerbaScan</WebsiteTitle>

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
