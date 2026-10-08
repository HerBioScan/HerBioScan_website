import React, { FormEvent, ChangeEvent, useState } from 'react';
import { useForm, Link } from '@inertiajs/react';
import styled, { createGlobalStyle } from 'styled-components';
import { Eye, EyeOff } from 'lucide-react';
import { LanguageSwitcher } from '@/components/language-switcher';
import { suggestedDomain } from '@/lib/emailUtils';
import { useTranslation } from '@/lib/i18n';
import { passwordRequirements } from '@/lib/passwordUtils';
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

// Live checklist shown while the user types their password
const RequirementsList = styled.ul`
    list-style: none;
    padding: 0.6rem 0.8rem;
    margin: 0;
    background: #f0f0f0;
    border-radius: 8px;
    font-size: ${typography.sizes.small};
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
`;

const Requirement = styled.li<{ $met: boolean }>`
    color: ${(props) => (props.$met ? '#2e7d32' : '#64748b')};
    &::before {
        content: '${(props) => (props.$met ? '✓' : '○')}';
        margin-right: 0.4rem;
    }
`;

const PasswordWrapper = styled.div`
    position: relative;
    display: flex;
    align-items: center;
`;

const ToggleButton = styled.button`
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
        name: '',
        email: '',
        password: '',
        password_confirmation: '',
    });

    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [emailError, setEmailError] = useState<string | null>(null);

    const validateEmailDomain = (email: string) => {
        const atIdx = email.lastIndexOf('@');
        if (atIdx < 1 || !email.slice(atIdx + 1).includes('.')) {
            setEmailError(null);
            return;
        }
        const domain = email.slice(atIdx + 1);
        const suggestion = suggestedDomain(domain);
        setEmailError(suggestion ? t('auth.didYouMean', { domain: suggestion }) : null);
    };

    const reqs = passwordRequirements(data.password);
    const passwordFocused = data.password.length > 0;
    const allMet = Object.values(reqs).every(Boolean);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        if (emailError) return;
        post('/register');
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
                        <Logo>🌿 HerbaScan</Logo>

                        <FormTitle>{t('auth.createAccount')}</FormTitle>

                        <FormSubtitle>
                            {t('auth.registerSubtitle')}
                        </FormSubtitle>

                        <Form onSubmit={submit}>
                            <FormGroup>
                                <FormLabel>{t('auth.fullName')}</FormLabel>
                                <Input
                                    type="text"
                                    placeholder="John Doe"
                                    maxLength={100}
                                    value={data.name}
                                    $hasError={!!errors.name}
                                    onChange={(
                                        e: ChangeEvent<HTMLInputElement>,
                                    ) => setData('name', e.target.value)}
                                />
                                {errors.name && (
                                    <FieldError>{errors.name}</FieldError>
                                )}
                            </FormGroup>

                            <FormGroup>
                                <FormLabel>{t('auth.email')}</FormLabel>
                                <Input
                                    type="email"
                                    placeholder="john@example.com"
                                    maxLength={254}
                                    value={data.email}
                                    $hasError={!!errors.email || !!emailError}
                                    onChange={(
                                        e: ChangeEvent<HTMLInputElement>,
                                    ) => {
                                        setData('email', e.target.value);
                                        if (emailError)
                                            validateEmailDomain(e.target.value);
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

                            <FormGroup>
                                <FormLabel>{t('auth.password')}</FormLabel>
                                <PasswordWrapper>
                                    <Input
                                        type={
                                            showPassword ? 'text' : 'password'
                                        }
                                        placeholder={t('auth.createPasswordPlaceholder')}
                                        maxLength={72}
                                        value={data.password}
                                        $hasError={!!errors.password}
                                        style={{
                                            flex: 1,
                                            paddingRight: '3rem',
                                        }}
                                        onChange={(
                                            e: ChangeEvent<HTMLInputElement>,
                                        ) =>
                                            setData('password', e.target.value)
                                        }
                                    />
                                    <ToggleButton
                                        type="button"
                                        onClick={() =>
                                            setShowPassword((v) => !v)
                                        }
                                        aria-label={
                                            showPassword
                                                ? t('auth.hidePassword')
                                                : t('auth.showPassword')
                                        }
                                    >
                                        {showPassword ? (
                                            <EyeOff size={18} />
                                        ) : (
                                            <Eye size={18} />
                                        )}
                                    </ToggleButton>
                                </PasswordWrapper>
                                {/* Live checklist — shown as soon as the user starts typing */}
                                {passwordFocused && !allMet && (
                                    <RequirementsList>
                                        <Requirement $met={reqs.minLength}>
                                            {t('auth.req.minLength')}
                                        </Requirement>
                                        <Requirement $met={reqs.hasUpper}>
                                            {t('auth.req.upper')}
                                        </Requirement>
                                        <Requirement $met={reqs.hasLower}>
                                            {t('auth.req.lower')}
                                        </Requirement>
                                        <Requirement $met={reqs.hasNumber}>
                                            {t('auth.req.number')}
                                        </Requirement>
                                        <Requirement $met={reqs.hasSymbol}>
                                            {t('auth.req.symbol', {
                                                examples: '! @ # $ % ^ & * _ - + = ?',
                                            })}
                                        </Requirement>
                                    </RequirementsList>
                                )}
                                {errors.password && (
                                    <FieldError>{errors.password}</FieldError>
                                )}
                            </FormGroup>

                            <FormGroup>
                                <FormLabel>{t('auth.confirmPassword')}</FormLabel>
                                <PasswordWrapper>
                                    <Input
                                        type={
                                            showConfirmPassword
                                                ? 'text'
                                                : 'password'
                                        }
                                        placeholder={t('auth.confirmPasswordPlaceholder')}
                                        maxLength={72}
                                        value={data.password_confirmation}
                                        $hasError={
                                            !!errors.password_confirmation
                                        }
                                        style={{
                                            flex: 1,
                                            paddingRight: '3rem',
                                        }}
                                        onChange={(
                                            e: ChangeEvent<HTMLInputElement>,
                                        ) =>
                                            setData(
                                                'password_confirmation',
                                                e.target.value,
                                            )
                                        }
                                    />
                                    <ToggleButton
                                        type="button"
                                        onClick={() =>
                                            setShowConfirmPassword((v) => !v)
                                        }
                                        aria-label={
                                            showConfirmPassword
                                                ? t('auth.hidePassword')
                                                : t('auth.showPassword')
                                        }
                                    >
                                        {showConfirmPassword ? (
                                            <EyeOff size={18} />
                                        ) : (
                                            <Eye size={18} />
                                        )}
                                    </ToggleButton>
                                </PasswordWrapper>
                                {errors.password_confirmation && (
                                    <FieldError>
                                        {errors.password_confirmation}
                                    </FieldError>
                                )}
                            </FormGroup>

                            <SubmitButton type="submit" disabled={processing}>
                                {processing ? t('auth.creating') : t('auth.createAccount')}
                            </SubmitButton>
                        </Form>

                        <BottomText>
                            {t('auth.haveAccount')}{' '}
                            <Link href="/login">{t('auth.login')}</Link>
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
                        <img src="/auth_img/fresh.jpg" alt={t('auth.plantAlt')} />
                    </Circle>
                    <PanelCopyright>
                        {t('auth.copyright', { year: new Date().getFullYear() })}
                    </PanelCopyright>
                </InfoPanelContainer>
            </PageWrapper>
        </>
    );
}
